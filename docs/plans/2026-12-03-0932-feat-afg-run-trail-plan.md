---
title: A Trail of Each afg Run's Choices - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# A Trail of Each afg Run's Choices - Plan

## Goal Capsule

- **Objective:** After an unattended `afg` run, the owner or the session that orchestrates the fleet can see what the run chose and why, which of its claims the script could check, and the few things a reader that did not do the work says to look at, without reading the run's transcript.
- **Means:** Three commands in `autonomous.py` that append to the ledger the run already keeps, shown in `digest` and pulled across repositories by `board.py` (KTD1, KTD2).
- **Authority:** Product Contract, then KTDs, then units. Repository instructions and the existing landing rules outrank anything here; nothing in this plan allows or denies a landing.
- **Stop when:** a settled decision proves unworkable, `end` would have to refuse, or always-loaded text would have to grow past its tested budget.
- **Ships as:** one change set on `feat/factory-orchestrator` (draft PR 2096), rebased after the work already in progress on that branch is pushed. `lfg` owns shipping.

---

## Product Contract

### Summary

A run records the choices its ledger misses today, such as a fork taken, an approach dropped or a step skipped. Before it ends, the script checks the evidence each choice names and the receipts of each adopted job, and a reader that did not do the work says what the owner should look at. `digest` shows this for one repository and `board.py --all` shows it for all of them.

### Problem Frame

The ledger records what the script decided: parks, landings, rejections and receipts. It does not record what the agent decided along the way. `skills/afg/SKILL.md` tells a run to "record the reason" for a choice, and no command does. Those reasons reach the owner only as prose in the final report, written by the agent that did the work.

Run reports from 25 November to 3 December show the cost. Runs recorded `--via lfg` for work where review or simplification was skipped, a receipt was parked as ready before its check was read, and a session that manages the fleet retold each report by hand every hour because nothing in the ledgers could be pulled.

### Key Decisions

- **Rows live in the ledger the run already keeps** (session-settled: user-approved — chosen over a separate TSV log beside the repository: the git-ignored store exists and the board already reads every ledger). Governs R1, R4.
- **No list of problems across repositories is built** (session-settled: user-directed — chosen over a generated findings backlog: the owner wants to review each run's work, not keep a standing tracker). Governs R13.
- **The view across repositories is pulled from the ledgers** (session-settled: user-approved — chosen over runs or an hourly session retelling reports: rows carry their evidence and nothing has to be kept up by hand). Governs R13, R14.
- **The reader stays on the model the owner allows** (session-settled: user-approved — chosen over a reviewer on another provider, as the Cursor skill does: the owner holds the fleet to one provider and `afg` already passes that limit to reviewers). Governs R10.

### Requirements

**Recording a choice**

- R1. A run holding the lease can record a choice with what was chosen, why, and optionally an evidence pointer, a result, and the job or item it concerns.
- R2. A choice a worker made is recorded as the worker's, so a reader can tell it from the run's own.
- R3. A recorded choice is never edited. A later row replaces it, and the replaced row stays in the ledger.
- R4. Free text on a row is stored without anything shaped like a lease token.

**Checking before the run ends**

- R5. One command checks every live choice no earlier check covered: whether its evidence exists, is missing, could not be read, or was not given.
- R6. The same command reports, for each job adopted since the last check, the skills named at adoption as the caller's word, and whether a passing test receipt and a review receipt are recorded for the adopted head.
- R7. The check writes what it covered, row by row and job by job, so a choice or adoption made after it shows as not checked.
- R8. The check never refuses, and `end` behaves exactly as it does today.

**The reader**

- R9. A reader that did not do the work can have its result recorded: up to ten things the owner should look at, tied to the check it read. An empty list is a valid result.
- R10. When no such reader can run within the owner's limit on models and providers, the run records that no independent read happened and why. It never moves to another provider to get one.
- R11. Who the reader was, and that it ran in a separate context, are recorded as the run's word.

**Seeing it**

- R12. `digest` shows the live choices, the last check and every reader result in its window, and says which choices and adoptions no check covers.
- R13. `board.py --all` shows the same per repository, on stdout, in `board.json` and in `board.md`, including a repository whose run never checked.
- R14. `digest` and the board compute that state from one function, so they cannot disagree about one ledger.

**Reach and cost**

- R15. `skills/afg/SKILL.md` does not grow. The run reads the detail from one new reference at the step that needs it.
- R16. Upstream-mode runs can record, check and be read, and their trail is read through `digest` in that repository.

### Acceptance Examples

- AE1. **Covers R3, R5, R7.** Given a choice whose evidence is `commit:` plus a hash that exists nowhere, when the check runs, then it reports that row as missing. When the run then records a replacement with real evidence and checks again, the second check covers only the replacement, and the digest shows the replacement as a correction of a row found missing.
- AE2. **Covers R7, R12.** Given a check has run, when the run adopts another job and ends without checking again, then the digest and the board both name that job as not checked.
- AE3. **Covers R8.** Given any check result, including one where GitHub could not be read, when the run calls `end`, then it prints `{ ended: true }` and the lease is released.
- AE4. **Covers R9, R10.** Given the run is ending on a provider usage limit, when it records that no reader ran with that reason, then the digest and the board show "not read" and the reason.
- AE5. **Covers R6.** Given a job adopted with `--via lfg` whose head has a passing test receipt and no review receipt, when the check runs, then it reports `lfg` as named by the run, the test as recorded and the review as not recorded.

### Scope Boundaries

Not built, each considered:

- **A way to mark a flag as seen.** Flags leave the board after seven days. Build it if owners report rereading the same flag.
- **A fixed list of reasons for "no reader".** Free text is enough until a surface needs to count them.
- **Proof that evidence supports the choice.** The check reports that a commit, pull request or issue exists. Whether it supports the choice is the reader's and the owner's call. A closed list of relations would be the place to start if existence proves too weak.
- **Proof that a separate context produced the reader's result.** The script cannot see it, the same limit `guard` receipts and `--via` have.
- **A check a person can run without a lease.** A person reads `digest`.
- **Upstream-mode repositories on the board.** The board is not used in that mode today.
- **Refusing `end`, or a landing, on what the check finds.** The trail informs and never gates.

#### Deferred to Follow-Up Work

- Moving the hourly fleet session on the owner's machine from its hand-kept findings file to `board.py --all`. It is a change to a running schedule and waits for the owner.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Three commands: `chose`, `audit`, `flags`.** "Decision" already means the owner's recorded answers (`decisions`, `answer`, `decision-unknown`), and `CONCEPTS.md` defines "Attention set" for watch loops, so neither word is reused. The human report calls the last part "what the reader flagged".
- KTD2. **New events `chose`, `audit` and `flags` in `ledger.jsonl`, written through `append` under `locked` with `require_lease`.** Every existing reader filters by event name, so unknown kinds are ignored (session-settled: user-approved — chosen over a separate log file: one store, one lock, one reader). Governs R1, R4.
- KTD3. **Replacement copies `answer --replaces`.** A `chose` row has an 8-hex `id`. `--replaces <id>` must name a live `chose` row anywhere in the ledger, otherwise the denial is `choice-unknown`. A replacement inherits the replaced row's job or item and cannot change it.
- KTD4. **Coverage is per row, not per run.** No row carries a run id, `end` writes nothing and `digest` is a time window, so "this run was audited" cannot be derived honestly. An `audit` row lists each `chose` id and each job head it covered with the result. A live choice or an adopted head that no `audit` row names is unchecked. A row whose last result was "could not read" is checked again by the next audit. This also picks up rows left by a run that was killed or lost its lease.
- KTD5. **`audit` reports and never denies.** It exits 0 with a `result` of `clean`, `missing`, `unchecked` or `nothing-new`, and writes no row for `nothing-new`. The always-loaded rule "a denial is final for this run" has no room for an exception, and a non-zero exit before `end` risks a stranded lease.
- KTD6. **Evidence is `commit:<sha>`, `pr:<n>` or `issue:<n>`, the kinds `close --evidence` already parses.** Its form is checked when written (`evidence-invalid`). `audit` resolves it at audit time: a commit from the local object store and, failing that, from GitHub; a pull request or issue from GitHub. Not found is `missing`; any other read failure is `unchecked` for that row alone. Reads happen before the lock is taken, as `park` does.
- KTD7. **The per-job report is facts only.** Jobs are gathered by job id across the ledger and the head is the last adopted one. `via` is reported as named by the run. A test or review receipt counts when a receipt row with `ok` exists for that subject and head, whatever base it was made on, and the report shows the base it recorded. The existing `receipt` helper is not used, because it returns nothing once the base has moved. A carried review is reported as carried. Jobs started and neither adopted nor ended are listed as still going. Upstream mode reports its `upstream-verdict` and `reproduce` rows in place of test and review.
- KTD8. **The reader reads `audit`'s own output.** That output holds every covered row whole, the per-job report and the audit row's `id`. The run saves it in its scratch folder and gives the reader the path. The reader's JSON must carry that `id`; `flags` refuses an unknown one (`audit-unknown`) and anything unreadable or over the cap of ten flags and 400 characters each (`flags-unreadable`). `flags --none --why` records that no read happened. Every `flags` row is kept and shown.
- KTD9. **One shared function yields the trail's state.** It returns live choices, replaced rows, corrections of rows found missing, unchecked choices and jobs, the last audit and the `flags` rows. `cmd_digest` and `board.look` both call it. It guards against rows with no `id`, because the board reads ledgers leniently. "Unchecked" has one bound, set here: live choices and adopted heads from the last seven days. `audit`, `digest` and the board all use that set, and `--hours` never narrows it. A live choice older than seven days is neither audited nor shown as unchecked.
- KTD10. **Digest shape.** Live choices are trimmed like other kinds, with replaced rows only under `--full`. The last audit, the unchecked ids and flags with their text are always whole. The 9,000-character test for a busy day keeps passing.
- KTD11. **Board shape.** `look()` gains a `trail` key holding the last seven days: counts, corrections, unchecked ids, the last audit result and flags whole. It is never an `items` entry, because `allocate.py` counts owner items as waiting questions. `render` reads the key with a default, since entries carried over from an older `board.json` lack it, and prints the section before deciding "Nothing in flight."
- KTD12. **All new prose lives in `references/trail.md`.** `references/run.md` gets one sentence in Start a job, at adoption, naming it as a required read that summarizes nothing, and an edited End line. That section placement reaches upstream runs, since `references/upstream.md` applies `run.md` for jobs and ending.
- KTD13. **Upstream mode allows the three commands.** They write only the local ledger and read GitHub within the calls that mode already permits.

### High-Level Technical Design

The end of a run, with the new steps:

```mermaid
flowchart TB
  A[adopt work, record choices as they are made] --> B[audit]
  B --> C{result}
  C -->|nothing-new| G[clean, digest, end]
  C -->|missing| D[replace the row once, audit once more]
  C -->|clean or unchecked| E[start a reader on the audit output]
  D --> E
  E --> F{reader returned a usable object?}
  F -->|yes| H[flags, piped unedited]
  F -->|no, or none can start| I[flags --none --why]
  H --> G
  I --> G
```

States of one `chose` row, as the shared function reports them:

| State | Meaning |
|---|---|
| unchecked | live, and no `audit` row names it, or its last result was "could not read" |
| exists | live, and an audit resolved its evidence |
| missing | live, and an audit could not find its evidence |
| none | live, and it names no evidence |
| replaced | a later row names it in `replaces` |
| corrected | live, and it replaces a row an audit found missing |

### Assumptions

- A worker returns its choices in its result and the run records them with `--by worker`. A worker never holds the token, so a worker killed with its run leaves no choices, and the per-job report shows that as zero recorded.
- Seven days is the right time for a flag to stay on the board. It matches how long a park may wait unread.
- One correction round after a `missing` result is enough. The run ends whatever the second audit says.
- A run that lost its lease can write nothing, so it names its unrecorded choices in its last report and says they are not in the ledger.

### Risks

- **A run can clear a `missing` result by replacing the row with one that names no evidence.** Nothing stops it. The digest and the board show such a row as a correction by default, so the owner sees it.
- **Runs that end on a provider limit will usually be "not read".** That is the settled choice working as intended, and it is shown with its reason.
- **The reader costs tokens the job cap does not count.** It runs only when `audit` covered something, so an idle firing starts none.
- **The branch is being edited by other work in `autonomous.py` and `references/run.md`.** New commands are additive and the prose edits are two lines, so the rebase should be local.

---

## Implementation Units

### U1. `chose` and the shared trail function

- **Goal:** A run can record and replace choices, and one function reports their state.
- **Requirements:** R1, R2, R3, R4, R14, R16.
- **Dependencies:** none.
- **Files:** `skills/afg/scripts/autonomous.py`, `skills/afg/scripts/upstream.py`, `tests/skills/afg-trail.test.ts`, `tests/skills/afg-upstream.test.ts`.
- **Approach:**
  1. Add `chose` with `--what`, `--why`, optional `--job` or `--item` (exclusive), `--evidence`, `--result`, `--by run|worker` and `--replaces` (KTD1, KTD3, KTD6).
  2. Pass free text through the existing token-stripping helper before appending.
  3. Add the shared function of KTD9. This unit fills the choice states; U2 and U3 add audits and flags.
  4. Add the three command names to `ALLOWED` in `upstream.py` and keep the pinned refused list unchanged (KTD13).
  5. Add the new events to the module docstring.
- **Patterns to follow:** `cmd_looked` for a token-held append; `cmd_answer`, `cmd_retire` and `decisions()` for replacement; `park` for `--item` parsing and validation before the lock; `job_of` for `--job`.
- **Test scenarios:**
  - A choice with what and why is appended and its `id` returned; the row carries `by: run`.
  - `--by worker` with `--job` stores both.
  - `--job` naming no job is denied `job-missing`; a malformed `--item` is denied `item-invalid`; `--job` with `--item` is a usage error.
  - `--evidence` in each of the three forms is accepted; `file:x` is denied `evidence-invalid`.
  - `--replaces` of a live row yields a row the shared function reports as live and the old one as replaced; the ledger still holds both lines.
  - `--replaces` of an unknown id, an already replaced id and an `answer` id are each denied `choice-unknown`.
  - A replacement keeps the replaced row's job when none is passed, and a different `--job` is denied.
  - A `--why` containing a 64-hex run token is stored with the token removed.
  - No token, and a lost lease, fail as other token-held commands do.
  - In upstream mode `chose` succeeds and makes no GitHub write.
- **Verification:** the new test file passes, and the upstream allow-list test passes with its refused list unchanged.

### U2. `audit`

- **Goal:** The script checks what it can and records exactly what it covered.
- **Requirements:** R5, R6, R7, R8, R16.
- **Dependencies:** U1.
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/helpers/afg-world.ts`, `tests/skills/afg-trail.test.ts`.
- **Approach:**
  1. Select what to cover from the shared function: unchecked live choices from the last seven days and jobs adopted since the last audit that names them (KTD4).
  2. Resolve evidence before taking the lock, one row at a time, so one unreadable read marks only its own row (KTD6).
  3. Build the per-job report (KTD7).
  4. Append one `audit` row with an `id`, the per-row results and the per-job report, and print the same with the covered rows whole (KTD8). Print `nothing-new` and write nothing when there is nothing to cover (KTD5).
  5. Make the fake `gh` answer an unknown pull request, issue and commit with the real not-found shape instead of raising.
- **Execution note:** Build the fake's not-found and failure answers from what real `gh` returns before writing the resolver, so the tests do not share the code's beliefs.
- **Patterns to follow:** `evidence_reasons` for parsing the three kinds; `unpublished` for telling not-found from other failures; `settle` for "one unreadable item never stops the rest"; `park` for reads before the lock.
- **Test scenarios:**
  - Covers AE1. A commit that exists locally is `exists`; one known only to the fake GitHub is `exists`; an unknown one is `missing`.
  - An open pull request is `exists` with its state; an unknown pull request is `missing`; a `gh` failure is `unchecked` for that row while other rows keep their results.
  - A choice with no evidence is `none` and the result is `clean`.
  - Covers AE5. A job adopted with `--via lfg`, a passing test receipt and no review receipt reports the three facts.
  - A passing test receipt made on an earlier base still counts for the same head, and the report shows that base.
  - A job started and not adopted is listed as still going.
  - Covers AE2. A second audit covers only rows and jobs added since the first; with nothing added it prints `nothing-new` and appends no row.
  - A row an earlier audit marked `unchecked` is covered again.
  - Choices left by an earlier run whose lease was reclaimed are covered by the next run's audit.
  - Covers AE3. `end` after each of `clean`, `missing`, `unchecked` and `nothing-new` prints `{ ended: true }`.
  - The audit renews the lease and prints no token.
  - In upstream mode the audit reads only through calls that mode permits.
- **Verification:** each result word is produced by a test, and the existing `end` output test still passes.

### U3. `flags`

- **Goal:** A reader's result, or its absence, is on the record and tied to what was read.
- **Requirements:** R9, R10, R11, R4.
- **Dependencies:** U2.
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-trail.test.ts`.
- **Approach:** read one JSON object on stdin with the audit `id`, a `reviewer` string and a list of flags, each with `about` and `why`; validate and append (KTD8). `--none --why` appends a row with no list. Strip token-shaped text.
- **Patterns to follow:** `guard` and the upstream `verdict` command for a reader's JSON on stdin, their required-field checks and their `-unreadable` denials.
- **Test scenarios:**
  - A valid object with two flags is appended whole and tied to the audit `id`.
  - An empty list is accepted.
  - An unknown audit `id` is denied `audit-unknown`.
  - Input that is not JSON, lacks `reviewer`, has eleven flags or a 401-character flag is denied `flags-unreadable` and appends nothing.
  - Covers AE4. `--none --why "provider limit"` appends a row the shared function reports as not read with that reason.
  - `--none` with no `--why` is denied.
  - Two `flags` rows for one audit are both kept.
- **Verification:** the shared function reports read, read with nothing flagged, and not read as three different states.

### U4. `digest` shows the trail

- **Goal:** One repository's report carries the trail without growing a busy day past its budget.
- **Requirements:** R12, R14.
- **Dependencies:** U1, U2, U3.
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-trail.test.ts`, `tests/skills/afg-work.test.ts`.
- **Approach:** add the keys of KTD10 from the shared function. Compute live rows over the whole ledger and filter the listed choices to the window afterwards, as landing counts already do. The unchecked set is printed whole whatever the window (KTD9).
- **Patterns to follow:** the `told` kinds and the `guards` and `parked` keys in `cmd_digest`.
- **Test scenarios:**
  - Seven live choices show five with `left_out` counting two; `--full` shows seven and the replaced rows.
  - A correction of a row found missing is shown without `--full`, with the replaced row's `what`.
  - Covers AE2. A job adopted after the last audit is listed as unchecked.
  - `--hours 1` still lists a choice from three days ago as unchecked; a live choice from eight days ago is not listed.
  - A flag of 400 characters is printed whole.
  - The existing 60-landing day stays under 9,000 characters with ten choices, an audit and a flags row added.
  - No digest output contains the run token.
- **Verification:** the existing digest tests pass unchanged apart from keys they enumerate.

### U5. The board shows the trail

- **Goal:** The orchestrating session reads every repository's trail in one call.
- **Requirements:** R13, R14.
- **Dependencies:** U4.
- **Files:** `skills/afg/scripts/board.py`, `tests/skills/afg-board.test.ts`.
- **Approach:** add the `trail` key to `look()`, to stdout and to `board.md` (KTD11), and a line to the script's docstring.
- **Patterns to follow:** how `look()` reuses `autonomous.parked` and `autonomous.waiting`, and the per-repository loop in `render`.
- **Test scenarios:**
  - Two registered repositories, one audited and read, one with choices and no audit: `--all` reports both, the second as unchecked and not read.
  - `board.md` prints a trail section for a repository with no items, above "Nothing in flight."
  - An entry carried over from a `board.json` written before this change renders without error.
  - A flag older than seven days is absent; one from yesterday is present whole.
  - The count of owner items is unchanged by flags.
  - For one ledger, the unchecked ids in `digest` and in the board are equal.
- **Verification:** `allocate.py` tests that read `board.json` pass unchanged.

### U6. The reference, the pointer and the guide

- **Goal:** A run knows when to record, check and get read, without more always-loaded text.
- **Requirements:** R2, R8, R10, R11, R15, R16.
- **Dependencies:** U1, U2, U3, U5.
- **Files:** `skills/afg/references/trail.md`, `skills/afg/references/run.md`, `skills/afg/references/next.md`, `docs/guides/afg.md`, `tests/skills/afg-trail.test.ts`.
- **Approach:**
  1. Write `references/trail.md`: what counts as a choice worth a row and what another command already records, recording at the moment of choice, worker choices, the order `audit`, reader, `clean`, `digest`, `end`, one correction round, the conditions the reader's brief must meet, each reader failure and its `flags --none`, and what a run that lost its lease says.
  2. The reader's brief conditions: the audit output path and the repository; read only; the owner's limit on models and providers and the shared-machine rules every reviewer gets; nothing of the run's own view of what matters; a report of what it could not read; one JSON object returned and piped unedited.
  3. Add the pointer sentence to Start a job in `run.md` and edit the End line and its print order (KTD12).
  4. Add the `board.py --all` trail to what `next.md`'s closing report draws on.
  5. Add one paragraph to the guide beside "Nothing is forgotten".
- **Execution note:** Invoke the repository's `ce-skill-work` skill before editing `skills/**`, as its instructions require.
- **Patterns to follow:** `references/landing.md` on the guard reader and `references/upstream.md` on its verdict reader for brief wording; the required-read pointer shape recorded in `docs/solutions/skill-design/post-menu-routing-belongs-inline.md`.
- **Test scenarios:**
  - `run.md` names `references/trail.md` in Start a job and in End, and `trail.md` exists.
  - Every command line shown in `trail.md` runs as written against a test world and exits as the text says.
  - `skills/afg/SKILL.md` is byte-for-byte unchanged.
- **Verification:** the skill guards pass, and a fresh agent given only the changed files can say when to call each command.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| New and touched tests | `bun run test tests/skills/afg-trail.test.ts tests/skills/afg-board.test.ts tests/skills/afg-work.test.ts tests/skills/afg-upstream.test.ts tests/skills/afg-policy.test.ts` | U1 to U5 |
| Skill guards | `bun run test:skill-guards` | U6, after any edit under `skills/` |
| Publishing selection | `bun run test --changed-since=<base SHA of feat/factory-orchestrator>` on a clean committed candidate | all |
| Types | `bun run typecheck` | all |
| Release metadata | `bun run release:validate` and `bun run plugin:validate` | all |
| Behavior of the changed prose | `bun run test:skill-eval-pack -- --skill afg --arm ab`, on the provider the owner allows only | U6 |

The eval scenarios to add: a run that ends on a provider limit, a worker that returns choices, an audit that reports a missing commit, and a reader that returns nothing usable.

## Definition of Done

- Every requirement has a passing test or, for R15 and the prose of U6, a passing guard and eval.
- `end` prints what it printed before, and no existing test of `digest`, the board or upstream mode changed except to add the new commands or keys.
- `skills/afg/SKILL.md` is unchanged.
- No commit, plan line or pull request text names a model.
- Code from approaches that were tried and dropped is removed from the diff.
- The change is rebased on the pushed `feat/factory-orchestrator` and its checks pass there.

---

## Sources

- Cursor's show-me-your-work skill, the source of the row shape, append-only correction, the audit and the closing reader: `https://github.com/cursor/plugins/blob/main/pstack/skills/show-me-your-work/SKILL.md`.
- `docs/solutions/skill-design/unattended-landing-gates-fail-on-assumptions-their-fake-shares.md`: what the script may call proven, and how its fakes must be built.
- `docs/solutions/skill-design/requested-vs-verified-model-identity.md`: why the reader's identity is recorded as the run's word.
- `docs/solutions/skill-design/post-menu-routing-belongs-inline.md`: the shape of a pointer that is followed.
- `docs/solutions/conventions/set-e-does-not-stop-an-agents-shell.md`: why the order before `end` is not a fenced chain.
