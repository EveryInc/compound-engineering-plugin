---
title: AFG Decision Sentence and Follow-up Limit - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# AFG Decision Sentence and Follow-up Limit - Plan

## Goal Capsule

- **Objective:** An owner reading an AFG digest sees, for every `climb` and `create` job, which decision the job was meant to change and what became of it. A run stops spending a third job in a row on one idea while another idea it found has had none.
- **Means:** `autonomous.py job` refuses and records (KTD1, KTD3), and `digest` reports (KTD7).
- **Authority:** the request, then this plan, then the patterns in `skills/afg/scripts/autonomous.py`. The footprint limits in Scope Boundaries bind every unit.
- **Execution profile:** one branch, local commits only. The checkout has no remote, so nothing is pushed and no PR is opened.
- **Stop conditions:** stop when a requirement can only be met by editing a file listed as out of bounds, or when `skills/afg/SKILL.md` would have to change.
- **Who finishes:** `ce-work` implements; the maintainer merges this branch with four sibling branches and runs the publishing check on the combined result.

---

## Product Contract

### Summary

Starting a `climb` or `create` job takes one sentence that names what the run does for each way the job can come out. The script refuses those two motions without it, keeps it on the job, and `digest` prints it next to the job's outcome. A third `climb` or `create` job in a row that takes up the same parked idea is refused while another idea the run found has never been taken up, and the refused idea is parked again with what its jobs learned.

### Problem Frame

`climb` and `create` are the two motions whose work nobody asked for: the run picks a target itself. Nothing makes the run say beforehand what a result would change, so a job can finish and leave every later choice as it was. A run can also keep taking up the same idea, follow-up after follow-up, while other ideas it parked wait untouched. `climb` already says not to invent work, and `create` already starts no new idea while one is open, but neither rule sees a chain on one idea. The other five motions take work that a failing check, a report or an update asked for, so the same question does not arise there.

### Requirements

**Decision sentence**

- R1. A job in `climb` or `create` starts only when it carries one sentence that names both outcomes, of the form "if this comes out X we do Y, otherwise Z". Without it `job` denies with the reason `decision-missing`, as JSON, exit 1.
- R2. The sentence is recorded on the job's ledger entry.
- R3. `digest` prints the sentence of each job that carries one beside that job's outcome, whole, however many jobs the day had.
- R4. `main-red`, `bugs`, `security`, `backlog`, `stack` and `tend` start exactly as before, with or without a sentence.

**Follow-up limit**

- R5. A `climb` or `create` job that takes up an idea is denied with `follow-up-limit` when the two most recent jobs of that motion took up the same idea, the owner has not answered on that idea since, and another idea the run parked for itself has never been taken up by any job.
- R6. That denial parks the refused idea again, with what the jobs in the chain learned, and names the ideas not yet tried.
- R7. With no untried idea the limit does not apply and the job starts. The existing rule against inventing work is unchanged.

**Prose**

- R8. `skills/afg/references/run.md` ("Start a job", step 1) states R1, R5, R6 and R7. The `climb` and `create` sections of `skills/afg/references/motions.md` each gain one sentence that points at them.

### Acceptance Examples

- AE1. **Covers R1, R2.** Given `climb` is enabled, when `job --motion climb --what "x"` runs without a sentence, then it exits 1 with `reasons: ["decision-missing"]` and the ledger gains no row. With `--decision "If the cache halves the build we keep it, otherwise we drop the idea"` the job starts and its ledger row holds that text.
- AE2. **Covers R5, R6.** Given `idea:a` and `idea:b` are parked `later`, and two `climb` jobs in a row passed `--origin idea:a`, when a third `climb` job passes `--origin idea:a`, then it is denied with `follow-up-limit`, the ledger gains a `park` row for `idea:a` whose `tried` names both earlier jobs, and the denial lists `idea:b` as untried.
- AE3. **Covers R7.** Given the same two jobs and no other parked idea, when the third job on `idea:a` is asked for, then it starts.
- AE4. **Covers R5.** Given AE2's state, when a `climb` job takes up `idea:b` and a later `climb` job then passes `--origin idea:a`, then that job starts: the chain on `idea:a` was interrupted.

### Scope Boundaries

Out of bounds for this branch, because sibling branches edit the same files:

- `skills/afg/references/welcome.md`, `skills/afg/scripts/contract.py`, `skills/afg/SKILL.md`, and everything under `skills/ce-optimize/` and `skills/ce-setup/`.
- In `skills/afg/references/motions.md`: anything except one added sentence in `climb` and one in `create`.
- In `skills/afg/scripts/autonomous.py`: anything except `job`, its ledger entry, the new denials and `digest`.

Considered and not built:

- **A `--target` argument on `job`.** The request asks for the lineage already recorded. A sibling branch adds a recorded gap id; one function decides a job's target here (KTD3), so that id can replace the origin later without touching the count.
- **A motion on parked ideas.** `park` rows do not say which motion an idea belongs to, and `park` is outside this branch's footprint. Any untried idea therefore counts (KTD5). Evidence that would change this: a run blocked on an idea that only a disabled motion could take up.
- **The limit for `issue:<n>` and `pr:<n>` origins.** Those name a person's request, not a target the run chose.
- **A limit on the length of the sentence.** `--what` has none, and `digest` already cuts long text unless `--full`.
- **An entry in `docs/guides/afg.md`.** Nothing that page states becomes untrue.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The sentence arrives as `--decision` and is checked for shape, not only presence.** It must begin with "if" and contain "otherwise" followed by more words, case-insensitively. Absent and malformed both deny as `decision-missing`, with a `form` fact that quotes the expected form, the way `instruction-missing` covers a too-short instruction. A presence-only check would pass any word, and a guard that cannot fail reports false safety. (session-settled: user-directed — chosen over a prose-only rule in the references: the owner wants the refusal mechanical and the sentence recorded so `digest` can show it.)
- KTD2. **Only `climb` and `create` require it; the check sits with the other argument checks in `start_job`.** It follows `motion-off`, the contract's `kind` checks and `origin-missing`, and precedes the reads of the origin's author and of main's checks, so existing denials keep their order. Other motions may pass `--decision` and have it recorded, but nothing asks for it. (session-settled: user-directed — chosen over requiring it for every motion: the other motions' work is asked for by a failing check, a report or an update.)
- KTD3. **Two jobs have the same target when they carry the same `idea:<slug>` origin.** That is the only identity for self-chosen work the ledger holds. The job that first led to an idea carries `internal` and nothing links it to the idea, so it is not counted: an idea gets its first attempt plus two follow-ups before the limit can apply. One function maps a job row to its target.
- KTD4. **"In a row" is counted over the motion's own job rows, in ledger order.** The chain is the run of most recent jobs of that motion that share the origin. A job of the same motion on anything else ends it, and so does an owner's `answer` on the idea (R5), because an answer settles an item everywhere else in the ledger. Jobs of other motions are ignored. Every started job counts, whatever became of it.
- KTD5. **An untried target is a currently parked idea, other than the refused one, that the run parked for itself and no job has ever named as its origin.** "For itself" has the meaning `drop` already uses: `needs: later` and never a question for the owner. An idea still waiting on its `--until` is left out, since the run cannot take it up now.
- KTD6. **The denial is yielded by `job_denials` after the other idea-origin checks and `job-unfinished`, and recorded by `start_job` under the lock.** A job on the idea whose PR is still to come keeps its existing answer, so nothing is parked while it is unfinished. `job_denials` keeps recording nothing. The busy pre-check, which by contract neither records nor renews the lease, leaves this denial out and answers `machine-busy`; the refusal then arrives, recorded, on the locked path. So every `follow-up-limit` answer has its `park` row. The row carries the chain's job ids and, under `parked_as`, the words the run parked the idea with, because every listing shows only an item's latest row. A repeat refusal with the same jobs and nothing new to say about them appends nothing. A refusal made while the second job was still going is therefore told again once that job has ended. The `tried` text never quotes an earlier refusal.
- KTD7. **A job's outcome in `digest` is derived from the whole ledger, not the window, and shown under `decided`, only for jobs with a sentence.** In order of precedence: `landed`, `rejected`, `ended` with the `job-end` reason, `in flight` once work is adopted, else `started`. The same derivation supplies "what the jobs learned" for KTD6, joined with the `tried` text of any `park` rows for the idea since the chain began.

### Assumptions

No person was available, so each of these is a choice made without confirmation.

- The flag is named `--decision` and the reason codes are `decision-missing` and `follow-up-limit`.
- The shape check is English ("if ... otherwise ..."), matching the form the request quotes.
- The limit applies to `climb` and `create` only, the two motions the request names for the sentence.
- An untried idea counts whichever motion would take it up (see Scope Boundaries).
- `digest` lists the jobs that carry a sentence under their own key, `decided`, with the outcome, and leaves the `job` list as it was. Giving an outcome to every job pushed a busy day's digest past the size the existing digest test holds it to, and inside the `job` list a sentence was cut at 160 characters and dropped after five newer jobs.
- The refused idea's `park` row uses `why: follow-up-limit`, `needs: later`, a `recommend` that names the untried ideas, and `tried` for what the jobs learned.

### Sources and Research

- `skills/afg/scripts/autonomous.py`: `start_job` (argument checks, lock, ledger row), `job_denials` (order of denials, "records nothing"), `parked`, `was_owners`, `waiting`, `job_landed`, `cmd_digest` (`brief`, `clip`, `left_out`), `cmd_park` (fields of a `park` row).
- `tests/skills/afg-work.test.ts`, "without it, a busy machine with %s records nothing and does not renew the lease": the contract KTD6 keeps.
- `tests/CODING_STANDARDS.md`, "Guards that can fail" and "Subprocess budgets".
- `docs/solutions/skill-design/unattended-landing-gates-fail-on-assumptions-their-fake-shares.md`: decisions here read only the ledger, so the fake `gh` is not what they rest on.

---

## Implementation Units

### U1. `job` requires and records the decision sentence

- **Goal:** `climb` and `create` jobs carry a sentence; the ledger keeps it.
- **Requirements:** R1, R2, R4, AE1.
- **Dependencies:** none.
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-decision.test.ts` (new), and the helpers in `tests/skills/afg-contract.test.ts`, `tests/skills/afg-allocate.test.ts` and `tests/skills/afg-work.test.ts` that start `climb` or `create` jobs.
- **Approach:** add the `--decision` argument, the shape check per KTD1 at the point KTD2 names, and the field on the `job` row beside `kind`. Existing tests that start a `climb` or `create` job pass a sentence; their assertions stay as they are.
- **Patterns to follow:** `kind-missing` and `origin-missing` in `start_job`; `instruction-missing` in `cmd_park`.
- **Test scenarios:**
  - `climb` and `create` without `--decision` deny with `decision-missing`, exit 1, and leave the ledger unchanged.
  - A sentence without "otherwise", one that does not begin with "if", and one that ends at "otherwise" each deny with `decision-missing`.
  - A well-formed sentence starts the job, and the ledger row holds it verbatim.
  - Each of `main-red`, `bugs`, `security`, `backlog` and `stack` starts without a sentence.
  - A disabled motion still answers `motion-off`, and a missing kind under a contract still answers `kind-missing`, before the sentence is looked at.
- **Verification:** the new file passes, and the three touched AFG test files pass unchanged in what they assert.

### U2. `digest` shows the sentence beside the outcome

- **Goal:** the owner sees whether a job's result changed anything.
- **Requirements:** R3.
- **Dependencies:** U1.
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-decision.test.ts`.
- **Approach:** one helper derives a job's outcome per KTD7; `cmd_digest` prints the jobs that carry a sentence under `decided`, each with `decision` and the outcome, among the kinds that are never left out or cut, and prints the `job` list as before. Long text is cut by the existing `clip` unless `--full`.
- **Patterns to follow:** `brief` and `clip` in `cmd_digest`; `job_landed`.
- **Test scenarios:**
  - A job with a sentence that was ended with `job-end` shows the sentence, `outcome: ended` and the reason.
  - A job whose adopted work landed shows `landed`; one whose PR was closed shows `rejected`; one adopted and not settled shows `in flight`; one only started shows `started`.
  - A job that stated no decision is not under `decided`, every `job` entry has the fields it always had, and another job's landing is not counted as this one's.
  - A sentence longer than the digest's text limit, on a job older than the recent few, is printed whole under `decided`.
  - The busy-day digest test still holds its size bound and its `left_out` counts.
- **Verification:** `digest` output for a ledger with one job of each outcome matches the scenarios.

### U3. The follow-up limit

- **Goal:** a third job in a row on one idea is refused while another idea is untried, and the refused idea is parked with what was learned.
- **Requirements:** R5, R6, R7, AE2, AE3, AE4.
- **Dependencies:** U1, U2 (the outcome helper).
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-decision.test.ts`.
- **Approach:** helpers for a job's target (KTD3), the chain (KTD4) and the untried ideas (KTD5); the denial and its recording per KTD6. The denial's facts name the target, the chain's job ids and the untried ideas.
- **Patterns to follow:** `origin-unknown` and `owner-decides` in `job_denials`; the `park` row written by `cmd_park`; `was_owners`.
- **Test scenarios:**
  - Covers AE2. Two `climb` jobs on `idea:a`, `idea:b` parked `later` and untried: the third denies with `follow-up-limit`, facts list `idea:b`, and a `park` row for `idea:a` names both jobs' `--what` and their `job-end` reasons in `tried`.
  - Covers AE3. The same without `idea:b`: the third job starts.
  - Covers AE4. A `climb` job on `idea:b` in between: the next job on `idea:a` starts.
  - One earlier job on `idea:a`: the second starts.
  - The other idea is a question for the owner (`needs: fact`), or was taken up once by any job, or waits on a future `--until` date: the third job starts.
  - Two `climb` jobs on `idea:a`, then a `create` job on `idea:a`: it starts, because the chain is counted per motion.
  - An owner's `answer` on `idea:a` after the two jobs: the next job starts.
  - Two `stack` jobs on `idea:a` and a third: it starts, since the limit covers `climb` and `create` only.
  - Asking again after a refusal denies again and appends no second `park` row.
  - A third job asked while the second job's PR is still to come answers `job-unfinished` and parks nothing.
  - A refusal made while the second job was still going is parked again, with how that job ended, when the job is asked for after it ended.
  - On a busy machine without `--wait`, the answer is `machine-busy`, the ledger is unchanged and the lease is not renewed.
  - After the refusal, `observe` lists `idea:a` under `parked_other` with the new row.
- **Verification:** every scenario passes, and `tests/skills/afg-work.test.ts` still passes its busy-machine cases.

### U4. Say it in the references

- **Goal:** a run learns the two rules where it starts a job and where it chooses a target.
- **Requirements:** R8.
- **Dependencies:** U1, U3 (the names it cites).
- **Files:** `skills/afg/references/run.md`, `skills/afg/references/motions.md`.
- **Approach:** in `run.md` step 1, state when the sentence is required, what a `follow-up-limit` denial means and what it leaves behind, as conditions. In `motions.md`, add one sentence to `climb` and one to `create` that name the sentence and the limit and point to `run.md`. The `ce-skill-work` skill governs the edit. `skills/afg/SKILL.md` is not touched.
- **Test scenarios:** Test expectation: none -- prose; the script behavior it describes is pinned in U1 and U3.
- **Verification:** `bun run test:skill-guards` passes; the `motions.md` diff is exactly two added sentences; a fresh-agent eval of the `afg` skill is attempted once and its result or the reason it could not run is reported.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| New behavior | `bun run test tests/skills/afg-decision.test.ts` | U1, U2, U3 |
| Touched AFG tests | `bun run test tests/skills/afg-contract.test.ts tests/skills/afg-allocate.test.ts tests/skills/afg-work.test.ts` | U1, U3 |
| Skill guards | `bun run test:skill-guards` | U4 |
| Types | `bun run typecheck` | all |
| Skill behavior | `bun run test:skill-eval-pack` or `test:skill-eval-cell` for `afg`, once | U4 |

The full suite and `bun run test --changed-since=<base>` are not run on this branch; the maintainer runs them once on the combined result.

## Definition of Done

- R1 through R8 hold, and each acceptance example is a passing test.
- Every check in the Verification Contract was run and its real exit status reported.
- The diff touches only the files the units name, and `motions.md` gains exactly two sentences.
- No model is named in any file, commit message or trailer.
- No code from an abandoned approach remains in the diff.
