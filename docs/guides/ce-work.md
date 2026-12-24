# `ce-work`

> Execute against the plan's guardrails, figure out the HOW with code in front of you, ship complete features, and hand off to a clean PR.

`ce-work` is the execution skill. Give it a plan, or a bare prompt for smaller work, and it implements against the plan's guardrails, runs tests as it goes, picks an implementation engine and a safe scheduling strategy, runs quality gates, and hands off to a commit + PR flow. Implementation can stay on the current host or route bounded units to another model or harness, but the host always owns verification, canonical commits, and shipping.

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
| Distinguishing | Plan-aware idempotency, native or cross-model implementation engines, conservative parallel waves, host-owned verification and commits, operational validation in the PR |

---

## Example invocations

An empty invoke picks the newest eligible implementation-ready code plan in `docs/plans/`, and stops instead of guessing if the newest match is still requirements-only, knowledge-work, or an approach-plan. A requirements-only path is refused until `ce-plan` enriches it. A path argument is the plan to execute. A named engine changes who authors the code, not who verifies or ships.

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

# Prefer another harness or model for implementation; the host still verifies and ships
/ce-work use Codex for implementation on docs/plans/2026-07-15-example.md
/ce-work implement docs/plans/2026-07-15-example.md with Cursor
/ce-work use Codex to add retry limits to the existing webhook sender

# Require that route (interactive standalone asks before weakening it)
/ce-work only use Composer for implementation on docs/plans/2026-07-15-example.md

# Outer orchestrator: implement and locally verify, then return a structured envelope
/ce-work mode:return-to-caller docs/plans/notification-mute.md

# Resume, inspect, or clean up an existing external implementation run
/ce-work resume run 20260812-1430-ab12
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
- Scope-appropriate implementation (native inline/subagents by default, or a sanctioned cross-model route) and scheduling (serial or bounded independent waves)
- Test discovery and evidence selection before behavior changes, plus integration coverage before any task is marked done
- Portable self-sizing code review: resolve justified fixes within scope, stop for blockers requiring evidence or a user decision, and record other worthwhile concerns
- Every PR carries an operational validation plan: what to monitor, what triggers rollback

---

## What Makes It Novel

### Plan-aware execution, then idempotent re-entry

`ce-work` reads the plan as a decision artifact, not a script. It reads the contents to establish whether implementation can start. A Product Contract without implementation planning goes back to `ce-plan`. Material existing prerequisites must match repository evidence; unresolved blockers stop execution. Planned new files need not exist yet, and old readiness labels do not override the contents. Scope, decisions, U-IDs, files, test scenarios, and verification criteria are authoritative. The plan body stays read-only during execution; progress lives in git commits and the task tracker.

When a plan cites a prototype for the active work, the host and its workers inspect the relevant decisions and selected screens or states when accessible. Both native and external worker packets carry the source citation and its qualifications. The absolute locator can reach the original checkout from another worktree on the same machine; a missing optional prototype does not block execution, and plan requirements govern conflicts.

Before each task, it checks whether the unit's work already exists and matches the plan's intent. If verification is already satisfied, it marks the task complete and moves on. A unit whose deliverable is out-of-repo state (a console setting, a DNS record) has no git-derived completion signal, so its status is decided from the observed state of the deliverable, never re-applied off a clean tree. This matters most when resuming after context compaction, picking up someone else's branch, or returning to a partly-shipped plan weeks later.

### Plans that ship as several PRs

When a plan's execution profile splits the work into several PRs, a standalone run builds every group it can and lets only the merges go in order. It skips groups already merged or in an open PR, builds a group on top of the group whose code it uses, and holds a group back only when its `Waits on:` line says it needs an earlier merge or a deployment the user has confirmed. Where the project stacks PRs, the groups open as one stack; otherwise each group publishes on a fresh branch once the group before it merges, after rerunning its checks there. On hosts that can start separate long-lived sessions in their own checkouts (T3, Orca, Codex cloud tasks), each group runs in its own session and the main thread coordinates. Re-running `ce-work` on the same plan continues where the last run stopped. Under `lfg`, which calls `ce-work` in return-to-caller mode, every unit is built on one branch and `lfg` stacks the groups.

### Engine, workspace, and scheduling are separate decisions

Independent units in the same dependency layer run as a parallel wave of fresh, single-use native workers, using whatever isolation the current harness provides. That spends more tokens than working inline, in exchange for finishing sooner. Units that must run in sequence gain no time from a worker, so they run inline in the active checkout unless the context is crowded enough that a fresh window would help. A step that would fill the context with output not needed again, such as a wide search, long logs, or a debugging hunt, goes to a read-only subagent that returns only the answer; small steps, and the code a change needs, stay in the main context. A detached external worker always gets a private linked worktree. The host alone applies, verifies, and commits that result in the canonical checkout.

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

When an external route is selected for clear bare-prompt work, `ce-work` does not send the conversation to the worker. It distills the request into a private bounded implementation brief: goal, scope, discovered files and tests, acceptance and verification, constraints, and conservative units. If it cannot fill in the goal, bounded scope, and authoritative verification without guessing, it clarifies or routes to `ce-plan` before anything leaves the host.

### Session-settled decisions are not yours to improve

A KTD carrying a `session-settled:` label records a decision the user examined and chose for a reason. `ce-work` implements it as specified instead of "improving" it. The restraint is scoped to labeled KTDs. Judgment on everything the plan leaves open is unchanged, and real defects inside a settled approach still surface at full strength. A discovery that a settled decision genuinely cannot work is a blocker return, never a silently-accepted residual.

---

## Quick Example

A plan with four implementation units arrives. `ce-work` reads it, picks up an `Execution note` asking for a failing request-level proof on one unit, and notes a deferred-implementation question. It builds a task list with U-ID prefixes and moves off the default branch onto a feature branch named from the plan, without asking.

Two units share a contract, so they run serially. The other two are independent and can author concurrently. With native execution they use the host's available worker isolation; with a selected external route, each gets a detached sibling worktree. The host inspects every actual change set, folds results into the active checkout one at a time, verifies, and creates separate canonical commits. The idempotency check catches that one unit's verification was already satisfied by a prior session and marks it complete without reimplementation.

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

This mode keeps `ce-work` on implementation and local verification. Mid-implementation "Simplify as You Go" still runs during Phase 2. After that, `ce-work` returns a structured envelope with changed files, completed units, verification evidence, and blockers, sets `standalone_shipping_skipped: true`, and does not run the standalone shipping tail. When a mid-implementation `ce-simplify-code` pass ran, the envelope also carries `simplified_through: <sha>`, so the caller can simplify only what came after it. The caller remains responsible for every post-implementation gate.

Automatic callers can also pass `implementation_engine:<compact-json>` (one `mode`, `target`, `model`, and `source` binding) and `implementation_run:<safe-id>` (resume that existing run) before the plan path.

## Choose the Implementation Author

Native execution is the default. You can assign implementation to a target in the current prompt without changing who owns verification, commits, or the shipping tail:

```text
/ce-work use Codex for implementation on docs/plans/2026-07-15-example.md
/ce-work implement docs/plans/2026-07-15-example.md with Cursor
/ce-work use Cursor with Grok for implementation on docs/plans/2026-07-15-example.md
/ce-work only use Composer for implementation on docs/plans/2026-07-15-example.md
/ce-work use Codex to add retry limits to the existing webhook sender
```

The first three are preferences: `ce-work` attempts the route and, if it is unavailable, continues natively with a prominent requested-versus-actual disclosure. The fourth is a requirement: `ce-work` keeps that external identity fixed while the route is viable and never substitutes another external recipient, but an unavailable route still continues on the current harness and session model after one disclosure. Intent matters, not a particular keyword.

An explicit current task wins. A still-active session preference remains applicable. An implementation-only caller binding keeps its recorded provenance. Active project or user instructions already in context can supply a default. Per-checkout config is the final preference before native execution. An incidental model mention in feature prose, quoted text, examples, or filenames does nothing.

The last example is planless. `ce-work` first scopes the request against the repository and tests, then gives Codex only the bounded private brief. The host remains responsible for inspecting the actual change, authoritative verification, canonical commits, and the shipping tail.

Put an ordered, host-relative preference list in CE config (`config.local.yaml` then `config.yaml`):

```yaml
work_engine_mode: prefer       # off | prefer | require
work_engine_preferences:
  - harness: cursor
    model: composer
  - harness: codex
    model: "gpt-6.1-sol"
  - harness: claude
```

The [central configuration reference](./configuration.md#implementation-routing) explains how this checkout-local default interacts with current-task, session, and project instructions.

Each candidate has a `harness` (`codex`, `claude`, `grok`, `cursor`, `opencode`, `antigravity`, or `pi`) and an optional `model`. Omitting `model` means that harness's configured default. A Pi `model` is a `provider/model` id such as `anthropic/claude-opus-5-5`. Antigravity runs only Gemini models: with no `model`, `ce-work` uses `gemini-4-argon` when your account offers it and otherwise `gemini-3.8-flash`, checked before anything is sent. Composer is a model family reached through Cursor, so it is written as `harness: cursor` plus `model: composer`. Keep CLI flags and commands out of config.

Ask for “Gemini 4 Neon via Cursor” or set `{ harness: cursor, model: gemini-4-neon }` in `work_engine_preferences` to select `cursor-model`. `ce-work` uses its implementation authorization flow. The `CROSS_MODEL_PEERS` token `cursor-model` applies to review and POV peers.

To choose the reasoning effort the external worker runs at, add a `work_engine_effort` map from harness to one of that harness's own levels:

```yaml
work_engine_effort:
  codex: xhigh
  claude: max
```

A harness left out keeps its default (Codex, Claude, and Antigravity at high, native Grok at xhigh), OpenCode keeps its own per-model default and on 2.x takes `none` through `max` as the model lists them, and Cursor and Pi routes have no effort setting. Antigravity takes `low`, `medium`, or `high`. A level the harness cannot run makes that entry unavailable, and `ce-work` moves to the next one. Effort is set in config only. The run fixes it at the start and reports it as requested; no harness confirms the effort it served. See the [central configuration reference](./configuration.md#implementation-routing) for levels, timeouts, and layering.

`off`, a commented or missing mode, and an invalid mode preserve the native default. `off` affects only standing config; it does not cancel applicable live intent or a caller binding. Both `prefer` and `require` try ordered candidates, then fall back natively on the current harness and session model with one disclosure. `require` keeps the requested external identity fixed while viable and never substitutes an unrequested external recipient.

A candidate is usable only after its unattended, write-capable, isolated-workspace route has qualified and the necessary CLI or authentication is available.

### What an External Run Does

Before any repository material leaves the host, `ce-work` discloses the instruction or config source, the fixed recipient, what bounded unit material is exposed, and which restrictions are adapter-enforced versus cooperative. The adapter uses the CLI's existing authentication, receives a minimized environment, and cannot switch recipients, widen scope, push, open a PR, or choose fallback.

Every external worker runs through [acpx](https://github.com/openclaw/acpx), which talks to the agent CLI over the Agent Client Protocol. It needs Node 22.13 or newer with `npx`, `jq`, and the route's own CLI. On native Windows, OpenCode and Pi are reported unavailable, because they cannot be launched there yet. Antigravity prefers the `agy` CLI's built-in `agy acp` server using your existing `agy` login, and falls back to the standalone ACP runtime (`agy_acp_server.par` on `PATH` with `localharness_external` beside it) when `agy` is absent; it is not yet supported on native Windows. Standalone `agy_acp_server.par` has its own Google sign-in, separate from the `agy` CLI's: put `{"auth":{"type":"oauth-personal"}}` in `~/.gemini/antigravity-acp/settings.json`, run `acpx antigravity exec ok` once in a terminal, and finish the browser sign-in (the skip message gives the supported version-range command). Each Antigravity run uses a private settings home, so your own Antigravity or Gemini settings, skills, and API keys are not used. npm selects the newest acpx release from the tested compatibility range that satisfies its `min-release-age`/`before` policy. The range starts at 0.18.0, which fixes unsafe read-approval handling in older releases, and stops at the newest validated release. If none qualifies, the peer is unavailable; npm policy is never relaxed. Downloads are reused from the npm cache. Resolution failures receive one metadata refresh without changing npm policy. If npm still reports a date cutoff, the worker names the `min-release-age`/`before` settings to check. When a prerequisite is missing, the route is reported unavailable and nothing is sent. The worker runs in the unit's workspace with its permission requests approved, so no route confines it to that workspace: each is recorded as cooperative. Codex's shell commands still run in its sandbox, with no network access and no writes outside the workspace and temp directories, but its edit tool can write elsewhere when Codex's own review approves. Claude runs in safe mode, so the checkout's project settings and hooks do not apply to it. Pi asks no permission before using a tool and ignores the checkout's Pi settings and extensions. Served models are recorded from what each adapter reports. Codex, Claude, the native Grok CLI, and native `agy acp` report one; Cursor, OpenCode, standalone Antigravity, and Pi routes stay unverified.

Each external unit starts from a clean recorded SHA in a detached linked worktree under `/tmp/compound-engineering-<effective-uid>/ce-work/<run-id>/` (or `$TMPDIR/compound-engineering-<effective-uid>/ce-work/<run-id>/` when `/tmp` cannot host a writable private root, as in a sandbox that only allowlists `$TMPDIR`). This is same-user concurrency and accidental-mutation containment, **not a security sandbox**. Synchronous native units still use the active checkout; `ce-work` does not create a temporary worktree for every unit. If the selected plan is the only dirty path, `ce-work` discloses and creates a plan-only checkpoint commit first. Any unrelated dirt makes the external route unavailable.

Every CE Work runner start pins a two-hour hard cap independently of the shared runner's shorter default. Workers leave the completed working tree uncommitted. The host snapshots that tree into one complete synthetic transport commit, inspects the actual change set, applies it without committing, runs authoritative tests, and creates one host-owned canonical commit. Failed, timed-out, divergent, or unintegrated runs remain in the private run directory. A unit finished through native fallback has its workspace and transport ref removed once its completion is recorded. Reinvoke with the reported run id to resume exactly once. A live attempt cannot race a native fallback. Explicit reap and ownership-checked cleanup are available for preserved attempts.

---

## Reference

| Argument | Effect |
|----------|--------|
| _(empty)_ | Auto-uses the newest `implementation-ready` code plan (or legacy code plan) in `docs/plans/`. Stops if the newest match is requirements-only, knowledge-work, an approach-plan, or unclassified. |
| `<plan path>` | Execute that plan. A requirements-only unified plan is refused until `ce-plan` enriches it. |
| `<bare prompt>` | Triage by complexity (Trivial / Small-Medium / Large) |
| `use Codex` / `with Cursor` / `only use Composer` | Request or require an external implementation author. The host still verifies, commits, and ships. |
| `mode:return-to-caller <plan path>` | Outer-orchestrator use: implement and locally verify, then return structured evidence without the standalone shipping tail |
| `mode:return-to-caller implementation_engine:<compact-json> <plan path>` | Automatic-caller form carrying one implementation-only `mode`, `target`, `model`, and `source` binding |
| `implementation_run:<safe-id>` or `resume run <id>` | Resume, inspect, or clean up that existing external run. Does not start new work. |
| Knowledge-work plan (`execution: knowledge-work`) | Produce the planned deliverable; skip branch, test, review, and PR machinery |

Output: commits and (typically) a PR via `ce-commit-push-pr` — or via a project-defined shipping process when the project's instructions name one; user preference > project process > default. The plan is read-only throughout. `ce-work` never mutates it. Whether it shipped is derived from git, not recorded in the doc.

---

## FAQ

**Why doesn't `ce-work` just write all the code from the plan's exact signatures?**
Because the plan deliberately does not have exact signatures. It has decisions, units, files, scope, and test scenarios. The plan is the WHAT; `ce-work` is the HOW. That separation keeps plans portable across weeks of code change and across implementers.

**What if I don't have a plan?**
Bare-prompt mode triages by complexity. Trivial goes straight to implementation. Small or medium builds a task list. Large surfaces a recommendation to plan first.

**Does `ce-work` create a detached worktree for every unit?**
No. Synchronous native implementation stays in the active checkout, and native subagents use the host harness's workspace behavior. Only independently running external units use the controller-owned detached worktrees described above.

**Are those external worktrees a security sandbox?**
No. They isolate concurrent Git state and contain accidental mutation, but the external CLI runs as the same OS user. `ce-work` limits the packet and authority; stronger OS isolation is outside this feature.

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
