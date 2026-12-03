---
title: AFG Map - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# AFG Map - Plan

## Goal Capsule

- **Objective:** An owner can lock the work a repository welcomes to a list of named gaps, and the repository's own autonomous runs take their next `create` and `climb` target from that list, write each outcome back onto it, and never widen it themselves.
- **Means:** A markdown map file named by `fits:` on a contract kind, read by `skills/afg/scripts/contract.py` (KTD1, KTD2).
- **Authority:** The request and its fences outrank this plan. `AGENTS.md` and `skills/CODING_STANDARDS.md` outrank both on how skill files are written.
- **Execution profile:** One change set on branch `afg/map`, local commits only. The checkout has no remote, so nothing is pushed and no pull request is opened.
- **Stop conditions:** Stop if the work needs an edit inside a fence (listed under Scope Boundaries) beyond what the fence allows, or if `tests/skills/afg-contract.test.ts`, `afg-work.test.ts`, `afg-gate.test.ts` or `afg-policy.test.ts` fail for a reason other than this change.
- **Who finishes:** The maintainer merges this lane with four others and runs the publishing check on the combined result.

---

## Product Contract

### Summary

A contract kind may carry `fits: <path>`, pointing at a map: a markdown file with an Areas table and a Gaps table. Work of that kind is welcome only when it takes one open gap, names its id, and closes that gap's row with the result. `contract.py` reads the map, validates it, tells contributors to name the gap, and says whether a change to the map is one only the owner may land. `job` takes an optional `--gap` and refuses a fits kind that names no open gap. One new reference, `skills/afg/references/map.md`, holds the format and the rules.

### Problem Frame

Today `create` picks its subject from "policy rules, strategy, or the owner's request" and `climb` picks whatever it finds slow or hard to follow. An owner who wants runs and contributors kept to a short list of topics has no way to say so, and nothing durable records that a target was tried and failed. The ledger's `idea:<slug>` remembers that on one machine only, so another machine or a contributor retries it.

### Requirements

**Map format**

- R1. A map is one markdown file in the repository with an Areas table (area, status, notes) and a Gaps table (id, gap, area, status, result). Area status is `explored`, `partly` or `not explored`. Gap status is `open`, `landed` or `tried`.
- R2. Open gaps are ranked by row order, top first. A gap id is stable: unique in the file and never reused.
- R3. A file that cannot be read as R1 and R2 describe is refused whole, with the line that failed. Nothing is half understood.

**Contract**

- R4. A kind in `contract.yaml` may carry `fits: <repo-relative path>`. A kind without it reads, checks and prints exactly as before.
- R5. `contract.py check` refuses a contract whose `fits` file is missing or unreadable, and for a readable map with no open gap reports the kind as closed for now while still calling the contract sound.
- R6. `contract.py table` and `contract.py who` tell a contributor to name the gap id in the pull request, and `who` lists the open gaps in rank order. A kind whose map has no open gap, or cannot be read, is not open in `who`.
- R7. For a fits kind, the rule that the work is of that kind also says it is one open gap, named by its id, and closed on the map with its result. It is confirmed at the exact commit like every other contract rule.

**Motions**

- R8. Where the kind a `create` or `climb` job starts as fits a map, its target is that map's first open gap that no job in flight holds and nothing parks. Without a map both motions choose as before.
- R9. `job --gap <id>` records the gap on the job. For a fits kind, `job` refuses without a gap that is open on the default branch's map, and names the open ids. For a kind that fits no map, `--gap` is refused.
- R10. A gap that waits (unfinished, or a question for the owner) is parked as `idea:<gap id>`, taken up again with `--origin idea:<gap id>`, and cleared with `drop` when its row lands. A motion whose map has no gap to take is recorded with `looked`.

**Results**

- R11. The change that ends a gap's job closes that gap's row: `landed` with the pull request (where none exists when the row is written, as on the `direct` route, the words `this change`), or `tried` with what was learned. A `tried` change carries only the row.

**Who may widen it**

- R13. A run's change to a map may close an open gap with a result and move an area's status forward. Every other difference is the owner's to land: a new gap, a reopened one, a reworded or re-ranked open gap, a removed row, an edited result, any other text.
- R14. `contract.py widens` compares a map at two commits and says which it is, with the lines that are the owner's.
- R15. A run that finds work the map does not list proposes it in its digest and does not add it.

**Setup**

- R16. `/afg welcome` offers a map when the owner wants work locked to topics, and what it writes is described in `references/map.md`.

### Key Decisions

- **Only the owner widens the map** (session-settled: user-directed — chosen over letting a run add or reopen gaps it discovers: policy and the contract only ever make a landing stricter). Governs R13, R15.

### Scope Boundaries

Fences from the request, which this plan does not cross:

- `skills/afg/references/welcome.md` gains one sentence, in contract question 1.
- `skills/afg/references/motions.md` changes only how `climb` and `create` choose their target. The three `ce-optimize` return bullets stay as they are.
- `skills/afg/scripts/autonomous.py` gains one optional `job` argument and the check behind it. `skills/afg/references/run.md` is not edited.
- `contract.py` still reads the file its `PATH` constant names.
- Nothing under `skills/ce-optimize/` or `skills/ce-setup/`.
- `skills/afg/SKILL.md` is not edited: it has 151 bytes left under its 8,000-byte budget and other lanes may need them.

Considered and not built:

- A hard gate in `autonomous.py` that parks any landing whose diff widens a map. It would be the stronger form of R13, but it changes the gate, which is outside the fence. The rule in R7, the owner's rule from R16 and `widens` cover it through the existing `rule` receipts. Evidence that would change this: a widening change landing with a passing rule receipt.
- A `gap-taken` denial for two jobs on one gap. Both changes edit the same row, so the second fails to rebase and is seen at landing. One run holds the lease and starts its jobs itself, so `map.md` states the condition.
- Filling in the commit hash on the `direct` route. A commit cannot hold its own hash. The row says `landed` and `this change`, and blame on the row names it.
- A `contract.py result` subcommand that writes a gap's row. The row is one table line a worker edits by hand, and `widens` refuses anything but a clean result at once, so a bad row never lands. Evidence that would change this: rows that fail `widens` often enough to cost jobs.
- A `CONCEPTS.md` entry for map and gap. That file carries none of AFG's vocabulary today, and the request asks for a small footprint.

#### Deferred to Follow-Up Work

- A policy key that points a repository with no contract at a map. It needs the config template under `skills/ce-setup/`, which is fenced.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The map is markdown with two tables, not YAML.** A person reads it rendered on the host, one gap is one line so two jobs closing different gaps do not conflict, and a result is free text that YAML's quoting rules would make fragile. The reader is as strict as the contract's: exact headings, exact header cells, known statuses, and any other shape is refused.
- KTD2. **The map is declared only through `fits` on a contract kind.** There is no second place to name a map, so a repository "has a map" for a motion when a kind of that motion fits one. An owner who wants only their own runs locked lists the kind as open to the team alone.
- KTD3. **All map code lives in `contract.py`, in its own section** (session-settled: user-directed — chosen over changing which file the script reads or restructuring its functions: another lane adds a receipts subcommand to the same script). Existing functions change only where they must: `read` accepts the key, `table` and `who` add the wording, `main` registers one subcommand and calls the check.
- KTD4. **The result rides in the job's own change.** The gap is open on the default branch exactly until a change that closes it lands, with no window where landed work still looks open, and no second landing whose kind the contract would have to list. A failed attempt is the same job landing a one-row change.
- KTD5. **The fits wording joins the kind's existing "this is ... and nothing else" rule** instead of adding a rule. One receipt then confirms kind, gap and row together, and a kind without `fits` keeps its rule text byte for byte.
- KTD6. **`job --gap` is one optional argument** (session-settled: user-directed — chosen over a required flag or changing existing arguments: another lane adds a required flag to `job` and edits "Start a job" step 1). Its check is one new function beside `contract_says`, called from the contract block of `start_job`.
- KTD7. **AFG's existing memory carries a waiting gap** (session-settled: user-directed — chosen over a parallel record of gap attempts in the run state: one record, and the map itself holds outcomes). The gap id is the idea slug, so `park`, `--origin idea:`, `drop` and `looked` work unchanged.
- KTD8. **The rules live in `skills/afg/references/map.md`** (session-settled: user-directed — chosen over spreading them across `welcome.md`, `motions.md`, `run.md` and `SKILL.md`: four other lanes edit those files and the five must merge cleanly). Other files get one pointing sentence each.
- KTD9. **`widens` works by undoing what a run may do.** Take the newer map, put each newly closed gap's row and each forward-moved area's row back as the older map had it, and compare with the older map line for line. Equal means a run may land it. This needs no list of forbidden edits, so an edit nobody thought of is the owner's by default.

### High-Level Technical Design

The map, as the reader expects it:

```markdown
## Areas

| Area | Status | Notes |
|---|---|---|
| Search | partly | exact match only |

## Gaps

| Id | Gap | Area | Status | Result |
|---|---|---|---|---|
| G3 | Search finds a word inside a longer one | Search | open | |
| G1 | Search ignores case | Search | landed | #41 |
| G2 | Fuzzy search by edit distance | Search | tried | too slow without an index |
```

A gap's life:

```mermaid
stateDiagram-v2
  [*] --> open: owner lands the row
  open --> landed: job's change lands with the work
  open --> tried: job's change lands with what was learned
  landed --> open: owner only
  tried --> open: owner only
```

### Assumptions

- A map is tied to the contract (KTD2). The request's "when the repository has a map" is read as "when a kind of that motion fits one".
- Contributors close their own gap's row in their pull request, the same as a run's worker. The alternative, the repository recording it afterward, needs a second landing.
- On the `direct` route the `landed` result cannot name its own commit (see Scope Boundaries).
- The pull request names the gap in its title, after the kind: `[<kind>] <gap id> <what changed>`.
- A gap's area must be one the Areas table lists.
- `contract.py widens` takes the map's path, so it works on any map file without a contract.

### Risks

- `who` reads the map through the host's API. The existing tests have no fake for file contents, so the part that decides what is open is a pure function tested without the network, and the fetch itself is two lines.
- Another lane edits `job` in `autonomous.py`. The argument is registered after `--wait` and the check is called inside the contract block, the two places least likely to be touched, but a one-line conflict on the `append` call is possible.

---

## Implementation Units

### U1. Read, write and compare a map

- **Goal:** `contract.py` can read a map and say whether a change to a map is the owner's.
- **Requirements:** R1, R2, R3, R13, R14
- **Dependencies:** none
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-map.test.ts`
- **Approach:** A new section after the contract reader, with its own functions (KTD3). `widens` is the one new subcommand. It follows KTD9 and reads both versions with `git show`, or the working file when no head is given.
- **Patterns to follow:** `read` and `parse` in the same file for strictness and `Unsound`; `check` in `tests/skills/afg-contract.test.ts` for spawning the script in a `World`.
- **Test scenarios:**
  - A map with both tables reads, and its open gaps come back in row order with closed rows skipped.
  - Each of these is refused with a message naming what is wrong: a missing Gaps heading, a wrong header cell, an unknown area status, an unknown gap status, a duplicate id, a gap in an area the Areas table does not list, an open row with a result, a closed row without one, a row with too few cells.
  - Prose around the tables and an escaped pipe inside a cell are accepted.
  - `widens` says a run may land: one gap closed with a result; an area moved from `not explored` to `partly`.
  - `widens` says the owner lands, and exits 1: a new gap, a reopened gap, a reworded open gap, two open gaps swapped, a removed row, an edited result on a closed row, an area moved back, a changed sentence outside the tables.
- **Verification:** The new test file passes and `afg-contract.test.ts` still passes.

### U2. `fits` in the contract

- **Goal:** A kind can point at a map, and everything `contract.py` prints for it says so.
- **Requirements:** R4, R5, R6, R7
- **Dependencies:** U1
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-map.test.ts`
- **Approach:** `read` accepts `fits` as a safe repo-relative path and carries it on the kind (KTD5 for the rule text). `check` loads each map beside the contract file. `table` adds the wording without reading the map, so the table never goes stale. `who` fetches each map from the default branch and passes it to one pure function that decides what is open.
- **Test scenarios:**
  - A contract with `fits` checks sound and reports the kind's open gap ids.
  - `fits` is refused when it is absolute, climbs out with `..`, or is not text.
  - `check` is not sound when the map is missing, and when it does not parse; the error names the kind.
  - A map with no open gap: `check` is sound and lists the kind as closed for now.
  - A contract without `fits` prints the same `check` and `table` output as before this change.
  - `table` for a fits kind names the gap id and the map's path.
  - The kind's rule text names the map for a fits kind and is unchanged for others.
  - The function behind `who`: an open fits kind carries its gaps in rank order and the title form; a kind whose map has no open gap, or does not read, is left out and listed as closed with the reason.
- **Verification:** The new tests pass; `afg-contract.test.ts` passes unchanged.

### U3. `job --gap`

- **Goal:** A run's job of a fits kind starts only on an open gap, and the job records which.
- **Requirements:** R9
- **Dependencies:** U2
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-map.test.ts`
- **Approach:** KTD6. The map is read from the default branch tip the way `load_policy` reads the contract, refusing a link or folder.
- **Patterns to follow:** `kind-missing` and `not-listed` in `start_job` for the shape of a denial with facts; `world` and `job` in `tests/skills/afg-contract.test.ts`.
- **Test scenarios:**
  - A fits kind with `--gap` naming an open gap starts, and the ledger's job row carries the gap.
  - Without `--gap` it is denied `gap-missing` with the open ids in rank order.
  - A closed gap and an id the map does not list are denied `gap-not-open`.
  - A map missing on the default branch is denied `map-unreadable`.
  - A kind without `fits` starts as before, and with `--gap` is denied `gap-without-map`.
- **Verification:** The new tests pass; `afg-work.test.ts` and `afg-gate.test.ts` pass unchanged.

### U4. The reference and its pointers

- **Goal:** A run, an owner and a contributor's agent each find the rules from the file they already read.
- **Requirements:** R8, R10, R11, R15, R16
- **Dependencies:** U1, U2, U3
- **Files:** `skills/afg/references/map.md` (new), `skills/afg/references/motions.md`, `skills/afg/references/welcome.md`, `skills/afg/references/contribute.md`, `docs/guides/afg.md`
- **Approach:** `map.md` states the format, what a fits kind welcomes, how a run takes a gap, where the result goes, who may widen, and what `welcome` writes when it starts a map, as conditions. It also says two things a run cannot derive: a `tried` row is a change of its kind like any other, so it waits for the owner where the kind's terms ask for what a failed attempt cannot show, and an owner who lists the map in `autonomous_judges` lands every result themselves. A map's path has no folder or file name that starts with a dot, so it cannot sit under `.github/`. `motions.md` gets one sentence in `climb` and one in `create`. `welcome.md` gets one sentence in contract question 1. `contribute.md` gets one sentence. The guide gets one bullet. The repo-local `ce-skill-work` skill is invoked before any of these edits.
- **Test scenarios:** Test expectation: none -- prose. `bun run test:skill-guards` covers the mechanical skill rules, and one fresh-agent eval is attempted as the Verification Contract says.
- **Verification:** Skill guards pass. The `motions.md` diff touches only the target-choosing sentences. The `welcome.md` diff is one sentence.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| New map tests | `bun run test tests/skills/afg-map.test.ts` | U1, U2, U3 |
| Existing AFG tests still pass | `bun run test tests/skills/afg-contract.test.ts tests/skills/afg-work.test.ts tests/skills/afg-gate.test.ts tests/skills/afg-policy.test.ts` | U2, U3 |
| Skill guards | `bun run test:skill-guards` | U4 |
| Types | `bun run typecheck` | all |
| Fresh-agent eval | the smallest relevant `bun run test:skill-eval-cell` or `test:skill-eval-pack` run, once | U4 |

The full suite and `bun run test --changed-since` are not run here. The maintainer runs that check once on the five lanes combined.

## Definition of Done

- Every requirement is met by a unit, and every test scenario above exists and passes.
- The checks in the Verification Contract ran, with their real exit statuses reported. An eval that could not run is reported with the host and the exact reason.
- The diff stays inside the fences under Scope Boundaries.
- No text, number, name or example from the private repository that inspired this appears in the diff.
- No code from an abandoned approach is left in the diff.
- Commits are on `afg/map` with conventional titles scoped `afg`, the two required trailers, and no model named anywhere.
