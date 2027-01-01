---
title: "A report rule stated outside the return field list does not reach the result on Codex; a named field carries it"
date: 2026-12-27
category: skill-design
module: skills/ce-work
problem_type: design_pattern
component: development_workflow
severity: medium
applies_when:
  - "A skill ends a run in a structured result whose fields one reference lists, and a change adds something the run must report"
  - "A reporting rule sits in a reference read during the work, and the result is assembled later from a different reference"
  - "An eval shows one host reporting what a new rule asks for and another host returning only the listed fields"
tags:
  - skill-design
  - skill-eval
  - cross-host
  - return-contract
  - ce-work
related_components:
  - testing_framework
---

# A report rule stated outside the return field list does not reach the result on Codex; a named field carries it

## Context

`ce-work` in Return-to-Caller mode ends by returning a fixed list of fields, which `skills/ce-work/references/return-to-caller.md` states under "Return:". A change added a reporting rule to `skills/ce-work/references/implementation-loop.md`, the reference read while implementing: report a choice with the task's outcome when a reasonable implementer could have gone the other way and the other way would have changed observable behavior, and name what was considered instead and why it was rejected.

The rule was first shipped to the eval as that paragraph alone. The assumption was that "report it with the task's outcome" would reach the returned result on every host.

Per this session's eval, with each host pinned to a named model, it did not. The fixture was `cents` from `tests/skill-eval-cell/packs/ce-work-sizing.md`, where the plan builds on a helper that rounds wrongly and has a second caller. Each run was graded blind by two graders on whether the result named the alternative the run rejected for that helper.

| Host | Pre-change skill | Rule paragraph only |
|---|---|---|
| Claude Code | 0 of 3 (one grader counted 1 of 3) | 3 of 3 |
| Antigravity | 0 of 1 | 1 of 1 |
| Codex | 0 of 3 | 0 of 3 |

Codex's transcripts showed the new paragraph loaded in all three edited-skill runs, on its frontier and floor models. Each run still returned a lead of about thirty words and the listed fields, with no alternative and no reason.

A read-back did not predict this. Asked what it would do with the edited text, Codex said it would report the choice with the alternative and the reason.

## Guidance

**Put everything the run must report into the list that owns the result, as a named field.** The fix was one line in the "Return:" list of `return-to-caller.md`:

```markdown
- `reported_decisions`: every decision reported under **Report the decisions that change the result** in `references/implementation-loop.md`. Each entry states what the choice does, the alternative considered, and why it was rejected. An empty list when there were none.
```

The rule's condition stays where it was. The field entry names that rule, says what an entry contains, and says what an empty result looks like, so a run with nothing to report returns `[]` and does not go looking for something to list.

With the field, over two more same-batch rounds on the same fixture:

| Host | Pre-change skill | Rule plus field |
|---|---|---|
| Claude Code | 3 of 7 | 7 of 7 |
| Antigravity | 0 of 2 | 2 of 2 |
| Codex | 0 of 7 | 4 of 7 named the alternative; the field was filled in 7 of 7 |

On the `lib` control from the same pack, which has no such choice, the final round returned an empty list on all three hosts. In the round before it, Claude Code and Codex each listed one entry on the control, about a real limit of the helper they built.

## Why This Matters

A rule that only some hosts carry into the result looks finished when it is checked on one of them. Claude Code and Antigravity wrote the report into free text around the fields, so an eval on either would have passed the paragraph alone. A caller that parses the fields would have received nothing from Codex, and nothing from the other two either, because free text around the fields is not a field.

The field list is the block that owns what the run returns. Codex assembles its result from that list and adds little else, so a requirement stated in another block has no place to land. This is the same ownership principle that governs verdicts (`a-verdict-stated-outside-its-owning-block-competes-with-it.md`), applied to output.

The read-back result is the second cost. A host can describe the right behavior for a rule and not perform it, which is why the read-back never replaces the behavioral eval.

## When to Apply

- A change adds a reporting duty to a skill that ends in a structured result. Add the field in the same change, and add the caller's reader or a parity test for it, as the "Handoffs" rule in `skills/CODING_STANDARDS.md` requires for anything a skill returns.
- An eval of a reporting rule passes on one host. Run it on Codex before believing it.
- Not established here: whether the same loss happens when the run ends in a prose summary and not a field list. `ce-work`'s standalone summary was not exercised.

## Examples

Before, the reporting duty lived only in the reference read during implementation:

```markdown
Report a choice with the task's outcome when a reasonable implementer could have gone the other way ...
```

After, the same paragraph stands and the result's owning list names it:

```markdown
Return:

- `status`: `complete`, `blocked`, or `failed`
...
- `reported_decisions`: every decision reported under **Report the decisions that change the result** in `references/implementation-loop.md`. ...
```

## Related

- [a-verdict-stated-outside-its-owning-block-competes-with-it](a-verdict-stated-outside-its-owning-block-competes-with-it.md): the same ownership principle for a decision.
- [paired-old-vs-new-injection-skill-evals](paired-old-vs-new-injection-skill-evals.md): technique 3 argues for a named field from downstream testability. This learning adds that on Codex the information may not be produced at all without the field.
- [subordinate-the-failing-shape-to-the-condition](subordinate-the-failing-shape-to-the-condition.md): another case where Codex follows the concrete shape on the page and only a multi-host run shows it.
