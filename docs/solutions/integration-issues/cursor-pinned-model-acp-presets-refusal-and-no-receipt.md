---
title: "Pinning a Cursor model through acpx: advertised presets, refusal parsing, and no served-model receipt"
date: 2026-12-01
category: integration-issues
module: "cross-model peer workers (skills/*/scripts/cross-model-*.sh)"
problem_type: integration_issue
component: tooling
symptoms:
  - "an unadvertised `--model` on the acpx cursor agent produces no availableModels stream, so the skip reason lists no advertised models"
  - "a pinned Cursor peer never records a served model, so it can never count as an independent voice"
  - "Cursor advertises preset ids such as `gemini-4-neon[context=300k,reasoning_effort=high]` that do not match the bare id a user names"
root_cause: wrong_api
resolution_type: code_fix
severity: medium
retire_when: "Cursor's ACP server (cursor-agent 2026.11.30 at writing) starts reporting a served model in the prompt result's _meta, or the pinned acpx (0.22.0) changes how it reports an unadvertised --model; re-run the U1 probes described in the body against the new versions."
tags:
  - "cursor"
  - "cursor-model"
  - "acpx"
  - "cross-model"
  - "peer-delegation"
  - "model-identity"
  - "receipt"
---

# Pinning a Cursor model through acpx: advertised presets, refusal parsing, and no served-model receipt

## Problem

The `cursor-model` route runs an explicitly named Cursor model (for example `gemini-4-neon`) through acpx's built-in `cursor` agent in all four cross-model workers. Three assumptions carried over from the Codex, Claude and Antigravity routes were wrong for Cursor, and a live probe was needed to find out.

## Symptoms

- An unadvertised `--model` gave no `result.models.availableModels` stream to read, so the "skip and list the advertised ids" requirement had nothing to list.
- Cursor's prompt result carried no served-model field in `_meta`, so a live voice could never satisfy "receipt matches the requested model".
- The ids Cursor advertises carry a bracketed parameter suffix, so a naive match between the user's id and the advertised list failed.

## What Didn't Work

- Reading `.result.models.availableModels[].modelId` for the advertised list, as the other routes do. For an unadvertised id acpx refuses before `session/prompt` and prints one JSON-RPC error line instead (`tests/fixtures/acpx-streams/cursor-model-advertised.stdout`): `{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"Cannot apply --model \"not-a-model\": the ACP agent did not advertise that model. Available models: auto-smart[optimize_for=balanced], grok-4.7[...], ..."}}`.
- Expecting a served-model receipt like Codex or Claude report. The live end-turn stream (`tests/fixtures/acpx-streams/cursor-model-end-turn.stdout`) has no model in `_meta`.
- Passing the advertised preset id (with `[...]`) as `--model`. acpx resolves a bare base id itself through `session/set_config_option`, so the route sends only the base id.

## Solution

- **Advertised list.** `acpx_advertised_models` (in each `skills/*/scripts/cross-model-*.sh`) takes a route argument. For `cursor-model` it also captures the text after `Available models:` in `.error.message`, strips each `[...]` suffix, de-duplicates, and caps the joined list at 2000 characters (300 for other routes). The skip happens before any project content is sent, because acpx refuses before `session/prompt`.
- **Base id and identity.** `cursor_model_base_id` keeps the text before `[`. `cursor_model_target` lowercases that base id into the target `cursor-<base id>`, refusing ids that belong to other routes (`composer`/`composer-*`, `grok`/`grok-*`, `cursor-grok-*`, `auto`/`auto-*`) or contain characters outside `[a-zA-Z0-9.-]`.
- **Receipts.** In the ce-pov, ce-doc-review and ce-code-review workers, `cursor_model_serving_family` returns a family only when the served base id equals the requested base id; otherwise `unknown`. Because live Cursor sends no served model, every live `cursor-model` voice in those workers records `model_actual: unverified` and `independence_verified: false`; ce-work has no independence field and records `model_actual` and `model_receipt_status` as `unverified`. The positive path is exercised only by the synthetic fixture `tests/fixtures/acpx-streams/cursor-model-receipt-synthetic.stdout`, whose header marks it as not captured live.

## Why This Works

acpx validates `--model` against what the ACP session advertises before it sends any prompt, so refusal is egress-free and its error message is the only carrier of the advertised list. Cursor's advertised ids are presets (`<base>[params]`) and acpx maps a bare base id onto one of them through `session/set_config_option`, so the base id is the stable identity for both dispatch and the target name. Independence needs evidence of the serving model; with no receipt from Cursor, the requested model is not that evidence, so the route stays unverified rather than claiming a family from the request.

## Prevention

- Before adding an ACP route, probe it live for three things and save each as an acpx stream fixture: the refusal shape for an unadvertised model, the advertised id format, and whether the prompt result reports a served model.
- Never infer a served model or serving family from the requested id or the intermediary's brand. Treat "no receipt" as `unverified`.
- When a receipt path exists only as a synthetic fixture, say so in the PR and in the route's reference, so nobody reads the passing test as live verification.
- Re-run the probes when the acpx pin (`ACPX_VERSION` in the workers) or cursor-agent changes; see `retire_when`.

## Related

- `docs/solutions/architecture-patterns/acpx-cross-model-transport-and-acp-adapters.md`: the shared transport this route plugs into.
- `docs/solutions/integration-issues/antigravity-acp-runtime-as-cross-model-peer.md`: the bare-id versus tier-suffixed advertised-list split, seen first on Antigravity.
- `docs/solutions/integration-issues/codex-acp-refuses-editorial-model-and-effort-per-account.md`: pre-egress model refusal; user-named models stay exact.
- `docs/solutions/skill-design/requested-vs-verified-model-identity.md`: why a request is not a receipt.

## Allowlist and retry boundaries

For a user-named pin, an unset `CROSS_MODEL_PEERS` leaves the explicitly chosen
route eligible; a set value requires the literal `cursor-model` token, even
when the value is empty. The three panel/review workers share that predicate.
The existing Cursor and Composer routes and ce-work's separate authorization
are unchanged.

A claim protects a result directory, not a process lifetime. A worker cannot
tell whether another job still owns that directory or may publish to it.
A confirmed, recoverable dispatch crash with no usable artifact can be retried
by the host in a separate private output directory. The original claim stays
in place, and only one result per target and lens is folded in.
