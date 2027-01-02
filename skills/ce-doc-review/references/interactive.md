# Report to the user and settle what is open

## The report

Show it as visible text in the same turn as the question that follows it, even when an earlier turn or another skill already showed a result. When an earlier pass already reported its changes, give them one summary line and show only what is still open.

Use headings and bullets, not tables:

- **`## Doc review: <document>`**, then two to four sentences on whether the document is sound, what is really wrong, and what you need from the user. No tally line.
- **`### Changed`**: each applied fix that alters what someone would build, with enough substance that the user need not compare versions. Put the mechanical corrections together in one line.
- **`### Proposed fixes`**: one line for each, grouped: what goes wrong, then the change.
- **`### Decisions`**: numbered, worst first. What goes wrong as the title, a sentence or two on the consequence, and your recommendation with its change, since the first answer below carries it out without showing it again.
- **`### Also noted`**: one line each, with nothing to answer.
- **Coverage**, when something limited the review.

Leave out an empty section. Decisions never sit among the proposed fixes.

## The one question

First read `references/open-questions-defer.md`. It says how to record a deferral, and to remove a recorded entry once its item is applied or skipped.

When nothing is open, skip the question and close with one line such as `All findings resolved — 3 fixes applied. The plan is ready.`

Otherwise ask once about everything open, naming the themes instead of a count: `Five fixes align the tier names, and two decisions need your call. How should I handle them?`

```
A. Auto-resolve with best judgment — apply the proposed fixes and the recommended action on each decision
B. Review each finding one by one — accept the recommendation or choose another action
C. Apply the proposed fixes and append the decisions to the doc's Open Questions section
D. Report only — change nothing further
```

Drop the words about a group that is empty, and drop C when there are no decisions or the document cannot be written. Mark none of them recommended. When the user already said how to handle these, do that instead of asking; an answer about the decisions alone does not approve the proposed fixes.

## One by one

Take the proposed fixes first, then the decisions, each worst first. Before each question, print the finding: what goes wrong, the proposed change, and what it costs to leave it. Repeat those three in one sentence each inside the question, because a dialog can hide the text above it. If the host rejects a question that long, ask a short one. When two remedies compete, ask which one first.

```
A. Apply the proposed fix
B. Defer — append to the doc's Open Questions section
C. Skip — don't apply, don't append
D. Auto-resolve with best judgment on the rest
```

Mark your recommendation `(recommended)` on A, B, or C. Drop D on the last finding, and B when the document cannot be written. When there is no specific change to apply, offer "Acknowledge" in place of A, which records that the user saw it.

Confirm each answer in one line. Hold the edits until the end, and write a deferral at once. When an earlier answer already settles a later finding, say so in one line instead of asking, and name that answer. If it depends on an edit that then fails, bring the finding back. The user picks among these actions; someone who wants a different fix can say what it should be.

## Finish

Make the approved edits in one pass and check them. Then report only what the user has not seen yet: first anything that failed; then, after A, C, or an auto-resolve, one line for each finding that was deferred, skipped, or already settled, with the reason; then a count by action, and whether the document is ready or what is still open and where.
