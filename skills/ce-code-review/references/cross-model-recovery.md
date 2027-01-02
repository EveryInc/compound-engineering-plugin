# When the peer did not review

Read this when `start` printed no job id, or when the result came back with exit 3. Decide one thing: what covers the adversarial read now. The review never fails because of a peer.

## No job id

The runner itself failed, for example on an unresolved script path. Fix the call and run the same route, target, model, and base again. Stop when the same failure repeats or the deadline is near. Then send the local `adversarial` reader. Settle this before the other readers go out.

## Exit 3

Read the job's `out.log`, including lines that start with `peer skip evidence`, and judge what it shows as a whole. Then take the first row that fits:

| What happened | What to do |
|---|---|
| `host serving family unattested` | Nobody else can settle that. Send the local reader. |
| `transport unavailable (pre-egress, shared)`: Node, `npx`, or the acpx download failed | Every route needs it. Send the local reader. Nothing was sent to a provider. |
| `transport unavailable (pre-egress, route)`, for a reason other than the model | Replace the peer. Nothing was sent to a provider. |
| The model was refused, and the script chose it | Start one new job on the same route with the closest model of the same family, from `peer skip evidence (advertised models)` when it is there. Pass it as the model override. Say which model was refused and that `cross_model_model` can name one that works. |
| The model was refused, and the user or config named it | Never swap it. Replace the peer. |
| The provider was overloaded or limited the rate | The worker already retried where that could help. Send the local reader. |
| It ran out of turns | Send the local reader. |
| Authentication, a used-up quota, or a CLI that failed before reviewing | Replace the peer. Report a login problem as the user's only when the job plainly reached the provider; a sandbox gives the same message. |
| The job crashed after it started | Run the same route again by hand while the failures are new and time remains. Keep the target, model, base, and read-only limits. If that fails, say the adversarial read is degraded. |
| It timed out, or the log cannot show whether it reviewed | Name the state in Coverage. Send no replacement. |
| It finished and returned nothing usable | `cross-model pass: peer ran, no usable output`. Send no replacement unless the log shows that it never reviewed. |

**On focused**, the peer was the only separate reader, so send the local `adversarial` reader in the last two rows as well.

Never pick another model for `antigravity`. Its worker already tried its fallback, so replace the peer.

**Replace the peer** means: if the user did not name this peer themselves, and another installed and allowed target of a different family is left, tell the user the new recipient and start one job there within the same deadline. If the user named the peer, or there is no other, or the replacement fails too, send the local `adversarial` reader. Replace once only, whether it is the peer or its model, and never change recipient without saying so.

When the local reader takes over, Coverage says exactly `adversarial lens: in-process fallback (cross-model peer not run: <reason>)`, and `peer.outcome` is `in-process-fallback`. Never call it `harness-native fallback`: `ce-work` uses those words for a change that this skill did not review.

## Trust boundary (maintainers)

The peer reviews the **current work tree** against `git diff <base-ref>`. Reviewed code/diff content is sent to an external model provider (OpenAI, Anthropic, xAI, Google, or Cursor, depending on the resolved peer). `CROSS_MODEL_PEERS` restricts which providers may receive content.

**Isolation differs from ce-doc-review by design.** Doc-review embeds a self-contained document and denies every permission from an empty workspace. Code-review needs surrounding code context, so peers run **in-tree**: every route runs through acpx (an Agent Client Protocol client, which needs Node 22.13 or newer with `npx`) from the repository root, and acpx passes it no MCP servers. acpx approves the peer's read and search requests and denies every other permission request, and each adapter runs in its read-only mode where it has one. That removes a tool only where the agent asks permission before using it, so the routes differ in what the peer can still do:

| Route | Reads outside the repository, including the staged large diff | Tools still usable without permission |
|---|---|---|
| `claude` | Allowed (a read permission, which acpx approves) | Reads and searches; read-only shell commands such as `git diff`. Web tools are denied |
| `codex` | Allowed | Reads anywhere and shell commands, including writes: its adapter does not enforce read-only mode |
| `grok-cursor`, `cursor`, `composer` | Allowed | Reads and searches anywhere |
| `grok-cli` | Small diff: refused (it reads through acpx, which rejects paths outside the repository). Large diff: allowed, through its own read tool | Reads inside the repository; web fetch and web search, which its ACP server cannot disable. On a large diff its own tools also write without asking |
| `opencode` | Allowed (its config allows external-directory reads) | Reads anywhere; edits, web, and subagents are denied in its config |
| `antigravity` | Allowed (a read permission, which acpx approves) | Reads and searches. Shell commands and edits ask permission and are denied. It loads skills only from its private per-run home and the repository's `.agents/skills` and `.gemini/skills` |
| `pi` | Allowed (its own read tool, which asks no permission) | Reads, searches, and lists files anywhere. Pi asks no permission, so its launcher enables only those tools and turns MCP off; the repository's Pi settings, extensions, and skills do not load |

On a diff too large to inline, every route gets the staged diff's private path instead of the diff. `grok-cli` then runs with its own file tools, because acpx's file access refuses that path. Claude starts in safe mode and OpenCode with `OPENCODE_DISABLE_PROJECT_CONFIG=1`, so the reviewed repository's Claude settings and hooks and its `.opencode/{plugin,agent}` do not load. The worst case is disclosure of the reviewed content, except on the codex route, and on `grok-cli` with a large diff, where a peer could also change files. The script's stderr audit log records each send so every transfer is auditable even in `mode:agent`.
