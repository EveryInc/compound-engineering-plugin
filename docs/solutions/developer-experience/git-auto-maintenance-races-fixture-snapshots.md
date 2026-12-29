---
title: "Git auto-maintenance detaches after fixture commits and local pushes and races replay snapshots"
date: 2026-12-29
category: developer-experience
module: test-suite
problem_type: test_failure
component: testing_framework
symptoms:
  - "ENOENT on origin.git/objects/maintenance.lock inside tests/helpers/afg-replay.ts during snapshot traversal right after new World(null)"
  - "Failure disappears when the CI job is rerun unchanged"
  - "GIT_TRACE2_EVENT on World commit and push records commit/maintenance and push/receive-pack/maintenance running git maintenance run --auto --quiet --detach"
root_cause: test_isolation
resolution_type: test_fix
severity: medium
tags:
  - git
  - git-maintenance
  - flaky-tests
  - test-isolation
  - afg-replay
  - receive-pack
---

# Git auto-maintenance detaches after fixture commits and local pushes and races replay snapshots

## Problem

AFG tests snapshot fixture directories immediately after setup steps via `replay()` in `tests/helpers/afg-replay.ts`. Even with `GIT_CONFIG_NOSYSTEM=1` and `GIT_CONFIG_GLOBAL=/dev/null`, Git's built-in defaults keep automatic background maintenance enabled. After a local push into bare `origin.git`, `git-receive-pack` spawns `git maintenance run --auto --quiet --detach`, which detaches before acquiring and unlinking `<root>/origin.git/objects/maintenance.lock`, racing `entries()` (`readdirSync` followed by `lstatSync`) and failing with `ENOENT`.

## Symptoms

- `ENOENT` on `<root>/origin.git/objects/maintenance.lock` at `lstatSync` in `entries()` (`tests/helpers/afg-replay.ts`) while snapshotting `new World(null)` in `tests/skills/afg-policy.test.ts`.
- Rerunning the job unchanged passes because the race window between `readdirSync` seeing `maintenance.lock` and the detached `git maintenance` process unlinking it is sub-millisecond.
- Running `World` commit and push with `GIT_TRACE2_EVENT` deterministically shows `git maintenance run --auto --quiet --detach` under both `commit/maintenance` and `push/receive-pack/maintenance`, entering `maintenance/detach` even on a brand-new one-commit repository.

## What Didn't Work

- **Relying on `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`:** That isolates user and system config, leaving Git's built-in defaults active (`maintenance.auto=true`, `maintenance.autoDetach=true`, `gc.auto=6700`, `gc.autoDetach=true`, `receive.autogc=true`).
- **Passing overrides only via `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_*` / `GIT_CONFIG_VALUE_*`:** `git push` strips local-repo config env vars (`GIT_CONFIG_COUNT` / `GIT_CONFIG_PARAMETERS`) before spawning `git-receive-pack` on a local bare remote, so `origin.git` still launches `push/receive-pack/maintenance --detach`.
- **Ignoring `maintenance.lock` or swallowing `ENOENT` in `tests/helpers/afg-replay.ts`:** Weakens every-byte snapshot semantics and can hide real filesystem errors without stopping detached background Git processes from mutating fixture repos during tests.

## Solution

Point `World`'s isolated fixture environment in `tests/helpers/afg-world.ts` at a real fixture gitconfig file inside `HOME` (`<root>/home/.gitconfig`), written before the first `git init`, that disables auto-maintenance and auto-gc across both working repos and bare remotes:

```ini
[maintenance]
	auto = false
	autoDetach = false
[gc]
	auto = 0
	autoDetach = false
[receive]
	autogc = false
```

`World.fakeEnv()` sets `HOME` to `<root>/home`, `GIT_CONFIG_NOSYSTEM` to `"1"`, and `GIT_CONFIG_GLOBAL` to `<root>/home/.gitconfig`.

## Why This Works

- **Reaches `git-receive-pack` and bare clones:** Unlike `GIT_CONFIG_COUNT`, both `HOME` and `GIT_CONFIG_GLOBAL` propagate across local `git push` into `git-receive-pack` on bare `origin.git` and automatically apply to bare clones such as `fork.git` in `tests/helpers/afg-fork.ts`.
- **Portable across Git versions:**
  - Git 2.32+: reads `GIT_CONFIG_GLOBAL` directly and ignores user and XDG config.
  - Git < 2.32: ignores `GIT_CONFIG_GLOBAL` and falls back to `$HOME/.gitconfig` (since `World.fakeEnv()` uses an allowlist with no `XDG_CONFIG_HOME`), still loading the same fixture file.
  - Git 2.30+: `maintenance.auto = false` and `maintenance.autoDetach = false` stop `git maintenance run --auto` and detaching across `commit`, `fetch`, `merge`, and `receive-pack`.
  - Older Git (< 2.30) and fallback paths: `gc.auto = 0`, `gc.autoDetach = false`, and `receive.autogc = false` stop `git gc --auto` and `receive-pack` auto-gc; unknown keys are ignored harmlessly by older Git releases.
- **Preserves `replay()` semantics:** `<root>/home/.gitconfig` contains no absolute paths, is copied verbatim with the snapshot, and `replay()` rewrites `GIT_CONFIG_GLOBAL` and `HOME` in `World.env` to each replayed root.

## Prevention

- Regression tests in `tests/afg-replay.test.ts` trace a real `World` commit and push with `GIT_TRACE2_EVENT` (asserting `commit`, `push`, and `receive-pack` ran with zero `maintenance` or `gc` events) and verify the resolved config across `repo`, bare `origin.git`, replayed `World` instances, and the pre-2.32 `HOME` fallback.
- Widened the fixture-repo isolation rule in `tests/CODING_STANDARDS.md` ("Hermetic tests") so future throwaway Git fixtures that walk or snapshot repos disable auto-maintenance and auto-gc via a fixture gitconfig file rather than `GIT_CONFIG_GLOBAL=/dev/null` or `GIT_CONFIG_COUNT`.

## Related Issues

- [global-fsmonitor-makes-the-suite-slow-and-flaky.md](global-fsmonitor-makes-the-suite-slow-and-flaky.md) — another Git background daemon hazard in throwaway test repos (`core.fsmonitor=true`), isolated via a real fixture gitconfig file.
