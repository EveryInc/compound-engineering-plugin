# `ce-doc-review`

> Review a requirements or plan document with parallel persona agents, correct proven errors, and return worthwhile unresolved issues.

`ce-doc-review` finds problems in requirements and plans. It chooses reviewers based on the document, runs them in parallel, and checks their findings. By default it corrects proven errors that prevent a concrete decision already in the document from being carried out. That includes necessary technical corrections, even when they change the wording or meaning. Explicit read-only restrictions take precedence, and broader changes still need edit authority. It then decides which remaining issues need your attention.

It is the sibling of `/ce-code-review` for the docs side, and it is not a verdict. Use `/ce-pov` when you want a holistic take (strengths, risks, bottom line) instead of an issue list. Use `/ce-code-review` for findings on a diff, and `/ce-debug` when something is actually broken.

`ce-brainstorm` and `ce-plan` both invoke it on the artifacts they write. You can also run it on any planning doc on disk.

---

If the repo declares [Compound Packs](./packs.md) under `uses:` in its root `compound.yaml`, reviewers receive the resolved packs and flag document content that contradicts a matching pack rule, citing `(pack: <id>, <path within the pack>)`.

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Selects reviewers for the document, checks their findings, applies authorized corrections, and returns worthwhile unresolved items |
| When to use it | After a requirements-only plan lands, after `ce-plan` writes or enriches a plan, or any time you want structured findings on a planning doc |
| What it produces | An updated markdown or HTML document, plus proposed fixes still needing approval and choices only the user can settle |
| Modes | Interactive (direct invoke, or a caller's follow-up option). Non-interactive (default when `ce-plan` chains it) |

---

The agent uses your plan and project context to choose technical fixes, even when more than one approach would work. It applies corrections covered by your existing edit permission and shows the remaining proposed changes together for approval. It asks you to make a separate decision only when a fix depends on a choice you haven't made or information it cannot find.

When only another AI model found a worthwhile problem, the review can have a local reviewer independently check the relevant document and source before applying an otherwise authorized fix. The reviewer sees the relevant source and agreed goal, without the first model’s claims, proposed fixes, or leading questions. Without independent support, the proposed fix still needs your approval.

## Example invocations

A path, no path, or non-interactive. Markdown and HTML plans use the same review and mutation routes.

```text
# Review a specific requirements or plan document. Interactive by default:
# necessary corrections land; worthwhile unresolved items remain.
/ce-doc-review docs/plans/notification-mute.md

# Same, on an implementation-ready plan
/ce-doc-review docs/plans/2026-05-04-001-feat-notification-mute-plan.md

# No path: asks which doc, or finds the most recent file in the project's plans directory
/ce-doc-review

# Non-interactive: requires a path. Applies authorized corrections and returns structured results
/ce-doc-review mode:non-interactive docs/plans/notification-mute.md

# Deprecated alias for the same non-interactive contract
/ce-doc-review mode:headless docs/plans/notification-mute.md
```

For HTML, edits preserve the artifact's existing structure and never insert markdown syntax.

---

## The Problem

Document review is harder than code review in specific ways:

- No type checker. A requirements doc can contradict itself with no compiler error
- No execution. You cannot run a plan to see if its scope fits its goals
- A generalist pass says "looks good" and misses the design gap, the security implication, or the unstated scope expansion
- Product framing, security, design, scope, and feasibility need different lenses. One reviewer prioritizes one
- Findings lack ownership. "Consider revising" does not say who decides or what to do
- Rejected findings re-surface because nobody recorded the rejection

## The Solution

`ce-doc-review` runs document review as a pipeline with explicit gates:

- A review depth chosen from what a wrong plan would cost: a routine plan gets one combined reviewer, everything else gets the full team
- Two personas on every full review: coherence and feasibility
- Conditional personas selected from doc content: product-lens, design-lens, security-lens, scope-guardian, adversarial
- Parallel persona dispatch with bounded concurrency
- Reviewers and the lead agent check whether each concern is worth acting on, including FYIs and remaining questions. A requirement does not need repeating in every unit to count as covered. The lead agent checks what would go wrong with the plan as written and whether the proposed correction actually resolves it. A reviewer’s preferred alternative does not itself create a decision for you. Reviewer agreement can strengthen evidence but does not make a nit important. A proposed addition (a requirement, guard, retry, step, or test) has to show the work would go wrong without it, not just that it would be more thorough, and a proposal to cut something the plan does not need gets the same footing instead of becoming an FYI. FYIs appear only when they name a concrete cost, and mechanical consistency fixes are reported as one line. Proven corrections required by an existing decision apply automatically, subject to reviewer support and any edit restrictions. Changes outside existing edit authority need approval, and choices reserved for the user are asked separately
- A decision primer that suppresses findings you rejected in earlier rounds and verifies the ones you applied
- One question covering everything still pending: auto-resolve with best judgment, per-finding walk-through, append to Open Questions, or report-only

Collected agents are released before later work when the harness supports caller-owned cleanup. If retained capacity prevents the remaining reviewers from running and cannot recover, the review stops as incomplete and names the missing coverage. It does not continue to synthesis or fixes.

---

## What Makes It Novel

### Doc-content-aware persona selection

Conditional personas activate from what the doc says, not keyword matching:

- **product-lens** when the doc stakes an unsettled product position that a stakeholder could challenge (what to build, why, or what comes first), or the work carries strategic weight. A choice among mechanisms is not a product position
- **design-lens** when it contains UI/UX references, user flows, or visual design language
- **security-lens** when it touches auth, public APIs, sensitive data, payments, or third-party trust boundaries
- **scope-guardian** on every plan, where it checks that each mechanism the request did not ask for earns its place, that nothing left out lets harm land unnoticed, and that no requested behavior was narrowed; on other docs, when it has multiple priority tiers, a large requirement count, or scope-boundary language that looks misaligned
- **adversarial** when it touches high-stakes domains, changes a public contract that outside consumers rely on, proposes new abstractions, extends scope beyond its origin, contains requirements-shape premise content, or presents explicit alternatives. A plan that simply has no brainstorm behind it does not trigger it

`coherence-reviewer` and `feasibility-reviewer` run on every full review.

### Lite and full review

A wrong plan can ship silently, so the review's depth follows what a wrong plan would cost, not how long the plan is. A plan runs **lite** when no conditional persona other than scope-guardian activates. Lite is one independent reviewer on a mid-tier model that applies the coherence, feasibility, and scope-guardian lenses together, with no cross-model pass. To judge activation, the skill reads the files and code paths the plan names, so a plan that never says "payment" still gets the full team when the handler it names moves money.

Everything else runs **full**: requirements docs, plans that cross a money, access, sensitive-data, or public-contract boundary, and plans that activate any other conditional persona above. If the lite reviewer finds one of those consequences, the review escalates to the full team in the same run, and the lite findings join synthesis. Severity alone never escalates.

Depth never lowers: a later round or resume keeps or raises it. Callers can force full with `depth:full`; `ce-plan` passes it when you ask for a deeper or full review. No caller can request lite. A lite review always says so in Coverage.

Personas also scope their techniques by doc shape. On plan-shape docs with validated upstream Product Contract provenance, product-lens, adversarial, and scope-guardian suppress premise-level techniques and run only implementation-level checks. On requirements-shape docs they run their full technique set. Feasibility inverts: deep implementability checks on plan-shape docs, a tight "would this direction force a fundamental rework?" check on requirements docs.

The skill classifies the doc once from its contents and section structure. A unified artifact with only a Product Contract gets requirements review. Any implementation planning gets plan review, including incomplete or blocked planning. Old readiness labels cannot hide sections from review. Unified artifacts are sliced by reviewer scope rather than sent whole to every reviewer.

### Three surfaces, not a flat list

After the reviewers finish, the lead agent checks which findings matter, combines duplicates, and presents the results in three groups:

- **Applied** (reported): proven corrections required by concrete existing decisions, plus verified corrections covered by explicit edit authority
- **Proposed fixes** (grouped confirmation): worthwhile corrections outside existing authority or still lacking sufficient confidence or independent support. Shown in full, then approved through the same single question as the decisions
- **Decisions**: genuine forks. The question is which remedy, never whether to proceed with something already settled
- **FYI**: observational items. No question

The output is one consolidated set, not every persona's raw list.

### Decision primer

When you run multiple rounds in the same session, the primer carries forward what was applied vs rejected:

- Applied findings flow back so the next round can verify the fix landed
- Rejected findings (skip / defer / acknowledge) are suppressed by fingerprint plus evidence-substring overlap, so the same issue does not re-surface

Without the evidence snippet, suppression falls back to title-only and either re-surfaces rejected findings or suppresses too aggressively.

### One question

After applying authorized corrections, the skill shows a short report: what it changed, the proposed fixes, and each decision with its recommendation. Then it asks one question about everything still pending, unless you already said how to handle it:

| Option | Effect |
|--------|--------|
| Auto-resolve with best judgment | Applies the proposed fixes and the recommended action on each decision, as shown in the report |
| Review each finding one by one | Step through each proposed fix and decision. Apply, skip, defer to Open Questions, or auto-resolve the rest |
| Append to Open Questions | Applies the proposed fixes and defers the decisions to the doc's `Deferred / Open Questions` section |
| Report only | No further edits. Report stays in chat |

The walk-through supports an "auto-resolve the rest" escape mid-flow; it shows a preview of the remaining actions before anything lands. The closing summary reports only failures, outcomes you did not choose one at a time, and whether the document is ready. It does not repeat the fix list.

Each per-finding step prints a terminal block and duplicates What's wrong / Proposed fix / If left as-is into the blocking question, so modal harnesses stay decidable without scrolling.

### Interactive vs non-interactive

| Mode | When | Behavior |
|------|------|----------|
| **Interactive** | Direct invoke, brainstorm's "Pressure-test the requirements", or `ce-plan`'s "Decide on the review's open items" | One routing question, optional walk-through |
| **Non-interactive** | `mode:non-interactive` (deprecated alias `mode:headless`). Default when `ce-plan` chains the review | Applies full-confidence corrections required by existing decisions, within the review’s edit boundaries. Returns worthwhile unresolved items as structured text and records the unapplied fixes and open decisions in the document's `Deferred / Open Questions` section, so later sessions see them. No prompts |

Non-interactive requires a path. Without one it errors rather than guessing.

You can return to existing findings without running another review when the document, scope, and relevant source files are unchanged. The agent needs the full earlier review and its evidence, not just a summary. It starts a fresh review if those inputs changed significantly or the evidence is incomplete. Once finished, it returns the result without asking what to do next. This works both when you invoke the skill directly and when another skill calls it.

### Coverage, settled decisions, and the rendering floor

The review names its reviewers once, when it starts. The report adds a Coverage line when the review ran lite, and otherwise only when something limited the review: a reviewer that failed or timed out, a cross-model pass that did not run, or findings suppressed because you rejected them earlier.

Decisions you examined and settled carry a `session-settled:` annotation. The safe-auto pass never strips it. A persona that wants to challenge a settled decision must frame the challenge as infeasibility, not preference, and it is never auto-applied.

Findings lead with a recommendation and a one-sentence consequence that names no opaque token. Document IDs (`R6`, `U3`) keep the ID and get a handle. Code symbols are translated to the role they play. You can decide Apply / Defer / Skip without opening the reviewed codebase.

### Which model the reviewers run on

In Codex, every reviewer subagent, the lite reviewer included, runs on `gpt-6.1-terra` at high reasoning effort. On other hosts each reviewer keeps its own tier (in Antigravity's `invoke_subagent`, `inherit` for session-model lenses and `flash` for mid-tier and multi-step extraction lenses). The orchestrator always stays on the session model. `review_subagents` in CE config sets the model and effort per harness, and a model you name in conversation or project instructions wins over both. If the host refuses the model, that reviewer runs once more on the session model and Coverage names the refused model. See the [configuration reference](./configuration.md).

### Cross-model judgment pass

When adversarial, product, or security review is needed, another model also reviews those concerns in a separate read-only process. Agreement can raise confidence by one level only if the reviewers are confirmed to be independent and their combined evidence meets that level's requirements. Agreement does not make a finding important or give permission to edit. Coherence, scope, and feasibility reviews use one model.

A single **whole-document sweep** has one different-provider peer review the entire document as a general reviewer, folding in as `whole-doc-<provider>`. On unified plans the focused trio peers are sliced to match their in-process twins. The sweep reads the whole document.

The pass needs a peer *agent* CLI (`codex`, `claude`, `grok`, `cursor-agent`, `opencode`, `agy`, or Antigravity's standalone ACP runtime). An API key alone does not enable it. Gemini runs through the Antigravity route: it prefers the `agy` CLI's built-in `agy acp` server using your existing `agy` login, or falls back to the standalone runtime and helper when `agy` is absent (see the [prerequisite note in `ce-code-review`](./ce-code-review.md#cross-model-adversarial-pass)). It asks for Gemini 4 Argon and falls back before sending anything to Gemini Flash or the account's advertised Gemini 4 model when your account does not offer Argon. Peers are found on `PATH` or inside the Codex desktop app bundle; see the [prerequisite note in `ce-code-review`](./ce-code-review.md#cross-model-adversarial-pass).

`cross_model_review_mode: off` in CE config keeps this pass from running at all. No peer is resolved and nothing leaves the host; the in-process reviewers cover the lens and Coverage says the pass was disabled by checkout config. A direct request in conversation for a peer overrides it for one run. Which target runs the peer is auto-chosen and overridable: conversation, `cross_model_peer:` in CE config, active project instructions, then `codex → claude → grok → antigravity`. `Cursor` means `cursor-agent` using its configured default/Auto model. `Composer` means a Composer model through Cursor. Neither is picked automatically; each runs only when you name it in conversation, config, or project instructions. Asking for a Gemini peer selects `antigravity`. `Pi` runs the Pi coding agent on its configured model, or a `provider/model` you pin, and runs only when you name it; Pi can serve any provider, so its review never counts as independent agreement. On a Pi host, the pass takes the host's serving family from the model Pi recorded for its latest reply and skips when that is not a first-party Anthropic, OpenAI, xAI, or Google model. `Grok` binds the native grok CLI when it is installed; Grok through Cursor is a different route, used when asked or when the grok CLI is missing and Cursor is allowed. `cross_model_model:` and `cross_model_effort:` in CE config pin that target's model (e.g. `fable` for claude or `gpt-6.1-sol` for codex, or a namespace-qualified codex id such as `openai.gpt-6.1-sol` when that CLI routes through a non-default `model_provider`) and reasoning effort; a value the peer cannot honor skips the pass with a stated reason rather than substituting. See the [configuration reference](./configuration.md).

Ask for “Claude Opus 5.5 via Cursor” in conversation to use the `cursor-model` route. If `CROSS_MODEL_PEERS` is set, include the literal token `cursor-model`.

The pass embeds the document into the peer prompt and sends it to an external provider. `CROSS_MODEL_PEERS` restricts which providers may receive content. Failures never block the review; a provider overload (HTTP 529) that the peer's adapter reports gets one same-route retry, never an unbounded retry loop. Today only the Claude adapter reports one. When the provider refuses the peer's default model for your account, that lens retries once on the same route with the closest same-family model the adapter offered; Coverage names the rejected model so you can pin a working one with `cross_model_model`. A model you configured or named is never swapped. A second target remains opt-in (`CROSS_MODEL_MAX_PEERS=2`).

#### Requirements and trust boundary

Peers run through [acpx](https://github.com/openclaw/acpx), which talks to each agent CLI over the Agent Client Protocol. It needs Node 22.13 or newer with `npx`, `jq`, and the peer's own CLI. On native Windows, OpenCode and Pi are reported unavailable, because they cannot be launched there yet. npm selects the newest acpx release from the tested compatibility range that satisfies its `min-release-age`/`before` policy. The range starts at 0.18.0, which fixes unsafe read-approval handling in older releases, and stops at the newest validated release. If none qualifies, the peer is unavailable; npm policy is never relaxed. Downloads are reused from the npm cache. Resolution failures receive one metadata refresh without changing npm policy. If npm still reports a date cutoff, the worker names the `min-release-age`/`before` settings to check. When a prerequisite is missing, that peer is reported as not run and nothing is sent.

Each peer runs from an empty workspace, and every permission request it makes is denied. This is best effort rather than a sandbox. Claude, the native Grok CLI, and OpenCode cannot read files outside that empty workspace or write files. Pi asks no permission before using a tool, so Pi peers run with no tools, no MCP servers, and none of the repository's Pi settings or extensions. The native Grok CLI can still search and fetch from the web. Codex and the Cursor routes can still read any file your account can read, because their adapters do not ask permission before a read, and the Codex adapter can still write. Claude peers start in safe mode, so the repository's project settings and hooks do not apply to them. Served models are recorded from what each adapter reports. Codex, Claude, the native Grok CLI, and native `agy acp` report one; Cursor, OpenCode, standalone Antigravity, and Pi routes stay unverified. The one exception is a pinned `cursor-model` peer: when Cursor reports a served model that matches the requested model, that model is recorded and, if its family differs from the host's, the peer counts as independent.

---

## Quick Example

`/ce-plan` finishes a Standard plan for a notification-mute feature and invokes `/ce-doc-review` in `mode:non-interactive` with the plan path.

The skill reads the doc, classifies it as a plan from content-shape signals (U-IDs, plan section structure), and analyzes content for conditional personas. The plan touches a UI surface (mute toggle copy) but no high-stakes domains and proposes no new abstractions. It activates coherence (always-on), feasibility (always-on, plan-shape techniques), scope-guardian (every plan), and design-lens (UI surface). Adversarial, security-lens, and product-lens skip. Because design-lens activated, the review runs full; without the UI surface, this plan would get the single lite reviewer.

Two reviewers flag a broken cross-reference, a CSV test method that contradicts the required quoting behavior, and several requests to repeat instructions already present elsewhere. The lead drops the repetition requests and verifies both actual defects.

The cross-reference and CSV verification corrections implement decisions the document already made, so they apply without asking the user to reconfirm those decisions. Non-interactive mode reports: `Doc review applied 2 fixes. No unresolved review items.` A new choice about retention or a change to the agreed output format would remain the user's decision.

---

## When to Reach For It

Use `ce-doc-review` when:

- A requirements-only unified plan just landed from `/ce-brainstorm` and you want a structured Product Contract review before planning
- A plan just landed from `/ce-plan` and you want a deeper review before execution
- You want round-to-round refinement on a planning doc. The decision primer prevents loops
- A programmatic caller needs review with structured output (`mode:non-interactive`)

Skip `ce-doc-review` when:

- The doc is trivially short (a 2-bullet plan). Review overhead exceeds yield
- You want a holistic take, not an issue list → `/ce-pov`
- You want code review, not doc review → `/ce-code-review`
- The doc is purely informational (a learning doc, a release note). There is nothing to review for shipping

---

## Use as Part of the Workflow

`ce-doc-review` is invoked from the skills that write planning docs:

- **`/ce-brainstorm` post-doc menu** offers **Pressure-test the requirements** for markdown or HTML unified plans. It runs interactively with full premise scrutiny and is hidden when a prototype offer is on the same menu
- **`/ce-plan` after the plan is written** runs `mode:non-interactive` by default on markdown and HTML plans. While writing or revising a draft, the planner authorizes corrections to its implementation and verification sections under the established Product Contract. The review applies eligible corrections and preserves product choices and scope. Remaining findings surface as a one-line summary above the post-generation menu, where **Decide on the review's open items** opts into the interactive walkthrough
- In non-interactive mode, callers receive structured findings and route the user-decision options themselves

---

## Use Standalone

- **Specific path:** `/ce-doc-review docs/plans/2026-05-04-001-feat-notification-mute-plan.md`
- **No path:** `/ce-doc-review` asks which doc to review, or auto-finds the most recent file in the project's plans directory
- **Non-interactive:** `/ce-doc-review mode:non-interactive docs/plans/.../plan.md` returns structured findings without prompts

---

## Reference

| Argument | Effect |
|----------|--------|
| _(empty, interactive)_ | Asks which doc to review, or auto-finds the most recent file under the project's plans directory |
| `<doc path>` | Reviews that specific doc. Interactive unless a mode token is also present |
| `mode:non-interactive <doc path>` | Non-interactive mode. Structured text output, no prompts. Requires a path. Deprecated alias: `mode:headless` |

Non-interactive mode without a path errors out rather than guessing.

---

## FAQ

**What's the difference between this and `ce-code-review`?**
`ce-code-review` reviews diffs; `ce-doc-review` reviews requirements and plans, with its own personas, findings shape, and routing. Both share multi-persona dispatch plus synthesis, and both can run a cross-model pass. Lens policy differs: `ce-code-review` runs its adversarial lens cross-model, while `ce-doc-review` runs the three-lens judgment trio plus a whole-doc sweep, because doc-review judgment is spread across more lenses.

**What's the difference between this and `ce-pov`?**
`ce-pov` gives a holistic take: bottom line, strengths, risks. This skill gives issue-shaped findings and can edit markdown or HTML in place.

**Which lenses run cross-model, and why not all of them?**
Only the judgment trio (adversarial, product-lens, security-lens) get a dedicated cross-model twin. Those are where a second model's different priors produce genuinely different findings. Coherence and scope-guardian are convergent. Feasibility is always-on, so giving it a twin would spawn a peer on every review. The separate whole-document sweep still gives feasibility, coherence, and scope broad cross-model coverage through one general-reviewer read.

**Why does the decision primer matter?**
Without it, every round re-surfaces the same findings, including ones you already rejected. The primer uses fingerprint plus evidence-snippet matching to suppress rejected findings and verify applied fixes.

**What's "Append to Open Questions" for?**
Findings you want to address later, not now. They get appended to the doc's visible `Deferred / Open Questions` section in its native format so they survive the session and the next planner or implementer sees them. A non-interactive review records its unapplied fixes and open decisions there too. An entry is removed once its item is applied or dismissed, and none of them blocks implementation.

**Why is there no preview before auto-resolve?**
The report you answer the question from already lists every proposed fix and each decision's recommended action, so a second preview would repeat it. Auto-resolving partway through the walk-through still shows a preview, because the remaining findings have not been shown one at a time.

**What if a persona times out or fails?**
The skill proceeds with findings from agents that completed and notes the failure in Coverage. A single agent failure does not block the review.

**Can it review documents other than requirements and plans?**
The personas are tuned for those two types. Reviewing a learning doc or release note works mechanically, but the persona advice may not be calibrated and may surface noise. For a planning doc this is the right tool.

---

## See Also

- [`ce-brainstorm`](./ce-brainstorm.md): produces requirements-only unified plans whose Product Contract this skill reviews
- [`ce-plan`](./ce-plan.md): produces the plan docs this skill reviews; invokes this skill after the plan is written
- [`ce-pov`](./ce-pov.md): holistic take on a document. This skill produces issue-shaped findings
- [`ce-code-review`](./ce-code-review.md): sibling skill for code diffs
- [`ce-proof`](./ce-proof.md): publish a doc to Every's collaborative editor for human review and sharing
