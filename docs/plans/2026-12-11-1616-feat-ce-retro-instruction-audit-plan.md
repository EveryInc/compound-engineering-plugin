---
title: ce-retro instruction-file audit - Plan
type: feat
date: 2026-12-11
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# ce-retro instruction-file audit - Plan

## Goal Capsule

- **Objective:** a user can ask `ce-retro` to audit the project's root instruction file and get, for each rule, what the sessions show about whether it mattered, plus approval-gated proposals to remove rules that did nothing or that a check already enforces. A `ce-compound` refresh that finds an instruction file contradicting a learning tells the user that `ce-retro` owns that fix.
- **Means:** a new on-demand reference in `ce-retro` that starts from the instruction file's rules and grades each against the sessions in scope and the repo's checks (KTD1, KTD2); a one-line owner pointer in `ce-compound`'s refresh report (KTD4).
- **Authority:** this plan, then the repo's `AGENTS.md` skill-authoring rules and `docs/solutions/skill-design/portable-agent-skill-authoring.md`.
- **Execution profile:** one PR. Skill prose plus guide/catalog docs; no product code.
- **Stop conditions:** a `SKILL.md` that cannot stay under 8,000 bytes without compressing prose (move a block to a reference instead); evidence that the audit would need a capability `ce-retro`'s scripts lack.
- **Who finishes:** `ce-work` implements; `lfg` reviews and opens the PR.

---

## Product Contract

### Summary

`ce-retro` reads agent sessions and finds friction. A rule in the instruction file that quietly does nothing never causes friction, so a sessions-first retro never finds it, and every future session keeps paying to read it. This adds a direction that starts from the instruction file: inventory its rules, and for each one ask the sessions in scope whether it mattered and ask the repo whether a check already enforces it.

### Problem Frame

Always-loaded instruction text is paid for on every turn. `ce-retro` already treats "delete an instruction that did nothing, or a rule a check now covers" as the cheapest fix, but it only reaches an instruction when friction points at it. Rules that are followed without effort, never needed, or duplicated by a test are invisible to it. Session evidence can show whether a rule mattered: an agent followed it, needed it, or was corrected toward it, or it caused friction.

Separately, `ce-compound`'s refresh finds instruction files that contradict a learning and reports them without editing (it often runs unattended on one problem's evidence). The report does not say who should fix the file, so the item tends to sit.

### Requirements

**Audit scope**
- R1. A user can name an instruction audit in their own words (for example "audit the instruction file", "which AGENTS.md rules do nothing"). The audit targets the project's root instruction file (following an include or symlink to the substantive file), or the instruction file or rule the user names.
- R2. When the user asks for an audit without naming sessions, the run reads this repo's recent sessions across harnesses (about the last 30 days) and says so in its opening notice; a named session scope still wins. A single session is too thin to show that a rule never mattered.
- R3. The audit inventories the file's rules (each instruction, prohibition, or pointer an agent is expected to act on), numbered with their location.

**Evidence per rule**
- R4. For each rule, the run gathers from the sessions in scope: sessions where the agent followed it, needed it (would have gone wrong without it, or was corrected toward it), where it caused friction, and where the work entered the rule's area at all.
- R5. For each rule, the run checks whether a test, lint rule, hook, or CI step already enforces the same condition, by reading the check, not by matching names.
- R6. Each rule gets one verdict: mattered; enforced by a check (named); contradicted by the current tree (a path, command, or fact it states is wrong); no evidence it mattered although sessions worked in its area; or not gradable (no session in scope reached its area, or it was added after most sessions in scope).

**Proposals**
- R7. Proposals are: remove a rule a check already enforces; remove a rule with no evidence it mattered although sessions worked in its area; encode a rule as a check and then remove it when it has a fixed shape a tool can detect; correct or remove a rule the current tree contradicts.
- R8. Not-gradable rules and rules that guard a rare action with consequences beyond the session (lost data, an exposed secret, a published or force-pushed change) are listed in coverage and never proposed for removal on absence of evidence.
- R9. Every proposal goes through `ce-retro`'s existing bar, account, per-item approval, verification, one commit per item, and ledger. Proposing nothing is a complete result.
- R10. Session evidence is the method; the audit runs no new task runs to test rules.

**ce-compound pointer**
- R11. `ce-compound`'s refresh keeps its rule that it never edits a skill, runbook, or instruction file. Where its report recommends fixing a guidance file a learning contradicts, it names `ce-retro` as the owner (ask it to audit that file) as a recommendation, without invoking it.

### Scope Boundaries

- No new skill and no change to `ce-compound`'s no-edit boundary.
- Subdirectory instruction files, coding standards, and review docs are out of scope unless the user names one.
- The open friction sweep is unchanged; an audit run looks for rule evidence instead of the open sweep unless the user asked for both.
- No change to `retro-state.py`; the existing `sessions`, `extract`, and ledger subcommands suffice.

### Sources

- `skills/ce-retro/references/placement-and-routing.md` (cheapest-fix order: removal first, "a rule a check now covers").
- `skills/ce-compound/references/refresh/overview.md`, `classify.md`, `report.md` (contradicted guidance is reported, never edited).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Home is `ce-retro`, as a scope inside the existing run** (session-settled: user-directed — chosen over a home in `ce-compound` or a new standalone skill: `ce-retro` already owns session evidence, instruction-file fix types, and approval-gated edits). The audit replaces only what step 3 looks for; steps 2, 4, 5, and 6 run as today.
- KTD2. **Session evidence plus existing checks is the method** (session-settled: user-directed — chosen over running new controlled task runs to test each rule: session evidence already shows whether a rule mattered and adds no runs). Miners receive the numbered rule list and report per-rule evidence alongside their usual items.
- KTD3. **Existing bar and per-item approval; nothing is a valid result** (session-settled: user-directed — chosen over auto-removal or a findings quota: deleting instructions is consequential and silence is a valid outcome). The audit reference states how the bar reads for a rule: the cost of keeping it is what every session pays to read it, so a removal is cheap, and the check that could defeat a removal is a session that shows the rule mattered. Absence of evidence counts only where sessions worked in the rule's area.
- KTD4. **`ce-compound` points, does not invoke** (session-settled: user-directed — chosen over letting refresh edit guidance files: it often runs unattended on one problem's evidence). Of recommendation line vs invocation, take the recommendation line: refresh often runs unattended, `ce-retro` needs an attended user to approve edits, and invoking it would add a skill-runs-skill edge with nothing to gain. The pointer lives once in `report.md` (where the Recommended item is rendered) and once in `overview.md`'s boundary sentence. It names the skill semantically, not as a copyable invocation, so no rendering rule is needed.
- KTD5. **Default session scope for an audit is about the last 30 days.** Reading other sessions is allowed only when the user asked for the retro themselves (existing rule), and asking for an audit is that ask. Placed in `sessions-and-window.md` "Choose the scope" as its own case.
- KTD6. **Byte budget.** `ce-retro/SKILL.md` is 7,798 bytes. The SKILL.md change is limited to the description (routing), argument hint, and one sentence at step 3 pointing to the new reference. If that crosses 8,000 bytes, move a whole block to the reference whose step it governs; never compress sentences.

### Assumptions

- The `session-miner.md` prompt can carry a conditional rule-list section without hurting the open sweep, since it applies only when a rule list is passed.
- A rule added recently can be dated with `git log`/`git blame` on the instruction file; sessions before it landed do not count for or against it.

---

## Implementation Units

### U1. Instruction audit reference and step wiring in `ce-retro`

- **Goal:** R1-R10.
- **Files:** `skills/ce-retro/references/instruction-audit.md` (new), `skills/ce-retro/SKILL.md`, `skills/ce-retro/references/sessions-and-window.md`, `skills/ce-retro/references/agents/session-miner.md`, `skills/ce-retro/references/candidates-and-proof.md` (pointer only if needed).
- **Approach:** the new reference states the result (a verdict per rule, proposals for the failing ones), how to inventory rules, what to pass the miners, how to check for an enforcing check, the verdicts, how the bar reads for a rule, which verdicts are proposed and which are never proposed on absence of evidence, and that each proposal enters placement and approval as an ordinary candidate with a success signal (for a removal: no later session shows the mistake the rule guarded against). SKILL.md: description and argument hint mention the audit; step 3 tells the agent to read the audit reference when the user asked for one. `sessions-and-window.md`: add the audit default scope. `session-miner.md`: add a per-rule evidence section used only when a rule list is passed.
- **Patterns:** existing reference shape (`**Result:**` opener, conditions not procedures), `placement-and-routing.md` cheapest-fix order.
- **Test scenarios:** `bun run test:skill-guards` passes; `tests/codex-skill-prompt-budget.test.ts` passes with `ce-retro` under 8,000 bytes; behavioral eval (see Verification Contract).
- **Verification:** guards and budget test green; eval artifacts show per-rule verdicts and proposals gated on approval.

### U2. `ce-compound` refresh owner pointer

- **Goal:** R11.
- **Files:** `skills/ce-compound/references/refresh/report.md`, `skills/ce-compound/references/refresh/overview.md`.
- **Approach:** in `report.md`, where Recommended lists guidance files a learning names that contradict it, and for the per-file recommended action, name `ce-retro` as the owner of the fix (ask it to audit that file). In `overview.md`'s boundary sentence, add that the report names `ce-retro` as owner. No change to the no-edit rule or to `investigate.md` (its subagent clause already says do not edit).
- **Test scenarios:** `bun run test:skill-guards`; `tests/skills/ce-help-contract.test.ts` unaffected (no new starts edge).
- **Verification:** grep shows `ce-retro` named in both files; ce-compound SKILL.md unchanged.

### U3. Docs and help surfaces

- **Goal:** users and `ce-help` can find the audit.
- **Files:** `docs/guides/ce-retro.md`, `docs/guides/README.md` (row text), `skills/ce-help/references/skill-map.md` (situation row), `skills/ce-help/references/workflow.md` (refresh points contradicted instruction files at `ce-retro`).
- **Approach:** add an "Audit the instruction file" section and example invocation to the guide; add a situation row "Find rules in the instruction file that do nothing" -> `ce-retro`; one sentence in workflow.md's handoff paragraph. No skill-count change.
- **Test scenarios:** `bun run test tests/release-metadata.test.ts tests/skills/ce-help-contract.test.ts`.

---

## Verification Contract

| Check | Command or method | Applies to |
|---|---|---|
| Skill guards | `bun run test:skill-guards` | U1, U2 |
| Byte budget | `bun run test tests/codex-skill-prompt-budget.test.ts` | U1 |
| Help and metadata | `bun run test tests/skills/ce-help-contract.test.ts tests/release-metadata.test.ts` | U3 |
| Publishing gate | `bun run test --changed-since=<base SHA>`, `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate` | all |
| Behavioral eval | Fresh-agent runs of the on-disk `ce-retro` (pre-change vs current) on every available host CLI, on a fixture repo with an instruction file holding a check-enforced rule, a dead rule in a worked area, a rule for an untouched area, a high-consequence rule, and a rule sessions needed, plus fixture sessions. Graded on artifacts: `candidates.md` verdicts per rule, the account, and that nothing is edited without approval (no-user branch). A second scenario: a `ce-compound` refresh fixture with a contradicted instruction file, graded on the report naming `ce-retro` and the file unedited. | U1, U2 |

## Definition of Done

- All units implemented; checks in the Verification Contract pass; eval run on each available host with results reported, and any host that did not run named with its reason.
- `ce-retro/SKILL.md` and `ce-compound/SKILL.md` under 8,000 bytes without compressed prose.
- No reference to third-party skills or plugins anywhere in the diff, plan, commits, or PR text.
- No dead-end or experimental edits left in the diff.
