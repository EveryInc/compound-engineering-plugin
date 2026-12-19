---
title: AFG Contract From The Owner's Record - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# AFG Contract From The Owner's Record - Plan

## Goal Capsule

- **Objective:** An owner who sets up AFG in a repository sees the contract and the settings already filled in from what they have said before, can trace every filled-in term to their own words, and is asked only where that record is silent or disagrees with itself.
- **Means:** `afg welcome` drafts from the owner's record before its first question, and `contract.py receipts` checks each quote against its source before the draft is shown (KTD1, KTD10).
- **Authority:** the request, then the settled decisions (KTD1 to KTD4 and the Key Decisions), then this plan. The repository's `AGENTS.md` governs how skill files are edited.
- **Execution profile:** one delivery on the existing branch `afg/contract-from-record`. The checkout has no remote, so the work ends as local commits with no push and no pull request.
- **Stop conditions:** stop and report when a change would have to touch a fenced file (listed under Implementation Constraints), when `contract.py` would have to read the contract from a file other than the one `PATH` names or change an existing key, or when `skills/afg/SKILL.md` would exceed 8,000 bytes.
- **Who finishes:** the maintainer runs the publishing checks on the combined result of several branches and decides what merges.

---

## Product Contract

### Summary

`afg welcome` reads the owner's existing record and drafts the contract and the settings answers from it. Every drafted term carries a receipt and a status. A script confirms each quote is in its source, a second reader checks the lead quotes in context, and only then does the owner see the draft. The owner confirms what is filled in and answers a short list of contradictions and gaps.

### Problem Frame

`skills/afg/references/welcome.md` interviews the owner one question at a time, for eight settings questions and five contract questions. It offers answers from the settings, the open issues and the project's goals, but an owner who has already written their rules into instructions, review comments and earlier decisions still has to repeat them. The interview also leaves no trace of why a term says what it says, so a later reader cannot tell a decision from a default.

### Key Decisions

- KD1. **The record proposes and the owner decides.** (session-settled: user-directed — chosen over writing settled terms automatically: authority stays with the owner.) Governs R10.
- KD2. **Only the owner and accounts the settings already trust are receipts.** (session-settled: user-directed — chosen over any participant's text as a basis: other people's text must not set the owner's terms.) Governs R5.
- KD3. **Exactly three statuses.** (session-settled: user-directed — chosen over a single confidence score: the owner is asked only about contested terms and gaps.) Governs R4.
- KD4. **Private quotes never reach a tracked file.** (session-settled: user-directed — chosen over committing every receipt: private words must not leak into a repository other people can read.) Governs R12.
- KD5. **Other branches own the fenced files.** (session-settled: user-directed — chosen over a wider rewrite of welcome.md: several branches merge into one result.) Governs R13.
- KD6. **Sources are named by capability.** (session-settled: user-directed — chosen over naming a required CLI or connector: the skill runs on several hosts.) Governs R2.

### Requirements

**Gathering the record**

- R1. Before its first settings or contract question, the welcome run gathers what the owner has already said about which work is welcome, from whom, what each kind must show, and what is off limits.
- R2. The run reads these sources, each named by capability and never by a required tool: the project's active instructions; its strategy, coding standards and review docs; the repository's learnings; AFG's recorded decisions (the `decisions` subcommand); the owner's review comments and closing comments on past pull requests and issues; the existing settings and CI checks; and any source of the owner's own words the host already has connected. It connects nothing new and installs nothing. A source it could not read is reported as unread.

**Receipts and status**

- R3. Each proposed kind of work, `must` term and rule in the draft carries a receipt: the word-for-word quote, where it is, who said it and when.
- R4. Each term carries one status. Settled: said more than once, or acted on. Working rule: current practice, not tested. Contested: the record disagrees with itself, or with what the repository does.
- R5. A receipt is a statement by the owner or by an account the saved settings already trust. Anyone else's text may be shown as context and is never a term's basis.

**Checking**

- R6. A script confirms every quote is found word for word in the source it cites. The draft is not shown until the script reports zero problems.
- R7. A reader that did not write the draft reads around each term's lead quote and checks who was speaking, whether they were asserting or relaying, and the date. The run describes a script-checked quote as found, and claims nothing more for it.

**What the owner sees**

- R8. The owner sees the draft with settled and working-rule terms filled in, each with its source. The run asks only about contested terms and gaps, as one short list ordered most consequential first.
- R9. A settings question the record answers (trusted accounts, checks, how work lands, rules in their own words) is shown answered with its source, and the owner is asked only to confirm or correct it.
- R10. The owner approves the contract and the settings exactly as today. With no person present nothing is written.

**Where receipts live**

- R11. Receipts live in a file beside the contract file. The contract's own keys do not change.
- R12. A quote from a private source is kept in a git-ignored local file or reduced to a pointer. It is never written to a tracked file.

**Compatibility**

- R13. `contract.py` keeps reading the file its `PATH` constant names, and its existing subcommands and keys behave as before. The fenced files are not edited, and the numbered contract questions in welcome.md keep their numbers and their text.

### Acceptance Examples

- AE1. **Covers R6.** Given a receipt whose quote differs from its source by one word, when the script runs, then it exits 1 and names that term and that source.
- AE2. **Covers R5.** Given a term whose only quote was written by a contributor who is not a speaker, when the script runs, then it refuses the quote as a receipt. Listed as context instead, the quote is checked and the term is reported as having no receipt.
- AE3. **Covers R4, R8.** Given a term whose record says two different things, when the script runs on a sound file, then that term is in the list to ask and not in the list of filled-in terms.
- AE4. **Covers R12.** Given a receipt quoted from a saved chat message, when the shareable copy is written, then the copy holds the pointer, the speaker and the date, and the quote's text appears nowhere in it.
- AE5. **Covers R10.** Given `afg welcome` invoked with no person present, then the run stops as it does today, before any draft, settings or contract is written.

### Scope Boundaries

- The landing gate does not read receipts. `autonomous.py` is fenced, and receipts explain a term without enforcing it.
- The script fetches nothing. It checks quotes against files on disk, because R2 forbids a required tool.
- No new configuration key. Speakers come from the existing settings.
- The upstream route (a fork of a project this account cannot push to) is unchanged: it has no contract to draft, and the parent project's text is not this account's record.
- Considered and not built: a maximum quote length. The second reader sees an over-long quote, and nothing lands because of one. A real case of a whole document passing as a quote would change this.
- Considered and not built: running `receipts` again on the shareable copy. Nothing in the flow reads that copy back, and the draft it came from already passed. A run that needs to notice a tracked quote that has since left its source would change this.
- Considered and not built: checking that each receipt's date matches the source's history. The script cannot read a chat or tracker date without a required tool; R7's reader checks dates.

#### Deferred to Follow-Up Work

- A catalog row for this behavior in `tests/skill-eval-cell/catalog.ts`. A row needs a baseline commit reachable from the default branch, and the AFG skill is not on it yet.
- Moving the contract file. Another change owns that, and the receipts file name follows `PATH` when it moves (KTD3).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **`contract.py` gains a `receipts` subcommand.** (session-settled: user-directed — chosen over a new standalone script: one contract tool with one convention.) It prints one JSON object and exits 1 when anything is wrong, like `check`. Unlike `check` it lists every problem, each with its term, a problem code and a detail, so one run shows the whole repair.
- KTD2. **`PATH` and the existing keys are untouched.** (session-settled: user-directed — chosen over moving or reshaping the contract here: another change moves it later.) Skill prose says "the contract file" and takes file names from the script's output.
- KTD3. **Receipts sit beside the contract in their own file.** (session-settled: user-directed — chosen over quote and status keys inside each contract term: the contract stays short.) The shareable file's name is derived from `PATH` (its stem plus `.receipts.json`) and owned by a constant in the script.
- KTD4. **Private quotes are separated by the script, not by hand.** (session-settled: user-directed — chosen over committing every receipt: private words must not leak.) `receipts --public` writes the shareable copy with each private quote reduced to its pointer, and the verifier refuses a file that holds a private quote where git could track it. Each file is asked of the repository it sits in, not only the one the command runs in, so a draft left loose in another checkout is refused too. A file another repository tracks is that repository's own: its quote stays private and it is no exposure. When git cannot read a repository, the check stops and does not treat the path as outside every work tree. Implements KD4, R12.
- KTD5. **Speakers are listed in the receipts file and checked by the script.** Implements KD2, R5. Each receipt's `who` must be one of `speakers`. The prose says who may be listed: the owner, and the people the saved settings list in `autonomous_trusted_authors`. A bot is never a speaker, and the script refuses a name that ends in `[bot]`. The script cannot read the settings, so the second reader checks the list against them, and the owner sees the list with the draft.
- KTD6. **The second reader and the status tests are separate checks.** The script enforces what a status needs (KTD8). The reader judges what a script cannot: speaker, assertion and date, for each term's first receipt and for what makes a term settled (its second receipt, or what `acted` says the repository does).
- KTD7. **Receipts are JSON.** The contract's parser refuses colons, nested quotes and escapes by design, and a word-for-word quote needs all three.
- KTD8. **The script enforces each status's test.** Settled needs two receipts that differ in source or date, or one receipt and a stated `acted` fact. Working rule needs one receipt. Contested needs one receipt and the other side: a disagreeing receipt under `against`, or a stated `differs` fact about what the repository does.
- KTD9. **A non-file source is checked against a saved copy.** The run saves the text it read, unedited, in a folder git ignores, and the receipt cites that copy as `source` and the durable location as `where`. The script then proves the quote is in the copy. The second reader opens the original at `where`. A term whose first receipt the reader could not check is asked, not filled in, which also tells the owner where only a copy stands for the original.
- KTD10. **The new prose lives in one new reference, `skills/afg/references/record.md`.** `skills/afg/SKILL.md` is at 7,849 of 8,000 bytes, and welcome.md already routes there. welcome.md gains pointers and stays the place the questions live.

### Implementation Constraints

Fenced files, owned by other branches and never edited here (KD5):

- `skills/afg/references/motions.md`
- `skills/afg/references/run.md`
- `skills/afg/scripts/autonomous.py`
- everything under `skills/ce-optimize/` and `skills/ce-setup/`
- every `packs-resolve.py` script

### Assumptions

No person was available while this was planned. Each item below is an unvalidated choice the maintainer can reverse.

- AS1. **Word for word means exact characters after runs of whitespace collapse to one space, matched as whole words.** A match may not begin or end inside a word, so a quote cannot be cut out of a longer word that reverses it. Case, punctuation, quote marks and emphasis marks must match. A stricter check fails toward asking the owner, and a copied quote passes unchanged.
- AS2. **A quote has at least three words.** One or two words can be found in almost any file, so a match would prove nothing.
- AS3. **A receipt is private unless its source is a file tracked in this repository, or it says `private: false`.** A forgotten label then cannot leak. The script cannot know who may read a repository, so it treats every tracked file as readable by other people.
- AS4. **The draft and the saved copies live in AFG's local store** (`.context/compound-engineering/afg/record/` in the main checkout) when git ignores it, and outside the checkout otherwise. The script enforces the condition (KTD4), not the path. The run never edits a tracked ignore file to satisfy it.
- AS5. **A passage in the repository's files counts as the owner's only when its history shows the owner or a trusted person wrote those lines.** The receipt names that person. Text the owner merged but someone else wrote is context, because the request counts authored statements.
- AS6. **The script checks that every kind and every `must` name in a draft contract has a term or a gap** when `--contract` names the draft. The five reader-facing `rules` the template supplies are the skill's own text and need no receipt; a rule in the owner's words is a term like any other.
- AS7. **An owner's answer is recorded as `answered` with its date** on the contested term or gap it settles, with `says` set to what they decided; an answered gap carries `says`. The script then lists that entry as filled in.
- AS8. **The second reader is a fresh subagent where the host has one.** Where it has none, the run re-opens each lead quote itself and tells the owner no independent reader ran.
- AS9. **The list of contradictions is shown whole, then each is asked one at a time** with the host's question tool, in that order. This keeps welcome.md's existing interaction rule. A filled-in term is shown at the question it answers: a settings answer at its settings question, and the contract's terms together when the contract is offered, after the settings are saved. The draft is written and checked before any question the record could answer.
- AS10. **The behavioral eval is one cell** on the host CLIs installed here, run once, with its fixture kept out of the repository. The cell can write and run commands, because the draft step runs the script, and the task puts the owner in the conversation, because welcome stops when nobody is there.
- AS11. **`docs/guides/afg.md` gains a short description** of drafting from the record and of the receipts file.

### High-Level Technical Design

The receipts file, as a shape for review rather than a specification:

```text
receipts: 1
speakers: [<login or name as the source writes it>, ...]
terms:
  - term:     <path in the contract file, or a settings key>
    says:     <the value the draft proposes>
    status:   settled | working-rule | contested
    receipts: [ { quote, source, where, who, when, private? } ]
    acted:    <what the repository does that follows this, and where>      optional
    against:  [ receipts that disagree ]                                   optional
    differs:  <what the repository does that disagrees, and where>         optional
    context:  [ other people's text, shown and never counted ]             optional
    answered: <date the owner settled it in person>                        optional
gaps:
  - term: <what the record does not answer>
    ask:  <the question>
    answered: <date>                                                       optional
```

How a draft reaches the owner:

```mermaid
flowchart TB
  A[Read the record: capability-named sources] --> B[Draft terms with receipts and statuses]
  B --> C{contract.py receipts: zero problems?}
  C -->|no| B
  C -->|yes| D[Second reader checks lead quotes in context]
  D -->|a receipt fails| B
  D -->|all hold| E[Show filled-in terms with sources, each at the question it answers]
  E --> F[Ask contested terms, gaps and unchecked terms, most consequential first]
  F --> G[Owner approves contract and settings as today]
  G --> H[receipts --public writes the shareable copy beside the contract file]
```

### Risks & Dependencies

- **A verified quote reads as a verified meaning.** R7 and the prose in U3 limit the claim to "found". The reader is the only check on meaning, and AS8 says what happens without one.
- **A saved copy can differ from the original.** KTD9 has the second reader open the original, and names to the owner any term that only a copy supports.
- **Another branch moves the contract file.** The receipts file name follows `PATH`, and both branches edit `contract.py`, so the combined result may need a small merge there.
- **Another branch edits welcome.md's first contract question.** U3 changes the sentence above the numbered list and the paragraph below it, and leaves the numbered items byte-identical.
- **A private quote reaches git through the draft file.** KTD4's check runs on every verification, and U2 tests both the refusal and the shareable copy.

### Sources & Research

- `skills/afg/scripts/contract.py`: `main()` shows the JSON-and-exit-code convention, and `read()` returns the kinds and `must` names that AS6 covers.
- `skills/afg/references/welcome.md`: the paragraph "Read the repository first" and the section "The contract" are the two places the interview starts.
- `skills/afg/references/answers.md`: "Put open questions to a person as one numbered list, most urgent first" is the existing pattern R8 follows.
- `skills/afg/scripts/autonomous.py`: its header names the local store that AS4 reuses, and `cmd_decisions` shows what the `decisions` subcommand returns. Read only.
- `tests/skills/afg-contract.test.ts` and `tests/helpers/afg-world.ts`: the existing subprocess test style.
- `.agents/skills/ce-skill-work/references/evaluate.md`: when a behavioral eval is required and how small it may be.

---

## Implementation Units

### U1. Verify a receipts file

- **Goal:** `contract.py receipts` checks a receipts file and reports every problem, the terms that are filled in, and the terms to ask.
- **Requirements:** R3, R4, R5, R6, R8, R11, R13; KTD1, KTD2, KTD3, KTD5, KTD7, KTD8; AS1, AS2, AS6, AS7.
- **Dependencies:** none.
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-contract.test.ts`.
- **Approach:**
  1. Add the constant for the shareable file's name beside `PATH`, and a `receipts` subparser with a required `--file` and an optional `--contract`.
  2. Read the file as JSON and refuse an unknown version, an unknown key, an empty `speakers` list or a repeated term.
  3. For each receipt, under `receipts`, `against` and `context`: require the fields, check the date's form, read the source and find the quote (AS1, AS2). Report the line where it starts, for the second reader. Hold `receipts` and `against` to `speakers`.
  4. Apply the status tests (KTD8).
  5. With `--contract`, read that file with `read()` and require a term or a gap for each kind and each `must` name (AS6).
  6. Print `sound`, the speakers, the filled-in terms, the list to ask in file order (contested terms, then gaps, minus anything `answered`), and the found lines. Each list's length is its count. On any problem print `sound: false` with the problems and exit 1.
  7. Extend the module docstring's command list.
- **Patterns to follow:** `check` and `promises` in `main()`; the `Unsound` error path; the direct `spawnSync("python3", [CONTRACT, ...])` calls in the test file's `check` helper.
- **Test scenarios:** each runs the script as a subprocess in a throwaway git repository, one case per scenario.
  - A quote that wraps across two lines in its source is found, the result is sound, and the reported line is the line where the quote starts.
  - Covers AE1. A quote with one word changed reports `quote-not-found` for its term and exits 1.
  - A quote that differs only in letter case or in a punctuation mark reports `quote-not-found`.
  - Two bad receipts in one file produce two problems in one run.
  - A missing source file, a two-word quote, a date that is not a calendar date, and an unknown status each report their own problem code.
  - Covers AE2. A receipt whose `who` is not a speaker reports that problem; the same quote under `context` is verified, and the term then reports that it has no receipt.
  - A settled term with one receipt and no `acted` is refused; adding a second receipt with another date, or an `acted` fact, makes it sound.
  - Covers AE3. A contested term with no other side is refused; with `against` it is sound, appears in the list to ask and is absent from the filled-in list.
  - The list to ask keeps file order, puts gaps after contested terms, and drops an entry once it carries `answered`.
  - With `--contract`, a kind or a `must` name that has neither a term nor a gap is reported; with all covered the result is sound.
  - A file that is not JSON, or has another version, prints `sound: false` with an error and exits 1.
  - `check` and `table` on the existing fixtures behave as before (the existing cases still pass).
- **Verification:** the new cases pass, the existing cases in the file still pass, and a sound file exits 0 with the documented fields.

### U2. Keep private quotes out of tracked files

- **Goal:** the verifier refuses a private quote where git could track it, and the script writes the copy that is safe to share.
- **Requirements:** R11, R12; KTD3, KTD4, KTD9; AS3.
- **Dependencies:** U1.
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-contract.test.ts`.
- **Approach:**
  1. Decide each receipt's privacy (AS3), asking git whether the source is a tracked file. Outside a git repository nothing is tracked. Steps 1 to 3 apply to every quote in the file: those under `receipts`, `against` and `context` alike.
  2. When a private receipt carries a quote, report a problem unless the receipts file, and the receipt's source, are each ignored by git or outside the work tree.
  3. Add `--public [OUT]` (default: the constant from U1). When the file is sound, write a copy in which each private receipt keeps `where`, `who` and `when` and loses `quote` and `source`. A quote from a source that is not a tracked file keeps its text only when it is marked `private: false`, and loses `source` the same way, because that path exists only on this machine.
- **Patterns to follow:** `badge --out` and `promises --out` for writing a file and reporting `wrote`; `target()` for calling git with `subprocess.run`.
- **Test scenarios:**
  - A quote from an untracked saved copy, in a receipts file git does not ignore, reports the exposure problem and names the file.
  - The same receipts file and copy inside an ignored folder are sound.
  - A quote from a tracked file is public without any label and stays word for word in the shareable copy.
  - Covers AE4. `--public` writes a copy that holds the private receipt's pointer, speaker and date, and the copy's bytes do not contain the private quote.
  - A private quote under `against` and another under `context` are each reported as exposed in a receipts file git does not ignore, and neither quote's text is in the `--public` copy.
  - `--public` on an unsound file writes nothing and exits 1.
  - A private receipt with no `where` is a problem, because its pointer would say nothing.
- **Verification:** the cases pass, and one test takes a draft to its shareable copy and finds every public quote and no private one in it.

### U3. Draft from the record in welcome

- **Goal:** the welcome run drafts from the record, checks the draft, and asks only what the record leaves contested or open.
- **Requirements:** R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R12, R13; KD1 to KD6; KTD6, KTD9, KTD10; AS4, AS5, AS8, AS9, AS11.
- **Dependencies:** U1, U2.
- **Files:** `skills/afg/references/record.md` (new), `skills/afg/references/welcome.md`, `docs/guides/afg.md`, `tests/skills/afg-contract.test.ts`.
- **Approach:**
  1. Invoke the repo-local `ce-skill-work` skill before editing, and follow its authoring and validation steps.
  2. Write `record.md` as conditions: the outcome and the safe direction; the sources (R2); what counts as the owner's word (R5, AS5); what a receipt and each status are (R3, R4); the check a draft passes before anyone sees it (R6) and what the check does not prove; the second reader's brief (R7, AS8), which has it open the original of a quote taken from a saved copy and check `speakers` against the saved settings (KTD5, KTD9); what the owner sees and is asked (R8, R9, AS9); and where receipts live (R11, R12, AS4). State the principle in this repository's own words.
  3. In welcome.md, add one paragraph after "Read the repository first" that sends the run to `record.md` before the first question and says a question the record answers is shown answered. Keep each question's existing warnings in force for a pre-filled answer.
  4. In "The contract", change the sentence that introduces the numbered list so the draft comes first and the numbered items are asked only where the draft has no answer. Leave items 1 to 5 byte-identical.
  5. In the paragraph after the YAML example, add the shareable receipts copy to what is landed with the contract.
  6. Add the short description to `docs/guides/afg.md` (AS11).
  7. Pin the two paths a regression would break: welcome.md names `references/record.md`, and the subcommand `record.md` names exists in the script.
- **Patterns to follow:** `skills/afg/references/answers.md` for a reference that states authority limits; `docs/solutions/skill-design/portable-agent-skill-authoring.md` for the standard; AGENTS.md "Referencing Project Conventions in Skills" for naming sources by capability.
- **Test scenarios:**
  - welcome.md contains the path `references/record.md`, and that file exists.
  - Each `contract.py <subcommand>` that `record.md` and welcome.md write is accepted by that script's argument parser. Subcommands of other scripts, such as `decisions`, are outside this pin.
  - `skills/afg/SKILL.md` stays within the byte budget (the existing budget test).
- **Verification:** `bun run test:skill-guards` passes, the numbered contract questions show no diff, and the fenced files show no diff.

### U4. Read-back and one behavioral eval

- **Goal:** evidence that a fresh agent reads the new prose as intended.
- **Requirements:** R7, R8, R10; AS10.
- **Dependencies:** U3.
- **Files:** none in the repository. The fixture and transcripts stay in the session scratch directory.
- **Approach:** run one cell with `bun run test:skill-eval-cell` against the working tree's `afg` skill, on a small fixture git repository whose record settles one term, contradicts itself on a second and is silent on a third. The cell is not read-only, because the draft step runs `contract.py receipts` and writes the draft. The owner is in the conversation: through the driver's persona conversation where the installed host supports it, and otherwise through a one-turn task in which the owner says they are present and asks to see the draft and the first question. Grade by reading the transcript and the files the cell left. Run it once on each host CLI that is installed, and name each host that is not and why.
- **Execution note:** this is prose behavior, so the evidence is the transcript. If the cell cannot run (sign-in, limits), record the host and the exact reason and do not retry.
- **Test expectation:** none -- the unit produces evaluation evidence and changes no behavior.
- **Verification:** the report states which hosts ran, what each transcript did against the three terms, and which hosts did not run and why.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Contract script and prose pins | `bun run test tests/skills/afg-contract.test.ts` | U1, U2, U3 |
| Skill guards | `bun run test:skill-guards` | U3 |
| Types | `bun run typecheck` | U1, U2, U3 |
| Release metadata | `bun run release:validate` | U3 |
| Behavioral eval | `bun run test:skill-eval-cell -- --skill afg --fixture <record fixture> --git-init ...` | U4 |

The full suite and `bun run test --changed-since=<base>` are the maintainer's publishing check on the combined result, and are not run here.

---

## Definition of Done

- Every requirement R1 to R13 is met by the units that cite it.
- `contract.py receipts` exits 0 on a sound file and 1 on each problem the tests name, and the existing `check`, `who`, `table`, `badge` and `promises` cases still pass.
- welcome.md's numbered contract questions, `skills/afg/SKILL.md`, and every fenced file show no diff against the base commit.
- Nothing in the diff quotes, names or copies private material, and no commit, trailer or file names a model.
- The checks in the Verification Contract ran, with their real exit statuses reported.
- No code from an abandoned attempt remains in the diff.
