# `ce-code-review`

> Code review sized to the risk of the change: every finding checked against the code, one report.

`ce-code-review` produces findings on a diff. Point it at a PR, a named branch, or the current checkout. The agent you ask reads the change and the code around it. When the change is risky, it also sends one to three independent readers, then checks everything they report before it reaches you. Each finding carries a severity (P0-P3), an autofix class (`gated_auto`, `manual`, `advisory`) that describes the follow-up shape, and an owner.

Review is report-only by default. Local fixes need `apply:local` or an explicit request to apply this review's findings. `mode:agent` always reports and leaves mutation to the caller.

What it enforces is yours to set. Write a rule in a `CODING_STANDARDS.md` file in your repository and the review checks against it from then on (see [Repo-owned review criteria](#repo-owned-review-criteria)).

It is not a verdict on a document (`ce-pov`), not findings on a planning doc (`ce-doc-review`), and not an investigation of broken behavior (`ce-debug`).

`ce-work` invokes it as the portable review path before shipping. `ce-optimize` and `ce-debug` also call it on the diffs they produce. You can invoke it directly any time.

The agent leading the review checks each finding against the code. It keeps findings that identify a real problem or cost maintainers something real. Agreement between readers does not make a minor issue important. Rejected suggestions do not reappear as risks or requests for more tests.

---

If the repo declares [Compound Packs](./packs.md) under `uses:` in its root `compound.yaml`, the review reads the pack rules whose `applies_when` fits the change, and flags a diff that breaks one with a `(pack: <id>, <path within the pack>)` citation. This happens at every depth, and Coverage names the rules matched.

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Reviews the diff, adds independent readers when the change is risky, and checks every finding before reporting it |
| When to use it | Before opening a PR, after a large or sensitive change, or when the harness has no built-in `/review` |
| What it produces | A structured findings report. With explicit local-apply authority it can also apply verified fixes and add an Applied section. It never pushes |
| How to customize it | Write rules in `CODING_STANDARDS.md`, and review behavior (severity, skips, caps) in `REVIEW.md`. The review discovers both |
| Modes | Markdown report (default) and `mode:agent` JSON handoff. Both are report-only unless local apply is separately authorized |

---

## Example invocations

```text
# Review the current branch. Base comes from origin/HEAD or PR metadata.
# Relevant plan and session context are discovered automatically.
/ce-code-review

# Review a specific PR without checking it out
/ce-code-review https://github.com/acme/widgets/pull/1234
/ce-code-review 1234

# Review a named branch without checking it out
/ce-code-review feat/notification-mute

# Review the current checkout against an explicit base (skips scope detection)
/ce-code-review base:origin/main

# Load a plan for requirements verification
/ce-code-review plan:docs/plans/2026-03-25-001-feat-foo-plan.md

# JSON handoff for a caller. Always report-only. The caller applies.
/ce-code-review mode:agent

# Review this checkout and apply verified findings locally. Never pushes.
/ce-code-review apply:local
/ce-code-review review this branch and fix eligible findings locally

# Force the full review (skip the lite and focused paths)
/ce-code-review depth:full

# Flat report, no thematic groups
/ce-code-review grouping:off

# Ask for a lighter pass. Defers to the harness-native /review when one exists.
/ce-code-review give this branch a quick review
```

Do not combine `base:` with a PR or branch target, or `apply:local` with `mode:agent`. Conflicting mode or grouping flags stop with an error.

---

## Why not a generalist review prompt

Generalist review prompts fail in predictable ways. They produce "consider adding tests" without naming what to test. They give security feedback on a doc-only change and performance feedback on a typo fix. Every finding reads as critical, and a speculative "could be a bug" looks identical to a verified defect. The findings land in chat with no record and no fix queue. And a reviewer that mutates a shared checkout while another agent runs tests produces undefined outcomes.

`ce-code-review` asks for a consequence. A finding has to name what goes wrong and the line that causes it, and the lead agent has to confirm the trigger and that nothing already prevents it. Severity (how urgent) stays separate from autofix class (what kind of follow-up). The markdown report and `mode:agent` JSON are report-only; `apply:local` grants local edits. A "quick", "fast", or "light" request skips all of this and defers to the harness-native `/review`.

---

## Depth and readers

The review decides its depth from what the change does, not from its size or file names.

| Depth | When | Who reviews |
|-------|------|-------------|
| **Lite** | Neither case below applies | The lead agent alone |
| **Focused** | You ask for an adversarial review, or someone can name a believable failure that means unauthorized access or disclosure, lost money, lost or corrupted data, an external effect that cannot be undone, or a substantial outage | The lead agent, plus one independent adversarial reader |
| **Full** | `depth:full`; authentication, money handling, or a public contract; migrations; executable non-test changes of 200 lines or more; or files the scope helper cannot count | The lead agent, a second reader of the whole change, and, when they apply, the adversarial reader and a project reader |

The **project reader** holds the change to what your project wrote down: criteria files, packs, past learnings in `docs/solutions/`, earlier PR comments, and the plan. It also looks at tests and structure.

A check that guards against one of the serious failures counts as the failure itself, because passing wrongly would hide it. CI paths, routine storage or API use, and doubt do not call for the adversarial reader by themselves. Depth moves up if the diff turns out riskier than it looked, and never down.

Security, performance, tests, stored data, interfaces, and the other usual concerns are all in the one brief that every reader gets, so none of them depends on a specialist being picked. Name a further specialist when you want one.

When you pass a PR number or URL, trivial automated PRs (lockfile bumps, chore version increments) are skipped. Draft PRs are reviewed normally.

## Repo-owned review criteria

Everything else the skill checks ships with the plugin. This is the part you own.

Put a `CODING_STANDARDS.md` in your repository, write the rules your team actually cares about, and the review enforces them. A finding from that file cites the rule it broke, so it arrives as "this violates the rule you wrote" rather than someone's taste.

```markdown
# Coding Standards

- Every exported function declares an explicit return type.
- Nothing in `src/` calls `console.log` directly; route it through the `log()` helper.
```

Four things worth knowing:

- **Placement scopes it.** A file at the repo root governs the whole checkout. One at `skills/CODING_STANDARDS.md` governs only what is under `skills/`. Several can apply to the same file at once.
- **Any format works.** Prose, bullets, tables, nested headings, with or without frontmatter. The content is the contract. A paragraph of plain English is a valid rules file.
- **It replaces the instruction file as criteria, per changed file.** `CLAUDE.md` and `AGENTS.md` remain the criteria for any changed file that no `CODING_STANDARDS.md` governs, so a repo that has never written one keeps the review it already had. No file is ever graded against both kinds, and the report names the fallback in Coverage when it supplies the criteria.
- **It has room, within limits.** An instruction file is loaded into every agent's context on every turn, so it stays short and rules get cut for space. A criteria file is read once, by one reviewer, at review time. That is the reason to keep enforceable rules here rather than in `AGENTS.md`. Room is not free, though: every rule is one more thing the reviewer weighs on every change, and a file that gains a rule per incident ends up with several rules saying one thing. When a new mistake is another case of a rule already written, widen that rule. [`ce-compound`](./ce-compound.md) does this when it captures a lesson, and [`/ce-setup standards`](./ce-setup.md#review-docs) merges rules that have piled up.

That last point is what makes review strictness compound. Notice a mistake worth preventing, write the rule down or widen the one that should have caught it, and every review after that catches it.

## Repo-owned review policy

`CODING_STANDARDS.md` says what correct code looks like. A `REVIEW.md` says how review behaves in your repository: what each severity means, which paths or kinds of finding to skip, a cap on minor findings, the evidence a kind of finding needs, and checks to run on every change. It is the same file [Claude Code Review](https://code.claude.com/docs/en/code-review-customize) reads, so one file tunes both.

```markdown
# Review instructions

- Style and naming findings are Nit at most.
- Do not report anything under `src/gen/`; it is generated.
- Behavior claims need a `file:line` citation, not an inference from a name.
```

How it applies:

- **Every reader gets it.** The policy goes to each reader and the cross-model peer, and the lead agent applies it once at the end. It adds to the criteria files and never replaces them.
- **It is read from the base, not from the change.** A pull request that adds "don't flag X" to `REVIEW.md` is still reviewed under the old policy, and Coverage says the new version was not applied. Merge policy changes first.
- **Removals are counted.** Coverage gives how many findings the policy removed or regraded, by rule, so a quiet review never looks cleaner than it was.
- **Placement and includes.** A subdirectory `REVIEW.md` adds to the root file for its own paths. In the root file, a line holding only `@<file>` includes that file. An `@CODING_STANDARDS.md` line lets Claude Code Review see your standards, and this review does not read the file twice.
- **Severity names translate.** A policy written for Claude Code Review uses Important and Nit. This review reads Important as P0 or P1, and Nit as P3.

## Which model the reviewers run on

In Codex, every subagent the review spawns runs on `gpt-6.1-terra` at high reasoning effort. On other hosts the project reader runs on a cheaper model (the Sonnet class in Claude Code, `flash` in Antigravity) and every other reader on the session model. The lead agent always stays on the session model. `review_subagents` in CE config sets the model and effort per harness, and a model you name in conversation or project instructions wins over both. If the host refuses the model, that subagent runs once more on the session model and Coverage names the refused model. See the [configuration reference](./configuration.md).

## Cross-model adversarial pass

When the review calls for an adversarial reader and the working tree is the reviewed head (current branch, or a PR whose local tree already matches the PR head), that reader comes from a model provider different from the host, in a separate read-only process. A started peer replaces the local adversarial reader. The local one runs if the peer cannot start, or if the started peer never reviewed the diff, for example because of a session quota, an auth-context failure, or a CLI that rejects an option its installed version lacks. In that case the next announced different-family peer is tried when one is eligible, otherwise the local reader covers it. When the provider refuses the peer's default model for your account (for example, a Codex model a ChatGPT login cannot use), the review retries once on the same route with the closest model of the same family, picked from the models the adapter offered, and Coverage names the rejected model so you can pin a working one with `cross_model_model`. A model you configured or named is never swapped. A provider overload (HTTP 529) that the peer's adapter reports gets one same-route retry (today only the Claude adapter reports one); repeated overload, another stubborn transient rate limit, or max-turn exhaustion falls back locally without an unbounded retry loop. Remote PR or branch diffs stay with the local reader, because it can inspect the fetched refs.

When a peer from a verified different model family agrees with another reader, that can raise a finding's confidence by one step. Agreement within one model family does not.

`cross_model_review_mode: off` in CE config keeps this pass from running at all. No peer is resolved and nothing leaves the host; a local reader does the adversarial read and Coverage says the pass was disabled by checkout config. A direct request in conversation for a peer overrides it for one run. The peer target is auto-chosen and overridable, in priority order: conversation, `cross_model_peer:` in CE config, active project instructions, then `codex → claude → antigravity → grok`. `Cursor` means `cursor-agent` using its configured default/Auto model. `Composer` means a Composer model through Cursor. Neither is picked automatically; each runs only when you name it in conversation, config, or project instructions. `Antigravity` means a Gemini model through Google's Antigravity, and asking for a Gemini peer selects it. `Grok` binds the native grok CLI when it is installed; Grok through Cursor is a different route, used when asked or when the grok CLI is missing and Cursor is allowed. Cursor Auto does not count as independent agreement unless its serving family is verified different from the host. `Pi` runs the Pi coding agent on its configured model, or a `provider/model` you pin, and runs only when you name it; Pi can serve any provider, so its review never counts as independent agreement. On a Pi host, the pass takes the host's serving family from the model Pi recorded for its latest reply and skips when that is not a first-party Anthropic, OpenAI, xAI, or Google model. `cross_model_model:` and `cross_model_effort:` in CE config pin that target's model (e.g. `fable` for claude or `gpt-6.1-sol` for codex, or a namespace-qualified codex id such as `openai.gpt-6.1-sol` when that CLI routes through a non-default `model_provider`) and reasoning effort; a value the peer cannot honor skips the pass with a stated reason rather than substituting. See the [configuration reference](./configuration.md).

The prerequisite is a peer agent CLI. The pass drives a read-only agent CLI (`codex`, `claude`, `grok`, `cursor-agent`, `opencode`, `pi`, `agy`, or Antigravity's standalone ACP runtime) so the peer can inspect the tree itself; a bare `OPENAI_API_KEY`, Anthropic key, or Gemini key does not enable it. Peers are discovered on `PATH`, plus the CLI bundled inside the Codex desktop app (`ChatGPT.app/Contents/Resources/codex` since the July 2026 app merger, or `Codex.app/…` on older installs; the app does not link it onto `PATH`). The Antigravity route prefers the `agy` CLI's built-in `agy acp` server using your existing `agy` Google sign-in, and falls back to the standalone Antigravity ACP runtime (`agy_acp_server.par` plus `localharness_external`) when `agy` is absent. If you have only the standalone runtime, install `agy` before running long reviews: when a model call takes longer than about 5 minutes, the standalone runtime leaves the turn unanswered, and the peer is stopped as idle with no result ([#2115](https://github.com/EveryInc/compound-engineering-plugin/issues/2115)). For standalone `agy_acp_server.par`, put `{"auth":{"type":"oauth-personal"}}` in `~/.gemini/antigravity-acp/settings.json`, run `acpx antigravity exec ok` once in a terminal, and finish the browser sign-in (the skip message gives the supported version-range command). Neither backend uses a Gemini API key or Google Cloud project. Each run gets a private settings directory, and file-backed sign-ins are copied in at mode 0600 and not written back; on macOS the sign-in usually lives in the keychain instead. It asks for Gemini 4 Neon and falls back before sending anything to Gemini Helium or the account's advertised Gemini 4 model when your account does not offer Neon; a `cross_model_model` you pin for it must be a `gemini-*` id and runs exactly. `cross_model_effort` takes `low`, `medium`, or `high` for this route. It is not yet supported on native Windows. With no peer CLI installed the skill runs the local adversarial reader and reports "cross-model pass: not run"; the skip reason names what to install.

### Requirements and trust boundary

Peers run through [acpx](https://github.com/openclaw/acpx), which talks to each agent CLI over the Agent Client Protocol. It needs Node 22.13 or newer with `npx`, `jq`, and the peer's own CLI. On native Windows, OpenCode and Pi are reported unavailable, because they cannot be launched there yet. npm selects the newest acpx release from the tested compatibility range that satisfies its `min-release-age`/`before` policy. The range starts at 0.18.0, which fixes unsafe read-approval handling in older releases, and stops at the newest validated release. If none qualifies, the peer is unavailable; npm policy is never relaxed. Downloads are reused from the npm cache. Resolution failures receive one metadata refresh without changing npm policy. If npm still reports a date cutoff, the worker names the `min-release-age`/`before` settings to check. When a prerequisite is missing, that peer is reported as not run and nothing is sent.

Each peer runs from the repository root so it can read surrounding code. Its read requests are approved, every other permission request is denied, and each agent runs in its read-only mode where it has one. This is best effort rather than a sandbox. Codex, Claude, and the Cursor routes can read any file your account can read. Codex can also run shell commands and write files, because its adapter does not enforce read-only mode. The native Grok CLI can write files on a large diff, when it reads the diff with its own tools. The native Grok CLI can still search and fetch from the web. Claude peers start in safe mode and OpenCode peers ignore the repository's OpenCode config, so the repository's project settings and hooks do not apply to them. Pi asks no permission before using a tool, so Pi peers run with only its read, search, and list tools, no MCP servers, and none of the repository's Pi settings or extensions. On a diff too large to inline, every peer gets the path of the full staged diff instead of the diff itself. Served models are recorded from what each adapter reports. Codex, Claude, the native Grok CLI, and native `agy acp` report one; Cursor, OpenCode, standalone Antigravity, and Pi routes stay unverified.

This shares the provider/route kernel with `ce-doc-review`. Here the peer reads the work tree; there it gets the document's text.

## Severity and autofix class are orthogonal

Severity answers urgency (P0 = critical breakage, P3 = user discretion). Autofix class describes follow-up shape, not apply permission:

- `gated_auto`: a concrete `suggested_fix` exists. A clear candidate to apply
- `manual`: actionable work that needs design input or a handoff. This includes a concrete fix that would loosen a security or safety check the reviewed change adds or tightens, because a person decides that
- `advisory`: report-only (learnings, rollout notes, residual risk)

The lead agent sets the final class and owner. Whether a finding actually gets applied is a judgment call after apply authority exists.

## Presentation and apply authority are separate

| Mode | When | Behavior |
|------|------|----------|
| **Default markdown** | Direct user invocation | Report-only markdown with stable findings and an Actionable Findings summary |
| **`mode:agent`** | `mode:agent` (alias `mode:headless`) | One JSON object. Report-only. The caller applies findings. `mode:non-interactive` is not this alias (fail closed if passed) |
| **Explicit local apply** | `apply:local`, or an explicit ask to apply/fix this review's findings | Keeps markdown presentation. May apply verified fixes and commit them when the pre-review tree was clean. Never pushes |

The skill never switches branches. A PR or branch argument selects review scope (diffed without checkout), not permission to mutate. Explicit local apply edits the current checkout in place. To review the current checkout against another ref, pass `base:<ref>`.

## Quick-review short-circuit

When you ask for a "quick", "fast", or "light" review, the skill defers to the harness-native code review (for example `/review` in Claude Code) instead. `mode:agent` ignores the short-circuit.

## Settling findings, grouping, and plan checks

After the readers return, the lead agent opens the cited code for each finding, confirms it, merges duplicates, and drops what the code refutes. A finding at confidence 75 or 100 has to quote the line that makes it true. A serious claim that can be neither confirmed nor refuted stays in the report as unresolved, with the evidence that is missing, and counts toward the verdict.

When findings span distinct concerns, related ones are grouped under a short theme (`grouping:auto`, the default). Groups are a triage lens, not a restructure: findings keep their stable `#`s, and groups reference them (`#2, #3`). Pass `grouping:off` for a flat report or `grouping:always` to group even small reviews.

When the diff has an associated plan (`docs/plans/*.md` or `.html`), the skill discovers it (`plan:` argument, PR body link, or auto-discovery from branch name) and verifies the diff against Product Contract Requirements and Implementation Units on an implementation-ready artifact. It also checks the reverse direction: a behavior rule the diff introduces that nothing in the plan asks for, such as silently dropping repeated requests, is reported as a P3 advisory finding for you to keep or remove. That finding never changes the verdict.

Pipeline artifacts under `plans/`, `solutions/`, and legacy `brainstorms/` are protected. Findings to delete or gitignore them are discarded.

When a discovered plan carries `session-settled:` decisions, a finding that merely prefers a different approach is discarded. A real defect inside a settled approach keeps its full severity. Applying its fix still requires authority to change that decision when the fix cannot preserve it. Readers never see the annotations. The lead agent reconciles them at the end.

Callers such as `/ce-work` read the Actionable Findings summary (or the JSON `actionable_findings` field) and own follow-up. They resolve justified fixes within scope, stop when completing the requested work requires missing evidence, authority, or a user decision, and record other worthwhile concerns. This skill does not run that gate.

---

## Quick example

You invoke `/ce-code-review` on a feature branch with a Rails auth change that includes a database migration.

The skill detects you are on a feature branch (no PR yet), resolves the base from `origin/HEAD`, and computes the diff. It writes a 2-3 line intent summary from commit messages, auto-discovers the plan in `docs/plans/` from the branch name, and reads Product Contract Requirements plus implementation U-IDs when the artifact is implementation-ready.

The change touches authentication and stored data, so the review is full. It starts a peer from another provider for the adversarial read, sends a second reader over the whole change, and sends a project reader because the repository has criteria files and a plan. While they work, the lead agent does its own review.

It then checks everything that came back. Several findings are `gated_auto` candidates for the caller, two are `manual` deployment decisions, and one is advisory. Each has quoted evidence and a stable number, and the report lists what to check before and after deploying the migration. Because this was a bare invocation, the checkout is unchanged.

You can then apply selected findings yourself, hand the JSON report to `/ce-work`, or rerun with `apply:local`.

---

## When to reach for it

Use `ce-code-review` when:

- You are about to open a PR for sensitive or large work (auth, payments, migrations, public APIs)
- Your harness lacks a built-in `/review` and you still want a real review
- You want structured findings with calibrated severity, not a chat dump
- You explicitly want a deeper pass ("review this thoroughly", or `depth:full`)
- Another skill is calling it (`/ce-work` before shipping, `/ce-optimize` on the cumulative optimization diff, `/ce-debug` after a non-trivial fix)

Skip it when:

- You want a light review. Ask for "quick review" and the short-circuit defers to the harness-native `/review`
- The change is a typo, formatting, or a small dependency bump. The skill's lite path is enough, and it is chosen automatically
- You want findings on a planning document → `/ce-doc-review`
- You want a holistic take on a plan, not a diff review → `/ce-pov`
- You want to investigate broken behavior → `/ce-debug`

---

## Use as part of the workflow

`ce-code-review` is the portable review path other skills call:

- **`/ce-work`** invokes `mode:agent` before shipping. `ce-code-review` self-sizes. Pass `depth:full` when the plan, the task, or the user asked for a thorough review. `ce-work` then applies findings and runs its Residual Work Gate
- **`/ce-optimize`** runs it against the cumulative optimization-branch diff before merging
- **`/ce-debug`** runs it on a non-trivial fix, scoped so it does not wander into unrelated branch work

## Use standalone

- **Current branch (report-only):** `/ce-code-review`
- **Current branch and apply verified findings:** `/ce-code-review apply:local`
- **Specific PR:** `/ce-code-review 1234` or `/ce-code-review <PR URL>`
- **Specific branch:** `/ce-code-review feat/notification-mute`
- **With base ref:** `/ce-code-review base:abc1234` or `base:origin/main`
- **With plan:** `/ce-code-review plan:docs/plans/.../plan.md`

Bare and `mode:agent` reviews are report-only and safe alongside browser tests on the same checkout. Do not run an explicitly authorized local-apply review against a checkout another agent is actively using.

---

## Reference

| Argument | Effect |
|----------|--------|
| _(empty)_ | Reviews the current branch (base from `origin/HEAD` or PR metadata) |
| `<PR number or URL>` | Reviews that PR without checking it out |
| `<branch name>` | Reviews that branch without checking it out |
| `base:<sha-or-ref>` | Skips scope detection. Reviews the current checkout against that ref |
| `plan:<path>` | Loads the plan for requirements verification |
| `plan_group:<label>` | With `plan:`, checks completeness against one PR group of a multi-PR plan (for example `plan_group:PR2`) instead of the whole plan |
| `mode:agent` | JSON machine handoff. Report-only. `mode:headless` is a deprecated alias. `mode:non-interactive` is not valid here. `mode:report-only` is ignored |
| `apply:local` | Authorize verified local fixes. Conflicts with `mode:agent` |
| `depth:full` / `depth:auto` | `full` forces the full review. `auto` (default) self-sizes to lite, focused, or full; callers do not classify |
| `grouping:auto` / `grouping:off` / `grouping:always` | Thematic triage grouping (default `auto`). Presentation only. Never changes reviewer selection, merge, or apply |

Conflicting mode flags (or conflicting grouping flags) stop with an error. Combining `base:` with a PR or branch target also errors. Pass one or the other.

---

## FAQ

**Why not just use the harness's built-in `/review`?**
Use it when it is the right tool. The quick-review short-circuit defers to it explicitly. `ce-code-review` is for cases where you want a depth that follows risk, your own standards and policy applied, structured findings with calibrated severity, autofix routing, and a residual handoff the caller can act on.

**How does it decide which readers to send?**
Agent judgment over the actual diff, not keyword matching. See [Depth and readers](#depth-and-readers). The report says which readers ran.

**What's the difference between default, `mode:agent`, and `apply:local`?**
Default is a human-facing markdown report and is report-only. `mode:agent` is the same review serialized as one JSON object for a caller, always report-only. `apply:local` is separate authority for the markdown run to apply verified findings locally. `mode:headless` is a deprecated alias for `mode:agent`. `mode:non-interactive` means "suppress prompts" in other CE skills and is not valid here.

**What's the difference between this and `ce-doc-review`'s cross-model pass?**
The same provider selection and independence checks. Here the peer does the adversarial read of a diff and can read the work tree. In `ce-doc-review` the peer challenges a whole document, whose text is embedded in the prompt, from a more isolated scratch directory.

**Why does it never switch the checkout?**
The skill never runs `git checkout` or `git switch`. Passing a PR or branch selects review scope, not permission to mutate the tree. Explicit local apply may edit the current checkout, but it never switches branches. To review the current checkout against a different ref, pass `base:<ref>`.

**Can it run concurrently with browser tests?**
Bare and `mode:agent` reviews are report-only and safe alongside concurrent tests. An explicitly authorized local-apply run may mutate the working tree, so avoid using it against a checkout another agent is actively using.

**Does it support non-software work?**
No. The skill is coupled to git, code reviewers, and PR contexts. For docs (requirements, plans), use `/ce-doc-review`. For a holistic take on a document, use `/ce-pov`.

---

## See also

- [`ce-work`](./ce-work.md): primary upstream caller. Invokes this skill before shipping
- [`ce-doc-review`](./ce-doc-review.md): sibling skill for documents, not code
- [`ce-pov`](./ce-pov.md): a verdict or holistic take, not findings on a diff
- [`ce-debug`](./ce-debug.md): for investigating broken behavior, including bugs found during review
- [`ce-resolve-pr-feedback`](./ce-resolve-pr-feedback.md): handles incoming reviewer comments after a PR is open
- [`ce-simplify-code`](./ce-simplify-code.md): invoked by `ce-work` before review. Complement, not substitute
