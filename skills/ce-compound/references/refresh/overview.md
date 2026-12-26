# Refresh

Audit the learnings under `<root>/solutions/` against the current codebase, apply the maintenance actions the evidence supports, and deliver a complete per-doc report plus committed changes. The report and the corrected document set are the deliverables. The store only compounds value if every doc can be trusted.


## Mode

**Read `references/refresh/modes.md` now.** It reads the mode off the arguments and defines what each mode may apply unattended, the stale-marking fallback, the question tools, and the `CONCEPTS.md` bootstrap.

Two rules hold in both modes. A failed write is recorded as **recommended**, and the run continues. And a question is asked through the host's blocking tool, or through the numbered-options fallback that reference defines. It is never silently skipped.

## Worth

Every refresh judges worth as well as accuracy: a lesson should live in one place, in the strongest form that holds it. **Read `references/refresh/worth-audit.md` before Investigate.** It adds the bar, the evidence rule, and the routing, including the changes a refresh makes to `CODING_STANDARDS.md`. When the user asked for drift fixes only, do not read it and do not apply its test; the accuracy refresh is the whole run.

## Artifact Root

Resolve `<root>` when you first compose a `<root>/solutions/` path, following the Artifact Root section of `SKILL.md`. Pass the resolved `<root>/solutions/` path to any subagent, not the config. Every subagent spawn omits the `mode` parameter, so the user's permission settings apply.

## Scope

Candidates are the `.md` files under `<root>/solutions/`, excluding `README.md` and anything under `_archived/`. A hint that matches nothing never widens the scope. A refresh that a non-interactive capture started takes the stale docs that capture found as its whole scope. It audits those docs and no others, and the narrowing strategy does not apply. **Read `references/refresh/scope.md`** for the narrowing strategy, what each mode does on a miss, the empty-store message, triage order, and the README-row cleanup each action carries.

## Investigate

**Read `references/refresh/investigate.md`** for the staleness dimensions, auto-memory rules, subagent roles, and category-shape notes.

Check each learning against the current codebase, then check the set for overlap, supersession, and contradiction. A contradiction misleads actively, so it outranks individual staleness.

Judge a learning's code citations against the repository's default branch, where the learning lives, not against a working tree that may hold unmerged work. A citation that matches the default branch has not drifted. A refresh that a capture started is the exception: the captured fix is what made the doc it audits stale, and the edit ships in the same change as that fix. Wherever these refresh references say to read code on the default branch, that refresh reads the code the captured lesson merges with instead, the tree `references/grounding-validation.md` defines under "Which tree is the ground truth". That holds in a prompt it gives a subagent too. When a cited line number no longer points at what the learning describes, cite the function, class, or config key that defines it instead of a new line number.

A knowledge-track learning sometimes points at a guidance file it names or links, such as a skill's `SKILL.md`, a runbook, or an instruction file. Compare only guidance the learning names. Never search the guidance layer for one.

Every investigation subagent's prompt carries that reference's **Subagent prompt** clauses verbatim: search tools, auto-memory, the citation rule above, and this one:

> If the learning is knowledge-track and names or links a guidance file (a skill's `SKILL.md`, a runbook, a root instruction file), read that file and, when it states a different order or a contradictory rule for the same procedure, return both conflicting quotes plus which side current code follows — or that code witnesses neither. Read only guidance the learning names; do not search for one, and do not edit it.

## Classify

Every doc gets exactly one outcome: **Keep**, **Update**, **Consolidate**, **Replace**, or **Delete**. A doc is never archived in place: there is no `_archived/`, since version history is the archive.

**Read `references/refresh/classify.md` before assigning any of them.** It defines each outcome's meaning, the Update/Replace boundary, the auto-delete rule and its pre-checks, the relocation and split rules, the retrieval-value test, unverifiable-is-not-false, pattern docs, and what interactive mode asks.

Two boundaries hold whatever the evidence says. A refresh never changes product code. A claim about current mechanics follows current code, but independently supported guidance does not become false merely because implementation stopped satisfying it: classify the doc from the guidance evidence and report the implementation conflict as a potential product regression. And when a learning contradicts guidance, the refresh reports that; it must never edit a skill, runbook, or instruction file. Its report names `ce-retro` as the owner of that fix and does not invoke it. The refresh also writes no checks. `references/refresh/worth-audit.md` governs what it changes in `CODING_STANDARDS.md`.

## Execute

Read `references/refresh/per-action-flows.md` and follow the section matching each doc's classification, one flow per doc. It defines the criteria, the relocation and split procedures, the replacement subagent contract, and citation cleanup.

## Vocabulary Capture

After the per-doc actions, reconcile the domain terms flagged during investigation with `CONCEPTS.md`. **Read `references/concepts-vocabulary.md` unconditionally.** Its qualifying criteria are non-obvious, so a "nothing qualifies" judgment reached without reading it is a shortcut, not a result.

Edits apply silently in every mode. The report's `CONCEPTS.md` line records what the scan found, including "scanned, no qualifying terms".

## Report

**Print the full report as markdown.** It is the deliverable, not an internal summary, and in non-interactive mode it is the only one. Keep it self-contained and never abbreviated, split into **Applied** and **Recommended**. **Read `references/refresh/report.md`** for the summary block, per-file detail, and what belongs under Recommended.

A refresh that a non-interactive capture started prints no report of its own and does not read that reference. Its result goes on the capture's terminal report, which `references/report.md` defines: one `Refreshed:` line for each doc in its scope, giving the doc, the outcome, and what changed or why nothing did.

## Commit

Skip if nothing changed. Skip also when a capture started this refresh, attended or not: do not read `references/refresh/commit.md`, and ask nothing about committing. The refresh's changes stay in the working tree beside the capture's own writes, and the capture's caller or the user commits both together. Otherwise stage **only** the files this refresh modified, and commit in the repo's convention. **Read `references/refresh/commit.md`** for the per-mode branch decision and the git-failure fallback.

## Discoverability Check

A refresh that a capture started skips this section and does not read its reference, because the capture runs its own Discoverability Check when the refresh returns. Otherwise, after the report, check that the project's instructions would lead an agent to `<root>/solutions/` before working in a documented area. Do this every time: the store only compounds value when agents can find it. **Read `references/refresh/discoverability.md`** for what the reader must learn, the smallest-addition rule and its tone, the `CONCEPTS.md` variant, consent versus a report line per mode, and folding a late edit into the commit.
