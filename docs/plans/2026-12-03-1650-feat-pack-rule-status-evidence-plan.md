---
title: Pack Rule Status and Evidence - Plan
type: feat
date: 2026-12-03
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# Pack Rule Status and Evidence - Plan

## Goal Capsule

- **Objective:** Someone reading a plan or a review can tell, from the citation alone, whether a Compound Pack rule is a decided rule or the team's current practice, and a pack author can record where a rule comes from. A question the team has not decided is not published as a rule.
- **Means:** two optional frontmatter fields read by the pack resolver, which reports them per rule and renders the citation (KTD4, KTD5).
- **Authority:** R-IDs govern behavior; KTDs govern mechanism; `docs/solutions/skill-design/portable-agent-skill-authoring.md` governs skill prose.
- **Execution profile:** one change set on branch `afg/pack-evidence`. The checkout has no git remote, so the work ends as local commits with no push and no PR.
- **Stop conditions:** stop and report if the change needs a config key or an edit to the config template or its pinned fixtures (KTD2), an edit to how packs are declared or found (KTD1), or any file under `skills/afg/` or `skills/ce-optimize/` (KTD3).
- **Who finishes:** `lfg` implements, reviews, and commits. The maintainer runs the combined publishing check and merges.

---

## Product Contract

### Summary

A pack rule gains two optional frontmatter fields. `status` says whether the rule is `settled` or a `working-rule`. `evidence` lists where the rule comes from. The resolver reports both for each rule that declares them and renders that rule's citation, which names the status when it is a working rule. A rule file with any other status is withheld, and the resolver and the health check name it.

### Problem Frame

A pack holds what work in a domain must honor, but every rule reads with the same weight. A decision the team made, tested, and holds work to is cited exactly like a habit the team follows today and has not tested. A plan that rests on the second kind states it as flatly as the first, and a reviewer cannot see the difference. An author who wants to park a question the team has not decided has only one place to put it: a rule file, where planning and review enforce it. A rule also carries no pointer to the record behind it, so a reader who doubts a rule has nowhere to look.

### Key Decisions

- **Only two statuses publish.** A rule whose status is neither `settled` nor `working-rule` is not published. `(session-settled: user-directed — chosen over publishing undecided rules with a label: only decided rules are stated to consumers as rules)` Governs R8, R9.
- **No status means no change.** `(session-settled: user-directed — chosen over rendering a default label when status is absent: existing packs must not change)` Governs R10.
- **One owner for the working-rule sentence.** `(session-settled: user-directed — chosen over editing each consumer skill's prose: one place owns how consumers render pack citations)` Governs R7.
- **Evidence is never opened.** `(session-settled: user-directed — chosen over checking that evidence exists or reading it: evidence is storage the rule points at, and the resolver stays cheap and free of side effects)` Governs R5.

### Requirements

**Rule frontmatter**

- R1. A pack rule may declare `status` in its frontmatter with the value `settled` or `working-rule`. The field is optional.
- R2. A pack rule may declare `evidence` in its frontmatter: a list of references, each an id, a path inside the pack's own storage, or a URL. The field is optional.
- R3. The rule template shows both fields with one line each on what they mean, and the packs guide documents them.

**Resolver**

- R4. The resolver output carries each declared `status` and `evidence` list, per rule, to whatever consumes resolved rules.
- R5. The resolver passes an evidence entry given as a path only when the path stays inside the pack. It never opens an evidence entry.

**Citation**

- R6. The citation of a working rule names its status: `(pack: <id>, <file>, working rule)`. A settled rule and a rule with no status are cited `(pack: <id>, <file>)`.
- R7. Planning and review follow a working rule as current practice and say that it is one. They state a settled rule flatly. This sentence is written once, in the place that owns how consumers render pack citations.

**Undecided questions**

- R8. A rule file whose `status` is any other value, such as `contested` or `open`, is not published as a rule.
- R9. The health check names that file and says an undecided question belongs in the pack's `README.md`, not in a rule.

**Compatibility**

- R10. A rule with no `status` behaves exactly as it does today. The resolver output for a pack whose rules declare neither field is unchanged.
- R11. The nine resolver copies stay byte-identical.

### Acceptance Examples

- AE1. **Covers R4, R6.** Given `house-rules/error-responses.md` with `status: working-rule`, when the resolver runs, the `house-rules` root lists that file with status `working-rule` and citation `(pack: house-rules, error-responses.md, working rule)`.
- AE2. **Covers R6, R10.** Given a rule with `status: settled`, its citation is `(pack: house-rules, <file>)`. Given a pack whose rules declare neither field, the root carries the same keys and values as before this change.
- AE3. **Covers R8, R9.** Given `house-rules/retry-policy.md` with `status: contested` beside a settled rule, the root does not list `retry-policy.md` as a rule, and the resolver output and the health check each carry one line naming `house-rules/retry-policy.md` and saying an undecided question belongs in the pack's `README.md`.
- AE4. **Covers R5.** Given `evidence: [research/adr-002.md, TICKET-41, https://example.com/adr, ../other-pack/notes.md]`, the rule's evidence is the first three entries, and one warning names the rule file and `../other-pack/notes.md`. No evidence file is opened, and `research/adr-002.md` need not exist.

### Scope Boundaries

- The resolver does not check that evidence exists, fetch a URL, or read an evidence file (R5).
- No status beyond `settled` and `working-rule` publishes. A pack that wants to record a moving or disputed view writes it in `README.md`.
- No consumer skill prose changes. Considered and not built: a clause in each consumer reference telling it to skip withheld files. The resolver output and its warning already reach the agent that runs the resolver. A fresh-agent run in which a consumer cites a withheld file would change this call.
- The health check does not count working rules or list evidence. Nobody asked for it, and the pack line stays as it is.

#### Deferred to Follow-Up Work

- Fresh-agent eval rows for each consumer other than the one this change exercises (see Verification Contract).

---

## Planning Contract

### Key Technical Decisions

- KTD1. **Pack declaration and discovery are untouched.** `(session-settled: user-directed — chosen over reworking declaration or discovery in the same change: a separate draft moves declaration to a `uses:` list in `compound.yaml`, and the two changes must merge cleanly)` Config parsing, source resolution, pack enumeration, and the rule-shape test (`title` plus `applies_when` on a top-level `.md`) keep their behavior. A directory is a pack by the same test as today, so a pack whose only rule-shaped file is undecided still registers, with no published rule.
- KTD2. **No config key and no config template change.** `(session-settled: user-directed — chosen over a config option for status rendering or enforcement: the request should not need one)`
- KTD3. **Nine identical resolver copies, tests beside the existing pack tests, nothing under `skills/afg/` or `skills/ce-optimize/`.** `(session-settled: user-directed — chosen over a shared resolver module: skills are self-contained units, and other lanes own those two skills)`
- KTD4. **The resolver reports rules per root, and only rules that have something to report.** A top-level rule is listed under its root's `rules` when it declares an accepted `status` or at least one evidence entry survives KTD8. An entry holds the file name, the status when declared, the surviving evidence when there is any, and the rendered citation. A root with no such rule and no withheld file keeps today's keys, which is how R10 holds byte for byte.
- KTD5. **The resolver owns citation rendering.** It renders each listed rule's citation, and its output carries the R7 sentence once, in a top-level `citation_rule` string that is present only when some root carries `rules` or `withheld`. The resolver is the one artifact all nine consumers share, and its output is what each consumer reads at the moment it learns which packs exist. The alternative was a marker-delimited block copied into each consumer reference with a parity test, as `ce-docs-root` is. That needs nine prose edits beside the resolver call, in the lines the declaration draft also edits. Judgment settled this without a Bake-off because the session fixed a single owner.
- KTD6. **An undecided rule is withheld, not removed.** The resolver cannot take a file out of a directory that consumers list themselves. The root lists the file under `withheld`, the resolver adds one warning naming it, and `citation_rule` tells the consumer never to apply or cite a withheld file.
- KTD7. **The health check reads the resolver's warning through its existing relay.** `check-health` already prints every resolver warning as a warning line, so R9 needs no script change. The warning text is the single wording for both the resolver and the health check.
- KTD8. **An evidence entry is a URL, a path, or an id, decided by its shape.** A URL starts with a scheme and `://`; a `file:` URL is the exception, because it names a local path, and it is dropped like an absolute path. A path contains `/` or `\`, or starts with `.` or `~`. Anything else is an id. Only a path is checked: it must be relative and its symlink-resolved location must lie inside the pack directory. A path that fails is dropped from the list with a warning; the rule still publishes.
- KTD9. **Status tokens match exactly.** The accepted values are the lowercase tokens `settled` and `working-rule`, as the first Key Decision fixes them. An empty `status:` counts as absent. A near miss such as `Settled` or `working rule` withholds the file. The warning names the two accepted values and quotes the rejected value cut to one short line, because that value is pack text inside the resolver's own output.
- KTD10. **The template carries both fields as commented frontmatter lines.** A scaffolded rule whose placeholders are never replaced still publishes with no status, as `skills/ce-setup/references/pack-scaffold.md` promises.

### High-Level Technical Design

Resolver output for one pack with a working rule, a settled rule, and an undecided file. Keys marked new are absent when no rule in the pack declares `status` or `evidence`.

```json
{
  "roots": [
    {
      "id": "house-rules",
      "dir": "/abs/compound-packs/house-rules",
      "nested_rule_shaped": 0,
      "rules": [
        {
          "file": "error-responses.md",
          "status": "working-rule",
          "evidence": ["research/adr-002.md", "TICKET-41"],
          "citation": "(pack: house-rules, error-responses.md, working rule)"
        },
        {
          "file": "no-parallel-json-api.md",
          "status": "settled",
          "citation": "(pack: house-rules, no-parallel-json-api.md)"
        }
      ],
      "withheld": ["retry-policy.md"]
    }
  ],
  "citation_rule": "<the R7 sentence, with the rule that a withheld file is never applied or cited>",
  "warnings": ["<entry label>: <one line naming house-rules/retry-policy.md and the pack's README.md>"],
  "errors": [],
  "entries": 1
}
```

How a top-level rule-shaped file is treated by its `status`:

| `status` | Listed in `rules` | Citation | Warning |
|---|---|---|---|
| absent or empty, no `evidence` | no | as today | none |
| absent or empty, with `evidence` | yes | `(pack: <id>, <file>)` | none |
| `settled` | yes | `(pack: <id>, <file>)` | none |
| `working-rule` | yes | `(pack: <id>, <file>, working rule)` | none |
| anything else | no, listed in `withheld` | none | names the file and `README.md` |

### Assumptions

- A withheld file is a resolver warning, not an error. The health check shows it as a warning line and does not count it as a project issue, the same way it treats a skipped pack file.
- An evidence path that leaves the pack drops that entry only. Dropping the whole rule would unpublish guidance over a bad reference.
- A rule that declares `evidence` and no `status` is listed and cited without a status.
- R7 names planning and review, and the sentence reaches every consumer that reads the resolver output, including `ce-work`, `ce-debug`, `ce-dogfood`, `ce-compound`, and `ce-brainstorm`.
- `evidence` is read as a flow list, a block list, or a single value. A flow list splits on every comma, as the `pack:` list in the config does, so an entry that contains a comma goes in a block list. An entry that contains a `#` after a space is quoted, as YAML requires.
- The guide change is a new section in `docs/guides/packs.md` plus two rows in its troubleshooting table. `docs/guides/configuration.md` describes config keys, and none change.

### Risks

- A consumer subagent that receives only a pack directory reads a withheld file's frontmatter and matches it. The orchestrating agent holds `withheld`, the warning, and `citation_rule` when it writes citations, so the file should not be cited. The fresh-agent eval in the Verification Contract checks this on one consumer; the others are unexercised.
- A pack that already used a `status` key for something else, such as `status: accepted` copied from a decision record, has those rules withheld after this change. R8 asks for exactly that, and the warning appears on every run and in the health check, so the loss is loud. The guide's troubleshooting table says what to do.
- The declaration draft may edit the resolver near the same lines. The new code sits in its own functions with a short call from the publish loop, which keeps the textual overlap small.

### Sources

- `skills/ce-setup/scripts/packs-resolve.py` — `resolve_entry` publishes roots; `_is_knowledge_file` is the rule-shape test; `_emit` writes the JSON.
- `skills/ce-setup/scripts/check-health` — the "Compound Packs" section relays resolver warnings and errors.
- `tests/skills/ce-packs-resolver.test.ts` — `COPIES` and the "all skill copies are byte-identical" test.
- `tests/skills/ce-packs-contract.test.ts` — pins the two-part citation marker in each consumer reference; those references are not edited.
- `docs/solutions/skill-design/new-knowledge-source-re-derives-persona-gate-and-route.md` — an eval of a pack change must not force the path it is testing.

---

## Implementation Units

### U1. Resolver reads status and evidence and reports them per rule

- **Goal:** the resolver output carries per-rule status, evidence, and citation, withholds undecided files, and is unchanged for packs that declare neither field.
- **Requirements:** R1, R2, R4, R5, R6, R7, R8, R10, R11; AE1 through AE4; KTD1, KTD3 through KTD9.
- **Dependencies:** none.
- **Files:**
  - `skills/ce-setup/scripts/packs-resolve.py` and its eight copies under `skills/{ce-dogfood,ce-doc-review,ce-work,ce-compound,ce-plan,ce-debug,ce-code-review,ce-brainstorm}/scripts/packs-resolve.py`
  - `tests/skills/ce-packs-resolver.test.ts`
  - `tests/skills/helpers/packs-fixtures.ts`
- **Approach:**
  1. Read `status` and `evidence` from the top-level keys of a rule's frontmatter, sharing the frontmatter read with the rule-shape test without changing what that test accepts.
  2. In the publish loop, build `rules` and `withheld` for each published pack from its top-level rule-shaped files, and add the withheld and evidence warnings under the entry label the other pack-file warnings use.
  3. Emit `citation_rule` once when any root carries `rules` or `withheld`.
  4. Update the module docstring's output description, then copy the file to the eight other skills.
- **Execution note:** write the failing resolver tests first; the output shape is the contract.
- **Patterns to follow:** the `skipped pack file` warning and `nested_rule_shaped` in `resolve_entry`; `_within` for containment; `_strip_comment` and `_parse_value` for the YAML subset.
- **Test scenarios:**
  - Covers AE1. A rule with `status: working-rule` is listed with that status and a citation ending `, working rule)`.
  - Covers AE2. A rule with `status: settled` is listed with the two-part citation.
  - Covers AE2. A pack whose rules declare neither field resolves to a root with exactly the keys `id`, `dir`, and `nested_rule_shaped`, and the output has no `citation_rule`.
  - Covers AE3. A file with `status: contested` beside a settled rule is absent from `rules`, present in `withheld`, and named by one warning that mentions the pack's `README.md`.
  - A pack whose only rule-shaped file has `status: open` still resolves as a root, with that file withheld and no `rules`.
  - `status: Working-Rule` and `status: working rule` are each withheld, and the warning names `settled` and `working-rule`; an empty `status:` behaves as absent.
  - A withheld status value longer than the cut, or spanning odd characters, appears in the warning as one short line.
  - Covers AE4. Evidence given as a flow list and as a block list both pass ids, URLs, and in-pack paths through unchanged, including a path to a file that does not exist.
  - Covers AE4. Evidence paths `../other-pack/notes.md`, an absolute path, and a `~/` path are each dropped with a warning naming the rule file and the entry, and the rule keeps its status and its other evidence.
  - A rule with no `status` whose only evidence entry is dropped is not listed, and the warning still names it.
  - An in-pack evidence path that passes through a symlinked subfolder pointing elsewhere in the same source is dropped, since its resolved location is outside the pack.
  - A rule with `evidence` and no `status` is listed with the two-part citation and no `status` key.
  - `citation_rule` is present when a root has `rules` or `withheld`, and it names both the working rule and the withheld file.
  - A `status:` key inside the pack's `README.md`, or in a rule-shaped file in a subfolder, changes nothing.
  - The nine copies are byte-identical (existing test, still passing).
- **Verification:** the resolver suite passes with the new cases, and the pre-existing cases pass unmodified.

### U2. Template, health check proof, and guide

- **Goal:** an author learns the two fields from the template and the guide, and the health check shows the withheld-file line.
- **Requirements:** R3, R9, R10; AE3; KTD7, KTD10.
- **Dependencies:** U1.
- **Files:**
  - `skills/ce-setup/assets/pack-rule-template.md`
  - `tests/skills/ce-setup-pack-scaffold.test.ts`
  - `tests/skills/ce-setup-check-health.test.ts`
  - `docs/guides/packs.md`
  - `CONCEPTS.md` (the Compound Pack entry already carries the status vocabulary; commit it with this unit)
- **Approach:**
  1. Add `status` and `evidence` to the template frontmatter as commented lines, one line each, saying what the field means and what values it takes.
  2. In the guide, add a section on status and evidence after "Pack layout": the two statuses with their meaning in this plugin's own words, the citation each produces, where an undecided question goes, and what counts as evidence. Add troubleshooting rows for the withheld-file and dropped-evidence warnings, the first of which also covers a rule that used `status` for another purpose. State the three-part citation where the guide introduces citations.
  3. Prove the health check line with a fixture pack; change `check-health` only if the relay does not carry it.
- **Patterns to follow:** the existing "relays the resolver's nested-rule warning" test in `tests/skills/ce-setup-check-health.test.ts`; the guide's "When something goes wrong" table.
- **Test scenarios:**
  - The template parses to frontmatter with no `status` and no `evidence` key, contains one commented line for each field, and is still a rule the resolver discovers.
  - A pack holding the template verbatim resolves to a root with no `rules` and no `withheld`.
  - Covers AE3. The health check on a pack with one settled rule and one file with `status: contested` prints the `pack house-rules` line and one warning line naming `house-rules/<file>` and `README.md`, and reports no pack config error.
- **Verification:** the scaffold and health-check suites pass, and `bun run test:skill-guards` passes after the template edit.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Pack resolver, contract, scaffold, and health-check tests | `bun run test tests/skills/ce-packs-resolver.test.ts tests/skills/ce-packs-contract.test.ts tests/skills/ce-setup-pack-scaffold.test.ts tests/skills/ce-setup-check-health.test.ts` | U1, U2 |
| Skill guards | `bun run test:skill-guards` | U1, U2 |
| Types | `bun run typecheck` | U1, U2 |
| Release metadata | `bun run release:validate` | U1, U2 |
| Fresh-agent eval | one `bun run test:skill-eval-cell` run on a host CLI: a consumer skill reads a fixture pack with a working rule and a withheld file, in a task that never mentions status. It passes when the output cites the working rule in the three-part form and does not cite the withheld file | U1 |

The full suite and `bun run test --changed-since=<base>` are not run in this checkout. The maintainer runs that publishing check once on the combined result of all lanes. When the eval cannot run, the report names the host and the exact reason. When it runs and the consumer writes the two-part citation for the working rule or cites the withheld file, the report states R6, R7, or R8 as unmet for that consumer; it is not a pass.

## Definition of Done

- R1 through R11 hold, and AE1 through AE4 are each covered by a passing test.
- Every mechanical check in the Verification Contract ran, with its real exit status reported. The eval ran, or the report names the host and the reason it could not.
- The nine resolver copies are byte-identical.
- No file changed under `skills/afg/`, `skills/ce-optimize/`, the config template, or its pinned fixtures.
- No code from an abandoned approach remains in the diff.
- The work is committed on `afg/pack-evidence` with conventional titles and no model named anywhere.
