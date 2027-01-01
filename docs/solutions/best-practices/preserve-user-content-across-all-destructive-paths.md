---
title: "A preserve-user-content guard must cover every destructive path to the target, not just the main one"
date: 2026-07-09
category: best-practices
module: src/utils/legacy-backup
problem_type: best_practice
component: tooling
severity: high
applies_when:
  - "Adding a guard so code that writes, moves, or deletes files stops clobbering user-managed ones (symlink overrides, hand-authored dirs)"
  - "A writer removes-then-rewrites content and more than one function can delete or move that same path"
  - "Several skills write the same user file and a limit on those writes is stated in only one of them"
  - "Reviewing a fix that protects a resource against one operation when sibling operations touch it too"
tags: [pi-writer, symlink, user-content, install, choke-point, adversarial-review, converters, skill-prose]
---

# A preserve-user-content guard must cover every destructive path to the target, not just the main one

## Context

The Pi writer and the other target writers were removed when the converter and installer commands were retired (PR #2228), so the `src/targets/` paths below are history. The guard this learning describes survives as `moveLegacyArtifactToBackup` in `src/utils/legacy-backup.ts`, which the `cleanup` command's sweeps in `src/commands/cleanup.ts` call.

The Pi writer (then `src/targets/pi.ts`) clobbered user-managed symlink overrides on every `install ... --to pi` (issue #1048): the main skill/agent loop did `fs.rm(target, { recursive: true, force: true })` then copied fresh upstream content, deactivating a symlink that pointed at a user's fork. PR #1089 fixed the main loop by `lstat`-ing the target first and skipping both the `rm` and the copy for symlinks and unmanaged dirs.

That fix was correct but **incomplete**. The Pi writer had more than one code path that destroyed a target skill/agent path:

1. the main write loop (`cleanupCurrentManagedSkillDir` / `cleanupCurrentManagedAgentFile`) — guarded by the PR;
2. the removed-entry sweeps (`cleanupRemovedSkills` / `cleanupRemovedAgents`) — also guarded by the PR;
3. the **legacy-artifact sweep** (`cleanupKnownLegacyPiArtifacts` → `moveLegacyArtifactToBackup`), which `fs.rename`s CE-owned legacy skill/agent paths into `legacy-backup/` — **missed**.

The gap was not academic: the issue's own repro skill, `ce-session-inventory`, is a legacy-only skill (dropped from the bundle, still listed in `EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN["compound-engineering"]`). Because it is absent from the bundle it never reaches the guarded main loop — it flows straight to the legacy sweep, which followed the symlink and renamed it away, *while the run had already logged that the symlink was preserved*. The headline scenario of the bug was still broken after the "fix," and an adversarial reviewer (Codex, P1 on the PR) is what surfaced it.

## Guidance

When you add a guard to preserve user content against a destructive writer, treat the **set of destructive paths to that target as a completeness obligation**, the same way a correctness cache treats its invalidation-input set. Guarding the one path in front of you is a partial fix by default.

1. **Enumerate every function that can `rm`, `rename`, overwrite, or move the protected target — then guard all of them.** In the Pi writer that meant three call sites, not one. Grep the module for `fs.rm`, `fs.rename`, `fs.unlink`, `writeText`/copy-into-place against the same directory root.
2. **Prefer guarding the single destructive choke point over each call site.** The follow-up fix put the `lstat` check inside the Pi writer's `moveLegacyArtifactToBackup`, the one function all five legacy sweeps (skills, agents, prompts, extensions, mcporter) funnelled through, covering kinds the reviewer didn't even name, for free. The function and its `isPreservedSymlink` check now live in `src/utils/legacy-backup.ts`. A choke-point guard cannot be forgotten by a future sibling call the way a per-call-site guard can.
3. **Order the guard before any existence check that follows the link.** `pathExists` (stat/access) follows a symlink and reports a dangling link as absent; `lstat` sees the link node. Check `isPreservedSymlink` *before* `pathExists` so live and dangling user symlinks are both preserved.
4. **Distrust a fix whose own reproduction case routes through the unguarded path.** If the bug report's example still traverses code you didn't touch, the fix is unverified — reproduce the exact reported case, don't just test the path you changed.
5. **When the writers are skills, state the limit in every writer and pin that with a test.** Prose has no shared function to guard, so each skill that writes the file carries the limit itself. See "The same gap in skill prose" below.

## Why This Matters

Silent user-data loss is the worst failure class for an installer: no error, and the run actively logs reassurance ("existing user-managed symlink (not overwritten)") while a different code path deletes the same override moments later. A partial guard is arguably worse than no guard because the warning manufactures false confidence.

The failure mode is structural, not a one-off: a resource protected against operation A is still exposed to sibling operations B and C that touch it independently. The completeness obligation was first applied across the Pi, Codex, and OpenCode writers. Since those writers were removed, every per-target sweep in `src/commands/cleanup.ts` moves a legacy artifact through the one `moveLegacyArtifactToBackup` in `src/utils/legacy-backup.ts`. Keep that shape: any new destructive path goes through that function, not a fresh unconditional rm-then-copy.

One caller opts out of the guard on purpose. `moveIfSymlinkManaged` in `src/commands/cleanup.ts` passes `skipSymlinkGuard: true` after it has checked that the symlink resolves inside a CE-managed root, because moving that symlink is the sweep's job. An opt-out belongs at the choke point as a named option, where a reader of the call can see it, and never as a second unguarded move.

### The same gap in skill prose

The failure came back where the writers are skills, not functions. Three skill references write a user's `CODING_STANDARDS.md`: `skills/ce-setup/references/project-docs.md`, `skills/ce-compound/references/form.md`, and `skills/ce-compound/references/refresh/worth-audit.md`. All three carry the same shared block that says what may enter the file. Only the `ce-setup` reference said to leave rules alone when they sit inside a block another tool manages, which is a block that tool rewrites on its next sync. The two `ce-compound` references copied the shared block without that limit. In eval runs made before the fix, one of three host CLIs rewrote a rule inside such a block during a capture and merged rules into it during a refresh.

The fix states the limit in each writer. `tests/durable-bar-parity.test.ts` then fails, naming the file, when any skill file carries the shared block without the limit, so a fourth writer that copies the block cannot leave the limit behind.

## When to Apply

- You are adding "skip if the user owns this path" logic to any code that writes, moves, or deletes under a directory a user also manages.
- A resource is mutated by more than one function and you are protecting it against one of them.
- More than one skill writes the same user file and you are adding, or reviewing, a limit on what one of them may change.
- You are reviewing a preserve-user-content or don't-clobber fix — audit for sibling destructive paths and for whether the original repro actually exercises the changed code.

## Examples

Guarding the choke point instead of the call site — one edit covers every legacy sweep:

```ts
// src/utils/legacy-backup.ts — moveLegacyArtifactToBackup (abridged)
async function moveLegacyArtifactToBackup(managedDir, kind, artifactRoot, relativePath, label, options = {}) {
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  // Checked before pathExists (which follows the link) so a user symlink is
  // preserved whether it is live or dangling.
  if (!options.skipSymlinkGuard && (await isPreservedSymlink(artifactPath))) return
  // A symlinked ancestor (e.g. the whole store dir repointed at a fork) is
  // caught by containment, since isPreservedSymlink only sees the leaf.
  if (!options.skipSymlinkGuard && !(await isPathWithinRoot(path.dirname(artifactRoot), artifactPath))) return
  if (!(await pathExists(artifactPath))) return
  // ... ensureDir + fs.rename(artifactPath, backupPath)
}
```

Testing the exact repro, not just the changed path. The regression test must route through the legacy sweep only: symlink a legacy-named skill to a user fork, and assert the symlink survives and nothing lands in `legacy-backup`. The Pi writer's test for this was removed with the writer. The guard is now tested at the function, in the `moveLegacyArtifactToBackup` tests in `tests/path-sanitization.test.ts` ("leaves a symlinked artifact, which is a user's override, in place" and "leaves an artifact reached through a symlinked store directory in place").

A test that reaches the guard through an ownership check has one more way to pass for the wrong reason. The fork must keep the CE ownership fingerprint, or the sweep skips it before the guard runs and the test passes without exercising the guard. The Pi writer's test first asserted ownership explicitly (`isLegacySkillArtifactOwned(...)` is `true`) before running the writer, and that assertion earned its keep on the first run: an em-dash mismatch in the fork's description made ownership return `false`, which the assertion caught.

## Related
- Issue #1048 (repro) and PR #1089 (merged), which fixed both the main-loop clobber and — as a follow-up commit on the same branch — the legacy-sweep gap described here.
- PR #2228, which retired the converter and installer commands and left the guard in `src/utils/legacy-backup.ts`.
