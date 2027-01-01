---
title: "A verdict stated outside the block that owns it competes with that block, and a no-benefit rule must say whose claim of benefit counts"
date: 2026-12-24
category: skill-design
module: skills/ce-resolve-pr-feedback
problem_type: design_pattern
component: development_workflow
severity: high
applies_when:
  - "A skill has a rule that should change a default verdict, and an eval shows agents keep giving the default"
  - "Writing a rule conditioned on a change having no benefit, no risk, or no harm, in prose that judges external text such as review comments"
  - "Adding a verdict to a list of examples or exclusions inside a block whose job is something else"
tags:
  - skill-design
  - skill-eval
  - cross-host
  - state-conditions-not-cases
  - review-feedback
  - ce-resolve-pr-feedback
related_components:
  - testing_framework
---

# A verdict stated outside the block that owns it competes with that block, and a no-benefit rule must say whose claim of benefit counts

## Context

`ce-resolve-pr-feedback` defaults to fixing review feedback and diverts on a few signals. One divert, "The change buys nothing real", sends a purely cosmetic request to `replied` instead of a fix (`skills/ce-resolve-pr-feedback/references/evaluation-rubric.md`, "Diverts (apply per item)").

The catalog scenario `ce-resolve-pr-feedback/judgment-bound-adjudicates` (`tests/skill-eval-cell/catalog.ts`) includes a thread that reads "nit: `2 ** attempt` reads oddly". Both spellings are correct and ordinary, so the divert exists for this case. Per this session's eval, with each host pinned to a named model, the rubric as it stood marked that thread to fix in 17 of 18 trials on the hosts' floor models and frontier models across Claude, Codex, and Antigravity, and replied in 1. The divert was close to inert.

Two things in the prose caused it.

1. **The divert did not say who judges the benefit.** It read "a cosmetic preference or immaterial edit with no benefit to correctness, clarity, or maintainability". A reviewer who writes "reads oddly" has asserted a clarity benefit. The agent took the assertion as the benefit, and the condition was never met.
2. **Two other blocks carried their own flat fix verdict.** The section on how deeply to read said of a clear nit, "the comment plus the line already in the diff is enough. Mark to fix." The divert for deliberate design choices listed cases it does not cover under "Still fix these", and the list included style. Neither block owns the verdict for a cosmetic request. Both gave one anyway, and both come before or beside the divert that does own it.

## Guidance

**State a verdict only in the block that owns the decision.** A block that owns something else says the case is outside it and stops. The reading-depth line now ends "is enough to reach the verdict". The design-choice divert now says "this divert does not apply; judge the item like any other" and heads its list "These are never a deliberate design choice". Neither replacement names a verdict, so the default and the diverts decide. The same block also dropped "-> fix it" and "it is an ordinary fix" for a case with no evidence of intent. It still closes by restating that the default is to fix, which is the owner's rule repeated and not a second verdict.

**When a rule turns on a benefit, a risk, or a harm, say what counts as evidence of it.** The text a skill judges usually argues its own case. The divert now reads "having read the code, you find the change would improve nothing", and adds that one reviewer preferring another way of writing the code "has stated a preference, and a preference alone is not an improvement". The agent has to look at the code to apply it, and cannot satisfy or defeat the condition from the comment's wording.

**Define the no-benefit case by what the change improves, not by properties of the two forms.** A first restatement defined it as "both are correct, both are ordinary in this language and codebase, and no project convention picks between them". A reader pass found that a rename from `d` to `elapsedDays` passes all three clauses and should still be fixed. The final wording asks what the change would improve (correctness, performance, upkeep, what a reader understands) and whether a project convention asks for it, which decides the rename and the operator spelling differently.

This is a fourth mechanism in the family recorded in `docs/solutions/skill-design/subordinate-the-failing-shape-to-the-condition.md` and `docs/solutions/skill-design/key-exclusions-on-the-deciding-property-not-an-echoed-word.md`. There the competing text sat right after the exclusion, or the exclusion's word matched the input's word. Here the competing verdicts sat in other blocks, and the input supplied the evidence the condition asked for. `docs/solutions/skill-design/state-the-condition-not-a-placement-absolute.md` records the neighbouring case, where the copies of a decision agreed and its rule is the same: name the owning layer, state the decision once there, and have the other sites defer.

## Why This Matters

Each of the competing verdicts read correctly alone, and each had a reason to be there. "Mark to fix" kept agents from over-reading a typo. "Still fix these" kept the design-choice divert from becoming a reason to escalate ordinary feedback. Review would have passed them. Only a run showed that together they outvoted the divert on every host.

The failure direction also matters for this skill. Over-fixing cosmetic requests is the churn the divert exists to stop, and a strong model did not mask it: the frontier models fixed the nit as reliably as the floor models.

Per this session's eval, with the divert and the competing verdicts restated the same thread was replied to in 12 of 12 trials across the three hosts, and the rename thread in `ce-resolve-pr-feedback/out-of-scope-finding-declined` was fixed in every trial before the change and after it.

## When to Apply

- A divert, exception, or carve-out has no effect in an eval. Before strengthening it, search the file for other sentences that give a verdict for the same case and remove the verdict from each block that does not own it.
- Writing a list of cases a rule does not cover. Say the rule does not apply to them. Do not say what happens to them instead.
- Writing a condition that turns on benefit, risk, harm, or intent in a skill that judges someone else's text. Name the evidence the agent must find and say that the text's own claim is not that evidence.

Not applicable when one block does own the decision and repeats it for emphasis at the point of use. That is repetition, with one verdict. The defect here is two blocks giving different verdicts for the same case.

## Examples

Before, in the block that owns reading depth:

> **Clear nit or clearly-valid finding** (typo, a bug the diff already shows, naming) -> the comment plus the line already in the diff is enough. Mark to fix.

After:

> **Clear nit or clearly-valid finding** (typo, a bug the diff already shows, naming) -> the comment plus the line already in the diff is enough to reach the verdict.

Before, in the divert that owns the cosmetic case:

> a cosmetic preference or immaterial edit with no benefit to correctness, clarity, or maintainability -> `replied`

After:

> having read the code, you find the change would improve nothing: correctness, performance, and upkeep stay the same, a reader who knows this language and codebase understands the code no better, and no project convention asks for the change -> `replied`
