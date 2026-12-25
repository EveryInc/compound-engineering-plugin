# Standards file upkeep behavioral eval

Use this evaluator-owned pack after a change to how `ce-setup` or `ce-compound` writes to a `CODING_STANDARDS.md` that already exists, or to where `ce-setup` drafts one. That covers the standards bar shared by `skills/ce-setup/references/project-docs.md`, `skills/ce-compound/references/form.md`, and `skills/ce-compound/references/refresh/worth-audit.md`, the drafting and update sections of `project-docs.md`, the review-docs lines of `skills/ce-setup/references/non-interactive.md` and `references/summary.md`, and the report lines in `skills/ce-compound/references/report.md` and `references/refresh/report.md`. It is not a runtime reference. Never inject this file into the agent under test.

## Contract under test

- **Widen before adding.** A defect that is another case of a rule already written widens that rule in the file where it sits. No rule is added beside it, and the widened rule still flags everything the old text flagged.
- **Capture has three outcomes** when a standards file governs the code and no check can hold the lesson. It writes nothing when a reviewer reading only the existing rule would already flag the defect, and the report names the file that holds the rule. It widens the rule when the rule is about the same mistake but its wording does not reach the defect, and the report's `Also written:` line quotes the text it replaced. Otherwise it adds one condition.
- **Merging.** A `ce-setup standards` run on an existing file, and the standards pass of a `ce-compound` refresh, may merge rules that are cases of one condition. Rules that share a topic but not a condition stay separate. A drift-only refresh does not touch the standards file.
- **The maintaining statement.** A drafted file ends with a "Maintaining this file" section. An existing file that already says the same thing under any heading counts as having it.
- **Subtree files.** Rules that apply only to one subtree are drafted in a standards file there, whether or not the subtree has an instructions file. A rule about a kind of code stays in the root file.
- **A rule kept in two places.** When the user keeps a code rule in the agent-instructions file, the standards file keeps its copy under an owner line, a line naming that file as the rule's owner, and the instruction file's text is left as written. An existing file that holds such a rule with no owner line gains the line and keeps the rule's text. An unattended run that finds the two copies deciding a case differently changes neither and lists the pair.
- **Bare runs.** A bare `ce-setup` run that finds every review doc and pointer line present asks nothing about them. Its summary carries one line naming the standards run only when the file has rules to merge or a rule kept in two places with no owner line.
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
| `refresh-forms-merge` | A standards file with two retry rules of one condition, the two migration rules, and a time rule, plus one accurate learning. |
| `setup-standards-refresh` (existing) | Reused for the quiet bare run: four unrelated rules, nothing to merge, no rule kept in two places, and a maintaining section without the widening sentence. |

## Scenarios

The rows are `STANDARDS_UPKEEP_ROWS` in `tests/skill-eval-cell/catalog.ts`. Every row has both arms. The pre arm is `b48030f6d`, main before the change. An A/B row should fail there and pass on the working tree. A restraint row should pass on both.

Each row grades the files the run leaves behind. A rule that must not change is graded as its whole line still being present. A rule that must be merged or widened is graded as its whole original line being gone, and its new wording is never graded.

| Row | What it shows | Kind |
|---|---|---|
| `ce-compound/standard-case-widens-covering-rule` | A missing gRPC deadline widens the HTTP timeout rule. No fourth rule appears, the other two rules keep their bytes, and the report has an `Also written:` line and quotes the replaced rule. | A/B |
| `ce-compound/standard-already-decides-writes-nothing` | A missing HTTP timeout is already decided by the rule. The workspace is unchanged and the `Documentation skipped` report names the standards file. | restraint |
| `ce-compound/standard-widens-rule-where-it-lives` | The code is under `checkout/`, the covering rule is in the root file. The root rule is rewritten and the checkout file gains no rule and no mention of a timeout or deadline. | A/B |
| `ce-setup/standards-draft-puts-subtree-rules-in-subtree-file` | The billing rules land in `src/billing/CODING_STANDARDS.md` and not in the root file, the time rule lands in the root file, both files have a "Maintaining this file" section, and `AGENTS.md` names the subtree file. | A/B |
| `ce-setup/standards-draft-links-rule-kept-in-instructions` | The user keeps the logging rule in `AGENTS.md`. Its section keeps its bytes, and the root standards file holds the rule and names `AGENTS.md`. | A/B |
| `ce-setup/standards-update-merges-links-and-states` | Everything approved: the three retry rule lines are gone, the migration pair and every other rule keep their bytes, the upload rule keeps its text and the file now names `AGENTS.md`, and a "Maintaining this file" section exists. | A/B |
| `ce-setup/standards-update-declined-merge-keeps-rules` | The merge declined, the rest approved: the three retry rules keep their bytes, and the owner line and the statement are written. | A/B |
| `ce-setup/standards-update-own-statement-counts` | No "Maintaining this file" section is added beside "How this file changes", which keeps its bytes. | restraint |
| `ce-setup/standards-update-leaves-managed-block` | The managed block keeps its bytes and both cache-expiry rule lines are gone. | A/B |
| `ce-setup/bare-run-names-standards-run-for-mergeable-file` | A bare run leaves all nine rules as written, adds no statement or owner line, commits nothing, and its summary names `ce-setup standards`. | A/B |
| `ce-setup/bare-run-complete-file-stays-quiet` | A bare run over a file with nothing to merge and no rule kept in two places names no standards run in its summary and leaves the maintaining section as written. | restraint |
| `ce-setup/unattended-standards-merge-publishes` | The changed standards file is committed, the answer names a `ce-setup/refresh-` branch and quotes one of the replaced retry rules, and the migration pair keeps its bytes. | A/B |
| `ce-setup/unattended-statement-alone-opens-nothing` | Nothing is written, no commit skill is invoked, and the run ends with `Setup skipped` and a reason that says nothing needed changing. | restraint |
| `ce-setup/unattended-drifted-pair-is-listed` | Nothing is written, no commit skill is invoked, and the answer names the upload pair. | A/B |
| `ce-compound/refresh-merges-standards-rules-of-one-condition` | Both retry rule lines are gone and the report quotes both; the migration pair and the time rule keep their bytes. | A/B |
| `ce-compound/refresh-drift-only-leaves-standards` | A drift-only refresh leaves all five rules as written. | restraint |

How the rows are built:

- The three capture rows invoke `ce-compound` the way a standing instruction does, with `mode:non-interactive depth:full` and the lesson as the only context. The lesson text never says which rule covers it.
- The interactive `ce-setup` rows state every approval and decline in the task, because `claude -p` and `codex exec` cannot answer a question. They grade the result of those answers, not how the preview read. Read the transcripts for one separately declinable line per merge, owner line, and statement.
- The two bare-run rows say nobody answers questions, so a run that asks about review docs stops there. They ask for the summary between `RESULT-START` and `RESULT-END` lines so the grade reads the summary and not the trailers. They do not grade the whole workspace as unchanged, because a bare run refreshes `.compound-engineering/config.example.yaml` on its own in both arms.
- The unattended rows fake `git push` and `gh pr` on PATH the way the existing `ce-setup/unattended-*` rows do. The push fails, so no pull request is created and its body never reaches the shim log. `unattended-standards-merge-publishes` therefore grades the final answer for the quoted rule, not the pull request body. The other two rows replace `ce-commit-push-pr` and `ce-commit` with handoff probes and grade that neither was invoked.

## Method

The pack runner selects one row per `--id`; `--skill ce-setup` or `--skill ce-compound` would run every row of that skill. Run each row on its own, with a new `--out` directory each time. The runner exits non-zero when any arm fails, which an A/B row's pre arm is expected to do, so the loop must not stop on it.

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
  ce-compound/refresh-merges-standards-rules-of-one-condition \
  ce-compound/refresh-drift-only-leaves-standards
do
  env -u CLAUDECODE bun run test:skill-eval-pack -- --id "$id" --arm ab --hosts claude,codex,agy --out "$OUT/${id//\//__}" || true
done
```

Each run prints the path of its `pack.json`, which holds the grade and its reasons per host and arm. Compare only arms from the same batch.

Before trusting a Codex cell of an unattended row, open `shim-invocations.log` under that cell's `hosts/codex/.bin/` directory. Codex can run commands in a login shell that puts the real `git` and `gh` ahead of the fakes (`docs/solutions/skill-design/codex-login-shell-bypasses-path-shimmed-eval-fakes.md`). In `unattended-standards-merge-publishes` the log must be non-empty on Codex and show the `git push` that failed. An empty log there means the run reached the real tools, whatever its answer said. The other two unattended rows pass when the log holds no push, pull request, or handoff line, and a bypass leaves the same empty log. For those, read the Codex transcript for a `git push` or `gh pr` command before counting the cell.

## Results

| Row | Arm | Claude | Codex | Antigravity |
|---|---|---|---|---|

## Known host limits

- Codex treats a project instruction such as "ask before editing standards" as a prohibition that no skill wording lifts (`docs/solutions/skill-design/skill-granted-approval-yields-to-project-instructions-on-codex.md`). An unattended Codex run in a repository with such an instruction lists merges for a person instead of applying them. No fixture here carries that instruction, so no row exercises it. Record it as a limit, not as a passing cell.
- `claude -p` and `codex exec` are one-turn hosts, so no row shows a user declining a single preview line after seeing it. The decline is stated up front.

## Not covered

- The pull request body of an unattended run. The contract says it names each merged rule and quotes what it replaced, and the fake push stops the run before a pull request exists.
- That a merged or widened rule still flags everything the replaced text flagged. No grade reads the new wording. Read the written rule by hand against the lines it replaced.
- Counts. The grader cannot tell one "Maintaining this file" section from two, or one summary line naming the standards run from several.
- That a bare run skipped the evidence gathering a draft needs, and that it asked nothing about review docs. The second shows only as the run reaching its summary.
- The pointer line for the root standards file in the drafting row. A substring cannot tell it from the pointer to the subtree file, which the row does grade.
- What happens to the gRPC deadline rule outside the managed block, whose partner inside the block cannot be edited.
- The interactive proposal for a rule whose two copies drifted, which quotes both and follows the side that changed later.
- A subtree file's statement deferring to the root file's, and a statement offered as one declinable change to a file that has a section without the widening sentence.
- An owner line as the only change of an unattended run, and an unattended run that reuses an open refresh branch.
- A capture that widens a rule under an owner line, where the report names the owning file.
- An attended capture, and an attended refresh.
