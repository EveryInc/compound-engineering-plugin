---
title: "A closed list in a skill can stop a behavior the host shows without it: run a no-skill control before diagnosing"
date: 2026-12-27
category: skill-design
module: skills/ce-plan
problem_type: design_pattern
component: development_workflow
severity: medium
applies_when:
  - A report says a skill never does something the host agent can do unaided
  - A skill step names the sources, tools, or inputs to use and says nothing about others
  - Choosing between a light hint and a stated condition for a behavior the skill omits
tags:
  - skill-design
  - skill-eval
  - cross-host
  - control-arm
  - research-sources
  - ce-plan
related_issue: https://github.com/EveryInc/compound-engineering-plugin/issues/810
related_pr: https://github.com/EveryInc/compound-engineering-plugin/pull/2261
---

# A closed list in a skill can stop a behavior the host shows without it

## Context

Issue #810 asked when platform skills, such as an installed Vercel skill, should be consulted during planning. Reading the code suggested a cause: `skills/ce-plan/references/agents/best-practices-researcher.md` searches a fixed set of folders, so plugin-installed skills looked invisible to it.

That diagnosis was wrong. Run alone, the researcher opened the plugin-installed skill on Claude, Codex, and Antigravity.

The cause was one level up. Phase 1.1 in `skills/ce-plan/references/research.md` named the research sources, and installed skills were not among them. Codex on `gpt-6.2-sol` treated the list as complete.

## Guidance

**Run the task without the skill as a third arm.** An old-versus-new comparison shows that the skill fails. It does not show whether the host lacks the behavior or the skill suppresses it. The fix differs: a missing behavior needs teaching, a suppressed one needs the skill to stop excluding it.

**Test the suspected component alone before editing it.** One run per host was enough to clear the researcher.

**State the condition; a hint may not reopen the list.** Codex opened the relevant skill at these rates:

| Arm | Opened the skill |
|---|---|
| No CE skill (control) | 2 of 3 |
| `ce-plan` before, same batch as the wordings below | 0 of 6 |
| Hint that skills are "a research source too" | 1 of 6 |
| Stated condition: read a skill that covers a platform a plan decision depends on | 6 of 6 |

The control ran in an earlier batch than the two wordings. It supports the diagnosis and is not a measured gain.

**Check restraint too.** On an unrelated task after the change, Claude and Codex opened no skill in 2 runs each. Antigravity opened one in 1 of 5.

## Why This Matters

Claude and Antigravity opened the skill despite the list, so an eval on either host alone would have shown no defect. Editing the researcher from the first diagnosis would have changed a component that worked and left the failure in place.

## When to Apply

Use the control when the missing behavior is something the host could do unaided. Skip it when the skill defines the behavior, such as an output format, because no host produces that without being told.

## Related

- [paired-old-vs-new-injection-skill-evals.md](paired-old-vs-new-injection-skill-evals.md): the two-arm method this adds a control to
- [subordinate-the-failing-shape-to-the-condition.md](subordinate-the-failing-shape-to-the-condition.md): another measured difference between wordings on a literal host
