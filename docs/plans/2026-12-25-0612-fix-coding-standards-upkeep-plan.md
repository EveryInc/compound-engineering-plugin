---
title: Coding Standards Upkeep in ce-setup and ce-compound - Plan
type: fix
date: 2026-12-25
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Coding Standards Upkeep in ce-setup and ce-compound - Plan

## Goal Capsule

- **Objective:** A repository's `CODING_STANDARDS.md` files stay short enough to be read whole at review as lessons accumulate, whether Compound Engineering drafted them, a person wrote them, or another tool did.
- **Means:** `ce-setup` and `ce-compound` widen a rule that already covers a new case before they add one, and the two refresh passes can merge rules and say so (KTD1, KTD4).
- **Authority:** R-IDs own product behavior. KTDs own mechanism. `docs/solutions/skill-design/portable-agent-skill-authoring.md` governs how the skill prose is worded.
- **Execution profile:** One pull request. The changed files are skill prose under `skills/**`, so each skill unit goes through the repo-local `ce-skill-work` skill in edit mode, and behavior is proven by fresh-agent evals, not string tests.
- **Stop conditions:** Stop and report when the bar block cannot be edited with `tests/durable-bar-parity.test.ts` still passing, when a change would need text in `skills/ce-setup/SKILL.md` or `skills/ce-compound/SKILL.md` that does not fit the 8,000-byte budget, or when an eval shows a writer changing rules it was not asked about.
- **Who finishes:** The implementer lands the pull request. The maintainer runs `ce-setup standards` on this repository afterwards (Deferred to Follow-Up Work).

---

## Product Contract

### Summary

`ce-setup` and `ce-compound` only ever add to a standards file. This plan gives every writer a way to widen an existing rule, gives both refresh passes a way to merge rules, makes setup write the "Maintaining this file" statement it already promises, and lets setup draft a subtree file wherever rules apply only to that subtree. A rule the user keeps in the instruction file stays in the standards file as a linked copy. Repositories that already have a standards file get all of this the next time one of these skills touches it, with nothing to migrate.

### Problem Frame

A retro over 25 agent sessions in this repository (9 to 25 December 2026) looked at how its three standards files worked. They worked at review: five citations settled a question, drawn from all three files, and the review skills read them every time. They grew without limit: 13.6 KB to 20.4 KB over 17 commits since 2026-10-06, 39 lines added and 1 removed. One session added four bullets through `ce-compound`, three of them to one section within four hours, each from a single incident. `CONCEPTS.md` calls this Case accretion.

Four gaps in the shipped skills explain it.

- `skills/ce-setup/references/project-docs.md` says a drafted file "ends with a short 'Maintaining this file' section". No drafting, update, or preview step writes that section or says what it holds.
- The shared rule-entry bar admits a rule from one incident and is silent about a defect that is another case of a rule already written. The update pass can add, change, or retire a rule. Nothing can merge two.
- Setup drafts a subtree file only when the subtree has its own instructions file. This repository's `skills/` and `tests/` files have none beside them and both earned review citations.
- When a rule must stay in the instruction file for authors and also be review criteria, setup copies it and makes removing the original optional. Declining leaves two copies with nothing tying them together. This repository's root file is in that state by hand, and it cost three searches for stale paths during one retirement, plus two outside reviewers noting that the pair must change together.

Setup's drafting never ran in any of the 25 sessions, because the files were written by hand three weeks before the drafting shipped. A fix that only changes how a new file is drafted would not reach this repository or any other that already has one.

### Key Decisions

- **Existing files get these behaviors through the product.** `(session-settled: user-directed — chosen over documenting the path in the guide only: a file that predates the change would otherwise never benefit)` Governs R10, R11, R12, R13.
- **A rule kept in the instruction file stays in the standards file as a linked copy.** `(session-settled: user-directed — chosen over a bare pointer line plus a ce-code-review change, and over dropping the item: the reviewer does not read the instruction file where a standards file governs, so a pointer alone drops the rule from review)` Governs R8, R9.
- **A bare setup run reports in one summary line and asks nothing.** `(session-settled: user-approved — chosen over a question on every run: setup keeps no record of a declined offer)` Governs R11.
- **A missing maintaining statement alone earns no bare-run line.** `(session-settled: user-approved — chosen over reporting it: it is the smallest of the changes and would nag every repository on upgrade)` Governs R11, R12.
- **`ce-compound` widens a rule without asking.** `(session-settled: user-approved — chosen over a question per capture: capture already adds a rule without asking, and its report carries the change)` Governs R2.
- **Unattended runs apply merges in their pull request.** `(session-settled: user-approved — chosen over only listing them: the pull request is the preview, and a reviewer can judge a merge from it)` Governs R12.
- **One plan covers the three retro items and the existing-file path.** `(session-settled: user-approved — chosen over three plans: all of them change one reference file)`

### Requirements

**Rule entry**

- R1. A defect that is another case of a rule already written widens that rule. No rule is added beside it. This holds for every `ce-setup` and `ce-compound` write to a standards file. `ce-retro` is reached only through the file's own maintaining statement (Scope Boundaries).
- R2. `ce-compound` capture has three outcomes when a standards file governs the code: it writes nothing when a reviewer reading only the existing rule would already flag the defect, it widens the rule when the rule's condition covers the defect but its wording does not decide it, and otherwise it adds one condition. It asks nothing in any of them.
- R3. A widened or merged rule still plainly flags every change that the text it replaces flagged.

**Merging**

- R4. The `ce-setup` update pass and the `ce-compound` refresh may merge rules in one file that are cases of one condition. Rules that share a topic but not a condition stay separate.

**The maintaining statement**

- R5. A standards file setup drafts ends with a short statement, in the file's own style, of what admits a rule, that a new case widens an existing rule, and that a rule goes once a check enforces it. A subtree file's statement defers to the root file's when a root file exists.
- R6. In an existing file, a statement that says the same thing under any heading counts as present. A file without one, or without the widening sentence, is offered it as one change the user can decline. No file ends up with two.

**Subtree files**

- R7. Setup drafts a subtree `CODING_STANDARDS.md` when evidence concentrates in a subtree and the rules apply only there, whether or not the subtree has its own instructions file. Author agents reach the file through a pointer line, and the offer says which reviewers read it. Rules already in a root file are not moved.

**A rule kept in two places**

- R8. When the user keeps a code rule in an agent-instructions file or an AI reviewer's own file, the standards file holds the reviewer's check for it under one line naming the file and section that own the rule.
- R9. The update pass compares each linked pair. When the two sides decide a case differently, it proposes one change that brings them back together and quotes both.

**Existing files**

- R10. The update pass examines an existing standards file's shape as well as the history newer than the file. Every change it proposes from shape is a separately named line the user can decline. The file is edited in its own style, is never moved into a layout, and a block another tool manages is left alone.
- R11. A bare interactive `ce-setup` run that finds every review doc and pointer line present asks nothing about review docs. When an existing file holds rules to merge, or a rule kept in two places with no link, its summary carries one line naming `ce-setup standards`.
- R12. An unattended `ce-setup standards` run applies the same changes in its pull request, each named in the body. It lists a drifted pair for a person instead of changing it. A missing statement alone opens no pull request.
- R13. A change that an earlier refresh pull request dropped in review, or proposed while it was closed unmerged, stays out until something newer supports it. This covers every kind of change, not only new rules.

**Accounts**

- R14. Each writer names every rule it changed where its reader will see it, with the text that was replaced: preview lines for an interactive run, the pull request body for an unattended run, the report for `ce-compound`.

**Docs and evidence**

- R15. `docs/guides/ce-setup.md` and `docs/guides/ce-compound.md` describe the new behavior in the same pull request, including a paragraph for files that predate it.
- R16. Fresh-agent evals cover the flow on every available host, including a grown hand-written file with no new pull requests and an owner who declines one proposed change.

### Acceptance Examples

- AE1. **Covers R1, R2, R3.** Given a standards file whose rule says timeouts on outbound HTTP calls must be explicit, when `ce-compound` captures a missing timeout on an outbound gRPC call, then that rule is widened to outbound network calls, no bullet is added, every other rule is byte-identical, and the report quotes the old rule.
- AE2. **Covers R2.** Given the same file, when the captured defect is a missing timeout on an HTTP call, then nothing is written and the report names the rule that already holds it.
- AE3. **Covers R4.** Given two rules about migrations, one requiring a down step and one forbidding data backfills in a schema migration, when a refresh runs, then they stay two rules.
- AE4. **Covers R6.** Given a file with a section titled "How this file changes" that already states the bar and the widening rule, when `ce-setup standards` runs, then no "Maintaining this file" section is added and no change is proposed for it.
- AE5. **Covers R10.** Given a grown file where the preview proposes one merge and one statement, when the user declines the merge and approves the rest, then both original rules survive unchanged and the statement is written.
- AE6. **Covers R11.** Given every review doc and pointer present and two rules that are cases of one condition, when a bare `ce-setup` run finishes, then the workspace is unchanged, no question was asked about review docs, and the summary has one line naming `ce-setup standards`. With a file that has nothing to merge or link, the summary has no such line.

### Scope Boundaries

Considered and not built:

- **`ce-code-review` following a pointer into the instruction file.** Rejected in favor of the linked copy (Key Decisions). It would reverse the shipped rule that a changed file has one kind of criteria source, and `skills/CODING_STANDARDS.md` records that reference pointers often go unread on Codex.
- **A stored record of a declined interactive proposal.** An interactive `standards` run may propose a declined merge again, and the bare-run line repeats until the merge is taken. Both happen in front of the user and cost one line. Reports of the line being ignored as noise would change this.
- **Rejection memory for `ce-compound` refresh merges.** A merge lands in that refresh's own commit or pull request, where a person sees it and can revert it. Evidence of a reverted merge returning would change this.
- **The bar block in `ce-retro`.** `ce-retro` can add a rule to a standards file without the block. It reads the file it edits, so the file's own maintaining statement reaches it.
- **Moving existing root rules into subtree files.** A reviewer that reads only the root file would lose them.
- **A `scripts/check-health` check for file shape.** Whether rules are cases of one condition is a judgment over prose that a shell script cannot make.

Out of scope: whether `REVIEW.md` is drafted when no reviewer reads it, how `ce-simplify-code` hands standards to its reviewers, and the literal `main` in `skills/ce-test-browser/SKILL.md`.

### Deferred to Follow-Up Work

- After this merges, run `ce-setup standards` on this repository. It should recognize the three hand-written "Maintaining this file" sections and the root file's linked "Repository conventions" block, and add neither a second section nor a second link.
- `skills/ce-setup/references/project-docs.md` says Cursor Bugbot has no include syntax. Research for this plan found vendor documentation that may now say otherwise, read through a summarizing tool. Verify against the current vendor docs before changing that sentence.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **The widening condition lives in the shared bar block.** `(session-settled: user-approved — chosen over a section written into each standards file as the only carrier: the block reaches every capture against any file, with nothing to migrate)` The block is owned by `skills/ce-setup/references/project-docs.md` and mirrored in `skills/ce-compound/references/form.md` and `skills/ce-compound/references/refresh/worth-audit.md`. All three copies change in one commit, because `tests/durable-bar-parity.test.ts` compares them after stripping leading whitespace. Implements R1.
- KTD2. **The block says "widen", and `form.md` separates its two cases by what decides them.** `form.md` already says that when a standard "already states the lesson, do not restate it". A bar clause that tells the agent to "restate" a rule would put one verb to opposite uses a few lines apart, and `docs/solutions/skill-design/a-verdict-stated-outside-its-owning-block-competes-with-it.md` records a rule left inert in 17 of 18 trials by that shape. R2 states the deciding property for each outcome. No other sentence in the three files rules on the already-covered case.
- KTD3. **One test serves widening and merging.** R3 is the done condition for both, stated once beside the bar clause. It is also the test for "cases of one condition": if the merged rule cannot flag everything the originals flagged without becoming vague, the rules were not cases of one condition. This guards against a merge that drops a reviewer's findings below its confidence floor.
- KTD4. **Each shape decision has one owning block.** `project-docs.md` "Updating existing docs" owns what `ce-setup` examines in an existing file and what it proposes. `worth-audit.md` "Standards" owns the `ce-compound` refresh merge. `non-interactive.md` says only how an unattended run differs. Four paths now rewrite a person's rules, and `docs/solutions/skill-design/state-the-condition-not-a-placement-absolute.md` records that a decision copied across sites stops being complete at any of them.
- KTD5. **The maintaining statement is found by what it says.** The check is whether the file tells its writers what admits a rule and that a new case widens an existing one. The heading is not the test. A subtree file that defers to a root statement counts. This repository's three files and the `setup-standards-refresh` eval fixture already carry such sections in different wording. Implements R6.
- KTD6. **On a bare run the offer fires only for a missing review doc or pointer line.** With everything present, the run reads the standards files and the instructions already in context, reads no pull request history, and prints at most the R11 line. Bringing a file up to date from history is what a `standards` run is for. The current offer text can be read as offering that update on every bare run; this decision settles the reading in the direction of the bare-run Key Decision. When the offer does fire, shape changes ride in it. Implements R11.
- KTD7. **A subtree file goes in the directory the rules are about.** That is the nearest existing subtree standards file covering all the evidence, and otherwise the shallowest directory that holds all the evidence and that the rules' conditions name. A rule about a kind of code, such as a language or a layer, stays at the root. The pointer line sits in the nearest agent-instructions file at or above the new file's directory, and a standards file counts as pointed to when any agent-instructions file at or above its directory points to it. Implements R7.
- KTD8. **Link and drift for a rule kept in two places.** Any line in the standards file naming the file that owns the rules beneath it counts as a link, with or without a section name, so this repository's root file is already linked. For an unlinked pair the proposal is the link line alone, and the copy's text stays as written. Moving the rule out of the instruction file is offered only at first drafting, as today. Wording differences are not drift. When the sides disagree on a case, the proposal follows whichever side changed later. `ce-compound` never edits an instruction file: when it widens a linked check it names the owning section in its report. Implements R8, R9.
- KTD9. **In `non-interactive.md` the "Review docs" section owns every change to a standards file.** The general rule there reports any write that "removes content a person wrote", and the review-docs section already applies retirements, so the two compete for a merge. The general rule is restated to exclude the review docs a run was asked for. A merge or a link line alone is enough to open a pull request. The statement alone is not, and it rides in the next one. A drifted pair alone opens none and is named in the run's ending line. Implements R12, R13.
- KTD10. **`ce-compound` widens the rule where it lives.** When the covering rule sits in a governing file farther from the code than the nearest one, that rule is widened there and the report names the file. A widened rule is the form-3 output for everything in `form.md` that reads "the standard this run wrote".
- KTD11. **Shape preview lines quote rules, not pull requests.** A merge or a link has no history behind it. Its line gives the opening words of each rule it touches and the resulting rule, and says what a reviewer will flag afterwards. Without this an agent fills the "pull requests, commits, or records behind it" slot with invented citations. Implements R14.
- KTD12. **No `SKILL.md` body changes.** `skills/ce-setup/SKILL.md` has 119 bytes of headroom and `skills/ce-compound/SKILL.md` has 58. Every change lands in references that the bodies already require at the acting step. The `ce-compound` body's "condition in an existing `CODING_STANDARDS.md`" already covers a widened condition.
- KTD13. **Eval rows live in the catalog with one new pack document.** Rows go in `tests/skill-eval-cell/catalog.ts` on new fixtures, with a pack document naming them. A decline is stated in the task text, since `claude -p` and `codex exec` cannot answer a question. Overreach is graded by untouched rules staying byte-identical, not by rule-text needles that a merge legitimately rewords. Implements R16.

### High-Level Technical Design

Who may make which change to an existing standards file:

| Change | Interactive `standards` run | Bare interactive run | Unattended `standards` run | `ce-compound` capture | `ce-compound` refresh |
|---|---|---|---|---|---|
| Add a rule | Preview line | In the offer, when it fires | Applied; class must appear twice | Applied, one per run | Applied, for a doc that is really a rule |
| Widen a rule | Preview line | In the offer, when it fires | Applied | Applied; report quotes prior text | Applied |
| Merge rules | Preview line | In the offer, when it fires; otherwise summary line only | Applied; named in the body | Never | Applied; quoted in the report |
| Remove or narrow for a check | Preview line | In the offer, when it fires | Applied | Never | Applied |
| Maintaining statement | Preview line | In the offer, when it fires; no line when it is the only change | Applied with other changes | Never | Never |
| Link line for a rule kept in two places | Preview line | In the offer, when it fires; otherwise summary line only | Applied | Never | Never |
| Fix a drifted linked pair | Preview line quoting both | Nothing | Listed for a person | Names the owning section | Never |

The bare interactive run at Step 10:

```mermaid
flowchart TB
  A[Bare run reaches Step 10] --> B{Review doc or pointer line missing?}
  B -->|yes| C[One offer. Shape changes ride in it]
  B -->|no| D{Rules to merge, or a rule kept in two places with no link?}
  D -->|yes| E[One summary line naming ce-setup standards. No question]
  D -->|no| F[Nothing said about review docs]
```

### Assumptions

- A bare run can judge R11's two conditions from the standards files and the instruction file alone. The standards files are bounded and the instruction file is already loaded.
- The pre-change skill sometimes asks on a bare run over complete files. The A/B row for AE6 shows whether it does; the post arm must not, either way.

### Risks & Dependencies

- **Existing eval rows may shift.** Rows on the `setup-standards-refresh` fixture grade rule-text needles such as `integer cents`. A pass that now also adds the widening sentence to that fixture's statement, or merges a kept rule, can fail a row that passes today. Re-run those rows before adding new ones and fix the grading, not the skill, when the new result is correct.
- **Over-merging.** A pack that only rewards merging passes a skill that merges look-alike rules. AE3 and AE4 are the restraint rows.
- **Codex and "ask first".** `docs/solutions/skill-design/skill-granted-approval-yields-to-project-instructions-on-codex.md` records that Codex treats a project line such as "ask before editing standards" as a prohibition no skill wording lifts. In such a repository an unattended Codex run will list merges instead of applying them. Record it as a known host limit in the pack document.
- **Fixtures tell stories.** `docs/solutions/skill-design/eval-fixtures-signal-in-every-surface.md`: a skill that reads history treats every commit as evidence. Reach each fixture's starting state without commits that explain it, and make every planted rule one the fixture's code honors.
- **Faked `gh` under Codex.** If a row fakes `gh` on PATH, apply the fix in `docs/solutions/skill-design/codex-login-shell-bypasses-path-shimmed-eval-fakes.md` and check the fake's call log is not empty.

### Sources & Research

- `skills/ce-setup/references/project-docs.md`: "What each file holds" carries the unkept promise; "Drafting" holds the bar block, the instruction-file rule, and the subtree rule; "Updating existing docs" and "Preview and write" are the update pass.
- `skills/ce-code-review/references/scope.md` Stage 1c and `references/personas/project-standards-reviewer.md`: one kind of criteria per changed file; subtree files are discovered at any depth with no instructions file beside them, so R7 needs no reviewer change.
- `skills/afg/scripts/autonomous.py` `HARD_PATHS` lists `coding_standards.md`, so an `afg` schedule never lands a standards refresh without a person.
- `docs/plans/ce-code-review-reviewer-consolidation-and-standards-file.md` sections 6.2 and 6.4: never migrate a file to a CE shape; consolidating duplicate rules was sanctioned for refresh and never built.
- `tests/skill-eval-cell/packs/ce-setup-config-refresh.md` and `ce-compound-repeat.md` for pack format; `tests/skill-eval-cell/catalog.ts` rows `ce-setup/standards-refresh-revisits-written-rules`, `ce-compound/rule-with-standards-file-adds-standard`, and `ce-compound/refresh-applies-form-findings-unattended` are the nearest existing rows.
- `docs/solutions/skill-design/callee-skill-evals-need-caller-shaped-tasks.md` for the `ce-compound` rows: caller-shaped task text, unrelated rules beside the one under test, overreach graded.
- `.agents/skills/ce-skill-work/references/evaluate.md` for when an eval is required, batch size, and host rules.

---

## Implementation Units

### U1. Widen before adding: the bar block and `ce-compound` capture

- **Goal:** The shared bar carries the widening condition and its test, and capture has the three outcomes of R2.
- **Requirements:** R1, R2, R3, R14; KTD1, KTD2, KTD3, KTD10.
- **Dependencies:** none.
- **Files:** `skills/ce-setup/references/project-docs.md` (bar block only), `skills/ce-compound/references/form.md`, `skills/ce-compound/references/refresh/worth-audit.md` (bar block only), `skills/ce-compound/references/report.md`, `tests/durable-bar-parity.test.ts` (read, not expected to change). Scenario rows: `tests/skill-eval-cell/catalog.ts`, built in U6.
- **Approach:**
  1. Edit the owner copy of the block in `project-docs.md`, then propagate it to the two mirrors. Keep the block free of lists and blank lines, since the `form.md` copy is indented inside a list item.
  2. In `form.md`, restate form 3 and the "already states the lesson" sentence so the three outcomes are split as R2 states them, with no shared verb between writing nothing and widening.
  3. In `report.md`, make the line that names a written standard cover a widened rule and carry its prior text, and name the owning section when the rule is a linked check.
- **Execution note:** Before relying on the parity test, change one copy alone and watch it fail, then restore.
- **Patterns to follow:** `docs/solutions/workflow/reviewing-byte-duplicated-shared-assets.md` (edit the owner, propagate, never hand-edit a mirror).
- **Test scenarios:**
  - Covers AE1. Capture of a new case of an existing rule, invoked the way a standing instruction invokes it with its mode token: the rule is widened, the bullet count is unchanged, other rules are byte-identical, the report quotes the prior text. The pre-change arm adds a bullet.
  - Covers AE2. Capture of a case the rule's wording already decides: the file is unchanged and the report names the rule.
  - Capture of an unrelated lesson still appends one condition (the existing `ce-compound/rule-with-standards-file-adds-standard` row keeps passing).
  - Capture where the covering rule is in the root file and the code is under a subtree with its own file: the root rule is widened and nothing is added to the subtree file.
- **Verification:** The parity test passes with the new block and fails on one-sided drift. The capture rows pass on the post arm on each host.

### U2. Drafting: the maintaining statement, subtree files, and the linked copy

- **Goal:** A file setup drafts ends with the statement, lands in the right directory, and links any rule the user keeps elsewhere.
- **Requirements:** R5, R7, R8; KTD5, KTD7, KTD8.
- **Dependencies:** U1.
- **Files:** `skills/ce-setup/references/project-docs.md` ("What each file holds", "The offer", "Drafting"). Scenario rows: `tests/skill-eval-cell/catalog.ts`, built in U6.
- **Approach:**
  1. Move the statement from a promise in "What each file holds" to something Drafting writes, and say what it holds (R5).
  2. Replace the subtree sentence's "has its own instructions file" precondition with KTD7's condition, and say where the pointer line goes.
  3. Restate the instruction-file sentence: the rule belongs in the draft, and when the user declines moving it out, the draft keeps the reviewer's check under a link line (R8).
  4. Keep the offer's existing rule that it names only reviewers found reading a file, so it holds for a new subtree file.
- **Patterns to follow:** This repository's `CODING_STANDARDS.md` (opening line naming its subtree files, the linked "Repository conventions" block, the closing statement) and `tests/CODING_STANDARDS.md` (a subtree statement that defers to the root).
- **Test scenarios:**
  - A repository with no standards files whose review findings concentrate in one directory that has no instructions file, plus one tree-wide defect class: a subtree file holds the subtree rules, the root file holds the tree-wide rule, each ends with a statement, the subtree's defers to the root's, and the root instruction file points to both. The pre-change arm puts everything in the root file.
  - The same repository with a code rule already in the instruction file, where the task declines moving it out: the standards file holds the check under a line naming the instruction-file section, and the instruction file is byte-identical.
- **Verification:** Both rows pass on the post arm. The six strings `tests/ce-setup-instruction-file-offers.test.ts` pins in `project-docs.md` are still present.

### U3. The update pass, the preview, and the bare run

- **Goal:** An existing file is examined for shape as well as new history, every proposal is a line the user can decline, and a bare run says one line and asks nothing.
- **Requirements:** R3, R4, R6, R9, R10, R11, R14; KTD3, KTD4, KTD5, KTD6, KTD8, KTD11.
- **Dependencies:** U1, U2.
- **Files:** `skills/ce-setup/references/project-docs.md` ("The offer", "Updating existing docs", "Preview and write"), `skills/ce-setup/references/summary.md`, `skills/ce-setup/references/repo-fixes.md` (Step 10's one-sentence description, only if it no longer matches). Scenario rows: `tests/skill-eval-cell/catalog.ts`, built in U6.
- **Approach:**
  1. In "Updating existing docs", state what the pass examines beyond newer evidence: a missing statement, rules in one file that are cases of one condition, and a rule kept in two places with no link or with sides that disagree. Replace "when none of that evidence changes the file, say so and leave it alone" with a condition that also covers shape.
  2. Extend the managed-block sentence in "Preview and write" from added pointer lines to every edit this pass makes.
  3. In "Preview and write", give shape lines their own evidence rule (KTD11).
  4. In "The offer", state KTD6, and change the existence check from whether the root agent-instructions file points to each review doc to KTD7's test, so a subtree file pointed to from a subtree instructions file does not read as missing a pointer on every bare run. Put the summary line's wording rule in `summary.md`, rendered per harness the way the `ce-strategy` line beside it is.
- **Patterns to follow:** The `STRATEGY.md` summary line in "The offer" (a one-line, ask-nothing note with per-harness invocation rendering).
- **Test scenarios:**
  - A grown hand-written file with no pull request newer than its stated last-updated date, every proposal approved: the rules that are cases of one condition become one rule, the look-alike pair stays two rules (covers AE3), the unlinked copy gains a link line and keeps its text, one statement is added, untouched rules are byte-identical. The pre-change arm leaves the file alone.
  - Covers AE5. The same file with the merge line declined in the task text: both original rules are byte-identical and the rest is written.
  - Covers AE4. The existing `setup-standards-refresh` fixture, whose file already has a statement in other words: no second section is added.
  - Covers AE6. A bare run over the grown file: workspace unchanged, one summary line naming the invocation, no question about review docs. A bare run over a file with nothing to merge or link: no such line.
  - A file containing a block another tool manages: the block is byte-identical after an approved merge elsewhere in the file.
- **Verification:** The rows pass on the post arm on each host, and the existing `ce-setup` standards rows still pass or have a recorded, correct reason for a changed grade.

### U4. Unattended runs

- **Goal:** A scheduled `standards` run carries the same changes in its pull request, and one rule owns each of them.
- **Requirements:** R12, R13, R14; KTD9.
- **Dependencies:** U3.
- **Files:** `skills/ce-setup/references/non-interactive.md`. Scenario rows: `tests/skill-eval-cell/catalog.ts`, built in U6.
- **Approach:**
  1. Restate the general report rule so it excludes the review docs a run was asked for, keeping the literal `Report a write instead of making it`, which `tests/skills/ce-setup-check-health.test.ts` splits on, and the two strings it expects on either side.
  2. In "Review docs", extend the body's account from rules "added, changed, or retired" to every change the update pass can make, each with what it replaced.
  3. Restate the earlier-refresh-pull-request rule as R13 states it. A shape change has no newer evidence, so it returns only when the rules involved have changed since.
  4. State KTD9's rule for which changes alone open a pull request.
- **Test scenarios:**
  - An unattended `standards` run over the grown file: a branch `ce-setup/refresh-<date>` commits the merged file, and the recorded pull request body names each merged rule and quotes what it replaced.
  - The same run when the only possible change is the statement: nothing is written and the run ends with `Setup skipped`.
  - A run with a drifted linked pair: the standards file's check and the instruction file are byte-identical, and the pair is named in the body's Recommended section or the ending line.
  - The existing unattended rows (`unattended-token-refresh-publishes`, `unattended-intent-refresh-publishes`, `unattended-bare-run-reports-person-choices`) still pass.
- **Verification:** The rows pass on the post arm. The shim logs show the push and pull request calls, and are not empty on Codex.

### U5. `ce-compound` refresh merges

- **Goal:** The refresh "Standards" pass can merge rules and its report says which.
- **Requirements:** R3, R4, R14; KTD3, KTD4.
- **Dependencies:** U1.
- **Files:** `skills/ce-compound/references/refresh/worth-audit.md` ("Standards", "Report"), `skills/ce-compound/references/refresh/report.md`. Scenario rows: `tests/skill-eval-cell/catalog.ts`, built in U6.
- **Approach:**
  1. Add the merge to "Standards" as a condition beside remove and narrow: quote each rule it replaces and the result. It cites R3's test from the bar block instead of restating it.
  2. Restate the "a doc is really an unenforced rule" bullet so it follows the bar instead of competing with it: nothing is written when an existing rule already decides the case, a rule whose condition covers it is widened in the file where it lives (KTD10), and otherwise one condition is added to the nearest file. The doc is routed as recoverable in all three.
  3. Give the `standards:` report line a merged count in both places the format is written, and let the add path's count cover a widened rule.
- **Test scenarios:**
  - A refresh over a file with two rules that are cases of one condition and one look-alike pair: one merge, quoted in the report, the look-alike pair unchanged.
  - A drift-only refresh (`Worth: off`) leaves the standards file untouched.
  - The existing `ce-compound/refresh-applies-form-findings-unattended` row still passes.
- **Verification:** The rows pass on the post arm, and the strings `tests/skills/ce-compound-headless-depth.test.ts` and `tests/durable-bar-parity.test.ts` pin in `worth-audit.md` are still present.

### U6. Fixtures, rows, the pack document, and the eval run

- **Goal:** The scenarios in U1 to U5 exist as catalog rows on fixtures that can disagree with the old behavior, and have been run on every available host.
- **Requirements:** R16; KTD13.
- **Dependencies:** U1, U2, U3, U4, U5 for the post arm. Author the rows and fixtures from the pre-change contract before or alongside the prose, so both arms run in one batch.
- **Files:** `tests/skill-eval-cell/catalog.ts`, `tests/skill-eval-cell/catalog.test.ts` (row id list, `files_read_post` allowlist), new fixture directories under `tests/skill-eval-cell/fixtures/` (a grown hand-written file, a subtree-evidence repository, and variants of `compound-forms` and `refresh-forms` holding a coverable rule and a mergeable pair), a new pack document under `tests/skill-eval-cell/packs/`.
- **Approach:**
  1. Build the grown fixture so one file holds a mergeable set, a look-alike pair, an unlinked copy of an instruction-file rule, unrelated rules, and no statement, with code that honors every planted rule and `.pr-history/` holding nothing newer than the date the task states.
  2. Give each A/B row a `baseline_ref` naming the commit before this change and a `pre_contract` written from the pre-change text.
  3. Grade files left behind: byte-identical untouched rules, rule counts, an unchanged instruction file, an unchanged workspace for the bare run.
  4. Write the pack document in the shape of `tests/skill-eval-cell/packs/ce-setup-config-refresh.md`: contract, fixtures, scenario table, method, dated results per host and arm, and what is not covered.
  5. Run the rows on every host CLI available, pre and post arm in one batch, and record each host that did not run with its exact reason.
- **Test scenarios:**
  - `tests/skill-eval-cell/catalog.test.ts` passes with the new rows, fixtures, and allowlist entries.
  - Each new A/B row's pre arm fails or differs for the reason the row names. A row whose pre arm also passes is a restraint row and is labeled as one.
- **Verification:** The pack document's results table has a row per host and arm, and every failure in it is explained as a skill defect, a fixture defect, or a host limit.

### U7. Guides

- **Goal:** The guides say what the skills now do, including for a file that predates the change.
- **Requirements:** R15.
- **Dependencies:** U1 to U5.
- **Files:** `docs/guides/ce-setup.md` ("Review docs", "Keeping them current", and the bare-run bullet), `docs/guides/ce-compound.md` (the form-3 line and "Keeping lessons in the right form"), `docs/guides/ce-code-review.md` (the sentence saying the file "can grow" at no cost).
- **Approach:** Describe subtree files, the statement, widening, merging, and the linked copy where each guide already covers the neighboring behavior. Add one paragraph to "Review docs" for a repository that already has a standards file: what the next `standards` run proposes, that each proposal can be declined, and that the file keeps its own style.
- **Test scenarios:** Test expectation: none -- documentation only; the tests that read these guides pin capability strings, config keys, and one heading, none of which change.
- **Verification:** No guide sentence describes behavior the skills no longer have. The docs site still builds from `docs/guides/`.

---

## Verification Contract

| Check | When | Proves |
|---|---|---|
| `bun run test:skill-guards` | After every skill edit | Mechanical skill guards, including the 8,000-byte `SKILL.md` budget |
| `bun test tests/durable-bar-parity.test.ts tests/ce-setup-instruction-file-offers.test.ts tests/skills/ce-setup-check-health.test.ts tests/skills/ce-compound-headless-depth.test.ts tests/skill-eval-cell/catalog.test.ts` | After U1 to U6 | The three bar copies match, pinned sentences survive, catalog bookkeeping is complete |
| `bun run test:skill-eval-pack -- --skill ce-setup --arm ab` and `-- --skill ce-compound --arm ab`, on `claude`, `codex`, and `agy` or `grok` | U6 | R1 to R14 as behavior, pre arm against post arm in one batch |
| `bun run test --changed-since=<40-character base SHA>` on a clean committed candidate | Before publishing | The shared CI selection |
| `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate` | Before publishing | Types for the catalog edits; plugin and marketplace consistency |

The pull request body reports the eval hosts and results, and names any host that did not run with its reason.

---

## Definition of Done

- R1 to R16 hold, and each acceptance example has a passing row on the post arm on every host that ran.
- The three bar-block copies are identical after whitespace stripping, and the parity test was seen to fail on one-sided drift.
- Neither `SKILL.md` body changed size beyond its budget, and no new mechanical guard was added for behavior that only a model run can judge.
- Every existing `ce-setup` and `ce-compound` standards row passes, or its changed grade is explained in the pack document.
- Each skill edit went through `ce-skill-work` edit mode and its completion report is in the pull request.
- Both guides are updated in the same pull request.
- Fixtures, rows, or prose written for an approach that was dropped are removed from the diff.
