---
title: ce-optimize Gain Beats Run-to-Run Spread - Plan
type: fix
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# ce-optimize Gain Beats Run-to-Run Spread - Plan

## Goal Capsule

- **Objective:** A person or calling skill that receives a `ce-optimize` result can tell a real improvement from run-to-run luck, and knows who vouched for it: a measurement, a judge checked against the person's own scores, or a judge nobody checked.
- **Means:** Phase 1 measures the unchanged baseline against itself, the decide script refuses a keep inside that spread, and every report carries the evidence (KTD1, KTD2).
- **Authority:** this plan's R-IDs govern behavior; KTDs govern mechanism; `docs/solutions/skill-design/portable-agent-skill-authoring.md` governs skill prose shape.
- **Execution profile:** one change set, committed locally on `afg/beat-luck`. No push and no PR (the checkout has no remote).
- **Stop conditions:** stop if a requirement cannot be met without editing a fenced file (Scope Boundaries), or without taking `skills/ce-optimize/SKILL.md` past 8,000 bytes.
- **Who finishes:** `lfg` implements, reviews, and commits; the maintainer combines the branch with the other lanes and runs the publishing checks.

---

## Product Contract

### Summary

`ce-optimize` measures the unchanged baseline against itself in Phase 1 and records how far identical runs differ. A candidate is kept only when its gain is larger than that spread. Targets whose score is not reproducible are measured three times per version and compared in pairs by default. The approval gate, the wrap-up, and the result returned to a calling skill say what the spread was, how many runs a gain rests on, and who confirmed it. AFG's `climb` motion ships only a gain that cleared the spread.

### Problem Frame

A spec that does not set `measurement.stability` runs each version once and trusts the number. For a judge score, or a harness that returns a different number each time for the same code, one run cannot separate a gain from luck: a copy of the current version can win a single comparison by chance, and once kept it stays. The configured threshold does not help when it is smaller than the real run-to-run difference, and nothing measures that difference today. The reports also describe a judge-confirmed gain and a measured gain in the same words, although only one of them says anything the person has checked.

### Requirements

**Measuring the spread**

- R1. Phase 1 measures the unchanged baseline at least twice and records, for every required objective, the spread between those identical runs.
- R2. When the spec leaves `measurement.stability.mode` unset, the protocol in force is three runs per version with the paired comparison if the primary is a judge score or any required objective differed between identical baseline runs. Otherwise it is one run per version with the comparison the spec already had.
- R3. A spec that sets `measurement.stability.mode` runs the mode, counts, and comparison it declares. Nothing it sets is overridden.
- R4. Each run of a repeated version is a fresh measurement. A judge score cached from an earlier run of the same version is not reused for a later run of it.

**Deciding**

- R5. A keep requires the gain on an improved required objective to exceed that objective's recorded spread. A gain at or inside the spread is inconclusive and is never kept. This holds under every stability mode once a spread is recorded.
- R6. Under a repeat protocol, a candidate is not kept on fewer runs than the protocol's count.
- R7. A decision made with no recorded spread (a log or payload from before this change) is unchanged.

**Telling the person**

- R8. Before any experiment runs, the approval gate states the measured spread per required objective, how many runs it rests on, the smallest gain this setup can see, and the protocol in force. In `mode:return-to-caller` the same facts are recorded as the approval evidence.
- R9. The wrap-up and the `mode:return-to-caller` result state, for the winning change: whether its gain cleared the measured spread, how many runs each side rests on, and who confirmed it. A gain that only a judge with no label check confirmed is reported as confirmed only by an unvalidated judge, in those words.
- R10. `confirmed_gain` in the returned result is true only when the gain also cleared the measured spread.

**AFG**

- R11. `climb` ships a `complete` return only when its gain cleared the measured spread. A gain that rests on one unrepeated judged run is recorded as `idea:<slug>` with what was learned, and is not shipped.

### Acceptance Examples

- AE1. **Covers R1, R2.** Given a hard primary and no `stability` block, when two baseline runs return identical values for every required objective, then the spread is recorded as zero and each experiment is measured once.
- AE2. **Covers R1, R2.** Given a hard primary and no `stability` block, when two baseline runs differ, then a third baseline run is taken and experiments are measured three times and compared in pairs.
- AE3. **Covers R2.** Given a judge primary and no `stability` block, then the baseline is scored three times fresh and experiments follow the same protocol, whatever the three baseline scores were.
- AE4. **Covers R3, R5.** Given a spec that sets `mode: stable` and a baseline whose two runs differ by 0.4, when a candidate gains 0.3 against a configured threshold of 0.1, then the candidate is measured once as the spec says and the decision is inconclusive.
- AE5. **Covers R9.** Given a judge primary whose label check was declined, when the run keeps a change, then the wrap-up says the gain was confirmed only by an unvalidated judge.
- AE6. **Covers R7.** Given a decide payload with no spread record, then the decision equals today's decision for the same payload.

### Key Decisions

- **Non-reproducible targets default to three runs and the paired comparison** (session-settled: user-directed — chosen over keeping `stable` as the default for those targets: a single run cannot tell a gain from run-to-run luck). Governs R1, R2.
- **A gain inside the measured spread is never kept** (session-settled: user-directed — chosen over keeping on the configured threshold alone: a threshold smaller than the measured spread crowns noise). Governs R5.
- **A reproducible hard metric keeps the single-run path** (session-settled: user-directed — chosen over forcing repeats on every target: repeats cost measurement time a reproducible metric does not need). Governs R2.
- **Explicit `stability` settings are honored as written** (session-settled: user-directed — chosen over migrating or overriding them: existing specs must keep working). Governs R3, R7.
- **Other lanes' files stay untouched** (session-settled: user-directed — chosen over wider AFG edits: parallel lanes own those files). Governs R11 and Scope Boundaries.
- **The work ends as local commits** (session-settled: user-directed — chosen over the normal PR flow: the maintainer combines five lanes himself). Governs the Goal Capsule's execution profile.

### Scope Boundaries

- In `skills/afg/references/motions.md`, only the three bullets under `## climb` that read the `ce-optimize` return change. Nothing else under `skills/afg/`, nothing under `skills/ce-setup/`, and no pack resolver script.
- `mode:return-to-caller` keeps returning `blocked` for a judge primary.
- No background material from outside this repository is copied in: no text, figures, names, or examples.

Considered and not built:

- **Re-measuring the current best beside every candidate.** The spread is measured once in Phase 1 and assumed to hold for the run. Evidence that would change this: a run whose harness noise drifts between Phase 1 and later experiments.
- **Confidence intervals or resampling statistics.** The range of identical runs is a floor a person can read and check by hand. Evidence that would change this: keeps that clear the range and still fail to reproduce.
- **A second judge, or judging pairs in both orders.** The existing label check is the evidence about whether a judge matches the person. Evidence that would change this: label checks that pass while judges still disagree with each other.
- **A separate spread measurement on the holdout set.** The selection spread stands in for it (KTD6).

### Sources

- `skills/ce-optimize/scripts/decide.mjs`: `compareObjective`, `comparisonDefaults`, `compareRequired`, `confirmHoldout`, `decide`, and the CLI at the bottom.
- `skills/ce-optimize/references/measurement.md` 1.2, 1.3, 1.7; `loop.md` 3.3 steps 1, 5, 6; `wrap-up.md` 4.2; `return-to-caller.md`.
- `skills/ce-optimize/references/optimize-spec-schema.yaml` `measurement.stability` and `validation_rules`; `experiment-log-schema.yaml` `baseline`, `harness_validation`, `comparisons`.
- `tests/skills/ce-optimize-decide.test.ts`: script behavior tests and the prose pin blocks ("schema and skill pins", "eval discipline pins").
- `tests/skill-eval-cell/catalog.ts`: the `ce-optimize/*` scenarios, for the behavioral eval.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Noise is detected from two identical runs, not declared.** A judge primary is always treated as non-reproducible. A hard primary is non-reproducible when any required objective's value differs between runs of the unchanged baseline, compared exactly as the harness reports them. The harness validation run in Phase 1 counts as one of the runs, so a reproducible target pays for at most one extra run.
- KTD2. **`decide.mjs` owns the spread, the protocol in force, the keep floor, and the evidence.** It gains a second invocation that takes the spec and the baseline snapshot and returns the spread record. Prose in the references reads the script's output and never re-derives a threshold.
- KTD3. **Spread is the largest minus the smallest value among identical runs, per required objective, in the metric's own units.** The smallest gain the setup can see is the larger of that spread and the configured comparison threshold expressed in the same units; a gain must exceed it.
- KTD4. **The spread record lives in the log at `baseline.spread` and reaches the script as the payload key `spread`.** The saved spec is never rewritten: the same spec plus the same record always yields the same protocol.
- KTD5. **The default changes only when `mode` is unset.** In that case an unset `repeat_count` reads as 3 and an unset `comparison.method` reads as `paired` on a non-reproducible target. A spec that sets `mode` keeps today's defaults for anything else it leaves unset, including `repeat_count: 5` (R3). The paired comparison cannot see any gain from a zero baseline, so the defaulted method is `absolute` when a required objective's baseline value is zero. The protocol is resolved once, stored in the spread record, and reused by every later decision, so it does not change when the reference moves off zero.
- KTD6. **The floor is keep-side only, and the holdout comparison uses the same spread.** A regression inside the spread still counts as it does today, so the change can only withhold keeps. The holdout set's own spread is not measured.
- KTD7. **The script names who confirmed a gain.** It reads the types of the objectives that improved and the log's `harness_validation.calibration`: `measurement` when no improved objective is a judge score, `judge_checked_against_user_labels` when the label check passed, `unvalidated_judge` otherwise.
- KTD8. **New return fields are additive.** `spread`, `smallest_visible_gain`, `cleared_spread`, `runs`, and `confirmed_by` join the existing JSON object; no existing field is renamed. `runs` is the number of measurement runs behind each side of the confirmation; the existing `samples` field keeps its meaning.

### Assumptions

- A spec that sets `mode: stable` on a target whose baseline runs differ still gets the two-run spread measurement and the keep floor (R5). The approval gate says each candidate is measured once and that gains inside the spread will be inconclusive, so the person can adjust the spec.
- Wall-clock metrics almost never return the same number twice, so an unset `mode` on a timing target lands on three runs and the paired comparison.
- A run resumed from a log with no `baseline.spread` keeps its recorded protocol. Its reports say the spread was not measured, and a returned result carries `cleared_spread: null` with `confirmed_gain: false`.
- Three fresh judge passes per version triple scoring cost for a judge primary with an unset `mode`. The existing cost cap and the approval gate's cost estimate carry that; no cap default changes.
- The field names in KTD4, KTD7, and KTD8 are this plan's choice; nothing external depends on them yet.
- R11's second sentence is read from the return as `confirmed_by` naming a judge together with `runs` of one. `mode:return-to-caller` returns `blocked` for a judge primary today, so that case cannot reach `climb` yet; the bullet is written so it already holds if that changes.

---

## Implementation Units

### U1. Spread, floor, protocol, and evidence in the decide script

- **Goal:** the script computes the spread record, resolves the protocol in force, withholds a keep inside the spread, and reports the evidence.
- **Requirements:** R1, R2, R3, R5, R6, R7, R9 (KTD1-KTD7).
- **Dependencies:** none.
- **Files:** modify `skills/ce-optimize/scripts/decide.mjs`; modify `tests/skills/ce-optimize-decide.test.ts`; modify `tests/untyped-modules.d.ts` (the type declarations for the script's exports and result shape).
- **Approach:**
  1. Add the spread invocation (KTD2): from the spec and a baseline snapshot with samples, return per-objective runs, spread, configured threshold, and smallest visible gain, plus whether the target is reproducible, the protocol in force with its source (spec or default), and how many baseline runs that protocol needs before the record is complete.
  2. Resolve the protocol in one place (KTD5) and use it both for the spread record and inside `decide`.
  3. Apply the floor (KTD6) where a verdict becomes `improved`, for the selection pair and the holdout pair, and return `spread` and `cleared_spread` on each objective comparison.
  4. Under a repeat protocol with a recorded spread, answer a would-be keep on too few candidate runs with `promising` and a request for more runs (R6).
  5. Return an `evidence` object on every decision: whether a spread was recorded, whether the gain cleared it, candidate and reference run counts, and `confirmed_by` (KTD7).
  6. Added after code review: compare the gain and the spread with float residue removed from both, so a gain equal to the spread is never kept (R5); and answer a spread record that is not complete with `error` and its reason, because such a record holds no spread for some required objective. A payload with no record is still R7.
- **Execution note:** write the failing tests for AE4 and AE6 first; AE6 guards every existing test in the file.
- **Patterns to follow:** `comparisonDefaults` and `normalizeSpec` for reading nested and flattened specs; the ladder block in `decide` for `promising` plus `next_measurement`; the CLI probe at the bottom of the file.
- **Test scenarios:**
  - Spread record, reproducible: hard primary, baseline samples `[10, 10]`, no stability block -> spread 0, reproducible true, protocol `stable`, complete.
  - Spread record, non-reproducible: baseline samples `[10, 10.4]`, no stability block -> spread 0.4, protocol `repeat` with count 3 and method `paired`, source default, not complete until a third run.
  - Spread record, judge primary with identical samples `[3.4, 3.4, 3.4]` -> protocol still `repeat`/3/`paired`.
  - Spread record, explicit `mode: stable` with differing samples -> protocol `stable`, source spec, spread reported.
  - Spread record, explicit `mode: repeat` with no `repeat_count` -> count 5.
  - Spread record with one baseline run -> spread null, not complete.
  - Spread record, non-reproducible with a zero baseline value and no stability block -> method `absolute`, and a later decision whose reference is non-zero still uses the recorded method.
  - Smallest visible gain is the larger of spread and threshold, for an absolute and for a relative comparison.
  - Covers AE4. Explicit `stable`, spread 0.4, threshold 0.1, gain 0.3 -> `inconclusive`, `cleared_spread` false, reason names the spread.
  - Same payload with gain 0.5 -> `keep`, `cleared_spread` true.
  - A gain exactly equal to the spread -> `inconclusive`.
  - Covers AE6. A payload with no `spread` key decides exactly as before for a judge primary and a hard primary.
  - A regression inside the spread is still a `revert` (KTD6).
  - Default protocol in `decide`: no stability block, spread record marked non-reproducible, three paired samples each side with every pair clearing the spread -> `keep`.
  - Same protocol with one candidate run -> `promising` with a request for more runs, not `keep`.
  - A holdout pair whose gain is inside the spread withholds the keep.
  - `confirmed_by`: hard primary -> `measurement`; judge primary with `harness_validation.calibration: passed` -> `judge_checked_against_user_labels`; judge primary with `not_run` or `waived` or no record -> `unvalidated_judge`.
  - Evidence on a legacy payload: `cleared_spread` null.
  - CLI: the spread invocation prints the record for a file path.
- **Verification:** the new scenarios pass and every pre-existing test in the file still passes unmodified.

### U2. Spec schema, examples, and log schema

- **Goal:** the schemas and examples describe the new default, the spread record, and the evidence.
- **Requirements:** R1, R2, R3, R9 (KTD4, KTD5, KTD7).
- **Dependencies:** U1 (field names).
- **Files:** modify `skills/ce-optimize/references/optimize-spec-schema.yaml`, `skills/ce-optimize/references/experiment-log-schema.yaml`, `skills/ce-optimize/references/example-hard-spec.yaml`, `skills/ce-optimize/references/example-judge-spec.yaml`, `skills/ce-optimize/references/example-text-target-spec.yaml`, `skills/ce-optimize/references/example-expensive-benchmark-spec.yaml`; modify `tests/skills/ce-optimize-decide.test.ts` (pin blocks).
- **Approach:**
  1. Spec schema: `stability.mode` has no fixed default; describe what an unset mode resolves to (R2) and that a set mode is honored (R3). State the two `repeat_count` defaults (KTD5). Add validation rules for R2, R3, and R5.
  2. Log schema: add `baseline.spread` (KTD4), `spread` and `cleared_spread` on per-objective results, and an `evidence` object on experiment entries and `comparisons` records.
  3. Examples: the hard and judge templates leave `mode` unset and say in a comment what Phase 1 will choose; the text-target and expensive-benchmark templates keep their explicit blocks with a comment that explicit settings are honored and the spread is still recorded.
- **Patterns to follow:** existing `description:` strings and `validation_rules` sentences in both schemas.
- **Test scenarios:**
  - Pin: the spec schema states the unset-mode rule and the keep-floor rule.
  - Pin: the log schema carries `spread:` under `baseline` and the `confirmed_by` values.
  - Existing example pins (`mode: ladder`, `method: relative`, `confirmation_seed:`) still pass.
- **Verification:** pins pass; every example still satisfies the schema's `validation_rules` by reading.

### U3. References, user guide, and return contract

- **Goal:** an agent following the references measures the spread, uses the protocol the script reports, tells the person at approval, and reports the evidence at wrap-up and on return.
- **Requirements:** R1, R2, R4, R8, R9, R10.
- **Dependencies:** U1, U2.
- **Files:** modify `skills/ce-optimize/references/measurement.md`, `loop.md`, `wrap-up.md`, `return-to-caller.md`, `spec.md`, `text-targets.md`, `usage-guide.md` if it states the old default; modify `docs/guides/ce-optimize.md`; modify `tests/skills/ce-optimize-decide.test.ts` (pin blocks). `skills/ce-optimize/SKILL.md` changes only if the edit fits the byte budget; the references already own these phases.
- **Approach:**
  1. Invoke the repo-local `ce-skill-work` skill before editing.
  2. `measurement.md` 1.3: state the baseline's two jobs (the value comparisons score against, and the spread), the condition for being done (the script reports the record complete), and R4 for judge primaries. Record the script's output at CP-1.
  3. `measurement.md` 1.7: add R8 to what the gate presents, in everyday words, including the case in the first assumption.
  4. `loop.md`: the per-experiment protocol is the one recorded in `baseline.spread`; the decide payload carries the spread record and `harness_validation`; a repeated run of one version does not read the judge cache (R4); the holdout pair is measured under the same protocol.
  5. `wrap-up.md` 4.2: the original-to-final pairing goes through the script with the spread record, and the Evidence quality item states R9.
  6. `return-to-caller.md`: the approval stand-in condition reads from the spread record (R8); the result gains the KTD8 fields; `confirmed_gain` follows R10.
  7. `spec.md`, `text-targets.md`, `docs/guides/ce-optimize.md`: replace any statement of the old default with the new one and say why repeats matter for a judged target.
- **Patterns to follow:** conditions over procedures; the existing "Evidence quality line" paragraph in `measurement.md` for writing to a person who does not know the vocabulary.
- **Test scenarios:**
  - Pin: `measurement.md` names the spread record and the smallest gain at the approval gate.
  - Pin: `wrap-up.md` and `return-to-caller.md` carry `unvalidated judge` / `confirmed_by` and `cleared_spread`.
  - Pin: `loop.md` states that a repeated run does not read the judge cache.
  - Existing pins in "schema and skill pins" and "eval discipline pins" still pass; the em-dash check passes.
- **Verification:** `bun run test:skill-guards` passes; `skills/ce-optimize/SKILL.md` stays under 8,000 bytes.

### U4. AFG `climb` reads the new evidence

- **Goal:** `climb` ships only a gain that cleared the spread.
- **Requirements:** R11.
- **Dependencies:** U3 (return field names).
- **Files:** modify `skills/afg/references/motions.md` (the three `ce-optimize` return bullets under `## climb` only).
- **Approach:** the first bullet requires `confirmed_gain` and `cleared_spread` both true before shipping; the second covers every other `complete` return, naming a gain inside the spread and a gain resting on one unrepeated judged run; the third (`blocked`) keeps its meaning.
- **Test scenarios:** Test expectation: none -- three prose bullets with no script; `tests/skills/afg-work.test.ts` and the skill guards must stay green.
- **Verification:** the diff to `motions.md` touches only those three lines.

### U5. Behavioral eval

- **Goal:** evidence that a fresh agent reading the edited skill states the spread and smallest gain at approval.
- **Requirements:** R8.
- **Dependencies:** U3.
- **Files:** modify `tests/skill-eval-cell/catalog.ts` and `tests/skill-eval-cell/catalog.test.ts` only as far as one new `ce-optimize` scenario requires.
- **Approach:** follow `ce-skill-work`'s evaluate reference for the smallest scenario that would fail on the pre-change skill: an approval message for a judge run whose three baseline scores differ. Run it once on each host CLI available; report hosts that could not run and why.
- **Test scenarios:** Test expectation: none beyond the catalog's own tests accepting the new entry.
- **Verification:** the eval result, or the exact reason it could not run, is in the final report.

---

## Verification Contract

| Check | Command | When |
|---|---|---|
| Script behavior and prose pins | `bun run test tests/skills/ce-optimize-decide.test.ts` | after U1, U2, U3 |
| AFG contract tests | `bun run test tests/skills/afg-work.test.ts` | after U4 |
| Eval catalog tests | `bun run test tests/skill-eval-cell/catalog.test.ts` | after U5 |
| Skill guards | `bun run test:skill-guards` | after any `skills/**` edit |
| Types | `bun run typecheck` | before the final commit |
| Release metadata | `bun run release:validate` | before the final commit |
| Behavioral eval | `bun run test:skill-eval-cell` for the U5 scenario | once, after U3 |

The full suite and `bun run test --changed-since=<base SHA>` are not run in this lane; the maintainer runs that publishing check once on the combined lanes.

## Definition of Done

- U1-U5 are committed on `afg/beat-luck` with conventional titles scoped to `ce-optimize` or `afg`, and no model named anywhere.
- Every check in the Verification Contract ran, and its real exit status is reported.
- AE1-AE6 hold: AE4 and AE6 by test, the others by test of the spread record plus the reference text.
- `skills/ce-optimize/SKILL.md` is under 8,000 bytes, and `motions.md` differs only in the three `climb` bullets.
- No abandoned or experimental code or prose remains in the diff.
