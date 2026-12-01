#!/usr/bin/env bash
# Run one pre-sanctioned, write-capable implementation route in a controller-
# supplied detached workspace. The adapter never creates worktrees, changes
# recipients, integrates output, or retries through another route.
#
# Every route reaches its agent through acpx (the Agent Client Protocol
# client), which prints the JSON-RPC stream; one parser reads every route.
#
# Usage:
#   cross-model-work.sh <authorization-json> <workspace> <unit-packet> <expected-packet-sha256> <result-dir>
#
# Routes: codex | claude | grok-cli | cursor | cursor-model | composer | grok-cursor | opencode | antigravity | pi
# Output: <result-dir>/implementation-result.json and redacted adapter.log
# Exit: 0 host-resolvable terminal result, 1 failed/schema-invalid, 2 unavailable
#
# Introspection (no model call):
#   cross-model-work.sh --emit-target <route> <model>
#   cross-model-work.sh --emit-adapter <route>
#   cross-model-work.sh --check-model <antigravity|cursor-model> <model>
#     opens a session for <model> without sending a prompt; exit 0
#     when the account offers it, exit 2 with the reason on stderr otherwise

set -uo pipefail
umask 077

# Prefer the runner-exported interpreter (sys.executable via CE_PEER_PYTHON),
# else probe execution — Windows Store's python3 stub satisfies `command -v`
# then exits nonzero (see resolve-python convention / #1247).
PY="${CE_PEER_PYTHON:-}"
if [ -z "$PY" ]; then
  PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"
fi
[ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; }

# Cursor's ACP server offers one preset per model and rejects effort variants,
# so grok-cursor runs at high/fast and composer at its fast tier.
M_GROK_CURSOR="grok-4.7[context=256k,reasoning_effort=high,fast=true]"
M_COMPOSER="composer-2.5[fast=true]"
M_ANTIGRAVITY="gemini-4-argon"

log() { printf '[cross-model-work] %s\n' "$*" >&2; }

route_target() {
  case "$1" in
    codex|claude|cursor|composer|antigravity) printf '%s' "$1" ;;
    grok-cli|grok-cursor) printf 'grok' ;;
    opencode) printf 'opencode' ;;
    cursor-model) cursor_model_target "${CE_WORK_MODEL_OVERRIDE:-}" ;;
    pi) printf 'pi' ;;
    *) return 1 ;;
  esac
}

route_harness() {
  case "$1" in
    codex) printf 'codex' ;;
    claude) printf 'claude' ;;
    grok-cli) printf 'grok' ;;
    cursor|composer|grok-cursor|cursor-model) printf 'cursor-agent' ;;
    opencode) printf 'opencode' ;;
    antigravity) printf 'antigravity' ;;
    pi) printf 'pi' ;;
    *) return 1 ;;
  esac
}

route_model() {
  local route="$1" target override="${CE_WORK_MODEL_OVERRIDE:-}"
  if [ -n "${MODEL_REQUESTED:-}" ]; then
    printf '%s' "$MODEL_REQUESTED"
    return
  fi
  if [ "$route" = cursor-model ]; then
    validate_cursor_model_override "$override" "${CE_WORK_MODEL_OVERRIDE_TARGET:-}" || return 1
    cursor_model_base_id "$override"
    return
  fi
  target="$(route_target "$route")" || return 1
  if [ -n "$override" ] && [ "${CE_WORK_MODEL_OVERRIDE_TARGET:-}" = "$target" ]; then
    printf '%s' "$override"
    return
  fi
  case "$route" in
    codex|claude|grok-cli|cursor) printf 'auto' ;;
    grok-cursor) printf '%s' "$M_GROK_CURSOR" ;;
    composer) printf '%s' "$M_COMPOSER" ;;
    opencode|pi) printf 'auto' ;;
    antigravity) printf '%s' "$M_ANTIGRAVITY" ;;
  esac
}

route_available() {
  case "$1" in
    codex) command -v codex >/dev/null 2>&1 ;;
    claude) command -v claude >/dev/null 2>&1 ;;
    grok-cli) command -v grok >/dev/null 2>&1 ;;
    cursor|composer|grok-cursor|cursor-model) command -v cursor-agent >/dev/null 2>&1 ;;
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

# Cursor routes take Cursor's ACP model ids, which may carry a bracketed preset
# (grok-4.7[context=256k,reasoning_effort=high,fast=true]); the family rule
# applies to the id before the bracket.
CURSOR_MODEL_RE='^([A-Za-z0-9][A-Za-z0-9._:/-]*)(\[[A-Za-z0-9._=,:-]*\])?$'

validate_model_override() {
  local route="$1" override="${CE_WORK_MODEL_OVERRIDE:-}" override_target="${CE_WORK_MODEL_OVERRIDE_TARGET:-}" target base
  if [ "$route" = cursor-model ]; then
    validate_cursor_model_override "$override" "$override_target"
    return
  fi
  [ -n "$override" ] || { [ -z "$override_target" ]; return; }
  case "$override_target" in
    codex|claude|grok|cursor|composer|opencode|antigravity|pi) ;;
    *) return 1 ;;
  esac
  target="$(route_target "$route")" || return 1
  [ "$override_target" = "$target" ] || return 0
  if [ "$route" = cursor ]; then
    [ "$override" = auto ] || { log "route 'cursor' uses Auto; pin a model on 'cursor-model'"; return 1; }
    return 0
  fi
  base="$override"
  case "$route" in
    composer|grok-cursor)
      [[ "$override" =~ $CURSOR_MODEL_RE ]] || return 1
      base="${BASH_REMATCH[1]}"
      ;;
  esac
  case "$route:$base" in
    codex:gpt-*|codex:o[0-9]*|claude:fable|claude:opus|claude:sonnet|claude:haiku|claude:claude-*|grok-cli:grok-*|grok-cursor:grok-*|grok-cursor:cursor-grok-*|composer:composer-*|opencode:*/*|pi:*/*) ;;
    antigravity:gemini-*) [[ "$base" =~ ^gemini-[A-Za-z0-9._-]+$ ]] || return 1 ;;
    *) return 1 ;;
  esac
}

# Accept an effort only where the route's ACP adapter exposes an effort option
# and lists the value (claude effort, codex and grok reasoning_effort, checked
# 2026-10-06 through acpx 0.19.4; antigravity thinking_level, checked
# 2026-10-14; opencode 2.x effort, checked 2026-10-23). Codex and OpenCode
# levels vary per model, and OpenCode 1.x has no effort option, so a listed
# level can still be refused before the prompt is sent. Cursor fixes effort in
# the model preset and the Pi route sets no thinking level, so any effort there
# makes the route unavailable instead of being dropped.
validate_effort_override() {
  local route="$1" effort="${EFFORT_REQUESTED:-}"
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

# The worker runs in the prepared workspace with every permission request
# approved. Each adapter runs in its write-capable mode (codex agent, claude
# default, cursor agent, opencode build, antigravity auto_edit, since its
# default mode waits on approvals that never come; pi asks for none); none of
# them confines writes to the workspace, which references/cross-model-execution.md
# records per route. Codex, Claude, and Antigravity run at high effort and native Grok
# at xhigh unless the authorization requests another level.
adapter_argv() {
  local route="$1" model
  acpx_agent "$route" >/dev/null || return 1
  model="$(route_model "$route")" || return 1
  acpx_base_argv "$route" "$WORKSPACE" "$MCP_CONFIG" "$ACPX_TIMEOUT" "$CLAUDE_WRAPPER" "$GEMINI_HOME_DIR" "$PI_WRAPPER"
  printf '%s\0' --approve-all
  [ "$model" = auto ] || printf '%s\0' --model "$model"
  acpx_agent_argv "$route" "${AGY_WRAPPER:-}"
  case "$route" in
    codex) printf '%s\0' --config-option mode=agent --config-option "reasoning_effort=${EFFORT_REQUESTED:-high}" ;;
    # Claude otherwise starts in the user's default permission mode.
    claude) printf '%s\0' --config-option mode=default --config-option "effort=${EFFORT_REQUESTED:-high}" ;;
    grok-cli) printf '%s\0' --config-option "reasoning_effort=${EFFORT_REQUESTED:-xhigh}" ;;
    cursor|composer|grok-cursor|cursor-model) printf '%s\0' --config-option mode=agent ;;
    opencode) printf '%s\0' --config-option mode=build
      [ -z "${EFFORT_REQUESTED:-}" ] || printf '%s\0' --config-option "effort=$EFFORT_REQUESTED" ;;
    antigravity)
      if acpx_antigravity_legacy; then
        printf '%s\0' --config-option mode=auto_edit --config-option "thinking_level=${EFFORT_REQUESTED:-high}"
      else
        printf '%s\0' --config-option mode=accept-edits --config-option "thought_level=${EFFORT_REQUESTED:-high}"
      fi ;;
  esac
  printf '%s\0' --file "$PROMPT_FILE"
}

ACPX_TIMEOUT="${CE_PEER_HARD_SECS:-7200}"
case "$ACPX_TIMEOUT" in ''|0|*[!0-9]*) ACPX_TIMEOUT=7200 ;; esac

if [ "${1:-}" = "--emit-adapter" ]; then
  WORKSPACE="<workspace>"
  PROMPT_FILE="<prompt-file>"
  MCP_CONFIG="<mcp-config>"
  CLAUDE_WRAPPER="<claude-safe-mode-wrapper>"
  GEMINI_HOME_DIR="<gemini-home>"
  AGY_WRAPPER="<agy-acp-wrapper>"
  PI_WRAPPER="<pi-wrapper>"
  ROUTE="${2:-}"
  if [ "$ROUTE" = cursor-model ]; then
    CE_WORK_MODEL_OVERRIDE="${CROSS_MODEL_MODEL_OVERRIDE:-}"
    CE_WORK_MODEL_OVERRIDE_TARGET="${CROSS_MODEL_MODEL_OVERRIDE_TARGET:-}"
  fi
  EFFORT_REQUESTED="${CROSS_MODEL_EFFORT_OVERRIDE:-}"
  validate_model_override "$ROUTE" || {
    printf "model override '%s' not compatible with route '%s'\n" "${CE_WORK_MODEL_OVERRIDE:-}" "$ROUTE" >&2
    exit 2
  }
  validate_effort_override "$ROUTE" || {
    printf "effort override '%s' not compatible with route '%s'\n" "$EFFORT_REQUESTED" "$ROUTE" >&2
    exit 2
  }
  adapter_argv "$ROUTE" >/dev/null 2>&1 || { printf "unknown route '%s'\n" "$ROUTE" >&2; exit 2; }
  adapter_argv "$ROUTE" | tr '\0' ' '
  printf '\n'
  exit 0
fi

build_acpx_environment() {
  local name
  MIN_ENV=(env -i "PATH=$PATH" "PYTHONDONTWRITEBYTECODE=1")
  [ -n "${HOME:-}" ] && MIN_ENV+=("HOME=$HOME")
  [ -n "${USER:-}" ] && MIN_ENV+=("USER=$USER")
  [ -n "${TMPDIR:-}" ] && MIN_ENV+=("TMPDIR=$TMPDIR")
  [ -n "${LANG:-}" ] && MIN_ENV+=("LANG=$LANG")
  [ -n "${LC_ALL:-}" ] && MIN_ENV+=("LC_ALL=$LC_ALL")
  [ -n "${XDG_CONFIG_HOME:-}" ] && MIN_ENV+=("XDG_CONFIG_HOME=$XDG_CONFIG_HOME")
  # npm reads its config file for authentication.
  for name in npm_config_cache NPM_CONFIG_CACHE npm_config_registry NPM_CONFIG_REGISTRY npm_config_userconfig NPM_CONFIG_USERCONFIG \
    npm_config_min_release_age NPM_CONFIG_MIN_RELEASE_AGE npm_config_before NPM_CONFIG_BEFORE \
    npm_config_min_release_age_exclude NPM_CONFIG_MIN_RELEASE_AGE_EXCLUDE; do
    [ -n "${!name:-}" ] && MIN_ENV+=("$name=${!name}")
  done
  # Preserve route-specific config-directory pointers so existing CLI-native login
  # remains reachable. Credential-bearing API-key variables are intentionally not
  # forwarded; the worker gets paths to the CLI's own auth store, not secrets.
  case "$1" in
    codex) [ -n "${CODEX_HOME:-}" ] && MIN_ENV+=("CODEX_HOME=$CODEX_HOME") ;;
    claude) [ -n "${CLAUDE_CONFIG_DIR:-}" ] && MIN_ENV+=("CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR") ;;
    grok-cli) [ -n "${GROK_CONFIG_HOME:-}" ] && MIN_ENV+=("GROK_CONFIG_HOME=$GROK_CONFIG_HOME") ;;
    opencode)
      [ -n "${OPENCODE_CONFIG_DIR:-}" ] && MIN_ENV+=("OPENCODE_CONFIG_DIR=$OPENCODE_CONFIG_DIR")
      [ -n "${OPENCODE_CONFIG:-}" ] && MIN_ENV+=("OPENCODE_CONFIG=$OPENCODE_CONFIG")
      ;;
    cursor|composer|grok-cursor|cursor-model)
      [ -n "${CURSOR_CONFIG_DIR:-}" ] && MIN_ENV+=("CURSOR_CONFIG_DIR=$CURSOR_CONFIG_DIR")
      ;;
    pi) [ -n "${PI_CODING_AGENT_DIR:-}" ] && MIN_ENV+=("PI_CODING_AGENT_DIR=$PI_CODING_AGENT_DIR") ;;
  esac
}

SIGN_IN_STALL_REASON="$(acpx_antigravity_signin_reason)"

# acpx checks --model before any prompt, so opening a session answers whether
# the account offers the model. acpx records the session under $HOME/.acpx; the
# check deletes that record, and the directories when it created them. A scratch
# HOME is not an option: the runtime then never opens the session.
if [ "${1:-}" = "--check-model" ]; then
  ROUTE="${2:-}"
  CE_WORK_MODEL_OVERRIDE="${3:-}"
  case "$ROUTE" in
    antigravity|cursor-model) ;;
    *) printf "no model check for route '%s'\n" "$ROUTE" >&2; exit 2 ;;
  esac
  CE_WORK_MODEL_OVERRIDE_TARGET="$ROUTE"
  validate_model_override "$ROUTE" && [ -n "$CE_WORK_MODEL_OVERRIDE" ] || {
    printf "model '%s' not compatible with route '%s'\n" "$CE_WORK_MODEL_OVERRIDE" "$ROUTE" >&2
    exit 2
  }
  CHECK_MODEL="$CE_WORK_MODEL_OVERRIDE"
  [ "$ROUTE" != cursor-model ] || CHECK_MODEL="$(cursor_model_base_id "$CHECK_MODEL")"
  command -v jq >/dev/null 2>&1 || { echo "transport unavailable (pre-egress, shared): jq not found; the ACP stream is read with jq" >&2; exit 2; }
  CHECK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/ce-work-model-check-XXXXXX")" || exit 2
  CHECK_PID=""
  ACPX_STATE="${HOME:-}/.acpx"
  ACPX_STATE_EXISTED=false; [ -d "$ACPX_STATE" ] && ACPX_STATE_EXISTED=true
  # Every exit path stops the detached acpx group (TERM, then KILL) and removes
  # what the check created.
  check_cleanup() {
    local i
    # Probe the whole group, not the leader: acpx can exit and leave the
    # runtime running in its group.
    if [ -n "$CHECK_PID" ] && kill -0 -- -"$CHECK_PID" 2>/dev/null; then
      kill -TERM -- -"$CHECK_PID" 2>/dev/null
      for i in 1 2 3 4 5; do kill -0 -- -"$CHECK_PID" 2>/dev/null || break; sleep 1; done
      kill -KILL -- -"$CHECK_PID" 2>/dev/null || true
    fi
    rm -rf "$CHECK_DIR"
    [ "$ACPX_STATE_EXISTED" = true ] || { rmdir "$ACPX_STATE/sessions" "$ACPX_STATE" 2>/dev/null || true; }
  }
  trap check_cleanup EXIT
  trap 'exit 130' INT TERM HUP QUIT
  mkdir "$CHECK_DIR/cwd" || exit 2
  acpx_preflight "$ROUTE" "$CHECK_DIR/cwd" || {
    printf 'transport unavailable (pre-egress, %s): %s\n' "$ACPX_SCOPE" "$ACPX_UNAVAILABLE" >&2
    exit 2
  }
  GEMINI_HOME_DIR=""
  AGY_WRAPPER=""
  if [ "$ROUTE" = antigravity ]; then
    GEMINI_HOME_DIR="$(acpx_antigravity_home "$CHECK_DIR")" || { echo "cannot prepare a private Antigravity home" >&2; exit 2; }
    if ! acpx_antigravity_legacy; then
      AGY_WRAPPER="$(acpx_agy_wrapper "$CHECK_DIR" "$GEMINI_HOME_DIR")" || { echo "cannot prepare the agy ACP launcher" >&2; exit 2; }
    fi
  fi
  # Match the Cursor dispatch account without forwarding ambient credentials.
  MIN_ENV=(env)
  if [ "$ROUTE" = cursor-model ]; then
    build_acpx_environment "$ROUTE"
  fi
  printf '{"mcpServers":[]}\n' > "$CHECK_DIR/mcp.json"
  open_check_session() {
    local -a agent_sel=("$(acpx_agent "$ROUTE")")
    ARGS=()
    while IFS= read -r -d '' token; do ARGS+=("$token"); done < <(
      acpx_base_argv "$ROUTE" "$CHECK_DIR/cwd" "$CHECK_DIR/mcp.json" "$ACPX_TIMEOUT" "" "$GEMINI_HOME_DIR")
    if [ "$ROUTE" = antigravity ] && ! acpx_antigravity_legacy; then
      agent_sel=(--agent "$AGY_WRAPPER")
    fi
    ARGS+=(--model "$CHECK_MODEL" "${agent_sel[@]}" sessions new --name "ce-work-model-check-$$")
    set -m
    (cd "$CHECK_DIR" && exec "${MIN_ENV[@]}" "${ARGS[@]}" < /dev/null > "$CHECK_DIR/stdout" 2> "$CHECK_DIR/stderr") &
    CHECK_PID=$!
    set +m
    CHECK_DEADLINE=$(( $(date +%s) + ACPX_SESSION_START_SECS ))
    while kill -0 "$CHECK_PID" 2>/dev/null && [ "$(date +%s)" -lt "$CHECK_DEADLINE" ]; do sleep 1; done
    if kill -0 "$CHECK_PID" 2>/dev/null; then
      if [ "$ROUTE" = antigravity ]; then
        echo "$SIGN_IN_STALL_REASON" >&2
      else
        printf "transport unavailable (pre-egress, route): Cursor session did not open within %s seconds\n" "$ACPX_SESSION_START_SECS" >&2
      fi
      exit 2
    fi
    wait "$CHECK_PID"
    CHECK_EXIT=$?
  }
  open_check_session
  if [ "$CHECK_EXIT" -ne 0 ] && acpx_npm_resolution_retryable "$CHECK_DIR/stderr" "$CHECK_DIR/stdout"; then
    log "npm could not resolve a package; retrying the model check once with fresh metadata (npm policy unchanged)"
    ACPX_NPM_REFRESH=true
    open_check_session
  fi
  RECORD_ID="$(jq -r 'select(.action? == "session_ensured") | .acpxRecordId // empty' "$CHECK_DIR/stdout" 2>/dev/null | tail -1)"
  case "$RECORD_ID" in ''|*[!A-Za-z0-9-]*) ;; *) rm -f "$ACPX_STATE/sessions/$RECORD_ID.json" ;; esac
  [ "$CHECK_EXIT" -eq 0 ] && exit 0
  REASON="$(acpx_npm_failure_reason "$CHECK_DIR/stderr")"
  if [ -n "$REASON" ]; then
    printf 'transport unavailable (pre-egress, shared): %s\n' "${REASON:0:200}" >&2
  else
    REASON="$(acpx_npm_failure_reason "$CHECK_DIR/stdout")"
    [ -n "$REASON" ] || REASON="$(acpx_failure_evidence "$CHECK_DIR/stdout")"
    [ -n "$REASON" ] || REASON="$(grep -m1 -e 'did not advertise' -e 'Error' "$CHECK_DIR/stderr" 2>/dev/null)"
    MODELS="$(acpx_advertised_models "$CHECK_DIR/stdout" "$ROUTE")"
    printf 'transport unavailable (pre-egress, route): %s\n' "${REASON:-acpx exited $CHECK_EXIT while opening a session}" >&2
    [ -z "$MODELS" ] || printf 'Advertised models: %s\n' "$MODELS" >&2
  fi
  exit 2
fi

AUTHORIZATION="${1:-}"
WORKSPACE="${2:-}"
PACKET="${3:-}"
EXPECTED_PACKET_DIGEST="${4:-}"
RESULT_DIR="${5:-}"
[[ "$EXPECTED_PACKET_DIGEST" =~ ^[0-9a-f]{64}$ ]] || { log "expected packet digest must be lowercase SHA-256"; exit 2; }
[ -n "$AUTHORIZATION" ] || { log "controller authorization JSON path is required"; exit 2; }
[ -d "$WORKSPACE" ] || { log "workspace '$WORKSPACE' is not a directory"; exit 2; }
[ -f "$PACKET" ] && [ ! -L "$PACKET" ] || { log "unit packet '$PACKET' is not a regular non-link file"; exit 2; }
[ -d "$RESULT_DIR" ] && [ ! -L "$RESULT_DIR" ] || { log "result dir '$RESULT_DIR' is not a directory"; exit 2; }

DISPATCH_AUTHORIZATION="$AUTHORIZATION"
DISPATCH_WORKSPACE="$WORKSPACE"
DISPATCH_PACKET="$PACKET"
DISPATCH_RESULT_DIR="$RESULT_DIR"

MAX_PACKET_BYTES="${CE_WORK_MAX_PACKET_BYTES:-200000}"
case "$MAX_PACKET_BYTES" in ''|*[!0-9]*) MAX_PACKET_BYTES=200000 ;; esac

SKILL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || exit 2
PERSONA="$SKILL_ROOT/references/agents/implementation-worker.md"
SCHEMA="$SKILL_ROOT/references/implementation-result-schema.json"
[ -f "$PERSONA" ] && [ -f "$SCHEMA" ] || { log "worker persona or result schema missing"; exit 2; }

SCRATCH="$(mktemp -d "${TMPDIR:-/tmp}/ce-work-adapter-XXXXXX")" || exit 2
chmod 700 "$SCRATCH"
PROMPT_FILE="$SCRATCH/prompt.md"
# acpx prints the ACP stream on stdout; npm and adapter diagnostics go to stderr.
RAW_STDOUT="$SCRATCH/stdout.log"
RAW_STDERR="$SCRATCH/stderr.log"
STREAM="$SCRATCH/stream.redacted"
REPLY_TEXT="$SCRATCH/reply.txt"
SERVED_MODELS="$SCRATCH/served-models"
MCP_CONFIG="$SCRATCH/mcp.json"
CLAUDE_WRAPPER=""
GEMINI_HOME_DIR=""
AGY_WRAPPER=""
PI_WRAPPER=""
SESSION_STALL_MARKER="$SCRATCH/session-stalled"
RAW_LIMIT_MARKER="$SCRATCH/raw-output-limit"
PACKET_SNAPSHOT="$SCRATCH/unit-packet"
AUTH_VALUES="$SCRATCH/authorization-values"
RESULT_FILE="$RESULT_DIR/implementation-result.json"
LOG_FILE="$RESULT_DIR/adapter.log"
LOG_RETAINED=0
trap 'rm -rf "$SCRATCH"' EXIT

# The controller's create-exclusive authorization artifact is the production
# dispatch capability. Read it once through a no-follow descriptor, validate
# its exact route/model/packet contract, and derive every dispatch identity
# field from those bytes before constructing a prompt or invoking a model CLI.
"$PY" - "$AUTHORIZATION" "$EXPECTED_PACKET_DIGEST" "$AUTH_VALUES" <<'PY'
import json, os, re, stat, sys

source, expected_packet_digest, output = sys.argv[1:]
required = {
    "schema_version", "run_id", "unit_id", "attempt_id", "route", "target", "harness",
    "intermediaries", "model_requested", "restriction_posture",
    "restrictions", "activity_posture", "packet_digest",
}
contracts = {
    "codex": ("codex", "codex", [], "cooperative"),
    "claude": ("claude", "claude", [], "cooperative"),
    "grok-cli": ("grok", "grok", [], "cooperative"),
    "cursor": ("cursor", "cursor-agent", [], "cooperative"),
    "composer": ("composer", "cursor-agent", ["cursor"], "cooperative"),
    "grok-cursor": ("grok", "cursor-agent", ["cursor"], "cooperative"),
    "opencode": ("opencode", "opencode", [], "cooperative"),
    "antigravity": ("antigravity", "antigravity", [], "cooperative"),
    "pi": ("pi", "pi", [], "cooperative"),
    "cursor-model": (None, "cursor-agent", ["cursor"], "cooperative"),
}

def fail(message):
    raise ValueError(message)

def cursor_model_target(model):
    base = model.split("[", 1)[0]
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*", base):
        return None
    slug = base.lower()
    if slug in {"composer", "grok", "auto"} or slug.startswith(("composer-", "grok-", "cursor-grok-", "auto-")):
        return None
    return "cursor-" + slug

def model_allowed(route, model):
    if not isinstance(model, str) or not model or "\n" in model or "\r" in model:
        return False
    if route == "cursor":
        return model == "auto"
    if route == "cursor-model":
        return "[" not in model and cursor_model_target(model) is not None
    if route in ("composer", "grok-cursor"):
        match = re.fullmatch(r"([A-Za-z0-9][A-Za-z0-9._:/-]*)(?:\[[A-Za-z0-9._=,:-]*\])?", model)
        if not match:
            return False
        base = match.group(1)
        if route == "composer":
            return bool(re.fullmatch(r"composer-[A-Za-z0-9._-]+", base))
        return bool(re.fullmatch(r"(?:cursor-)?grok-[A-Za-z0-9._-]+", base))
    if route == "codex":
        return model == "auto" or bool(re.fullmatch(r"(?:gpt-[A-Za-z0-9._-]+|o[0-9][A-Za-z0-9._-]*)", model))
    if route == "claude":
        return model in {"auto", "fable", "opus", "sonnet", "haiku"} or bool(re.fullmatch(r"claude-[A-Za-z0-9._-]+", model))
    if route == "grok-cli":
        return model == "auto" or bool(re.fullmatch(r"grok-[A-Za-z0-9._-]+", model))
    if route in ("opencode", "pi"):
        return model == "auto" or bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9._-]+", model))
    if route == "antigravity":
        return bool(re.fullmatch(r"gemini-[A-Za-z0-9._-]+", model))
    return False

try:
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(os.path.abspath(source), flags)
    try:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode):
            fail("authorization is not a regular file")
        geteuid = getattr(os, "geteuid", None)
        if geteuid is not None and before.st_uid != geteuid():
            fail("authorization is not owned by the current user")
        if stat.S_IMODE(before.st_mode) != 0o600:
            fail("authorization mode is not 0600")
        if before.st_size > 64 * 1024:
            fail("authorization exceeds 65536 bytes")
        chunks, total = [], 0
        while True:
            part = os.read(fd, min(65536, 65537 - total))
            if not part:
                break
            chunks.append(part)
            total += len(part)
            if total > 65536:
                fail("authorization grew past 65536 bytes")
        after = os.fstat(fd)
        if (before.st_dev, before.st_ino, before.st_size, before.st_mtime_ns, before.st_ctime_ns) != (
            after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns
        ):
            fail("authorization changed while being read")
    finally:
        os.close(fd)
    try:
        value = json.loads(b"".join(chunks))
    except (ValueError, UnicodeDecodeError) as exc:
        fail(f"authorization is malformed JSON: {exc}")
    if not isinstance(value, dict) or set(value) - {"effort_requested"} != required:
        fail("authorization keys do not match the exact controller schema")
    if type(value["schema_version"]) is not int or value["schema_version"] != 1:
        fail("authorization schema_version must be 1")
    for key in ("run_id", "unit_id", "attempt_id"):
        if not isinstance(value[key], str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", value[key]) or not value[key].strip("."):
            fail(f"authorization {key} is unsafe")
    route = value["route"]
    if route not in contracts:
        fail("authorization route is unsupported")
    target, harness, intermediaries, posture = contracts[route]
    model = value["model_requested"]
    if not model_allowed(route, model):
        if route == "cursor":
            fail("authorization model is incompatible with the fixed route; re-run with 'cursor-model' for an explicit Cursor model")
        fail("authorization model is incompatible with the fixed route")
    if route == "cursor-model":
        target = cursor_model_target(model)
    if (value["target"], value["harness"], value["intermediaries"], value["restriction_posture"]) != (target, harness, intermediaries, posture):
        fail("authorization route identity or restriction posture is inconsistent")
    if value["activity_posture"] not in {"incremental", "hard-only"}:
        fail("authorization activity_posture is invalid")
    restrictions = value["restrictions"]
    if not isinstance(restrictions, list) or not all(isinstance(item, str) for item in restrictions):
        fail("authorization restrictions must be a string list")
    effort = value.get("effort_requested", "")
    if "effort_requested" in value and (not isinstance(effort, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,31}", effort)):
        fail("authorization effort_requested is not a short plain token")
    packet_digest = value["packet_digest"]
    if not isinstance(packet_digest, str) or not re.fullmatch(r"[0-9a-f]{64}", packet_digest):
        fail("authorization packet_digest is not lowercase SHA-256")
    if packet_digest != expected_packet_digest:
        fail("authorization packet digest does not match dispatch")
    authorization_digest = __import__("hashlib").sha256(b"".join(chunks)).hexdigest()
    fields = (
        authorization_digest, value["run_id"], value["unit_id"], value["attempt_id"],
        route, target, harness, value["model_requested"], value["activity_posture"], posture, effort,
    )
    out = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(out, b"\0".join(item.encode() for item in fields) + b"\0")
    finally:
        os.close(out)
except (OSError, ValueError) as exc:
    print(f"controller authorization rejected: {exc}", file=sys.stderr)
    raise SystemExit(2)
PY
AUTH_EXIT=$?
[ "$AUTH_EXIT" -eq 0 ] || { log "controller authorization rejected"; exit 2; }

AUTH_FIELDS=()
while IFS= read -r -d '' field; do AUTH_FIELDS+=("$field"); done < "$AUTH_VALUES"
[ "${#AUTH_FIELDS[@]}" -eq 11 ] || { log "controller authorization projection is incomplete"; exit 2; }
OBSERVED_AUTH_DIGEST="${AUTH_FIELDS[0]}"
RUN_ID="${AUTH_FIELDS[1]}"
UNIT_ID="${AUTH_FIELDS[2]}"
ATTEMPT_ID="${AUTH_FIELDS[3]}"
ROUTE="${AUTH_FIELDS[4]}"
AUTH_TARGET="${AUTH_FIELDS[5]}"
AUTH_HARNESS="${AUTH_FIELDS[6]}"
MODEL_REQUESTED="${AUTH_FIELDS[7]}"
ACTIVITY_POSTURE="${AUTH_FIELDS[8]}"
RESTRICTION_POSTURE="${AUTH_FIELDS[9]}"
EFFORT_REQUESTED="${AUTH_FIELDS[10]}"
RUNNER_JOB_ID="${CE_PEER_JOB_ID:-}"
[[ "$RUNNER_JOB_ID" =~ ^[A-Za-z0-9._-]{1,128}$ && "$RUNNER_JOB_ID" =~ [A-Za-z0-9_-] ]] || {
  log "runner job identity is missing or unsafe"
  exit 2
}

# A valid JSON file is not itself dispatch authority. Prove the exact no-follow
# snapshot and every raw controller-returned path back to the controller before
# prompt construction. Only its AUTHORIZED status permits external egress.
CONTROLLER="$SKILL_ROOT/scripts/unit-workspace.py"
AUTH_RESPONSE="$("$PY" "$CONTROLLER" authorize-dispatch \
  --authorization "$DISPATCH_AUTHORIZATION" \
  --authorization-digest "$OBSERVED_AUTH_DIGEST" \
  --workspace "$DISPATCH_WORKSPACE" \
  --packet "$DISPATCH_PACKET" \
  --packet-digest "$EXPECTED_PACKET_DIGEST" \
  --result-dir "$DISPATCH_RESULT_DIR" \
  --run-id "$RUN_ID" --unit-id "$UNIT_ID" --attempt-id "$ATTEMPT_ID" --job-id "$RUNNER_JOB_ID" 2>&1)"
CONTROLLER_EXIT=$?
AUTH_STATUS="${AUTH_RESPONSE%%$'\n'*}"
if [ "$CONTROLLER_EXIT" -ne 0 ] || [ "$AUTH_STATUS" != "AUTHORIZED" ]; then
  [ -n "$AUTH_RESPONSE" ] && printf '%s\n' "$AUTH_RESPONSE" >&2
  log "controller dispatch authorization failed"
  exit 2
fi

# Canonicalize operational paths only after the handshake. The controller
# compares the raw paths it returned, including platform compatibility symlinks.
WORKSPACE="$(cd "$WORKSPACE" && pwd -P)" || exit 2
PACKET="$(cd "$(dirname "$PACKET")" && pwd -P)/$(basename "$PACKET")" || exit 2
RESULT_DIR="$(cd "$RESULT_DIR" && pwd -P)" || exit 2
case "$RESULT_DIR/" in "$WORKSPACE/"*) log "result dir must be outside the worker workspace"; exit 2 ;; esac
case "$PACKET" in "$WORKSPACE"/*) log "unit packet must be outside the worker workspace"; exit 2 ;; esac
git -C "$WORKSPACE" rev-parse --is-inside-work-tree >/dev/null 2>&1 || { log "workspace is not a Git worktree"; exit 2; }
chmod 700 "$RESULT_DIR" 2>/dev/null || { log "result dir could not be made private"; exit 2; }
RESULT_DIR_IDENTITY="$("$PY" - "$RESULT_DIR" <<'PY'
import os, stat, sys

path = sys.argv[1]
flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
fd = os.open(path, flags)
try:
    info = os.fstat(fd)
    if not stat.S_ISDIR(info.st_mode):
        raise OSError("result dir is not a directory")
    print(f"{info.st_dev}:{info.st_ino}")
finally:
    os.close(fd)
PY
)" || { log "result dir identity could not be captured"; exit 2; }

write_adapter_log() {
  "$PY" -c '
import os, stat, sys

path, expected = sys.argv[1:]
dir_flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
try:
    dir_fd = os.open(path, dir_flags)
    try:
        directory = os.fstat(dir_fd)
        if not stat.S_ISDIR(directory.st_mode):
            raise OSError("result dir is not a directory")
        if f"{directory.st_dev}:{directory.st_ino}" != expected:
            raise OSError("result dir identity changed during route")
        file_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
        log_fd = os.open("adapter.log", file_flags, 0o600, dir_fd=dir_fd)
        try:
            target = os.fstat(log_fd)
            if not stat.S_ISREG(target.st_mode):
                raise OSError("adapter log is not a regular file")
            os.fchmod(log_fd, 0o600)
            while True:
                chunk = sys.stdin.buffer.read(65536)
                if not chunk:
                    break
                view = memoryview(chunk)
                while view:
                    view = view[os.write(log_fd, view):]
        finally:
            os.close(log_fd)
    finally:
        os.close(dir_fd)
except OSError as error:
    print(f"adapter log retention refused: {error}", file=sys.stderr)
    raise SystemExit(2)
' "$RESULT_DIR" "$RESULT_DIR_IDENTITY"
}

write_result_receipt() {
  "$PY" -c '
import os, secrets, stat, sys

path, expected = sys.argv[1:]
dir_flags = os.O_RDONLY | getattr(os, "O_DIRECTORY", 0) | getattr(os, "O_NOFOLLOW", 0)
dir_fd = None
receipt_fd = None
tmp_name = None
try:
    data = sys.stdin.buffer.read()
    dir_fd = os.open(path, dir_flags)
    directory = os.fstat(dir_fd)
    if not stat.S_ISDIR(directory.st_mode):
        raise OSError("result dir is not a directory")
    if f"{directory.st_dev}:{directory.st_ino}" != expected:
        raise OSError("result dir identity changed during route")
    file_flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    for _ in range(128):
        candidate = f".result-{os.getpid()}-{secrets.token_hex(8)}"
        try:
            receipt_fd = os.open(candidate, file_flags, 0o600, dir_fd=dir_fd)
            tmp_name = candidate
            break
        except FileExistsError:
            continue
    if receipt_fd is None:
        raise OSError("could not reserve a result receipt temporary file")
    target = os.fstat(receipt_fd)
    if not stat.S_ISREG(target.st_mode):
        raise OSError("result receipt temporary file is not regular")
    os.fchmod(receipt_fd, 0o600)
    view = memoryview(data)
    while view:
        view = view[os.write(receipt_fd, view):]
    os.close(receipt_fd)
    receipt_fd = None
    os.replace(
        tmp_name,
        "implementation-result.json",
        src_dir_fd=dir_fd,
        dst_dir_fd=dir_fd,
    )
    tmp_name = None
except OSError as error:
    print(f"result receipt publication refused: {error}", file=sys.stderr)
    raise SystemExit(2)
finally:
    if receipt_fd is not None:
        os.close(receipt_fd)
    if tmp_name is not None and dir_fd is not None:
        try:
            os.unlink(tmp_name, dir_fd=dir_fd)
        except OSError:
            pass
    if dir_fd is not None:
        os.close(dir_fd)
' "$RESULT_DIR" "$RESULT_DIR_IDENTITY"
}

# Read the packet once through a no-follow descriptor, hash those exact bytes,
# and build the prompt from the private snapshot. The controller-provided
# digest is therefore bound to the content that actually crosses the route.
OBSERVED_PACKET_DIGEST="$("$PY" - "$PACKET" "$PACKET_SNAPSHOT" "$MAX_PACKET_BYTES" <<'PY'
import hashlib, os, stat, sys

source, snapshot, raw_cap = sys.argv[1:]
cap = int(raw_cap)
flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
fd = os.open(source, flags)
try:
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode):
        raise OSError("unit packet is not a regular file")
    chunks, total = [], 0
    while True:
        chunk = os.read(fd, min(65536, cap + 1 - total))
        if not chunk:
            break
        chunks.append(chunk)
        total += len(chunk)
        if total > cap:
            raise OSError(f"unit packet exceeds {cap} bytes")
finally:
    os.close(fd)
data = b"".join(chunks)
out = os.open(snapshot, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
try:
    view = memoryview(data)
    while view:
        written = os.write(out, view)
        view = view[written:]
finally:
    os.close(out)
print(hashlib.sha256(data).hexdigest())
PY
)" || { log "unit packet could not be snapshotted safely"; exit 2; }
[ "$OBSERVED_PACKET_DIGEST" = "$EXPECTED_PACKET_DIGEST" ] || {
  log "unit packet digest mismatch (expected $EXPECTED_PACKET_DIGEST, observed $OBSERVED_PACKET_DIGEST)"
  exit 2
}

redact_stream() {
  CE_WORK_REDACT_FILE="${CE_WORK_REDACT_FILE:-}" "$PY" -c '
import json, os, sys

# The ACP stream is JSON, so a value is also matched in its escaped forms.
def forms(value):
    yield value
    try:
        text = value.decode("utf-8")
    except UnicodeDecodeError:
        return
    yield json.dumps(text, ensure_ascii=False)[1:-1].encode("utf-8")
    yield json.dumps(text)[1:-1].encode("ascii")

p = os.environ.get("CE_WORK_REDACT_FILE", "")
if p:
    try:
        values = sorted(
            {form for v in open(p, "rb").read().splitlines() if v for form in forms(v)},
            key=lambda value: (-len(value), value),
        )
    except OSError:
        values = []
else:
    values = []

def emit(data):
    while data:
        written = os.write(sys.stdout.fileno(), data)
        data = data[written:]

pending = b""
max_value_bytes = max((len(value) for value in values), default=1)
try:
    if not values:
        while True:
            chunk = os.read(sys.stdin.fileno(), 65536)
            if not chunk:
                break
            emit(chunk)
        sys.exit(0)

    while True:
        chunk = os.read(sys.stdin.fileno(), 65536)
        if not chunk:
            break
        pending += chunk
        offset = 0
        output = bytearray()
        while len(pending) - offset >= max_value_bytes:
            match = next((value for value in values if pending.startswith(value, offset)), None)
            if match is not None:
                output.extend(b"[REDACTED]")
                offset += len(match)
            else:
                output.append(pending[offset])
                offset += 1
        emit(bytes(output))
        pending = pending[offset:]
    offset = 0
    output = bytearray()
    while offset < len(pending):
        match = next((value for value in values if pending.startswith(value, offset)), None)
        if match is not None:
            output.extend(b"[REDACTED]")
            offset += len(match)
        else:
            output.append(pending[offset])
            offset += 1
    emit(bytes(output))
except BrokenPipeError:
    os._exit(0)
'
}

cap_stream() {
  "$PY" -c '
import os, sys

remaining = int(sys.argv[1])
while True:
    chunk = os.read(sys.stdin.fileno(), 65536)
    if not chunk:
        break
    if remaining:
        retained = chunk[:remaining]
        while retained:
            written = os.write(sys.stdout.fileno(), retained)
            retained = retained[written:]
        remaining -= min(len(chunk), remaining)
' "$MAX_RAW_BYTES"
}

{
  cat "$PERSONA"
  if [ "$ROUTE" = codex ]; then
    printf '\n\nSocket binds, OS permission checks, peer credentials, and similar capability probes are host-owned. Preserve the host command and observed result; do not treat a sandbox EPERM as proof the host lacks the capability.\n'
  fi
  printf '\n\nThe required final-result JSON schema is:\n\n'
  cat "$SCHEMA"
  printf '\n\n--- BOUNDED IMPLEMENTATION UNIT PACKET ---\n\n'
  redact_stream < "$PACKET_SNAPSHOT"
} > "$PROMPT_FILE"
chmod 600 "$PROMPT_FILE"

TARGET="$AUTH_TARGET"
HARNESS="$AUTH_HARNESS"

publish_unavailable() {
  local reason terminal_status="${2:-unavailable}" actual_route="${3:-}"
  # Failure evidence can quote the stream, so it is redacted like the log.
  reason="$(printf '%s' "$1" | redact_stream)"
  if [ "$LOG_RETAINED" -ne 1 ]; then
    printf '%s\n' "$reason" | write_adapter_log || {
      log "result dir or adapter log identity changed during route"
      exit 2
    }
    LOG_RETAINED=1
  fi
  "$PY" - "$ROUTE" "$TARGET" "$HARNESS" "$MODEL_REQUESTED" "$EXPECTED_PACKET_DIGEST" "$LOG_FILE" "$reason" "$ACTIVITY_POSTURE" "$RESTRICTION_POSTURE" "$terminal_status" "$actual_route" "$EFFORT_REQUESTED" <<'PY' | write_result_receipt
import json, sys
route, target, harness, requested, packet_digest, log, reason, activity, restriction, terminal_status, actual_route, effort = sys.argv[1:]
value = {
  "schema_version": 1, "terminal_status": terminal_status,
  "summary": "External route failed after launch" if terminal_status == "failed" else "External route unavailable",
  "changed_files": [], "evidence": [], "scope_expansion": None,
  "requested_route": route, "actual_route": actual_route or None, "target": target, "harness": harness,
  "intermediaries": ["cursor"] if route in ("composer", "grok-cursor", "cursor-model") else [],
  "model_requested": requested, "model_actual": "unverified", "model_receipt_status": "unverified",
  "effort_requested": effort or None,
  "packet_digest": packet_digest,
  "activity_posture": activity, "restriction_posture": restriction,
  "failure_reason": reason, "raw_log": log,
}
json.dump(value, sys.stdout, indent=2)
sys.stdout.write("\n")
PY
}

if [ "${CE_WORK_REQUIRE_ENFORCED_CONFINEMENT:-}" = "1" ] && [ "$RESTRICTION_POSTURE" != adapter-enforced ]; then
  publish_unavailable "route offers cooperative workspace restriction, not required enforceable confinement" || exit 2
  exit 2
fi

validate_effort_override "$ROUTE" || {
  publish_unavailable "effort override '$EFFORT_REQUESTED' not compatible with route '$ROUTE'" || exit 2
  exit 2
}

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

# Nothing is sent to a provider before this point.
if ! command -v jq >/dev/null 2>&1; then
  publish_unavailable "transport unavailable (pre-egress, shared): jq not found; the ACP stream is read with jq" || exit 2
  exit 2
fi
acpx_preflight "$ROUTE" "$WORKSPACE" || {
  publish_unavailable "transport unavailable (pre-egress, $ACPX_SCOPE): $ACPX_UNAVAILABLE" || exit 2
  exit 2
}
if [ "$ROUTE" = claude ]; then
  CLAUDE_WRAPPER="$(acpx_claude_wrapper "$SCRATCH")" || {
    publish_unavailable "transport unavailable (pre-egress, route): cannot prepare the Claude --safe-mode launcher" || exit 2
    exit 2
  }
fi
if [ "$ROUTE" = antigravity ]; then
  GEMINI_HOME_DIR="$(acpx_antigravity_home "$SCRATCH")" || {
    publish_unavailable "transport unavailable (pre-egress, route): cannot prepare a private Antigravity home" || exit 2
    exit 2
  }
  if ! acpx_antigravity_legacy; then
    AGY_WRAPPER="$(acpx_agy_wrapper "$SCRATCH" "$GEMINI_HOME_DIR")" || {
      publish_unavailable "transport unavailable (pre-egress, route): cannot prepare the agy ACP launcher" || exit 2
      exit 2
    }
  fi
fi
if [ "$ROUTE" = pi ]; then
  PI_WRAPPER="$(acpx_pi_wrapper "$SCRATCH")" || {
    publish_unavailable "transport unavailable (pre-egress, route): cannot prepare the Pi launcher" || exit 2
    exit 2
  }
fi
printf '{"mcpServers":[]}\n' > "$MCP_CONFIG"

ARGS=()
while IFS= read -r -d '' token; do ARGS+=("$token"); done < <(adapter_argv "$ROUTE")

build_acpx_environment "$ROUTE"

ACTIVITY_POLL_SECS="${CE_WORK_ACTIVITY_POLL_SECS:-15}"
case "$ACTIVITY_POLL_SECS" in ''|*[!0-9]*) ACTIVITY_POLL_SECS=15 ;; esac
[ "$ACTIVITY_POLL_SECS" -lt 1 ] && ACTIVITY_POLL_SECS=1
MAX_RAW_BYTES="${CE_WORK_MAX_RAW_BYTES:-10485760}"
case "$MAX_RAW_BYTES" in ''|*[!0-9]*) MAX_RAW_BYTES=10485760 ;; esac
[ "$MAX_RAW_BYTES" -lt 1 ] && MAX_RAW_BYTES=10485760

raw_byte_count() {
  local total=0 bytes file
  for file in "$RAW_STDOUT" "$RAW_STDERR"; do
    [ -f "$file" ] || continue
    bytes="$(wc -c < "$file" | tr -d '[:space:]')"
    case "$bytes" in ''|*[!0-9]*) bytes=0 ;; esac
    total=$((total + bytes))
  done
  printf '%s' "$total"
}

ACTIVE_ROUTE_PID=""
ACTIVITY_PID=""
# The route runs in its own process group (set -m below). npm launches acpx through
# `sh -c`, and a shell that does not exec its command (Ubuntu's dash) would stop a
# leader-only TERM short of acpx and the agent, so signal the whole group.
stop_route() {
  kill -TERM -- -"$1" 2>/dev/null || kill -TERM "$1" 2>/dev/null || true
}
terminate_route() {
  [ -n "$ACTIVITY_PID" ] && kill "$ACTIVITY_PID" 2>/dev/null || true
  [ -n "$ACTIVE_ROUTE_PID" ] && stop_route "$ACTIVE_ROUTE_PID"
  [ -n "$ACTIVE_ROUTE_PID" ] && wait "$ACTIVE_ROUTE_PID" 2>/dev/null || true
  rm -rf "$SCRATCH"
  exit 143
}
trap 'terminate_route' TERM INT

set +e
# npx resolves packages from its working directory's node_modules and .npmrc first;
# acpx gets the agent's cwd from --cwd, so start it from private scratch.
launch_route() {
  set -m
  (cd "$SCRATCH" && exec "${MIN_ENV[@]}" "${ARGS[@]}" < /dev/null > "$RAW_STDOUT" 2> "$RAW_STDERR") &
  ACTIVE_ROUTE_PID=$!
  set +m
  (
    # A foreground sleep would outlive this subshell's TERM and hold the script's
    # output open, so callers (bun 1.4 spawnSync) would wait out the poll interval.
    # Kill every background job, so a TERM between `sleep &` and `$!` still reaps it.
    trap 'kill $(jobs -p) 2>/dev/null; exit 0' TERM
    previous=0
    session=open
    [ "$ROUTE" = antigravity ] && session=starting
    started="$(date +%s)"
    while kill -0 "$ACTIVE_ROUTE_PID" 2>/dev/null; do
      current="$(raw_byte_count)"
      if [ "$current" -gt "$MAX_RAW_BYTES" ]; then
        : > "$RAW_LIMIT_MARKER"
        log "activity route=$ROUTE raw-output-limit bytes=$current cap=$MAX_RAW_BYTES"
        stop_route "$ACTIVE_ROUTE_PID"
        break
      fi
      if [ "$session" != open ] && [ $(( $(date +%s) - started )) -ge "$ACPX_SESSION_START_SECS" ]; then
        session="$(acpx_session_state "$RAW_STDOUT")"
        if [ "$session" = pending ]; then
          : > "$SESSION_STALL_MARKER"
          log "Antigravity opened no session within ${ACPX_SESSION_START_SECS}s; stopping the route"
          stop_route "$ACTIVE_ROUTE_PID"
          break
        fi
      fi
      if [ "$current" != "$previous" ]; then
        log "activity route=$ROUTE output-updated"
        previous="$current"
      fi
      sleep "$ACTIVITY_POLL_SECS" &
      wait $!
    done
  ) &
  ACTIVITY_PID=$!
  wait "$ACTIVE_ROUTE_PID"
  ROUTE_EXIT=$?
  kill "$ACTIVITY_PID" 2>/dev/null || true
  wait "$ACTIVITY_PID" 2>/dev/null || true
  ACTIVE_ROUTE_PID=""
  ACTIVITY_PID=""
}
LAUNCH_STARTED="$(date +%s)"
launch_route
if acpx_npm_resolution_retryable "$RAW_STDERR" "$RAW_STDOUT" && [ "$(acpx_outcome "$RAW_STDOUT")" = not-sent ]; then
  REMAINING=$(( ACPX_TIMEOUT - ( $(date +%s) - LAUNCH_STARTED ) ))
  if [ "$REMAINING" -gt 0 ]; then
    log "npm could not resolve a package; retrying the same route once with fresh metadata in the ${REMAINING}s left (nothing was sent; npm policy unchanged)"
    ACPX_NPM_REFRESH=true
    ACPX_TIMEOUT="$REMAINING"
    ARGS=()
    while IFS= read -r -d '' token; do ARGS+=("$token"); done < <(adapter_argv "$ROUTE")
    launch_route
  fi
fi
RAW_BYTES="$(raw_byte_count)"
[ "$RAW_BYTES" -gt "$MAX_RAW_BYTES" ] && : > "$RAW_LIMIT_MARKER"
# acpx echoes the outbound prompt and the contents of files the agent reads, so
# everything retained or published comes from the redacted copy. The protocol is
# parsed from the private raw stream: a redaction value can collide with ACP text.
redact_stream < "$RAW_STDOUT" > "$STREAM"
{
  cat "$STREAM"
  redact_stream < "$RAW_STDERR"
} | cap_stream | write_adapter_log || {
  log "result dir or adapter log identity changed during route"
  exit 2
}
LOG_RETAINED=1

if [ -f "$RAW_LIMIT_MARKER" ]; then
  publish_unavailable "fixed route raw output exceeded ${MAX_RAW_BYTES} bytes" || exit 2
  exit 1
fi

# The run's outcome is its own prompt's result, not acpx's exit code.
OUTCOME="$(acpx_outcome "$RAW_STDOUT")"
case "$OUTCOME" in
  end_turn) ;;
  not-sent)
    # Nothing reached the provider: npm could not fetch acpx (every route fails
    # alike), or the adapter refused before the prompt (this route only).
    REASON="$(acpx_npm_failure_reason "$RAW_STDERR")"
    if [ -n "$REASON" ]; then
      REASON="transport unavailable (pre-egress, shared): ${REASON:0:200}"
    elif [ -f "$SESSION_STALL_MARKER" ]; then
      REASON="$SIGN_IN_STALL_REASON"
    else
      node_line="$(acpx_node_startup_line "$RAW_STDERR")"
      if [ -n "$node_line" ]; then
        REASON="transport unavailable (pre-egress, route): ${node_line:0:200}"
      else
        REASON="$(acpx_npm_failure_reason "$RAW_STDOUT")"
        [ -n "$REASON" ] || REASON="$(acpx_failure_evidence "$STREAM")"
        if [ "$ROUTE" = cursor-model ]; then
          MODELS="$(acpx_advertised_models "$RAW_STDOUT" "$ROUTE")"
          [ -z "$MODELS" ] || REASON="${REASON:+$REASON. }Advertised models: $MODELS"
        fi
        REASON="transport unavailable (pre-egress, route): ${REASON:-acpx exited $ROUTE_EXIT before sending the prompt}"
      fi
    fi
    publish_unavailable "$REASON" || exit 2
    exit 2
    ;;
  *)
    REASON="$(acpx_permission_cancel_reason "$RAW_STDOUT" "$ROUTE_EXIT")"
    [ -n "$REASON" ] || REASON="$(acpx_failure_evidence "$STREAM")"
    publish_unavailable "fixed route ended with $OUTCOME (acpx exit $ROUTE_EXIT)${REASON:+: $REASON}" failed "$ROUTE" || exit 2
    exit 1
    ;;
esac

# The reply and served models are redacted with the rest of the receipt below.
acpx_text "$RAW_STDOUT" "$REPLY_TEXT"
acpx_served_models "$RAW_STDOUT" "$ROUTE" > "$SERVED_MODELS"
set +e
CE_WORK_REDACT_FILE="${CE_WORK_REDACT_FILE:-}" "$PY" - \
  "$REPLY_TEXT" "$SERVED_MODELS" "$ROUTE" "$TARGET" "$HARNESS" \
  "$MODEL_REQUESTED" "$EXPECTED_PACKET_DIGEST" "$LOG_FILE" "$ACTIVITY_POSTURE" "$RESTRICTION_POSTURE" "$EFFORT_REQUESTED" \
  "$(acpx_reply_evidence "$RAW_STDOUT")" "$(acpx_advertised_models "$RAW_STDOUT")" <<'PY' | write_result_receipt
import json, os, re, sys
reply, served_models, route, target, harness, requested, packet_digest, log, activity, restriction, effort, reply_evidence, advertised = sys.argv[1:]

def redactions():
    p=os.environ.get("CE_WORK_REDACT_FILE", "")
    if not p: return []
    try: return sorted(set(v for v in open(p, encoding="utf-8").read().splitlines() if v), key=lambda value: (-len(value), value))
    except OSError: return []

redaction_values=redactions()

def redact(value):
    if isinstance(value,str):
        for secret in redaction_values: value=value.replace(secret, "[REDACTED]")
        return value
    if isinstance(value,list): return [redact(child) for child in value]
    if isinstance(value,dict): return {key:redact(child) for key,child in value.items()}
    return value

def parse_text(text):
    found=[]
    decoder=json.JSONDecoder()
    def inspect(value):
        if isinstance(value,dict):
            if all(k in value for k in ("terminal_status","summary","changed_files","evidence","scope_expansion")):
                found.append(value)
            for child in value.values(): inspect(child)
        elif isinstance(value,list):
            for child in value: inspect(child)
        elif isinstance(value,str):
            inner=re.sub(r"^```(?:json)?\s*|\s*```$", "", value.strip(), flags=re.S)
            for i,ch in enumerate(inner):
                if ch not in "[{": continue
                try:
                    child,_=decoder.raw_decode(inner,i); inspect(child)
                except Exception: pass
    inspect(text)
    for line in text.splitlines():
        try: inspect(json.loads(line))
        except Exception: pass
    return found[-1] if found else None

def normalize_served_model(value):
    # Strip terminal control sequences before validating the receipt token;
    # never publish a partially sanitized or otherwise unsafe identity.
    text=str(value)
    text=re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text)
    text=re.sub(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", "", text)
    text="".join(ch for ch in text if ord(ch) >= 0x20 and ord(ch) != 0x7f).strip()
    return text if 0 < len(text) <= 128 else "unverified"

try: text=open(reply, encoding="utf-8", errors="replace").read()
except OSError: text=""
worker=parse_text(text)
valid=isinstance(worker,dict)
worker_fields=("terminal_status", "summary", "changed_files", "evidence", "scope_expansion")
if valid:
    valid=(set(worker) == set(worker_fields)
      and worker.get("terminal_status") in ("completed","blocked","scope_expansion")
      and isinstance(worker.get("summary"),str) and bool(worker["summary"])
      and isinstance(worker.get("changed_files"),list) and all(isinstance(x,str) and x for x in worker["changed_files"])
      and isinstance(worker.get("evidence"),list) and all(isinstance(x,str) and x for x in worker["evidence"])
      and ((worker["terminal_status"]=="scope_expansion" and isinstance(worker.get("scope_expansion"),dict))
        or (worker["terminal_status"]!="scope_expansion" and worker.get("scope_expansion") is None)))

# The adapter's _meta report is its own assertion of the served model, so a
# match is recorded as "asserted", never "verified". Requested and served ids
# are compared on the model id before any Cursor preset bracket; an alias
# names its Claude family. An auxiliary model (Claude's Haiku) may also be
# reported, so a served id in the requested family wins, else the heaviest.
served=[]
try:
    for line in open(served_models, encoding="utf-8", errors="replace").read().splitlines():
        model, _, tokens = line.rpartition(" ")
        model=normalize_served_model(model)
        if model != "unverified":
            served.append((model, int(tokens) if tokens.isdigit() else 0))
except OSError:
    pass
if route == "cursor-model":
    matching_models = [model for model, _ in served if model.split("[", 1)[0] == requested]
else:
    model_base=lambda value: value.split("[",1)[0].lower()
    family=model_base(requested)
    if family in ("fable","opus","sonnet","haiku"): family="claude-"+family
    matching_models=[m for m,_ in served if model_base(m)==family or model_base(m).startswith(family+"-")]
if not served: actual, receipt = "unverified", "unverified"
elif requested == "auto": actual, receipt = max(served, key=lambda item: item[1])[0], "asserted"
elif matching_models: actual, receipt = matching_models[0], "asserted"
else: actual, receipt = max(served, key=lambda item: item[1])[0], "mismatch"

intermediaries=["cursor"] if route in ("composer","grok-cursor","cursor-model") else []
base_receipt={
  "schema_version":1,
  "requested_route":route, "actual_route":route, "target":target, "harness":harness,
  "intermediaries":intermediaries, "model_requested":requested, "model_actual":actual,
  "model_receipt_status":receipt, "effort_requested":effort or None, "activity_posture":activity,
  "packet_digest":packet_digest,
  "restriction_posture":restriction,
  "failure_reason":None, "raw_log":log,
}
if valid:
    base_receipt.update({key:worker[key] for key in worker_fields})
else:
    base_receipt.update({"terminal_status":"failed", "summary":"Adapter terminal output failed result schema",
      "changed_files":[], "evidence":[], "scope_expansion":None,
      "failure_reason":"; ".join(["terminal output failed implementation result schema"]
        + ([f"reply: {reply_evidence}"] if reply_evidence else [])
        + ([f"advertised models: {advertised}"] if advertised else []))})
base_receipt=redact(base_receipt)
json.dump(base_receipt,sys.stdout,indent=2)
sys.stdout.write("\n")
sys.exit(0 if valid else 4)
PY
NORMALIZE_STATUSES=("${PIPESTATUS[@]}")
NORMALIZE_EXIT="${NORMALIZE_STATUSES[0]}"
PUBLISH_EXIT="${NORMALIZE_STATUSES[1]}"
if [ "$PUBLISH_EXIT" -ne 0 ]; then exit 2; fi
if [ "$NORMALIZE_EXIT" -ne 0 ]; then exit 1; fi

TERMINAL_STATUS="$("$PY" -c 'import json,sys; print(json.load(open(sys.argv[1]))["terminal_status"])' "$RESULT_FILE")"
case "$TERMINAL_STATUS" in
  completed|blocked|scope_expansion) exit 0 ;;
  *) exit 1 ;;
esac
