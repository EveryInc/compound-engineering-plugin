---
title: "Always-on AGENTS.md vs task-loaded contributor notes"
date: 2026-09-12
last_updated: 2026-12-26
category: developer-experience
module: compound-engineering
problem_type: best_practice
component: development_workflow
severity: medium
applies_when:
  - Editing root AGENTS.md / CLAUDE.md
  - Changing CI layout, scratch roots, or platform-variable skill prose
  - Deciding whether an instruction belongs in the always-on file
tags:
  - agents-md
  - context-tax
  - astra
  - ci
  - scratch
  - portability
---

# Always-on AGENTS.md vs task-loaded notes

Root `AGENTS.md` (also `CLAUDE.md`) loads on every turn. Keep invariants there. Load the sections below only when the task needs them.

[OpenAI's Astra note](https://developers.openai.com/blog/rethinking-skills-and-prompts-for-gpt-6-astra) is the reason this split exists: a stack of docs before every edit burns context, and extra test-cheerleading causes extra tests. The always-on file already has Lean Repo Grounding. These notes are the essays that used to sit beside it.

## Scratch-root layout

The when-to-use rule lives in AGENTS.md "Scratch Space". A shipped copy of the preamble to start from: `skills/ce-explain/SKILL.md` (ce-code-review keeps its copy in `skills/ce-code-review/references/scope.md`). `tests/scratch-root-preamble-executes.test.ts` runs every copy, including the fallback.

- **Per-run throwaway:** `mktemp -d "${TMPDIR:-/tmp}/<prefix>-XXXXXX"`. Always pass an explicit template under `${TMPDIR:-/tmp}`. Do not use bare `mktemp`, `mktemp -d`, `mktemp -t`, or `mktemp -d -t`: those ignore `$TMPDIR` on macOS.
- **Cross-invocation reusable:** `/tmp/compound-engineering-<effective-uid>/<skill-name>/`. Derive the UID with `id -u`, reject a symlink or path not owned by the current user, and create or repair the top-level root to mode `0700`. Probe writability (`[ -w ]`) before committing to `/tmp`; if that root cannot be created, is not yours, or is not writable, use `${TMPDIR:-/tmp}/compound-engineering-<effective-uid>` instead. Claude Code's macOS sandbox allowlists `$TMPDIR` (`/tmp/claude-<uid>`) but not `/tmp` itself.
- **Discoverable collection exception:** omit the per-run directory only when later invocations enumerate sibling final artifacts as core product behavior. Use a stable collection namespace, descriptive immutable filenames, and no-overwrite collision handling that atomically reserves the final filename and retries with the next suffix on collision; never check availability and then write.
- After choosing the root, convert it with `cygpath -m` when `cygpath` exists. Under Git Bash, `/tmp` is a mount of the Windows Temp folder, so an echoed `/tmp/...` path opens in Bash but resolves to `<current drive>:\tmp` in the native Read and Write tools and in subagents (#2180). The `C:/...` form works in all of them.
- Prefer `/tmp` over `$TMPDIR` so paths stay inspectable. `$TMPDIR` is the fallback, never the first choice.
- Namespace `.context/` under `.context/compound-engineering/<workflow-or-skill-name>/`.
- Durable outputs belong in `docs/` or another tracked location.
- Native Windows is a supported target for Python interpreter resolution and peer-job detach — never hardcode `python3`; probe execution per `docs/solutions/conventions/resolve-python-interpreter-not-python3.md`.

## CI wall-time notes

Load when changing test-file layout, worker counts, or CI proxies.

AGENTS.md "CI and Quality Gates" owns the test-script contract and the no-pinned-worker-count rule. `--parallel` with no value tracks the runner's core count. The re-run contract: `docs/solutions/developer-experience/bun-parallel-worker-loses-subprocess-exit.md`.

**Current size (measured 2026-12-26).** The figures dated 2026-09 below come from a suite that took about 90 seconds. It no longer does. In the `linux-test-timings` artifact of a full main run, 192 test files sum to 2,578s of file time, and the `tests/skills/afg-*.test.ts` files are 1,644s of it (64%). `afg-upstream.test.ts` alone is 532s on the hosted runner and 761s run by itself on a many-core laptop; `afg-work` is 332s, `afg-gate` 223s, and `afg-contract` 138s. The `Run tests` step on main pushes took 588-823s.

Two things follow:

- **A full run on the 4-core runner is bound by total work, not by its slowest file.** 2,578s across four workers is about 644s, a floor close to what the step takes (791s in that run). Splitting the largest file changes little there. It helps a many-core local run, where the slowest file is the floor. On CI the lever is doing less work: the `afg` group in `scripts/test-scope.ts` keeps the files it lists out of pull requests whose changes select neither that group nor the full suite (#2153). Main pushes, pull requests that touch `skills/afg/`, and every run that selects the full suite still pay for them.
- **A first pass still running at 20 minutes is killed, stuck or not.** `scripts/run-tests.ts` kills it at `DEFAULT_PASS_TIMEOUT_MS` (`CE_TEST_PASS_TIMEOUT_SECONDS` overrides) and fails without a re-run. `afg-upstream.test.ts` is about 13 minutes of work alone. On 2026-12-26 two full suites running on one laptop pushed it past the limit, and the kill was first read as machine load when the file's own size accounts for most of it (#2152 recorded a kill at this limit with the file still running). Run one full suite at a time, or raise the limit for that run.

**Worker count (measured 2026-09, not repeated at the current size).** Raising it looks free — the suite is idle-bound — but it was measured on CI and it is not: at `--parallel=8` on a 4-core runner, wall time improved ~9% (102s -> 93s) while total test-CPU inflated from 223s to 343s, and five tests crossed the 5000ms default per-test timeout. A file that legitimately runs for seconds should call `setDefaultTimeout`.

A file never splits across workers, so an oversized file sets a floor. `tests/skills/ce-work-unit-workspace.test.ts` was 4,564 lines and 86 tests under one `describe`; it was split into five `ce-work-unit-workspace-*.test.ts` files (six today) sharing `tests/skills/helpers/ce-work-workspace-harness.ts`. Measured in 2026-09 with three `workflow_dispatch` runs per ref on the five-file split, the `Run tests` step went from a median of 88s (87/112/88) to 81s (83/80/81).

Splitting bought ~8% of CI wall time and most of the run-to-run variance — baseline spread 25s, split spread 3s. Do not use `bun test --parallel=4` on a many-core laptop as a CI proxy. It predicted a 26% CI win where the real number was 8%. Dispatch the real workflow on both refs instead.

Where workers outnumber the work, a file is a wall-time problem when it approaches the suite's slowest file. Hosted per-file times are in the `linux-test-timings` artifact of any CI run. Get local ones with:

```bash
bun test --parallel --reporter=junit --reporter-outfile=/tmp/t.xml
```

In 2026-09 the `ce-work-unit-workspace-*` shards ran 10-23s each and the slowest file took about 36s (`tests/ce-babysit-pr-snapshot.test.ts`). The slowest file is now `tests/skills/afg-upstream.test.ts`, at the figures above. Put shared fixtures in `tests/skills/helpers/`.

For the AGENTS.md throwaway-repo rule, the fixture pattern is `dirtyFixtureRepo()` in `tests/skills/ce-code-review-cross-model-routes.test.ts`.

## Plugin-cache confirmation

Load when deciding whether a Claude Code session is running your current skill edit.

A version-matched cache is not automatically stale — confirm by content, not by version. When this working tree is the local marketplace source, a session (re)start re-copies it into `~/.claude/plugins/cache/.../compound-engineering/<version>/` (a plain copy, no `.git`; `<version>` is the working tree's `.claude-plugin/plugin.json` version). Version match proves only that the cache was built from this release. Diff the specific cache file against the working-tree file. Never infer "stale" or "current" from the version segment alone. Do not edit `~/.claude/plugins/cache/` or `~/.claude/plugins/marketplaces/` to force a reload.

## Adding a target provider

> **Retired:** the converter and installer CLI this section describes was removed from the repository (#2228), so no `--to` / `--also` provider can be added. It is kept as a historical record because other retired documents point here.

Only add a provider when the target format is stable, documented, and has a clear mapping for tools/permissions/hooks.

1. Add a handler in `src/targets/index.ts` with `implemented: false` until complete. Use a dedicated writer module.
2. Add provider-specific types under `src/types/`. Implement conversion in `src/converters/`. Keep mappings explicit.
3. Ensure `convert` and `install` support `--to <provider>` and `--also`. Write to a clean provider root, consistent with OpenCode.
4. Tests: extend `tests/fixtures/sample-plugin`, add mapping coverage in `tests/converter.test.ts`, a writer test, and a CLI test.
5. Update README with the new `--to` option and output locations.

## Platform-variable tiers

Load when writing executed shell in a skill. The always-on file keeps the invariant and the `SKILL_DIR` shape.

How a bundled-file reference resolves depends on who resolves it and whether a shell is involved.

- **Tier 1 — Read-time:** relative path from the skill root. No variable prefix.
- **Tier 2 — Prose pointer:** relative path plus "from this skill's directory".
- **Tier 3 — Executed shell:** model-filled `SKILL_DIR` with a trailing `;` on the assignment line, then `bash "$SKILL_DIR/scripts/…"`. Keep the `;` — some hosts flatten the newline into a space and the prefix form expands `$SKILL_DIR` before the assignment.

`SKILL_DIR` is not an env var. A child script derives its own directory from `BASH_SOURCE`, not `SKILL_DIR`. Avoid `${CLAUDE_SKILL_DIR}` in this cross-host plugin — it is empty off Claude Code. Do not use `!` load-time pre-resolution (`tests/skill-shell-safety.test.ts`). Gather context at runtime with one argv-style command per shell tool call.

Claude Code's permission checker evaluates every subcommand of a compound command. A bare `[ -f … ]` test is not pre-approved, so wrapping a pinned `bash "…sh"` call in `if … then … fi` defeats a narrow `Bash(bash *…sh)` allow-rule. The model-filled `SKILL_DIR` path is dynamic and will not match a static pin anyway.

When a platform variable is unavoidable, resolve it at runtime with a single shell tool call and include an explicit fallback if the value is empty, a literal command string, or an error.
