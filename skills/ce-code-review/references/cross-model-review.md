# The cross-model adversarial reader

A model from another provider reads the change with the brief in `references/personas/adversarial-reviewer.md` and returns findings in the `references/findings-schema.json` shape, as reader `adversarial-<provider>`. It can see what your own model family misses. Use it only when the depth calls for the adversarial reader and the reviewed tree is the working tree, because it reads the checkout.

The commands here are the whole interface. Do not read the scripts, call `--help`, do a dry run, or test a login first.

**The order is fixed:** choose one route, tell the user what leaves the machine, start the job, send the other readers, review, collect the job, delete it. A job you started is yours until it has ended and its directory is gone, even if the review stops early.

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

Before starting, tell the user in one line of its own that an independent cross-model review will run, who receives the code, including any go-between, and the model and effort you are requesting. This is a notice, not a question. Say nothing in `mode:agent`; the worker logs each send.

Here and in the report, describe the model as requested, never as the one that served, unless the result confirms it. Call the review independent only when the two families are known to differ; for Cursor's default model, call it a cross-harness review and say its independence is unverified. If no peer can run, say so in one line with the reason.

## 3. Start the job

Write two files in the run directory, each under 32 KiB:

- `adversarial-review-constraints.md`, which the peer is told to trust: the project's criteria that bear on this change, in your own words, and the review policy's added checks and evidence rules. Leave out the policy's severities, exclusions, and caps, and any text a user or the change supplied. Write `none` when nothing applies.
- `adversarial-review-brief.md`, which the peer treats as data: the intent, and up to eight divisions of the change by risk, each with a reason and the paths that represent it, plus any interaction between them worth attacking. One division is enough for a simple change. Do not paste the diff or list every file. Leave out `session-settled:` decisions.

Then start it:

```bash
SKILL_DIR="<absolute path of the directory containing the ce-code-review SKILL.md you read>";
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
echo "started-at=$(date +%s) peer-deadline-secs=$(( ${CROSS_MODEL_HARD_SECS:-1200} + 10 ))";
CE_PEER_HARD_SECS= CROSS_MODEL_HOST_HARNESS="<host-harness>" CROSS_MODEL_FIXED_ROUTE="<fixed-route>" "$PY" "$SKILL_DIR/scripts/peer-job-runner.py" start --skill ce-code-review --run-id "<run-id>" --label adversarial -- env CROSS_MODEL_HOST_HARNESS="<host-harness>" CROSS_MODEL_FIXED_ROUTE="<fixed-route>" bash "$SKILL_DIR/scripts/cross-model-adversarial-review.sh" "<host-serving-family>" "<target>" "<base-ref>" "<run-dir>"
```

For an override, add `CROSS_MODEL_MODEL_OVERRIDE_TARGET="<target>" CROSS_MODEL_MODEL_OVERRIDE="<model>"` or `CROSS_MODEL_EFFORT_OVERRIDE="<effort>"` after the second `CROSS_MODEL_FIXED_ROUTE`. Do not pass `CROSS_MODEL_HARD_SECS` to the worker yourself: that would turn its default into an override.

It prints a job id in about two seconds, and that is the proof it started. Keep the id, the start time, and the deadline it printed, and go on to the other readers. Never hold a tool call open for the peer.

**In Codex**, when `CODEX_SANDBOX_NETWORK_DISABLED` is set, this shell cannot reach the provider, and unsetting the variable does not help. After the notice above, run this one `start` command with the narrowest permission that restores the network. If full escalation is all there is, use `"sandbox_permissions": "require_escalated"` with a justification that says the disclosed read-only review sends the diff to that provider. Say that the job keeps that access while it runs, so the peer is held back by its adapter's read-only limits and not by the sandbox. If permission is refused, do not start the job. The other commands need no network and stay sandboxed.

If `start` fails without printing a job id, read `references/cross-model-recovery.md`.

## 4. Collect it

After your own review and the other readers, wait for the job in slices of up to 480 seconds until it has ended or its deadline has passed since the start time. Never start a slice that would cross the deadline, and put nothing between slices.

```bash
SKILL_DIR="<absolute path of the directory containing the SKILL.md you just read>";
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
"$PY" "$SKILL_DIR/scripts/peer-job-runner.py" wait --max-secs <remaining-slice-secs> --json "<job-id>"
```

At the deadline, run the same script with `reap <job-id>` and then `wait --max-secs 10` once, because a reap takes a moment. Then read the result with `result "<job-id>" --path <run-dir>/adversarial-<target>.json`:

- **Exit 0** prints the findings. Settle them like any other reader's.
- **Exit 2** means it is still running. Go back to waiting.
- **Exit 3** means it produced nothing usable. Read `references/cross-model-recovery.md` before deleting anything.
- **Any other exit** means the result could not be read safely. Name it in Coverage as a degraded cross-model pass and use none of it.

Agreement with the peer may raise confidence only when its result has `independence_verified: true`. That says its family differs from yours, not that the requested model served. In Coverage, give `cross_model_route`, `model_requested`, `effort_requested`, `receipt_supported`, `model_actual`, `effort_actual`, and `independence_verified` as the result states them, keeping the word `unverified`. Empty findings are reported as `cross-model pass: no additional issues`. A peer that never started is `cross-model pass: not run`, with the reason.

When you have the findings, or have given up on them, delete `<run-dir>/jobs/<job-id>/`. It holds the reviewed code.

The result sets the `peer.outcome` the JSON reports: `folded` when its findings are in the review, `in-process-fallback` when a local reader took its place, `not-run` when it never reviewed and nothing replaced it, `no-usable-output` when it ran and returned nothing usable, and `failed` when it broke or ran out of time.
