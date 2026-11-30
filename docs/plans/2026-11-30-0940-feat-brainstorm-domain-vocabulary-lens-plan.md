---
title: Brainstorm Domain Vocabulary Lens - Plan
type: feat
date: 2026-11-30
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Brainstorm Domain Vocabulary Lens - Plan

## Goal Capsule

- **Objective:** A user who describes what they want to build in a domain whose vocabulary they lack leaves the brainstorm knowing the domain's established names for it, with a real working example of each that they can open. They can then ask an agent for the established solution by name.
- **Means:** an optional lens folded into `ce-brainstorm`'s Phase 1 grounding, keyed on a vocabulary gap visible in the request (KTD1, KTD2).
- **Authority:** this plan's R-IDs govern behavior; KTDs govern mechanism; the repo's skill-authoring standard (`docs/solutions/skill-design/portable-agent-skill-authoring.md`) governs prose shape.
- **Execution profile:** one PR; skill prose plus docs and an evaluator-owned eval pack.
- **Stop conditions:** stop if the lens cannot be wired without pushing `skills/ce-brainstorm/SKILL.md` over the 8,000-byte Codex budget, or if the before/after eval shows the lens firing on the no-fire control (U3 scenario 2).
- **Who finishes:** `lfg` implements, reviews, and opens the PR; the maintainer merges.

---

## Product Contract

### Summary

Add a domain vocabulary lens to `ce-brainstorm`. When the request shows the user building in a domain whose terms they do not use, the lens lists the domain's established terms for the thing being built, ranked by how much each would change what gets built. Each term comes with a plain meaning, the part of the request it names, a real project, paper, or system with a link the agent opened, and what the term lets the user ask an agent for. The lens also lists two or three adjacent fields that solved the same problem under other names. It runs only when the gap is visible, never on every brainstorm.

### Problem Frame

An agent answers what it is asked. A user who says "make the pattern resize to the customer's body" when the field calls that pattern grading and made-to-measure drafting gets a solution built from scratch. The user never learns that established techniques, libraries, and prior systems exist, or what to call them. `ce-brainstorm` has an unfamiliarity tripwire and a blindspot pass. Both fire only when the user says outright that they lack the knowledge. The blindspot pass maps decisions, not names, and it lets unchecked model knowledge through with an "Unverified" label. A vocabulary gap that shows in the request but goes unstated gets no help today.

### Requirements

**Trigger**

- R1. The lens fires when the request describes what is being built in everyday or roundabout words while the domain has established names for it that the request never uses. It judges the opening request only, on the software route.
- R2. The lens does not fire when the request or `CONCEPTS.md` already uses the domain's established terms, or when the request is a familiar, well-specified change in ground the project already covers. When the signal is ambiguous it does not fire.

**Output**

- R3. Terms are the domain's established names for what is being built, ranked by how much each would change what gets built. Each carries a plain meaning, the part of the request it names, what knowing the term lets the user ask an agent for, and, when R5 confirms one, a real project, paper, or system with its link.
- R4. Two or three adjacent fields that solved the same problem under other names follow the terms. Each says what carries over and where the analogy breaks.
- R5. Every cited link is opened in this run and confirmed to be the named thing. A citation that cannot be confirmed is cut, the named example and its link together, with no label. When no web tool is reachable, every citation is cut and the lens says once that its examples could not be checked.

**Flow and landing**

- R6. The lens is not a blocking offer. It is shown in the first reply, before any question. On a run with no user present it still runs. When the blindspot pass also fires, the lens comes first and the blindspot offer stays the only question. When the lens shows the work is larger than its tier, the tier may rise, never fall.
- R7. When `CONCEPTS.md` defines the concept under a project label, the lens shows both names, and written requirements use the project label. A term the user rejects as not what they mean is dropped. Confirmed links that shaped a requirement go in the Product Contract's Sources section.

### Key Decisions

- **Fold into `ce-brainstorm`, not `ce-ideate`.** The lens names what one chosen thing is called; `ce-ideate` ranks many possible things to build and writes no requirements, so R7 has nowhere to land there. `ce-brainstorm` already holds the trigger family (the unfamiliarity tripwire), the ranking rule ("order by how much the answer would change the product shape"), the `CONCEPTS.md` canonical-name rule, and a Sources section. The lens needs one reference file and two pointers. In `ce-ideate` it would need a new trigger, a new output block in the ideation artifact, and a new place for canonical names. Governs R1-R7.
- **Automatic, not offered.** The lens costs the user a short chat block, not a mode switch. A second blocking offer on the same opening would break the one-question-per-turn rule when the blindspot pass also fires. Governs R6.

### Scope Boundaries

- The blindspot pass's own trigger, offer, and its "Unverified" labeling of map items are unchanged. The cut rule in R5 governs lens citations only.
- No new skill, no new frontmatter description wording (`tests/skills/astra-description-triggers.test.ts` forbids naming these passes there), and no change to `handoff.md`'s return fields.
- `ce-ideate` is unchanged.
- Not built: the lens on the non-software route (`references/universal-brainstorming.md`). The gap exists there too, but this change is evaluated on software requests only. Evidence that would change this: a non-software eval showing the gap goes unserved.
- Not built: a separate research subagent for the lens. A one-rule "cite only what you opened this run" raised citation accuracy in `ce-ideate`, and a separate dossier agent added cost and no quality (`docs/solutions/skill-design/prefetched-evidence-dossiers-vs-read-and-cite-rule.md`). Evidence that would change this: lens citation accuracy below the ideate baseline in the eval.

### Sources

- `skills/ce-brainstorm/references/phase-0.md` (Unfamiliarity tripwire), `references/blindspot-pass.md` (ranking rule, "Unverified" label, headless degradation), `references/dialogue.md` (canonical names from `CONCEPTS.md`), `references/brainstorm-sections.md` (Sources section).
- `docs/solutions/skill-design/key-exclusions-on-the-deciding-property-not-an-echoed-word.md`: trigger wording keyed on the deciding property, not on phrases Codex will echo-match.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **One new reference, `skills/ce-brainstorm/references/domain-vocabulary.md`, owns the lens.** SKILL.md has about 250 bytes of headroom, and the lens content runs about 3 KB. The reference states the condition, the output, the citation rule, and how it meets the blindspot pass and `CONCEPTS.md`.
- KTD2. **Trigger lives in `phase-0.md` 0.3 as a vocabulary tripwire beside the unfamiliarity tripwire, and it places the lens in the first reply, whichever phase that reply comes from; `dialogue.md` 1.3 carries a pointer after the visual-probe paragraph.** Keying on the first reply, not a phase, keeps the lens on the Phase 0.2 already-clear path, which can skip 1.1 and 1.3. The pointer's placement keeps the visual-probe wording inside the first 3,000 characters that `tests/skills/ce-brainstorm-visual-probes.test.ts` inspects.
- KTD3. **SKILL.md changes at most one execution-table cell** to name the vocabulary tripwire beside the existing two, if bytes allow. No prose there is compressed to make room.
- KTD4. **The trigger is written as the deciding property with one example shape under it, and the no-fire clause comes last.** Echo-matched phrases like "I don't know" belong to the blindspot trigger, not this one.
- KTD5. **Validation is a hand-run, evaluator-owned pack, `tests/skill-eval-cell/packs/ce-brainstorm-domain-vocabulary.md`, run with `bun run test:skill-eval-cell`.** The pre arm uses `--ref origin/main` and the post arm uses the working tree, on Claude and Codex. Citation accuracy needs a grader that opens links, which the catalog's deterministic grades cannot do.

### Assumptions

- The pipeline run had no user to confirm scope; these were inferred. The lens has no opt-out flag; it is cheap and condition-gated. Lens output is not added to the return-to-caller fields; `lfg` gets it through Sources in the written artifact. The docs guide gets a short paragraph, not a new page.

---

## Implementation Units

### U1. Lens reference and wiring

- **Goal:** the lens exists and fires on its condition.
- **Requirements:** R1-R7.
- **Dependencies:** none.
- **Files:** create `skills/ce-brainstorm/references/domain-vocabulary.md`; modify `skills/ce-brainstorm/references/phase-0.md`, `skills/ce-brainstorm/references/dialogue.md`, possibly `skills/ce-brainstorm/SKILL.md` (KTD3); test `tests/skills/` existing ce-brainstorm contract tests via `bun run test:skill-guards`.
- **Approach:**
  1. Invoke `ce-skill-work` before editing.
  2. Write the reference per KTD1 and KTD4: the condition and its no-fire side (R1, R2), the output shape (R3, R4), the citation rule (R5), timing and blindspot interplay (R6), and landing (R7).
  3. Add the vocabulary tripwire to 0.3 per KTD2.
  4. Add the 1.3 pointer per KTD2, saying an earlier read of the reference does not count as running the lens.
  5. Open citations by loading the page itself; a search result that lists a page does not count (added after the eval showed Codex citing search results it never opened).
- **Patterns to follow:** the Unfamiliarity tripwire paragraph in `phase-0.md`, `blindspot-pass.md`'s Trigger and "Building the map" sections.
- **Test scenarios:** Test expectation: none for new unit tests -- the behavior is model-interpreted and is proved by U3; existing guards (`bun run test:skill-guards`, `tests/codex-skill-prompt-budget.test.ts`) must stay green.
- **Verification:** guards pass; SKILL.md stays under 8,000 bytes.

### U2. User guide

- **Goal:** users can find what the lens does.
- **Requirements:** R1-R6.
- **Dependencies:** U1.
- **Files:** modify `docs/guides/ce-brainstorm.md`.
- **Approach:** add a paragraph beside the blindspot paragraph and a line in the "when to use" list.
- **Test expectation:** none -- documentation.
- **Verification:** `bun run release:validate` passes.

### U3. Before/after eval pack and runs

- **Goal:** evidence that the lens fires where it should, stays silent where it should, and cites only real links.
- **Requirements:** R1-R5, R7.
- **Dependencies:** U1.
- **Files:** create `tests/skill-eval-cell/packs/ce-brainstorm-domain-vocabulary.md` and fixture directories under `tests/skill-eval-cell/fixtures/`.
- **Approach:** single-turn delegated cells (the user's answers given up front, "your call" to the rest, no handoff). Scenarios:
  1. Fire: a sewing-pattern app whose request says "resize the pattern to the customer's body" with no domain terms. The fixture's `CONCEPTS.md` names the saved measurements under a project label and never uses the domain's terms, to check R7.
  2. No-fire: the same fixture, with a Standard-tier request that already uses the domain's terms (grading, made-to-measure), so the trigger is judged and has to decline.
  Arms: `origin/main` vs working tree; hosts Claude and Codex; at least two trials per fire cell. Grade by opening every cited link.
- **Test scenarios:**
  - Fire, post arm: lens present, terms ranked with all four fields, 2-3 adjacent fields with carry-over and break, every link opens to the named thing.
  - Fire, pre arm: record what the current skill gives, as the baseline.
  - No-fire, both arms: no lens output.
  - Fire, post arm with `CONCEPTS.md`: the lens shows both names and requirements use the project label.
- **Verification:** results table in the pack and in the PR body, naming any host that did not run and why.

---

## Verification Contract

| Check | Command | When |
|---|---|---|
| Skill guards | `bun run test:skill-guards` | after U1 |
| Test suite | `bun run test --changed-since=<base SHA>` | before publishing |
| Types | `bun run typecheck` | before publishing |
| Release metadata | `bun run release:validate` | before publishing |
| Plugin schema | `bun run plugin:validate` | before publishing |
| Behavioral eval | `bun run test:skill-eval-cell` per U3 | after U1, before publishing |

## Definition of Done

- U1-U3 landed in one PR, with the eval results and the brainstorm-over-ideate rationale in the PR body.
- All checks in the Verification Contract pass.
- No mention of any outside project or person as inspiration anywhere in the change.
- No experimental or abandoned prose left in the diff.
