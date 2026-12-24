---
title: "Running Google Antigravity's ACP runtime as a cross-model peer: isolation, sign-in, and model selection"
date: 2026-12-07
category: integration-issues
module: "cross-model peer workers (skills/*/scripts/cross-model-*.sh)"
problem_type: integration_issue
component: tooling
symptoms:
  - "session/new fails with 'Authentication required' although the user is signed in to Antigravity"
  - "an Antigravity peer run never opens a session and sits until the 480s idle cap when no Google login is usable"
  - "`acpx antigravity sessions new` never returns when HOME points at a scratch directory"
  - "a ce-work unit on Antigravity stalls until timeout with mode=default and --approve-all"
  - "a signed-in user's Antigravity peer opens no session within 60s and reports a Google sign-in wait"
root_cause: wrong_api
resolution_type: code_fix
severity: medium
retire_when: "Antigravity CLI (`agy acp`, 1.5.23 at writing), legacy `agy_acp_server.par`, or the pinned acpx changes how it resolves settings, sign-in, config options, or advertised models; re-run the live probes in the body against the new version."
tags:
  - "antigravity"
  - "acpx"
  - "cross-model"
  - "peer-delegation"
  - "gemini"
  - "gemini-home"
---

# Running Google Antigravity's ACP runtime as a cross-model peer: isolation, sign-in, and model selection

## Problem

The `antigravity` peer route prefers the `agy` CLI's built-in `agy acp` server (`acpx --agent <wrapper> exec`) and falls back to the standalone `agy_acp_server.par` archive (`acpx antigravity exec`) only when `agy` is absent. Both backends differ from each other and from the other peer CLIs: a misconfigured launch either rejects `--uid=` / `--config-option` flags, leaks the user's own Gemini setup into the peer, hangs on a sign-in it can never complete, omits served-model receipts, or stalls in a mode that never writes.

## Symptoms

- `session/new` returns JSON-RPC error "Authentication required" even when the user is signed in, because no `auth.type` is selected.
- With no usable login, the runtime never answers `session/new`; the run produces no output until the idle cap reaps it.
- `acpx antigravity sessions new` never returns under a scratch `HOME`.
- `ce-work` writes stall until timeout in `mode=default`.

## What Didn't Work

- **`agy` CLI `-p` mode directly.** `agy -p` takes the prompt as its own value (so `-p --output-format …` swallows the next flag and stdin is rejected), argv caps the prompt at 128 KiB on Linux, `--mode plan` is silently disabled by `--disable-slash-commands`, and the CLI's JSON output carries no model field. Driving `agy acp` over ACP through `acpx` keeps protocol parity while avoiding those `-p` limitations.
- **Standalone `agy_acp_server.par` alone.** Modern `agy` 1.5.x installs embed `agy acp` directly without installing `agy_acp_server.par` or `localharness_external`, and standalone `agy_acp_server.par` emits no `agent_thought_chunk` liveness updates and hits a ~300s proxy read timeout (502) on slow `gemini-4-neon` turns (#2115).
- **Sharing `agy_acp_server.par` flags with `agy acp`.** Live probing against `agy 1.5.23` showed `agy acp` takes `--gemini-dir <dir>` rather than `GEMINI_HOME` alone, rejects Linux `acpx` `--uid=...` flags, silently ignores `thinking_level` (expects `thought_level`), and rejects `mode=auto_edit` with `-32602 Unknown mode: auto_edit` (expects `mode=accept-edits`).
- **Gemini CLI as the Gemini peer.** Its personal Google sign-in is refused server-side with `UNSUPPORTED_CLIENT` ("migrate to the Antigravity suite", google-gemini/gemini-cli#28846), so most users could not use it.
- **A scratch `HOME` for full isolation.** It isolated the peer for `exec` once, but it also moves npm's cache (npx re-fetches acpx every run), and `acpx antigravity sessions new` never opened a session under it. Isolation turned out to need only `GEMINI_HOME`.
- **Relying on the shared idle cap for sign-in failures.** An unauthenticated runtime with `oauth-personal` selected waits for a browser OAuth callback indefinitely, so the run burned the full 480s idle cap (8 minutes) and the skip reason named idleness, not sign-in.
- **`mode=default` for ce-work writes.** With `--approve-all` the runtime issued shell probes and never wrote before the timeout; `mode=auto_edit` created and edited files.

## Solution

All in the byte-identical acpx transport block shared by the four worker scripts, plus per-worker route cases:

- **Native `agy acp` primary wrapper (`acpx_agy_wrapper`) with `agy_acp_server.par` fallback (`acpx_antigravity_legacy`)**: when `agy` is on `PATH`, the transport writes a mode `0700` POSIX shell wrapper in private scratch that strips `--uid=*` arguments and runs `exec <agy> acp --gemini-dir <private-home> --process-per-session …`. The three read-only peer routes also pass `--include-default-customizations=false`; implementation sessions keep their normal customization policy. The wrapper forwards remaining arguments unchanged, invoked via `acpx --agent <wrapper> exec`. When `agy` is absent and `agy_acp_server.par` is installed, it keeps `acpx antigravity exec`, `ANTIGRAVITY_HARNESS_PATH`, `thinking_level`, and `mode=auto_edit`.
- **Private `GEMINI_HOME` per run** that selects the personal login: `acpx_antigravity_home` creates `$home/antigravity-acp/settings.json` (`oauth-personal`), copies `antigravity-acp/acp_token.json` for legacy fallback, and copies `antigravity-cli/antigravity-oauth-token` (note: extensionless filename) and `antigravity-cli/cache/acp-auth-state.json` at mode `0600` (never symlinked, so concurrent token refreshes cannot clobber the user's home). Real `HOME` stays intact so npm's cache and the macOS keychain login keep working.
- **Strip Google credential variables** with `env -u` before the first assignment, so an ambient API key or cloud project never bills instead of the subscription (the `antigravity)` case of the transport's `env -u` list in `cross-model-adversarial-review.sh`).
- **Session-start check**: `acpx_session_state` reports `starting | pending | open`; a session still `pending` after `ACPX_SESSION_START_SECS` (default 60s, overridable with `CROSS_MODEL_SESSION_START_SECS`) is reaped and reported as a pre-egress sign-in skip, since nothing has been sent.
- **Model choice before egress (`acpx_antigravity_fallback_model`)**: request `M_ANTIGRAVITY` (`gemini-4-argon`); when acpx ends before the prompt with "did not advertise that model. Available models: …", fall back once inside the original deadline to `M_ANTIGRAVITY_FALLBACK` (`gemini-3.8-flash`) if advertised, or otherwise to the account's highest-tier advertised non-orchestrator `gemini-*` model (`gemini-4-neon` -> `gemini-4-carbon` -> `gemini-4-hydrogen`). A configured model is exact.
- **Served-model receipt (`acpx_served_models`)**: native `agy acp` emits no `_meta`, so when `_meta` is empty on `antigravity`, read the last `configOptions[id=model].currentValue` and `result.usage.totalTokens` on the `stopReason` prompt result.
- **ce-work & effort**: pass `mode=accept-edits` and `thought_level=<effort>` on native `agy acp` (keeping `mode=auto_edit` and `thinking_level=<effort>` on legacy `agy_acp_server.par`), and run `--check-model` through `--agent "$AGY_WRAPPER" sessions new` when using native `agy`.

## Why This Works

- The runtime resolves skills and settings from `GEMINI_HOME` (plus the working directory's `.agents/skills` and `.gemini/skills`), not from `HOME`. In a live probe with the real `HOME` and a private `GEMINI_HOME`, the peer listed only the private skill directories, and nothing was read from or written to the user's `~/.gemini` config. Conversations and transcripts land in the runtime's `antigravity-acp` folder inside `GEMINI_HOME`, so deleting the scratch deletes them.
- The runtime stores its login in one of two places. On macOS with a working default keychain it uses the keychain (service `gemini`, account `antigravity-acp`), which does not depend on `GEMINI_HOME`. Otherwise it uses the file `<GEMINI_HOME>/antigravity-acp/acp_token.json`: always on Linux, when `AGY_ACP_FORCE_FILE_STORAGE=1` is set, or when the keychain probe fails. The runtime's `_default_token_path` docstring says it performs no migration from other locations. So a private home must be given a copy of the file login, or a file-backed user stalls on a browser sign-in (#1879). The original version of this doc claimed the runtime copied the token in by itself. That was wrong, and the probe that seemed to confirm it ran on a keychain login.
- The copy is not written back. A refreshed access token is dropped with the scratch, which costs one refresh per run against the long-lived refresh token. Writing back could race concurrent peers or overwrite a newer sign-in.
- The `agy` CLI keeps its own token under `~/.gemini/antigravity-cli/`, and the runtime does not read it. To sign the runtime in, put `{"auth":{"type":"oauth-personal"}}` in `~/.gemini/antigravity-acp/settings.json` and run `npx acpx@<pin> antigravity exec` once in a terminal.
- Without `auth.type`, `session/new` refuses with "Authentication required" before trying any login.
- acpx validates `--model` against the session's advertised bare ids (`configOptions[id=model]`, e.g. `gemini-3.8-flash`; `models.availableModels` lists tier-suffixed ids that `--model` does not accept) and fails before `session/prompt`. That makes the Argon-to-Flash walk free of egress. The advertised list is account-dependent and differs from `agy models`.
- acpx always records sessions under `$HOME/.acpx` (no override variable), and under a scratch `HOME` the runtime never opened the session, so the no-prompt model check has to run with the real `HOME` and clean up its own record.

## Prevention

- Re-probe live when the acpx pin or the runtime version changes: auth with a private `GEMINI_HOME` on both credential backends (force the file one with `AGY_ACP_FORCE_FILE_STORAGE=1`; a keychain login hides a missing file token), the unadvertised-model message (the fallback keys on "did not advertise"), the write mode, and that nothing new appears under `~/.gemini` beyond the runtime's own binary cache (`~/.gemini/antigravity/bin`).
- Keep the route tests that pin the isolated environment: `tests/skills/ce-code-review-cross-model-routes.test.ts` (the `antigravity route` block) asserts `GEMINI_HOME` with `oauth-personal`, stripped `GEMINI_API_KEY`/`GOOGLE_CLOUD_PROJECT`, the fallback, and the sign-in stall skip.
- Treat a long session start as sign-in until proven otherwise, but expect false positives on a cold npx cache or a saturated machine: the 60s window counts from launch.

## Related Issues

- GitHub issue #1798 (add Antigravity as a cross-model peer).
- GitHub issue #1879 (file-backed logins never reached the private `GEMINI_HOME`).
- [Headless output buffering and progress detection](../skill-design/cli-output-buffering-for-progress-detection.md): the shared idle cap the session-start check sits in front of.
- [Requested vs verified model identity](../skill-design/requested-vs-verified-model-identity.md): the route reports no served model, so receipts record `unverified`.
- [Verify a new target platform's format against the CLI binary](../conventions/antigravity-target-empirical-format-verification.md): the converter target for Antigravity, a separate surface with the same verify-live lesson.
