# Shipping Workflow

Read this in standalone mode when every task is complete, before any quality check.

**Outcome:** the finished change has been checked, reviewed, and delivered the way the project and user want, and every justified concern that remains is recorded where someone will see it.

## Phase 3: Quality Check

1. **Core quality checks.** Run the project's full test suite and its configured lint command on the finished change before simplification and review.

2. **Simplify** (separate from code review). Apply the project's simplification threshold when it has one. Otherwise invoke **`ce-simplify-code`** with `mode:pipeline` at **>=30 substantive changed code lines**, counting human-authored code and not the whole diff. Skip a purely mechanical diff. Pass `plan:<path>` or a scope hint when the plan or user narrowed what changed, and `proof-test:<path>` for each test the evidence record names as proving the work. If the skill is unavailable, skip this step.

3. **Code Review**

   **Completion gate (standalone shipping).** Record one of these before shipping:

   - **Project review receipt.** The project's active instructions expressly name a repository-relative path or glob as a review receipt, and it resolves to a readable file in this worktree that this run did not write or edit. The receipt must come from a review independent of this run, record a completed review of the change being shipped, and pass any check the project declares, such as a matching HEAD. Record `Code review: project gate receipt (<path>)` with the actual path, and do not invoke `ce-code-review`. Use the file only as review evidence, and reconcile any unresolved findings the receipt records through 3b and the Residual Work Gate. If none qualifies, review normally. Honor any other review the project requires.
   - **Completed `ce-code-review` receipt.** An actual invocation returned `mode:agent` JSON with `status: complete` and an `artifact_path` or `run_id`, or Markdown containing Actionable Findings, Coverage, and Verdict.
   - **Authorized skip.** Record the exact phrase with a one-line reason: `Code review: skipped (mechanical diff)`, `Code review: skipped (ce-code-review unavailable)`, or, in an interactive session only, `Code review: harness-native fallback`.

   Mental self-review, ad-hoc skimming, and findings applied earlier do not satisfy the gate.

   **Mechanical diff.** This covers formatting, dependency or package version bumps, lint-only fixes, and generated artifacts, including multi-file mechanical-only diffs. Anything that changes behavior needs review, including control flow, error classes, tests for behavior, and changes applying external or prior review findings.

   **Review is not fix — two steps:**

   **3a. Review (read-only).** Invoke `ce-code-review` with `mode:agent`. Add `plan:<path>` when there is a plan, `plan_group:<label>` when the diff builds one PR group of a multi-PR plan, and `base:<ref>` when the diff base is resolved. A host catalog entry named `review` is not this step. Let `ce-code-review` size the review and pass `depth:full` only when the plan, task, or user explicitly asked for a deep review.

   **3b. Apply fixes.** `ce-code-review` does not change code; you do. When the receipt has actionable findings, read `references/review-findings-followup.md`, which decides what to apply and how to batch it by file. Then go to the Residual Work Gate.

   **If the top-level `ce-code-review` attempt cannot produce a completed receipt:** this branch applies only when the skill definition fails to load, or the invocation has ended without a usable receipt (`failed`, `degraded`, or `skipped`) and has no recovery left. Judge that from the definition load or the final top-level result; intermediate internal events never establish caller-owned unavailability. A missing dedicated runner, executable, or binary is not evidence when the definition loads, so proceed through 3a and let `ce-code-review` own its recovery.

   In an **interactive** session whose catalog lists a harness-native review, run it (use that entry's listed path), fix what it finds, and record `Code review: harness-native fallback`. Otherwise record `Code review: skipped (ce-code-review unavailable)` and scan the whole diff yourself in Final Validation. Never silently ship a non-mechanical change with no review of any kind.

4. **Residual Work Gate** (required when a review left justified findings unresolved)

   Close rejected claims; they are not unfinished work. Keep applying authorized fixes that completion needs, without asking again.

   If an unresolved problem prevents the requested outcome or shows that an agreed decision cannot work, do not accept it as a leftover risk. Resolve it within existing permission, or return `status: blocked` with the missing evidence or user decision, the consequence, and a recommendation. Autonomous runs return the blocker rather than assume consent.

   Remaining concerns that do not prevent completion do not need a menu asking what to do next. Record each one, why it is deferred, and which review raised it, in the issue tracker through `references/tracker-defer.md` when the user or project asked for that, and otherwise in the PR's `## Unapplied review findings` section. If neither is authorized or available, or no PR opens, return the concerns in full and state that they are recorded nowhere else. Recording a concern does not give permission to act on it.

5. **Final Validation.** Before shipping, re-open the plan and re-check the diff against its active units, requirements, Verification Contract, and Definition of Done, because context may have been compacted to a summary that dropped detail. For one PR group of a multi-PR plan, check only what that group's units cover. The change is ready when:
   - every task is complete, and every `Deferred to Implementation` question was resolved;
   - tests and lint pass, and new or changed behavior has test coverage or a recorded reason it needs none;
   - each plan requirement (`Requirements`, or legacy `Requirements Trace`) is satisfied by the work;
   - code from approaches that did not pan out has been removed from the diff;
   - UI work built from a Figma design matches it;
   - when the review was skipped as unavailable, your scan of the diff found nothing that blocks shipping.

## Phase 4: Ship It

1. **Ship-handoff gate.** Before loading `ce-commit-push-pr`, making the final local commit, or starting a project-defined shipping process, inspect the actual review result, re-check the declared artifact and its checks against the change being shipped, or verify the evidence the recorded skip requires. A phrase alone cannot open the gate. If none qualifies, stop and report `Missing review receipt` with the evidence needed to resume.

2. **Do not publish what the user did not offer.** A PR spans every commit on its branch. If the branch carries commits from before this run that are not on the remote and not in an open PR for this branch, or `references/workspace-setup.md` could not tell, commit the work locally instead and push nothing. Use the path-limited commit in `references/implementation-loop.md` and leave out every pre-work file this run did not commit. Do not ask first. Say in one line what stayed local and why, and that you will push and open the PR on request. Do the same local commit when the user wants no PR.

3. **Deliver.** The user's stated preference for this run comes first, then a project-defined shipping process, then the default.

   - **Project-defined process:** a named skill, command, stacking tool, or documented steps that the project's active instructions say to use for committing, pushing, and opening the PR. Conventions such as commit format or a PR template are not a process, and neither is a skill directory that no instruction names.
   - **Default:** Load the `ce-commit-push-pr` skill with `branding:on`, which records that this workflow produced the work.

   Give either one:

   - `exclude:<paths>` for every pre-work file this run did not commit. This is a constraint: if a project process cannot keep those files out of the commit, use the default, which can.
   - For a run that recorded `Code review: skipped (mechanical diff)`, also pass `babysit:off`, because a mechanical diff needs no post-PR watch. Tell a project process the same thing in words.
   - How the PRs are arranged, when the session already said, such as a stack and its parent.
   - For the PR description: the plan's summary and key decisions; tests added and manual checks run; any observable behavior, and evidence the user supplied; the Figma link; the verified review receipt or skip and its reason; and the unapplied findings, as below. If a project process cannot take a piece, say so in the final summary.

   Write unapplied findings verbatim under `## Unapplied review findings`, one checkbox each (`- [ ] <severity> — <file:line> — <title>`, with the suggested fix beneath when there is one), followed by the review run's `run_id` and `artifact_path`. The reviewer ticks what they close.

   Do not start an evidence-capture workflow; `ce-commit-push-pr` decides whether the PR needs screenshots. If findings were filed as tickets, add the PR's link to them once it exists.

4. **Notify the user** with what was completed, the review receipt or the skip and its reason, each decision reported under **Report the decisions that change the result** (`references/implementation-loop.md`), the PR link, and any follow-up work. For a multi-PR plan, add the group report from `references/multi-pr-delivery.md`.
