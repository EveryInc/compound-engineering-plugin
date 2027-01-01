# Reading ce-work's structured return (LFG step 2)

LFG's SKILL.md lets only a valid `status: complete` return advance; every other status or malformed return stops the pipeline. This file defines how to validate a complete return: which fields are required, what the verification evidence must contain, and the one recovery invocation.

## Missing-owner blocked return

When `ce-work` cannot re-read the reference file that defines its return after it has already created partial state, it returns a reduced blocked result from its SKILL.md. Accept that reduced result as a valid terminal blocker, not as a malformed complete return. It contains `status: blocked`, `plan_path`, `changed_state`, and `blockers`. Preserve those recovery facts and stop; the complete-return field inventory below does not apply to this failure shape.

## When the user assigned implementation to a model

`ce-work` returns `status: blocked` when the assigned model could not run and the user allowed no fallback. That stops the run like any other blocked return; do not invoke `ce-work` again to write the code another way. A complete return names who wrote the code in `implemented_by`. When that is an allowed fallback, tell the user which model was asked for, which one wrote the code, and why, then continue.

## What `status: complete` must carry

Verify that implementation work was performed: files were created or modified beyond the plan. Require `status`, `plan_path`, `changed_files`, `u_ids_attempted`, `u_ids_completed`, `verification_results`, `verification_evidence`, `source_kind`, `implemented_by`, `blockers`, `settled_decision_conflicts`, `behavior_change`, and `standalone_shipping_skipped: true`. `plan_path` must be the plan that entered the implementation run. On a one-pass statement, `plan_path` is null, `source_kind` is `prompt`, and `u_ids_attempted` and `u_ids_completed` are empty arrays. A recovery invocation repeats the statement unchanged in place of the plan path. Evidence and conflict fields are present on every complete return; empty arrays are valid when their conditions did not occur.

## The work must be committed

`ce-code-review` leaves out untracked files, so files this run added go unreviewed until they are committed. Before step 3, confirm the return's `changed_files` are committed. If any are not, commit those files and continue. Do not stop for this.

## Verification evidence

When `behavior_change: true`, `verification_evidence` must name the relevant units/tasks, existing tests inspected, tests added/changed or used unchanged, red failure or characterization evidence when applicable, verification run, and any deliberate test exception. Do NOT decide the test strategy inside LFG; the evidence is ce-work's contract.

Also read `settled_decision_conflicts` from the return: blocker-routed entries arrive as `status: blocked` and stop the pipeline. **Record any proceeded-and-flagged entries**: they must reach step 6's lasting record of unapplied findings and step 9's PR-description context, since later review may not rediscover them.

Also read `reported_decisions` from the return. Each entry is a decision `ce-work` already made where the plan was silent, so an entry does not stop the pipeline and asks the user nothing. **Record every entry**: `references/shipping.md` puts them in the PR description, or in the close-out when the run ends with no PR.

## The one recovery invocation

If `behavior_change: true` but `verification_evidence` is missing or too vague to tell how behavior was protected, invoke `ce-work` one more time in recovery mode. Repeat the original invocation unchanged. Do not prompt the user and do not alter the plan path; this fills in evidence, not a fresh implementation. The recovery relies on ce-work's reconciliation path to inspect the already-implemented work, fill the missing evidence, and return without reimplementing. If the second return still lacks coherent verification evidence, stop as blocked and report the missing fields instead of continuing to simplify/review/ship.
