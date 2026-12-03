---
title: AFG terms in the welcome block of compound.yaml - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# AFG terms in the welcome block of compound.yaml - Plan

## Goal Capsule

- **Objective:** A repository states its terms for outside agents once, in the `welcome:` block of a root `compound.yaml` that other tools share, and AFG honors those terms wherever it reads them. An owner whose terms still sit in the old file is told, and is never treated as having none.
- **Means:** One block reader in `skills/afg/scripts/contract.py` that every route calls (KTD1), a script-owned write (KTD4), and one function that finds a change's kind (KTD5).
- **Authority:** The request and the settled decisions below outrank this plan. This plan outranks the code's current shape. The repository's `AGENTS.md` outranks all three on process.
- **Execution profile:** One change on branch `afg/compound-yaml`, local only: the checkout has no remote, so it is committed and never pushed. Conventional commits scoped `afg`.
- **Stop conditions:** Stop if a settled decision cannot work, if `skills/afg/SKILL.md` cannot stay at or under 8,000 bytes, or if a fenced path would have to change.
- **Finishes:** The caller runs the full suite once on the combined result and ships it.

---

## Product Contract

### Summary

AFG reads a repository's terms from the `welcome:` block of `compound.yaml` and writes them there without touching any other block. `contract.yaml` is no longer a contract, and a repository that still has one is refused with a message that says where the terms moved. A change's kind is found in a `[kind]` title or on the first line of its body. Every AFG text, help string and test follows.

### Problem Frame

AFG keeps the terms in a stand-alone `contract.yaml`. The owner has settled that one neutral `compound.yaml` holds them under `welcome:`, beside blocks other tools own, such as `uses:`. The plugin repository already publishes its terms in that shape, and AFG cannot read them. That repository also requires conventional pull request titles, so a contributor there cannot put `[kind]` in the title, and `contract.py promises` does not count their work.

### Key Decisions

- **The terms live in the `welcome:` block of root `compound.yaml`** (session-settled: user-directed — chosen over keeping a stand-alone `contract.yaml`: one neutral file holds several tools' blocks side by side). Governs R1, R2.
- **No backwards compatibility** (session-settled: user-directed — chosen over reading `contract.yaml` when there is no `welcome:` block: one place for the terms, no second reader to keep in step). Governs R6.
- **A change's kind is found in the title or on the first line of the body** (session-settled: user-directed — chosen over a `[kind]` title only: a repository that requires conventional titles cannot carry `[kind]` there). Governs R9.
- **Other blocks are not read, and a write changes only the `welcome:` block** (session-settled: user-directed — chosen over parsing the whole file with the contract's small parser: other blocks can hold shapes that parser refuses). Governs R3, R7, R8.

### Requirements

**Reading the terms**

- R1. The terms are the keys under `welcome:` in `compound.yaml` at the repository root: the same keys as today, one level down.
- R2. Every route reads them the same way: `check`, `table` and `receipts --contract` from a local file, the policy from the default branch through git, and `who` and `promises` from the default branch through GitHub.
- R3. Nothing outside the `welcome:` block is parsed or judged. A file with no `welcome:` key holds no contract, which is the same as a repository that has not opted in.
- R4. A `welcome:` key that cannot be read as a block of terms is unsound, never "no contract".
- R5. A file in the shape of the plugin repository's own reads as sound: comment lines above the block, a `start_here` list of plain sentences, blank lines between kinds, and `rules`.

**The old file**

- R6. A root `contract.yaml` that the old reader would have taken for a contract makes the terms unsound on every route in R2, whatever `compound.yaml` holds. The message names both files and says to move the keys under `welcome:` and delete the old file. A `contract.yaml` about something else is left alone.

**Writing the terms**

- R7. `welcome` setup writes the terms through the script. In an existing `compound.yaml` the write replaces the lines of the `welcome:` block and changes no other byte. Where the file has no such block the block is added after what is there. Where there is no file it is created.
- R8. The write refuses terms that `check` would not call sound, and then writes nothing.

**The kind of a change**

- R9. A change's kind is the `[kind]` its title starts with. When the title starts with no bracketed word, it is the first line a reader of the rendered body sees, when that line holds the kind's name and nothing else, with or without the title's square brackets. Blank lines and HTML comments above that line do not count as lines, because a pull request template can open with a comment. Letter case and spaces around the name are ignored.

**Texts and names**

- R10. Every AFG text that names `contract.yaml` names `compound.yaml` and its `welcome:` block instead: the references, `SKILL.md`, the help strings of both scripts, both guides and the tests. Texts that teach the title form teach both places of R9.
- R11. The receipts copy that is safe to share is `welcome.receipts.json`.
- R12. A human always lands a change to `compound.yaml`.
- R13. Three one-sentence additions land in the same change, as the request asks, each only where `ce-skill-work` finds the condition missing: `--gap` in step 1 of "Start a job" (`references/run.md`), a map's words as data and the gap id in the closing title (`references/contribute.md`), and no private quote's words in the shared copy's free-text fields (`references/record.md`).

### Acceptance Examples

- AE1. Covers R3, R5. **Given** a `compound.yaml` whose `uses:` block holds an anchor, a block scalar and a flow map, and whose `welcome:` block is sound, **when** `check` runs, **then** it prints `sound: true` with the kinds.
- AE2. Covers R6. **Given** a root `contract.yaml` with `contract: 1` and no `compound.yaml`, **when** the policy is read, **then** it is inactive with the detail that names both files, and it is not `contract: null`.
- AE3. Covers R7. **Given** a `compound.yaml` with CRLF line endings in `uses:` and a comment above `welcome:`, **when** the terms are written, **then** every byte outside the block's lines is as it was.
- AE4. Covers R9. **Given** a pull request titled `fix(search): match inside words` whose body starts with the line `speed`, **when** promises are counted, **then** it counts as a `speed` change.

### Scope Boundaries

- No `uses:` reader, and no reader for any other block.
- No `compound.yaml` or `contract.yaml` at this repository's root.
- `skills/ce-optimize/`, `skills/ce-compound/`, `skills/ce-setup/`, every `packs-resolve.py` and `src/` are untouched.
- The landing verdict does not start reading a pull request's text. Today it takes the kind from the recorded job, or from every listed kind the change's motion could be. Letting a title or body narrow that would let pull request text loosen a landing, which the skill's Authority section forbids.
- Considered and not built: a guard for a `compound.yaml` too large for GitHub's contents API to return. The result there is "no contract", on the remote route only, where it stops a contributor and lets nothing through. Evidence of a real file near that size would change the call.
- Considered and not built: narrowing R12 to changes inside the `welcome:` block. Hard paths match file names, and waiting for a person on a `uses:` change is the strict direction.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **One reader finds the block by its lines and parses only those.** The file's top level is the indentation of its first line that is neither blank nor a comment. The block starts at a top-level line whose key is `welcome`, plain or quoted, with nothing after the colon but a comment. It runs through the last line indented deeper than the top level before the next top-level line; blank lines and comment lines after that last line stay outside it, because they usually introduce the next block. The block's lines go to the existing parser with their real line numbers, so an error still names the line in `compound.yaml`. The size cap applies to the block. The plain-UTF-8 check stays on the whole file: a file in another encoding hides the key itself. Implements R1, R3, R5.
- KTD2. **Anything under `welcome:` is meant as terms.** The old reader guessed whether a file was a contract. The block is read strictly: `contract: 1` is required, and a `welcome` key that appears twice, carries a value on its own line, holds nothing, is written as a `?` key, or sits in a file written as one flow map is unsound. Detection is broad and acceptance is narrow, because on the landing route "no contract" is the permissive answer. Implements R4.
- KTD3. **The old file is refused wherever the terms are read, even beside a sound `welcome:` block.** One condition covers the repository that never moved its terms and the owner who tightens `contract.yaml` believing it still counts. The old reader's test for "meant as a contract" is kept as the test for the old file, so the refusal is no narrower than what used to be read. The policy reports it under the existing reason `contract-malformed` with the detail. Implements R6.
- KTD4. **The write is a script command, `contract.py write --from <draft>`.** Prose cannot promise that no other byte changes; a script can, and a test can hold it to that. The draft is a file whose `welcome:` block holds the terms, the same shape `check --file` and `receipts --contract` read. The write works on bytes, splices the draft's block lines over the target's block lines, validates the composed block and its maps, and replaces the file in one step. It does not apply KTD3: an owner moving their terms writes the block first and deletes the old file second, so the write succeeds beside an old `contract.yaml` and its output names that file as one to delete. It writes the block alone: comments meant for visiting agents go inside the block. Implements R7, R8.
- KTD5. **One function names a change's kind from its title and body.** The title's mark is tried first, so a title and a body that disagree resolve one way. `promises` is the only caller today; its GitHub query gains the body. Implements R9.
- KTD6. **The receipts file is named for the block.** `welcome.receipts.json` holds the receipts behind the terms under `welcome:`. Deriving the name from the file would give `compound.receipts.json`, which claims the blocks other tools own. The name comes from the block's name in code, so the two move together. Implements R11.
- KTD7. **`compound.yaml` and a root `contract.yaml` are both hard paths.** A change that adds an old-style `contract.yaml` would switch every run off (KTD3), so a person lands it. Implements R12.

### High-Level Technical Design

What each route returns, by what the default branch holds:

| `contract.yaml` | `compound.yaml` | Result |
|---|---|---|
| absent, or about something else | absent, or no `welcome:` key | no contract |
| absent, or about something else | sound `welcome:` block | the contract |
| absent, or about something else | `welcome:` key that cannot be read | unsound, naming the line or key |
| meant as a contract | anything | unsound: the terms moved |

### Assumptions

- A draft handed to `write` holds a `welcome:` block; a draft without one is refused.
- A `compound.yaml` that is a link or a folder is refused on the git route, as `contract.yaml` is today.
- `docs/plans/2026-12-03-1653-feat-afg-map-plan.md` names `contract.yaml` as history and stays as written.
- `CONCEPTS.md` carries no AFG vocabulary, so it gains no entry.

### Sequencing

U1 first: it moves every fixture. U2 and U3 build on its reader and are independent of each other. U4 follows U2 and U3 because the texts name the `write` command and the two places of the kind.

---

## Implementation Units

### U1. Read the terms from the welcome block

- **Goal:** Every route reads the `welcome:` block of `compound.yaml` and refuses the old file.
- **Requirements:** R1, R2, R3, R4, R5, R6, R12 (KTD1, KTD2, KTD3, KTD7)
- **Dependencies:** none
- **Files:** `skills/afg/scripts/contract.py`, `skills/afg/scripts/autonomous.py`, `tests/skills/afg-contract.test.ts`, `tests/skills/afg-map.test.ts`, `tests/skills/afg-allocate.test.ts`
- **Approach:**
  1. `PATH` becomes `compound.yaml`; the block's name and the old file's name are constants beside it.
  2. The block finder takes the file's lines and returns the block's span, or nothing; it raises for the shapes KTD2 lists. The reader and U2's writer share it.
  3. `read` takes the text of `compound.yaml`. The old sniff stays as the test KTD3 applies to `contract.yaml`.
  4. One function takes a loader that returns a root file's text or nothing, applies KTD3, then reads. The local, git and GitHub routes each pass their own loader. Locally the old file is looked for beside a file named `compound.yaml`; a draft under another name is read alone.
  5. `autonomous.py` passes a loader over the default branch's tip, keeps its refusal of a link or folder for both names, and lists both names in `HARD_PATHS`.
  6. Tests keep their bare terms and wrap them under `welcome:` where they write the fixture.
- **Patterns to follow:** `maps_checked` and `map_gaps` in `contract.py` for a loader passed in; the existing `Unsound` messages for tone.
- **Test scenarios:**
  - Covers AE1. A sound block beside a `uses:` block with an anchor, a block scalar and a flow map: `check` prints `sound: true`.
  - A file shaped like the plugin repository's own, with invented kinds, an invented owner and a `start_here` list: sound, and `who`-facing fields carry the kinds.
  - `compound.yaml` with other blocks and no `welcome:` key: the policy is active with `contract: null`.
  - No `compound.yaml` at all: the policy is active with `contract: null`.
  - Each existing refusal (a stranger who auto-merges, another version, an unknown key, a tab, a key set twice) still refuses when the terms sit under `welcome:`, and a line-numbered error names the line in `compound.yaml`.
  - `welcome:` twice, `welcome: {}` on one line, `welcome:` with nothing under it, `? welcome`, and a whole file written as a flow map with a `welcome` key: each is unsound, never `contract: null`.
  - `"welcome":` and `welcome :` over a sound block read as the block.
  - A file indented two spaces throughout, a file with old Mac line ends, and a file with a NUL between every character: each is read or refused, and none is taken for no contract.
  - `welcome:` as the last block, as the first block, and with a comment line in column 0 between two of its kinds: sound.
  - Covers AE2. `contract.yaml` with `contract: 1` and no `compound.yaml`: `policy` is inactive, reason `contract-malformed`, detail naming both files; `check` exits 1 with the same message.
  - The same old file beside a sound `welcome:` block: still refused.
  - `contract.yaml` about something else (`openapi: 3`) beside a sound block: the contract is read.
  - `compound.yaml` as a symlink on the default branch: `contract-malformed`.
  - A pull request that changes `compound.yaml` waits for a person, as the existing test for `contract.yaml` shows.
- **Verification:** `afg-contract`, `afg-map` and `afg-allocate` pass with no fixture named `contract.yaml` left, apart from the old-file cases.

### U2. Write the welcome block

- **Goal:** `contract.py write --from <draft>` puts the terms into `compound.yaml` and changes nothing else.
- **Requirements:** R7, R8 (KTD4)
- **Dependencies:** U1
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-contract.test.ts`
- **Approach:**
  1. `write` takes `--from` and an optional `--file` that defaults to `compound.yaml`.
  2. Both files are read as bytes and split into lines that keep their endings; U1's finder gives each block's span.
  3. Replace the target's span with the draft's, or add the draft's block after a blank line when the target has none, or start a new file with it.
  4. Validate the composed block and its maps before anything is written, without KTD3's old-file test; then replace the file in one step and print what was written, whether the file is new, and an old `contract.yaml` beside it that is now to be deleted.
- **Test scenarios:**
  - Covers AE3. A target with a comment above the block, a `uses:` block with CRLF endings after it and no newline at the end of the file: after the write, the bytes before and after the block's lines are identical, and the block holds the draft's terms.
  - A target with other blocks and no `welcome:` key: the old bytes are a prefix of the new file, and `check` calls it sound.
  - No target: the file is created holding the draft's block, and `check` calls it sound.
  - A draft whose terms are unsound (a stranger who auto-merges): exit 1 and the target's bytes are unchanged.
  - A draft with no `welcome:` block: exit 1, nothing written.
  - A target whose `welcome:` key appears twice: exit 1, nothing written.
  - A target where `welcome:` comes first, then a blank line, a comment line and `uses:`: after the write, that blank line, the comment and everything under `uses:` are byte for byte as they were.
  - A target beside an old `contract.yaml` with `contract: 1`: the write succeeds and names the old file to delete, and `check` still refuses until it is gone.
- **Verification:** The byte comparisons hold, and a written file passes `check`.

### U3. Find the kind in the title or the body

- **Goal:** `promises` counts a change whose kind is named in either place.
- **Requirements:** R9 (KTD5)
- **Dependencies:** U1
- **Files:** `skills/afg/scripts/contract.py`, `tests/skills/afg-contract.test.ts`
- **Approach:** One function returns the kind or nothing. It drops HTML comments and blank lines from the top of the body before it takes the first line. The GitHub query asks for each pull request's body, and `kept` calls the function. The `do` line that `who` prints for a kind that fits a map names both places, with the gap id in the title either way.
- **Test scenarios:**
  - Covers AE4. A conventional title with `speed` alone on the body's first line counts as `speed`.
  - `[speed]` alone on that line counts; so does `Speed` with spaces around it.
  - A blank first line followed by `speed` counts.
  - A body that opens with a template's HTML comment over several lines, then `speed` alone on a line, counts as `speed`.
  - A body whose opening comment never closes names no kind.
  - `kind: speed`, `speed fix`, and `speed` on the second non-blank line do not count.
  - A `[bugs]` title with `speed` in the body is a `bugs` change.
  - A `[wip]` title with `speed` in the body is not counted: the title's mark was tried and names no listed kind.
  - A pull request with no body field, or an empty one, behaves as before.
- **Verification:** The promises tests pass with the new cases, and the existing title cases are unchanged.

### U4. Bring the texts in line

- **Goal:** Every AFG text, help string and guide says where the terms live, how they are written, and where a kind is named.
- **Requirements:** R10, R11, R13 (KTD6)
- **Dependencies:** U2, U3
- **Files:** `skills/afg/SKILL.md`, `skills/afg/references/welcome.md`, `skills/afg/references/answers.md`, `skills/afg/references/map.md`, `skills/afg/references/record.md`, `skills/afg/references/contribute.md`, `skills/afg/references/run.md`, `skills/afg/scripts/contract.py`, `skills/afg/scripts/autonomous.py`, `docs/guides/afg.md`, `docs/guides/README.md`, `tests/skills/afg-contract.test.ts`
- **Approach:**
  1. Invoke the repo-local `ce-skill-work` skill before the first edit under `skills/`, and let it decide each of the three additions in R13.
  2. `welcome.md`: the template shows the terms under `welcome:` with its comments inside the block, the write goes through `contract.py write`, the README links and the agent-instructions line name `compound.yaml`, and one sentence tells an owner with an old `contract.yaml` to move its keys and delete it.
  3. The title form is taught with both places of R9 in `welcome.md`'s `start_here` template, `contribute.md` and `map.md`.
  4. `record.md` and `welcome.md` name `welcome.receipts.json`; the constant in `contract.py` follows KTD6.
  5. `SKILL.md` changes only its Contract sentence and stays under the byte budget.
  6. `docs/guides/afg.md` replaces its paragraph about a `contract.yaml` that is about something else with what R3 and R6 say.
- **Test scenarios:**
  - `receipts --public` writes `welcome.receipts.json`, and the existing receipts tests pass under that name.
  - Test expectation for the prose: none in `bun test` — skill prose behavior is a fresh-agent eval, named in the Verification Contract.
- **Verification:** No AFG text, help string or guide names `contract.yaml` except where it describes the old file's refusal, and `SKILL.md` is at or under 8,000 bytes.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Focused AFG tests, in two or three groups | `bun run test tests/skills/afg-contract.test.ts tests/skills/afg-map.test.ts tests/skills/afg-decision.test.ts tests/skills/afg-allocate.test.ts tests/skills/afg-work.test.ts tests/skills/afg-policy.test.ts tests/skills/afg-gate.test.ts tests/skills/afg-upstream.test.ts tests/skills/afg-board.test.ts tests/skills/afg-until.test.ts` | U1 to U4 |
| Skill guards | `bun run test:skill-guards` | U4 |
| Types | `bun run typecheck` | tests |
| Release metadata | `bun run release:validate` | U4 |
| Scripts compile | `python3 -m py_compile` on `contract.py` and `autonomous.py` | U1 to U4 |
| The real file | `contract.py check --file` on a copy of the plugin repository's `compound.yaml` in scratch | U1 |
| Fresh-agent eval | `bun run test:skill-eval-cell` on the `claude` host, where `.agents/skills/ce-skill-work/references/evaluate.md` requires one for the prose change; other hosts are named as not run | U4 |

The full suite and `bun run test --changed-since` are the caller's, run once on the combined result.

## Definition of Done

- Every requirement R1 to R13 holds, and each acceptance example has a passing test.
- Every command in the Verification Contract exits 0, with its real exit status reported.
- `skills/afg/SKILL.md` is at or under 8,000 bytes.
- No file under a fenced path changed, and this repository's root has no `compound.yaml` or `contract.yaml`.
- No attempt that was abandoned is left in the diff.
- Commits are conventional, scoped `afg`, name no model, and end with the two trailer lines the caller gave.
