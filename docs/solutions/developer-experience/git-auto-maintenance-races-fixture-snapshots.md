---
title: "Git auto-maintenance detaches after fixture commits and local pushes and races replay snapshots"
date: 2026-12-29
category: developer-experience
module: test-suite
problem_type: test_failure
component: testing_framework
symptoms:
  - "ENOENT on origin.git/objects/maintenance.lock inside tests/helpers/afg-replay.ts during snapshot traversal after new World(null)"
  - "GIT_TRACE2_EVENT on Apple Git 2.54 shows commit and receive-pack spawning detached maintenance under default config"
root_cause: test_isolation
resolution_type: test_fix
severity: medium
applies_when:
  - Building throwaway Git test fixtures that walk or snapshot repo trees after commits or local pushes
  - Debugging flaky ENOENT errors on Git lock files in test fixture remotes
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

`replay()` in `tests/helpers/afg-replay.ts` snapshots `World` fixture trees by walking directories with `readdirSync` followed by `lstatSync`. Immediately after `new World(null)` pushed to its bare local `origin.git` remote, snapshot traversal failed with `ENOENT` on `<root>/origin.git/objects/maintenance.lock`.

## Verified Reproduction

Measured with `GIT_TRACE2_EVENT` on Apple Git 2.54 during `World` commit and local push:

- **Default fixture env (`GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`):** both `commit` and `push` -> `git-receive-pack` spawned detached `git maintenance run --auto --quiet --detach`.
- **Overrides passed only through `GIT_CONFIG_COUNT`:** `commit` stopped spawning maintenance, but `git-receive-pack` on bare `origin.git` still spawned detached maintenance because `git push` strips `GIT_CONFIG_COUNT` before invoking `git-receive-pack`.
- **Fixture gitconfig file (`HOME=<root>/home`, `GIT_CONFIG_GLOBAL=<root>/home/.gitconfig`):** neither `commit` nor `git-receive-pack` spawned maintenance.

## Risk

- Isolating host config with `GIT_CONFIG_GLOBAL=/dev/null` leaves Git's built-in auto-maintenance defaults enabled.
- Setting overrides only via `GIT_CONFIG_COUNT` leaves local bare remotes (`git-receive-pack`) spawning detached maintenance against the fixture tree.
- Ignoring `maintenance.lock` or swallowing `ENOENT` in `tests/helpers/afg-replay.ts` would weaken full-tree snapshot integrity and leave detached Git processes mutating fixture repos concurrently with tests.

## Lesson

Fixtures that walk or snapshot Git repositories after commits or local pushes must disable auto-maintenance and auto-gc in a fixture gitconfig file reachable via `GIT_CONFIG_GLOBAL` and `HOME` before the first Git command. In this repo, `tests/helpers/afg-world.ts` writes `<root>/home/.gitconfig` before `git init`, and `tests/skills/afg-policy.test.ts` pins the effective config before the first commit and bare remote push as well as on replayed `World` instances.

## Related

- [global-fsmonitor-makes-the-suite-slow-and-flaky.md](global-fsmonitor-makes-the-suite-slow-and-flaky.md) — another Git background process hazard in throwaway test repos isolated via a fixture gitconfig file.
