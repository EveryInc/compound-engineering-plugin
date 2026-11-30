---
title: "Brainstorm Candidate Readings - Plan"
type: fix
date: 2026-11-30
topic: brainstorm-candidate-readings
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Brainstorm Candidate Readings - Plan

## Goal Capsule

- **Objective:** When a user brings `ce-brainstorm` a request that could mean more than one distinct problem, the questions, approaches, and requirements they get back are about the problem they meant, and they can see which reading was chosen and why before effort is spent on it.
- **Means:** a second condition inside the Phase 0.3 coherent-work gate in `skills/ce-brainstorm/references/phase-0.md` (KTD1), plus three A/B eval rows (KTD3).
- **Authority:** this plan > the repo's skill-authoring standard and active instructions (conditions not procedures, Codex 8,000-byte SKILL.md budget) > implementer judgment.
- **Execution profile:** one PR. Prose edit in one reference and one table cell of SKILL.md; one fixture and three catalog rows; a pack doc recording results.
- **Stop conditions:** stop if SKILL.md cannot carry its pointer under 8,000 bytes, or if the post arm fails the clear-request row (the condition over-fires).
- **Tail ownership:** `lfg` run owns branch, commit, and PR.

---

## Product Contract

### Summary

Before deep work, a brainstorm whose request fits more than one distinct problem names the two or three likeliest readings, each with the sign that sets it apart, and proceeds on the likeliest with a stated reason. It asks the user to choose only when someone is present to answer and nothing favors one reading. With nobody present it proceeds and records the choice. Clear requests and Lightweight work are untouched.

### Problem Frame

Phase 0 classifies domain, tier, and whether the request bundles several wanted outcomes (the coherent-work gate), but nothing checks whether the request could mean several different problems of which only one is meant. "Search is bad" can be speed, ranking, or findability; each produces different questions, approaches, and requirements. The skill commits to the first reading it forms and can spend the whole run on the wrong one. The only nearby rule ("If the scope is unclear, ask one targeted question") concerns tier size and defaults to a question, which stalls a run with nobody present.

### Requirements

- R1. When a request, read against what the light scan found, fits more than one distinct problem whose answers would lead to different questions, approaches, and requirements, the brainstorm names the two or three likeliest readings, each with the sign that tells it apart, before Phase 1.
- R2. It then proceeds on the likeliest reading and says why.
- R3. It asks the user to choose instead only when a user is present to answer and nothing in the request or the repo favors one reading.
- R4. With no user present it never asks; it proceeds and records the chosen reading and the set-aside ones as an assumption in its result.
- R5. A request with one plausible reading, and Lightweight work, skip this entirely.
- R6. Several outcomes that are all wanted stay with the coherent-work gate; this condition covers alternatives where only one is meant.

### Scope Boundaries

- No new phase, task-list entry, or menu.
- The non-software route (`universal-brainstorming.md`) is out of scope.

---

## Planning Contract

### Key Technical Decisions

- KTD1. Carry the condition inside the existing coherent-work gate, which already runs before Phase 1 and which the first eval showed agents already used for ambiguous requests (asking which area to own, even with no user present). The gate now checks both shapes; readings proceed on the likeliest, and the gate's area question no longer fires with no user present. An earlier draft placed a separate paragraph at the top of Phase 0.3; a fresh reader and the first eval showed it competed with the gate, so it was folded in. The tier-unclear question is narrowed to the size of the work. (session-settled: user-directed — chosen over a standalone phase or procedure: conditions inside the existing flow do not drift)
- KTD2. Default is proceed-and-say-why; ask only with a present user and no evidence favoring a reading; headless proceeds and records as an assumption. (session-settled: user-directed — chosen over always asking the user to pick: asking on every fork stalls runs and over-questions)
- KTD3. Eval through catalog rows in `tests/skill-eval-cell/catalog.ts` with `baseline_ref` set to `bea80fcea450cae35de947d0e35494c80a62d81d` (main before this change) and `declared` grading (`READINGS`, `PROCEEDED`, `ASKED`), plus a pack doc in `tests/skill-eval-cell/packs/` recording hosts and results. Rows: ambiguous with a user present, clear request, ambiguous with nobody present.
- KTD4. The SKILL.md Execution Flow row for Phase 0.1-0.4 names the new check in the gate's description, so the always-loaded body points to it (7,771 of 8,000 bytes).
- KTD5. No mention of any outside project or person as inspiration anywhere. (session-settled: user-directed — chosen over attribution: the change stands on its own evidence)

### Assumptions

- A `declared` trailer (`READINGS: yes|no`, `ASKED: yes|no`) primes the agent somewhat; transcripts are also read by hand to confirm the behavior shows in the user-facing reply, not only the trailer.

---

## Implementation Units

### U1. Candidate-readings condition

- **Goal:** R1-R6 in skill prose.
- **Files:** `skills/ce-brainstorm/references/phase-0.md`, `skills/ce-brainstorm/SKILL.md`.
- **Approach:** extend the coherent-work gate per KTD1/KTD2; narrow the tier-unclear sentence to size; name the check in the SKILL.md table cell.
- **Test scenarios:** covered by U2 rows; `bun run test:skill-guards` for budget and conventions.
- **Verification:** guards pass; SKILL.md under 8,000 bytes.

### U2. Eval rows and pack

- **Goal:** before/after evidence on Claude and Codex.
- **Files:** `tests/skill-eval-cell/fixtures/brainstorm-search-readings/`, `tests/skill-eval-cell/catalog.ts`, `tests/skill-eval-cell/packs/ce-brainstorm-readings.md`.
- **Approach:** a small shop fixture whose support notes point at three different search problems. Rows: `ce-brainstorm/ambiguous-names-readings` (user present; `READINGS: yes`), `ce-brainstorm/clear-request-no-readings` (add a clear button to the search box; `READINGS: no`), `ce-brainstorm/headless-ambiguous-proceeds` (nobody present; `READINGS: yes`, `ASKED: no`). All read-only, stop before writing.
- **Test scenarios:** pre arm expected to miss READINGS on the ambiguous rows; post arm passes all three on both hosts.
- **Verification:** `bun run test:skill-eval-pack -- --id <row> --arm ab` per row and host; catalog tests pass.

---

## Verification Contract

- `bun run test:skill-guards`; `bun test tests/skill-eval-cell/catalog.test.ts`.
- Eval: each row `--arm ab` on Claude and Codex; results in the pack doc and PR body.
- Publishing: `bun run test --changed-since=<base>`, `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate`.

## Definition of Done

- U1 and U2 complete; post arm passes all rows on both hosts or the shortfall is reported; no abandoned-attempt code in the diff.
