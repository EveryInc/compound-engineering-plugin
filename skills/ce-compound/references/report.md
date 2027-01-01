# Completion reports

## Success Output

**User-runnable refresh rendering.** The reports below print a refresh invocation for the user to copy. Default to `/ce-compound refresh <scope>`; use `$ce-compound refresh <scope>` only when the active host is Codex or explicitly documents dollar-prefixed skill invocation. Render only the invocation as inline code and output one form only.

### Non-interactive mode

Emit a structured terminal report as the last thing this skill writes. No "What's next?" question, no blocking prompt. The report ends this skill, not the turn. When a caller invoked this skill, its next step follows the report in the same session; otherwise end the turn. End with `Documentation complete` as the terminal signal so callers can detect completion.

For `depth:lightweight`, use this lower-overhead report after the Lightweight Mode workflow:

```
✓ Documentation complete (non-interactive lightweight mode)

File: <root>/solutions/<category>/<filename>.md  (created | updated) | none
Also written: <test, lint rule, or standard path, and how it was proven> | none
Recommended form: none | <form>: <where, the defect shape, the failure message or rule text>
Track: <bug | knowledge>
Category: <category>
Grounding: <mechanical check clean | N flags adjudicated>
Discoverability: <no gap | gap noted — instruction-file tip emitted | not applicable — no active project instructions>
CONCEPTS.md: <not present | scanned, no qualifying terms | updated — N added, N refined, N folded, N scrubbed>
CONCEPTS.md discoverability: <not checked — CONCEPTS.md unchanged | no gap | gap noted — instruction-file tip emitted | not applicable — no active project instructions>
Refresh recommendation: <none | /ce-compound refresh <scope>>

Documentation complete
```

For `depth:full` or backward-compatible non-interactive calls with no depth token, use the Full report:

```
✓ Documentation complete (non-interactive mode)

File: <root>/solutions/<category>/<filename>.md  (created | updated) | none
Also written: <test, lint rule, or standard path, and how it was proven> | none
Recommended form: none | <form>: <where, the defect shape, the failure message or rule text>
Track: <bug | knowledge>
Category: <category>
Overlap: <none | low | moderate — see <path> | high — existing doc updated | high — moved up a form>
Moved: <none | <learning path> (removed | cut down to <what it still holds>) -> <path of the form that now holds the rule>>
Grounding: <clean | N flags adjudicated (X fixed, Y annotated, Z confirmed) | N claims softened or corrected | degraded — merge-state claims unverified offline>
Instruction-file edit: <none needed | gap noted, not applied>
CONCEPTS.md: <scanned, no qualifying terms | created with N entries (M seeded from the learning's area) | updated — N added, N refined, N folded, N scrubbed>
Refreshed: <none | <learning path> (<Keep | Update | Consolidate | Replace | Delete | marked stale>): <what changed, or why nothing did>>
Refresh recommendation: <none | /ce-compound refresh <scope>>

Documentation complete
```

`Documentation complete` means the run wrote something, including when the only file written is a test or a standard. Track, Category, Overlap, and Grounding then read `n/a`.

When this run's refresh covered several docs, print one `Refreshed:` line for each of them.

**A widened standard** (`references/form.md`). When the run widened a rule instead of adding one, `Also written:` names the standards file, says the rule was widened, and quotes the rule's text from before the change, so a reader can see what the rule used to say without opening the diff. When the rule sits under a line that names another file as its owner, `Also written:` also names that owner, because this run left the owner's copy unchanged. When the rule to widen sits inside a block another tool manages, the run left it as written and added the case as one condition outside the block. `Also written:` lists that condition as it lists any standard, then quotes the rule in the block and says this run left it unchanged.

**A lesson that came back** (`references/form.md`). When a stronger form replaced the learning, `Moved:` names the learning, what happened to it, and the path of the form that now holds the rule; `Also written:` names that form, a pack rule included; and `Overlap:` reads `high — moved up a form` even when no learning remains. When no stronger form was written and validated, `Overlap:` reads `high — existing doc updated` and `Moved:` reads `none — <why no stronger form was written>`. A rule for a pack this checkout does not own goes on `Recommended form:` as `pack rule (pack: <id>)`, followed by the whole rule file, frontmatter and body, as text its owner can paste. That text comes before the terminal signal.

When the run wrote nothing (e.g., non-interactive invoked on a session where the problem is not yet solved), emit a structured failure instead and end with `Documentation skipped` so callers can distinguish success from no-op:

```
✗ Documentation skipped (non-interactive mode)

Reason: <one-sentence explanation — e.g., "no solved problem detected in
conversation history" or "solution not yet verified">

Documentation skipped
```

### Interactive mode

```
✓ Documentation complete

Ran Full mode.
Auto memory: 2 relevant entries used as supplementary evidence

Research Results:
  ✓ Classified: performance_issue in background_job (component from corpus), category: performance-issues/
  ✓ Drafted: 3 code fixes, prevention strategies
  ✓ Related Docs Finder: 2 related issues
  ✓ Session History: 3 prior sessions on same branch, 2 failed approaches surfaced

Grounding Validation:
  ✓ Mechanical check: 14 paths, 2 SHAs, 3 links checked — 1 flag annotated as historical
  ✓ Semantic validator: 9 claims verified, 1 merge-state claim softened to pending

Specialized Agent Reviews (Auto-Triggered):
  ✓ performance-oracle: Validated query optimization approach
  ✓ Code simplification review: Code examples are appropriately minimal

Files written:
- <root>/solutions/performance-issues/n-plus-one-brief-generation.md (created)
- CONCEPTS.md (created with 3 entries: BriefSystem, EmailQueue, Brief Status)

This documentation will be searchable for future reference when similar
issues occur in the Email Processing or Brief System modules.

Refresh recommendation: none
```

`Files written:` lists everything the run wrote: any test, lint rule, or standard with how it was proven, and the destination the assembly step settled on. A widened standard, and a condition added because the rule to widen sits inside a managed block, are listed the way the non-interactive section above defines. That destination is a pack rule's path (`<pack dir>/<file>.md`) when the user routed the capture into a writable pack, and the `<root>/solutions/` path otherwise. Add a `Recommended form:` line when a check or owner consolidation was reported rather than written. When a lesson came back, add the `Moved:` line and, for a pack this checkout does not own, the rule text, both as the non-interactive section above defines them. When this capture started a refresh, list beside the capture's own files, in either form of this summary, every other file that refresh changed, created, or deleted, marked `(changed by refresh)`, `(created by refresh)`, or `(deleted by refresh)`. That refresh's own report gives the reasons, so this list repeats none of them.

When the lesson met the standard form but the repo has no `CODING_STANDARDS.md`, add this one line and ask nothing: `This could be a coding standard if you adopt them.` Only an attended report carries it. Non-interactive reports read `Recommended form: none` for this case, so it never reaches a pull request.

**The summary is the last thing this skill writes. When a caller invoked this skill, its next step follows the summary in the same session; otherwise end the turn. `ce-compound` does not present a "What's next?" menu.** The lesson is written and any cross-references the workflow found are already in it. A refresh that the refresh check started has finished by now and printed its own report. Cross-doc maintenance beyond that (fixing references in *other* docs, consolidation) is left to a later refresh, through the `Refresh recommendation` line above, and this run does none of it. If the user wants to view the file or take a follow-up action, they will ask. (Interactive mode only.)

**Alternate interactive output (when updating an existing doc due to high overlap):** in non-interactive mode, this case is communicated via the `Overlap: high — existing doc updated` line of the non-interactive terminal report above, not as a separate output block.

```
✓ Documentation updated (existing doc refreshed with current context)

Overlap detected: <root>/solutions/performance-issues/n-plus-one-queries.md
  Matched dimensions: problem statement, root cause, solution, referenced files
  Action: Updated existing doc with fresher code examples and prevention tips
  Moved: none — <why no stronger form was written, when the lesson came back>

File updated:
- <root>/solutions/performance-issues/n-plus-one-queries.md (added last_updated: 2026-03-24)
```

## Common Mistakes to Avoid

| ❌ Wrong | ✅ Correct |
|----------|-----------|
| Subagents write product files into `docs/` or edit tracked paths | Subagents write only scratch artifacts under `<run-dir>/` and return the path; orchestrator writes the final form |
| Subagent returns a long prose body only as its inline response | Subagent writes full output to its run artifact; orchestrator Reads it back (inline return is fallback only) |
| Research and assembly run in parallel | Research completes → then assembly runs |
| Non-interactive Discoverability Check edits AGENTS.md/CLAUDE.md | non-interactive Full reports `Instruction-file edit: gap noted, not applied`; non-interactive Lightweight emits a discoverability tip; only interactive Full applies the edit after consent |
| Creating a new doc when an existing doc covers the same problem | Check overlap assessment; when overlap is high, follow the High row in `references/assembly.md` |
| Asserting code behavior or merge-state from conversation memory | Read the defining source line before asserting; cite PR numbers over SHAs; soften unverifiable claims (Phase 1 extractor rules, re-checked in Phase 2.45) |
| Batching several learnings through one run and stitching cross-references between drafts | One learning per run; run the skill sequentially for each additional learning |
