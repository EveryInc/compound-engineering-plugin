# Return a non-interactive result

Ask nothing. Apply what `references/settle.md` allows. Then record every proposed fix and decision still open in the document, as `references/open-questions-defer.md` describes, unless the request limits edits to the document. The result goes to the calling skill, which explains it to the user.

Write this block to `<run-dir>/result.md`:

```
Document review complete (non-interactive mode).

Applied N fixes:
- <section>: <what changed, and the decision it carries out>

Proposed fixes (not applied; need approval before they land):

<what this group shares>
[P1] Section: <section> — <what goes wrong, as a title>
  Recommendation: Apply
  Consequence if unchanged: <one sentence, no identifier>
  Change: <what the fix achieves>
  Basis: <at most two sentences>

Decisions (requires user judgment):

[P1] Section: <section> — <what goes wrong, as a title>
  Recommendation: <Apply | Defer | Skip>
  Consequence if unchanged: <one sentence, no identifier>
  Change: <what the recommended answer does, or "none">
  Basis: <at most two sentences>

FYI observations (no decision required):
- <section>: <one line>

Residual concerns:
- <one line>

Deferred questions:
- <one line>

Recorded in the document: N items under Deferred / Open Questions
Not recorded in the document: N items (<reason>)

Coverage: <one line>

peer.outcome: <folded | in-process-fallback>
<the line below that fits, when it is not folded>

Review complete
```

Leave out any part that has nothing in it, and every bracketed note. Count each finding once, by where it ended up.

Give `peer.outcome` whenever a challenge reader was called for in this pass, and never on a lite review. It is `folded` only when the findings of a reader from a different provider are in this result. Otherwise it is `in-process-fallback`, with one of these lines:

- `whole-doc: in-process fallback (cross-model peer not run: <reason>)` when you can show that the peer never ran
- `cross-model whole-doc peer: <what happened>` when it ran or may have run, such as `failed`, `timeout`, or no usable output

Then print only this, with the counts that are not zero, or `no open items`:

```
Doc review: applied N fixes; P proposed fixes and D decisions remain.
Full result: <absolute path to result.md, as plain text and not a link>
Review complete
```

If the file cannot be written, print the whole block instead.
