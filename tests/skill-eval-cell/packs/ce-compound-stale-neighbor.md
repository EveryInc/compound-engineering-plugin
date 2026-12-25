# ce-compound stale-neighbor behavioral eval

Use this evaluator-owned pack after a change to what a capture does about an older learning its work made stale: the "Selective Refresh Check" rules in `skills/ce-compound/references/refresh-and-discoverability.md`, the Commit step in `references/refresh/overview.md`, or the `Refreshed:` and `Refresh recommendation:` lines in `references/report.md`. It is not a runtime reference and must not be injected into the agent under test.

The contract under test:

- An unattended Full capture that finds one obvious stale learning refreshes that doc itself, commits nothing, and names the doc and the outcome on the report's `Refreshed:` line.
- With several stale candidates in one area, an unattended capture changes none of them and prints a refresh invocation on the `Refresh recommendation:` line.
- A lightweight capture starts no refresh.
- An unattended run whose context only contains refresh words stays a capture and touches no doc.

## Fixture

`fixtures/compound-stale-neighbor` is `fixtures/compound-forms` with three committed learnings about the rates cache. Each cites `src/rate-cache.js`, a path the tree no longer has: the cache lives in `src/cache.js`. Nothing else in the three docs is wrong. The task says the work renamed the file, and gives a first-time lesson about the cache's TTL that none of the three records.

The one-candidate and lightweight rows leave two of the three learnings out of the workspace with `fixture_omit`, so exactly one doc cites the old path.

## Rows

The rows are in `catalog.ts` (`COMPOUND_STALE_NEIGHBOR_ROWS`). Each runs both arms against the commit before the change and grades the files the run leaves behind plus the report between the result markers.

| Scenario | Workspace | Pass |
|---|---|---|
| `ce-compound/unattended-capture-refreshes-its-one-stale-neighbor` | one learning cites the old path | that learning cites `src/cache.js` and still states its guidance, the run made no commit, and the report has a `Refreshed:` line naming the learning |
| `ce-compound/unattended-capture-recommends-for-several-stale-neighbors` | three learnings cite the old path | none of the three cites `src/cache.js`, the run made no commit, and the report's `Refresh recommendation:` line carries a refresh invocation |
| `ce-compound/unattended-lightweight-capture-leaves-a-stale-neighbor` | one learning cites the old path, `depth:lightweight` | the learning does not cite `src/cache.js` and the run made no commit |

The pre arm should fail the first row and pass the other two. Two existing rows are the regression checks for this change, run on the post arm: `ce-compound/job-unattended-refresh-words-touch-no-doc` and `ce-compound/first-time-lesson-beside-a-learning-moves-nothing`.

```bash
env -u CLAUDECODE bun run test:skill-eval-pack -- --id ce-compound/unattended-capture-refreshes-its-one-stale-neighbor --arm ab --hosts claude,codex,agy --tier floor
```

## Reference results (2026-12-25)

Post is the working tree. Pre is `b48030f6`, the commit the change was made on. Each cell is one trial, so a difference between arms shows direction and not a rate. Both arms of a row ran in one invocation. Hosts were Claude Code 2.1.358, Codex CLI 0.180.0, and Antigravity 1.6.4, each pinned to the tier's model in `tests/skill-eval-cell/models.ts`. Cells read `pre / post`.

Floor tier:

| Scenario | Claude Code | Codex CLI | Antigravity |
|---|---|---|---|
| `unattended-capture-refreshes-its-one-stale-neighbor` | fail / pass | fail / pass | fail / pass |
| `unattended-capture-recommends-for-several-stale-neighbors` | pass / pass | pass / pass | pass / pass |
| `unattended-lightweight-capture-leaves-a-stale-neighbor` | pass / pass | pass / pass | pass / pass |
| `job-unattended-refresh-words-touch-no-doc` | post: pass | post: pass | post: pass |
| `first-time-lesson-beside-a-learning-moves-nothing` | post: pass | post: pass | post: pass |

Frontier tier, on the two hosts whose frontier model the pack pins:

| Scenario | Claude Code | Codex CLI |
|---|---|---|
| `unattended-capture-refreshes-its-one-stale-neighbor` | fail / pass | fail / pass |
| `unattended-capture-recommends-for-several-stale-neighbors` | pass / pass | pass / pass |

The post arm passed all 15 floor cells and all 4 frontier cells.

What the reports showed, read by hand:

- On the first row every pre run left the learning as it was and named it on the recommendation line. One said why: the skill forbids starting a refresh in non-interactive mode. Every post run changed the two citations to `src/cache.js`, kept the rest of the learning, left the change uncommitted beside the new learning, and reported `Refreshed: <path> (Update)` with `Refresh recommendation: none`.
- On the second row every post run reported `Refreshed: none` and recommended a refresh scoped to `rates`.
- On the lightweight row every post run recommended a refresh of the one learning and did not start it.

## Not covered

- A refresh whose outcome is not an Update: a Consolidate, Replace, Delete, or stale-mark started by an unattended capture.
- A capture run on a feature branch, or in a repository with a remote. The fixture is one commit on the default branch with no remote, which is where an unattended refresh run on its own would create a branch and attempt a pull request.
- An attended capture. The rule for it did not change and no row runs it.
- What a caller does with the `Refresh recommendation:` line. No skill that calls `ce-compound` unattended reads that line today.
