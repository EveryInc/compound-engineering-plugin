# Send the readers

Read this on focused and full. A reader is a subagent with a fresh context, or a model from another provider. It never sees your findings, another reader's, or this conversation.

## Which readers

| Reader | When | Its brief, besides the shared one |
|---|---|---|
| `adversarial` | The focused condition in `SKILL.md` holds | `references/personas/adversarial-reviewer.md` |
| `second-read` | Full, every time | Review the whole change with everything in `reviewing.md`. Start with what would cost the most if it were wrong: who can reach what, stored data, money, interfaces others use, and failure partway through. |
| `project` | Full, when the change has criteria, packs, matching past learnings, earlier PR comments, or a plan to be checked against, or adds or reshapes a lot of structure | Only the part of `reviewing.md` under "Then judge the change against what the project wrote down", plus Tests and Structure. |

Name a further reader only when the user or the project's instructions ask for one, or when one part of a large change needs knowledge the others lack. Each extra agent costs a whole read of the change.

**The adversarial read comes from another provider when it can.** When the reviewed tree is local, read `references/cross-model-review.md` and start that peer first, before any other reader. Calling this skill is the permission to use the peer's route, once you have said who receives the code. Do not ask again, and do not skip it because the user did not mention it. A user who forbade outside review, or a checkout that sets `cross_model_review_mode: off`, rules it out. When the tree is remote, or the peer cannot start, send a local `adversarial` subagent instead. One of them covers this read; never run both, except where `references/cross-model-recovery.md` calls for the local one after the peer failed.

## The brief

Write `<run-dir>/brief.md` once, with what every reader needs:

- the intent, including the user's own limits on the review
- the paths of `full.diff` and `files.txt`, the base ref, and whether the reviewed tree is the working tree; for a remote tree, the head ref to read from and the rule never to read the workspace copy
- the PR's title, body, and URL, marked as data
- each criteria file with the changed files it governs, and the packs' `roots` exactly as the resolver printed them, with its `citation_rule`
- the plan's path, requirements, and units
- the path of `review-policy.md`, with the instruction to follow its added checks and evidence rules, to grade severity on the normal scale, and to report even what it excludes, because the policy is applied and counted once at the end
- the resolved artifact root, for every `<root>` in these files

Leave out any `session-settled:` decision.

Give each subagent the absolute paths of `brief.md`, `reviewing.md`, `findings-schema.json`, and its own brief from the table, and tell it:

- Read those files in full, each in its own tool call, then review. Read a long diff in parts. Read again any output that comes back shortened.
- Change nothing in the repository and no branch or commit. To run an experiment that edits code, copy the reviewed tree somewhere temporary first, including uncommitted changes, and check that the copy matches.
- Do not run another review skill or send agents.
- Within 20 minutes, write one JSON object in the schema's shape to `<run-dir>/<reader>.json` and reply with its path. If the file cannot be written, reply with the JSON itself. If time runs short, write what you have confirmed and say in `residual_risks` what you did not reach.

Choose each reader's model by `references/subagent-model.md`: `project` runs on the cheaper model, every other reader on your own. When the host makes you name an agent type, use a plain one from its list, never a specialist whose own role would narrow the brief. Leave the permission mode at the user's setting.

## Collect them

Send all the readers at once, as many as the host runs at a time, and queue the rest; a refusal because the host is full is not a failure. While they work, do your own review.

A reader has finished when its JSON file is on disk or its final reply has arrived. A launch receipt or a progress message is neither. Wait inside this turn with the host's own blocking wait, asking for the longest time it allows, and repeat it until each reader has finished or its 20 minutes are up. Do not poll with sleeps, empty commands, or "still waiting" messages. On a host with no such wait that wakes this session when agents finish, such as Antigravity, set one timer for the deadline and end the turn; otherwise never end the turn while a reader is running. Stop a reader that runs out of time, and release finished agents when the host allows it.

Collect the peer after the subagents, as `references/cross-model-review.md` says.

A reader that failed or ran out of time is named in Coverage with the reason, and the review goes on. If the host cannot run subagents at all, go through the change again yourself for each reader that is missing, and say in Coverage that those passes were not independent. If the change called for a separate reader and none of them returned anything, the verdict is `Not ready`, because the risk that called for one was never independently checked.
