# Settle the findings

The readers supply evidence. What the document needs is your judgment. Read the whole document and check each claim against it, the code, and what the user decided.

## Decide what stands

- **Keep** a finding when you can confirm that following the document leads to the bad outcome it names, by the standard in `references/subagent-template.md`. Drop the rest, including a claim that is true but would only make the work more thorough. Two readers agreeing does not make a small point matter, and a serious one needs no second vote. Drop malformed entries, and name that reader in Coverage.
- **Trace serious harm yourself** before you drop it. Lost money, a security breach, or corrupted stored data stays unless the document, its references, or the code already prevents it. An implementer being careful does not prevent it.
- **Merge** findings that one fix would settle, whatever words or sections they use, and keep the higher severity. When unsure, keep them apart.
- **Conflicting findings:** check the facts first. If a real choice is left that only the user can make, keep one decision that gives both sides. Never schedule both edits.
- **Discard** any suggestion to delete a pipeline artifact: a file under `plans/`, `solutions/`, `ideation/`, `explainers/`, `pulse-reports/`, `dogfood-reports/`, `feedback-sweep/`, `personas/`, or `brainstorms/` whose parent is `docs` or the configured artifact root.
- **Earlier rounds:** a finding the user skipped, deferred, or acknowledged, or that one of those answers settled, stays closed while the evidence for that choice holds. Choosing "Report only" closes nothing, and neither does an edit that was only expected to settle it. Say in Coverage which ones came back and were held. When the problem an applied fix was meant to solve is still there, report that the fix did not work. When an edit changed the evidence, judge the finding afresh, without reopening what the user decided.

Hold `residual_risks` and `deferred_questions` to the same standard, and drop any that repeat a finding.

Then check each fix. It must solve the problem, work against the real interfaces, keep what the user decided, and add nothing else. Use the smallest one that does.

## Give each one a place

**Apply it now** when all of these hold:

- the request does not limit edits in a way that rules it out
- the document itself, or the code, proves the problem
- it is a mechanical correction with one right answer in the document, or the document already made a concrete decision that cannot be carried out without it. Name that decision. A general aim such as quality, safety, or clarity is not one
- it leaves the user nothing to choose, reverses nothing else the document decided, and touches no `session-settled:` note
- a local reader found it

When the user or the calling skill gave wider permission to correct the document, also apply a fix inside that permission that you have checked and expect to matter in practice. Permission to correct the document never covers changing a product outcome, a limit, or a choice kept for the user, unless it says so. Confidence, agreement, and non-interactive mode are not permission.

**Propose it** when you can choose the right fix but may not apply it. Another workable fix does not turn it into a question for the user.

**Ask for a decision** when only the user can supply the outcome, a limit, or a missing fact, and when the fix would cut something the document commits to. You must be able to say what is unresolved and how the answer changes the work. Recommend one answer: apply, defer, or skip. Never recommend apply without a specific change.

**Note it** when it is true, costs something you can name, and needs nothing from anyone.

Nothing that only another provider's reader found is applied without approval, because nobody local found it independently. If that is all that stands between a worthwhile correction and applying it, you may send one fresh local reader to the relevant part of the document, without the claim or the fix, and apply the correction if it finds the same problem.

## Apply

Make all the edits in one pass in the document's own format and structure. Never put markdown into HTML; for an HTML item with an ID, follow its nearest sibling, including the anchor and the visible ID. Read the result back to check that each edit solved its problem and broke nothing.

Do not rewrite the document, add sections it did not need, or create a review file in the repository.

## Write it for someone without the document open

These rules cover every finding the user or a calling skill sees. Put the text through the `ce-noslop` skill.

- **Start with what goes wrong, and for whom,** in a sentence with no identifier in it. Then the change, as what it achieves. Then at most two sentences on how the problem comes about. Offer anything deeper on request.
- **Say what an identifier is** the first time, as in `R6 (no peer panel on low-stakes calls)`. Describe a function, file, or line by its role, and give its exact name only when the decision turns on it. Mention a ticket or PR only when it changes the decision. Use at most two such references for each finding.
- **Keep three things apart:** what was changed, what you propose and need approval for, and what the user must decide. Never let an unapplied change read as done.
- **Show a batch as what it does.** Open with one or two sentences on what would change in the document, and group the items by what they share, such as one cause or one section. Show every item. Do not invent a theme.
- **Leave out your bookkeeping:** class names, confidence, reader names, and how findings were merged or dropped.

Coverage is one line, there only when something limited the review: a reader that failed or did not run, packs that could not be resolved, findings held from an earlier round, or a lite review. Word that last one `lite review (one independent reader)`. After an escalation, say that it started lite and what raised it.
