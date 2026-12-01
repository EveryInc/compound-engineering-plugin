---
title: Cursor Pinned-Model Peer Route - Plan
type: feat
date: 2026-11-30
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Cursor Pinned-Model Peer Route - Plan

## Goal Capsule

- **Objective:** A user who names a specific Cursor model as a cross-model peer (for example "Gemini 4 Neon via Cursor") gets an answer from that exact model in `ce-pov`, `ce-doc-review`, `ce-code-review` and `ce-work`, under the same egress, isolation, receipt and independence rules as every other peer. When it cannot run, nothing is sent and the user is told why and what to type instead.
- **Means:** a new `cursor-model` route on the existing acpx `cursor` agent that takes an exact Cursor model id and runs under a per-model target identity (KTD1, KTD2).
- **Authority:** Product Contract requirements win on behavior; KTDs win on mechanism within them; units override neither. Repo rules in `AGENTS.md`, the root, `skills/` and `tests/` `CODING_STANDARDS.md` files apply, and every edit under `skills/**` goes through the repo-local `ce-skill-work` skill first.
- **Stop conditions:** stop and report before U2 if the U1 probe shows either of these. Each invalidates R1 as planned.
  - Cursor's ACP session advertises no Gemini or Claude models at all.
  - A model id that the session advertises is still refused by `set_model`.

  A probe showing Cursor never returns a served-model receipt is not a stop: R9 already covers it.
- **Execution profile:** one PR. Shell worker scripts, one Python controller, markdown references, docs, Bun tests and skill-eval cells. Duplicated blocks change in one canonical copy and propagate mechanically (KTD8).
- **Finishing:** `ce-work` implements and verifies. Before the PR opens, file a GitHub issue describing the proposal and link it and #1504 from the PR, as `CONTRIBUTING.md` requires of non-maintainers. `ce-commit-push-pr` ships from the `npwalker` fork.

---

## Product Contract

### Summary

Add a `cursor-model` route to the four cross-model workers. It runs one explicitly named Cursor model through `cursor-agent`, records it under its own target (for example `cursor-gemini-4-neon`), and is sanctioned only by the literal `CROSS_MODEL_PEERS` token `cursor-model`. Plain `cursor` keeps meaning Cursor's default/Auto model, and the word "Gemini" on its own keeps binding Antigravity.

### Problem Frame

A Cursor seat offers many models (Gemini 4 Neon, Claude Fable, Opus, Grok), but the review and pov workers refuse any model on the `cursor` target. `apply_model_override` and `validate_model_override` return early for `cursor`, and `route_model` prints `auto`. A user who asks for "Gemini Neon via Cursor" gets `model override 'gemini-4-neon-high' not compatible with route 'composer'`. Agents then call `cursor-agent --model ...` directly, which skips the allowlist, workspace isolation, receipt and independence checks the panel exists to apply. The current meaning of `cursor` was a deliberate decision (`docs/plans/2026-07-14-002-feat-ce-pov-cross-model-panel-plan.md`, "Harnesses, model families, and routes are separate identities"), so the fix adds a route rather than changing that one. Issue #1504 asks for user-configured peer routes in general; this is a narrow case of it.

`ce-work` already accepts an explicit Cursor model on the `cursor` route (`skills/ce-work/references/cross-model-execution.md:38`), so the four workers disagree today.

### Requirements

**Route and selection**

- R1. A new route token `cursor-model` runs exactly the Cursor model id the user named, through the acpx `cursor` agent, in all four workers.
- R2. `cursor-model` runs only when the user names a specific Cursor model, or in `ce-work` when a `work_engine_preferences` entry pins one. It is never chosen by automatic discovery or a bare `oracle`.
- R3. Plain `cursor` keeps requesting Cursor's default/Auto model with no `--model` in every worker, including `ce-work`.
- R4. A request for "Gemini" with no named Cursor model still binds `antigravity`. Only a named Cursor model id, or a named model plus "via Cursor", reaches `cursor-model`.
- R5. A pinned id that belongs to another route (a `composer*` or `grok*` id, or `auto`) is refused before egress with a reason naming the route that serves it.

**Identity and results**

- R6. Each `cursor-model` peer has its own target identity derived from its model id, so two Cursor models in one panel or review never share a result file.
- R7. A model id that cannot map to a safe target, or two peers in one run that map to the same target, fail closed before egress with a named reason.

**Egress, receipts and independence**

- R8. In the review and pov workers, `cursor-model` is sanctioned only by the literal `CROSS_MODEL_PEERS` token `cursor-model`, and runs when the variable is unset, like every other route. `ce-work` keeps its existing preference-plus-authorization gate.
- R9. A `cursor-model` voice counts as independent only when a served-model receipt names the requested model (its base id) and that model's family differs from the host's. A receipt naming a different model records the served model, warns of the mismatch, and is not independent. Without a receipt it records the requested model, `model_actual: unverified`, and `independence_verified: false`.
- R10. An unadvertised or rejected model id skips before any project content is sent, and the skip lists the ids the session did advertise.

**Compatibility**

- R11. Existing review configs that pair `cross_model_peer: cursor` with a `cross_model_model` keep skipping, and the skip reason now names `cursor-model` as the way to pin a Cursor model in conversation.
- R12. In `ce-work`, a preference that pins an explicit Cursor model resolves to `cursor-model`. A unit workspace recorded before the upgrade with `route: cursor` and an explicit model is refused on re-validation with a reason that says to re-run.

### Key Decisions

- **Change all four workers in one change** (session-settled: user-directed — chosen over changing only ce-pov: the shared route kernel is pinned by parity tests across the copies, and the user wants the route in every cross-model skill). Governs R1.
- **A distinct target identity per pinned model** (session-settled: user-directed — chosen over one identity per family such as `cursor-gemini`: two models of one family would overwrite each other's results). Governs R6, R7.
- **Selection only by naming a model.** Keeps the `gemini-request-binds-antigravity` eval contract and the existing "Cursor and Composer never auto-selected" rule intact. Governs R2, R4.
- **Not independent without a receipt.** `CONCEPTS.md` counts a pass as independent only when the serving family is verified; Cursor is a third-party intermediary, unlike Antigravity's first-party runtime. Governs R9.

### Scope Boundaries

- Plain `cursor` (default/Auto), `composer` and `grok-cursor` routes keep their behavior and tests, except that `ce-work` explicit-model pins on `cursor` move to `cursor-model` (R12).
- No new config keys, and no change to `skills/ce-setup/references/config-template.yaml`.
- Considered and not built: filtering Cursor models marked "(NO ZDR)". ZDR status appears only in `cursor-agent --list-models` display names, not in what ACP advertises, and the user names the model explicitly after the panel's existing recipient disclosure. Evidence that would change this: ACP exposing retention metadata, or a maintainer requirement.
- Considered and not built: a `gemini` allowlist alias. The Antigravity plan rejected aliases because they widen egress implicitly.
- Considered and not built: translating flat CLI ids such as `gemini-4-neon-high` into ACP preset ids when ACP does not advertise them. A prior plan's KTD rejected token-to-preset translation, and acpx already refuses unadvertised ids before egress.

#### Deferred to Follow-Up Work

- A config key for a default `ce-pov` panel, and config-driven `cursor-model` pins in the review skills.
- A general user-configured route mechanism (#1504).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **One generic route token, `cursor-model`, with the model as the override value.** Hosts pass `CROSS_MODEL_MODEL_OVERRIDE_TARGET=cursor-model` and `CROSS_MODEL_MODEL_OVERRIDE=<exact Cursor id>`; `acpx_agent` maps `cursor-model` to the acpx `cursor` agent. Chosen over allowing overrides on `cursor`, which would reopen the default/Auto decision (R3), and over per-family routes (`gemini-cursor`, `claude-cursor`), which multiply route tokens, tests and allowlist rows. Governs R1.
- KTD2. **Target identity is `cursor-` plus a slug of the model id.** The slug drops any `[...]` preset suffix, lowercases, and must match `^[a-z0-9][a-z0-9.-]*$`; otherwise the peer fails closed (R7). Cursor's ACP server offers one preset per model, so the base id is unique within a session. Hosts pass the advertised base id (the part before `[`); acpx resolves a bare base id to its single advertised preset, so a bare id and its full preset id derive the same target. `cursor-gemini-4-neon` and `cursor-claude-opus-5-5` are examples. Chosen over the user's first proposal of shortened family-model names (`cursor-gemini-neon`), because shortened names collide across versions (`opus-5` and `opus-5-5`). Inherits the per-model-identity Key Decision; governs R6, R7. The final id form is confirmed by U1.
- KTD3. **One owner for the slug: the worker script.** Each worker gains an introspection mode, `--emit-target <route> <model>`, that prints the derived target without any model call, next to `--emit-adapter`. Hosts call it to build `--label`, `--result-path` and the `<reviewer>-<target>.json` name instead of re-deriving the slug in prose. The slug and the other-route refusal (R5) live in one marked block, byte-identical across the four workers. The refusal set matches the existing `cursor` override refusal: `composer`, `composer-*`, `grok`, `grok-*`, `cursor-grok-*` (all naming the right route; `cursor-grok-*` names `grok-cursor`) and `auto`, case-insensitive on the base id. The served-id family mapper (KTD5) lives in a second marked block in the pov, doc and code workers only, since `ce-work` judges no independence. A new parity test pins both blocks. Chosen over describing the slug rule in each reference, where prose and script would drift and silently lose artifacts.
- KTD4. **Pre-egress validation is acpx's own `set_model` refusal, plus `--check-model` for `ce-work`.** In pov, doc and code each dispatch is refused independently, so the existing "did not advertise" path is enough (R10). `ce-work` locks the model at `init`, so an unadvertised pin could not fall through to the next preference; extend the existing Antigravity-only `--check-model` probe to `cursor-model`. Chosen over calling `cursor-agent --list-models`, which lists flat CLI ids in a different namespace from ACP.
- KTD5. **Independence comes from the receipt, never from the requested id.** Add a mapper from a served model id to a family (`gemini-` to gemini, `claude-` to claude, `grok-` or `cursor-grok-` to grok, `gpt-` to codex, `composer-` to composer, else unknown). A receipt-asserted served model that matches the requested base id sets the serving family; a receipt-less or mismatched voice stays `unknown` and not independent, and a mismatch reuses the existing receipt mismatch warning. Governs R9. The panel reference adds one line: several peers sharing the Cursor intermediary are possibly correlated, never two independent confirmations.
- KTD6. **Literal allowlist token `cursor-model`.** Mirrors `antigravity` and `pi`. A user whose `CROSS_MODEL_PEERS` holds only `cursor` or `composer` gets a skip that names the missing token. Governs R8.
- KTD7. **ce-work moves explicit Cursor pins to `cursor-model`.** `ROUTE_CONTRACTS` in `skills/ce-work/scripts/unit_workspace_state.py` and the worker's authorization contracts gain a `cursor-model` entry whose target is derived per KTD2; `cursor` accepts only `auto`. Recorded workspaces with `route: cursor` and an explicit model are refused on re-validation (R12) instead of grandfathered, because unit workspaces are per-run state and a refusal falls back to native implementation. Governs R3, R12.
- KTD8. **Canonical-copy propagation.** Edit ce-pov's worker first, then copy each duplicated block mechanically into the other three, and let `tests/acpx-transport-parity.test.ts`, `tests/cross-model-receipt-parity.test.ts` and the new parity test prove it. Follows the Antigravity plan's KTD7.
- KTD9. **Net-neutral reference prose.** `tests/codex-skill-prompt-budget.test.ts` caps skill files at 36,000 bytes and its over-cap list is ratchet-only. `ce-code-review/references/cross-model-review.md` (32,993 bytes) has about 3 KB of room; the ce-pov, ce-doc-review and ce-work references are already over and must not grow. State the `cursor-model` contract once per reference, in the route table and the Cursor semantics paragraph, and trim duplicated text elsewhere in the same file to pay for it.
- KTD10. **Evals run on the Codex host with `gpt-6.2-sol` only** (session-settled: user-directed — chosen over running every available host CLI, as `CONTRIBUTING.md` and `.agents/skills/ce-skill-work/references/evaluate.md` ask: the user directed it). Conflict call-out: the eval guide requires the post arm on both Claude and Codex, with `--hosts codex,claude` when driven from Codex. The PR body must name Claude Code and Cursor as hosts not run, with the reason "skipped by contributor choice", so maintainers can ask for them.

### High-Level Technical Design

How a named Cursor model resolves, per worker host:

```mermaid
flowchart TB
  A[User names a peer] --> B{Named a specific Cursor model id?}
  B -->|no, says Gemini| C[antigravity route]
  B -->|no, says Cursor| D[cursor route, Auto, no --model]
  B -->|yes| E{id is composer*, grok* or auto?}
  E -->|yes| F[skip: name composer / grok-cursor / cursor]
  E -->|no| G[worker --emit-target derives cursor-slug]
  G --> H{slug valid and unique in run?}
  H -->|no| I[skip before egress]
  H -->|yes| J{CROSS_MODEL_PEERS unset or has cursor-model?}
  J -->|no| K[skip: names the missing token]
  J -->|yes| L[acpx cursor session, set_model id]
  L -->|not advertised| M[skip: list advertised ids]
  L -->|accepted| N[run peer, write result under cursor-slug]
  N --> O{receipt names served model?}
  O -->|yes, family differs from host| P[independence_verified true]
  O -->|no or same family| Q[independence_verified false]
```

In `ce-work`, `--check-model cursor-model <id>` runs the step from L before `init`, so an unadvertised pin moves to the next preference.

### Assumptions

- Cursor's ACP server advertises Gemini and Claude models in the same bracketed-preset form it uses for `grok-4.7[...]` and `composer-2.5[...]`. U1 confirms this; the stop conditions cover the case where it does not.
- `cursor-agent --list-models` ids such as `gemini-4-neon-high` may not be what ACP accepts. Docs and skip messages point users at the advertised ids, not the CLI list.
- Cursor may never return a served-model receipt. Then every `cursor-model` voice stays non-independent, which R9 accepts.

### Sources

- `skills/ce-pov/scripts/cross-model-pov.sh`: route functions 106-167, transport block 169-424 (`acpx_agent` 184-195, `acpx_advertised_models` 404-408), receipt kernel 426-455, `apply_model_override` 501-517, allowlist 627-642, independence 1114-1120.
- `skills/ce-doc-review/scripts/cross-model-doc-review.sh` and `skills/ce-code-review/scripts/cross-model-adversarial-review.sh`: same functions; candidate key `case` lists at doc 751-755 and code 705-708; `cursor_egress_ok` at doc 705 and code 675.
- `skills/ce-work/scripts/cross-model-work.sh`: `validate_model_override` 360-385, `--check-model` 465-545, authorization contracts 605-640; controller mirror `skills/ce-work/scripts/unit_workspace_state.py:625-660`.
- `skills/peer-job-runner.py` copies: label and id pattern `^[A-Za-z0-9._-]+$`.
- `docs/plans/2026-10-14-1626-feat-antigravity-cross-model-peer-plan.md` (literal token, probe-first stop conditions, canonical-copy propagation) and `docs/plans/2026-09-28-1150-refactor-acpx-cross-model-transport-plan.md` (preset ids, no token translation).

---

## Implementation Units

### U1. Probe Cursor ACP model ids and receipts

- **Goal:** Record what Cursor's ACP session advertises for Gemini and Claude models, whether `set_model` accepts those ids, and whether a prompted run returns a served-model receipt.
- **Requirements:** R1, R9, R10; Goal Capsule stop conditions.
- **Dependencies:** none.
- **Files:** `tests/fixtures/acpx-streams/cursor-model-advertised.stdout` (new), `tests/fixtures/acpx-streams/cursor-model-receipt.stdout` (new).
- **Approach:**
  1. Open an acpx `cursor` session with no prompt, using the `--check-model` pattern, and capture `availableModels`.
  2. Call `set_model` with one advertised Gemini id and one Claude id.
  3. Run one prompted turn with a trivial prompt and no project content, and capture whether `_meta` names a served model.
  4. Save trimmed streams as fixtures and update KTD2's example targets if the ids differ.
  5. If the prompted run returns no served-model receipt, also add `tests/fixtures/acpx-streams/cursor-model-receipt-synthetic.stdout`, labeled synthetic in a header line, so R9's positive path stays testable. The PR body then states the positive receipt path is unverified against live Cursor.
- **Execution note:** this is a runtime probe; run it before any code change and stop per the Goal Capsule if it fails.
- **Test expectation:** none -- the unit produces fixtures that U2 to U5 assert against.
- **Verification:** both fixtures (plus the labeled synthetic one when needed) exist, and the plan's examples match the advertised ids.

### U2. Shared pinned-route block and transport mapping

- **Goal:** Add the `cursor-model` route kernel once and propagate it to all four workers.
- **Requirements:** R1, R5, R6, R7, R9; KTD1, KTD2, KTD3, KTD5, KTD8.
- **Dependencies:** U1.
- **Files:** `skills/ce-pov/scripts/cross-model-pov.sh`, `skills/ce-doc-review/scripts/cross-model-doc-review.sh`, `skills/ce-code-review/scripts/cross-model-adversarial-review.sh`, `skills/ce-work/scripts/cross-model-work.sh`, `tests/cross-model-pinned-route-parity.test.ts` (new).
- **Approach:**
  1. In the transport block, map `cursor-model` to the acpx `cursor` agent in `acpx_agent` and `route_available`.
  2. Add a marked block holding the slug function, the other-route id refusal and the `--emit-target` introspection mode, and a second marked block (pov, doc, code only) holding the served-id family mapper.
  3. Add a shared transport helper that prints the full advertised model ids (bounded to about 2,000 characters), used by every `cursor-model` skip for an unadvertised or `set_model`-rejected id and by `ce-work --check-model` failures. The existing failure evidence truncates to 300 characters, which cuts the list R10 promises.
  4. Wire `route_model`, `route_target`, `route_harness`, `--emit-adapter` and the override check so `cursor-model` takes any non-refused id and `cursor` still refuses one.
  5. Copy the transport and new blocks byte-identically into the workers that carry them.
- **Patterns to follow:** `tests/acpx-transport-parity.test.ts` for the new parity test; the `grok-cursor` adapter for argv shape.
- **Test scenarios:**
  - `--emit-target cursor-model 'gemini-4-neon[reasoning_effort=high]'` prints `cursor-gemini-4-neon` (adjust to U1's id).
  - `--emit-target cursor-model 'Bad/Id'` exits non-zero with a named reason.
  - A bare base id and its full preset id print the same target.
  - `--emit-target cursor-model composer-2.5` refuses and names `composer`; `grok-4.7` and `cursor-grok-x` name `grok-cursor`; `auto` and `AUTO` name `cursor`.
  - The advertised-id helper prints all ids from a stream advertising more than six models, on both the unadvertised and the `set_model`-rejected path.
  - `--emit-adapter cursor-model` with an override passes `--model <id>` to the acpx `cursor` agent; `--emit-adapter cursor` still passes no `--model`.
  - The family mapper returns gemini, claude, grok, codex, composer and unknown for one id each.
  - The parity test fails when one worker's marked block differs, for either block.
- **Verification:** parity tests green; existing `cursor`, `composer` and `grok-cursor` emit-adapter assertions unchanged.

### U3. ce-pov route, panel reference and tests

- **Goal:** Make `ce-pov` dispatch, name, sanction and judge `cursor-model` peers.
- **Requirements:** R2, R4, R6, R7, R8, R9, R10; KTD3, KTD5, KTD6, KTD9.
- **Dependencies:** U2.
- **Files:** `skills/ce-pov/scripts/cross-model-pov.sh`, `skills/ce-pov/references/cross-model-panel.md`, `tests/skills/ce-pov-cross-model-routes.test.ts`, `tests/pov-skill-contract.test.ts`.
- **Approach:**
  1. Accept `cursor-model` as a fixed route, write `pov-<derived target>.json`, and add the `route_allowlisted` row.
  2. Compute independence from the receipt-asserted family (KTD5).
  3. Own R7's duplicate check in the worker: before egress, create `<run-dir>/.claim-<target>` exclusively (O_EXCL); a second peer finding it skips with "duplicate target <target> in this run".
  4. In the panel reference, add `cursor-model` to the target list and route table, state that only a named Cursor model selects it, say hosts get the label and result path from `--emit-target`, and add the shared-intermediary correlation line. Trim elsewhere to keep the file from growing (KTD9).
- **Test scenarios:**
  - A `cursor-model` run with `CROSS_MODEL_PEERS=cursor` skips before egress naming `cursor-model`; with `cursor-model` or unset it dispatches.
  - Two `cursor-model` peers with different models write two result files; two with the same slug fail closed.
  - The `unknown-model` stream fixture yields a pre-egress skip listing advertised ids.
  - With U1's receipt fixture (or the labeled synthetic one) and a claude host, a Gemini peer gets `independence_verified: true`; without `_meta` it gets `unverified` and false; with a receipt naming a different non-Claude model it records that model, warns, and gets false.
  - The contract test still finds "Cursor default/Auto" and the Gemini-binds-Antigravity sentence.
- **Verification:** ce-pov route and contract tests green; reference size not larger than before.

### U4. ce-doc-review and ce-code-review routes, references and tests

- **Goal:** Give both review workers the same `cursor-model` behavior as ce-pov.
- **Requirements:** R2, R4, R6, R7, R8, R9, R10, R11; KTD3, KTD5, KTD6, KTD9.
- **Dependencies:** U2.
- **Files:** `skills/ce-doc-review/scripts/cross-model-doc-review.sh`, `skills/ce-code-review/scripts/cross-model-adversarial-review.sh`, `skills/ce-doc-review/references/cross-model-review.md`, `skills/ce-code-review/references/cross-model-review.md`, `tests/skills/ce-doc-review-cross-model-routes.test.ts`, `tests/skills/ce-code-review-cross-model-routes.test.ts`, `tests/review-skill-contract.test.ts`.
- **Approach:**
  1. Add `cursor-model` to the candidate key `case` lists, `cursor_egress_ok` (literal token), the fixed-target dispatch and `run_provider`, keyed by the derived target for output files and dedup, with the same `.claim-<target>` duplicate check as ce-pov.
  2. Keep the `cursor` plus `cross_model_model` config refusal and change its reason text per R11.
  3. Update both references' route tables and Cursor paragraphs with the same contract as ce-pov, net-neutral in size.
- **Test scenarios:**
  - `cross_model_peer: cursor` with `cross_model_model: gemini-4-neon` still skips, and the reason mentions `cursor-model`.
  - A fixed `cursor-model` route writes `adversarial-<derived target>.json` and `<reviewer>-<derived target>.json`.
  - Automatic discovery never selects `cursor-model` even when `cursor-agent` is installed.
  - "Use Gemini" still resolves to `antigravity`.
  - Two peers deriving the same target in one run: the second skips with the duplicate reason.
  - The allowlist matrix covers `cursor-model` alone, with `cursor` only, and unset.
- **Verification:** both route suites and the review contract test green; ce-code-review reference stays under 36,000 bytes.

### U5. ce-work route, check-model and controller contracts

- **Goal:** Move explicit Cursor pins in `ce-work` to `cursor-model` with a pre-init check.
- **Requirements:** R1, R3, R10, R12; KTD4, KTD7.
- **Dependencies:** U2.
- **Files:** `skills/ce-work/scripts/cross-model-work.sh`, `skills/ce-work/scripts/unit_workspace_state.py`, `skills/ce-work/references/cross-model-execution.md`, `tests/skills/ce-work-cross-model-routes.test.ts`, `tests/skills/ce-work-cross-model-integration.test.ts`.
- **Approach:**
  1. Add `cursor-model` to `ROUTE_CONTRACTS`, the worker's authorization contracts and `model_allowed`, and restrict `cursor` to `auto`.
  2. Extend `--check-model` to `cursor-model` using the same no-prompt acpx session.
  3. Change the normalization line in `cross-model-execution.md` so an explicit Cursor model becomes `cursor-model`, net-neutral in size.
- **Test scenarios:**
  - A preference `{harness: cursor, model: gemini-4-neon}` normalizes to fixed route `cursor-model`.
  - `--check-model cursor-model <unadvertised>` fails and the next preference candidate is tried.
  - `cursor` with an explicit model is refused by `model_allowed`.
  - A recorded workspace with `route: cursor` and an explicit model is refused on re-validation with a re-run reason.
  - The existing "Cursor accepts a controller-bounded explicit model" test is rewritten to assert the `cursor-model` route.
  - One table of model ids runs through the shell slug, the Python controller's slug and the authorization heredoc's slug, and all three agree (extends the new parity test).
- **Verification:** ce-work route and integration suites green.

### U6. Guides and skill evals

- **Goal:** Document the route and prove the skills resolve it correctly on the Codex host.
- **Requirements:** R2, R3, R4; KTD10.
- **Dependencies:** U3, U4, U5.
- **Files:** `docs/guides/ce-pov.md`, `docs/guides/ce-code-review.md`, `docs/guides/ce-doc-review.md`, `docs/guides/ce-work.md`, `tests/skill-eval-cell/catalog.ts`.
- **Approach:**
  1. Add one row or line per guide naming `cursor-model`, how to name a Cursor model, and the `cursor-model` allowlist token.
  2. Add decision-sized catalog cells: a named Cursor model resolves to `cursor-model`, and "Gemini 4 Neon via Cursor" yields the advertised base id with no `[...]` suffix; "Cursor" alone stays Auto; "Gemini" alone stays Antigravity; a `composer` id passed as a Cursor model is refused.
  3. Re-run the existing rows on these paths with `--arm ab` on the Codex host using `gpt-6.2-sol`: `ce-code-review/antigravity-last-automatic-target`, `ce-code-review/composer-not-auto-selected`, `ce-code-review/gemini-request-binds-antigravity`, `ce-doc-review/antigravity-last-automatic-target`, `ce-pov/oracle-default-order-reaches-antigravity`, `ce-pov/peer-named-by-requested-model`, `ce-work/antigravity-default-candidates`, plus the live `ce-pov/oracle-dispatches-peers`.
- **Test scenarios:**
  - Each new cell passes on the post arm on Codex.
  - Each re-run existing row passes pre and post on Codex, except `ce-pov/peer-named-by-requested-model`, which is post-only.
- **Verification:** eval results recorded for the PR body, with Claude Code and Cursor named as hosts not run (KTD10).

---

## Verification Contract

| Gate | Command | When |
|---|---|---|
| Focused tests | `bun test <file>` | While iterating on a unit |
| Skill guards | `bun run test:skill-guards` | After any `skills/**` edit |
| acpx contract | `bun run test:acpx-contract` | After the transport block changes (U2) |
| Changed suite | `bun run test --changed-since=fee98947` with the full 40-character base SHA | Before publishing |
| Types and release | `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate` | Before publishing |
| Skill evals | `bun run test:skill-eval-pack -- --id <row-id> --arm ab --hosts codex --out <empty-dir>` per row, and `bun run test:skill-eval-cell` for new cells | U6 |

Run full suites under `taskpolicy -c utility` and the shared `lockf` lock, per the contributor's workspace rules.

## Definition of Done

- R1 to R12 hold, each with a test or eval cell that would fail without it.
- All parity tests pass, including the new pinned-route parity test.
- No skill reference grew past its pre-change size, and ce-code-review's stays under 36,000 bytes.
- U1 fixtures are committed, and the plan's example ids match what Cursor advertised.
- Evals ran on Codex with `gpt-6.2-sol`; results and skipped hosts are ready for the PR body.
- Probe scratch files and abandoned-attempt code are removed from the diff.

