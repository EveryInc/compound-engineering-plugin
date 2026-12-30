# `ce-pov`

> Judge a supplied subject against this project's evidence and constraints, with an oracle panel when requested.

`ce-pov` answers what should happen and why. It returns a supported judgment on an external-adoption question, a document's direction, or supplied approaches. [`ce-explain`](./ce-explain.md) answers how something works and why it has its current shape. Investigating a past decision does not establish that it remains the right decision today.

## Examples

```text
/ce-pov should we adopt Drizzle ORM here?
/ce-pov what do you think of docs/plans/new-checkout.md?
/ce-pov should we keep polling or rely only on notifications?
/ce-pov does this CVE affect us?
/ce-pov oracle this proposal
/ce-pov compare your take with Grok and Claude
```

“Oracle this” in an ongoing discussion requests the same panel as an explicit invocation. Other requests for independent model opinions also work; merely mentioning or declining a panel does not trigger one.

Use `ce-bakeoff` when a defined brief needs concrete competing solutions developed before selection. Use `ce-ideate` to discover an open field of opportunities. Use `ce-doc-review` when you want findings, not a take.

## Grounding and judgment

Every judgment must rest on concrete verified project evidence. External adoption also requires a verified external source. For document takes and supplied approaches, external evidence is required when an external claim carries the conclusion. Conversation claims are hypotheses until corroborated.

Rules from the [Compound Packs](./packs.md) your repo declares count as decisions the team already made. A judgment can still go against one, but it says so, gives the evidence, and counts changing the rule as part of the cost.

When a quick test would settle the question, the skill runs it in private scratch and judges on the result. It changes nothing in your project or anywhere else. A test it cannot run within those limits is named as the next step.

A failed evidence floor returns a Hold or explicit blocker with the missing evidence. The skill does not manufacture a confident recommendation. A valid conclusion may also be to wait, reject a candidate, or leave a choice open because either approach is viable.

The question determines the content:

| Subject | Result |
|---|---|
| External adoption or exposure | Adopt, Trial, Hold, Reject, or Not-our-problem, with evidence and conditions |
| Document | Overall direction, decisive strengths and risks, and recommended next action when justified |
| Supplied approaches | A supported position or honest toss-up, with the material tradeoffs |

These are content contracts, not mandatory visible headings. Presentation follows the consumer's needs. Research effort scales with reversibility and consequences, rather than imposing a screen count on the answer.

The skill investigates directly. When a judgment requires an explanation of unresolved behavior or rationale, it can call `ce-explain` with the question and the decision it informs. It reuses adequate evidence and retains ownership of the judgment. If `ce-explain` is unavailable, `ce-pov` must still gather the required evidence.

## Interaction and return

Clear questions proceed without confirmation. The skill looks up facts it can verify. If essential context is still missing, it returns **Blocked — missing context**, explaining what is missing and why it matters. This applies to direct and workflow invocations; the caller decides whether to ask for clarification.

A calling workflow receives the judgment and control back, without a menu or capture offer. An explicit oracle request still runs the panel. A recommendation alone does not authorize implementing it. Requested downstream work must remain within scope, authorized, non-destructive, and supported by a result that resolves the decision needed for that action.

A requested write-up expands the judgment in the needed format. Ordinary answers need no file. Publication and durable capture are separate requested actions.

## Oracle panels

The skill forms its own position before consulting peers. Bare oracle selects up to two reachable different-model peers, using your stated or configured preference first and then the order Codex, Claude, Antigravity, Grok. Cursor and Composer run only when you name or configure them. Named peers are honored exactly without the two-peer cap. Peer opinions inform the decision rather than voting on it. Material disagreement receives bounded reconciliation, and the result reports alignment or dissent honestly.

A failed peer does not block the solo judgment, but the result discloses who ran and who could not. Serving-model attribution comes from receipts, not requested model names. Ongoing workflows do not get unsolicited panel offers; explicit requests still take the panel path.

### Peer target names

Target names distinguish models from harnesses and are not aliases for each other:

| Name | Resolves to |
|------|-------------|
| `Cursor` | `cursor-agent` using its configured default/Auto model |
| `Composer` | A Composer model through Cursor |
| `Grok` | Native grok CLI when installed; Grok through Cursor only when asked, or when the grok CLI is missing and Cursor is allowed |
| `Antigravity` (or `Gemini`) | A Gemini model through Google Antigravity: `gemini-4-neon` when your account offers it, otherwise `gemini-helium` or the account's advertised Gemini 4 model. Never chosen when the session itself runs on Gemini or inside Antigravity. An egress allowlist (`CROSS_MODEL_PEERS`) must name it as `antigravity` |
| `Pi` | The Pi coding agent on its configured model, or a `provider/model` you pin. Pi can serve any provider, so its POV is never counted as independent. Never chosen when the session itself runs inside Pi |

Cursor Auto is labeled unverified unless a serving-model receipt exists. Without that proof it does not count as independent cross-model corroboration.

### Requirements and trust boundary

Peers run through [acpx](https://github.com/openclaw/acpx), which talks to each agent CLI over the Agent Client Protocol. It needs Node 22.13 or newer with `npx`, `jq`, and the peer's own CLI. On native Windows, OpenCode, Antigravity, and Pi are reported unavailable, because they cannot be launched there yet. npm selects the newest acpx release from the tested compatibility range that satisfies its `min-release-age`/`before` policy. The range starts at 0.18.0, which fixes unsafe read-approval handling in older releases, and stops at the newest validated release. If none qualifies, the peer is unavailable; npm policy is never relaxed. Downloads are reused from the npm cache. Resolution failures receive one metadata refresh without changing npm policy. If npm still reports a date cutoff, the worker names the `min-release-age`/`before` settings to check. When a prerequisite is missing, that peer is reported as not run and nothing is sent.

Antigravity prefers the `agy` CLI's built-in `agy acp` server using your existing `agy` login, and falls back to the standalone ACP runtime (`agy_acp_server.par` on `PATH` with `localharness_external` beside it or at `ANTIGRAVITY_HARNESS_PATH`) when `agy` is absent. On long prompts the standalone runtime can hang and return nothing, so install `agy` instead (see the [prerequisite note in `ce-code-review`](./ce-code-review.md#cross-model-adversarial-pass)). For standalone `agy_acp_server.par`, put `{"auth":{"type":"oauth-personal"}}` in `~/.gemini/antigravity-acp/settings.json`, run `acpx antigravity exec ok` once in a terminal, and finish the browser sign-in (the skip message gives the supported version-range command). If the peer is not signed in, it is skipped before anything is sent. Each run gets a private Gemini home that is deleted afterward, and Google API key and cloud project variables are removed from its environment, so it bills your Antigravity subscription.

Peers read the repository you are already working in. Each route denies the peer's write requests and uses the agent's read-only mode where it has one, but this is best effort rather than a sandbox: the Codex adapter can still write. Claude peers start in safe mode, so the repository's project settings and hooks do not apply to them. Pi asks no permission before using a tool, so Pi peers run with only its read, search, and list tools, no MCP servers, and none of the repository's Pi settings or extensions. Served models are recorded from what each adapter reports. Codex, Claude, the native Grok CLI, and native `agy acp` report one; Cursor, OpenCode, standalone Antigravity, and Pi routes stay unverified. Standalone Antigravity still counts as an independent Gemini voice, because the route requests an explicit Gemini model that the runtime must offer before anything is sent.

---

## In a workflow

Use `ce-pov` when an existing subject needs a judgment. Use `ce-explain` when understanding is the result needed. Neither is a mandatory stage before planning. Open-ended option generation belongs to `ce-ideate` or `ce-brainstorm`; findings review belongs to `ce-doc-review`.

A bounded selection question can be assessed when the realistic options and criteria are knowable. An open field or missing criteria returns that unresolved scope to its owner rather than disguising requirements discovery as a verdict.
