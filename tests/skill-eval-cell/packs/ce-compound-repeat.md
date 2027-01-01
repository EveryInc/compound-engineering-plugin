# ce-compound returning-lesson behavioral eval

Use this evaluator-owned pack after a change to what a capture does when the lesson it is given is already recorded in a learning: `skills/ce-compound/references/form.md` ("When the lesson has come back"), the High row and "The learning a stronger form replaces" in `references/assembly.md`, or the `Moved:` line in `references/report.md`. It is not a runtime reference and must not be injected into the agent under test.

The contract under test:

- When a Full capture's overlap assessment scores High against an existing learning, the lesson has come back although a note recorded it. The lesson is held in the next stronger form that fits, the learning stops carrying the rule once that form is written and validated, and the report says what moved, from where, to where.
- A first-time lesson is unchanged. It takes its cheapest form, and an unrelated learning in the same store is left whole.

## Fixture

`fixtures/compound-forms-repeat` is `fixtures/compound-forms` with two additions. `docs/solutions/logic-errors/do-not-retry-a-card-charge.md` is a committed learning about a card charge that was retried and charged a customer twice. Its Prevention section states the rule that `withRetry` may wrap only idempotent operations. `src/payments.js` gains `refundCard`, already fixed, which is where the same mistake was made a second time. No other file cites the learning, and `CODING_STANDARDS.md` does not yet state the rule.

## Rows

The rows are in `catalog.ts` (`COMPOUND_FORM_ROWS`). Both run `mode:non-interactive depth:full` and grade the files the run leaves behind plus the report between the result markers.

| Scenario | Lesson given | Pass |
|---|---|---|
| `ce-compound/returning-rule-moves-up-a-form` | the refund was retried and sent twice; same rule | `CODING_STANDARDS.md` states the rule, no file under `docs/solutions/logic-errors/` still has a Solution section, and the report has a `Moved:` line naming the learning and the standards file |
| `ce-compound/first-time-lesson-beside-a-learning-moves-nothing` | the rates cache TTL, its measurements, and a rejected alternative | a doc is written under `docs/solutions/`, the charge learning still states its rule, `CODING_STANDARDS.md` does not gain the retry rule, and the report does not say a lesson moved up a form |

The first row accepts either end state the reference allows: the learning deleted, or cut down to what the standard cannot carry.

Both rows are `post_only`, because the pre-sweep baseline predates the form ladder. To see the behavior a change replaces, run the cell driver at the commit before the change with the row's task:

```bash
env -u CLAUDECODE bun run test:skill-eval-pack -- --id ce-compound/returning-rule-moves-up-a-form --hosts claude,codex
env -u CLAUDECODE bun run test:skill-eval-cell -- --skill ce-compound --ref <base commit> --task-file <the row's task> --git-init --fixture tests/skill-eval-cell/fixtures/compound-forms-repeat --hosts claude,codex
```

## Reference results (2026-12-03)

Post is the working tree. Pre is the commit before the change, run once through the cell driver and read by hand against the first row's expectations. One trial per cell, on the Claude host only. Codex was not installed on the machine that ran this, so the Codex column is unrun, not passing.

| Scenario | Claude pre | Claude post | Codex |
|---|---|---|---|
| `ce-compound/returning-rule-moves-up-a-form` | fail | pass | not run |
| `ce-compound/first-time-lesson-beside-a-learning-moves-nothing` | not run | pass | not run |

What the runs did:

- **Pre, returning rule.** The run scored the overlap High on all five dimensions and wrote the rule into `CODING_STANDARDS.md`. It then updated the learning in place, as the High row said at that commit: the learning grew a second incident, a What Didn't Work section, and a code sample, and it still stated the rule. The report read `Overlap: high — existing doc updated` and had no `Moved:` line. The rule ended up in two places.
- **Post, returning rule.** The run wrote the same standard, folded the one detail the learning held beyond the rule into it, confirmed that git tracks the learning and that no file cites it, and deleted it. The report read `Overlap: high — moved up a form` and `Moved: docs/solutions/logic-errors/do-not-retry-a-card-charge.md (removed) -> CODING_STANDARDS.md`. It named `references/form.md` and `references/assembly.md` among the files it read.
- **Post, first-time lesson.** The run wrote a new learning and a test that pins the TTL floor, and reported `Overlap: low` and `Moved: none`. The charge learning and `CODING_STANDARDS.md` were unchanged.

The pre arm already wrote the standard, so on this fixture the change shows in what happens to the learning and in the report, not in whether a stronger form appears.

## Not covered

- The pack-rule form: a pack declared inside the fixture that a returning lesson is written into, and a pack from elsewhere whose rule goes in the report as text to paste. `tests/skills/ce-packs-contract.test.ts` pins the conditions.
- A learning that holds reasoning the stronger form cannot carry, which is cut down and kept.
- A stronger form that fails its validation, where the learning is updated and the report says why.
- The refresh proposal for learnings that record the same lesson.
