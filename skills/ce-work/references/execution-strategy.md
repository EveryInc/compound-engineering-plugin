# Working With Subagents

Read this before dispatching any worker. `SKILL.md` settles who writes the code. This file decides when a worker helps, what to tell it, and how its work gets back into the branch.

## When to use workers

**Run units in parallel when they are independent and each is large enough that working on them together finishes sooner.** That spends more tokens to save time, which is the intended trade. Run every other unit inline in this context: a chained unit gains no time from a worker, and a small one costs more to brief than to build. When this context is crowded enough that a clean window would materially help a chained unit, give it a fresh worker.

Units are independent only when nothing they need is still being built and nothing they write is shared. Look past the plan's `Files`: shared types and interfaces, migrations, lockfiles, generated output, registries, config, and a single dev server, database, or browser all count. Settle a doubt by reading the code. Hold back only the units that contend, and dispatch the rest together in one response, at most about 5 at a time.

**Workspaces.** Use an isolated workspace per worker when the host's subagent mechanism provides one. The host may cut that copy from its default branch instead of your tree, so give the worker the intended base commit SHA and have it stop and report unless its `HEAD` equals that SHA; then run that unit in the shared workspace or inline. Uncommitted work never reaches an isolated copy. Without isolation, dispatch from a committed tree, give every file and shared surface exactly one owner, and let no worker write the git index or run anything that changes shared state. Then wait for the whole batch to finish before you test or commit any of it.

## Which model a worker runs on

Use a mid-tier model for a unit whose plan section leaves no design choice open and which changes no contract other code depends on. Mid-tier means the host's general-purpose model one tier below this session's, never its smallest or fastest. Use the session model, with no override, for every other unit, whenever you cannot tell, and when the host names no such model. Take the name from the models the dispatch tool says it accepts, and pass the session's reasoning effort with it, because some hosts otherwise use a much lower default. When the host refuses the model, dispatch once more with no override. When a mid-tier worker cannot work out how to build its unit, or its code fails verification, give the unit, the changes so far, and its report to a fresh worker on the session model.

If the user's or project's active instructions or the live prompt name a model for this subagent, use that model instead of the default tier above. They can name it by the subagent's tier, by its prompt-asset name, or for the subagents being dispatched. Without such an instruction, a model configured for this subagent's role takes precedence over the default tier.

## Dispatch

Use a generic subagent, one whose whole brief is the prompt you send. When the host makes you name an agent, use only a name you have seen it list, and pick the plain one that adds no role of its own. Omit the `mode` parameter so the user's permission settings apply. Give each worker one unit, and never send a finished worker a different one. Correct a rejected call once, and queue a unit refused for capacity until a slot frees. Run a unit inline only when launching still fails.

A worker does not see this conversation. Give each worker:

- The plan path and a **bounded unit packet**: the unit's section, the Goal Capsule, the Definition of Done, the Verification Contract entries that apply, the R/F/AE/KTD text it cites, and any Product Contract Key Decision whose `Governs R…` links name the unit's cited R-IDs. Do not send "read the whole plan". A downstream worker may narrow that unit and authority, never broaden either.
- The user's stated limits from this run that bear on the unit, in the user's words, including limits the plan does not record. Where the plan and a user limit conflict, the limit wins and the worker reports the conflict.
- Include the active unit's prototype source citations with their qualifications about locality, availability, and the authority of requirements. Instruct the worker to inspect accessible, explicitly cited prototype decisions and selected screens or states before implementing the affected behavior, including when those sources are in another worktree. Keep edits and tests inside the assigned workspace.
- The text and citation of each Compound Pack rule matched to its files, with the resolver's `citation_rule` and the `extends` of every root that has one, given as team rules to honor that never widen the unit.
- The **What to build** and **Proof** sections of `references/implementation-loop.md`, verbatim.
- The answer to any question about the unit already settled in this run.
- What to do when a step is blocked. When the harness refuses an action or the environment cannot run a step, the worker holds that step and whatever depends on it, does not reach the same result by another route, keeps its finished edits in place, finishes the rest of the unit, and reports.
- No canonical commits: this session makes the commits and runs the authoritative tests. A worker may run its own unit's focused tests. It may commit only on its own branch, when the host hands results back that way.
- What to report: the files it changed, the unit's verification evidence, and whatever did not go as briefed, meaning each action refused, step held, thing left unverified, or change outside the unit's files. The evidence cannot be recovered from the tree afterward.

## Bringing work back

Integrate one unit at a time, in dependency order. Inspect the actual tree, not the paths the worker reported; run the tests on the integrated result; commit; then check the remaining results against the new state. A clean merge does not prove two results compatible. Remove an isolated workspace only when the host leaves that to you and its work is committed here. When results collide, or a worker edits broadly outside its unit, stop dispatching in parallel and finish the affected units serially.

Commit or revert only changes you can attribute to a worker. A change no worker accounts for may be the user's: preserve it and stop to reconcile.

A step a worker reported as held, refused, or unverified keeps the unit open. Retry it yourself only when your permissions and the user's limits allow, and not by a route the worker was told to avoid. Otherwise report it as a blocker. When a worker omits its evidence, recover what the tree allows and mark the rest unverified.
