# The cross-model challenge reader

A model from another provider challenges the document with the brief in `references/personas/whole-doc-reviewer.md` and returns findings in the `references/findings-schema.json` shape, as reader `whole-doc-<provider>`. It can see what your own model family misses. Use it only on a full review.

The commands here are the whole interface. Do not read the scripts, call `--help`, do a dry run, or test a login first.

**Keep this order:** choose one route, tell the user what leaves the machine, start the job, send the document reader if it has not run yet, collect the job, delete it. A job you started is yours until it has ended and its directory is gone, even if the review stops early.

## 1. Choose one route

### Who you are

The peer has to come from a different model family than yours, so establish yours first:

```bash
XHOST_SEEN=;
if [ "${CLAUDECODE:-}" = "1" ]; then XHOST_SEEN="$XHOST_SEEN claude"; fi;
if [ -n "${CODEX_SANDBOX:-}${CODEX_SANDBOX_NETWORK_DISABLED:-}${CODEX_SESSION_ID:-}${CODEX_THREAD_ID:-}${CODEX_CI:-}" ]; then XHOST_SEEN="$XHOST_SEEN codex"; fi;
if [ "${GROK_AGENT:-}" = "1" ] || [ -n "${GROK_SESSION_ID:-}" ]; then XHOST_SEEN="$XHOST_SEEN grok"; fi;
if [ -n "${OMPCODE:-}" ]; then XHOST_HARNESS=omp; XHOST_FAMILY=unknown;
elif [ "${CROSS_MODEL_HOST_HARNESS:-}" = pi ]; then XHOST_HARNESS=pi; XHOST_FAMILY=unknown;
elif [ "$XHOST_SEEN" = " claude" ] || [ "$XHOST_SEEN" = " codex" ] || [ "$XHOST_SEEN" = " grok" ]; then XHOST_HARNESS="${XHOST_SEEN# }"; XHOST_FAMILY="$XHOST_HARNESS";
elif [ -n "$XHOST_SEEN" ]; then XHOST_HARNESS=unknown; XHOST_FAMILY=unknown;
elif [ -n "${CURSOR_AGENT:-}${CURSOR_CONVERSATION_ID:-}" ]; then XHOST_HARNESS=cursor; XHOST_FAMILY=unknown;
elif [ -n "${OPENCODE_TERMINAL:-}" ]; then XHOST_HARNESS=opencode; XHOST_FAMILY=unknown;
else XHOST_HARNESS=unknown; XHOST_FAMILY=unknown; fi
```

This is evidence, not the verdict. Where it says `unknown` for a harness you can identify from your own runtime, use what you know.

- `<host-harness>` is one of `codex`, `claude`, `grok`, `cursor`, `opencode`, `antigravity`, `omp`, `pi`, `unknown`.
- `<host-serving-family>` is one of `codex`, `claude`, `grok`, `composer`, `gemini`, `unknown`. A company name in either slot makes the worker refuse the job.
- When the harness does not settle the family, take it only from a model id the runtime publishes as serving this session, never from a requested model, the product's name, or what a model says about itself.
- With harness `omp` or `pi`, pass family `unknown` and start the job anyway: the worker reads the family from the session record. With any other harness, an unknown family means skipping the peer, since nothing shows it would be independent.

### Whether and whom to ask

<!-- ce-config-layers:start -->
**Resolve ordinary CE yaml keys from the two repo files.**

- **Read** `<repo-root>/.compound-engineering/config.local.yaml`, then `config.yaml` (`<repo-root>` = `git rev-parse --show-toplevel`). Missing files are skipped. Gitignore does not change resolution.
- **Win** with the first active (non-commented) value. For scalars, empty is unset; an invalid value continues to the next layer, then the skill default. For lists and maps, a present key — including an empty list or map — replaces the whole key.
- **Do not** use this rule for `docs_root` — that key is `config.yaml` only.
<!-- ce-config-layers:end -->

`cross_model_review_mode` is read under that rule first. `off` means no peer, unless the user asked for one in this conversation; a `cross_model_peer` setting is not such a request. Record it as `disabled by checkout config`. `auto`, unset, or invalid means go on. A user who forbids it always wins.

Take the target from the first of these that names one: the user in this conversation; `cross_model_peer` in the config; the project's instructions already in your context; otherwise the first installed target of another family in the order `codex`, `claude`, `antigravity`, `grok`.

| Target | Route token | What it is |
|---|---|---|
| `codex` | `codex` | |
| `claude` | `claude` | |
| `antigravity` | `antigravity` | A Gemini model; a request for a Gemini peer means this |
| `grok` | `grok-cli`, or `grok-cursor` | `grok-cursor` only when the user asked for Grok through Cursor, or the grok CLI is missing and Cursor is allowed |
| `cursor` | `cursor` | Cursor on its own default model; only when named |
| `composer` | `composer` | A Composer model through Cursor; only when named |
| `opencode` | `opencode` | Only when named |
| `pi` | `pi` | Pi on its own model, never independent; only when named |

The worker accepts exactly these tokens. `CROSS_MODEL_PEERS`, when set, limits who may receive content: every recipient, including Cursor as a go-between, must be listed, and `cursor` or `composer` allows Cursor as a go-between. `grok` alone does not allow Grok through Cursor, and `gemini` allows nothing. Unset means no limit.

### Model and effort

The script picks a model and effort for each target. Override them only when the user names some, or when `cross_model_model` or `cross_model_effort` is set; the user's words win. A model must belong to the target's own family, and an effort must be a level its adapter offers; `cursor`, `composer`, `grok-cursor`, and `pi` take no effort. The worker checks both and stops with a reason rather than substitute.

## 2. Say what will happen

Before starting, tell the user in one line of its own that an independent cross-model review will run, who receives the full document, including any go-between, and the model and effort you are requesting. This is a notice, not a question. Say nothing in non-interactive mode; the worker logs each send.

Here and in the report, describe the model as requested, never as the one that served, unless the result confirms it. Call the review independent only when the two families are known to differ; for Cursor's default model, call it a cross-harness review and say its independence is unverified. If no peer can run, say so in one line with the reason.

## 3. Start the job

The worker reads the brief, the schema, and the document itself. The peer gets the whole document and nothing else from the repository.

```bash
SKILL_DIR="<absolute path of the directory containing the ce-doc-review SKILL.md you read>";
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
echo "started-at=$(date +%s) peer-deadline-secs=$(( ${CROSS_MODEL_HARD_SECS:-1200} + 10 ))";
CE_PEER_HARD_SECS= CROSS_MODEL_HOST_HARNESS="<host-harness>" CROSS_MODEL_FIXED_ROUTE="<fixed-route>" "$PY" "$SKILL_DIR/scripts/peer-job-runner.py" start --skill ce-doc-review --run-id "<run-id>" --label whole-doc -- env CROSS_MODEL_HOST_HARNESS="<host-harness>" CROSS_MODEL_FIXED_ROUTE="<fixed-route>" bash "$SKILL_DIR/scripts/cross-model-doc-review.sh" "<host-serving-family>" "<target>" whole-doc "<document-path>" "<document-type>" "<origin>" "<run-dir>"
```

For an override, add `CROSS_MODEL_MODEL_OVERRIDE_TARGET="<target>" CROSS_MODEL_MODEL_OVERRIDE="<model>"` or `CROSS_MODEL_EFFORT_OVERRIDE="<effort>"` after the second `CROSS_MODEL_FIXED_ROUTE`. Do not pass `CROSS_MODEL_HARD_SECS` to the worker yourself: that would turn its default into an override.

It prints a job id in about two seconds, and that is the proof it started. Keep the id, the start time, and the deadline it printed, and send the document reader. Never hold a tool call open for the peer.

**In Codex**, when `CODEX_SANDBOX_NETWORK_DISABLED` is set, this shell cannot reach the provider, and unsetting the variable does not help. After the notice above, run this one `start` command with the narrowest permission that restores the network. If full escalation is all there is, use `"sandbox_permissions": "require_escalated"` with a justification that says the disclosed read-only review sends the document to that provider. Say that the job keeps that access while it runs, so the peer is held back by its adapter's read-only limits and not by the sandbox. If permission is refused, do not start the job. The other commands need no network and stay sandboxed.

If `start` fails without printing a job id, see "When the peer did not review" below.

## 4. Collect it

After the document reader is back, wait for the job in slices of up to 480 seconds until it has ended or its deadline has passed since the start time. Never start a slice that would cross the deadline, and put nothing between slices.

```bash
SKILL_DIR="<absolute path of the directory containing the SKILL.md you just read>";
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
"$PY" "$SKILL_DIR/scripts/peer-job-runner.py" wait --max-secs <remaining-slice-secs> --json "<job-id>"
```

At the deadline, run the same script with `reap <job-id>` and then `wait --max-secs 10` once, because a reap takes a moment. Then read the result with `result "<job-id>" --path <run-dir>/whole-doc-<target>.json`:

- **Exit 0** prints the findings. Settle them like any other reader's.
- **Exit 2** means it is still running. Go back to waiting.
- **Exit 3** means it produced nothing usable. See "When the peer did not review" before deleting anything.
- **Any other exit** means the result could not be read safely. Name it in Coverage as a degraded cross-model pass, use none of it, and send the local reader.

When you have the findings, or have given up on them, delete `<run-dir>/jobs/<job-id>/`. It holds the document.

Keep naming the peer by the model you requested. Add that the serving model is unverified only when the route requested none, and say so when `model_actual` in the result differs from the request. Empty findings are reported as `cross-model pass: no additional issues`.

## When the peer did not review

The review never fails because of a peer. Read the job's `out.log`, including lines that start with `peer skip evidence`, before you delete it, then take the first row that fits:

| What happened | What to do |
|---|---|
| `start` printed no job id: the runner itself failed | Fix the call and run the same route again. If the same failure repeats, send the local `whole-doc` reader. |
| The model was refused, and the script chose it | Start one new job on the same route with the closest model of the same family, from `peer skip evidence (advertised models)` when it is there, passed as the model override. Say which model was refused and that `cross_model_model` can name one that works. |
| The model was refused, and the user or config named it | Never swap it. Send the local reader. |
| It did not reach a review for any other reason: a missing CLI, `transport unavailable (pre-egress, ...)`, a login, a quota, an overload | Send the local reader. Report a login problem as the user's only when the job plainly reached the provider; a sandbox gives the same message. |
| It timed out, or it may have reviewed but returned nothing usable | Name the state in Coverage and send the local reader, since nobody else challenges the document. |

Never pick another model for `antigravity`; its worker already tried its fallback. After two quota failures on a route in one session, stop using it.

Do not move to another provider on your own. That needs a new notice to the user, and the local reader already covers the read.

## Trust boundary (maintainers)

The script embeds the **full document content** into the peer prompt and sends it to an external model provider (OpenAI, Anthropic, xAI, Google, or Cursor, depending on the resolved peer). This is a wider egress than a diff-only review. `CROSS_MODEL_PEERS` restricts which providers may receive content.

Every route runs through acpx (an Agent Client Protocol client), which needs Node 22.13 or newer with `npx`, plus the route's own agent CLI. On the first run, npm fetches an eligible acpx version within the supported range; later runs reuse the cache. The peer runs from an empty per-peer workspace with no project context and no MCP servers, and Claude starts in safe mode so project settings and hooks do not apply. acpx denies every permission request the peer makes, and each adapter runs in its read-only mode where it has one. That removes a tool only where the agent asks permission before using it, so the routes differ in what the peer can still do.

Asked to read a file outside its workspace and to write one inside it, the routes split into two tiers. The Antigravity read has not been tested yet:

| Route | Reads outside the empty workspace | Tools still usable without permission |
|---|---|---|
| `claude` | Denied | Reads inside the empty workspace |
| `grok-cli` | Refused | Reads inside the empty workspace; web fetch and web search, which its ACP server cannot disable |
| `opencode` | Denied | Reads inside the empty workspace (web, edits, and subagents are denied in its config) |
| `codex` | **Allowed** | Reads anywhere and shell commands, including writes: its adapter does not enforce read-only mode |
| `grok-cursor`, `cursor`, `composer` | **Allowed** | Reads and searches anywhere |
| `pi` | Denied (it runs with no tools) | None. Pi asks no permission, so its launcher turns its tools and MCP off; the repository's Pi settings, extensions, and skills do not load |
| `antigravity` | Not yet tested | Write, edit, and shell requests are denied. It loads skills and settings only from its private per-run home and the empty workspace, never from the user's own Antigravity or Gemini setup |

**Accepted read residual (codex + cursor-agent routes):** neither adapter can be made tool-less over ACP, so their isolation is weaker than the claude, grok-cli, and opencode routes. This is an **accepted** risk for ce-doc-review's own-document threat model. The reviewed documents are the maintainer's own planning docs (low injection surface), and the host agent already runs in-repo with strictly more privilege than any peer, so a peer that can read a file the host could already read (and send it to a provider the document already goes to) adds no materially new exposure. The routes are kept rather than refused; the script's stderr audit log records each send so the egress is auditable even in non-interactive mode.
