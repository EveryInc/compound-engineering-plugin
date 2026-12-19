---
title: Compound Repeat Moves Up a Form - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Compound Repeat Moves Up a Form - Plan

## Goal Capsule

- **Objective:** When a problem recurs although a learning about it was already in the store, the next capture leaves the lesson in a form that reaches the author without a lookup: a check that runs, a standing rule the project already loads, or a rule in a Compound Pack the repository holds. The store does not keep a second copy of the same note.
- **Means:** conditions added to the `ce-compound` references that already own the form choice, the overlap action, the reports, and the refresh worth audit (KTD1).
- **Authority:** this plan's R-IDs govern behavior, KTDs govern mechanism, and `docs/solutions/skill-design/portable-agent-skill-authoring.md` governs the prose shape of every skill edit.
- **Execution profile:** one PR; skill prose, two tightened contract tests, one evaluator-owned eval pack with its fixture, and two guide pages.
- **Stop conditions:** stop if the Write boundary cannot state the new writes inside the 8,000-byte `SKILL.md` budget, or if any edit would touch a fenced file (KTD2).
- **Who finishes:** `lfg` implements, reviews, and commits on the local branch; the maintainer combines the lanes and publishes.

---

## Product Contract

### Summary

`ce-compound` capture gains one judgment. When a Full run's overlap assessment shows that an existing learning already records the lesson being captured, the capture holds the lesson in a stronger form (a test or lint rule, a coding standard, or a Compound Pack rule) and then removes the learning that was superseded. When no stronger form can be written and proven in the run, the learning is updated as it is today and the report says why. Refresh reports the same move as a recommendation for learnings that record one lesson more than once.

### Problem Frame

A learning helps only when an agent searches for it, finds it, and applies it. A high overlap between a new capture and an existing learning means that chain already failed once: the note was in the store and the problem came back. Today that case updates the note and stops, so the next repeat has the same odds. Rules that every run already loads, and checks that run without anyone remembering them, do not depend on that lookup.

### Requirements

**Recognizing a lesson that came back**

- R1. A capture treats a lesson as having come back when the overlap assessment a Full run already produces scores High against an existing learning. The decision adds no search.
- R2. A first-time lesson is handled as before: it takes the cheapest form that stops the repeat.

**Moving up**

- R3. A lesson that came back is held in the next stronger form that fits, written without asking in every mode: a test or lint rule when a command can check it; the project's coding standard when the lesson is true only for this repository; a Compound Pack rule when the lesson holds for every repository that uses a declared pack's subject and this checkout owns that pack.
- R4. A pack that comes from elsewhere is not written. The run prints the rule in the completion report as file text ready to paste, and writes the coding standard here meanwhile.
- R5. A stronger form counts only once it is written and validated by that form's own proof.

**The superseded learning**

- R6. Once the stronger form is in place, the superseded learning is removed. Reasoning the new form cannot carry is kept in the new form or in what it points at.
- R7. When no stronger form can be written and validated in the run, the learning is updated exactly as today and the report says why. No path removes a learning before its replacement is in place.

**Reports and modes**

- R8. The completion report says what was moved, from where, to where.
- R9. Non-interactive runs follow the same rule and ask nothing. Their terminal signals do not change.
- R10. Lightweight mode keeps skipping the overlap search and never moves a lesson up. Its reference says a repeat there is left for refresh.

**Refresh**

- R11. Refresh treats learnings that record the same lesson as candidates to move up a form and reports each one the way it reports its other proposals.

**Evidence**

- R12. A fresh-agent eval shows a repeated lesson moving up a form and a first-time lesson left alone. It runs once on an available host, and the result or the exact blocker is recorded.

### Key Decisions

- **The existing overlap assessment decides; no new search.** (session-settled: user-directed — chosen over a dedicated recurrence search or counter: the maintainer stated it.) Governs R1.
- **Lightweight mode keeps skipping the overlap search.** (session-settled: user-directed — chosen over running the overlap check in lightweight mode: the maintainer stated it.) Governs R10.
- **Replacement before removal.** (session-settled: user-directed — chosen over deleting first or keeping the learning beside the new form as a duplicate: a learning is never deleted without its replacement in place.) Governs R5, R6, R7.
- **Only a pack this checkout owns is written.** (session-settled: user-directed — chosen over writing into a cached or remote pack: that pack belongs to its owner.) Governs R3, R4.
- **A first-time lesson is unchanged, and unattended runs ask nothing.** (session-settled: user-directed — chosen over promoting on first capture: the maintainer stated it.) Governs R2, R9.

### Acceptance Examples

- AE1. **Covers R1, R3, R6, R8.** Given a repository with a coding standards file and a committed learning saying a retry helper may wrap only idempotent operations, when an unattended Full capture records that lesson after a second incident, then the standards file gains the condition, the learning file is gone, and the report names the learning and the standard before `Documentation complete`.
- AE2. **Covers R2.** Given the same repository, when a capture records an unrelated lesson that only measured facts can hold, then a new learning is written and the existing learning and the standards file are unchanged.
- AE3. **Covers R4.** Given a declared pack that resolves from a git source and a returning lesson about that pack's subject, the report carries the full rule file text, the standards file gains the condition, and nothing under the pack's cache is written.
- AE4. **Covers R7.** Given a repository with no standards file, no owned pack, and a returning lesson no command can check, the learning is updated with `last_updated` as today and the report says no stronger form could be written.
- AE5. **Covers R6.** Given a learning that also records measured facts the new standard cannot state, the learning is cut down to those facts plus a line naming the standard, and the standard links it.

### Scope Boundaries

- The Pack-covered row is unchanged. A lesson that returns although a pack rule already prescribes it is handled as today.
- Refresh gains no new write. It still writes no checks and no pack rules, and its existing standards rule in `worth-audit.md` is unchanged.
- The interactive pack-destination offer for a first-time prescriptive capture is unchanged, including scaffolding a new pack.
- How packs are declared, resolved, and found is unchanged.
- Considered and not built: a counter of how many times a lesson has returned. One High overlap is the evidence the request names; a count would need stored state the store does not have. A report of repeats that still did not move up would change this call.

#### Deferred to Follow-Up Work

- A live eval of the pack-rule path (owned pack written, foreign pack proposed). This plan pins that path with contract tests and evaluates the standard path live.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Each decision is a condition in the reference that already owns it.** (session-settled: user-directed — chosen over a new procedure block or reference file: the repository's skill-authoring standard.) `references/form.md` owns which form holds the lesson. `references/assembly.md` owns what happens to the existing learning and where a pack rule lands. `references/report.md` owns the report lines. `references/lightweight.md` carries its one sentence. `references/refresh/worth-audit.md` and `references/refresh/report.md` own the refresh judgment and where it is reported.
- KTD2. **Pack ownership is read from what the resolver already prints.** (session-settled: user-directed — chosen over extending the resolver to report writability: other lanes own `packs-resolve.py`, its copies, the rule template, and everything under `skills/ce-setup/`, `skills/afg/`, and `skills/ce-optimize/`.) A `roots` entry without `url`/`ref` keys is a path source, which is the test `assembly.md` already uses for writability.
- KTD3. **The `SKILL.md` Write boundary changes without growing the file.** The file sits about 33 bytes under the limit `tests/codex-skill-prompt-budget.test.ts` enforces, which counts a CRLF checkout. The boundary must name the unattended pack-rule write and the removal of a superseded learning, so the new sentence is paid for elsewhere in the body. As built: the paragraph was not compressed. The sentence about stripping `mode:` and `depth:` tokens moved verbatim to `references/modes.md`, which every capture reads before step 1, and the pointer to the batching rationale in `references/research.md` was dropped because step 1 already reads that file. The body ends at 7,954 counted bytes.
- KTD4. **Guards tighten two existing suites.** `tests/skills/ce-packs-contract.test.ts` pins the ownership gate and the proposal path. `tests/skills/ce-compound-headless-depth.test.ts` pins that removal waits for the replacement, that lightweight leaves a repeat for refresh, and that refresh reports the candidate without applying it. Each pin is a token or short phrase, never a sentence.
- KTD5. **The eval reuses `compoundFormRow` and a fixture derived from `compound-forms`.** The fixture adds one committed learning that records the retry lesson. Two rows share it: the repeat, and a first-time lesson that only reasoning can hold.

### Assumptions

These are agent decisions made with nobody available to answer. Each is reversible by editing the sentence that states it.

- AS1. **"The same lesson" is the finder's High score and nothing more**, with two cases excluded because they are not a repeat: a learning the same piece of work wrote (the same occurrence captured twice), and a capture that corrects a learning that became wrong (already kept in the learning form).
- AS2. **"Owns and can write" means a path source whose resolved directory is inside the repository.** A path source outside it (a home-directory pack) is treated as coming from elsewhere, because an unattended write must land where this change's commit carries it for review.
- AS3. **Reach picks between the standard and the pack rule.** A lesson about a declared pack's subject goes to the pack; any other rule-shaped lesson goes to the standard. With an owned pack, the pack rule is the one stronger form and no standard is also written.
- AS4. **Leftover reasoning goes into the new form's own text first** (a check's comment or failure message, a pack rule's body). What that shape cannot hold stays in the learning, cut down to it, and the new form cites that learning. This is the reading of "in the new form (or in what it points at)".
- AS5. **The learning file is deleted only when nothing is left to keep, version control tracks it, and no other file cites it.** Otherwise it is cut down to what remains plus one line naming the new form, and a cited one is named on the refresh recommendation line, since fixing citations in other docs belongs to a refresh.
- AS6. **A form that is only reported does not count as written.** An owner consolidation, or a check that needs product code or new tooling, leaves the learning updated as today with the reason reported.
- AS7. **A rule this skill creates may carry an `evidence` list** naming the pull request or commit that solved the repeat when one is reachable from the tree, and omits it otherwise. Another lane is defining that field; unknown frontmatter is ignored today.
- AS8. **Refresh reports and does not apply.** In an unattended refresh the proposal sits under Recommended; in an attended one it sits in the canonical doc's entry.

### Risks & Dependencies

- **A learning deleted too eagerly.** The deletion conditions in AS5 fail toward cutting down, and KTD4 pins that removal follows validation. AE1 and AE2 are the live check.
- **The `evidence` field's final shape belongs to another lane.** AS7 keeps this lane's use to an optional list, so a later shape change touches one sentence.
- **Report lines are read by callers.** The terminal signals stay as they are and new lines are added, not renamed (R9).
- **The eval bills a host CLI and can take twenty minutes a cell.** It runs once, on the two rows only.

---

## Implementation Units

### U1. Capture holds a returning lesson in a stronger form

- **Goal:** A Full capture that finds High overlap with a pre-existing learning writes the stronger form, then deletes or cuts down the learning, and reports the move.
- **Requirements:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10; KTD1, KTD2, KTD3; AS1-AS7.
- **Dependencies:** none.
- **Files:**
  - `skills/ce-compound/references/form.md`
  - `skills/ce-compound/references/assembly.md`
  - `skills/ce-compound/references/report.md`
  - `skills/ce-compound/references/lightweight.md`
  - `skills/ce-compound/references/modes.md` (receives the relocated sentence, see KTD3)
  - `skills/ce-compound/SKILL.md`
  - `tests/skills/ce-packs-contract.test.ts`
  - `tests/skills/ce-compound-headless-depth.test.ts`
- **Approach:**
  1. In `form.md`, state when a lesson has come back (R1, AS1) beside the existing `pack_overlap` read, and state the forms it may rest in (R3, R4, AS2, AS3, AS6). Reuse the check form's proof and the standards bar as written; the existing learning is the solution record the bar asks for. Reconcile the paragraph that skips assembly's write and validation steps when no learning remains: a returning lesson's pack rule and the removal of its learning still pass through assembly.
  2. In `assembly.md`, split the High row: the lesson moved up this run, or it did not. State the removal conditions once (R5, R6, R7, AS4, AS5). In the destination step, say a returning lesson's pack rule uses the same path and rule shape as the interactive offer and is not an offer.
  3. In `report.md`, add the moved line to the unattended Full report and the attended alternate block, and the paste-ready rule text for a pack from elsewhere (R8, R4). Keep `Documentation complete` last.
  4. In `lightweight.md`, add that a repeat is not moved up there and is left for refresh (R10).
  5. In `SKILL.md`, restate the Write boundary so it permits the unattended pack-rule write and the removal, within KTD3.
  6. Add the pins KTD4 names.
- **Patterns to follow:** the Pack-covered paragraph in `form.md` for reading `related.json` before writing; the writability test in `assembly.md` step 4; the token-level pins in `tests/skills/ce-packs-contract.test.ts`.
- **Test scenarios:**
  - `form.md` gates an unattended pack write on a path source inside the repository, and sends any other pack to a proposal in the report.
  - `form.md` reads the repeat from `related.json` and names no new search.
  - `assembly.md` removes or cuts down the learning only after the stronger form is validated, and still updates the doc when none was written.
  - `lightweight.md` leaves a repeat for refresh.
  - `SKILL.md` keeps the two consented pack writes the existing test pins and stays inside the byte budget.
  - The existing pins for the interactive-only destination offer still pass unchanged.
- **Verification:** the two contract suites pass, `bun run test:skill-guards` passes, and the `SKILL.md` byte count as the budget test computes it is at or under 8,000.

### U2. Refresh proposes the move for a lesson recorded more than once

- **Goal:** A refresh that finds learnings recording the same lesson reports the lesson as a candidate to move up a form.
- **Requirements:** R11; KTD1; AS8.
- **Dependencies:** U1 (the form order it points at).
- **Files:**
  - `skills/ce-compound/references/refresh/worth-audit.md`
  - `skills/ce-compound/references/refresh/report.md`
  - `tests/skills/ce-compound-headless-depth.test.ts`
- **Approach:** Add the condition to the worth audit, which already holds "a lesson should live in one place, in the strongest form that holds it". Consolidation proceeds as `classify.md` decides. The report names the form that fits and the docs it would replace. Add the item to the list of what belongs under Recommended. Leave the summary block's counters as they are.
- **Patterns to follow:** the "checks a doc's rule could become" item in `refresh/report.md`; the Standards section of `worth-audit.md` for what a refresh may and may not write.
- **Test scenarios:**
  - `worth-audit.md` states the candidate condition and that a refresh applies none of it.
  - `refresh/report.md` lists the proposal among the Recommended items.
  - The parity tests for the `ce-standards-bar` and `ce-durable-bar` blocks still pass, since neither block is edited.
- **Verification:** `tests/durable-bar-parity.test.ts`, `tests/compound-support-files.test.ts`, and the contract suite pass.

### U3. Eval pack for the repeat and the first-time control

- **Goal:** Two catalog rows and one fixture show the behavior in a fresh agent, and one run is recorded.
- **Requirements:** R12; KTD5.
- **Dependencies:** U1.
- **Files:**
  - `tests/skill-eval-cell/fixtures/compound-forms-repeat/` (new, derived from `compound-forms`)
  - `tests/skill-eval-cell/catalog.ts`
  - `tests/skill-eval-cell/catalog.test.ts`
  - `tests/skill-eval-cell/packs/ce-compound-repeat.md` (new)
  - `tests/skill-eval-cell/scenarios.md`
- **Approach:** The fixture's learning restates only the retry rule, is committed by the cell's seed commit, and is cited by no other file, so AS5's deletion conditions hold. The repeat row grades that the standards file gained the rule, that the learning is gone or cut down (no file in its directory still has a Solution section), and that the report names the move. The control row grades that a new learning exists and the existing learning and standards file are untouched. The pack page states the contract, the rows, the command, and the recorded result with the host named and no model named.
- **Execution note:** run the two rows once after U1 is in the working tree. The repeat row also runs against the pre-change skill, so the recorded result shows the change caused the move; the control row runs against the working tree only. As built: both rows are `post_only`, because a baseline must be a commit reachable from `main`, so the pre-change run went through the cell driver at the commit before the change and was read by hand. If the host cannot run (sign-in, limits), record the host and the exact reason and do not retry.
- **Test scenarios:**
  - Covers AE1. The repeat row's grade fails on a workspace where the learning file still exists.
  - Covers AE2. The control row's grade fails on a workspace where the existing learning is missing.
  - `tests/skill-eval-cell/catalog.test.ts` passes with the new rows, including its inventory and grade-shape checks.
- **Verification:** the catalog test passes, and the pack page carries either a result per row or the blocker.

### U4. Guides describe the new behavior

- **Goal:** The user-facing pages say what happens when a lesson comes back.
- **Requirements:** R3, R4, R6, R10, R11.
- **Dependencies:** U1, U2.
- **Files:**
  - `docs/guides/ce-compound.md`
  - `docs/guides/packs.md`
- **Approach:** Update the overlap bullets and the lightweight and refresh passages in the `ce-compound` guide, and the section on growing packs from learnings in the packs guide. State behavior only; the references own the conditions.
- **Test scenarios:** Test expectation: none -- documentation pages with no behavior of their own.
- **Verification:** each page's statements match the references edited in U1 and U2.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Contract pins | `bun run test tests/skills/ce-packs-contract.test.ts tests/skills/ce-compound-headless-depth.test.ts` | U1, U2 |
| Skill guards and byte budget | `bun run test:skill-guards` | U1, U2 |
| Block parity and support files | `bun run test tests/durable-bar-parity.test.ts tests/compound-support-files.test.ts` | U2 |
| Eval catalog | `bun run test tests/skill-eval-cell/catalog.test.ts` | U3 |
| Types | `bun run typecheck` | U1, U3 |
| Fresh-agent eval | `bun run test:skill-eval-pack` for the two new row ids, one run each on the working tree, plus one `bun run test:skill-eval-cell` run of the repeat row's task at the commit before the change | U3 |

The full suite and the `--changed-since` selection are run once by the maintainer on the combined lanes, not here.

## Definition of Done

- Every R-ID is met by the references named in KTD1, and each acceptance example reads true against them.
- No fenced file is changed, and `packs-resolve.py` is byte-identical to the base.
- `skills/ce-compound/SKILL.md` is within the 8,000-byte budget.
- Every check in the Verification Contract ran and its exit status is reported; the eval ran once or its blocker is stated.
- No committed file names a model or copies text, numbers, names, or examples from the private background material.
- No abandoned attempt remains in the diff.
