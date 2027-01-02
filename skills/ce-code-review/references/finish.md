# Finish the review

**Outcome:** one set of findings you stand behind, and a result the caller can act on without opening anything else.

## 1. Settle the findings

Put your findings and every reader's together. A finding is a claim until you have checked it: open the cited code and what surrounds it, and confirm the trigger, the consequence, and that nothing already prevents it.

- **Merge** findings only when they describe the same defect and the same fix. Keep the clearest wording, all the evidence, and every reader in `reviewers`. Two defects on one line stay two findings.
- **Drop** a claim the code refutes, a preference, and a concern with no consequence you can name. A dropped claim does not come back as a risk or a testing gap.
- **Keep a serious claim you can neither confirm nor refute.** For a P0 or P1, and for any claim about memory safety, concurrency, data loss, access control, injection, secrets, cryptography, or a public interface, "I found no evidence for it" is not a refutation; only code, documentation for the version in use, or a test that exercises the trigger is. Set `validation_status: "unresolved"`, give the missing evidence in `validation_reason`, and mark it `advisory`, owner `human`, and `requires_verification: true`. It still counts toward the verdict.
- **Say when nobody showed it happens.** If the code allows a defect but you found no input, caller, or data that reaches it, set `validation_status: "confirmed"` and say so in `validation_reason`.
- **Confidence** is what your own check supports. Agreement between readers on your own model family does not raise it, since they share its blind spots. Agreement with a peer whose result says `independence_verified: true` may raise it one step.
- **Quote the line.** A finding at 75 or 100 opens its `evidence` with the exact line. If you cannot quote it, it is not a finding at that level.
- A P0 or P1 with a concrete fix in the code belongs to `downstream-resolver`, however sensitive the area. `human` is for a decision only a person can make.
- On a project rule, your own reading of the criteria decides; drop a peer's finding that contradicts a rule that applies.

**Settled decisions.** When the plan marks a decision `session-settled:`, drop a finding that only prefers the rejected alternative. Keep one that shows a real defect, or that the decision cannot deliver the outcome, and set `settled_conflict` to the decision it names. That reports the conflict; it does not reverse the decision.

**The plan.** Compare the diff with the plan's requirements and units.

- Work the diff leaves out is a finding. With an explicit plan it is `P1`, `manual`, `downstream-resolver`. With an inferred plan it is `P3`, `advisory`, `human`, because the match is a guess.
- A rule the diff adds that users or callers would notice, and that nothing in the plan asks for, is `P3`, `advisory`, `human`, and never affects the verdict. An example is silently dropping a repeated refund request. Internal structure, and handling of inputs that a requirement already covers, are not such rules.

**The review policy**, if there is one, is the repository's own instruction and wins over the defaults here for the paths it governs. Apply its severities, exclusions, caps, and evidence rules to the merged set now. Read `Important` as P0 or P1, and `Nit` as P3. A cap keeps the highest-ranked findings. Count in Coverage what each rule removed or regraded and the highest severity it touched, so a quiet review never looks cleaner than it was.

Sort by severity, then confidence, then file and line, and number the findings `1, 2, 3...`. Those numbers never change afterwards. Pre-existing problems go in their own list and do not affect the verdict. Unless grouping is off, group findings that share a cause or a fix when the set spans separate concerns, and say what to do first. A group never changes a finding.

**Actionable** findings are those marked `gated_auto` or `manual` with owner `downstream-resolver`.

If fixes were authorized, read `references/apply-local.md` now.

## 2. Decide the verdict

- **Not ready:** an open P0, or work an explicit plan requires is missing and the omission is not intentional, or the change called for a separate reader and none returned anything.
- **Ready with fixes:** no open P0, but an open P1, or smaller findings worth fixing first.
- **Ready to merge:** neither.

Judge from every open finding of this change, including unresolved ones and those the caller is not asked to fix. Name an unresolved one, and the evidence it needs, in the reasoning. Work missing against an inferred plan is mentioned but blocks nothing.

## 3. Write the result

Coverage says, in plain words: the depth; who reviewed, and anyone who failed; how the adversarial read was done, when one was needed; which criteria were used, the instruction-file fallback, or that there are none; the pack rules matched, or why none were checked; what the review policy changed; serious findings that stay unresolved; untracked files left out; and anything you inferred or could not read.

Save exactly what you reply. Saving it is the last tool call, so do not also send the findings through the host's own findings tool. If the host refuses the write, reply anyway and say that it was not saved.

### Markdown (default), saved as `<run-dir>/report.md`

Write for someone deciding what to fix and whether to merge. Put the prose through the `ce-noslop` skill when you can. Keep to ASCII: pipe tables, `->`, no box drawing, and `\|` for a pipe inside a cell. Give no time estimates.

1. What was reviewed, its intent, and who reviewed it.
2. Applied fixes, when there are any.
3. Theme groups, when there are any, each marked as ready to fix or waiting on a decision.
4. The findings, by severity. Each gives its number, what goes wrong and `file:line`, why it matters, the fix or the choice to be made, and how sure you are. Do not paste code the reader already has.
5. Requirements completeness, only when there is a plan: each requirement and unit as met, partly met, or not addressed, and then any behavior the plan did not ask for.
6. `### Actionable Findings`: a table of every actionable finding with its number, severity, `file:line`, title, `autofix_class`, confidence, and whether it has a fix. Write `Actionable findings: none.` when it is empty.
7. Pre-existing problems; past learnings that bear on the change; for a risky data change, the checks to run before and after deploying and how to roll back; testing gaps and remaining risks. Leave out the empty ones.
8. `### Coverage`, then the run directory.
9. `### Verdict`, last, after a `---`: the verdict, the reason, and the order to fix things in, with severity and `file:line`. Someone who sees only the last screen should know what to do next.

### JSON (`mode:agent`), saved as `<run-dir>/review.json`

The reply is one bare JSON object with nothing around it: no code fence, no prose.

```json
{
  "status": "complete",
  "verdict": "Ready to merge | Ready with fixes | Not ready",
  "scope": {"base": "<merge-base sha, or pr:<n>>", "branch": "<branch>", "head_sha": "<reviewed head sha>", "pr_url": null, "files_changed": 0},
  "intent": "<the intent>",
  "intent_confidence": "explicit | inferred | uncertain",
  "reviewers": ["lead", "second-read"],
  "findings": [],
  "actionable_findings": [],
  "triage_groups": [],
  "pre_existing_findings": [],
  "requirements_completeness": null,
  "learnings": [],
  "deployment_notes": [],
  "residual_risks": [],
  "testing_gaps": [],
  "coverage": {"depth": "lite | focused | full", "notes": []},
  "artifact_path": "<run-dir>",
  "run_id": "<run id>"
}
```

- Each finding has `#`, the fields in `references/reviewing.md`, and `reviewers`, plus `validation_status`, `validation_reason`, or `settled_conflict` when one applies. `actionable_findings` repeats the whole objects, and never holds an unresolved one.
- `reviewers` names who reviewed: `lead` for you, then each reader. A peer is `adversarial-<provider>`.
- `triage_groups` entries are `{"title", "findings": [<numbers>], "context", "preferred_resolution", "why"}`.
- `learnings` entries are `{"type": "known_pattern", "title", "citation", "note"}`. A rule the diff breaks is a finding, not a learning.
- `requirements_completeness` is `null` only when there is no plan.
- `coverage.notes` holds the Coverage sentences. When packs resolved, add `coverage.compound_packs` with `roots` (ids only), `warnings`, and `errors`. When there is a review policy, add `coverage.review_policy` with `sources`, `removed`, `regraded`, and `not_applied`.
- When an adversarial read was called for, add `peer`: `{"outcome": "folded | in-process-fallback | not-run | no-usable-output | failed", "coverage": "<sentence>"}`. Only `folded` means another provider's findings are in this review. `peer` never changes `status`.

If the review could not be completed, return `{"status": "failed", "reason": "<one sentence>"}`.
