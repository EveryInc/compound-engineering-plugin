---
name: ce-work
description: Execute a plan or concrete work prompt end-to-end. Use when implementing from a plan document, a spec path, or a clear build request; use ce-debug for open-ended bugs. Use when an outer orchestrator needs implementation and local verification only, without the shipping tail.
argument-hint: "[Plan path or work description; blank uses latest] | [mode:return-to-caller <plan path or work statement> for outer orchestrators]"
---

# Work Execution Command

## Outcome

- **Result:** A fully implemented, locally verified change set from a plan, specification, or concrete work prompt.
- **Next consumer:** In standalone use, the shipping workflow takes the verified change through review and delivery. In Return-to-Caller Mode, the invoking workflow receives the structured implementation and verification result and owns its remaining gates.
- **Done:** Every in-scope task is complete, required verification evidence is recorded, relevant checks pass, and the run reaches its gated shipping handoff or a complete return result. Report an explicit blocker when it cannot finish.
- **Intent:** Finish the requested feature without renegotiating the plan or transferring canonical integration authority. Workers receive bounded units; the host orchestrator inspects actual changes and owns authoritative verification and canonical commits.

## Execution Workflow

**Bundled references must be read, never approximated.** Resolve each reference or script path named below from this skill's loaded `SKILL.md` directory, using the full skill path the harness supplied, and never glob the target repository to find a bundled file. Read each reference when you enter the phase it governs; a read made before that phase does not satisfy it. A reference this file says to read again is read again at its step only when its full text is no longer in context, as after a compaction. If the harness does not expose the skill directory, or a required file cannot be read, stop before the action it governs and report which file is missing. Do not reconstruct its rules from memory; report the missing reference instead of continuing without it.

### Phase 0: Input Triage

Before any other input decision, read `references/input-triage.md`. It decides the source, control tokens, plan readiness, and bare-prompt sizing. Three rules from it hold here:

- A bare prompt that is Trivial — one or two files, no behavioral change — skips the task list. A purely mechanical diff also ships without a post-PR watch. When either is uncertain, take the fuller route.
- A bare prompt that `ce-plan` already sized in this session is executed, not planned again. A decision the user would weigh is asked as a question, never as a route back to `ce-plan` or `ce-brainstorm`.
- If that reference cannot be read, stop; never treat control tokens or a non-executable artifact as code work.

When triage selects Return-to-Caller Mode, read `references/return-to-caller.md` immediately and record that it governs how this run ends. If it cannot be read, stop before any mutation; do not fall back to standalone behavior.

### Phase 1: Quick Start

1. **Establish the workspace.** Before moving branches, editing, dispatching, or committing, read `references/workspace-setup.md`. It decides the checkout, branch, dirty files, and task setup. Never write without a writable canonical checkout, and never write on the real default branch unless the user explicitly directed that, in this session or as a standing instruction.

   **Do not commit or publish anything the user did not offer.** When a unit needs a file that was already dirty, standalone mode asks once whether to include or exclude that file. Return-to-Caller Mode neither asks nor edits it; it returns blocked, naming the collision and how to recover.

2. **Settle who writes the code.** This session writes it, directly or through subagents, unless the user or the project's active instructions assign implementation to another model or harness. A model named in the feature's own content is not an assignment.

   When there is an assignment, the named model writes all the code, through whatever interface this host can reach it by, such as its CLI, and at the reasoning effort the user named, if any. Read the "Give each worker" list in `references/execution-strategy.md` and brief it with that, for one unit or for the whole plan. Check what it changed, send fixes back to it, and make the commits yourself. The rules here and in the references about inline work, worker models, and failed launches apply only to code this session writes.

   If the named model cannot run or cannot finish, do not write the code yourself or use a different model unless the assignment allows a fallback. Stop, and report what failed, what is already done, and how to resume. Say in the final report who wrote the code.

3. **Choose the strategy.** Work that is one unit, or units that each depend on the one before, runs inline in this context, unless this context is already crowded. Otherwise, before choosing inline, serial, or parallel execution, and before dispatching any subagent, read `references/execution-strategy.md`.

   Hand a step to a read-only subagent when it would fill this context with output you will not need again, such as a wide search, long logs, or a debugging hunt. Keep only its answer. Small steps, and the code a change needs, stay here.

### Phase 2: Execute

Before the first implementation write, including on the Trivial route, read `references/implementation-loop.md`. It decides what gets built, what proves it, and how each unit is committed.

The commit rule from this file stays in force throughout: every implementation commit names only that unit's owned files. A bare `git commit` can absorb the user's pre-existing index, so it is forbidden.

Keep going until every in-scope unit is done. A progress update does not end the run; stop before that only for a named blocker.

### Phase 3-4: Quality Check and Finishing Work

After the tasks and local verification are complete, standalone mode reads `references/shipping-workflow.md` before any quality check or delivery. It decides simplification, code review, final validation, and delivery.

**Code-review completion gate (standalone only).** Before the final commit, loading a shipping skill, starting a project shipping process, or reporting shipment, verify and record a completed `ce-code-review` receipt, a project-declared review artifact, or an exact authorized skip backed by its required evidence. The shipping reference defines what qualifies. Stop before the handoff and name the missing review receipt if none qualifies. A mental self-review or findings applied earlier never qualify.

## Return-to-Caller Mode

Return-to-Caller Mode performs implementation and local verification only. It must not enter Phase 3-4 or run final simplification, code review, PR creation, CI watching, babysitting, or any other standalone shipping action; the caller owns those steps.

Immediately before emitting the result, read `references/return-to-caller.md` again. It alone defines the full return result, the check that evidence is complete, how a repeated run recovers, and `standalone_shipping_skipped: true`. Do not build a complete result from this file.

If that required read fails after planning or implementation created state, preserve every changed file, commit, and workspace. Return the minimum blocked result from this file: `status: blocked`, `plan_path`, `changed_state`, and `blockers` naming the missing reference and how to resume. Do not erase partial state, report success, or fall into the standalone shipping path.
