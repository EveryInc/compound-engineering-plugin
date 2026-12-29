# `ce-work`

> Execute against the plan's guardrails, figure out the HOW with code in front of you, ship complete features, and hand off to a clean PR.

`ce-work` is the execution skill. Give it a plan, or a bare prompt for smaller work, and it implements against the plan's guardrails, runs tests as it goes, picks a safe scheduling strategy, runs quality gates, and hands off to a commit + PR flow. You can ask for another model or harness to write the code. The session you started still checks the result, commits, and ships.

The plan is a decision artifact: authoritative for scope, decisions, units, and tests. `ce-work` figures out the actual implementation itself. This is the HOW phase that `ce-plan` deliberately does not pre-write.

After code review, the host resolves verified fixes within the requested work and checks the result. The handoff reports changes, verification, and worthwhile unresolved work. Reasons for rejecting review suggestions stay with the review evidence; they do not become a new list of concerns for the user.

Project simplification thresholds override the default. Deployment guidance belongs in the shipping handoff and must distinguish expected behavior changes from regressions.

Incremental commits follow the same message precedence as `ce-commit`: project conventions, then the recent log pattern, then conventional commits. A user override wins. This also applies in return-to-caller mode.

It is the fourth step in the compound-engineering ideation chain:

```text
/ce-ideate         /ce-brainstorm      /ce-plan             /ce-work
"What's worth      "What does this     "What's needed       "Build it."
 exploring?"        need to be?"        to accomplish
                                        this?"
```

`ce-work` is mostly software-focused: it commits, runs tests, opens PRs, and integrates with code review. One carve-out exists. A plan marked `execution: knowledge-work` (produced by `ce-plan`'s approach-altitude flow) routes to a path that reads sources, synthesizes, and saves a deliverable, skipping the code lifecycle. Non-software work without that marker still ends at `ce-plan`, and a human executes it.

---

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Reads an implementation-ready plan (or scopes a bare prompt), executes against the guardrails, runs tests continuously, ships a reviewed PR |
| When to use it | Implementing a plan with sufficient implementation direction and verification; small or medium bare-prompt work; resuming partly-shipped work |
| What it produces | Commits and a PR (or just commits on the no-PR path). Knowledge-work plans produce a saved deliverable instead. |
| Caller-owned mode | For outer orchestrators (for example `lfg`): `mode:return-to-caller <plan path>` implements and locally verifies, then returns a structured envelope and skips the standalone shipping tail (final simplify, review, PR, CI). Mid-implementation "Simplify as You Go" still runs. |
| What's next | Review the PR; run `/ce-compound` to capture learnings |
| Distinguishing | Plan-aware idempotency, conservative parallel waves, host-owned verification and commits, operational validation in the PR |

---

## Example invocations

An empty invoke picks the newest eligible implementation-ready code plan in `docs/plans/`, and stops instead of guessing if the newest match is still requirements-only, knowledge-work, or an approach-plan. A requirements-only path is refused until `ce-plan` enriches it. A path argument is the plan to execute. Naming a model changes who writes the code, not who verifies or ships.

```text
# Execute a specific implementation-ready plan and own the shipping tail
/ce-work docs/plans/notification-mute.md

# Implement a clear small or medium task without writing a plan first
/ce-work extract a shared duration formatter from the notification views

# Pick up the newest eligible implementation-ready code plan in docs/plans
/ce-work

# If this file is still requirements-only, the run stops and offers ce-plan
/ce-work docs/plans/2026-08-10-feat-notification-mute-plan.md

# Execute a knowledge-work plan: read sources, synthesize, skip the code lifecycle
/ce-work docs/plans/2026-08-12-research-memo-approach.md

# Have another harness or model write the code; this session still verifies and ships
/ce-work use Codex for implementation on docs/plans/2026-07-15-example.md
/ce-work implement docs/plans/2026-07-15-example.md with Cursor
/ce-work use Codex to add retry limits to the existing webhook sender

# Outer orchestrator: implement and locally verify, then return a structured envelope
/ce-work mode:return-to-caller docs/plans/notification-mute.md
```

Start with `ce-plan` when the work is large or the product shape is still open. Bare-prompt mode is for work you can already scope.

---

## The Problem

Asking an agent "implement this plan" goes wrong in predictable ways:

- Reimplementing already-shipped work when picking up a partly-finished branch
- Treating the plan as a script: editing the literal files listed even when a different shape would be cleaner
- Tests with everything mocked, which prove logic in isolation and say nothing about whether layers interact
- Half-finished features: visible work done, callbacks unwired, edge cases untouched
- Parallel work with silent data loss: multiple agents writing the same file, and only the last write survives
- No quality gate: the diff goes straight to PR with no simplification pass, no review, no operational monitoring

## The Solution

`ce-work` runs execution as a structured process with explicit gates:

- The plan is authoritative for WHAT; the agent figures out HOW with code in front of it
- An idempotency check before each task: if verification is already satisfied, skip it
- Scope-appropriate implementation (inline or through subagents) and scheduling (serial or bounded independent waves)
- Test discovery and evidence selection before behavior changes, plus integration coverage before any task is marked done
- Portable self-sizing code review: resolve justified fixes within scope, stop for blockers requiring evidence or a user decision, and record other worthwhile concerns
- Every PR carries an operational validation plan: what to monitor, what triggers rollback

---

## What Makes It Novel

### Plan-aware execution, then idempotent re-entry

`ce-work` reads the plan as a decision artifact, not a script. It reads the contents to establish whether implementation can start. A Product Contract without implementation planning goes back to `ce-plan`. Material existing prerequisites must match repository evidence; unresolved blockers stop execution. Planned new files need not exist yet, and old readiness labels do not override the contents. Scope, decisions, U-IDs, files, test scenarios, and verification criteria are authoritative. The plan body stays read-only during execution; progress lives in git commits and the task tracker.

When a plan cites a prototype for the active work, the host and its workers inspect the relevant decisions and selected screens or states when accessible. Worker packets carry the source citation and its qualifications. The absolute locator can reach the original checkout from another worktree on the same machine; a missing optional prototype does not block execution, and plan requirements govern conflicts.

Before each task, it checks whether the unit's work already exists and matches the plan's intent. If verification is already satisfied, it marks the task complete and moves on. A unit whose deliverable is out-of-repo state (a console setting, a DNS record) has no git-derived completion signal, so its status is decided from the observed state of the deliverable, never re-applied off a clean tree. This matters most when resuming after context compaction, picking up someone else's branch, or returning to a partly-shipped plan weeks later.

### Plans that ship as several PRs

When a plan's execution profile splits the work into several PRs, a standalone run builds every group it can and lets only the merges go in order. It skips groups already merged or in an open PR, builds a group on top of the group whose code it uses, and holds a group back only when its `Waits on:` line says it needs an earlier merge or a deployment the user has confirmed. Where the project stacks PRs, the groups open as one stack; otherwise each group publishes on a fresh branch once the group before it merges, after rerunning its checks there. On hosts that can start separate long-lived sessions in their own checkouts (T3, Orca, Codex cloud tasks), each group runs in its own session and the main thread coordinates. Re-running `ce-work` on the same plan continues where the last run stopped. Under `lfg`, which calls `ce-work` in return-to-caller mode, every unit is built on one branch and `lfg` stacks the groups.

### Workspace and scheduling are separate decisions

Independent units in the same dependency layer run as a parallel wave of fresh, single-use workers, using whatever isolation the current harness provides. That spends more tokens than working inline, in exchange for finishing sooner. Units that must run in sequence gain no time from a worker, so they run inline in the active checkout unless the context is crowded enough that a fresh window would help. A step that would fill the context with output not needed again, such as a wide search, long logs, or a debugging hunt, goes to a read-only subagent that returns only the answer; small steps, and the code a change needs, stay in the main context.

The scheduler may author a bounded wave concurrently only after checking dependencies, actual and expected paths, shared interfaces, generated or config surfaces, migrations, and shared runtime resources. Results then fold in one at a time against the advancing canonical tree. A clean patch is not proof of semantic compatibility; overlap or uncertainty returns the affected work to host resolution, re-dispatch, or serial execution.

When the plan defines U-IDs, they propagate as task prefixes, into commit messages, and into the final summary. U-IDs are stable, so this survives plan edits. Brainstorm-origin IDs (R/A/F/AE) are preserved when present.

### Test evidence, review, and operational validation

A task is not done when the code compiles. Before changing behavior, `ce-work` discovers the existing test files and chooses the right proof: use an existing failing test, update or strengthen the existing test that owns the contract, add a focused failing test, capture characterization coverage, or record a deliberate exception with replacement verification. Tests prove the behavior the unit builds: vague scenarios get made concrete, but a category the plan left out is not a gap to fill. Before marking a task complete, it traces two levels out for callbacks, middleware, and observers, and keeps the paths that already worked through them working.

### Building what was asked

The plan, or the request when there is no plan, defines what gets built. A mechanism nobody asked for, such as a guard, fallback, option, or abstraction, is added only when an existing contract requires it, when leaving it out lets harm land before anyone catches it, or when adding it later would be expensive (stored data, a shared interface, money, security). Anything else is reported as considered and not built, and the plan's non-goals stay unbuilt unless implementation turns up new evidence. `ce-work` never narrows requested behavior to fit a safeguard; when a needed safeguard conflicts with it, a trade-off the plan already decided is built as decided, and an undecided one goes back to the requester. When it replaces an interface whose callers are all in the repository, it updates the callers and removes the old version. When two fixes for the same failing check have not worked, it stops patching and checks the assumption both relied on. It corrects a wrong plan assumption within scope, and stops only when correcting it needs a decision, authority, or input it does not have.

Standalone `ce-work` verifies a review receipt or an authorized skip before handing off to any commit or PR workflow. It reports `Missing review receipt` if it reaches that handoff without qualifying evidence. Supported skips cover purely mechanical diffs and an unavailable `ce-code-review`, with a harness-native review available as an interactive fallback.

To reuse a project's independent review, name its artifact in the active project instructions. For example, “Use `reviews/*.md` as the review receipt. The log must name the current HEAD and have no unresolved blocking findings.” When a matching file records a completed review of the change and passes the project's checks, `ce-work` records `Code review: project gate receipt (<path>)` in the shipping summary and PR context and proceeds without duplicate review.

The default review is `ce-code-review`. `ce-work` checks its findings against project evidence and applies justified fixes within scope. It stops when essential evidence, a user decision, or permission is needed to complete the requested work. When `ce-work` returns work to another agent, that agent owns the review.

### Smart triage on bare prompts

Not every invocation has a plan. `ce-work` accepts a bare prompt and triages by complexity before its first reference read. Trivial work (a couple of files, no behavioral change) goes straight to implementation with no task list, and a purely mechanical diff (formatting, dependency bump, lint-only, generated) also ships without a post-PR watch (`babysit:off` is passed to the shipping skill). A prompt that `ce-plan` already sized in this session is executed, never routed back to planning. Small or medium work builds a task list. Large or sensitive work gets a recommendation to run `/ce-brainstorm` or `/ce-plan` first. The triage is what makes direct invocation reasonable for small work.

Invocation origin does not change this. Harnesses do not reliably tell the skill whether the user named it or the model selected it. If the conversation carries one unambiguous active plan (say, the agent just authored it and the user says "proceed"), that plan wins over bare-prompt triage. Otherwise a concrete implementation request is the bare prompt.

### Session-settled decisions are not yours to improve

A KTD carrying a `session-settled:` label records a decision the user examined and chose for a reason. `ce-work` implements it as specified instead of "improving" it. The restraint is scoped to labeled KTDs. Judgment on everything the plan leaves open is unchanged, and real defects inside a settled approach still surface at full strength. A discovery that a settled decision genuinely cannot work is a blocker return, never a silently-accepted residual.

---

## Quick Example

A plan with four implementation units arrives. `ce-work` reads it, picks up an `Execution note` asking for a failing request-level proof on one unit, and notes a deferred-implementation question. It builds a task list with U-ID prefixes and moves off the default branch onto a feature branch named from the plan, without asking.

Two units share a contract, so they run serially. The other two are independent and can author concurrently. They use whatever worker isolation the harness provides. The host inspects every actual change set, folds results into the active checkout one at a time, verifies, and creates separate canonical commits. The idempotency check catches that one unit's verification was already satisfied by a prior session and marks it complete without reimplementation.

`ce-code-review` self-sizes the small, low-risk diff. The two suggested findings are addressed afterward. Final validation passes, the operational validation plan is drafted, and `ce-work` invokes `ce-commit-push-pr` with `branding:on` (or the project's own shipping process, when its instructions name one). The plan itself is left untouched. Whether it shipped is derived from git, not recorded in the doc.

---

## When to Reach For It

Reach for `ce-work` when:

- A `ce-plan` plan is ready and you are ready to ship
- You have small or medium work without a plan (bare-prompt mode handles it)
- You are resuming partly-shipped work
- You want conservative parallel execution with isolated concurrent workers
- You want the full shipping flow: tests, simplify, review, residuals, operational validation, PR

Skip `ce-work` when:

- Product behavior is not decided yet → `/ce-brainstorm`
- Implementation guardrails are not established for non-trivial work → `/ce-plan`
- The cause of the bug is not known yet → `/ce-debug`
- The task is non-software and is not a marked `execution: knowledge-work` plan. Plain non-software work is a human activity; a marked knowledge-work plan does route to the carve-out.

---

## Make It Automatic

If you want implementation to go through `ce-work` by default, add a standing instruction to your agent's instruction file (the repo's `AGENTS.md`/`CLAUDE.md`, or your global one):

> When asked to build or change code, invoke the `ce-work` skill. For a change already specified down to the files it touches with no behavior change — a typo, a rename, a dependency bump — make the change directly instead.

`ce-work` is cheap on that kind of work when it does fire. The Trivial route skips the task list, and a mechanical diff also skips the post-PR watch. But not invoking it at all is cheaper still, which is what the skip clause buys.

---

## Use as Part of the Chained Workflow

```text
/ce-ideate          (optional)
   |
   v
/ce-brainstorm
   |  requirements-only unified plan
   v
/ce-plan
   |  implementation-ready guardrails: U-IDs, files, test scenarios, scope, risks
   v
/ce-work
   |  honors the guardrails; figures out the HOW with code in front of it
   |  derives progress from git, not the plan body
   |  ships through quality gates to PR
   v
/ce-code-review     (self-sizing review for non-mechanical changes)
   |
   v
/ce-compound        (capture the learning)
```

After shipping, `/ce-compound` captures any reusable learning into `docs/solutions/` so future runs of `ce-plan` and `ce-work` can use it.

---

## Use Standalone

Many people reach for `ce-work` directly with a bare prompt. `ce-plan` is overkill when scope is small and the agent can scope it itself.

- Bug fixes with a clear root cause: direct implementation if trivial; task list if small or medium
- Small refactors: extract a helper, rename a concept, consolidate duplication
- Resuming a partly-shipped plan: idempotency prevents reimplementation
- Wiring a feature you have already designed, where formal planning would be ceremony
- Multi-feature parallel work: the scheduler can author truly independent units concurrently, then integrate and verify them sequentially

For large bare-prompt scope (cross-cutting, sensitive surfaces, many files), `ce-work` recommends `/ce-brainstorm` or `/ce-plan` first, then proceeds with your choice.

## Use Beneath an Outer Orchestrator

When another workflow owns the post-implementation shipping gates (final simplify, code review, PR creation, and CI watching), invoke:

```text
/ce-work mode:return-to-caller <plan path>
```

This mode keeps `ce-work` on implementation and local verification. Mid-implementation "Simplify as You Go" still runs during Phase 2. After that, `ce-work` returns a structured envelope with changed files, completed units, verification evidence, the decisions it made where the plan was silent, and blockers, sets `standalone_shipping_skipped: true`, and does not run the standalone shipping tail. When a mid-implementation `ce-simplify-code` pass ran, the envelope also carries `simplified_through: <sha>`, so the caller can simplify only what came after it. The caller remains responsible for every post-implementation gate. When you assigned implementation to a model, `implemented_by` names the one that wrote the code.

## Choose the Implementation Author

The session you start writes the code by default. To have another model or harness write it, say so:

```text
/ce-work use Codex for implementation on docs/plans/2026-07-15-example.md
/ce-work implement docs/plans/2026-07-15-example.md with Cursor
/ce-work use Codex to add retry limits to the existing webhook sender
```

`ce-work` briefs that model through whatever interface your harness can reach it by, usually its CLI, so the CLI must be installed and signed in. The model runs with whatever access your session gives that CLI; `ce-work` adds no sandbox of its own. Your session checks the changes, sends fixes back, makes the commits, and ships. The final report says who wrote the code.

If the model cannot run, `ce-work` stops before any code is written and tells you what failed. It does not write the code itself or pick a different model unless you allowed that, for example with "use Codex for implementation, or do it yourself if Codex is unavailable."

To make this the default for a project, put a line such as "Use Codex for implementation" in the project's agent instructions. Name a model or reasoning effort the same way. A model mentioned in the feature itself, in a quote, or in a filename does not assign anything.

Earlier versions read `work_engine_mode`, `work_engine_preferences`, and `work_engine_effort` from the [config file](./configuration.md). Those settings no longer do anything, and `/ce-setup` offers to remove them.

---

## Reference

| Argument | Effect |
|----------|--------|
| _(empty)_ | Auto-uses the newest `implementation-ready` code plan (or legacy code plan) in `docs/plans/`. Stops if the newest match is requirements-only, knowledge-work, an approach-plan, or unclassified. |
| `<plan path>` | Execute that plan. A requirements-only unified plan is refused until `ce-plan` enriches it. |
| `<bare prompt>` | Triage by complexity (Trivial / Small-Medium / Large) |
| `use Codex` / `with Cursor` / `use Composer` | Have that model or harness write the code. This session still verifies, commits, and ships. |
| `mode:return-to-caller <plan path>` | Outer-orchestrator use: implement and locally verify, then return structured evidence without the standalone shipping tail |
| Knowledge-work plan (`execution: knowledge-work`) | Produce the planned deliverable; skip branch, test, review, and PR machinery |

Output: commits and (typically) a PR via `ce-commit-push-pr` — or via a project-defined shipping process when the project's instructions name one; user preference > project process > default. The plan is read-only throughout. `ce-work` never mutates it. Whether it shipped is derived from git, not recorded in the doc.

---

## FAQ

**Why doesn't `ce-work` just write all the code from the plan's exact signatures?**
Because the plan deliberately does not have exact signatures. It has decisions, units, files, scope, and test scenarios. The plan is the WHAT; `ce-work` is the HOW. That separation keeps plans portable across weeks of code change and across implementers.

**What if I don't have a plan?**
Bare-prompt mode triages by complexity. Trivial goes straight to implementation. Small or medium builds a task list. Large surfaces a recommendation to plan first.

**Does `ce-work` create a worktree for every unit?**
No. Inline work stays in the active checkout, and subagents use whatever workspace the harness gives them.

**Why does it check whether work is already done before each task?**
Resuming after context compaction, picking up someone else's branch, or returning to a partly-shipped plan are all common. Idempotency keeps `ce-work` from silently reimplementing what is already there.

**What's the Residual Work Gate?**
After review, `ce-work` drops incorrect or low-value suggestions and applies justified fixes within the approved scope. It stops shipping when an unresolved problem prevents the requested result and cannot be fixed with the evidence and permission available. Other worthwhile concerns are recorded in the authorized PR or issue tracker, or returned in the report if neither is available. It calls `ce-pov` only when an important, specific choice needs a separate assessment that reading the code cannot settle.

**Does `ce-work` support non-software plans?**
For a plan marked `execution: knowledge-work` (produced by `ce-plan`'s approach-altitude flow), yes. The carve-out reads the sources, synthesizes, and produces the deliverable, skipping the commit/test/PR lifecycle. Other non-software work without that marker still ends at `ce-plan`, and a human executes it.

**Can I run `ce-work` under `/goal`?**
Yes, if you want the harness to keep re-prompting until the run finishes. `ce-plan` no longer offers `/goal` as a separate way to execute a plan, because that path skipped `ce-work`'s review receipt and its protection for uncommitted files. Type the goal yourself and make `ce-work`'s finished state the condition:

```text
/goal The ce-work skill has implemented docs/plans/<plan>.md and finished its shipping handoff (a PR or a local commit) with a verified review receipt or an authorized review-skip phrase, or reported a blocker
```

The `/goal` evaluator reads only the transcript, so name a state the transcript shows: when it finishes, `ce-work` prints where the work landed (a PR URL, or the local commit when it ships without a PR) and its review receipt or skip phrase.

**What happens if I pass a requirements-only brainstorm file?**
The run stops and tells you the Product Contract needs `ce-plan` enrichment first. It offers the exact `ce-plan <plan-path>` handoff. Blank invoke does the same if the newest matching artifact is still requirements-only.

---

## See Also

- [`ce-plan`](./ce-plan.md): produces the guardrails `ce-work` executes against
- [`ce-brainstorm`](./ce-brainstorm.md): defines what the plan should accomplish
- [`ce-ideate`](./ce-ideate.md): upstream "what's worth exploring" discovery
- [`ce-code-review`](./ce-code-review.md): portable self-sizing review path
- [`ce-commit-push-pr`](./ce-commit-push-pr.md): handles the final commit + PR flow
- [`ce-compound`](./ce-compound.md): capture reusable learning after shipping
