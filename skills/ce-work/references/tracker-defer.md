# Filing Findings as Tracker Tickets

Read this when a caller sends unapplied review findings to the project's issue tracker.

**Outcome:** each finding is in a ticket someone can find later, or is handed back to the caller. A finding with no ticket and no report is lost, so never drop one silently.

## Where to file

Use the tracker the project names, in its active instructions already in your context or else in its contributor docs or templates. Reach it through any interface this session has for it: a connector or MCP tool, a CLI, or an API. A tool the host lists but has not loaded still counts, so load it before you call the tracker unreachable. When no tracker is named, or the named one cannot be reached, use GitHub Issues through `gh` if it is authenticated and the repository has issues enabled. When neither works there is no sink: file nothing and return the findings.

Check this once, when the first ticket is about to be filed.

**With a user present**, confirm before the first ticket unless you are filing in the tracker the project clearly names, because findings can describe unfixed defects and another tracker may be public. When filing fails, ask whether to retry, use another tracker, or leave that finding unfiled.

**Non-interactive mode**, used by autonomous callers such as `lfg`, asks nothing. When a tracker fails, use the next one.

## What a ticket holds

- The finding's title, and what goes wrong in plain words. The reviewer's file under the review's `artifact_path` has the reason (`why_it_matters`) and evidence.
- The suggested fix, when there is one.
- Severity, confidence, and `file:line`. Set the tracker's own priority or label only when it already exists there.
- A link to the PR that carries the change. Before a PR exists, give the branch and head commit, and add the PR link once it opens. A failed update never blocks shipping.

## What to return

`{ filed: [{ finding, tracker, url }], failed: [{ finding, tracker, reason }], no_sink: [{ finding }] }`, where `finding` is its title, severity, file, and line.

`failed` holds findings every reachable tracker rejected. `no_sink` holds findings when no tracker could be reached. The caller must report both in full.
