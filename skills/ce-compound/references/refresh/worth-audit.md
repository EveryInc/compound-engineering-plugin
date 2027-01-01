# Worth audit

This adds one test to classification, plus changes to `CODING_STANDARDS.md`. The five outcomes and the investigation roles are unchanged. This audit adds no confirmation in either mode, because each change carries its evidence and version control can restore it.

## The bar

The bar is the `ce-durable-bar` paragraph under Preconditions in `SKILL.md`, the same one a capture applies before writing a learning. This audit applies it to learnings that were written before the bar existed, or that accreted past it.

## Recoverability needs positive evidence

A doc's reasoning is recoverable only when a named in-repo artifact states it in its own text: a test or lint rule whose assertion, comment, or failure message carries the rule, a condition in `CODING_STANDARDS.md`, a code comment beside the mechanism, the project's always-loaded instructions, a skill reference, or another surviving learning. Topical overlap is not coverage; verify the specific reasoning is present and quote it. The unverifiable-is-not-false rule in `references/refresh/classify.md` still holds: a claim no artifact corroborates is kept, never treated as recoverable. A doc describing a mechanism that no longer exists is judged by the ordinary Delete gate, not by this audit.

Add this clause to every investigation subagent prompt, verbatim:

> For each claim the learning makes that a reader would need in order to avoid repeating a mistake or redoing an investigation, search the repository for an in-repo artifact whose own text states that reasoning (a test or lint rule, a `CODING_STANDARDS.md` condition, a code comment, the root agent-instructions file, a skill reference, another learning). Return, per claim: recoverable with the artifact path and the quoted sentence, or not recoverable. Do not infer coverage from a related file name or topic.

## Routing

Apply the accuracy classification first, then the worth test to docs that survived it:

- **Every claim recoverable, citations absent or decorative:** Delete, with the citation cleanup the Delete flow already owns. The quoted artifacts are the doc's evidence bullets.
- **Some claims recoverable:** Update. Cut the recoverable content and keep the measured facts, cross-file invariants, and rejected alternatives nothing else records. Point at the artifact in one line where a reader would otherwise look for the cut material. Narrow the frontmatter to match.
- **Nothing recoverable:** Keep.

A doc whose only remaining content is a session narrative, a list of what was changed, or a restatement of a contract another file owns has no non-recoverable claim and routes to Delete.

Apply these in both modes. Batch broad interactive sweeps as `references/refresh/classify.md` already directs. Inbound links still gate a Delete: when another doc substantively cites this one, keep it and report that.

## A lesson recorded more than once

When the set evaluation finds learnings in scope that record the same lesson, a note that has to be looked up did not stop the repeat. A capture reads the same thing from a High overlap score. The same lesson means the same problem, root cause, and solution, not a shared topic. Classification still gives each of those docs its outcome. Also report the lesson as a candidate to move up a form, naming the learnings that record it and the form `references/form.md` would choose under "When the lesson has come back": a check, a standard, or a pack rule when the lesson plainly reaches beyond this repository. A refresh writes nothing for a candidate and removes no learning because of one. It goes under **Recommended** in a non-interactive report and in the surviving doc's entry in an attended one. The Standards section below still applies to a doc that is an unenforced rule.

## Standards

Read the `CODING_STANDARDS.md` files that govern the scope. A rule is not a doc, so it gets no Keep or Update outcome; it appears in the report with its evidence. Keep every edit outside any block another tool manages, marked by start and end lines such as `<!-- NAME_START -->` and `<!-- NAME_END -->`, because that tool rewrites the block on its next sync. A change below that would rewrite a rule inside such a block is not made, in any part. Report the rule and the change as a recommendation. Everything the change would have replaced stays as it is: the rule in the block, any rule outside it, and any doc.

- **A check now covers the rule's whole class:** remove the rule. Quote the rule and the check.
- **A check covers part of the class:** narrow the rule to what remains, and quote both.
- **Rules in one file are cases of one condition:** replace them with one rule, and quote each rule it replaces and the result. The standards bar below says what that rule must do: plainly flag all the code the rules it replaces flagged. When no single rule can do that without becoming vague, the rules share a topic and not a condition, and they stay separate.
- **A doc is really an unenforced rule:** it is a standing always-or-never about a defect a reviewer can see in a diff, it carries no reasoning beyond the rule, and no check covers it. When a check could hold it, leave the doc and record the check under **Recommended**, because a refresh writes no checks. When no check could hold it and the standards bar below is met, look for an existing rule about the same mistake in the standards files that govern the code. If a reviewer reading only that rule would already flag the defect, write nothing. If the rule's wording does not reach the defect, widen the rule in the file where it sits, and quote its text from before the change and the result. With no such rule, add one condition to the `CODING_STANDARDS.md` nearest the code. Match the style of the file you edit. In each of these three cases, route the doc as recoverable. When the repo has no standards file, leave the doc as it is and record no finding: a repo without coding standards has made a valid choice, and `ce-setup` drafts rules from these docs whenever someone runs it. Nothing a refresh writes names `ce-setup` or a missing standards file. Only an attended report carries the one line `references/refresh/report.md` defines.

<!-- ce-standards-bar:start -->
A defect class enters `CODING_STANDARDS.md` only when it appeared in a review finding the author fixed, a fix commit, a cleanup that removed it across the codebase, or a solution record, and no check covers it. When a rule already written is about the same mistake but its wording does not reach this case, widen that rule, in the file where it sits, until it does, and add no rule beside it. A rule that replaces earlier text, whether it widens one rule or merges several, must still plainly flag all the code the replaced text flagged. State the class as a condition in a few sentences that stay true without naming volatile numbers or symbols, and group rules by area.
<!-- ce-standards-bar:end -->

## Report

The summary block carries one line, `Worth: N shortened, N deleted; standards: N removed, N narrowed, N merged, N added or widened`, or `Worth: off (drift fixes only)`, and each verdict lists the artifacts it rests on. `N merged` counts the rules written by merging, not the rules they replaced.
