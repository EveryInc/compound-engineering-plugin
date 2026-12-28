# The trail

A run leaves a trail so that the owner, or a session reading every repository, can review what it did without its transcript: what it chose and why, what of that the script could check, and what a reader that did not do the work says to look at. The trail informs. Nothing that allows or denies a landing reads it, and nothing in it holds up `end`.

## Record a choice when it is made

`chose --token <t> --what "<what was chosen>" --why "<why>"`, with `--job <id>` or `--item <kind:value>` for what it concerns, `--evidence commit:<sha>`, `pr:<n>` or `issue:<n>` when one of those shows it, and `--result "<what came of it>"` when that is known.

Record what the ledger would otherwise not hold and the owner would want to know: a fork taken, an approach dropped, a step of a skill skipped or cut short, a finding judged not worth acting on, work left out of scope. A park, an answer, a landing, a receipt, a rejection and the decision a job states when it starts are already rows; do not record them again. Record it at the moment of the choice. A list written from memory at the end of the run tends to hold only what suits the report.

Ask every worker to name, in its result, the choices of this kind it made. Record each with `--by worker` and the job. A worker never gets the token.

A choice is never edited. To correct one, record the right one with `--replaces <id>`: it takes the earlier row's job or item, and the earlier row stays.

## Before the run ends

Once no more work will be adopted, and before the run's last `clean`:

1. `audit --token <t>`. It checks what no earlier audit covered: every choice that no later row replaced, and every adopted head. For each choice it prints whether the evidence `exists`, is `missing`, could not be read (`unchecked`) or was not given (`none`). For each job it prints the skills its adoption named with `--via`, and whether a passing test and a review are recorded for its head. Nothing it finds or cannot read makes it fail; only a lost lease does, as for any command that takes the token. `nothing-new` means there is nothing to read: skip the rest of this list and go on to `clean`.
2. On `missing`, correct what was wrong once with `--replaces` and run `audit` once more. Whatever it says then, go on. Never get a clean result by replacing a choice with one that names no evidence. The board shows every correction.
3. Save the output of each audit this run made to a file in its scratch folder and start one reader on those files. The reader is a fresh context that took no part in the work, on a model the owner's limit allows. Give it:
   - the paths of those files and the repository, to read and not to change;
   - the run's phase: no more work will be adopted, and the run's final cleanup (`clean`) runs after this read;
   - the owner's limit on models and providers and the Shared machine section of `references/run.md`, as every reviewer gets them;
   - no word on what this run thinks is important or what to conclude, and never the token;
   - what to return: one JSON object, `{"audit": "<the id of the last audit>", "reviewer": "<what the reader is, such as a fresh subagent of this host>", "flags": [{"about": "<a choice id, job or item>", "why": "<what the owner should look at, and why>"}]}`, with at most ten flags, each text in them at most 400 characters, an empty list when nothing needs the owner's eye, and a flag for anything it was asked to read and could not.
4. Pipe that object, unedited, into `flags --token <t>`.
5. When the reader could not be started on a model the owner allows, or did not return an object `flags` accepts, say so: `flags --token <t> --none --why "<reason>"`. Never start it on another provider to get a read.

Run these one call at a time, and never in one command line with `end`: when a step of a chained line fails, `end` does not run and the lease is not released.

## In the report

`digest` prints the choices made in the hours it covers that no later row replaced, and the flags of those hours whole. Whatever the hours, it prints the last audit, what no audit covers and what was corrected. Where much adopted work has no audit, it names the latest five such jobs and counts the rest under `left_out`; `--full` and the board name more. Put last in the report what the reader flagged, in the reader's words, or that nothing was read and why.

A run that lost its lease can record nothing. Its last report names the choices it had not yet recorded and says they are not in the ledger.
