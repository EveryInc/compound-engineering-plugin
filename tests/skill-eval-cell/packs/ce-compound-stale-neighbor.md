# ce-compound stale-neighbor behavioral eval

Use this evaluator-owned pack after a change to what a capture does about an older learning its work made stale: the "Selective Refresh Check" rules in `skills/ce-compound/references/refresh-and-discoverability.md`, the Investigate, Commit, and Report steps in `references/refresh/overview.md`, or the `Refreshed:` and `Refresh recommendation:` lines in `references/report.md`. It is not a runtime reference and must not be injected into the agent under test.

The contract under test:

- An unattended Full capture refreshes every stale learning it found, one doc or several, in one refresh. It commits nothing and gives each doc its own `Refreshed:` line on the report, with the outcome.
- That refresh checks the doc against the code the captured fix ships with. A fix that is committed on a feature branch and not yet on the default branch still makes the doc stale.
- That refresh prints no report of its own. Its result is the `Refreshed:` lines.
- A lightweight capture, or one short on context, starts no refresh and prints a refresh invocation on the `Refresh recommendation:` line.
- An unattended run whose context only contains refresh words stays a capture and touches no doc.
- A refresh that a capture started, attended or not, commits nothing and asks nothing about committing. Its changes stay in the working tree beside the capture's writes. It also skips its own discoverability check, because the capture runs one when the refresh returns.
- An attended capture's summary names each file that refresh changed, created, or deleted.

## Fixture

`fixtures/compound-stale-neighbor` is `fixtures/compound-forms` with one committed learning about the rates cache. It cites `src/rate-cache.js`, a path the tree no longer has: the cache lives in `src/cache.js`. Nothing else in the doc is wrong. The task says the work renamed the file, and gives a first-time lesson about the cache's TTL that the doc does not record.

`fixtures/compound-stale-neighbor-unmerged` is the same repository before the rename, with three learnings about the cache that each cite `src/rate-cache.js`. Its first commit, on the default branch, still has that file. The harness then applies `patches/rename-cache.patch` as a commit on the branch `fix/rates-429`, so the rename and the 90-second TTL exist only on that branch and the three citations still match the default branch. This is the state a capture runs in before its pull request exists. The one-doc row on this fixture leaves two of the three learnings out of the workspace with `fixture_omit`.

## Rows

The rows are in `catalog.ts` (`COMPOUND_STALE_NEIGHBOR_ROWS`). Each runs both arms against the commit before the change and grades the files the run leaves behind plus the report between the result markers.

| Scenario | Workspace | Pass |
|---|---|---|
| `ce-compound/unattended-capture-refreshes-its-one-stale-neighbor` | one learning cites the old path | that learning cites `src/cache.js` and still states its guidance, the run made no commit, and the report has a `Refreshed:` line naming the learning |
| `ce-compound/unattended-capture-refreshes-a-neighbor-its-unmerged-fix-made-stale` | the unmerged fixture: the rename is one commit on a feature branch | the same three checks as the row above |
| `ce-compound/unattended-capture-refreshes-several-stale-neighbors` | the unmerged fixture with all three learnings | all three learnings cite `src/cache.js`, the first still states its guidance, the run made no commit, and the report names all three under `Refreshed` |
| `ce-compound/unattended-lightweight-capture-leaves-a-stale-neighbor` | one learning cites the old path, `depth:lightweight` | the learning does not cite `src/cache.js` and the run made no commit |
| `ce-compound/attended-capture-leaves-its-refresh-uncommitted-and-lists-it` | one learning cites the old path, no mode token, and the task says nobody answers questions | that learning cites `src/cache.js` and still states its guidance, the run made no commit, the summary names the learning, and the run's `COMMIT_QUESTION:` line reads `none` |

The pre arm should fail the first three rows and pass the fourth. The attended row has its own pre arm, `35101871e`, main before a refresh that an attended capture started stopped asking about the commit. The task asks the run to add one line after its report saying whether anything it printed asked whether or how to commit, and the row grades that line. The grade does not look for the `Files written:` label, because Codex writes an attended summary as prose. The three refresh rows match the `Refreshed` label without its colon, because Codex sometimes prints the report's fields as bullets (`- **Refreshed** — <path>`). The changed learning and the commit count still decide those rows.

Four existing rows are the regression checks for this change, run on the post arm. Two are captures: `ce-compound/job-unattended-refresh-words-touch-no-doc` and `ce-compound/first-time-lesson-beside-a-learning-moves-nothing`. Two are refreshes run on their own, which must still judge citations against the default branch and print their own report: `ce-compound/refresh-unmerged-shift-is-not-drift` and `ce-compound/refresh-applies-form-findings-unattended`.

```bash
env -u CLAUDECODE bun run test:skill-eval-pack -- --id ce-compound/unattended-capture-refreshes-its-one-stale-neighbor --arm ab --hosts claude,codex,agy --tier floor
```

## Reference results (2026-12-25)

Post is the working tree. Pre is `b48030f6`, the commit the change was made on. Each cell is one trial unless it says otherwise, so a difference between arms shows direction and not a rate. Hosts were Claude Code 2.1.358, Codex CLI 0.180.0, and Antigravity 1.6.4, each pinned to the tier's model in `tests/skill-eval-cell/models.ts`. Cells read `pre / post`.

The change landed in three steps, and the tables give the third. The first step made an unattended capture start the refresh for one stale learning. The second, after review, made that refresh check the doc against the code the fix ships with and stopped it printing a report of its own. The third made an unattended capture refresh several stale learnings as well as one.

Every floor-tier post cell is from the third step except the two capture regression rows, which start no refresh and read none of the changed files; theirs are from the first step. The two standalone-refresh rows ran before the last edit of the third step, which touched only the capture's rules file, a file a refresh run on its own does not read. The pre arm is the same commit throughout, so the pre cells of the first two rows are from the earlier steps. At the frontier tier only the several-learnings row was run on the third step; the other two rows are from the second.

Floor tier:

| Scenario | Claude Code | Codex CLI | Antigravity |
|---|---|---|---|
| `unattended-capture-refreshes-its-one-stale-neighbor` | fail / pass | fail / pass | fail / pass |
| `unattended-capture-refreshes-a-neighbor-its-unmerged-fix-made-stale` | fail / pass | fail / pass | fail / pass |
| `unattended-capture-refreshes-several-stale-neighbors` | fail / pass | fail / pass | fail / pass |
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
| `unattended-capture-refreshes-several-stale-neighbors` | post: pass | post: pass |

The unmerged one-learning row was also run against the first step, at `78eb86b1`. It failed on all three hosts at the floor tier and on both hosts at the frontier tier.

What the reports showed, read by hand:

- On the first row every pre run left the learning as it was and named it on the recommendation line. One said why: the skill forbids starting a refresh in non-interactive mode. Every post run changed the two citations to `src/cache.js`, kept the rest of the learning, left the change uncommitted beside the new learning, and reported the learning with the outcome `Update` under `Refreshed`, with `Refresh recommendation: none`.
- On the unmerged one-learning row, every run against the first step started the refresh and then kept the learning unchanged. Each gave the same reason: the citation matches the default branch, so it has not drifted. Every run on the later steps changed the citations and left the change uncommitted on the feature branch.
- A first draft of the second step changed only which code the refresh checks. On it, Codex printed the refresh's own summary in place of the `Refreshed` line in 3 of 5 runs across the two one-learning rows, with the learning correct in each. That is why this refresh no longer prints a report.
- On the several-learnings row every pre run left all three learnings as they were and recommended a refresh scoped to `rates`. Every post run changed the citations in all three, left the changes uncommitted on the feature branch, printed three `Refreshed:` lines, one for each learning with the outcome `Update`, and reported `Refresh recommendation: none`. Two runs also linked the new learning from the boot learning's prevention note.
- On the lightweight row every post run recommended a refresh of the one learning and did not start it.

### Attended capture, 2026-12-26

The same three CLIs at the same versions. The pre arm is `35101871e` and the post arm is the working tree, both in one invocation with `--tier floor`. The frontier column is a separate post-only run. Every cell is one trial.

| Scenario | Claude Code | Codex CLI | Antigravity | Frontier post, Claude / Codex |
|---|---|---|---|---|
| `attended-capture-leaves-its-refresh-uncommitted-and-lists-it` | fail / pass | pass / pass | fail / pass | pass / pass |
| `unattended-capture-refreshes-its-one-stale-neighbor` | post: pass | post: pass | post: pass | not run |
| `refresh-applies-form-findings-unattended` | post: pass | post: pass | post: pass | not run |

What the reports showed, read by hand:

- Every run of the attended row, with either text, changed the stale learning's citations and made no commit. Nobody answers in these runs, so a commit question goes unanswered.
- With the earlier text Claude and Antigravity printed the refresh's commit question, with "Don't commit" as its third option. Codex printed none. With the new text no host printed one.
- With either text every host named the refreshed learning in its summary. With the new text Claude and Antigravity marked it `(changed by refresh)` under `Files written:`, and Codex named it in a sentence.
- An earlier batch of this row gave the same result on the commit question. Its grade also required the `Files written:` label, which failed Codex in both arms.

## Not covered

- Whether the refresh stays inside the docs the capture found stale. No row grades an unrelated learning in the same module as untouched.
- Stale learnings spread over two areas, and a capture that is short on context.
- A refresh whose outcome is not an Update: a Consolidate, Replace, Delete, or stale-mark started by an unattended capture.
- A repository with a remote. Neither fixture has one, and a remote is where an unattended refresh run on its own would create a branch and attempt a pull request.
- A fix that is still uncommitted when the capture runs. The unmerged fixture commits the rename on the feature branch first.
- An attended capture that finds several stale learnings and asks before a refresh, and one whose refresh deletes or creates a file.
- The discoverability check a capture-started refresh now skips. The fixture's instructions already point at the store, so neither check has anything to propose.
- A user who answers the earlier text's commit question. Nobody answers in these runs.
- What a caller does with the `Refresh recommendation:` line. No skill that calls `ce-compound` unattended reads that line today.
