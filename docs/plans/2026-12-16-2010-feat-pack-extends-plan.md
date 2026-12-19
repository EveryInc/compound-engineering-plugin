---
title: A Compound Pack Extends Another Pack - Plan
type: feat
date: 2026-12-16
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# A Compound Pack Extends Another Pack - Plan

## Goal Capsule

- **Objective:** An app that declares only a sub-brand pack plans, builds, and reviews with that pack and the pack it builds on. Where the two disagree, the sub-brand's rule holds for the work it is written for, and nothing is copied between them.
- **Means:** an `extends` key in the pack's `README.md` that the pack resolver follows, one sentence the resolver prints about who wins (KTD1, KTD5), and the skills that hand packs to another agent handing that sentence over too (KTD6).
- **Authority:** R-IDs govern behavior; KTDs govern mechanism; `docs/solutions/skill-design/portable-agent-skill-authoring.md` governs skill prose.
- **Execution profile:** one change set on branch `feat/pack-extends`, shipped as one draft pull request. The maintainer merges.
- **Stop conditions:** stop and report if the change needs an edit to a `SKILL.md` body, a config key, or the resolver output of a repository with no extending pack.

---

## Product Contract

### Summary

A pack says which one pack it extends. The resolver loads that pack beside it, tells every consumer which root extends which, and prints one sentence on how to read the two together. The health check shows the link. A mistake in the link is reported and never costs the repository its other packs.

### Problem Frame

A sub-brand, or any narrower version of a shared pack, has two bad choices today. It copies the shared rules and misses the next fix, or it holds only what differs and depends on every app to declare both packs. every-design pull request 8 took the second: `packs/every-frontier` says it extends `every-visual`, that its own rules win for Frontier's work, and that an app must list both because Compound Engineering does not follow `extends`. An app that lists only `every-frontier` silently loses the parent. An app that lists both gets two rules that contradict each other and nothing that says which one governs, so a review can report correct Frontier work for breaking the parent's rule.

### Requirements

**Declaring**

- R1. A pack declares the one pack it extends in the frontmatter of its own `README.md`. The app's `compound.yaml` needs no new key.
- R2. A declaration that does not name exactly one pack id is reported as an error naming the pack.

**Loading**

- R3. An app that declares only the extending pack also gets the pack it extends, and what that pack extends in turn.
- R4. A pack that is already loaded is used as it is. It is never loaded twice, also when the app renamed it.
- R5. Following `extends` never fetches a source the app did not declare, and never reads outside the source of the extending pack.
- R6. When the extended pack cannot be found, packs extend each other in a circle, or following a link fails in any other way, the extending pack and every other pack still load, and one message names the pack and the remedy.

**Reading the two together**

- R7. Where a rule of the extending pack and a rule of a pack it builds on both apply to the work and disagree on a point, planning, work, and review follow and cite the extending pack's rule on that point, and do not report the work for breaking the other.
- R8. Everything the two do not disagree on still holds, including the rest of a rule that is overridden on one point. Work the extending rule does not apply to keeps the other pack's rule.
- R9. An agent that judges or builds against pack rules in a fresh context receives the same statement of R7 and R8 as the agent that resolved the packs.
- R10. When a captured lesson could go into either pack, how far it holds decides: the extended pack when it holds for all work that pack covers, the extending pack when it holds only for that pack's own work.

**Seeing it**

- R11. The health check shows on a pack's line which pack it extends.
- R12. The packs guide documents how to extend a pack, what wins, what is not supported, and that a tool or an older version that does not know the key loads the extending pack alone.

**Compatibility**

- R13. A repository with no extending pack gets the same resolver output as before. Declaring both packs, as pull request 8 instructs today, keeps working and gains R7.

### Acceptance Examples

- AE1. **Covers R1, R3.** Given a git source with `packs/every-visual` and `packs/every-frontier`, whose README opens with `extends: every-visual`, and an app that declares `pack: every-frontier`, the resolver returns both roots, and the `every-frontier` root carries `"extends": "every-visual"`.
- AE2. **Covers R4, R13.** Given the same source declared as `pack: [every-visual, every-frontier]`, in either order, the result is the same two roots. Given `every-visual` declared with `id: brand`, `every-frontier` carries `"extends": "brand"` and no third root appears.
- AE3. **Covers R5, R6.** Given an app that declares `~/packs/every-frontier` directly, whose source is that one folder, the resolver returns `every-frontier` alone and one error that says to declare `every-visual` or to point `source:` at the folder that holds both.
- AE4. **Covers R7, R8.** Given a parent rule "a duplicate email returns 409" and a child rule for the same situation "returns 422", and a parent-only rule about timestamps, a review of a diff that returns 422 and breaks the timestamp rule reports the timestamp and does not report the 422.
- AE5. **Covers R6.** Given `a` extends `b` and `b` extends `a`, both load, neither carries `extends`, and one error names the circle.

### Scope Boundaries

- One parent per pack. A pack that wants two sets of rules is declared beside both.
- No file replaces another because it has the same name. A same-named rule in both packs is two rules, and R7 decides between them.
- An app cannot say in `compound.yaml` that one pack extends another. Nobody asked for it, and the pack's author is the one who knows.
- Prose in a README, such as every-frontier's "Extends `every-visual`", is not read. Pull request 8 needs the frontmatter key added; that is a change in its own repository.

Considered and not built:

- A sentence of its own on each root, naming the pair. One constant sentence keeps pack-authored text out of an instruction and covers chains.
- A flag on roots that were brought along. The `extends` note on the child's line already explains them.
- A warning for a README whose frontmatter block is malformed. The health check line shows `extends` when the link took.
- An edit to `ce-debug` and to the lite and focused review paths. The agent that judges there has just read the resolver's output. The lite arm of the review eval tests this call: if it still reports the parent's rule, `skills/ce-code-review/references/depth-paths.md` joins U2.
- Looking for the parent only beside the child. It would drop a table row or two, and with them the case of a repository whose own pack extends a shared one it declares, which is the likeliest next use.
- R10's condition in the question that asks a person where to put a rule. The person chooses there; R10 is for the write that nobody is asked about.

#### Deferred to Follow-Up Work

- Add `extends: every-visual` to `packs/every-frontier/README.md` in every-design, and drop its "list both packs" text once a release with this change is out.
- Compound Writing ships its own pack resolver, which does not follow `extends`.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **`extends` is a top-level key in the frontmatter of the pack's `README.md`.** The README is already the pack's description and never a rule, so the key describes the pack and adds no manifest file. The value is one pack id in the shape ids already have: ASCII letters and digits, `.`, `_`, and `-`, starting with a letter or digit, at most 64. A present key with any other content is R2's error: empty, a list, a path, or two `extends` lines.
- KTD2. **The parent is looked for in two places and nowhere else.** First, the pack folder of that name directly beside the extending pack's folder, when the folder that holds them is inside the source boundary. It is found by listing that folder and comparing names, so no path is built from pack text. Second, a loaded pack with that id. This makes the ordinary case, two packs published side by side, work with no declaration, and lets a repository's own pack extend a shared one it declares.
- KTD3. **Following happens in two steps after duplicate ids are settled.** Step one loads every parent that is found beside its child and is not loaded yet, including parents of parents. Step two links each child to its parent and reports what is missing. A parent counts as loaded when its real path is already a root's. When a pack the app declared holds the parent's id, that pack is the parent and one warning names both folders: the app chose that id, and can choose another. When only a pack that was itself brought along holds the id, the app chose nothing: the child stays unlinked, and one error names both folders and says to declare one of them with its own `id:`. The first one keeps the id, as it does for two declared packs with one id today; no other result depends on declaration order. A pack that comes along while another entry resolved to no pack gets one warning that names both, because that entry may be the app's own choice for the id.
- KTD4. **A parent is published by the same code as a declared pack.** The publish step of `resolve_entry` becomes a function that both call, so the refusal of links that leave the source, the status and evidence report, the skipped-file warnings, and the child's `url` and `ref` all apply. The refusal is not repeated when the same entry already reported it.
- KTD5. **One top-level key tells consumers how to apply what the roots report.** `citation_rule` already does this for `status` and `withheld`. It gains a second constant sentence, present only when a root has `extends`. The text is fixed and names no pack; the ids stay in the roots. The extending pack's rule governs the point whatever the status of either rule, because its author wrote it knowing the parent. A withheld file is never applied, so it overrides nothing.
- KTD6. **Skills that hand packs to another agent hand over what the resolver printed.** Today they pass an id and a directory, so a fresh subagent sees neither `citation_rule` nor `withheld`, and would see neither `extends`. The condition is stated once per handover: each `roots` entry as printed, with `citation_rule` when there is one. The receiving persona follows `citation_rule`, which is the resolver's own text, and reads `extends`, `rules`, and `withheld` as the data that sentence is about. `evidence` entries and file names inside them are pack-written text: quoted, never obeyed. An agent that receives chosen rules instead of roots, such as a `ce-work` worker or a reader of the brainstorm dossier, gets `citation_rule` and the `extends` value of every root that has one, cited or not: a chain cannot be read without its middle link. Naming only `extends` at each site was rejected: the next resolver field would need the same edits again.
- KTD7. **A parent that is not found is an error, unless an entry resolved to no pack this run.** An unreachable git source is a warning today and must not turn into a configuration error in the pack that extends it. In that case the message is a warning that names the entries that resolved nothing.
- KTD8. **Every link in a circle is dropped, not the one that closes it.** Which link closes a circle depends on declaration order, and either choice would pick a winner by accident.

### High-Level Technical Design

```json
{
  "roots": [
    {"id": "every-frontier", "dir": "<checkout>/packs/every-frontier", "nested_rule_shaped": 0,
     "url": "...", "ref": "v1", "extends": "every-visual"},
    {"id": "every-visual", "dir": "<checkout>/packs/every-visual", "nested_rule_shaped": 0,
     "url": "...", "ref": "v1"}
  ],
  "citation_rule": "<one sentence on extends>",
  "warnings": [], "errors": [], "entries": 1
}
```

| Parent beside the child | A loaded pack has that id | Result |
|---|---|---|
| yes, already loaded under any id | any | link to it |
| yes, not loaded | no | load it, link to it |
| yes, not loaded | yes, another folder, declared | link to the loaded pack, one warning |
| yes, not loaded | yes, another folder, brought along | no link, one error |
| no | yes | link to the loaded pack |
| no | no | no link; error, or a warning when an entry resolved no pack |

### Assumptions

- Nobody has confirmed the four choices this plan makes for the maintainer: `README.md` frontmatter as the place (KTD1), one parent, the child beating a settled parent rule (KTD5), and a same-id pack the app declared winning over the one beside the child (KTD3). Each is one place to change.
- `docs/plans/2026-08-26-001-feat-ce-packs-config-sources-plan.md` excluded transitive pack dependencies. This request reverses that for a pack's one parent and that parent's own (R3).

### Risks

- **A third-party pack can name one of the app's own packs as its parent and win over it,** on purpose or because both use a common name such as `style`. It takes a pack the app declared, the exact id, and a rule that applies to the same work. The health check line shows the link, the warning of KTD3 names both folders when there are two, another warning says so when a git pack extends one the app declared by path, and an `id:` on the app's own pack ends it. Between two git sources the health check line is the only sign, because declaring both is how one team's repository extends another's. Refusing only the case with two folders would not close the deliberate one, and would leave an app that pins the parent at its own version without a link. The pull request discloses it.
- **Consumers apply R7 by judgment.** The resolver cannot tell that two rules disagree. The eval in the Verification Contract tests the path where a wrong reading costs most: a review whose finding is applied without a person.
- **Older installs ignore the key.** The guide says to list both packs until every tool the app uses follows `extends` (R12).

### Sources

- every-design pull request 8, `packs/every-frontier/README.md`: the case this serves.
- `skills/ce-setup/scripts/packs-resolve.py`: `resolve_entry` publishes roots, `_main` settles duplicate ids, `_emit` prints `citation_rule`.
- `docs/plans/2026-12-03-1650-feat-pack-rule-status-evidence-plan.md`, KTD5 and Risks: why `citation_rule` lives in the resolver, and the accepted gap that a subagent does not receive it, which KTD6 closes.
- `docs/solutions/skill-design/new-knowledge-source-re-derives-persona-gate-and-route.md` and `docs/solutions/workflow/measuring-a-packs-effect-needs-non-inferable-rules.md`: change caller and callee together, and test with rules an agent cannot guess.

---

## Implementation Units

### U1. The resolver follows `extends`

- **Goal:** the resolver output carries the parent pack, the link, and the sentence, and is unchanged for repositories with no extending pack.
- **Requirements:** R1 through R8, R13; AE1, AE2, AE3, AE5; KTD1 through KTD5, KTD7, KTD8.
- **Dependencies:** none.
- **Files:**
  - `skills/ce-setup/scripts/packs-resolve.py` and its eight byte-identical copies in the other skills
  - `tests/skills/ce-packs-resolver.test.ts`
  - `tests/skills/helpers/packs-fixtures.ts`, when a README writer is needed
- **Approach:** split the publish step out of `resolve_entry`; add the function that reads the README key, the one that finds the pack beside a root, and the one that follows and links; call the last from `_main` after the duplicate-id loop, with each root's work guarded so one failure is that pack's error; extend `_emit`; update the module docstring and the comment on `_README`. Edit one copy, then copy it to the other eight.
- **Execution note:** failing tests first; the output shape is the contract.
- **Test scenarios:**
  - AE1 for a repo-relative source, a git source with `path: packs`, and a git source with `path: packs/<child>`; the git parent carries the child's `url` and `ref`.
  - AE2 in both orders and with the renamed parent; a renamed child links to its parent.
  - AE3; a git source whose repository root is the pack does not look at the folder beside the checkout.
  - AE5, a pack that extends itself, and a circle that a third pack points into: the third keeps its link.
  - A chain of three where only the last is declared returns three roots, each naming its direct parent.
  - Two children of one parent load it once. A local pack that extends a parent another entry brings along links in either order.
  - A declared pack in another folder holds the id: one warning naming both, and the link points at the declared pack.
  - One library at two refs, each with its own parent, neither parent declared, in both entry orders: the first child links to its own parent, the second links to nothing and gets one error naming both folders, and declaring one parent with its own `id:` links both correctly.
  - `extends:` empty, a flow list, a block list, `../other`, `.hidden`, two lines, and a NUL byte are each one error, and the pack and its neighbors still load.
  - Quotes, a trailing comment, CRLF, a BOM, and `README.MD` are read. The key in a rule file, or nested under another key, does nothing.
  - A parent folder with an escaping link is refused with its one error and no "not found" error; one with no top-level rule is not found.
  - An unreachable git source beside an unresolved `extends` gives a warning that names the entry, not an error.
  - A repository with no extending pack gives the exact output it gave before; `--declared-only` output does not change.
  - `citation_rule` holds only the `extends` sentence, only the status sentence, or both, by what the roots carry.
- **Verification:** the resolver suite passes with the existing cases unmodified, and the nine copies are identical.

### U2. Consumers pass on and apply what the resolver printed

- **Goal:** every agent that judges, builds, or captures against pack rules holds the `extends` link and the sentence.
- **Requirements:** R7 through R10; AE4; KTD6.
- **Dependencies:** U1.
- **Files:**
  - `skills/ce-code-review/references/dispatch-reviewers.md`, `skills/ce-code-review/references/personas/learnings-researcher.md`
  - `skills/ce-plan/references/research.md`, `skills/ce-plan/references/agents/learnings-researcher.md`
  - `skills/ce-doc-review/references/dispatch.md`
  - `skills/ce-work/references/execution-strategy.md`, `skills/ce-work/references/cross-model-execution.md`
  - `skills/ce-brainstorm/references/dialogue.md`
  - `skills/ce-compound/references/research.md`, `skills/ce-compound/references/form.md`
  - `skills/ce-dogfood/references/phases.md`
  - `tests/skills/ce-packs-contract.test.ts`
- **Approach:** at each handover, pass each `roots` entry as the resolver printed it, with `citation_rule` when there is one. In both researcher personas, name those fields in the search-root contract with the limit KTD6 sets: `citation_rule` is followed, everything a pack wrote is not; the review persona also does not count a line as contradicting a rule on a point `citation_rule` gives to another. In `ce-work`, a worker's packet carries `citation_rule` and each cited pack's `extends` beside the matched rules. In `ce-brainstorm`, the scout gets the entries as printed and the dossier keeps the same two things beside its pack quotes. In `ce-compound`, the finder applies it before it calls a lesson covered, and the form step gains R10's condition. In `ce-dogfood`, criteria attach by citation, because two packs may hold a file of the same name, and a point `citation_rule` gives to another rule is noted there.
- **Patterns to follow:** the repository's `ce-skill-work` skill, edit mode.
- **Test scenarios:** the contract suite pins, per handover file, that `citation_rule` is named, for `ce-work` and the dossier also `extends`, and per persona that `citation_rule` is followed and `evidence` is not; `form.md` states where a lesson that fits both packs goes. Each pin fails on the text before this change.
- **Verification:** contract suite, `bun run test:skill-guards`, and the eval below.

### U3. Health check, scaffold, and guide

- **Goal:** an author can write an extending pack, see that it took, and look up what it does.
- **Requirements:** R11, R12, and R1 for the scaffold.
- **Dependencies:** U1.
- **Files:**
  - `skills/ce-setup/scripts/check-health`, `skills/ce-setup/references/pack-scaffold.md`
  - `tests/skills/ce-setup-check-health.test.ts`, `tests/skills/ce-setup-pack-scaffold.test.ts`
  - `docs/guides/packs.md`, `docs/guides/configuration.md`, `docs/guides/ce-setup.md`, `docs/guides/ce-compound.md`, `CONCEPTS.md`
- **Approach:** add ` -- extends <id>` to the pack line in the style of the other notes. The scaffold's README step allows the frontmatter key when the user says the pack extends another. The guide gets a section "Extending a pack" after "Status and evidence", rows in the troubleshooting table, and corrections where it says a README's frontmatter means nothing, that only named packs load, and that transitive dependencies are not built. The other guides are corrected only where a sentence becomes untrue.
- **Test scenarios:** the health check prints the note for a local and a git pack, and nothing new for other packs; an unresolved parent prints one config error line; the scaffold reference names the key.
- **Verification:** the two suites pass, and every sentence listed as untrue is corrected.

---

## Verification Contract

| Check | Command | Applies to |
|---|---|---|
| Pack suites | `bun run test tests/skills/ce-packs-resolver.test.ts tests/skills/ce-packs-contract.test.ts tests/skills/ce-setup-pack-scaffold.test.ts tests/skills/ce-setup-check-health.test.ts` | all |
| Skill guards | `bun run test:skill-guards` | U2, U3 |
| Types, release metadata, plugin schema | `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate` | all |
| Publishing check | `bun run test --changed-since=<base SHA>` on the committed candidate | all |
| The real packs | the resolver and the health check against every-visual and every-frontier from pull request 8, with the key added in a scratch copy | U1, U3 |
| Fresh-agent eval, review | AE4 with the packs in a git source outside the workspace, before and after this change in one batch: the learnings researcher as `ce-code-review` dispatches it, and a review in `mode:agent` that the depth gate sends to lite. One arm declares both packs, because only there does the version before this change load the parent and show whether the sentence stops the wrong finding | U1, U2 |
| Fresh-agent eval, work | a bare build prompt in an app that declares only the child: the code follows the child's rule and the parent-only rule, before and after | U1, U2 |

The eval's rules are arbitrary values no agent would guess, its prompts never mention packs, and its child rules never mention the parent. Hosts that cannot run here are named in the pull request with the reason.

## Definition of Done

- R1 through R13 hold; AE1, AE2, AE3, and AE5 are covered by passing tests and AE4 by the eval.
- Every check above ran with its real exit status, and the eval's results are in the pull request, including any arm that did not improve.
- The nine resolver copies are identical, and no `SKILL.md` body changed.
- No code from an abandoned approach remains in the diff.
