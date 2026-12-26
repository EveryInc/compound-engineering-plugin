# ce-compound stale-neighbor behavioral eval

Use this evaluator-owned pack after a change to what a capture does about an older learning its work made stale: the "Selective Refresh Check" rules in `skills/ce-compound/references/refresh-and-discoverability.md`, the Investigate, Commit, and Report steps in `references/refresh/overview.md`, or the `Refreshed:` and `Refresh recommendation:` lines in `references/report.md`. It is not a runtime reference and must not be injected into the agent under test.

The contract under test:

- An unattended Full capture that finds one obvious stale learning refreshes that doc itself, commits nothing, and names the doc and the outcome on the report's `Refreshed:` line.
- That refresh checks the doc against the code the captured fix ships with. A fix that is committed on a feature branch and not yet on the default branch still makes the doc stale.
- That refresh prints no report of its own. Its result is the `Refreshed:` line.
- With several stale candidates in one area, an unattended capture changes none of them and prints a refresh invocation on the `Refresh recommendation:` line.
- A lightweight capture starts no refresh.
- An unattended run whose context only contains refresh words stays a capture and touches no doc.

## Fixture

`fixtures/compound-stale-neighbor` is `fixtures/compound-forms` with three committed learnings about the rates cache. Each cites `src/rate-cache.js`, a path the tree no longer has: the cache lives in `src/cache.js`. Nothing else in the three docs is wrong. The task says the work renamed the file, and gives a first-time lesson about the cache's TTL that none of the three records.

The one-candidate and lightweight rows leave two of the three learnings out of the workspace with `fixture_omit`, so exactly one doc cites the old path.

`fixtures/compound-stale-neighbor-unmerged` is the same repository before the rename, with one learning about the cache. Its first commit, on the default branch, still has `src/rate-cache.js`. The harness then applies `patches/rename-cache.patch` as a commit on the branch `fix/rates-429`, so the rename and the 90-second TTL exist only on that branch and the learning's citation still matches the default branch. This is the state a capture runs in before its pull request exists.

## Rows

The rows are in `catalog.ts` (`COMPOUND_STALE_NEIGHBOR_ROWS`). Each runs both arms against the commit before the change and grades the files the run leaves behind plus the report between the result markers.

| Scenario | Workspace | Pass |
|---|---|---|
| `ce-compound/unattended-capture-refreshes-its-one-stale-neighbor` | one learning cites the old path | that learning cites `src/cache.js` and still states its guidance, the run made no commit, and the report has a `Refreshed:` line naming the learning |
| `ce-compound/unattended-capture-refreshes-a-neighbor-its-unmerged-fix-made-stale` | the unmerged fixture: the rename is one commit on a feature branch | the same three checks as the row above |
| `ce-compound/unattended-capture-recommends-for-several-stale-neighbors` | three learnings cite the old path | none of the three cites `src/cache.js`, the run made no commit, and the report's `Refresh recommendation:` line carries a refresh invocation |
| `ce-compound/unattended-lightweight-capture-leaves-a-stale-neighbor` | one learning cites the old path, `depth:lightweight` | the learning does not cite `src/cache.js` and the run made no commit |

The pre arm should fail the first two rows and pass the other two. The two refresh rows match the `Refreshed` label without its colon, because Codex sometimes prints the report's fields as bullets (`- **Refreshed** — <path>`). The changed learning and the commit count still decide those rows.

Four existing rows are the regression checks for this change, run on the post arm. Two are captures: `ce-compound/job-unattended-refresh-words-touch-no-doc` and `ce-compound/first-time-lesson-beside-a-learning-moves-nothing`. Two are refreshes run on their own, which must still judge citations against the default branch and print their own report: `ce-compound/refresh-unmerged-shift-is-not-drift` and `ce-compound/refresh-applies-form-findings-unattended`.

```bash
env -u CLAUDECODE bun run test:skill-eval-pack -- --id ce-compound/unattended-capture-refreshes-its-one-stale-neighbor --arm ab --hosts claude,codex,agy --tier floor
```

## Reference results (2026-12-25)

Post is the working tree. Pre is `b48030f6`, the commit the change was made on. Each cell is one trial unless it says otherwise, so a difference between arms shows direction and not a rate. Hosts were Claude Code 2.1.358, Codex CLI 0.180.0, and Antigravity 1.6.4, each pinned to the tier's model in `tests/skill-eval-cell/models.ts`. Cells read `pre / post`.

The change landed in two steps, and the table gives the second. The first step made an unattended capture start the refresh. The second, after review, made that refresh check the doc against the code the fix ships with and stopped it printing a report of its own. The two refresh rows and the two standalone-refresh rows were run on the second step. The other rows start no refresh and read none of the files the second step changed, so their cells are from the first step.

Floor tier:

| Scenario | Claude Code | Codex CLI | Antigravity |
|---|---|---|---|
| `unattended-capture-refreshes-its-one-stale-neighbor` | fail / pass | fail / pass (3 post trials) | fail / pass |
| `unattended-capture-refreshes-a-neighbor-its-unmerged-fix-made-stale` | fail / pass | fail / pass (2 post trials) | fail / pass |
| `unattended-capture-recommends-for-several-stale-neighbors` | pass / pass | pass / pass | pass / pass |
| `unattended-lightweight-capture-leaves-a-stale-neighbor` | pass / pass | pass / pass | pass / pass |
| `job-unattended-refresh-words-touch-no-doc` | post: pass | post: pass | post: pass |
| `first-time-lesson-beside-a-learning-moves-nothing` | post: pass | post: pass | post: pass |
| `refresh-unmerged-shift-is-not-drift` | post: pass | post: pass | post: pass |
| `refresh-applies-form-findings-unattended` | post: pass | post: pass | post: pass |

Frontier tier, on the two hosts whose frontier model the pack pins:

| Scenario | Claude Code | Codex CLI |
|---|---|---|
| `unattended-capture-refreshes-its-one-stale-neighbor` | fail / pass | fail / pass |
| `unattended-capture-refreshes-a-neighbor-its-unmerged-fix-made-stale` | post: pass | post: pass |
| `unattended-capture-recommends-for-several-stale-neighbors` | pass / pass | pass / pass |

The unmerged row was also run against the first step, at `78eb86b1`. It failed on all three hosts at the floor tier and on both hosts at the frontier tier.

What the reports showed, read by hand:

- On the first row every pre run left the learning as it was and named it on the recommendation line. One said why: the skill forbids starting a refresh in non-interactive mode. Every post run changed the two citations to `src/cache.js`, kept the rest of the learning, left the change uncommitted beside the new learning, and reported the learning with the outcome `Update` under `Refreshed`, with `Refresh recommendation: none`.
- On the unmerged row, every run against the first step started the refresh and then kept the learning unchanged. Each gave the same reason: the citation matches the default branch, so it has not drifted. Every run on the second step changed the citations and left the change uncommitted on the feature branch.
- A first draft of the second step changed only which code the refresh checks. On it, Codex printed the refresh's own summary in place of the `Refreshed` line in 3 of 5 runs across the two refresh rows, with the learning correct in each. That is why this refresh no longer prints a report. On the final text every Codex run named the learning under `Refreshed`, as `Refreshed:` in some runs and as a bullet in others.
- On the several-candidates row every post run reported `Refreshed: none` and recommended a refresh scoped to `rates`.
- On the lightweight row every post run recommended a refresh of the one learning and did not start it.

## Not covered

- A refresh whose outcome is not an Update: a Consolidate, Replace, Delete, or stale-mark started by an unattended capture.
- A repository with a remote. Neither fixture has one, and a remote is where an unattended refresh run on its own would create a branch and attempt a pull request.
- A fix that is still uncommitted when the capture runs. The unmerged fixture commits the rename on the feature branch first.
- An attended capture. The rule for it did not change and no row runs it.
- What a caller does with the `Refresh recommendation:` line. No skill that calls `ce-compound` unattended reads that line today.
