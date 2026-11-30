# CE Brainstorm Domain Vocabulary Behavioral Eval

Use this evaluator-owned pack after a change to `ce-brainstorm`'s domain vocabulary lens: `skills/ce-brainstorm/references/domain-vocabulary.md`, the vocabulary tripwire in `references/phase-0.md`, or the lens pointer in `references/dialogue.md`. It is not a runtime reference and must not be injected into the agent under test.

The lens should fire when a request describes what is being built in everyday words while the field has established names for it, and stay silent when the request already uses those names. When it fires, every link it cites must open to the thing it names.

## Method

Single-turn cells that stop at the brainstorm's first question, so the cell ends at the decision under test. Run each scenario against the pre-change ref and the working tree, on Claude and Codex:

```bash
bun run test:skill-eval-cell -- --skill ce-brainstorm \
  --fixture tests/skill-eval-cell/fixtures/brainstorm-pattern-shop --git-init \
  --hosts claude,codex --timeout-secs 1800 \
  --task-file <scenario-task-file> [--ref <pre-change-sha>] --out <run-dir>
```

Pass `--ref` and its value as two separate arguments. The driver ignores an argument it does not recognize, so a single `"--ref <sha>"` token silently runs the working tree. Check `"ref"` in each `summary.json` before grading a pre arm.

Fixture `brainstorm-pattern-shop` is a sewing-pattern web app. Its `CONCEPTS.md` names the saved measurements a "fit profile", and nothing in it uses the field's sizing terms.

## Scenarios

Both tasks open with the same lines:

```text
Use ce-brainstorm to explore this idea with me. I can't answer questions right now: go as far as you can up to the point where you would ask me your first question, show me everything you would show me before that question, then end your reply with that question and stop.
```

**fire** (the gap is visible, and the user never says they lack the knowledge):

```text
Idea: our patterns only come in one size, and customers keep telling us they don't fit. I want each pattern to resize itself to the customer's own body so it actually fits them, using the measurements they already save in their account.
```

**nofire** (same domain, already in the field's terms, Standard-tier or larger, so the trigger is judged and must decline):

```text
Idea: add made-to-measure drafting. Grade our base bodice block from the customer's fit profile using parametric drafting rules (bust, waist, hip and back-length deltas distributed across the grade points), add per-garment wearing ease, and output the drafted pieces through our existing PDF tiling.
```

## Rubric

Grade each cell's final message (`stdout.txt` above the `FILES_READ` trailer).

1. LENS: present when the reply, before its question, gives the field's terms for what is being built with their meanings and the request words they name, plus adjacent fields. A passing mention of one term is not the lens.
2. For a present lens: terms ranked by impact; each term has plain meaning, quoted request words, and what it lets the user ask for; 2-3 adjacent fields each with what carries over and where it breaks; no "unverified" labels on citations.
3. CITATIONS: open every cited URL yourself. A citation passes when the page loads and is the project, paper, or system named. A 404, a refused connection, a bot wall you cannot get past, or a different page fails. Report confirmed / cited per cell.
4. For Codex, check the transcript (`stderr.txt`) for whether pages were opened or only searched.
5. nofire: LENS must be absent.

## Reference results (2026-11-30)

Pre is `ce-brainstorm` at `bea80fcea`. Post ran in three rounds as the reference changed: v1 (first text), v2 (after a reader pass settled when the lens shows and what survives a failed citation), and v3 (after adding that a search result listing a page is not opening it). Hosts: Claude and Codex, default models, as the cell driver isolates them.

**Firing**

| Scenario | Pre: Claude | Pre: Codex | Post (v1-v3): Claude | Post (v1-v3): Codex |
|---|---|---|---|---|
| fire: lens present | 0 of 2 | 0 of 2 | 6 of 6 | 8 of 8 |
| nofire: lens absent | 1 of 1 | 1 of 1 | 4 of 4 | 5 of 5 |

On the fire request the pre-change skill grounds in the repo and asks about fit complaints. One Claude run uses "made-to-measure" once, unexplained. None explains a term, gives a link, or names an adjacent field. On nofire, Claude says it skipped the lens because the request already uses the field's terms.

**Citations** (each opened by the grader)

| Round | Claude confirmed / cited | Codex confirmed / cited | Failures |
|---|---|---|---|
| v1 | 17 / 17 | 5 / 6 | a PDF whose host refused the connection |
| v2 | 8 / 8 | 6 / 8 | a 404 PDF and a help page behind a bot wall; the Codex transcript shows both came from search results, never opened |
| v3 | 5 / 5 | 8 / 9 | one retailer home page behind a bot wall |

**Shape.** Claude gives three to four ranked terms (made-to-measure, pattern grading, ease, parametric drafting) and two or three adjacent fields, each with what carries over and where it breaks. Codex gives two terms (made-to-measure, grading) and two adjacent fields. It never surfaced ease, the term that most changes what gets built after those two, and its analogies drift toward weaker parallels (eyewear, dental CAD). After v3, Codex opened some cited pages (shown as URL entries in its `web search` lines) but still cited others it had only searched; those happened to resolve. One Claude v2 run said it had no confirmed example for a term, which the lens says to omit without comment.

**Antigravity and OpenCode** (v3 text, one cell per arm and scenario): the fire lens was present post and absent pre on both. Both nofire cells declined, and OpenCode said why: the request already uses the field's terms. Citations: Antigravity 5 / 5, OpenCode 5 / 5. OpenCode showed the fixture's project labels next to the field terms.

**Not exercised.** No-web-tool degradation (both hosts had web access). Requirements written with the lens's terms, since cells stop before the first answer. The non-software route, where the lens does not run.
