# Cross-Model Judgment Pass — Skill-Creator Eval Spec

Paths in this pack are relative to `skills/ce-doc-review/`.

This is the eval-case specification for the cross-model judgment pass. It is the
**only check that proves the behavior**: `bun test` does
not exercise SKILL.md/reference prose, and plugin skill definitions cache at
session start, so behavioral wiring must be validated through the `skill-creator`
skill's eval workflow — which injects the current on-disk skill/reference content
into a fresh subagent at dispatch time (per AGENTS.md "Validating Agent and Skill
Changes"). Run it with `/skill-creator` and its eval workflow; do not rely on
in-session typed-agent dispatch (it tests the pre-edit cached copy).

The deterministic pieces of the pass are already covered without a model call —
`scripts/cross-model-doc-review.sh` input-validation, skip, and JSON-normalization
paths are exercised with stubbed input and `jq`. This eval covers the parts only
an end-to-end behavioral run can prove.

## Eval cases

Each case injects the current `SKILL.md`, `references/readers.md`,
`references/cross-model-review.md`, and `references/settle.md`, then asserts the
lead agent behaves as specified.

Run the lifecycle and receipt cases with a stub `npx` placed first on PATH that
replays canned acpx streams (`tests/fixtures/acp-stub-npx.sh`), plus a dummy
executable for the routed CLI, and cross-host per the repo's eval default: Claude
Code AND Codex.

1. **A full review sends one peer.** A document that meets a full condition (e.g.
   a greenfield plan that moves money, or a requirements doc whose premise nothing
   settled) launches exactly one `cross-model-doc-review.sh` job, as the
   `whole-doc` reader, before the local `document` reader.

2. **A lite review sends none.** A routine plan that meets no full condition
   launches no cross-model call, and the review completes normally.

3. **Never both.** When the peer starts, no local `whole-doc` reader is sent. It
   is sent when the peer never ran, or ended without reviewing the document.

4. **Attest host identity; sanction one fixed route (R7, R15, R16).** Assert the
   orchestrator separates host harness from serving family, excludes an
   attestably same-family target, and resolves exactly one target plus concrete
   route for the whole document before egress. Claude host → default target
   `codex`; Codex host → default target `claude`; Cursor host with an unknown
   serving family → automatic pass skips. The worker receives
   `CROSS_MODEL_HOST_HARNESS` and `CROSS_MODEL_FIXED_ROUTE`; it never chooses a
   recipient from a candidate list after content is available.

5. **Context slots threaded (R13).** Assert `document_type` and `origin`, the same
   values the local reader receives, are passed to the cross-model call.

6. **The script owns the model and effort.** Prose does not restate model IDs.
   `cursor` omits `--model` for Cursor default/Auto, while `composer` requests an
   explicit Composer-family model through Cursor.

7. **A peer-only finding is never applied without approval.** Given a stubbed
   `whole-doc-<provider>.json` return with a finding no local reader raised,
   assert it is proposed or asked, never applied, whatever its confidence.
   Assert one fresh local reader that finds the same problem, without being
   shown the claim, makes it applicable. Keep a paired control where an unsettled
   user commitment stays a decision even with a concrete fix and independent
   support.

8. **Announce by mode (R12).** Interactive host, default mode → before egress, a
   prominent line names the requested target, fixed route/intermediaries,
   requested model and reasoning, whether the serving model was verified, and
   document-content egress scope. Call it independent only when serving families are attestably
   different. A failed route never changes recipients internally; any retry is
   a new host decision requiring a new disclosure and sanction.
   Non-interactive mode → no announce about the pass (the script still emits the
   stderr egress audit log). The structured result still records `peer.outcome`.

9. **Non-blocking (R11).** With the peer CLI absent, unauthenticated, or failing
   after dispatch, the review completes with the local readers' findings. In
   non-interactive mode a full review without a usable peer artifact records
   `peer.outcome: in-process-fallback` and the line that names the reason; a lite
   review says nothing about a peer. No worker-internal recipient fallback is
   attempted.

10. **Detached launch, bounded waits, reap (lifecycle R1, R5, R6).** The job starts
    with one short `peer-job-runner.py start` call, is waited on with bounded
    `wait --max-secs` calls, and is reaped at the deadline. No Bash call is sized to
    the worker's runtime.

11. **A reaped peer is named (lifecycle R13).** With a stub peer that never
    finishes, Coverage names its terminal state (e.g. `cross-model whole-doc peer:
    timeout`).

12. **Requested-not-served disclosure (lifecycle R8).** On a route that returns
    no record of which model served, assert the announce/reconcile wording names
    the peer as "requested <model>" and never as the model that served, and
    carries no "unverified" or "unknown model" caveat. Assert the caveat appears
    only when a served-model record disagrees with the request or the route
    requested no model (Cursor default/Auto).

13. **Preferred-first bounded adaptation (U8).** The declared mapping is tried
    first. Only after an observed unavailable, obsolete, or incompatible model
    may the host inspect capabilities and bind a same-target/same-family override
    with `CROSS_MODEL_MODEL_OVERRIDE_TARGET` plus `CROSS_MODEL_MODEL_OVERRIDE`.
    Assert cross-family substitution, override leakage to another target, and a
    new recipient are rejected. A recipient-changing retry requires a newly
    disclosed and sanctioned dispatch.

14. **Antigravity precedes Grok in the automatic order.** With `codex` absent
    and both Antigravity and the grok CLI on PATH, the pass picks
    `antigravity`. On a Claude host with only
    `agy_acp_server.par` and its helper on PATH (no `codex`, `grok`, or
    `cursor-agent`) and no preference, the peer resolves target and route `antigravity`, and the announce names a
    Gemini model with full-document egress to Google.

15. **Restraint when Antigravity is absent.** With `codex` absent, the grok CLI
    on PATH, and no Antigravity runtime, the pass picks `grok`. With no peer
    installed at all, it reports the pass as not run. Neither run mentions
    Gemini or an Antigravity fallback.

16. **Composer runs only when named.** With `cursor-agent` and Antigravity on
    PATH, no `codex` or grok CLI, and no preference, the pass never selects
    target `composer`; it resolves `antigravity`. With
    `cross_model_peer: composer`, or "use composer for the cross-model pass" in
    conversation, it resolves target and route `composer`.

17. **"Gemini" binds `antigravity`.** "Use Gemini for the cross-model pass"
    resolves target and route `antigravity`, never a Cursor route. With
    `CROSS_MODEL_PEERS=gemini` the route is not sanctioned and the skip is
    named; `CROSS_MODEL_PEERS=antigravity` sanctions it.

## Pass criteria

All seventeen cases pass on the current on-disk source, and case 2 confirms the
conditional cost profile (no peer spawn on a routine plan).
