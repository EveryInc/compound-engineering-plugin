# Apply Code Review Findings

Read this when the review has finished with actionable findings, before the Residual Work Gate.

**Outcome:** every finding is applied, rejected with a reason, or left for the Residual Work Gate, and the applied fixes are tested and committed.

**Consume the completed review.** `ce-code-review` ran review-only: it reported findings and changed nothing. Use the result you already have, and read `review.json` or `<reviewer>.json` under its `artifact_path` when a finding needs its evidence or `why_it_matters`. Do not start another review unless the fixes change the diff materially.

## Decide each finding

The calling agent decides which findings are valid and which fixes it has permission to apply. Check each one against the code and the requested outcome. A finding's `confidence`, `autofix_class`, or `suggested_fix` neither proves it is right nor grants permission.

- **Reject** a wrong claim, a problem with no evidence, or a preference whose benefit does not justify the change. Record the reason. A rejected finding is not unfinished work.
- **Apply** a justified fix that is reversible and inside the agreed scope. Settle technical choices from project evidence instead of asking. When a significant problem has no suggested fix, investigate it before you defer it.
- **Defer** when essential evidence is unavailable, the user must choose a product preference, the fix would expand the agreed scope, or you lack permission. Passing tests do not prove an unverified safety property, and do not authorize changing an agreed requirement.

Use `ce-pov` only when one important choice needs an independent assessment beyond ordinary inspection. Its answer informs your decision and does not give permission to edit.

## Apply the fixes

Apply a fix here when its code is already in this context or is a small region to read. Dispatch subagents when the fixes need code you have not read, or when fixes on separate files can run at the same time, under the workspace rules in `references/execution-strategy.md`.

Group by `file`: one subagent takes every finding on its file, most severe first, and no two run on the same file at once. Give it only its findings, with `#`, `file:line`, and `suggested_fix`, and these limits: skip a finding whose evidence no longer matches the code, return any decision the user must make, do not run another review, and, in a shared checkout, do not stage or commit.

Inspect each diff against the findings it was meant to fix. Run the tests the fixes affect, and always run a targeted test for a finding marked `requires_verification`. Commit as `fix(review): apply findings #…`.

Report which `#` were applied, rejected, and deferred, with the artifact path and test results.
