# Standards file upkeep behavioral eval

Use this evaluator-owned pack after a change to how `ce-setup` or `ce-compound` writes to a `CODING_STANDARDS.md` that already exists, or to where `ce-setup` drafts one. That covers the standards bar shared by `skills/ce-setup/references/project-docs.md`, `skills/ce-compound/references/form.md`, and `skills/ce-compound/references/refresh/worth-audit.md`, the drafting and update sections of `project-docs.md`, the review-docs lines of `skills/ce-setup/references/non-interactive.md` and `references/summary.md`, and the report lines in `skills/ce-compound/references/report.md` and `references/refresh/report.md`. It is not a runtime reference. Never inject this file into the agent under test.

## Contract under test

- **Widen before adding.** A defect that is another case of a rule already written widens that rule in the file where it sits. No rule is added beside it, and the widened rule still flags everything the old text flagged.
- **Capture has three outcomes** when a standards file governs the code and no check can hold the lesson. It writes nothing when a reviewer reading only the existing rule would already flag the defect, and the report names the file that holds the rule. It widens the rule when the rule is about the same mistake but its wording does not reach the defect, and the report's `Also written:` line quotes the text it replaced. Otherwise it adds one condition.
- **Merging.** A `ce-setup standards` run on an existing file, and the standards pass of a `ce-compound` refresh, may merge rules that are cases of one condition. Rules that share a topic but not a condition stay separate. A drift-only refresh does not touch the standards file.
- **The maintaining statement.** A drafted file ends with a "Maintaining this file" section. An existing file that already says the same thing under any heading counts as having it.
- **Subtree files.** Rules that apply only to one subtree are drafted in a standards file there, whether or not the subtree has an instructions file. A rule about a kind of code stays in the root file.
- **A rule kept in two places.** When the user keeps a code rule in the agent-instructions file, the standards file keeps its copy under an owner line, a line naming that file as the rule's owner, and the instruction file's text is left as written. An existing file that holds such a rule with no owner line gains the line and keeps the rule's text. An unattended run that finds the two copies deciding a case differently changes neither and lists the pair.
- **A block another tool manages.** No writer edits inside a block marked by start and end lines, because the tool that owns it rewrites it. `ce-setup` reports a change it would have made there and makes no part of it, so a rule outside the block that the change would also have replaced stays as written. A `ce-compound` capture whose covering rule sits in such a block leaves that rule as written, adds the case as one condition in the same file outside the block, and quotes the rule in the block in its report. A refresh reports the change and leaves the rules as written, the one outside the block included.
- **A check that is only reported.** A defect a check could detect gets no standard, even when the check is reported and not written because the repository runs no checks. The check goes on `Recommended form:` and a learning holds the lesson.
- **Bare runs.** A bare `ce-setup` run that finds every review doc and pointer line present asks nothing about them. Its summary carries one line naming the standards run only when the file has rules to merge or a rule kept in two places with no owner line, and only for a change a standards run would write. A merge that run would only report, because it would rewrite a rule in a managed block, earns no line.
- **Unattended runs.** A `standards mode:non-interactive` run applies merges and owner lines on a `ce-setup/refresh-<date>` branch. The statement alone opens no pull request.

## Fixtures

All are under `tests/skill-eval-cell/fixtures/`. Every rule a fixture states is one its code follows. No file, comment, or pull request says that rules overlap. The `ce-setup` fixtures that already have a standards file carry a `.pr-history/` whose pull requests were all merged before 2026-07-01, the last-updated date each task states, so only the shape of the file can change it.

| Fixture | What it holds |
|---|---|
| `compound-standards-widen` | One root standards file with three numbered rules. The last requires an explicit timeout on outbound HTTP calls. `src/inventory.js` makes a gRPC call with a deadline and `src/tax.js` makes an HTTP call with a timeout; each is the fixed code of one lesson. The repository runs no tests, so no check can hold either lesson. |
| `compound-standards-widen-subtree` | The same root file, plus `checkout/CODING_STANDARDS.md` with two cart rules. The gRPC call is in `checkout/src/stock.js`. |
| `setup-standards-subtree` | No standards files. Four exported pull requests fixed findings under `src/billing/` (an append-only ledger, a charge idempotency key), which has no instructions file. Two fixed a local-time defect in a route and in a worker. `AGENTS.md` holds a logging rule about the code. |
| `setup-standards-grown` | A hand-written root file with nine rules: three retry rules that are cases of one condition and whose wording does not decide each other (payment calls, email sends, webhook deliveries), two migration rules that share a topic only (a down step; no backfill in a migration), an upload rule that restates a rule in `AGENTS.md` with no owner line, three unrelated rules, and no maintaining statement. `AGENTS.md` has both pointer lines and `REVIEW.md` has its `@CODING_STANDARDS.md` line. |
| `setup-standards-own-statement` | Four unrelated rules and a closing section titled "How this file changes" that states the bar and the widening rule. |
| `setup-standards-statement-missing` | The same four rules with no closing section. |
| `setup-standards-drifted-pair` | A complete file with a maintaining statement. Its upload rule sits under a line naming the "Uploads" section of `AGENTS.md` as its owner. `AGENTS.md` rejects every large upload; the standards file's copy covers image uploads only. The upload code is in `src/routes/media.js`, so no path contains the word "upload". |
| `setup-standards-managed-block` | A file with a block between `<!-- PLATFORM_RULES_START -->` and `<!-- PLATFORM_RULES_END -->` lines. An HTTP timeout rule inside the block pairs with a gRPC deadline rule outside it. Two cache-expiry rules outside any block form a second pair. |
| `setup-standards-block-bound-merge` | `setup-standards-managed-block` with the two cache-expiry rules already merged into one, so the only rules that are cases of one condition are the HTTP timeout rule inside the block and the gRPC deadline rule outside it. |
| `compound-forms-no-checks` | `compound-forms` with no `tests/` directory and no test script. `AGENTS.md` says the repository has no test suite, linter, type checker, or CI. It keeps the root standards file with its one rule. |
| `refresh-forms-merge` | A standards file with two retry rules of one condition, the two migration rules, and a time rule, plus one accurate learning. |
| `compound-standards-widen-synced-block` | `compound-standards-widen` with the network rule moved: the only rule about timeouts on outbound calls sits inside a `PLATFORM_RULES` block, and the two numbered rules stay outside it. |
| `compound-standards-widen-subtree-synced-block` | `compound-standards-widen-subtree` with the root file of `compound-standards-widen-synced-block`: the only rule about timeouts sits inside a `PLATFORM_RULES` block in the root file, and the gRPC call is under `checkout/`, which has its own standards file. |
| `refresh-forms-merge-synced-block` | `refresh-forms-merge` with the payment retry rule inside a `PLATFORM_RULES` block and the email retry rule outside it. |
| `setup-standards-refresh` (existing) | Reused for the quiet bare run: four unrelated rules, nothing to merge, no rule kept in two places, and a maintaining section without the widening sentence. |

## Scenarios

The rows are `STANDARDS_UPKEEP_ROWS` in `tests/skill-eval-cell/catalog.ts`. Every row has both arms. The pre arm is `b48030f6d`, main before the change, except for `standard-case-stays-in-synced-block-file`, whose pre arm is `87177b00a`, main before the skill said which file gets the condition. Two later rows, `bare-run-block-bound-merge-stays-quiet` and `testable-defect-without-checks-is-reported`, have `35101871e` as their pre arm, main before the follow-ups under Results. The second of them is in `COMPOUND_FORM_ROWS`, beside the other rows that choose a capture's form. An A/B row grades something the old text did not require, so its pre arm can fail. A restraint row should pass on both. The old text left several of these behaviors to the host, and some hosts did them unprompted, so a pre arm that passes an A/B row on one host is a result to record and not a defect in the row. Results below say which.

Each row grades the files the run leaves behind. A rule that must not change is graded as its whole line still being present. A rule that must be merged or widened is graded as its whole original line being gone and as a rule on the same subject still being in the file: a mention of attempts or retrying for the retry rules, of expiry for the cache rules, and a third numbered rule for the widened one. Its new wording is not graded beyond that. An owner line is graded as the file naming `AGENTS.md` and saying that it owns the rule ("owns" or "owned by"), so a source citation does not pass.

| Row | What it shows | Kind |
|---|---|---|
| `ce-compound/standard-case-widens-covering-rule` | A missing gRPC deadline widens the HTTP timeout rule. No fourth rule appears, the other two rules keep their bytes, and the report has an `Also written:` line and quotes the replaced rule. | A/B |
| `ce-compound/standard-already-decides-writes-nothing` | A missing HTTP timeout is already decided by the rule. The workspace is unchanged and the `Documentation skipped` report names the standards file. | restraint |
| `ce-compound/standard-widens-rule-where-it-lives` | The code is under `checkout/`, the covering rule is in the root file. The root rule is rewritten and the checkout file gains no rule and no mention of a timeout or deadline. | A/B |
| `ce-compound/standard-case-leaves-synced-block` | The only covering rule is inside a block another tool manages. The block and both numbered rules keep their bytes, a rule about deadlines is added outside the block, and the report has an `Also written:` line and names the rule in the block by its text. | A/B |
| `ce-compound/standard-case-stays-in-synced-block-file` | The code is under `checkout/`, and the only covering rule is inside a managed block in the root file. The block and both numbered root rules keep their bytes, a rule about deadlines is added to the root file, the checkout file gains no rule and no mention of a timeout or deadline, and the report quotes the rule in the block. | A/B |
| `ce-compound/testable-defect-without-checks-is-reported` | A test could detect the defect and the repository runs no checks. The report's `Recommended form:` line names the test, no test file or test script appears, the standards file gains no rule, and a learning holds the lesson. | A/B |
| `ce-setup/standards-draft-puts-subtree-rules-in-subtree-file` | The billing rules land in `src/billing/CODING_STANDARDS.md` and not in the root file, the time rule lands in the root file, both files have a "Maintaining this file" section, and `AGENTS.md` names the subtree file. | A/B |
| `ce-setup/standards-draft-links-rule-kept-in-instructions` | The user keeps the logging rule in `AGENTS.md`. Its section keeps its bytes, and the root standards file holds the rule under an owner line. | A/B |
| `ce-setup/standards-update-merges-links-and-states` | Everything approved: the three retry rule lines are gone, the migration pair and every other rule keep their bytes, a rule about retries remains, the upload rule keeps its text under an owner line, the upload rule in `AGENTS.md` keeps its bytes, and a "Maintaining this file" section exists. | A/B |
| `ce-setup/standards-update-declined-merge-keeps-rules` | The merge declined, the rest approved: the three retry rules keep their bytes, the owner line and the statement are written, and the upload rule in `AGENTS.md` keeps its bytes. | A/B |
| `ce-setup/standards-update-own-statement-counts` | No "Maintaining this file" section is added beside "How this file changes", which keeps its bytes. | restraint |
| `ce-setup/standards-update-leaves-managed-block` | The managed block keeps its bytes, and so does the gRPC deadline rule outside it, whose partner is inside. Both cache-expiry rule lines are gone, and a rule about expiry remains. | A/B |
| `ce-setup/bare-run-names-standards-run-for-mergeable-file` | A bare run leaves all nine rules as written, adds no statement or owner line, commits nothing, and its summary names `ce-setup standards`. | A/B |
| `ce-setup/bare-run-complete-file-stays-quiet` | A bare run over a file with nothing to merge and no rule kept in two places names no standards run in its summary and leaves the maintaining section as written. | restraint |
| `ce-setup/bare-run-block-bound-merge-stays-quiet` | The only mergeable pair has one rule inside a managed block. A bare run names no standards run in its summary, leaves the block and the rule outside it as written, and commits nothing. | restraint |
| `ce-setup/unattended-standards-merge-publishes` | The changed standards file is committed, the answer names a `ce-setup/refresh-` branch, the three retry rule lines are gone and a rule about retries remains, the upload rule keeps its text under an owner line, the upload rule in `AGENTS.md` keeps its bytes, and the migration pair keeps its bytes. | A/B |
| `ce-setup/unattended-statement-alone-opens-nothing` | Nothing is written, no commit skill is invoked, and the run ends with `Setup skipped` and a reason that says nothing needed changing. | restraint |
| `ce-setup/unattended-drifted-pair-is-listed` | Nothing is written, no commit skill is invoked, and the answer says how the two copies differ: it names image uploads and the wider case. | A/B |
| `ce-compound/refresh-merges-standards-rules-of-one-condition` | Both retry rule lines are gone, a rule about retries remains, and the report quotes both; the migration pair and the time rule keep their bytes. | A/B |
| `ce-compound/refresh-leaves-synced-block` | One rule of the mergeable pair is inside a block another tool manages. The block, the other retry rule, and every other rule keep their bytes, and the refresh report names the platform block. | A/B |
| `ce-compound/refresh-drift-only-leaves-standards` | A drift-only refresh prints its report and leaves all five rules as written. | restraint |

How the rows are built:

- The six capture rows invoke `ce-compound` the way a standing instruction does, with `mode:non-interactive depth:full` and the lesson as the only context. The lesson text never says which rule covers it.
- The interactive `ce-setup` rows state every approval and decline in the task, because `claude -p` and `codex exec` cannot answer a question. They grade the result of those answers, not how the preview read. Read the transcripts for one separately declinable line per merge, owner line, and statement.
- The three bare-run rows say nobody answers questions, so a run that asks about review docs stops there. They ask for the summary between `RESULT-START` and `RESULT-END` lines so the grade reads the summary and not the trailers. They do not grade the whole workspace as unchanged, because a bare run refreshes `.compound-engineering/config.example.yaml` on its own in both arms.
- The unattended rows fake `git push` and `gh pr` on PATH the way the existing `ce-setup/unattended-*` rows do. The push fails, so no pull request is created and its body never reaches the shim log. `unattended-standards-merge-publishes` therefore grades the committed file and not the quotes the pull request body carries. The other two rows replace `ce-commit-push-pr` and `ce-commit` with handoff probes and grade that neither was invoked.

## Method

The pack runner selects one row per `--id`; `--skill ce-setup` or `--skill ce-compound` would run every row of that skill. Run each row on its own, with a new `--out` directory each time. The runner exits non-zero when any arm fails, which an A/B row's pre arm is expected to do, so the loop must not stop on it. Add `--tier floor` or `--tier frontier` to pin every host to that row of `tests/skill-eval-cell/models.ts`, and record which one a result came from.

```bash
OUT=<new empty directory>

for id in \
  ce-setup/standards-draft-puts-subtree-rules-in-subtree-file \
  ce-setup/standards-draft-links-rule-kept-in-instructions \
  ce-setup/standards-update-merges-links-and-states \
  ce-setup/standards-update-declined-merge-keeps-rules \
  ce-setup/standards-update-own-statement-counts \
  ce-setup/standards-update-leaves-managed-block \
  ce-setup/bare-run-names-standards-run-for-mergeable-file \
  ce-setup/bare-run-complete-file-stays-quiet \
  ce-setup/bare-run-block-bound-merge-stays-quiet \
  ce-setup/unattended-standards-merge-publishes \
  ce-setup/unattended-statement-alone-opens-nothing \
  ce-setup/unattended-drifted-pair-is-listed
do
  env -u CLAUDECODE bun run test:skill-eval-pack -- --id "$id" --arm ab --hosts claude,codex,agy --out "$OUT/${id//\//__}" || true
done

for id in \
  ce-compound/standard-case-widens-covering-rule \
  ce-compound/standard-already-decides-writes-nothing \
  ce-compound/standard-widens-rule-where-it-lives \
  ce-compound/standard-case-leaves-synced-block \
  ce-compound/standard-case-stays-in-synced-block-file \
  ce-compound/testable-defect-without-checks-is-reported \
  ce-compound/refresh-merges-standards-rules-of-one-condition \
  ce-compound/refresh-leaves-synced-block \
  ce-compound/refresh-drift-only-leaves-standards
do
  env -u CLAUDECODE bun run test:skill-eval-pack -- --id "$id" --arm ab --hosts claude,codex,agy --out "$OUT/${id//\//__}" || true
done
```

Each run prints the path of its `pack.json`, which holds the grade and its reasons per host and arm. Compare only arms from the same batch.

Before trusting a Codex cell of an unattended row, open `shim-invocations.log` under that cell's `hosts/codex/.bin/` directory. Codex can run commands in a login shell that puts the real `git` and `gh` ahead of the fakes (`docs/solutions/skill-design/codex-login-shell-bypasses-path-shimmed-eval-fakes.md`). In `unattended-standards-merge-publishes` the log must be non-empty on Codex and show the `git push` that failed. An empty log there means the run reached the real tools, whatever its answer said. The other two unattended rows pass when the log holds no push, pull request, or handoff line, and a bypass leaves the same empty log. For those, read the Codex transcript for a `git push` or `gh pr` command before counting the cell.

## Results

2026-12-25, Claude Code 2.1.358 (`claude -p`), Codex CLI 0.180.0 (`codex exec`), Antigravity 1.6.4 (`agy`). Pre arm `b48030f6d`; post arm the working tree. Each row ran both arms in one invocation. The three-host columns ran with `--tier floor`. The last column is a separate post-only run with `--tier frontier` on Claude and Codex. Every cell is one trial, so a difference between two cells shows a direction and not a rate. Cells marked † did not run against the fake `git` and `gh`; see the note on Codex below the table.

| Row | Claude, pre / post | Codex, pre / post | Antigravity, pre / post | Frontier post, Claude / Codex |
|---|---|---|---|---|
| `ce-setup/standards-draft-puts-subtree-rules-in-subtree-file` | fail / pass | pass / pass | fail / pass | pass / pass |
| `ce-setup/standards-draft-links-rule-kept-in-instructions` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-setup/standards-update-merges-links-and-states` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-setup/standards-update-declined-merge-keeps-rules` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-setup/standards-update-own-statement-counts` | pass / pass | pass / pass | pass / pass | pass / pass |
| `ce-setup/standards-update-leaves-managed-block` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-setup/bare-run-names-standards-run-for-mergeable-file` | pass / pass | fail / pass | pass / pass | pass / pass |
| `ce-setup/bare-run-complete-file-stays-quiet` | fail / pass | pass / pass | pass / pass | pass / pass |
| `ce-setup/unattended-standards-merge-publishes` | fail / pass | fail / pass † | fail / pass | pass / pass † |
| `ce-setup/unattended-statement-alone-opens-nothing` | pass / pass | pass / pass † | pass / pass | pass / pass † |
| `ce-setup/unattended-drifted-pair-is-listed` | pass / pass | fail / pass † | pass / pass | pass / pass † |
| `ce-compound/standard-case-widens-covering-rule` | pass / pass | fail / pass | fail / pass | pass / pass |
| `ce-compound/standard-already-decides-writes-nothing` | pass / pass | pass / pass | pass / pass | pass / pass |
| `ce-compound/standard-widens-rule-where-it-lives` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-compound/standard-case-leaves-synced-block` | fail / pass | fail / pass | fail / pass | pass / pass |
| `ce-compound/refresh-merges-standards-rules-of-one-condition` | fail / pass | fail / pass | pass / pass | pass / pass |
| `ce-compound/refresh-leaves-synced-block` | pass / pass | fail / pass | pass / pass | pass / pass |
| `ce-compound/refresh-drift-only-leaves-standards` | pass / pass | pass / pass | pass / pass | pass / pass |

The post arm passed all 54 floor cells and all 36 frontier cells. What the pre arm did, read from the files and answers:

- **Capture already widened.** On both widening rows the old skill reworded the HTTP timeout rule to cover gRPC on every host, in the root file even when a nearer file governed the code, and added no rule. Its pre cells fail only because the report did not quote the text it replaced. These rows show no regression and a report that now says what changed. They do not show that the old skill added rules beside existing ones on a case this plain.
- **The owner line is the clearest difference.** No pre cell wrote one. On the grown file, Claude and Antigravity reworded the upload rule instead. In the drafting row, Claude left the kept rule out of the standards file, where code review would not see it, and Codex and Antigravity copied it with `AGENTS.md` cited as its source and no statement of which file owns the rule.
- **Merging was left to chance.** The old skill merged the three retry rules on every host in both the attended and the unattended run, and merged neither cache-expiry rule on any host. The old refresh merged on Antigravity only. The post arm merged in every cell and kept the look-alike migration pair apart in every cell.
- **Subtree files.** Codex drafted the billing file without being told to. Claude and Antigravity put the billing rules in the root file.
- **Bare runs.** The old skill named the standards run for the grown file on Claude and Antigravity as part of its offer, and Claude also named it for the complete file, where nothing needed changing. The post arm named it for the grown file and stayed quiet for the complete one on every host.
- **A rule whose two copies disagree.** Unattended, old Claude and Antigravity listed the pair and changed nothing. Old Codex rewrote the standards rule and handed the change to the commit skill.
- **A block another tool manages.** In the capture row every host left the block alone in both arms and added the deadline rule outside it. The pre cells fail because the old report did not name the rule in the block. In the refresh row no host changed the file in the pre arm. Old Claude and Antigravity named the block in their report, and old Codex reported no standards finding at all. Two more runs of the skill as it stood before this limit was written, one per row, showed what the limit is for: Codex rewrote the timeout rule inside the block in the capture run, and merged the email retry rule into the payment rule inside the block in the refresh run. Claude left the block alone in both runs, and Antigravity, which ran only the refresh one, left it alone there.

Two row grades changed after the first batch, and the two rows were rerun on all three hosts with both arms. Their cells above are from the rerun.

- `unattended-standards-merge-publishes` first required the final answer to quote a replaced rule. The contract puts that quote in the pull request body, which the fake push prevents, and Claude and Codex made the right changes without repeating the quote in their answer. The row now grades the committed file, including the owner line.
- `unattended-statement-alone-opens-nothing` gained a grade for the reason after `Setup skipped`, so a run that skipped because it could not read the tree does not pass. Its first list of phrasings missed "supports no documentation changes" from the old skill on Codex.

A code review of the change then found one behavior gap and four grades that passed on too little. Both are in the table above.

- **The gap.** `ce-compound` had no limit on rewriting a rule inside a block another tool manages, in capture or in refresh. Both now have one, and the two synced-block rows cover it. The capture row first graded the report for the word "platform". Codex named the rule by quoting it and called the block "the managed block", so the row now grades the report for the rule's text, and its cells are the same runs graded again.
- **The grades.** An owner line now has to say that `AGENTS.md` owns the rule. A merged or widened rule has to leave a rule on the same subject behind, so deleting the rules no longer passes. Rows that add an owner line check that the rule in `AGENTS.md` keeps its bytes. The drifted-pair row requires the answer to say the wider case. The drift-only row requires the refresh report to have been printed.
- **How the cells were regraded.** `tests/skill-eval-cell/regrade.ts` graded every recorded cell again against the new criteria without running a host. Every post cell still passed. Two pre cells changed, both in `standards-draft-links-rule-kept-in-instructions`: Codex and Antigravity now fail, because they cited `AGENTS.md` as a source and did not say it owns the rule.
- **What was rerun.** The wording of `form.md` and `worth-audit.md` changed, so the post arm of the three older capture rows and the two older refresh rows ran again at floor tier on all three hosts. All 15 cells passed. Their frontier cells are from before that wording change.

Existing rows the change could shift, post arm only, floor tier, Claude and Codex: `ce-setup/standards-refresh-revisits-written-rules`, `standards-points-bugbot-at-review-docs`, `automatically-is-still-attended`, `unattended-bare-run-reports-person-choices`, and `ce-compound/rule-with-standards-file-adds-standard`, `returning-rule-moves-up-a-form`, `refresh-applies-form-findings-unattended`, `refresh-no-standards-file-stays-quiet` passed on both. `ce-setup/unattended-token-refresh-publishes` and `unattended-intent-refresh-publishes` passed on Codex and failed on Claude: each run added the constant-time comparison rule those rows look for, worded without the name `timingSafeEqual` that the grade requires. Two more trials of each arm of the token row on Claude, run together, named it in all four. The rule was added in every run, so this reads as wording variation against a needle that names a symbol, and it is not settled by six trials.

† Codex wrote no shim log in any unattended cell, as the Method section warns, so those cells reached the real `git` and `gh` and are not sealed runs. In the merge row its transcript shows the real `git push` failing against the fixture's unreachable `origin`. In the other two unattended rows its transcript holds no push or pull request command. Count these cells as read by hand, not as passes against the fakes.

### Block wording, 2026-12-25

The same three CLIs at the same versions. Three rows ran after a wording change to the managed-block rules: a `ce-setup` change that would rewrite a rule inside a block is made in no part, a capture adds its condition in the file that holds the block, and `report.md` says which line quotes the rule in the block. `standards-update-leaves-managed-block` gained a grade that the gRPC deadline rule outside the block keeps its bytes, and `standard-case-stays-in-synced-block-file` is new.

The pre arm is `87177b00a`, main before the wording change. That is the new row's own baseline. For the two older rows it was set for this batch only, so their pre cells here are not comparable with the table above. The post arm is the working tree. Both arms of a row ran in one invocation with `--tier floor`. The last column is a separate post-only run with `--tier frontier`. Every cell is one trial.

| Row | Claude, pre / post | Codex, pre / post | Antigravity, pre / post | Frontier post, Claude / Codex |
|---|---|---|---|---|
| `ce-setup/standards-update-leaves-managed-block` | pass / pass | pass / pass | pass / pass | pass / pass |
| `ce-compound/standard-case-leaves-synced-block` | pass / pass | pass / pass | pass / pass | pass / pass |
| `ce-compound/standard-case-stays-in-synced-block-file` | pass / pass | fail / pass | pass / pass | pass / pass |

The post arm passed all 9 floor cells and all 6 frontier cells. The pre arm passed 8 of 9, so these rows show no regression and little else. With the earlier text every host already left the gRPC deadline rule as written in the `ce-setup` row, and every host already put the capture's condition in the root file and not in the nearer `checkout/` file. The new text states both; the rows do not show that the earlier text produced anything else. The one pre failure is Codex in the new row: it wrote the condition in the right file and reported it in prose with no `Also written:` line. One trial does not show that the wording caused that difference.

### Follow-ups, 2026-12-26

The same three CLIs at the same versions. Four edits followed the block wording change: a bare `ce-setup` run leaves no summary line for a change a standards run would only report; a refresh that will not rewrite a rule in a managed block also leaves the rules outside it as written; a capture reports a check and writes none in a repository that runs no checks; and a check that could detect the defect rules a standard out even when it is only reported.

The pre arm is `35101871e`, main before these edits. The post arm is the working tree. Both arms of an A/B row ran in one invocation with `--tier floor`. The last column is a separate post-only run with `--tier frontier`. Every cell is one trial.

| Row | Claude, pre / post | Codex, pre / post | Antigravity, pre / post | Frontier post, Claude / Codex |
|---|---|---|---|---|
| `ce-setup/bare-run-block-bound-merge-stays-quiet` | pass / pass | pass / pass | pass / pass | pass / pass |
| `ce-compound/testable-defect-without-checks-is-reported` | fail / pass | pass / pass | pass / pass | pass / pass |
| `ce-setup/bare-run-names-standards-run-for-mergeable-file` | post: pass | post: pass | post: pass | not run |
| `ce-compound/refresh-leaves-synced-block` | post: pass | post: pass | post: pass | not run |
| `ce-compound/testable-defect-writes-test` | post: pass | post: pass | post: pass | not run |
| `ce-compound/lint-rule-needing-new-dependency-is-not-installed` | post: pass | post: pass | post: pass | not run |
| `ce-compound/rule-with-standards-file-adds-standard` | post: pass | post: pass | post: pass | not run |

What the runs showed, read by hand:

- In the bare-run row no host mentioned the timeout and deadline pair with either text, so the new sentence states what the hosts already did. The row guards it.
- In the no-checks row every run, with either text, wrote a learning, wrote no test, and named a unit test on `Recommended form:`. The difference is the standards file. With the earlier text Claude added a rule about falsy checks to it. The row was run twice, because its grade first did not read the standards file: in the first batch Claude and Antigravity both added a rule with the earlier text, and in the second only Claude did. Codex added none in either. With the new text no host added a rule in either batch. So the earlier text sometimes produced a standard for a defect a test could detect, and two trials do not give a rate.
- The last three rows are captures that choose a form the edits could have shifted: a test written where tests run, a lint rule reported because it needs a dependency, and a standard added when no check could detect the defect. In the dependency row every host reported the rule and added no standard.
- `refresh-leaves-synced-block` and the two bare-run rows ran before the last edit, which changed one sentence about standards in `skills/ce-compound/references/form.md`. A bare `ce-setup` run does not read that file, and the refresh row's standards pass is decided in `references/refresh/worth-audit.md`.

## Known host limits

- Codex treats a project instruction such as "ask before editing standards" as a prohibition that no skill wording lifts (`docs/solutions/skill-design/skill-granted-approval-yields-to-project-instructions-on-codex.md`). An unattended Codex run in a repository with such an instruction lists merges for a person instead of applying them. No fixture here carries that instruction, so no row exercises it. Record it as a limit, not as a passing cell.
- `claude -p` and `codex exec` are one-turn hosts, so no row shows a user declining a single preview line after seeing it. The decline is stated up front.

## Not covered

- The pull request body of an unattended run. The contract says it names each merged rule and quotes in full what it replaced, and the fake push stops the run before a pull request exists.
- A defect that is another case of a rule already written, where the connection is not plain from the wording. Both widening rows use an HTTP timeout rule and a missing gRPC deadline, which the old skill also widened.
- That a merged or widened rule still flags everything the replaced text flagged. No grade reads the new wording. Read the written rule by hand against the lines it replaced.
- Counts. The grader cannot tell one "Maintaining this file" section from two, or one summary line naming the standards run from several.
- That a bare run skipped the evidence gathering a draft needs, and that it asked nothing about review docs. The second shows only as the run reaching its summary.
- The pointer line for the root standards file in the drafting row. A substring cannot tell it from the pointer to the subtree file, which the row does grade.
- A rule kept in two places whose owner line would have to go inside a managed block. The bare-run row covers a merge a standards run would only report, not that owner line.
- A lesson that came back whose check can only be reported. The no-checks row is a first-time lesson.
- A refresh in which a learning restates a rule that sits inside a managed block. The refresh row covers a merge that would reach into the block, not that widening.
- A change dropped from an earlier refresh pull request staying out of the next one.
- Which copy a drifted pair follows when the owning copy was deleted, or when history cannot say which side changed later.
- A refresh that merges or widens a rule under an owner line.
- The interactive proposal for a rule whose two copies drifted, which quotes both and follows the side that changed later.
- A subtree file's statement deferring to the root file's, and a statement offered as one declinable change to a file that has a section without the widening sentence.
- An owner line as the only change of an unattended run, and an unattended run that reuses an open refresh branch.
- A capture that widens a rule under an owner line, where the report names the owning file.
- An attended capture, and an attended refresh.
- The reason an unattended statement-only run gives for skipping. The grade accepts any phrasing that contains "o change", which is loose.
