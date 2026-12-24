#!/usr/bin/env bash
# cross-model-doc-review.sh
#
# Runs ONE ce-doc-review judgment persona through ONE or more DIFFERENT model
# PROVIDERS than the host (the "peer(s)") in separate, read-only, least-privilege
# processes, and writes each peer's findings as JSON into the run dir. Each peer
# gets the same canonical persona brief the in-process reviewer uses
# (references/personas/<persona-file>.md) so it is genuinely "that persona, on a
# different model." One invocation per persona is required because each lens
# carries its own persona brief and produces its own <lens>-<provider>.json
# return that folds in and fingerprints against its in-process twin.
#
# Independence is by PROVIDER, not CLI brand. A provider is reached by a ROUTE:
# its dedicated CLI or cursor-agent. A named Cursor model needs a receipt to
# attest its serving family.
# Every route runs through acpx (the Agent Client Protocol client). All
# activated lenses run on ONE model per provider at high reasoning, except codex
# and native grok on extra-high; Cursor's grok preset is high and composer's
# fast tier is its ceiling (accepted exceptions).
#
# Usage:
#   cross-model-doc-review.sh <host-serving-family> <candidates> <reviewer-name> \
#                             <document-path> <document-type> <origin> <run-dir>
#
#   <host-serving-family>
#                   the peer-key of the host's OWN serving family, attested by
#                   the calling skill (it knows its harness). A peer-key, never
#                   a provider name: openai->codex, anthropic->claude,
#                   xai->grok, cursor/composer->composer, google->gemini.
#                   Excluded from selection when attested. `unknown` is allowed,
#                   but any returned review remains non-independent and cannot
#                   promote agreement.
#   <candidates>    comma-separated ordered provider keys to consider, e.g.
#                   "codex,claude,grok,antigravity". The skill front-loads any
#                   resolved preference (conversation > CE config cascade >
#                   project-instructions-in-context); the script excludes the
#                   host, applies the CROSS_MODEL_PEERS allowlist, and walks this
#                   order picking the first available provider(s) up to
#                   CROSS_MODEL_MAX_PEERS. For fixed cursor-model, pass the
#                   target from --emit-target cursor-model <model>.
#   <reviewer-name> one of the three trio lenses: security-lens | adversarial |
#                   product-lens. The SHORT name the in-process persona emits; it
#                   forces the fold-in reviewer field to <reviewer-name>-<provider>
#                   so cross-persona agreement in synthesis matches the in-process
#                   twin. The persona-brief filename is DERIVED from it (not a
#                   caller argument) so a caller cannot point the brief read at an
#                   arbitrary path.
#   <document-path> the document under review (embedded into the peer prompt)
#   <document-type> requirements | plan | unified-requirements | unified-plan
#   <origin>        the Origin context slot (a path, product_contract_source:<v>,
#                   or the literal token none)
#   <run-dir>       an existing dir; output -> <run-dir>/<reviewer-name>-<provider>.json
#
# Test/introspection mode (no model call, no side effects):
#   cross-model-doc-review.sh --emit-target <route> <model>
#   cross-model-doc-review.sh --emit-adapter <route>
#     prints the exact argv the given route would run (route in:
#     codex | claude | grok-cli | grok-cursor | cursor | cursor-model | composer |
#     opencode | antigravity | pi).
#     Both this mode and the live run build their argv from adapter_argv(), so
#     the route-safety test asserts on the same command string the peer runs.
#
# Self-locates its sibling reference files via BASH_SOURCE (NOT the CWD, which is
# the user's project on every host). The agent passes the values above.
#
# NON-BLOCKING BY DESIGN: every failure logs to stderr and exits 0 without an
# output file. The cross-model pass is additive and must never fail the review;
# the caller detects success purely by the presence of the output file(s).
#
# DATA-EGRESS NOTE: this embeds the full document content into an external model
# CLI prompt, so document content is transmitted to each peer provider. The log
# lines below record every send so the egress is auditable even in headless mode.

set -uo pipefail

# Survive SIGHUP when the orchestrator backgrounds this script and the parent
# shell exits (common on Cursor/Codex Bash tools). Without this, a detached
# peer process group can keep running while this script dies
# before normalize — leaving fold-in files with a bare `reviewer` field.
trap '' HUP

# Filled while a peer process group is live; TERM/INT handler (installed after
# reap() is defined) reaps it so an orchestrator kill cannot leave orphans.
ACTIVE_PEER_PID=""
PEER_ROUTE=""
SESSION_STALLED=false
PY_BIN=""

log()  { printf '[cross-model-doc] %s\n' "$*" >&2; }
skip() { log "$*"; exit 0; }   # non-blocking: announce reason, exit clean, no output

TRANSIENT_RETRY_DELAY_SECS="${CROSS_MODEL_TRANSIENT_RETRY_DELAY_SECS:-5}"
case "$TRANSIENT_RETRY_DELAY_SECS" in ''|*[!0-9]*) skip "transient retry delay must be an integer from 0 to 60; skipping" ;; esac
[ "$TRANSIENT_RETRY_DELAY_SECS" -le 60 ] || skip "transient retry delay must be an integer from 0 to 60; skipping"

# --- model + reasoning per provider ----------------------------------------
# ONE model per provider at high reasoning, except codex and native grok on
# extra-high. Concrete IDs are the CURRENT instance of the tier principle and
# the single maintenance point when model families change.
# A checkout may override the model (CROSS_MODEL_MODEL_OVERRIDE_TARGET +
# CROSS_MODEL_MODEL_OVERRIDE, same target/family only) and the reasoning effort
# (CROSS_MODEL_EFFORT_OVERRIDE, validated per route); both fail closed.
M_CODEX="gpt-6.1-terra"        # codex     (reasoning_effort=high)
# Codex offers only the models and effort levels the signed-in account lists.
M_CODEX_FALLBACK="gpt-6.1-sol"
CODEX_MODEL=""
CODEX_EFFORT_DROPPED=""
M_CLAUDE="claude-opus-5-6"     # claude    (effort=high)
# Claude offers only the models the signed-in account and CLI list. An account
# without Opus 5.6 falls back once to Opus 5.5 before any prompt is sent.
M_CLAUDE_FALLBACK="claude-opus-5-5"
CLAUDE_MODEL=""
M_GROK="grok-4.7"              # grok CLI  (reasoning_effort=xhigh)
# Cursor's ACP server offers one preset per model and rejects effort variants,
# so grok-cursor runs at high/fast and composer at its fast tier.
M_GROK_CURSOR="grok-4.7[context=256k,reasoning_effort=high,fast=true]"
M_COMPOSER="composer-2.5[fast=true]"
# Antigravity offers only the models the account is entitled to. Argon is
# preferred; an account without it falls back once to Flash before any prompt.
M_ANTIGRAVITY="gemini-4-argon"            # antigravity (thinking_level=high)
M_ANTIGRAVITY_FALLBACK="gemini-3.8-flash"
ANTIGRAVITY_MODEL=""   # set by the fallback; empty requests M_ANTIGRAVITY

route_effort() {   # <route> -> requested effort: the override where the route takes one, else editorial
  [ "$1" = codex ] && [ -n "$CODEX_EFFORT_DROPPED" ] && { printf 'unverified'; return 0; }
  if [ -n "${CROSS_MODEL_EFFORT_OVERRIDE:-}" ]; then
    case "$1" in
      codex|claude|grok-cli|antigravity|opencode) printf '%s' "$CROSS_MODEL_EFFORT_OVERRIDE"; return 0 ;;
    esac
  fi
  case "$1" in
    grok-cli) printf 'xhigh' ;;
    codex|claude|antigravity) printf 'high' ;;
    grok-cursor) printf 'model-implied-high' ;;
    composer) printf 'fast' ;;
    cursor|cursor-model|opencode|pi) printf 'unverified' ;;
  esac
}

route_model() {   # <route> -> the M_* constant that route requests
  local target
  if [ "$1" = cursor-model ]; then
    validate_cursor_model_override "${CROSS_MODEL_MODEL_OVERRIDE:-}" "${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" || return 1
    cursor_model_base_id "$CROSS_MODEL_MODEL_OVERRIDE"
    return
  fi
  target="$(route_target "$1")"
  if [ -n "${CROSS_MODEL_MODEL_OVERRIDE:-}" ] &&
     [ "${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" = "$target" ] &&
     [ "$target" != "cursor" ]; then
    printf '%s' "$CROSS_MODEL_MODEL_OVERRIDE"
    return 0
  fi
  case "$1" in
    codex)       printf '%s' "${CODEX_MODEL:-$M_CODEX}" ;;
    claude)      printf '%s' "${CLAUDE_MODEL:-$M_CLAUDE}" ;;
    grok-cli)    printf '%s' "$M_GROK" ;;
    grok-cursor) printf '%s' "$M_GROK_CURSOR" ;;
    cursor)      printf 'auto' ;;
    composer)    printf '%s' "$M_COMPOSER" ;;
    opencode|pi) printf 'auto' ;;
    antigravity) printf '%s' "${ANTIGRAVITY_MODEL:-$M_ANTIGRAVITY}" ;;
  esac
}

route_target() {
  case "$1" in
    codex|claude|cursor|composer|antigravity) printf '%s' "$1" ;;
    grok-cli|grok-cursor) printf 'grok' ;;
    opencode) printf 'opencode' ;;
    pi) printf 'pi' ;;
    cursor-model) cursor_model_target "${CROSS_MODEL_MODEL_OVERRIDE:-}" ;;
  esac
}

route_harness() {
  case "$1" in
    codex) printf 'codex' ;;
    claude) printf 'claude' ;;
    grok-cli) printf 'grok' ;;
    grok-cursor|cursor|composer|cursor-model) printf 'cursor-agent' ;;
    opencode) printf 'opencode' ;;
    antigravity) printf 'antigravity' ;;
    pi) printf 'pi' ;;
  esac
}

target_serving_family() {
  case "$1" in
    codex|claude|grok|composer) printf '%s' "$1" ;;
    antigravity) printf 'gemini' ;;
    cursor|opencode|pi) printf 'unknown' ;;
  esac
}

route_available() {
  case "$1" in
    codex) command -v codex >/dev/null 2>&1 ;;
    claude) command -v claude >/dev/null 2>&1 ;;
    grok-cli) command -v grok >/dev/null 2>&1 ;;
    grok-cursor|cursor|composer|cursor-model) command -v cursor-agent >/dev/null 2>&1 ;;
    opencode) command -v opencode >/dev/null 2>&1 ;;
    antigravity) command -v agy >/dev/null 2>&1 || command -v agy_acp_server.par >/dev/null 2>&1 ;;
    pi) command -v pi >/dev/null 2>&1 ;;
    *) return 1 ;;
  esac
}

# --- pinned Cursor route (keep byte-identical across peer workers) ---------
cursor_model_base_id() {
  printf '%s' "${1%%\[*}"
}

cursor_model_target() {
  local LC_ALL=C model="$1" base="${1%%\[*}" slug other_route
  if [ -z "$model" ]; then
    log "route 'cursor-model' requires a model id"
    return 1
  fi
  if ! [[ "$base" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]]; then
    log "model id '$model' cannot map to a safe target for route 'cursor-model'"
    return 1
  fi
  slug="$(printf '%s' "$base" | tr '[:upper:]' '[:lower:]')"
  case "$slug" in
    composer|composer-*) other_route=composer ;;
    grok|grok-*|cursor-grok-*) other_route=grok-cursor ;;
    auto|auto-*) other_route=cursor ;;
    *) printf 'cursor-%s' "$slug"; return 0 ;;
  esac
  log "model id '$model' belongs to another Cursor route; use the '$other_route' route"
  return 1
}

validate_cursor_model_override() {   # <model> <override-target>
  [ "$2" = cursor-model ] || { log "a model pin for 'cursor-model' requires the override target 'cursor-model'"; return 1; }
  cursor_model_target "$1" >/dev/null
}

if [ "${1:-}" = "--emit-target" ]; then
  if [ "${2:-}" = cursor-model ]; then
    target="$(cursor_model_target "${3:-}")" || exit 2
  else
    target="$(route_target "${2:-}")"
    [ -n "$target" ] || { log "unknown route '${2:-}'"; exit 2; }
  fi
  printf '%s\n' "$target"
  exit 0
fi
# --- end pinned Cursor route ------------------------------------------------

# --- pinned Cursor allowlist (keep byte-identical across review/panel workers) ---
# Unset permits an explicit pin; a set list must name this route, even if empty.
cursor_model_allowlisted() {
  [ -z "${CROSS_MODEL_PEERS+x}" ] && return 0
  case ",$CROSS_MODEL_PEERS," in *,cursor-model,*) return 0 ;; *) return 1 ;; esac
}
# --- end pinned Cursor allowlist --------------------------------------------

# --- acpx transport (keep byte-identical across migrated peer workers) -----
# Every route reaches its agent through acpx, which speaks the Agent Client
# Protocol and prints the JSON-RPC stream, so one parser covers every CLI.
# The calling worker supplies route_available, route_model, and log.
ACPX_VERSION="0.25.0"
# 0.18.0 fixes approve-reads allowing ambiguous destructive permission requests.
ACPX_MIN_VERSION="0.18.0"
ACPX_UNAVAILABLE=""   # pre-egress reason; ACPX_SCOPE says whether every route shares it
ACPX_SCOPE=""
ACPX_NPM_REFRESH=false

acpx_package_spec() {
  printf 'acpx@>=%s <=%s' "$ACPX_MIN_VERSION" "$ACPX_VERSION"
}

acpx_agent() {   # <route> -> acpx built-in agent name
  case "$1" in
    codex) printf 'codex' ;;
    claude) printf 'claude' ;;
    grok-cli) printf 'grok-build' ;;
    grok-cursor|cursor|cursor-model|composer) printf 'cursor' ;;
    opencode) printf 'opencode' ;;
    antigravity) printf 'antigravity' ;;
    pi) printf 'pi' ;;
    *) return 1 ;;
  esac
}

# Prefer the agy CLI's built-in `agy acp` server; fall back to the standalone
# agy_acp_server.par archive (plus its localharness_external helper) only when
# `agy` is absent and `agy_acp_server.par` is installed.
acpx_antigravity_legacy() {
  ! command -v agy >/dev/null 2>&1 && command -v agy_acp_server.par >/dev/null 2>&1
}

acpx_antigravity_helper() {
  local runtime
  if [ -n "${ANTIGRAVITY_HARNESS_PATH:-}" ]; then printf '%s' "$ANTIGRAVITY_HARNESS_PATH"; return 0; fi
  runtime="$(command -v agy_acp_server.par 2>/dev/null)" || return 1
  printf '%s/localharness_external' "$(dirname "$runtime")"
}

# Private GEMINI_HOME per Antigravity run so the user's global Gemini/Antigravity
# settings and skills are not loaded. Real HOME stays intact for npm's cache and
# the macOS keychain login. File-backed logins are copied in at 0600 (never
# symlinked, so concurrent refreshes cannot clobber the user's home):
# antigravity-acp/acp_token.json for legacy agy_acp_server.par, and
# antigravity-cli/{antigravity-oauth-token,cache/acp-auth-state.json} for agy.
acpx_antigravity_home() {   # <private-dir> -> GEMINI_HOME path
  local src="${GEMINI_HOME:-${HOME:-}/.gemini}"
  local home="$1/gemini-home"
  (umask 077; mkdir -p "$home/antigravity-acp") || return 1
  printf '{"auth":{"type":"oauth-personal"}}\n' > "$home/antigravity-acp/settings.json" || return 1
  if [ -f "$src/antigravity-acp/acp_token.json" ]; then
    (umask 077; cp "$src/antigravity-acp/acp_token.json" "$home/antigravity-acp/acp_token.json") || return 1
  fi
  if [ -f "$src/antigravity-cli/antigravity-oauth-token" ]; then
    (umask 077; mkdir -p "$home/antigravity-cli" && cp "$src/antigravity-cli/antigravity-oauth-token" "$home/antigravity-cli/antigravity-oauth-token") || return 1
  fi
  if [ -f "$src/antigravity-cli/cache/acp-auth-state.json" ]; then
    (umask 077; mkdir -p "$home/antigravity-cli/cache" && cp "$src/antigravity-cli/cache/acp-auth-state.json" "$home/antigravity-cli/cache/acp-auth-state.json") || return 1
  fi
  printf '%s' "$home"
}

# Wrapper for acpx `--agent <path>` so native `agy acp` receives `--gemini-dir`
# without whitespace-splitting hazards and strips `--uid=*` if passed.
acpx_agy_wrapper() {   # <private-dir> <gemini-home> -> wrapper path
  local real wrapper="$1/agy-acp"
  real="$(command -v agy)" || return 1
  {
    printf '#!/bin/sh\nn=$#\nwhile [ "$n" -gt 0 ]; do\n  a=$1; shift\n  case "$a" in --uid=*) ;; *) set -- "$@" "$a" ;; esac\n  n=$((n - 1))\ndone\n'
    printf 'exec %s acp --gemini-dir %s "$@"\n' "$(printf '%q' "$real")" "$(printf '%q' "$2")"
  } > "$wrapper" && chmod 700 "$wrapper" || return 1
  printf '%s' "$wrapper"
}

acpx_unavailable() {   # <shared|route> <reason>
  ACPX_SCOPE="$1"; ACPX_UNAVAILABLE="$2"
  return 1
}

# acpx lets ~/.acpx/config.json and <cwd>/.acpxrc.json replace a built-in
# agent's launch command; a route that would run something else is skipped.
# opencode launches the installed CLI by path, which no config entry overrides.
acpx_config_guard() {   # <route> <cwd>
  local agent file
  [ "$1" = opencode ] && return 0
  [ "$1" = antigravity ] && ! acpx_antigravity_legacy && return 0
  agent="$(acpx_agent "$1")" || return 1
  for file in "${HOME:-}/.acpx/config.json" "$2/.acpxrc.json"; do
    [ -e "$file" ] || continue
    if ! jq -e --arg a "$agent" '(.agents // {}) | keys | map(ascii_downcase) | index($a) == null' "$file" >/dev/null 2>&1; then
      acpx_unavailable route "$file overrides or cannot be checked for the '$agent' agent launch"
      return 1
    fi
  done
}

acpx_preflight() {   # <route> <cwd>; nothing is sent to a provider here
  local v major minor
  ACPX_UNAVAILABLE=""; ACPX_SCOPE=""
  command -v node >/dev/null 2>&1 || { acpx_unavailable shared "node not found; acpx needs Node 22.13 or newer"; return 1; }
  v="$(node -p 'process.versions.node' 2>/dev/null)"
  major="${v%%.*}"; minor="${v#*.}"; minor="${minor%%.*}"
  case "$major$minor" in ''|*[!0-9]*) acpx_unavailable shared "cannot read the Node version; acpx needs Node 22.13 or newer"; return 1 ;; esac
  if [ "$major" -lt 22 ] || { [ "$major" -eq 22 ] && [ "$minor" -lt 13 ]; }; then
    acpx_unavailable shared "Node $v is too old; acpx needs Node 22.13 or newer"
    return 1
  fi
  command -v npx >/dev/null 2>&1 || { acpx_unavailable shared "npx not found; acpx runs through npx"; return 1; }
  if [ "$1" = antigravity ]; then
    case "$(uname -s 2>/dev/null)" in
      MINGW*|MSYS*|CYGWIN*) acpx_unavailable route "the Antigravity route is not yet supported on native Windows"; return 1 ;;
    esac
    route_available "$1" || { acpx_unavailable route "Antigravity's ACP runtime (agy CLI or agy_acp_server.par) is not on PATH (run ce-setup for install links)"; return 1; }
    if acpx_antigravity_legacy; then
      [ -x "$(acpx_antigravity_helper)" ] || { acpx_unavailable route "Antigravity's localharness_external helper is not beside agy_acp_server.par or at ANTIGRAVITY_HARNESS_PATH; install both from the same release (run ce-setup for the link)"; return 1; }
    fi
  fi
  route_available "$1" || { acpx_unavailable route "the agent CLI for route '$1' is not installed"; return 1; }
  if [ "$1" = opencode ]; then
    case "$(uname -s 2>/dev/null)" in
      MINGW*|MSYS*|CYGWIN*) acpx_unavailable route "opencode launches through acpx's raw --agent command, which acpx rejects on native Windows"; return 1 ;;
    esac
  fi
  if [ "$1" = pi ]; then
    case "$(uname -s 2>/dev/null)" in
      MINGW*|MSYS*|CYGWIN*) acpx_unavailable route "pi launches through a POSIX sh wrapper, which pi-acp cannot start on native Windows"; return 1 ;;
    esac
  fi
  acpx_config_guard "$1" "$2"
}

# Claude's ACP adapter always loads project settings, so the launch goes
# through a wrapper that adds --safe-mode.
acpx_claude_wrapper() {   # <private-dir> -> wrapper path
  local real wrapper="$1/claude-safe-mode"
  real="$(command -v claude)" || return 1
  printf '#!/bin/sh\nexec %s --safe-mode "$@"\n' "$(printf '%q' "$real")" > "$wrapper" && chmod 700 "$wrapper" || return 1
  printf '%s' "$wrapper"
}

# Pi runs its tools without ACP permission requests, so acpx's permission flags
# do not bound it. pi-acp (0.0.33+) launches PI_ACP_PI_COMMAND instead of the pi
# on PATH; this wrapper ignores project-local Pi files and adds the worker's
# tool limits.
acpx_pi_wrapper() {   # <private-dir> [pi-arg...] -> wrapper path
  local real wrapper="$1/pi-launch" args="" arg
  shift
  real="$(command -v pi)" || return 1
  for arg in --no-approve "$@"; do args="$args $(printf '%q' "$arg")"; done
  printf '#!/bin/sh\nexec %s%s "$@"\n' "$(printf '%q' "$real")" "$args" > "$wrapper" && chmod 700 "$wrapper" || return 1
  printf '%s' "$wrapper"
}

acpx_npm_failure_reason() {
  if grep -qE 'No matching version found for .* with a date before ' "$1" 2>/dev/null; then
    printf '%s' "npm could not resolve $(acpx_package_spec) or a dependency before its date cutoff; check min-release-age/before policy or wait for the cooldown"
  else
    grep -m1 '^npm error' "$1" 2>/dev/null
  fi
}

# ETARGET is ambiguous: refresh metadata once while preserving npm's date policy.
# npm ignores prefer_online while prefer_offline is set, so refresh disables it.
acpx_npm_resolution_retryable() {   # <stderr-log> <stream-log>
  [ "$ACPX_NPM_REFRESH" = true ] && return 1
  grep -qE 'ETARGET|notarget|No matching version found' "$1" "$2" 2>/dev/null
}

# The codex and claude adapters are pointed at the installed CLIs so the pin
# bounds the transport version, not which models the agent can serve.
acpx_base_argv() {   # <route> <cwd> <mcp-config> <timeout-secs> <claude-wrapper> <gemini-home> <pi-wrapper>
  printf '%s\0' env
  # An ambient Google API key or cloud project would bill it instead of the
  # Antigravity subscription. env takes -u only before its first assignment.
  case "$1" in
    antigravity) printf '%s\0' -u GEMINI_API_KEY -u GOOGLE_API_KEY -u GOOGLE_APPLICATION_CREDENTIALS \
      -u GOOGLE_CLOUD_PROJECT -u GOOGLE_CLOUD_LOCATION -u GOOGLE_GENAI_USE_VERTEXAI -u AGY_LLM_GATEWAY_URL ;;
  esac
  if [ "$ACPX_NPM_REFRESH" = true ]; then
    printf '%s\0' npm_config_prefer_offline=false npm_config_fetch_retries=0 npm_config_prefer_online=true
  else
    printf '%s\0' npm_config_prefer_offline=true npm_config_fetch_retries=0
  fi
  case "$1" in
    # codex-acp ignores app-server CLI flags.
    codex) printf '%s\0' "CODEX_PATH=$(command -v codex)" 'CODEX_CONFIG={"features":{"plugins":false}}' ;;
    claude) printf '%s\0' "CLAUDE_CODE_EXECUTABLE=$5" ;;
    antigravity)
      printf '%s\0' "GEMINI_HOME=$6"
      if acpx_antigravity_legacy; then
        printf '%s\0' "ANTIGRAVITY_HARNESS_PATH=$(acpx_antigravity_helper)"
      fi ;;
    pi) printf '%s\0' "PI_ACP_PI_COMMAND=$7" ;;
  esac
  # Explicit --package avoids npx reusing a global binary that violates npm age policy.
  # npx also exports npm_config_package, which breaks the nested npx acpx uses
  # to launch the codex adapter when npm is not beside node (exit 127).
  printf '%s\0' npx -y --package "$(acpx_package_spec)" -- env -u npm_config_package acpx --cwd "$2" --format json --mcp-config "$3" --timeout "$4"
}

acpx_agent_argv() {   # <route> [<agy-wrapper>]
  # The preflight refuses opencode when it is not installed; the bare name keeps
  # --emit-adapter output readable on a machine without it.
  if [ "$1" = opencode ]; then printf '%s\0' --agent "$(command -v opencode || printf opencode) acp" exec
  elif [ "$1" = antigravity ] && ! acpx_antigravity_legacy; then printf '%s\0' --agent "${2:-<agy-acp-wrapper>}" exec
  else printf '%s\0' "$(acpx_agent "$1")" exec; fi
}

# The run's outcome is the result of its own session/prompt request, matched by
# id because --model adds a session/set_model request before the prompt.
acpx_outcome() {   # <stream-log> -> end_turn | <other stopReason> | error | incomplete | not-sent
  local id outcome
  id="$(jq -R 'fromjson? | select(.method == "session/prompt") | .id' "$1" 2>/dev/null | tail -1)"
  [ -n "$id" ] || { printf 'not-sent'; return 0; }
  outcome="$(jq -rR --argjson id "$id" 'fromjson? | select(.method == null and .id == $id) | if .error then "error" else (.result.stopReason // "error") end' "$1" 2>/dev/null | tail -1)"
  printf '%s' "${outcome:-incomplete}"
}

# Antigravity holds session/new open while it waits for a browser sign-in it
# will never get, so a run without a usable login would otherwise sit out the
# whole idle cap. Nothing has been sent while the session is pending.
ACPX_SESSION_START_SECS="${CROSS_MODEL_SESSION_START_SECS:-60}"
acpx_session_state() {   # <stream-log> -> starting | pending | open
  local id
  jq -eR 'fromjson? | select(.result.protocolVersion? != null)' "$1" >/dev/null 2>&1 || { printf 'starting'; return 0; }
  id="$(jq -R 'fromjson? | select(.method == "session/new") | .id' "$1" 2>/dev/null | tail -1)"
  if [ -n "$id" ] && jq -eR --argjson id "$id" 'fromjson? | select(.method == null and .id == $id)' "$1" >/dev/null 2>&1; then
    printf 'open'
  else
    printf 'pending'
  fi
}

acpx_text() {   # <stream-log> <outfile>: the agent's reply text
  jq -jR 'fromjson? | select(.method == "session/update" and .params.update.sessionUpdate == "agent_message_chunk") | .params.update.content.text // empty' "$1" > "$2" 2>/dev/null
}

# Model ids the adapter reports in the prompt result's _meta, or from
# configOptions[id=model].currentValue on native `agy acp` (which omits `_meta`
# and reports token totals in `result.usage`). Both are adapter-reported
# assertions, not cryptographic proof.
acpx_served_models() {   # <stream-log> [<route>] -> "<model> <tokens>" lines
  [ -s "$1" ] || return 0
  local meta
  meta="$(jq -rR 'fromjson? | select(.result.stopReason?) | .result._meta // {} |
    ((.quota.model_usage // [])[] | "\(.model) \(.token_count.totalTokens // 0)"),
    (.modelId // empty | "\(.) 0")' "$1" 2>/dev/null)" || true
  if [ -n "$meta" ]; then
    printf '%s\n' "$meta"
    return 0
  fi
  jq -Rrn --arg route "${2:-}" '
    [inputs | fromjson?] as $events |
    ($events | map(select(.result.stopReason?)) | last) as $end |
    if $end == null then empty
    elif ($route == "antigravity" or ($route == "" and ($events | any(.result.agentInfo.name? == "Antigravity ACP Server")))) then
      ([ $events[] |
         ((.result.configOptions? // []), (.params.update.configOptions? // []))[] |
         select(.id? == "model" and (.currentValue? | type) == "string" and (.currentValue | length) > 0) |
         .currentValue
       ] | last) as $m |
      if $m != null then "\($m) \($end.result.usage.totalTokens? // 0)" else empty end
    else empty end' "$1" 2>/dev/null || true
}

acpx_antigravity_signin_reason() {
  if acpx_antigravity_legacy; then
    printf 'transport unavailable (pre-egress, route): Antigravity is waiting for a Google sign-in; the agy CLI'\''s sign-in does not carry over, so sign the ACP runtime in once: put {"auth":{"type":"oauth-personal"}} in %s/antigravity-acp/settings.json, run npx -y --package '\''%s'\'' -- acpx antigravity exec ok in a terminal and finish the browser sign-in, then retry' "${GEMINI_HOME:-~/.gemini}" "$(acpx_package_spec)"
  else
    printf 'transport unavailable (pre-egress, route): Antigravity is waiting for a Google sign-in; run `agy login` (or `agy acp` once in an interactive terminal to finish the browser sign-in), then retry'
  fi
}

# Choose the single pre-egress fallback model when Antigravity reports that
# M_ANTIGRAVITY (gemini-4-argon) is not advertised. Keeps M_ANTIGRAVITY_FALLBACK
# whenever the runtime advertises it (or reports no list), and otherwise picks
# the highest-tier advertised non-orchestrator gemini-* model.
acpx_antigravity_fallback_model() {   # <stream-log> <preferred-fallback>
  local preferred="$2" chosen=""
  if [ -s "$1" ]; then
    chosen="$(jq -Rrn --arg pref "$preferred" '
      [inputs | fromjson?] as $events |
      ([
        ($events[] | ((.result.configOptions? // []), (.params.update.configOptions? // []))[] |
          select(.id? == "model") | (.options? // [])[] | .value? // empty),
        ($events[] | .error.message? // empty |
          capture("Available models:\\s*(?<list>[^\\n]+)")? | .list | sub("\\.\\s*$"; "") |
          split(",")[] | gsub("^\\s+|\\s+$"; ""))
      ] | map(select((type == "string") and startswith("gemini-"))) | unique) as $avail |
      if ($avail | length) == 0 or ($avail | index($pref)) != null then $pref
      else
        (["gemini-4-neon", "gemini-4-carbon", "gemini-4-hydrogen"] |
          map(select(. as $m | ($avail | index($m)) != null)) | first) //
        ($avail | map(select(contains("orchestrator") | not)) | first) //
        ($avail | first) // $pref
      end' "$1" 2>/dev/null)" || chosen=""
  fi
  printf '%s' "${chosen:-$preferred}"
}

# Bounded failure evidence from the stream. The stream echoes the outbound
# prompt, so only error messages and the stop reason are read from it.
acpx_failure_evidence() {   # <stream-log>
  local evidence
  evidence="$(jq -rR 'fromjson? | (.error.message? // empty), (.result.stopReason? // empty | select(. != "end_turn") | "stopReason=" + .)' "$1" 2>/dev/null | tr '\n' ' ')"
  evidence="${evidence% }"
  [ "${#evidence}" -gt 300 ] && evidence="${evidence:0:147} ... ${evidence: -147}"
  printf '%s' "$evidence"
}

# codex-acp streams a provider rejection (such as a model the account may not
# use) as reply text and still ends the turn with end_turn, so only the reply
# carries it. Bounded inside jq so a long reply never enters a bash string.
acpx_reply_evidence() {   # <stream-log>
  jq -nrR '[inputs | fromjson? | select(.method == "session/update" and .params.update.sessionUpdate == "agent_message_chunk") | .params.update.content.text // empty]
    | join("") | gsub("\\s+"; " ") | ltrimstr(" ") | rtrimstr(" ")
    | if length > 300 then .[0:147] + " ... " + .[-147:] else . end' "$1" 2>/dev/null
}

# acpx can emit only a CLI error when it refuses a model. Its list uses
# commas both between ids and inside presets, so strip presets first.
acpx_advertised_models() {   # <stream-log> [route]
  jq -nrR --arg route "${2:-}" '
    (if $route == "cursor-model" then 2000 else 300 end) as $limit |
    [inputs | fromjson? |
      (.result.models.availableModels[]?.modelId,
       (select($route == "cursor-model") | .error.message? // ""
        | capture("Available models: (?<ids>[^\\r\\n]+)") | .ids
        | rtrimstr(".") | gsub("\\[[^\\]]*\\]"; "") | split(", ")[]))
      | sub("\\[.*$"; "")]
    | reduce .[] as $m ([]; if any(.[]; . == $m) then . else . + [$m] end)
    | join(", ") | if length > $limit then .[0:($limit - 4)] + " ..." else . end' "$1" 2>/dev/null
}

# Exit 5 is acpx's permission refusal. Paired with stopReason cancelled, the
# refusal ended the turn. Exit 5 with end_turn means the turn finished. A
# cancelled turn with any other exit is an interrupt.
acpx_permission_cancel_reason() {   # <stream-log> <exit-code>
  [ "$(acpx_outcome "$1")" = cancelled ] && [ "$2" = 5 ] || return 0
  printf '%s' "permission request cancelled the turn"
}

acpx_node_startup_line() {   # <stderr-log>
  local line=""
  line="$(grep -m1 -E '^Error ' "$1" 2>/dev/null)"
  [ -n "$line" ] || line="$(grep -m1 -E '^node:' "$1" 2>/dev/null)"
  printf '%s' "$line"
}
# --- end acpx transport -----------------------------------------------------

# --- model-identity receipt ---------------------------------------------------
# "Which model ran" comes from the adapter's _meta report, recorded as the
# served id. Non-Cursor routes match the requested family because Claude can
# also report auxiliary Haiku usage.
MODEL_ACTUAL="unverified"
extract_model_receipt() {   # <route>; reads $PEERLOG, sets MODEL_ACTUAL
  local requested family served m tokens most=-1 heaviest=""
  MODEL_ACTUAL="unverified"
  requested="$(route_model "$1")"
  family="${requested%%\[*}"
  case "$1:$family" in
    claude:fable|claude:opus|claude:sonnet|claude:haiku) family="claude-$family" ;;
  esac
  served="$(acpx_served_models "$PEERLOG" "$1")"
  [ -n "$served" ] || return 0
  while read -r m tokens; do
    [ -n "$m" ] || continue
    if [ "$1" = cursor-model ]; then
      if [ "$(cursor_model_base_id "$m")" = "$family" ]; then MODEL_ACTUAL="$m"; return 0; fi
    else
      case "$m" in
        "$family"|"$family"-*|"$family"\[*) MODEL_ACTUAL="$m"; return 0 ;;
      esac
    fi
    if [ "${tokens:-0}" -gt "$most" ]; then most="${tokens:-0}"; heaviest="$m"; fi
  done <<EOF
$served
EOF
  MODEL_ACTUAL="$heaviest"
  # A route that requested no model (Cursor default, OpenCode auto) has nothing to mismatch.
  [ "$requested" = auto ] && return 0
  log "WARNING: model mismatch - requested $requested, adapter reported $MODEL_ACTUAL; reconcile must surface this"
}
# --- end model-identity receipt ---------------------------------------------

# --- Cursor receipt family (keep byte-identical across review workers) -----
cursor_model_serving_family() {   # <requested-id> <served-id>
  local served
  served="$(cursor_model_base_id "$2")"
  [ "$served" = "$(cursor_model_base_id "$1")" ] || { printf 'unknown'; return 0; }
  case "$served" in
    gemini-*) printf 'gemini' ;;
    claude-*) printf 'claude' ;;
    grok-*|cursor-grok-*) printf 'grok' ;;
    gpt-*) printf 'codex' ;;
    composer-*) printf 'composer' ;;
    *) printf 'unknown' ;;
  esac
}
# --- end Cursor receipt family ----------------------------------------------

# --- adapter argv (single source of truth for route flags) -----------------
# Zero-tool intent on every route: the peer runs from an empty per-peer
# workspace, acpx denies every permission request, and each adapter runs in its
# read-only mode where it has one (codex mode=read-only, claude mode=default,
# cursor mode=ask, opencode mode=plan with edits and web denied). Pi asks no
# permission, so its launcher disables its tools. Tools that need no permission
# stay usable; references/cross-model-review.md records which routes can still
# read files or reach the web. PEER_WORKDIR / PROMPT_FILE / MCP_CONFIG /
# CLAUDE_WRAPPER / PI_WRAPPER are resolved by the caller (placeholders in
# --emit-adapter mode).
adapter_argv() {
  local route="$1" model
  acpx_agent "$route" >/dev/null || return 1
  model="$(route_model "$route")" || return 1
  case "$route" in
    # Denying bash or read outright makes OpenCode's free tier reject the
    # session over ACP, so those stay behind plan mode and --deny-all.
    opencode) printf '%s\0' env OPENCODE_DISABLE_PROJECT_CONFIG=1 \
      'OPENCODE_CONFIG_CONTENT={"permission":{"edit":"deny","webfetch":"deny","websearch":"deny","task":"deny"}}' ;;
  esac
  acpx_base_argv "$route" "$PEER_WORKDIR" "$MCP_CONFIG" "$HARD_SECS" "$CLAUDE_WRAPPER" "$GEMINI_HOME_DIR" "$PI_WRAPPER"
  printf '%s\0' --deny-all
  case "$route" in
    claude) printf '%s\0' --max-turns 15 ;;
  esac
  [ "$model" = auto ] || printf '%s\0' --model "$model"
  acpx_agent_argv "$route" "${AGY_WRAPPER:-}"
  case "$route" in
    codex)    printf '%s\0' --config-option mode=read-only
      [ -n "$CODEX_EFFORT_DROPPED" ] || printf '%s\0' --config-option "reasoning_effort=$(route_effort codex)" ;;
    # Claude otherwise starts in the user's default permission mode, which can
    # skip permission requests entirely and leave --deny-all nothing to deny.
    claude)   printf '%s\0' --config-option mode=default --config-option "effort=$(route_effort claude)" ;;
    grok-cli) printf '%s\0' --config-option "reasoning_effort=$(route_effort grok-cli)" ;;
    grok-cursor|cursor|composer|cursor-model) printf '%s\0' --config-option mode=ask ;;
    opencode) printf '%s\0' --config-option mode=plan
      [ -z "${CROSS_MODEL_EFFORT_OVERRIDE:-}" ] || printf '%s\0' --config-option "effort=$(route_effort opencode)" ;;
    antigravity)
      if acpx_antigravity_legacy; then
        printf '%s\0' --config-option mode=default --config-option "thinking_level=$(route_effort antigravity)"
      else
        printf '%s\0' --config-option mode=default --config-option "thought_level=$(route_effort antigravity)"
      fi ;;
  esac
  printf '%s\0' --file "$PROMPT_FILE"
}

# Accept a host-discovered replacement only for its declared target and model
# family. An override for another target is ignored rather than leaking across
# routes; an unbound or cross-family override is invalid for its own route.
# A codex id may carry the serving provider's own namespace (openai.gpt-...,
# openai/gpt-...) when the CLI routes through a non-default model_provider; the
# family segment after the namespace is still checked.
validate_model_override() {
  local route="$1" override="${CROSS_MODEL_MODEL_OVERRIDE:-}" override_target="${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" target
  if [ "$route" = cursor-model ]; then
    validate_cursor_model_override "$override" "$override_target"
    return
  fi
  [ -n "$override" ] || { [ -z "$override_target" ]; return; }
  [ -n "$override_target" ] || return 1
  target="$(route_target "$route")" || return 1
  [ "$override_target" = "$target" ] || return 0
  [ "$target" != "cursor" ] || { log "plain Cursor uses its default model; use 'cursor-model' to pin a named model in conversation"; return 1; }
  case "$route:$override" in
    codex:gpt-*|codex:o[0-9]*|codex:*[./]gpt-*|codex:*[./]o[0-9]*|claude:fable|claude:opus|claude:sonnet|claude:haiku|claude:claude-*|grok-cli:grok-*|grok-cursor:grok-*|grok-cursor:cursor-grok-*|composer:composer-*|opencode:*/*|pi:*/*|antigravity:gemini-*) ;;
    *) return 1 ;;
  esac
}

# Accept an effort override only where the route's ACP adapter exposes an
# effort option and the value is one it advertises (claude effort:
# low|medium|high|xhigh|max; codex reasoning_effort: low|medium|high|xhigh|max|ultra;
# grok reasoning_effort: low|medium|high|xhigh; antigravity thinking_level:
# low|medium|high, checked 2026-10-14; opencode 2.x effort: none|low|medium|
# high|xhigh|max, checked 2026-10-23). Checked 2026-10-06 against the
# session options each adapter reports through acpx 0.19.4. Codex levels vary
# and OpenCode levels vary per model, and OpenCode 1.x has no effort option,
# so a listed level can still be refused before the prompt is sent.
# Cursor routes fix effort in the model preset, so any override there is
# invalid for the route rather than silently dropped. Empty means "no override".
validate_effort_override() {
  local route="$1" effort="${CROSS_MODEL_EFFORT_OVERRIDE:-}"
  [ -n "$effort" ] || return 0
  case "$route:$effort" in
    claude:low|claude:medium|claude:high|claude:xhigh|claude:max) ;;
    codex:low|codex:medium|codex:high|codex:xhigh|codex:max|codex:ultra) ;;
    grok-cli:low|grok-cli:medium|grok-cli:high|grok-cli:xhigh) ;;
    antigravity:low|antigravity:medium|antigravity:high) ;;
    opencode:none|opencode:low|opencode:medium|opencode:high|opencode:xhigh|opencode:max) ;;
    *) return 1 ;;
  esac
}

# --- --emit-adapter <route>: print the argv, no model call, no side effects --
if [ "${1:-}" = "--emit-adapter" ]; then
  PEER_WORKDIR="<peer-workdir>"
  PROMPT_FILE="<prompt-file>"; MCP_CONFIG="<mcp-config>"; CLAUDE_WRAPPER="<claude-safe-mode-wrapper>"; GEMINI_HOME_DIR="<gemini-home>"; AGY_WRAPPER="<agy-acp-wrapper>"; PI_WRAPPER="<pi-wrapper>"
  HARD_SECS="${CROSS_MODEL_HARD_SECS:-1200}"
  route="${2:-}"
  validate_model_override "$route" || { echo "model override '${CROSS_MODEL_MODEL_OVERRIDE:-}' not compatible with route '$route'" >&2; exit 2; }
  validate_effort_override "$route" 2>/dev/null || { echo "effort override '${CROSS_MODEL_EFFORT_OVERRIDE:-}' not compatible with route '$route'" >&2; exit 2; }
  # adapter_argv emits NUL-delimited argv (can't be captured in a shell var), so
  # validate the route first, then render for humans with NUL -> space.
  adapter_argv "$route" >/dev/null 2>&1 || { echo "unknown route '$route' (want codex|claude|grok-cli|grok-cursor|cursor|cursor-model|composer|opencode|antigravity|pi)" >&2; exit 2; }
  adapter_argv "$route" | tr '\0' ' '; echo
  exit 0
fi

HOST_PROVIDER="${1:-}"
HOST_HARNESS="${CROSS_MODEL_HOST_HARNESS:-unknown}"
CANDIDATES="${2:-}"
REVIEWER_NAME="${3:-}"
DOC_PATH="${4:-}"
DOC_TYPE="${5:-}"
ORIGIN="${6:-}"
RUN_DIR="${7:-}"

# --- validate inputs -------------------------------------------------------
[ -n "$REVIEWER_NAME" ] || skip "no reviewer-name given; skipping"
[ -n "$DOC_PATH" ] && [ -f "$DOC_PATH" ] || skip "document '${DOC_PATH:-<empty>}' not readable on disk; skipping"
: "${DOC_TYPE:=unified-plan}"
: "${ORIGIN:=none}"
[ -n "$RUN_DIR" ] || skip "run-dir not given; skipping"
# Create the scratch run-dir rather than skipping when it doesn't exist yet:
# ce-doc-review (unlike ce-code-review) has no pre-existing run-artifact dir, and
# the caller passes the fresh absolute run dir resolved by the skill.
# Requiring it to pre-exist would silently no-op the whole pass (no fold-in files).
mkdir -p "$RUN_DIR" 2>/dev/null
[ -d "$RUN_DIR" ] || skip "run-dir '$RUN_DIR' could not be created; skipping"
command -v jq >/dev/null 2>&1 || skip "jq not installed; skipping"

# Validate the host identity tuple. An unknown serving family is allowed, but
# normalization marks every result non-independent.
case "$HOST_PROVIDER" in
  codex|claude|grok|composer|gemini|unknown) ;;
  *) skip "host serving family '${HOST_PROVIDER:-<empty>}' invalid (want codex|claude|grok|composer|gemini|unknown); skipping cross-model pass" ;;
esac
case "$HOST_HARNESS" in
  codex|claude|grok|cursor|opencode|antigravity|omp|pi|unknown) ;;
  *) skip "host harness '$HOST_HARNESS' invalid (want codex|claude|grok|cursor|opencode|antigravity|omp|pi|unknown); skipping cross-model pass" ;;
esac
# oh-my-pi copies CLAUDECODE=1 whatever model serves it, and Pi serves any provider, so only the
# session's recorded model names the family. Only first-party provider ids map (openai-codex and
# xai-oauth are the ChatGPT and xAI subscription logins); anything else stays unknown.
# A harness started inside omp or Pi inherits PI_SESSION_FILE, so the file then names the
# parent's model, not this one.
# Neither can tell which side of that nesting it is on, so another harness marker leaves the family unattested.
host_nested=
[ -n "${CLAUDE_CODE_ENTRYPOINT:-}${CLAUDE_CODE_SESSION_ID:-}${CODEX_SANDBOX:-}${CODEX_SANDBOX_NETWORK_DISABLED:-}${CODEX_SESSION_ID:-}${CODEX_THREAD_ID:-}${CODEX_CI:-}${GROK_AGENT:-}${GROK_SESSION_ID:-}${CURSOR_AGENT:-}${CURSOR_CONVERSATION_ID:-}${OPENCODE_TERMINAL:-}" ] && host_nested=1
[ "$HOST_HARNESS" = pi ] && [ -n "${CLAUDECODE:-}${OMPCODE:-}" ] && host_nested=1
if { [ "$HOST_HARNESS" = omp ] || [ "$HOST_HARNESS" = pi ]; } && [ "$HOST_PROVIDER" = unknown ] && [ -z "$host_nested" ]; then
  # pipefail makes a jq parse failure (torn trailing line) fail the substitution; keep the family unknown then.
  if [ "$HOST_HARNESS" = omp ]; then
    # A fallback or temporary switch (the latter is undocumented by omp but present in real sessions) makes the serving model unknowable.
    host_model=$(jq -r 'select(.type=="model_change" and ((.role // "default")=="default" or .role=="fallback" or .role=="temporary")) | if .role=="fallback" or .role=="temporary" then "" else .model // "" end' "${PI_SESSION_FILE:-/dev/null}" 2>/dev/null | tail -n 1) || host_model=
  elif [ -n "${PI_SESSION_FILE:-}" ]; then
    # Pi writes each reply with the provider and model that produced it before running the reply's tool calls.
    host_model=$(jq -r 'select(.type=="message" and .message.role=="assistant") | "\(.message.provider // "")/\(.message.model // "")"' "$PI_SESSION_FILE" 2>/dev/null | tail -n 1) || host_model=
  else
    # An ephemeral Pi session has no file; Pi's bash tool then names only the selected model.
    host_model="${PI_PROVIDER:-}/${PI_MODEL:-}"
  fi
  case "$host_model" in
    anthropic/claude-*) HOST_PROVIDER=claude ;;
    openai/gpt-*|openai/codex-*|openai/o[0-9]*|openai-codex/gpt-*|openai-codex/codex-*) HOST_PROVIDER=codex ;;
    xai/grok-*|xai-oauth/grok-*) HOST_PROVIDER=grok ;;
    google/gemini-*) HOST_PROVIDER=gemini ;;
  esac
fi
if [ "$HOST_PROVIDER" = unknown ]; then
  case "$HOST_HARNESS" in
    omp) skip "host serving family unattested; oh-my-pi session file names no first-party default model for this runtime (PI_SESSION_FILE='${PI_SESSION_FILE:-}'); automatic cross-model review skipped" ;;
    pi)
      [ -z "$host_nested" ] || skip "host serving family unattested; another harness's environment marker is set beside Pi's, so Pi's session may belong to an outer or inner harness; automatic cross-model review skipped"
      skip "host serving family unattested; Pi names no first-party model for this session's latest reply (PI_SESSION_FILE='${PI_SESSION_FILE:-}'); automatic cross-model review skipped" ;;
  esac
fi
[ "$HOST_PROVIDER" != "unknown" ] || skip "host serving family unattested; automatic cross-model review skipped"

# --- derive persona-brief filename from the allowlisted reviewer-name -------
# Never a caller argument -> no path-traversal / arbitrary-file-read surface.
case "$REVIEWER_NAME" in
  security-lens) PERSONA_FILE="security-lens-reviewer" ;;
  adversarial)   PERSONA_FILE="adversarial-document-reviewer" ;;
  product-lens)  PERSONA_FILE="product-lens-reviewer" ;;
  whole-doc)     PERSONA_FILE="whole-doc-reviewer" ;;   # broad whole-document sweep; embeds the full doc, no in-process twin
  *) skip "reviewer-name '$REVIEWER_NAME' is not a cross-model reviewer (want security-lens|adversarial|product-lens|whole-doc); skipping" ;;
esac

# --- self-locate skill root + canonical sibling files ----------------------
SKILL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || skip "cannot resolve skill root; skipping"
PERSONA="$SKILL_ROOT/references/personas/$PERSONA_FILE.md"
SCHEMA="$SKILL_ROOT/references/findings-schema.json"
[ -f "$PERSONA" ] || skip "persona brief not found at $PERSONA; skipping"
[ -f "$SCHEMA" ]  || skip "findings schema not found at $SCHEMA; skipping"
SCHEMA_CONTENT="$(cat "$SCHEMA")" || skip "cannot read findings schema; skipping"

# The peer adapts on the same context slots (Document type / Origin) the in-process
# reviewer does, but the trio persona briefs only define adaptation for the bare
# `requirements`/`plan` values. The canonical context-slot rules -- which map
# `unified-*` onto their base branch, carry the unified slice-suppression rules, and
# define how to read non-path Origin values -- live only in the subagent template, so
# extract them from there (single source of truth) and fold them into the peer prompt.
# Best-effort: a missing block degrades unified/Origin scoping but must not fail the pass.
TEMPLATE="$SKILL_ROOT/references/subagent-template.md"
CONTEXT_SLOT_RULES="$(awk '/<context-slots-rules>/{f=1} f; /<\/context-slots-rules>/{if(f)exit}' "$TEMPLATE" 2>/dev/null)"
[ -n "$CONTEXT_SLOT_RULES" ] || log "context-slot rules not found in $TEMPLATE; peer prompt will omit unified/Origin adaptation rules"

# The trio persona briefs defer their confidence rubric + false-positive catalog to
# the template's <output-contract> block, which every in-process reviewer receives.
# The isolated peer can't resolve that reference on its own, so embed it too --
# otherwise the peer calibrates anchors / suppresses false positives differently from
# its in-process twin, weakening the cross-model agreement signal.
OUTPUT_CONTRACT_RULES="$(awk '/<output-contract>/{f=1} f; /<\/output-contract>/{if(f)exit}' "$TEMPLATE" 2>/dev/null)"
[ -n "$OUTPUT_CONTRACT_RULES" ] || log "output-contract not found in $TEMPLATE; peer prompt omits the shared confidence rubric / FP catalog (calibration may differ from the twin)"

# --- resolve which provider(s) to run (exclude host, allowlist, availability) --
ALLOW="${CROSS_MODEL_PEERS:-}"                 # optional egress allowlist
MAX_PEERS="${CROSS_MODEL_MAX_PEERS:-1}"        # default 1; clamped 0..2 (hard cap)
case "$MAX_PEERS" in ''|*[!0-9]*) MAX_PEERS=1 ;; esac
[ "$MAX_PEERS" -gt 2 ] && MAX_PEERS=2

in_csv() { case ",$2," in *",$1,"*) return 0 ;; *) return 1 ;; esac; }
# The cursor-agent route egresses content through Cursor even when the *model* is
# grok (grok-via-cursor-agent). CROSS_MODEL_PEERS is an egress boundary, not
# just a model-provider filter, so the grok->cursor-agent transport is off-limits
# under an allowlist that does not sanction Cursor. Cursor egress is sanctioned when
# no allowlist is set, or when 'composer' (the Cursor-native provider) is allowlisted
# -- either way the user has accepted that content may reach Cursor.
cursor_egress_ok() {
  if [ "${1:-}" = cursor-model ]; then
    cursor_model_allowlisted
    return
  fi
  [ -z "$ALLOW" ] || in_csv cursor "$ALLOW" || in_csv composer "$ALLOW"
}

# Soft size gate: peer prompt embeds the full document. Over-budget docs skip
# cleanly rather than collapsing silently inside the provider context window.
MAX_DOC_CHARS="${CROSS_MODEL_MAX_DOC_CHARS:-200000}"
case "$MAX_DOC_CHARS" in ''|*[!0-9]*) MAX_DOC_CHARS=200000 ;; esac
DOC_CHARS="$(wc -c <"$DOC_PATH" | tr -d '[:space:]')"
if [ "$DOC_CHARS" -gt "$MAX_DOC_CHARS" ]; then
  skip "document is ${DOC_CHARS} bytes (limit ${MAX_DOC_CHARS}); skipping cross-model pass rather than truncating"
fi

# The Codex desktop app (Codex.app, or ChatGPT.app since the July 2026 merger)
# ships `codex` at Contents/Resources without linking it onto PATH (#1272).
# Append, never prepend, so a PATH-installed CLI stays authoritative.
# CROSS_MODEL_CODEX_APP_DIRS (colon-separated) overrides the probed dirs.
if ! command -v codex >/dev/null 2>&1; then
  OLDIFS="$IFS"; IFS=':'
  for d in ${CROSS_MODEL_CODEX_APP_DIRS-"${HOME:-}/Applications/ChatGPT.app/Contents/Resources:/Applications/ChatGPT.app/Contents/Resources:${HOME:-}/Applications/Codex.app/Contents/Resources:/Applications/Codex.app/Contents/Resources"}; do
    if [ -n "$d" ] && [ -x "$d/codex" ]; then PATH="${PATH:+$PATH:}$d"; export PATH; break; fi
  done
  IFS="$OLDIFS"
fi

provider_available() {
  case "$1" in
    codex)    command -v codex >/dev/null 2>&1 ;;
    claude)   command -v claude >/dev/null 2>&1 ;;
    grok)     command -v grok >/dev/null 2>&1 || { cursor_egress_ok && command -v cursor-agent >/dev/null 2>&1; } ;;
    cursor)   command -v cursor-agent >/dev/null 2>&1 ;;
    cursor-model) route_available cursor-model ;;
    composer) command -v cursor-agent >/dev/null 2>&1 ;;
    opencode) command -v opencode >/dev/null 2>&1 ;;
    antigravity) command -v agy >/dev/null 2>&1 || command -v agy_acp_server.par >/dev/null 2>&1 ;;
    pi)       command -v pi >/dev/null 2>&1 ;;
    *) return 1 ;;
  esac
}

# Collect the ordered list of reachable candidates (installed, allowlisted,
# non-host, deduped). Discovery reports the first MAX_PEERS; live egress uses the
# host-sanctioned fixed route's eligible target. `command -v` proves only local
# route availability; a fixed route that later fails returns to the host instead
# of changing recipients here.
# `for p in $CANDIDATES` splits the CSV once at loop start under IFS=',', so IFS
# stays comma for the whole loop; nothing in the body does IFS-sensitive splitting.
FIXED_ROUTE="${CROSS_MODEL_FIXED_ROUTE:-}"
FIXED_TARGET="$(route_target "$FIXED_ROUTE")" || skip "invalid target for fixed route '$FIXED_ROUTE'; skipping"
SELECTED=""   # space-separated ordered reachable candidates (bash 3.2-safe)
OLDIFS="$IFS"; IFS=','
for p in $CANDIDATES; do
  p="$(printf '%s' "$p" | tr -d '[:space:]')"
  [ -n "$p" ] || continue
  key="$p"
  case "$p" in
    codex|claude|grok|cursor|composer|opencode|antigravity|pi) ;;
    cursor-*)
      [ "$FIXED_ROUTE" = cursor-model ] || continue
      [ "$p" = "$FIXED_TARGET" ] || { log "target '$p' does not match fixed route '$FIXED_ROUTE' target '$FIXED_TARGET'; skipping"; continue; }
      key=cursor-model
      ;;
    *) log "ignoring unknown target '$p' in candidates"; continue ;;
  esac
  [ "$HOST_PROVIDER" != "unknown" ] && [ "$(target_serving_family "$p")" = "$HOST_PROVIDER" ] && continue
  # An Antigravity or Pi host can serve several families; never send it to itself.
  [ "$p" = "$HOST_HARNESS" ] && { [ "$p" = antigravity ] || [ "$p" = pi ]; } && continue
  case " $SELECTED " in *" $p "*) continue ;; esac   # dedup
  if [ "$key" = cursor-model ]; then
    cursor_egress_ok "$key" || { log "route '$key' not in CROSS_MODEL_PEERS allowlist; skipping target '$p'"; continue; }
  elif [ -n "$ALLOW" ] && ! in_csv "$key" "$ALLOW"; then
    log "provider '$key' not in CROSS_MODEL_PEERS allowlist; skipping"
    continue
  fi
  if ! provider_available "$key"; then log "provider '$p' has no installed route; skipping"; continue; fi
  SELECTED="$SELECTED $p"
done
IFS="$OLDIFS"
SELECTED="$(printf '%s' "$SELECTED" | sed 's/^ *//')"

[ "$MAX_PEERS" -ge 1 ] || skip "CROSS_MODEL_MAX_PEERS=0; cross-model pass disabled"
[ -n "$SELECTED" ] || skip "no different-provider peer reachable (host=$HOST_PROVIDER, candidates='$CANDIDATES'); the pass needs a peer agent CLI on PATH (codex, claude, grok, cursor-agent, opencode, pi, or the Antigravity ACP runtime), not an API key alone; skipping"
log "reachable cross-model candidates for lens $REVIEWER_NAME: $SELECTED (host $HOST_PROVIDER excluded; up to $MAX_PEERS successful peer(s))"

# first_n <max> <space-separated list> -> the first <max> tokens.
first_n() {
  local max="$1"; shift; local n=0 out=""
  for t in "$@"; do [ "$n" -ge "$max" ] && break; out="$out $t"; n=$((n + 1)); done
  printf '%s' "${out# }"
}

# Diagnostic: resolve selection only, no model call, no side effects (used by the
# selection tests, which stub the route CLIs on PATH). Prints the fixed peer set
# (the first MAX_PEERS reachable candidates).
if [ -n "${CROSS_MODEL_DRY_RUN:-}" ]; then
  printf 'RESOLVED_PEERS: %s\n' "$(first_n "$MAX_PEERS" $SELECTED)"
  exit 0
fi

# --- compose the peer prompt from the canonical persona (single source) ----
# The full findings schema is embedded so the peer knows every required field.
# The document content is embedded directly inside the <review-context> block,
# with the same context slots the in-process persona adapts on. The reviewer
# field is normalized to <reviewer-name>-<provider> after the run, so the prompt
# asks only for the short name.
# Private scratch holds the prompt, the ACP stream, and the launch files. It is
# kept apart from the peer's empty working directory (created per provider).
SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/xmodel-doc-scratch-XXXXXX")" || skip "private peer scratch unavailable; skipping"
PEER_WORKDIR=""
RAW_OUT=""
cleanup_temp() {
  rm -rf "$SCRATCH"
  [ -n "$PEER_WORKDIR" ] && rm -rf "$PEER_WORKDIR"
}
trap 'cleanup_temp' EXIT
chmod 700 "$SCRATCH" 2>/dev/null || skip "cannot make peer scratch private; skipping"
PROMPT_FILE="$SCRATCH/prompt.md"
# acpx prints the ACP stream on stdout; npm and adapter diagnostics go to stderr.
PEERLOG="$SCRATCH/stdout.log"
PEERERR="$SCRATCH/stderr.log"
TEXT_OUT="$SCRATCH/reply.txt"
MCP_CONFIG="$SCRATCH/mcp.json"
printf '{"mcpServers":[]}\n' > "$MCP_CONFIG"
CLAUDE_WRAPPER=""
GEMINI_HOME_DIR=""
AGY_WRAPPER=""
PI_WRAPPER=""
RUN_SUCCEEDED=false
PROVIDER_OUTCOME="failed"
# Basename only in the peer prompt: content is already embedded. An absolute
# path would give a read-capable route a repo coordinate to walk from.
DOC_BASENAME="$(basename "$DOC_PATH")"
{
  cat "$PERSONA"
  printf '\n\n---\n\n'
  # Shared output-contract (confidence rubric + FP catalog) the persona brief defers
  # to, so the peer calibrates like its in-process twin.
  [ -n "$OUTPUT_CONTRACT_RULES" ] && printf '%s\n\n' "$OUTPUT_CONTRACT_RULES"
  printf 'This is an authorized document review of the maintainer\047s own repository.\n'
  # The whole document is embedded below. Say so, so a peer never goes looking for the
  # prompt or the document on disk: a read outside its workspace is a permission
  # request that is denied, and a peer that stops to explain the denial returns no JSON.
  printf 'The complete document is embedded below under "Document content". Do not call tools or read files; if any read is denied, ignore it and answer from the embedded text.\n'
  printf 'Return ONE JSON object and nothing else (no prose, no code fence) matching this schema:\n\n'
  printf '%s' "$SCHEMA_CONTENT"
  printf '\n\nSet the top-level "reviewer" field to "%s" (it will be namespaced to the peer provider on fold-in).\n' "$REVIEWER_NAME"
  printf '\n<review-context>\n'
  printf 'Document type: %s\n' "$DOC_TYPE"
  printf 'Document path: %s\n' "$DOC_BASENAME"
  printf 'Origin: %s\n\n' "$ORIGIN"
  printf '<prior-decisions>\nRound 1 — no prior decisions.\n</prior-decisions>\n\n'
  printf 'Document content:\n'
  cat "$DOC_PATH"
  printf '\n</review-context>\n'
  [ -n "$CONTEXT_SLOT_RULES" ] && printf '\n%s\n' "$CONTEXT_SLOT_RULES"
} > "$PROMPT_FILE"
# codex-acp's only refusal option is cancel, which ends the turn.
if [ "${CROSS_MODEL_FIXED_ROUTE:-}" = codex ]; then
  printf '\nYour sandbox is read-only and no approval is available: never request escalated or out-of-sandbox permissions (for example to launch a browser, use the network, or write outside the repository). Any permission request ends this review with no result. When a check needs more access than the sandbox gives, reason from the source instead and name the unrun check in residual_risks.\n' >> "$PROMPT_FILE"
fi
chmod 600 "$PROMPT_FILE" "$MCP_CONFIG" 2>/dev/null || skip "cannot make peer scratch files private; skipping"

# --- run machinery -----------------------------------------------------------
# Every route streams the ACP session, so the idle cap is the liveness guard and
# HARD_SECS backstops a peer that stays productive past any useful budget. acpx
# gets the same budget as --timeout, but it applies that per phase, so this
# script's wall clock stays authoritative. The idle cap must exceed the peer's
# worst-case silent turn: a slow xhigh reasoning turn (Luna p95 ~242s, max
# ~419s) can go quiet past a low cap and be reaped before it answers.
#
# HARD_SECS is the ONE knob for the whole peer budget: the runner supervisor
# window and the orchestrator's shared deadline both derive from it (see
# references/cross-model-review.md), so raising it here raises all three.
IDLE_SECS="${CROSS_MODEL_IDLE_SECS:-480}"
HARD_SECS="${CROSS_MODEL_HARD_SECS:-1200}"

# Reap a backgrounded job's whole process group: TERM, then KILL after a grace.
# True while $1 is a live (non-zombie) process. kill -0 succeeds on zombies
# until wait reaps them, so idle polls must not treat zombies as still running.
# macOS/BSD often report defunct state as "Z+" (not bare "Z").
# Match peer-job-runner._pid_running: empty state after ps means not alive
# (avoids zombie spin). Fall back to kill -0 only when ps itself is missing.
peer_alive() {
  local st
  kill -0 "$1" 2>/dev/null || return 1
  if ! command -v ps >/dev/null 2>&1; then
    return 0
  fi
  # Git Bash's ps has no -o; fall back to its -p lookup, which has no zombie state.
  if ! st="$(ps -o state= -p "$1" 2>/dev/null)"; then
    ps -p "$1" >/dev/null 2>&1
    return
  fi
  st="$(printf '%s' "$st" | tr -d ' \n')"
  [ -n "$st" ] || return 1
  [ "${st#Z}" = "$st" ]
}

reap() {
  # Signal the process group and grace-poll without wait(). The caller alone
  # wait()s the leader so PEER_EXIT is the real exit status — a second
  # wait here would fail after we already reaped and mark healthy exits as
  # timed-out (#1270 Bugbot). No background KILL timer: orphaned timers can
  # hit recycled PIDs under bun --parallel.
  local pid="$1" grp
  if kill -TERM -- -"$pid" 2>/dev/null; then grp=1; else kill -TERM "$pid" 2>/dev/null || true; grp=0; fi
  for _ in 1 2 3 4 5; do
    if ! peer_alive "$pid"; then
      # Leader exited/zombied — sweep any group survivors; caller wait()s.
      [ "$grp" = 1 ] && kill -KILL -- -"$pid" 2>/dev/null || true
      return 0
    fi
    sleep 1
  done
  if [ "$grp" = 1 ]; then kill -KILL -- -"$pid" 2>/dev/null; else kill -KILL "$pid" 2>/dev/null; fi
}

# TERM/INT: reap the live peer group, then exit cleanly (HUP remains ignored).
on_term() {
  if [ -n "${_HEARTBEAT_PID:-}" ]; then
    stop_heartbeat
  fi
  if [ -n "${ACTIVE_PEER_PID:-}" ]; then
    log "received TERM/INT; reaping peer process group $ACTIVE_PEER_PID"
    _term_peer="$ACTIVE_PEER_PID"
    reap "$_term_peer" 2>/dev/null || true
    # reap only signals the group; wait reaps the leader so it cannot orphan.
    wait "$_term_peer" 2>/dev/null || true
    ACTIVE_PEER_PID=""
  fi
  exit 0
}
trap 'on_term' TERM INT

# Build the CMD array for a route (bash 3.2-safe: no mapfile).
build_cmd() {
  CMD=()
  # NUL-delimited so a token containing spaces or newlines stays ONE argv element.
  while IFS= read -r -d '' tok; do CMD+=("$tok"); done < <(adapter_argv "$1")
}

# --- liveness heartbeat -----------------------------------------------------
# The peer CLI streams into $PEERLOG (private), so nothing reaches this script's
# own stdout/stderr during a long model call. An outer supervisor that watches
# THIS process's output for liveness (the peer-job runner's out.log byte-growth
# idle window) would mistake a healthy multi-minute run for a wedge. A background
# writer emits one stderr line every CROSS_MODEL_HEARTBEAT_SECS (default 60s) so
# that liveness is visible; it is torn down as soon as the foreground wait returns,
# so it adds no latency to a fast run. Keep this block byte-identical across
# cross-model-adversarial-review.sh and cross-model-doc-review.sh (kernel parity).
_HEARTBEAT_PID=""
start_heartbeat() {
  local every="${CROSS_MODEL_HEARTBEAT_SECS:-60}" parent_pid="$$"
  # Floor to 1s: a non-numeric or 0 value would make `sleep` return instantly and
  # spin the loop, flooding out.log into the runner's byte cap.
  case "$every" in ''|*[!0-9]*) every=60 ;; esac; [ "$every" -lt 1 ] && every=1
  _HEARTBEAT_READY=0
  trap '_HEARTBEAT_READY=1' USR1
  # Callers restore set +m after launching the peer, so without this the
  # heartbeat inherits the worker pgid and kill -- -PID cannot reach the sleep.
  local prev_m; case "$-" in *m*) prev_m=1;; *) prev_m=0;; esac
  set -m
  ( local t0 n sleeper=""
    trap 'kill "${sleeper:-}" 2>/dev/null || true; exit 0' TERM INT
    kill -USR1 "$parent_pid"
    t0="$(date +%s)"
    while kill -0 "$parent_pid" 2>/dev/null; do
      sleep "$every" & sleeper=$!
      wait "$sleeper" 2>/dev/null || exit 0
      sleeper=""
      kill -0 "$parent_pid" 2>/dev/null || break
      n="$(date +%s)"; log "peer alive ($(( n - t0 ))s elapsed)"
    done ) &
  _HEARTBEAT_PID=$!
  [ "$prev_m" = 0 ] && set +m
  while [ "$_HEARTBEAT_READY" != 1 ] && kill -0 "$_HEARTBEAT_PID" 2>/dev/null; do sleep 0.01 || true; done
  trap - USR1
}
stop_heartbeat() {
  if [ -n "$_HEARTBEAT_PID" ]; then
    # Leader-only TERM is deferred until the inner `wait $sleeper` returns, so
    # the default 60s interval would block this wait. Signal the process group.
    kill -- -"$_HEARTBEAT_PID" 2>/dev/null || kill "$_HEARTBEAT_PID" 2>/dev/null || true
    wait "$_HEARTBEAT_PID" 2>/dev/null || true
  fi
  _HEARTBEAT_PID=""
}

run_peer_cmd() {   # CMD already built for PEER_ROUTE; streams to PEERLOG, diagnostics to PEERERR
  local prev; case "$-" in *m*) prev=1;; *) prev=0;; esac
  SESSION_STALLED=false
  set -m
  # Start npx from private scratch: npx resolves packages from its working
  # directory's node_modules and .npmrc first, and acpx gets the agent's cwd from --cwd.
  ( cd "$(dirname "$PEERLOG")" && exec "${CMD[@]}" ) < /dev/null > "$PEERLOG" 2>"$PEERERR" &
  local pid=$!
  ACTIVE_PEER_PID="$pid"
  [ "$prev" = 0 ] && set +m
  start_heartbeat
  local start last=-1 lastchg now size session=open
  [ "$PEER_ROUTE" = antigravity ] && session=starting
  start="$(date +%s)"; lastchg="$start"
  while peer_alive "$pid"; do
    now="$(date +%s)"; size="$(wc -c <"$PEERLOG" 2>/dev/null || echo 0)"
    [ "$size" != "$last" ] && { last="$size"; lastchg="$now"; }
    if [ $(( now - lastchg )) -ge "$IDLE_SECS" ]; then
      log "peer output idle ${IDLE_SECS}s; reaping peer process group"; reap "$pid"; break
    fi
    if [ $(( now - start )) -ge "$HARD_SECS" ]; then
      log "peer exceeded hard cap ${HARD_SECS}s; reaping peer process group"; reap "$pid"; break
    fi
    if [ "$session" != open ] && [ $(( now - start )) -ge "$ACPX_SESSION_START_SECS" ]; then
      session="$(acpx_session_state "$PEERLOG")"
      if [ "$session" = pending ]; then
        SESSION_STALLED=true
        log "Antigravity opened no session within ${ACPX_SESSION_START_SECS}s; reaping peer process group"; reap "$pid"; break
      fi
    fi
    sleep 1
  done
  wait "$pid" 2>/dev/null
  PEER_EXIT=$?
  # Sweep any survivor the provider left in its OWN process group. `set -m` puts
  # the provider in a separate pgid, and on a clean worker exit the runner's
  # final sweep only kills the worker's pgid while a group-orphan reparents off
  # the worker's process tree -- so it must be reaped here, where the pgid is
  # known. reap() returns immediately when the group is already empty.
  reap "$pid" 2>/dev/null || true
  stop_heartbeat
  ACTIVE_PEER_PID=""
}

resolve_python() {
  for c in python3 python py; do
    command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { printf '%s\n' "$c"; return; }
  done
}

# Decode each {...} object in raw stdout via raw_decode (string/escape-aware,
# unlike brace counting) and keep the last one shaped like findings. Envelope
# routes nest that object inside a JSON *string* field, so string values that
# could hold one are re-scanned rather than skipped.
recover_findings_json() {   # <logfile> <outfile>
  local py="${PY_BIN:-}"
  [ -n "$py" ] || return 1
  "$py" - "$1" "$2" <<'PY' 2>/dev/null
import sys, json
txt = open(sys.argv[1], encoding="utf-8", errors="replace").read()
# Any selectable object carries a `findings` key; if the raw text has none,
# there is nothing to recover. Skip the scan — raw_decode probing every `{` is
# O(n^2) on brace-dense non-findings stdout (error/crash dumps). Match the bare
# word, not `"findings"`: nested inside an envelope's JSON string the key
# arrives escaped as \"findings\", which the quoted form does not match.
if 'findings' not in txt: sys.exit(0)
dec = json.JSONDecoder()
# (obj, depth) — depth>0 means recovered from inside a JSON string (envelope .text)
found = []

def scan(text, depth):
    i = 0
    while True:
        j = text.find('{', i)
        if j < 0: break
        try:
            obj, end = dec.raw_decode(text, j)
        except Exception:
            i = j + 1
            continue
        if isinstance(obj, dict):
            # structuredOutput is grok-cli's spelling of the same field.
            for cand in (obj, obj.get("structured_output"), obj.get("structuredOutput")):
                if isinstance(cand, dict) and isinstance(cand.get("findings"), list):
                    found.append((cand, depth))
            # An envelope route (grok-cli's `.text`) returns the review as a JSON
            # *string*, whose `{` were never candidates here — raw_decode consumed
            # the envelope whole and moved past it. Re-scan its strings so a
            # wrapped review is recovered instead of reported as "no usable
            # output". Unconditional: an envelope can carry its own empty
            # `findings` beside the string holding the real one. The `findings`
            # substring test bounds the nested scan's cost.
            if depth < 3:
                for v in obj.values():
                    if isinstance(v, str) and 'findings' in v:
                        scan(v, depth + 1)
        i = end

scan(txt, 0)
# Nested (string-unwrapped) candidates are the grok .text stub case: order of
# empty vs populated is not guaranteed, so prefer a populated review. Top-level
# sequential objects (codex/noisy stdout) keep last-shaped-wins — a final
# findings:[] after an earlier draft must not revive the draft.
nested = [o for o, d in found if d > 0]
top = [o for o, d in found if d == 0]
if nested:
    nested_pick = next((o for o in reversed(nested) if o["findings"]), nested[-1])
    if nested_pick["findings"]:
        best = nested_pick
    elif top:
        best = top[-1]
    else:
        best = nested_pick
elif top:
    best = top[-1]
else:
    best = None
if best is not None: open(sys.argv[2], "w").write(json.dumps(best))
PY
  [ -s "$2" ]
}

bounded_failure_evidence() {   # <logfile>; bounded head+tail of a plain-text log
  local path="$1" evidence
  # bash 3.2 rewrites newlines in a large string superlinearly, so read only the
  # ends of a long log instead of the whole file.
  if [ "$(wc -c <"$path")" -le 600 ]; then evidence="$(cat "$path")"
  else IFS= read -r -d '' -n 300 evidence <"$path"; evidence="$evidence ... $(tail -c 300 "$path")"; fi
  evidence="${evidence//$'\n'/ }"
  if [ "${#evidence}" -gt 300 ]; then
    evidence="${evidence:0:147} ... ${evidence: -147}"
  fi
  printf '%s' "$evidence"
}

# A transient provider-capacity response (HTTP 529), unlike an account or
# session quota. Claude's ACP adapter reports one its CLI could not ride out as
# the prompt's own error with data.errorKind "overloaded"; the other adapters
# retry overloads internally and have no distinct form, so they never match.
provider_overloaded() {
  [ "$PROVIDER_OUTCOME" = "overloaded" ]
}

acpx_refused_config_option() {   # <stream-log>
  jq -nrR '[inputs | fromjson?] as $m
    | first($m[] | select(.method == "session/set_config_option") as $req
        | select(any($m[]; .method == null and .id == $req.id and .error != null))
        | "\($req.params.configId)=\($req.params.value)") // empty' "$1" 2>/dev/null
}

# Run one route for a provider; leaves a schema-shaped (pre-normalization) $RAW_OUT on success.
# Success is the prompt's own end_turn result, not acpx's exit status.
attempt_route() {   # <provider> <route>
  local provider="$1" route="$2" outcome reason started remaining node_line cancel_reason refused models
  : > "$PEERLOG"; : > "$PEERERR"; rm -f "$RAW_OUT" "$OUT" "$TEXT_OUT"
  RUN_SUCCEEDED=false
  PROVIDER_OUTCOME="failed"
  build_cmd "$route"
  PEER_ROUTE="$route"
  log "peer run: provider=$provider route=$route model=$(route_model "$route") (effort $(route_effort "$route")) transport=$(acpx_package_spec) lens=$REVIEWER_NAME read-only least-privilege (idle ${IDLE_SECS}s / hard ${HARD_SECS}s); full document content egresses to this provider via this route"
  started="$(date +%s)"
  run_peer_cmd
  if acpx_npm_resolution_retryable "$PEERERR" "$PEERLOG" && [ "$(acpx_outcome "$PEERLOG")" = not-sent ]; then
    remaining=$(( HARD_SECS - ( $(date +%s) - started ) ))
    if [ "$remaining" -gt 0 ]; then
      log "npm could not resolve a package; retrying the same route once with fresh metadata in the ${remaining}s left (nothing was sent; npm policy unchanged)"
      ACPX_NPM_REFRESH=true
      HARD_SECS="$remaining"
      build_cmd "$route"
      run_peer_cmd
    fi
  fi
  outcome="$(acpx_outcome "$PEERLOG")"
  case "$outcome" in
    end_turn)
      RUN_SUCCEEDED=true
      PROVIDER_OUTCOME="ok"
      acpx_text "$PEERLOG" "$TEXT_OUT" && recover_findings_json "$TEXT_OUT" "$RAW_OUT"
      extract_model_receipt "$route"
      ;;
    not-sent)
      # Nothing reached the provider: npm could not fetch acpx (every route
      # fails alike), or the adapter refused before the prompt (this route only).
      reason="$(acpx_npm_failure_reason "$PEERERR")"
      if [ -n "$reason" ]; then
        PRE_EGRESS="transport unavailable (pre-egress, shared): ${reason:0:200}"
      elif [ "$SESSION_STALLED" = true ]; then
        PRE_EGRESS="$(acpx_antigravity_signin_reason)"
      else
        node_line="$(acpx_node_startup_line "$PEERERR")"
        if [ -n "$node_line" ]; then
          PRE_EGRESS="transport unavailable (pre-egress, route): ${node_line:0:200}"
        else
          reason="$(acpx_npm_failure_reason "$PEERLOG")"
          [ -n "$reason" ] || reason="$(acpx_failure_evidence "$PEERLOG")"
          refused="$(acpx_refused_config_option "$PEERLOG")"
          [ -z "$refused" ] || reason="${reason:-session option refused} (the adapter refused $refused)"
          PRE_EGRESS="transport unavailable (pre-egress, route): ${reason:-acpx exited $PEER_EXIT before sending the prompt}"
        fi
      fi
      if [ "$route" = cursor-model ]; then
        models="$(acpx_advertised_models "$PEERLOG" "$route")"
        [ -z "$models" ] || log "  peer skip evidence (advertised models): $models"
      fi
      ;;
    *)
      if [ "$outcome" = error ] && jq -eR 'fromjson? | select(.error.data.errorKind? == "overloaded")' "$PEERLOG" >/dev/null 2>&1; then
        PROVIDER_OUTCOME="overloaded"
      fi
      cancel_reason="$(acpx_permission_cancel_reason "$PEERLOG" "$PEER_EXIT")"
      if [ -n "$cancel_reason" ]; then
        log "peer run ended: $cancel_reason (acpx exit $PEER_EXIT)"
      else
        log "peer run ended with $outcome (acpx exit $PEER_EXIT)"
      fi
      ;;
  esac
}

# Run one host-resolved provider through its fixed route.
run_provider() {   # <provider>
  local provider="$1" primary="" fixed="$FIXED_ROUTE"
  local provider_deadline remaining claim
  if [ "$fixed" = cursor-model ]; then
    # Each lens has its own artifact, including the whole-document sweep.
    claim="$RUN_DIR/.claim-$REVIEWER_NAME-$provider"
    if ! mkdir "$claim" 2>/dev/null; then
      if [ -d "$claim" ]; then
        log "duplicate target '$provider' for lens $REVIEWER_NAME; skipping"
      else
        log "cannot claim target '$provider'; skipping"
      fi
      return 0
    fi
  fi
  OUT="$RUN_DIR/$REVIEWER_NAME-$provider.json"
  RAW_OUT="$SCRATCH/$REVIEWER_NAME-$provider.raw.json"
  [ -n "$fixed" ] || { log "host must resolve one fixed route before egress; skipping"; rm -f "$OUT"; return 0; }
  [ "$FIXED_TARGET" = "$provider" ] || { log "fixed route '$fixed' does not match target '$provider'; skipping"; rm -f "$OUT"; return 0; }
  if [ "$fixed" = "grok-cursor" ] && ! cursor_egress_ok; then
    log "fixed route 'grok-cursor' requires Cursor intermediary sanction; skipping"
    rm -f "$OUT"
    return 0
  fi
  primary="$fixed"
  PY_BIN="$(resolve_python)"
  [ -n "$PY_BIN" ] || { log "working Python 3 interpreter required to recover peer findings; skipping"; rm -f "$OUT"; return 0; }
  validate_model_override "$primary" || { log "model override '${CROSS_MODEL_MODEL_OVERRIDE:-}' not compatible with route '$primary'; skipping"; rm -f "$OUT"; return 0; }
  validate_effort_override "$primary" || { log "effort override '${CROSS_MODEL_EFFORT_OVERRIDE:-}' not compatible with route '$primary'; skipping"; rm -f "$OUT"; return 0; }
  case "$HARD_SECS" in
    ''|0*|*[!0-9]*) log "peer hard budget must be a positive integer; skipping"; rm -f "$OUT"; return 0 ;;
  esac
  # Per-peer empty workspace, kept SEPARATE from the shared fold-in dir (RUN_DIR)
  # and from private scratch: it is the peer's working directory, so a peer has
  # no path handle to RUN_DIR or to another lens's published artifact from it.
  PEER_WORKDIR="$(mktemp -d "${TMPDIR:-/tmp}/xmodel-doc-peer-XXXXXX")" || { PEER_WORKDIR=""; log "provider $provider workspace isolation unavailable; skipping"; rm -f "$OUT"; return 0; }
  acpx_preflight "$primary" "$PEER_WORKDIR" || { log "transport unavailable (pre-egress, $ACPX_SCOPE): $ACPX_UNAVAILABLE"; rm -f "$OUT"; return 0; }
  if [ "$primary" = claude ]; then
    CLAUDE_WRAPPER="$(acpx_claude_wrapper "$SCRATCH")" || { log "transport unavailable (pre-egress, route): cannot prepare the Claude --safe-mode launcher"; rm -f "$OUT"; return 0; }
  fi
  if [ "$primary" = antigravity ]; then
    GEMINI_HOME_DIR="$(acpx_antigravity_home "$SCRATCH")" || { log "transport unavailable (pre-egress, route): cannot prepare a private Antigravity home"; rm -f "$OUT"; return 0; }
    if ! acpx_antigravity_legacy; then
      AGY_WRAPPER="$(acpx_agy_wrapper "$SCRATCH" "$GEMINI_HOME_DIR")" || { log "transport unavailable (pre-egress, route): cannot prepare the agy ACP launcher"; rm -f "$OUT"; return 0; }
    fi
  fi
  if [ "$primary" = pi ]; then
    PI_WRAPPER="$(acpx_pi_wrapper "$SCRATCH" --no-tools --no-mcp)" || { log "transport unavailable (pre-egress, route): cannot prepare the no-tool Pi launcher"; rm -f "$OUT"; return 0; }
  fi
  # Track the route that actually produced the fold-in, so the artifact records
  # whether a grok return went out directly (grok-cli -> xAI) or through Cursor
  # (grok-cursor -> Cursor also received the full document). The <lens>-<provider>
  # filename alone cannot encode that intermediary.
  ACTUAL_ROUTE="$primary"
  provider_deadline=$(( $(date +%s) + HARD_SECS ))
  PRE_EGRESS=""
  attempt_route "$provider" "$primary"
  # A configured model is exact; only the editorial Argon request falls back.
  if [ "$primary" = antigravity ] && [ "$(route_model antigravity)" = "$M_ANTIGRAVITY" ] &&
     [ "${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" != antigravity ]; then
    case "$PRE_EGRESS" in
      *"did not advertise"*)
        # The fallback shares the original deadline, as the overload retry does.
        remaining=$(( provider_deadline - $(date +%s) ))
        if [ "$remaining" -gt 0 ]; then
          ANTIGRAVITY_MODEL="$(acpx_antigravity_fallback_model "$PEERLOG" "$M_ANTIGRAVITY_FALLBACK")"
          log "Antigravity does not offer $M_ANTIGRAVITY on this account; falling back to $ANTIGRAVITY_MODEL"
          PRE_EGRESS=""
          HARD_SECS="$remaining"
          attempt_route "$provider" "$primary"
        fi
        ;;
    esac
  fi
  # A configured model is exact; only the editorial Opus request falls back.
  if [ "$primary" = claude ] && [ -z "$CLAUDE_MODEL" ] &&
     [ "${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" != claude ]; then
    case "$PRE_EGRESS" in
      *"did not advertise"*)
        remaining=$(( provider_deadline - $(date +%s) ))
        if [ "$remaining" -gt 0 ]; then
          log "Claude does not offer $M_CLAUDE on this account; falling back to $M_CLAUDE_FALLBACK"
          CLAUDE_MODEL="$M_CLAUDE_FALLBACK"
          PRE_EGRESS=""
          HARD_SECS="$remaining"
          attempt_route "$provider" "$primary"
        fi
        ;;
    esac
  fi
  while [ "$primary" = codex ] && [ -n "$PRE_EGRESS" ]; do
    remaining=$(( provider_deadline - $(date +%s) ))
    [ "$remaining" -gt 0 ] || break
    case "$PRE_EGRESS" in
      *"did not advertise"*)
        [ -z "$CODEX_MODEL" ] && [ "${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}" != codex ] || break
        log "Codex does not offer $M_CODEX on this account; falling back to $M_CODEX_FALLBACK"
        CODEX_MODEL="$M_CODEX_FALLBACK" ;;
      *)
        [ -z "$CODEX_EFFORT_DROPPED" ] && [ -z "${CROSS_MODEL_EFFORT_OVERRIDE:-}" ] &&
          [ "$(acpx_refused_config_option "$PEERLOG")" = "reasoning_effort=$(route_effort codex)" ] || break
        log "Codex refused reasoning_effort=$(route_effort codex) for $(route_model codex) on this account; retrying once at the account's default effort"
        CODEX_EFFORT_DROPPED=1 ;;
    esac
    PRE_EGRESS=""
    HARD_SECS="$remaining"
    attempt_route "$provider" "$primary"
  done
  if [ -n "$PRE_EGRESS" ]; then
    log "$PRE_EGRESS"
    rm -f "$OUT"
    return 0
  fi
  if [ ! -s "$RAW_OUT" ] && provider_overloaded; then
    remaining=$(( provider_deadline - $(date +%s) ))
    if [ "$remaining" -le "$TRANSIENT_RETRY_DELAY_SECS" ]; then
      log "provider overload 529; shared peer budget spent, not retrying"
    else
      log "provider overload 529; retrying same route once after ${TRANSIENT_RETRY_DELAY_SECS}s"
      sleep "$TRANSIENT_RETRY_DELAY_SECS"
      remaining=$(( provider_deadline - $(date +%s) ))
      if [ "$remaining" -gt 0 ]; then
        HARD_SECS="$remaining"
        attempt_route "$provider" "$primary"
        [ -z "$PRE_EGRESS" ] || log "$PRE_EGRESS"
      fi
    fi
  fi

  # --- normalize + validate against the synthesis reviewer-return contract ---
  # Force reviewer = <reviewer-name>-<provider>; backfill soft arrays; drop the
  # file if findings is not an array. Peer findings fold in as a corroboration
  # signal only -- synthesis (references/synthesis-and-presentation.md) never
  # auto-applies them and caps the cross-model bonus at one anchor step.
  # Downgrade any peer finding's autofix_class from safe_auto to gated_auto: the
  # no-silent-fixes rule forbids a peer from granting silent-apply authority, and enforcing it here (not
  # only in synthesis prose) means a peer cannot self-authorize a Phase 4 auto-apply
  # regardless of what it returns. gated_auto preserves the peer's proposed fix but
  # routes it through user confirmation.
  # Publish ONLY the normalized OUT into RUN_DIR. RAW_OUT lives in private scratch
  # and is never a fold-in artifact — if this script dies before normalize
  # (orphaned launch), synthesis finds no .json in RUN_DIR.
  rm -f "$OUT"
  if [ "$RUN_SUCCEEDED" = true ] && [ -s "$RAW_OUT" ]; then
    _norm="$SCRATCH/normalized.json"
    case "$ACTUAL_ROUTE:$MODEL_ACTUAL" in
      cursor:*) _target_family="unknown" ;;
      cursor-model:*) _target_family="$(cursor_model_serving_family "$(route_model "$ACTUAL_ROUTE")" "$MODEL_ACTUAL")" ;;
      composer:unverified|grok-cursor:unverified) _target_family="unknown" ;;
      *) _target_family="$(target_serving_family "$provider")" ;;
    esac
    _independent=false
    [ "$HOST_PROVIDER" != "unknown" ] && [ "$_target_family" != "unknown" ] && [ "$HOST_PROVIDER" != "$_target_family" ] && _independent=true
    if jq --arg r "$REVIEWER_NAME-$provider" --arg route "$ACTUAL_ROUTE" \
         --arg target "$provider" --arg harness "$(route_harness "$ACTUAL_ROUTE")" \
         --arg family "$_target_family" --argjson independent "$_independent" \
         --arg mreq "$(route_model "$ACTUAL_ROUTE")" --arg mact "$MODEL_ACTUAL" \
         --arg ereq "$(route_effort "$ACTUAL_ROUTE")" \
         'if (.findings|type)=="array"
          then { reviewer: $r,
                 cross_model_route: $route,
                 cross_model_target: $target,
                 cross_model_harness: $harness,
                 serving_family: $family,
                 independence_verified: $independent,
                 model_requested: $mreq,
                 model_actual: $mact,
                 effort_requested: $ereq,
                 findings: [ .findings[] | if (.autofix_class? == "safe_auto") then .autofix_class = "gated_auto" else . end ],
                 residual_risks: (.residual_risks // []),
                 deferred_questions: (.deferred_questions // []) }
          else empty end' \
         "$RAW_OUT" > "$_norm" 2>/dev/null; then
      mv "$_norm" "$OUT"
    else
      rm -f "$_norm"
    fi
    rm -f "$RAW_OUT"
  fi
  if [ -s "$OUT" ] && jq -e '(.reviewer|type=="string") and (.findings|type=="array") and (.residual_risks|type=="array") and (.deferred_questions|type=="array")' "$OUT" >/dev/null 2>&1; then
    n="$(jq '.findings | length' "$OUT" 2>/dev/null || echo '?')"
    log "wrote $n finding(s) to $OUT (reviewer $REVIEWER_NAME-$provider)"
  else
    log "provider $provider produced no usable schema-shaped output; skipping fold-in"
    # Surface bounded peer output so the orchestrator can
    # reason about WHY it was skipped (quota/usage-limit exhaustion vs an ordinary
    # empty review) and, in a repeated-pass session, deprioritize an exhausted
    # route. Harness-agnostic: the agent classifies from the text; this only makes
    # the evidence visible in out.log. Provider errors arrive as ACP error
    # messages or as reply text on stdout; npm and adapter diagnostics on stderr.
    _pt="$(acpx_permission_cancel_reason "$PEERLOG" "$PEER_EXIT")"
    [ -n "$_pt" ] || _pt="$(acpx_failure_evidence "$PEERLOG")"
    [ -n "$_pt" ] && log "  peer skip evidence: $_pt"
    _pr="$(acpx_reply_evidence "$PEERLOG")"
    [ -n "$_pr" ] && log "  peer skip evidence (reply): $_pr"
    _pm="$(acpx_advertised_models "$PEERLOG" "$PEER_ROUTE")"
    [ -n "$_pm" ] && log "  peer skip evidence (advertised models): $_pm"
    if [ -s "$PEERERR" ]; then
      _pe="$(bounded_failure_evidence "$PEERERR")"
      log "  peer skip evidence (stderr): $_pe"
    fi
    rm -f "$OUT" "$RAW_OUT"
  fi
  # Tear down the per-peer workspace (never RUN_DIR, which holds the published OUT).
  [ -n "$PEER_WORKDIR" ] && rm -rf "$PEER_WORKDIR"
  PEER_WORKDIR=""
}

# --- run the host-sanctioned fixed target -----------------------------------
# Discovery preserves caller order and MAX_PEERS, but live egress is already
# frozen to one route. Dispatch that route's target directly so a later eligible
# candidate is not discarded by the discovery-order cap. run_provider never
# changes recipients after dispatch.
if [ -n "$FIXED_TARGET" ]; then
  case " $SELECTED " in
    *" $FIXED_TARGET "*) run_provider "$FIXED_TARGET" ;;
    *) log "fixed route '$FIXED_ROUTE' target '$FIXED_TARGET' is not an eligible reachable candidate; skipping" ;;
  esac
else
  log "host must resolve one fixed route before egress; skipping"
fi
exit 0
