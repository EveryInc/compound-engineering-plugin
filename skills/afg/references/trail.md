# The trail

A run leaves a trail so that the owner, or a session reading every repository, can review what it did without its transcript: what it chose and why, what of that the script could check, and what a reader that did not do the work says to look at. The trail informs. Nothing that allows or denies a landing reads it, and nothing in it holds up `end`.

## Record a choice when it is made

`chose --token <t> --what "<what was chosen>" --why "<why>"`, with `--job <id>` or `--item <kind:value>` for what it concerns, `--evidence commit:<sha>`, `pr:<n>` or `issue:<n>` when one of those shows it, and `--result "<what came of it>"` when that is known.

Record what the ledger would otherwise not hold and the owner would want to know: a fork taken, an approach dropped, a step of a skill skipped or cut short, a finding judged not worth acting on, work left out of scope. A park, an answer, a landing, a receipt and a rejection are already rows; do not record them again. Record it at the moment of the choice, because a list rebuilt at the end holds what the report wants to say.

Ask every worker to name, in its result, the choices of this kind it made. Record each with `--by worker` and the job. A worker never gets the token.

A choice is never edited. To correct one, record the right one with `--replaces <id>`: it takes the earlier row's job or item, and the earlier row stays.

## Before the run ends

Once no more work will be adopted, and before `clean`:

1. `audit --token <t>`. It checks every standing choice and adopted head that no earlier audit covered, and prints them: whether each choice's evidence `exists`, is `missing`, could not be read (`unchecked`) or was not given (`none`), and for each job the skills this run named and whether a passing test and a review are recorded for its head. Nothing it finds or cannot read makes it fail; only a lost lease does, as for any command that takes the token. `nothing-new` means there is nothing to read: go on to `clean`.
2. On `missing`, correct what was wrong once with `--replaces` and run `audit` once more. Whatever it says then, go on. Never replace a choice with one that names no evidence to make the result clean: the board shows every correction.
3. Save the output of each audit this run made to a file in its scratch folder and start one reader on those files. The reader is a fresh context that took no part in the work, on a model the owner's limit allows. Give it:
   - the paths of those files and the repository, to read and not to change;
   - the owner's limit on models and providers and the Shared machine section of `references/run.md`, as every reviewer gets them;
   - nothing of what this run thinks matters, and never the token;
   - what to return: one JSON object, `{"audit": "<the id of the last audit>", "reviewer": "<what it is>", "flags": [{"about": "<a choice id, job or item>", "why": "<what the owner should look at, and why>"}]}`, with at most ten flags of at most 400 characters each, an empty list when nothing needs the owner's eye, and a flag for anything it was asked to read and could not.
4. Pipe that object, unedited, into `flags --token <t>`. Its content is the reader's; that it read apart from this run is this run's word.
5. When no such reader ran, say so: `flags --token <t> --none --why "<reason>"`. That holds when the owner's limit leaves no model to start one on, a provider's usage limit ended it, it returned nothing `flags` accepts, or it was stopped at a question. Never start it on another provider to get a read.

Run these one call at a time, never chained to `end`: a step that fails must not take the lease's release with it.

## In the report

`digest` prints the standing choices of its window, the last audit, what no audit covers and what was corrected, and every flag whole. Of adopted work no audit covers it names the latest five and counts the rest under `left_out`; `--full` and the board name more. Put what the reader flagged, or that nothing was read and why, last in the report, in the reader's words.

A run that lost its lease can record nothing. It names the choices it had not recorded in its last report and says they are not in the ledger.
