# `ce-doc-review`

> Review a requirements or plan document with independent readers, correct proven errors, and return the issues that matter.

`ce-doc-review` finds problems in requirements and plans. One or two independent readers look for them, and the lead agent checks each finding against the document and the code. By default it corrects proven errors that prevent a concrete decision already in the document from being carried out. That includes necessary technical corrections, even when they change the wording or meaning. Explicit read-only restrictions take precedence, and broader changes still need edit authority. It then decides which remaining issues need your attention.

It is the sibling of `/ce-code-review` for the docs side, and it is not a verdict. Use `/ce-pov` when you want a holistic take (strengths, risks, bottom line) instead of an issue list. Use `/ce-code-review` for findings on a diff, and `/ce-debug` when something is actually broken.

`ce-brainstorm` and `ce-plan` both invoke it on the artifacts they write. You can also run it on any planning doc on disk.

---

If the repo declares [Compound Packs](./packs.md) under `uses:` in its root `compound.yaml`, the readers receive the resolved packs and flag document content that contradicts a matching pack rule, citing `(pack: <id>, <path within the pack>)`.

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Sends independent readers over the document, checks their findings, applies authorized corrections, and returns worthwhile unresolved items |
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
- The agent that wrote the document is a poor judge of it

- Findings lack ownership. "Consider revising" does not say who decides or what to do
- Rejected findings re-surface because nobody recorded the rejection

## The Solution

- One fresh reader checks every document for contradictions, whether it can be built as written, whether it is the right size, and who could be hurt
- When a wrong document would be costly, a second reader challenges the whole document: whether it solves the real problem, what it takes for granted, and what no section covers. That reader comes from another AI provider when one is available
- The lead agent checks each claim. A finding has to show that following the document leads to a wrong outcome, a dead end, or substantial avoidable work. A proposed addition has to show the work would go wrong without it, not just that it would be more thorough. Agreement between readers does not make a small point important
- Proven corrections that an existing decision requires are applied. Changes outside existing edit permission need approval, and choices that are yours are asked separately
- Findings you rejected in an earlier round stay closed unless the evidence changed, and applied fixes are checked
- One question covers everything still open: auto-resolve with best judgment, go through each finding, append to Open Questions, or report only

If no reader can run, the review stops as incomplete and says why. It does not go on to fixes.

---

## What Makes It Novel

### Lite and full review

A wrong plan can ship silently, so the depth follows what a wrong document would cost, not how long it is. To judge that, the skill opens the files and code paths the document names, so a plan that never says "payment" still gets a full review when the handler it names moves money.

**Full** sends the second, challenging reader. It runs when the document:

- takes a position on what to build, why, or what comes first that nothing upstream settled, or commits the product to a direction
- affects access, sensitive data, or money, or moves or reshapes stored data that cannot easily be restored
- renames, removes, or changes the meaning of something outside consumers rely on
- brings in a new abstraction or architecture, goes beyond its origin's scope, or leaves a choice between approaches open
- is a requirements document whose premise nothing upstream settled

**Lite** is everything else: one reader and no other provider. If that reader finds one of the consequences above, the second reader is sent in the same run.

Depth never goes down: a later round or resume keeps or raises it. Callers can force full with `depth:full`; `ce-plan` passes it when you ask for a deeper or full review. Nobody can request lite. A lite review always says so in Coverage.

The readers are told what the document is and what was already settled. A document with only a Product Contract gets a requirements review, and missing implementation sections are expected. Any implementation planning gets a plan review, including incomplete or blocked planning. Old readiness labels cannot hide sections from review. When the goal and priorities were settled in a brainstorm, the readers question only what the plan adds.

### Three surfaces, not a flat list

After the readers finish, the lead agent checks which findings matter, combines duplicates, and presents the results in three groups:

- **Applied** (reported): proven corrections required by concrete existing decisions, plus verified corrections covered by explicit edit authority
- **Proposed fixes** (grouped confirmation): worthwhile corrections outside existing authority or still lacking sufficient confidence or independent support. Shown in full, then approved through the same single question as the decisions
- **Decisions**: genuine forks. The question is which remedy, never whether to proceed with something already settled
- **FYI**: observational items. No question

The output is one set, not each reader's raw list.

### Later rounds

When you run another round in the same session, the readers get what you decided and why:

- Applied findings are checked, and reported only when the fix did not solve the problem
- Findings you skipped, deferred, or acknowledged stay closed unless the evidence behind your choice changed

### One question

After applying authorized corrections, the skill shows a short report: what it changed, the proposed fixes, and each decision with its recommendation. Then it asks one question about everything still pending, unless you already said how to handle it:

| Option | Effect |
|--------|--------|
| Auto-resolve with best judgment | Applies the proposed fixes and the recommended action on each decision, as shown in the report |
| Review each finding one by one | Step through each proposed fix and decision. Apply, skip, defer to Open Questions, or auto-resolve the rest |
| Append to Open Questions | Applies the proposed fixes and defers the decisions to the doc's `Deferred / Open Questions` section |
| Report only | No further edits. Report stays in chat |

The walk-through offers "auto-resolve the rest" at each step. The closing summary reports only failures, outcomes you did not choose one at a time, and whether the document is ready. It does not repeat the fix list.

Each per-finding step prints a terminal block and duplicates What's wrong / Proposed fix / If left as-is into the blocking question, so modal harnesses stay decidable without scrolling.

### Interactive vs non-interactive

| Mode | When | Behavior |
|------|------|----------|
| **Interactive** | Direct invoke, brainstorm's "Pressure-test the requirements", or `ce-plan`'s "Decide on the review's open items" | One routing question, optional walk-through |
| **Non-interactive** | `mode:non-interactive` (deprecated alias `mode:headless`). Default when `ce-plan` chains the review | Applies full-confidence corrections required by existing decisions, within the review’s edit boundaries. Returns worthwhile unresolved items as structured text and records the unapplied fixes and open decisions in the document's `Deferred / Open Questions` section, so later sessions see them. No prompts |

Non-interactive requires a path. Without one it errors rather than guessing.

You can return to existing findings without running another review when the document, scope, and relevant source files are unchanged. The agent needs the full earlier review and its evidence, not just a summary. It starts a fresh review if those inputs changed significantly or the evidence is incomplete. Once finished, it returns the result without asking what to do next. This works both when you invoke the skill directly and when another skill calls it.

### Coverage, settled decisions, and the rendering floor

The review says who will read the document once, when it starts. The report adds a Coverage line when the review ran lite, and otherwise only when something limited the review: a reader that failed or timed out, a cross-model pass that did not run, or findings suppressed because you rejected them earlier.

Decisions you examined and settled carry a `session-settled:` annotation. The review never removes it. A reader can report evidence that a settled decision cannot work, but not that it prefers another, and such a finding is never applied without you.

Findings lead with a recommendation and a one-sentence consequence that names no opaque token. Document IDs (`R6`, `U3`) keep the ID and get a handle. Code symbols are translated to the role they play. You can decide Apply / Defer / Skip without opening the reviewed codebase.

### Which model the reviewers run on

In Codex, every subagent runs on `gpt-6.1-terra` at high reasoning effort. On other hosts the readers run on the session model. The lead agent always stays on the session model. `review_subagents` in CE config sets the model and effort per harness, and a model you name in conversation or project instructions wins over both. If the host refuses the model, that reader runs once more on the session model and Coverage names the refused model. See the [configuration reference](./configuration.md).

### The challenge reader comes from another provider

On a full review, the second reader is a model from a different provider, run in a separate read-only process, because a second model brings different blind spots. It reads the whole document. Nothing that only this reader found is applied without your approval, unless a local reader finds the same problem independently. When no peer can run, a local reader does the same job.

The pass needs a peer *agent* CLI (`codex`, `claude`, `grok`, `cursor-agent`, `opencode`, `agy`, or Antigravity's standalone ACP runtime). An API key alone does not enable it. Gemini runs through the Antigravity route: it prefers the `agy` CLI's built-in `agy acp` server using your existing `agy` login, or falls back to the standalone runtime and helper when `agy` is absent. The standalone runtime can hang on long documents and return nothing, so install `agy` if you review them (see the [prerequisite note in `ce-code-review`](./ce-code-review.md#cross-model-adversarial-pass)). It asks for Gemini 4 Neon and falls back before sending anything to Gemini Helium or the account's advertised Gemini 4 model when your account does not offer Neon. Peers are found on `PATH` or inside the Codex desktop app bundle; see the [prerequisite note in `ce-code-review`](./ce-code-review.md#cross-model-adversarial-pass).

`cross_model_review_mode: off` in CE config keeps this pass from running at all. No peer is resolved and nothing leaves the host; a local reader does the challenge and Coverage says the pass was disabled by checkout config. A direct request in conversation for a peer overrides it for one run. Which target runs the peer is auto-chosen and overridable: conversation, `cross_model_peer:` in CE config, active project instructions, then `codex → claude → antigravity → grok`. `Cursor` means `cursor-agent` using its configured default/Auto model. `Composer` means a Composer model through Cursor. Neither is picked automatically; each runs only when you name it in conversation, config, or project instructions. Asking for a Gemini peer selects `antigravity`. `Pi` runs the Pi coding agent on its configured model, or a `provider/model` you pin, and runs only when you name it; Pi can serve any provider, so its review never counts as independent agreement. On a Pi host, the pass takes the host's serving family from the model Pi recorded for its latest reply and skips when that is not a first-party Anthropic, OpenAI, xAI, or Google model. `Grok` binds the native grok CLI when it is installed; Grok through Cursor is a different route, used when asked or when the grok CLI is missing and Cursor is allowed. `cross_model_model:` and `cross_model_effort:` in CE config pin that target's model (e.g. `fable` for claude or `gpt-6.1-sol` for codex, or a namespace-qualified codex id such as `openai.gpt-6.1-sol` when that CLI routes through a non-default `model_provider`) and reasoning effort; a value the peer cannot honor skips the pass with a stated reason rather than substituting. See the [configuration reference](./configuration.md).

The pass embeds the document into the peer prompt and sends it to an external provider. `CROSS_MODEL_PEERS` restricts which providers may receive content. Failures never block the review; a provider overload (HTTP 529) that the peer's adapter reports gets one same-route retry, never an unbounded retry loop. Today only the Claude adapter reports one. When the provider refuses the peer's default model for your account, the peer is retried once on the same route with the closest same-family model the adapter offered; Coverage names the rejected model so you can pin a working one with `cross_model_model`. A model you configured or named is never swapped. A second target remains opt-in (`CROSS_MODEL_MAX_PEERS=2`).

#### Requirements and trust boundary

Peers run through [acpx](https://github.com/openclaw/acpx), which talks to each agent CLI over the Agent Client Protocol. It needs Node 22.13 or newer with `npx`, `jq`, and the peer's own CLI. On native Windows, OpenCode and Pi are reported unavailable, because they cannot be launched there yet. npm selects the newest acpx release from the tested compatibility range that satisfies its `min-release-age`/`before` policy. The range starts at 0.18.0, which fixes unsafe read-approval handling in older releases, and stops at the newest validated release. If none qualifies, the peer is unavailable; npm policy is never relaxed. Downloads are reused from the npm cache. Resolution failures receive one metadata refresh without changing npm policy. If npm still reports a date cutoff, the worker names the `min-release-age`/`before` settings to check. When a prerequisite is missing, that peer is reported as not run and nothing is sent.

Each peer runs from an empty workspace, and every permission request it makes is denied. This is best effort rather than a sandbox. Claude, the native Grok CLI, and OpenCode cannot read files outside that empty workspace or write files. Pi asks no permission before using a tool, so Pi peers run with no tools, no MCP servers, and none of the repository's Pi settings or extensions. The native Grok CLI can still search and fetch from the web. Codex and the Cursor routes can still read any file your account can read, because their adapters do not ask permission before a read, and the Codex adapter can still write. Claude peers start in safe mode, so the repository's project settings and hooks do not apply to them. Served models are recorded from what each adapter reports. Codex, Claude, the native Grok CLI, and native `agy acp` report one; Cursor, OpenCode, standalone Antigravity, and Pi routes stay unverified.

---

## Quick Example

`/ce-plan` finishes a Standard plan for a notification-mute feature and invokes `/ce-doc-review` in `mode:non-interactive` with the plan path.

The skill reads the document and opens the code it names. The plan adds a mute toggle and stores one new preference. It crosses no money, access, or public-interface line and commits the product to nothing new, so the review is lite: one independent reader.

The reader reports a broken cross-reference, a CSV test method that contradicts the required quoting behavior, and a request to repeat an instruction already present elsewhere. The lead agent drops the repetition request and confirms both actual defects.

The cross-reference and CSV verification corrections implement decisions the document already made, so they apply without asking the user to reconfirm those decisions. Non-interactive mode reports: `Doc review applied 2 fixes. No unresolved review items.` A new choice about retention or a change to the agreed output format would remain the user's decision.

---

## When to Reach For It

Use `ce-doc-review` when:

- A requirements-only unified plan just landed from `/ce-brainstorm` and you want a structured Product Contract review before planning
- A plan just landed from `/ce-plan` and you want a deeper review before execution
- You want round-to-round refinement on a planning doc. Decisions carry over, so rejected findings do not come back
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
`ce-code-review` reviews diffs; `ce-doc-review` reviews requirements and plans, with its own brief and findings shape. Both add a reader from another provider when the stakes call for it.

**What's the difference between this and `ce-pov`?**
`ce-pov` gives a holistic take: bottom line, strengths, risks. This skill gives issue-shaped findings and can edit markdown or HTML in place.

**Why does the other provider's reader not run every time?**
Each reader costs a full read of the document. On a routine plan one careful reader is enough, so the second one is sent when a wrong document would be costly.

**What's "Append to Open Questions" for?**
Findings you want to address later, not now. They get appended to the doc's visible `Deferred / Open Questions` section in its native format so they survive the session and the next planner or implementer sees them. A non-interactive review records its unapplied fixes and open decisions there too. An entry is removed once its item is applied or dismissed, and none of them blocks implementation.

**Why is there no preview before auto-resolve?**
The report you answer the question from already lists every proposed fix and each decision's recommended action.

**What if a reader times out or fails?**
The review goes on with the other reader and names the failure in Coverage. If none returned, it stops as incomplete.

**Can it review documents other than requirements and plans?**
The brief is written for those two types. Reviewing a learning doc or release note works, but may surface noise. For a planning doc this is the right tool.

---

## See Also

- [`ce-brainstorm`](./ce-brainstorm.md): produces requirements-only unified plans whose Product Contract this skill reviews
- [`ce-plan`](./ce-plan.md): produces the plan docs this skill reviews; invokes this skill after the plan is written
- [`ce-pov`](./ce-pov.md): holistic take on a document. This skill produces issue-shaped findings
- [`ce-code-review`](./ce-code-review.md): sibling skill for code diffs
- [`ce-proof`](./ce-proof.md): publish a doc to Every's collaborative editor for human review and sharing
