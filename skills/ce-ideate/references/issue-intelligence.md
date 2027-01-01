# Issue Intelligence

Read this when the user asks about the reports in an issue tracker as a body, before sending any agent. A named bug to improve is an ordinary subject, not this.

The steps run in order, and only you can ask the question in the middle, because a subagent cannot: **scan**, then **fall back or scope**, then **cluster**, then wait for the themes before generating. The scan does not cluster.

The lens works against whichever tracker is reachable — GitHub, Linear, or Jira. Probe by capability (a connector/MCP, a documented API, or a documented CLI), never by assuming a specific binary exists. A missing binary or env var is not proof the tracker is unreachable.

## a. Scan call

Read `references/agents/issue-intelligence-analyst.md` and dispatch a generic subagent seeded with that prompt, the focus hint, the `<scratch-dir>` from `references/scratch.md`, and the instruction that it is in **SCAN mode**.

It probes tracker access, does one bounded fetch, persists that fetched set to `<scratch-dir>/issue-scan.json`, and returns the distribution, a signal count, and an ambiguity assessment. It does **not** cluster.

The scan call may run alongside the other grounding agents.

## b. Fallback markers

Two outcomes end the lens before the cluster call. Both are warn-and-proceed — never block the run on them:

- **First line is the `Issue analysis unavailable:` marker** (no reachable tracker) — log `"{that message}. Proceeding with standard ideation."` and continue with the remaining grounding.
- **Fewer than 5 eligible issues** — note `"Insufficient issue signal for theme analysis"` and continue.

In both cases generate with the ordinary lenses, keeping everything else the request set. Ask no scoping question.

## c. Scoping question (the orchestrator decides; at most one question)

Read the scan's ambiguity assessment.

**Auto-scope silently by default.** Compose the scope from focus hint → priority (when populated) → workflow-state → recency.

Ask **one** blocking scoping question as `SKILL.md` describes **only** on irreducible ambiguity: two or more coherent, materially-different scopes that no single deliberately-varied sample could fairly represent. Skip it entirely when the scan is unambiguous.

Its options are the scan's distribution-derived slices plus an always-present **"analyze a representative sample of everything,"** so the user can decline to narrow. When the slices plus that option would exceed the platform's blocking-tool option cap (Codex `request_user_input` takes 2-3 explicit options; `AskUserQuestion` takes 4), show the highest-mass slices that fit and fold the rest into the representative-sample option, or fall back to a numbered chat list. **Never drop the representative-sample option.**

With nobody to ask, take the representative sample.

## d. Cluster call

Dispatch the analyst again in **CLUSTER mode**, passing the resolved scope **and the same `<scratch-dir>`** so it reuses the persisted `issue-scan.json` rather than re-fetching. It returns the leverage-ranked themes plus coverage accounting.

## e. What the themes carry forward

The grounding given to the idea agents carries the theme summaries (titles, descriptions, issue counts, leverage, trend directions) and the cluster call's coverage accounting: fetched, eligible, analyzed, excluded, and unknown remainder, with any `>N` lower bound. The ideation file states that accounting too, because it tells the reader the coverage was not exhaustive.

Up to four of the highest-leverage themes replace the lenses, one per agent. With fewer themes than agents, give the remaining agents ordinary lenses.
