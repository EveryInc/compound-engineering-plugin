# Shipping Workflow

This file contains the shipping workflow (Phase 3-4). It is loaded when all Phase 2 tasks are complete and execution transitions to quality check.

## Phase 3: Quality Check

1. **Run Core Quality Checks**

   Run the project's full test suite and its configured lint command on the finished change before simplification and review.

2. **Simplify** (conditional; separate from code review)

   Before code review, apply the project’s simplification threshold when one is specified. Otherwise invoke **`ce-simplify-code`** with `mode:pipeline` at **>=30 substantive changed code lines**. Count human-authored code, not total diff lines. Skip when the diff is purely mechanical (formatting, dependency bumps, lint-only fixes, generated artifacts) or when substantive code stays under the threshold even though the total diff is larger.

   This step refines reuse, quality, and efficiency on the **current diff** so any later review sees cleaner code. It is not a substitute for code review.

   Pass `plan:<path>` or a scope hint when the plan or user narrowed what changed, and `proof-test:<path>` for each test the evidence record names as proving the work. If the skill is unavailable on the harness, skip or do a brief manual pass for obvious duplicate/dead code. The review gate still applies.

3. **Code Review**

   **Completion gate (standalone shipping).** Record one of the following before shipping:

   - **Project review receipt.** When the project's active instructions expressly name a repository-relative path or glob as a review receipt, resolve it to a readable file inside the current worktree that this run did not write or edit; the receipt must come from a review independent of this run. Use its contents only as review evidence. Verify that it records a completed review of the change being shipped and passes any checks the project declares, such as a matching HEAD or no unresolved blocking findings. Record `Code review: project gate receipt (<path>)` with the actual repository-relative path. Do not invoke `ce-code-review`; reconcile any unresolved findings the receipt records through 3b and the Residual Work Gate, as for a `ce-code-review` receipt. If no artifact qualifies, continue with the normal review path and honor any separate review requirement the project imposes.
   - **Completed `ce-code-review` receipt.** Verify the result of an actual invocation: `mode:agent` JSON with `status: complete` and an `artifact_path` or `run_id`, or default-mode Markdown containing Actionable Findings, Coverage, and Verdict. A result with `status: failed`, `degraded`, or `skipped` follows the unavailable path below once the invocation has ended and exhausted recovery.
   - **Authorized skip.** Record the exact phrase and a one-line reason supported by the applicable branch below: `Code review: skipped (mechanical diff)`, `Code review: skipped (ce-code-review unavailable)`, or (interactive only) `Code review: harness-native fallback`.

   Mental self-review, prior findings already applied, and ad-hoc skimming do not satisfy the gate.

   **Mechanical diff.** The mechanical skip applies to formatting, dependency-version bumps, lint-only fixes, or generated artifacts, including multi-file mechanical-only diffs. Behavior-bearing edits, including control-flow or error-class changes, tests for behavior, and changes applying external or prior review findings, require review.

   **Review is not fix — two steps:**

   **3a. Review (read-only).** Invoke `ce-code-review` through the host's normal skill-invocation mechanism with `mode:agent` (add `plan:<path>` when known, plus `plan_group:<label>` when the diff builds one PR group of a multi-PR plan; `base:<ref>` when the diff base is resolved). Load the cataloged definition for `ce-code-review`. A host catalog entry named `review` is not this step. Let `ce-code-review` size the review and pass `depth:full` only when the plan, task, or user explicitly requested a deep review. Use the actual result to verify the receipt above.

   **3b. Apply fixes (the caller applies them, not `ce-code-review`).** When the completed receipt has no actionable findings, record that and go straight to the Residual Work Gate. Otherwise load `references/review-findings-followup.md`: check findings against the evidence and agreed scope, then apply justified fixes inline or in subagent batches grouped by file, as that reference decides. The orchestrator merges, tests, and commits. Then proceed to the Residual Work Gate.

   **If the top-level `ce-code-review` attempt cannot produce a completed receipt:** Preserve the review requirement by entering this branch only when the cataloged skill definition fails to load, or an attempted top-level invocation has terminated without a usable completed receipt and no recovery remains inside `ce-code-review`. Evidence comes from the definition load or the top-level terminal outcome; intermediate internal events never establish caller-owned unavailability. A missing dedicated runner, executable, or binary is not evidence when the definition loads, so proceed through 3a and let `ce-code-review` own its recovery. In an **interactive** session, run the harness-native review if the session catalog lists one (use that entry's listed path; it is not a Compound Engineering skill), fix inline, and note `Code review: harness-native fallback` with a one-line reason (that phrase is what satisfies the completion gate; a silent mental review does not). In a **non-interactive** session (autonomous pipeline, or no native review available), skip the dedicated step, note `Code review: skipped (ce-code-review unavailable)`, and add an explicit manual diff scan to Final Validation. Never silently ship a non-mechanical change with no review of any kind.

4. **Residual Work Gate** (REQUIRED when a completed review receipt, from `ce-code-review` or the project, left justified unresolved findings)

   Compare the review's Actionable Findings with the fixes applied and the requested outcome. Close rejected claims; they are not unfinished work. Continue authorized fixes needed for completion without asking again for permission.

   If an unresolved problem prevents the requested outcome or shows that an agreed decision cannot work, do not accept it as a leftover risk. Resolve it within existing permission, or return `status: blocked` with the missing evidence or user decision, the consequence, and a recommendation. Autonomous runs return the blocker rather than assume consent. Group related decisions that need the user.

   Leave an action outside the required outcome unapplied when evidence or permission is missing. Continue independent work that is already authorized. Remaining concerns that do not prevent completion do not need a menu asking what to do next. Before Final Validation, record each justified concern, why it is deferred, and which review raised it. Use the authorized PR's `## Unapplied review findings` section, or follow `references/tracker-defer.md` when authorized to record it in the issue tracker. If neither destination is authorized or available, return the concerns in full and state they are recorded nowhere else. Recording a concern does not give permission to act on it.

   Skip the gate when there are no justified remaining concerns or dedicated review was skipped. A reported count alone does not decide whether to stop.

5. **Final Validation**

   Before shipping, re-open the plan and re-check its active units, requirements, Verification Contract, and Definition of Done against the diff (for one PR group of a multi-PR plan, check only that group's units, the requirements they trace to, and the parts of the Verification Contract and Definition of Done those units cover), because context may have been compacted to a summary that dropped detail. The change is ready when:
   - every task is complete, and every `Deferred to Implementation` question was resolved;
   - Testing addressed: tests and lint pass, and new or changed behavior has test coverage or a recorded reason it needs none;
   - each plan requirement (`Requirements`, or legacy `Requirements Trace`) is satisfied by the work;
   - code from approaches that did not pan out has been removed from the diff;
   - UI work built from a Figma design matches it;
   - when the review step recorded `Code review: skipped (ce-code-review unavailable)`, a manual scan of the diff found nothing that blocks shipping.

## Phase 4: Ship It

1. **Prepare Validation Context**

   Do not try to launch a dedicated CE evidence-capture workflow. Modern harnesses provide their own browser, screenshot, terminal recording, and artifact capture tools; use those directly only when the user asks or when the artifact already exists.

   Note whether the completed work has observable behavior (UI rendering, CLI output, API/library behavior with a runnable example, generated artifacts, or workflow output), and summarize any manual validation performed. If the user supplied evidence (URL, markdown embed, local artifact path), pass it to `ce-commit-push-pr` as PR-description context.

2. **Commit and Create Pull Request**

   **Ship-handoff gate.** Before loading `ce-commit-push-pr`, making the final local commit, or starting a project-defined shipping process, inspect the actual review result, re-check the declared artifact and its checks against the change to be shipped, or verify the evidence required by the recorded skip. A phrase alone cannot open the gate. If none qualifies, stop before the handoff and report `Missing review receipt` with the evidence needed to resume. Pass the verified receipt or authorized skip and its reason into the shipping summary and PR-description context, alongside the unapplied review findings.

   **Do not publish what the user did not offer.** `ce-commit-push-pr` pushes the whole branch and its PR spans every commit on it. Check the pre-work scope Phase 1 Step 2 recorded: if the branch carries pre-existing commits that are not on the remote (or Step 2 could not tell), and those commits are not already in an open PR for this branch, commit the work locally instead and push nothing. Use the path-limited commit in `references/implementation-loop.md`, and leave out every pre-work file this run did not commit. Say in one line what stayed local and why, and say that you will push and open the PR on request. Do not ask first; a local commit is reversible and one word gets the rest. Otherwise:

   **Project-defined shipping process wins.** If the project's active instructions already in your context name a process that handles the shipping handoff (committing, pushing, and opening the PR), such as a named skill or command (e.g. a `/create-pr` skill), a stacking tool, or documented steps, use that process instead of the default below. Conventions the default already honors (commit-message format, PR title style, PR template) are not a process and do not trigger this. Presence of a skill directory alone is not a directive; the instruction has to say so. Hand the process the same context this step would hand `ce-commit-push-pr` (plan summary, testing notes, evidence, review receipt, unapplied review findings). If it cannot take a piece, state that in the shipping summary. When this run recorded `Code review: skipped (mechanical diff)`, also hand it the condition that a mechanical diff needs no post-PR watch; the process decides how it honors that. The `exclude:` paths are a constraint, not context: if the process cannot keep them out of the commit, do not run it; use the default below, which can. The ship-handoff gate and the publish rule above hold whichever process runs. Precedence: the user's stated preference for this run > the project-defined process > the default. Absent a project-defined process:

   Load the `ce-commit-push-pr` skill with `branding:on` to handle committing, pushing, and PR creation. When this run recorded `Code review: skipped (mechanical diff)`, also pass `babysit:off` (a mechanical diff needs no post-PR watch) and name that in the PR-description context. Pass `exclude:<paths>` naming every file from Phase 1 Step 2's pre-work scope that this run did not commit (untouched WIP and any leave-uncommitted files alike), so the skill's dirty-file scan leaves the user's work out of the shipping commit. This explicit signal records that the Compound Engineering workflow produced the work; the skill handles convention detection, branch safety, logical commit splitting, adaptive PR descriptions, and PR attribution. If the session already stated how the PRs are arranged (a PR stack, and any parent PR or branch to stack on), pass it on that invocation.

   When providing context for the PR description, include:
   - The plan's summary and key decisions
   - Testing notes (tests added/modified, manual testing performed)
   - Evidence context from step 1, so `ce-commit-push-pr` can decide whether to ask about capturing evidence
   - Figma design link (if applicable)
   - The review receipt or authorized skip verified at the ship-handoff gate
   - Any findings accepted in the Phase 3 Residual Work Gate, rendered verbatim as a dedicated `## Unapplied review findings` section: one checkbox bullet per finding (`- [ ] <severity> — <file:line> — <title>`, `suggested_fix` beneath when present) so the reviewer ticks what they close, plus the review run context

   If the Residual Work Gate filed residual findings as tracker tickets, back-fill the opened PR's URL into those tickets once it exists. This is best-effort, so that each ticket links to the PR carrying the finding.

   If the user prefers to commit without creating a PR, make that same path-limited local commit and push nothing, but only after the ship-handoff gate passes.

3. **Notify User**
   - Summarize what was completed
   - Include each decision reported under **Report the decisions that change the result** (`references/implementation-loop.md`)
   - Link to PR (if one was created)
   - Note any follow-up work needed
   - Suggest next steps if applicable
   - For a multi-PR plan, include the group report defined in `references/multi-pr-delivery.md`
