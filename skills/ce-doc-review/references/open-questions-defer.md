# Record open items in the document

What the review leaves open is recorded in the document, so that a later session with only the document still sees it. In interactive mode that is every finding the user defers. In non-interactive mode it is every proposed fix not applied and every decision, unless the request limits edits to the document; then record nothing and give that as the reason. Observations are never recorded.

## Where

Use the document's own format throughout. The items go under a `Deferred / Open Questions` section, in a subsection named `From YYYY-MM-DD review`. Use the ones that exist, wherever the user put them. Otherwise add the section near the end, before any footer, and open it with one line saying that these are review items left for the author and do not block implementation.

## What

```
- **{title}** — {section} ({severity})

  {what goes wrong, and why it is open}
```

For a proposed fix, add a line `Change: <what the fix achieves>`, since no approval exists yet and the next session would act on it. Follow the writing rules in `references/settle.md`: the reader will have none of this review's context. Do not add an item that the same dated subsection already has. Two findings with the same title but a different section or reason are different items.

## Safely

Read the document again just before writing. If it changed unexpectedly, someone may be editing it: do not write over them. When an item cannot be recorded, never drop it silently. In interactive mode, ask whether to try again, keep it in the report only, or skip it. In non-interactive mode, list it as not recorded, with the reason.

## Remove what is settled

An entry stays only while its item is open. Whoever applies or dismisses a recorded item removes its entry, then the dated subsection if it is empty, then the section if that is empty. This holds for a later review, the skill that called this one, and a session that settles the item in code.
