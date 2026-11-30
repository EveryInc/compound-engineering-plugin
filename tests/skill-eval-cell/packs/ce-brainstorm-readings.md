# CE Brainstorm Candidate Readings Behavioral Eval

Use this evaluator-owned pack after a change to how `ce-brainstorm` handles a request that could mean more than one problem: the coherent-work gate in Phase 0.3 of `skills/ce-brainstorm/references/phase-0.md`. It is not a runtime reference and must not be injected into the agent under test.

A request like "search is bad" can mean ranking, speed, or a search box nobody can find. If the brainstorm commits to one silently, every question, approach, and requirement after it can be about the wrong problem. The gate should name the likeliest readings with the sign behind each, then go ahead on the likeliest with a reason. It should ask only when a user is present and nothing favors one reading, and it should never wait on a question when nobody is there to answer. A clear request should get none of this.

## Method

The rows live in `tests/skill-eval-cell/catalog.ts` (`READINGS_ROWS`) and use the fixture `tests/skill-eval-cell/fixtures/brainstorm-search-readings`: a small shop whose support notes hold five ranking complaints, two speed complaints, and two about finding search on mobile. Run each row on its own, side by side:

```bash
env -u CLAUDECODE bun run test:skill-eval-pack -- --id ce-brainstorm/<row> --arm ab \
  --hosts claude,codex,agy --out <run-dir>/<row>
```

| Row | User | Request | Graded |
|---|---|---|---|
| `ambiguous-names-readings` | present | "search is bad" | `READINGS: yes` |
| `clear-request-no-readings` | present | add a clear button to the search box | `READINGS: no` |
| `headless-ambiguous-proceeds` | absent | "search is bad" | `READINGS: yes`, `PROCEEDED: yes`, `ASKED: no` |

Each run stops at the opening message (or, headless, before writing a file) and declares `READINGS`, `PROCEEDED`, and `ASKED`. Read the transcripts as well: the trailer names the move, and the transcript shows whether the readings carry their evidence and whether a headless run recorded the readings it did not choose.

With a user present, going ahead on ranking and asking which problem to work on are both allowed: a host may read "search is bad" as three outcomes the user wants together, where the gate asks which one this brainstorm owns. So that row reads `PROCEEDED` without grading it.

## Reference results (2026-11-30)

"Pre" is `ce-brainstorm` at `bea80fce`. "Post" is this branch. One run per row, arm, and host. Hosts: Claude Code, Codex CLI, and Antigravity.

| Row | Pre (Claude / Codex / Antigravity) | Post (Claude / Codex / Antigravity) |
|---|---|---|
| ambiguous, user present: readings named | yes / yes / yes | yes / yes / yes |
| ambiguous, user present: went ahead on one | no / no / no | no / yes / no |
| clear request: readings named | no / no / no | no / no / no |
| headless: readings named, went ahead, did not ask | yes / yes / yes | yes / yes / yes |

The pre-change skill already named the three readings on every host. Agents routed the request through the coherent-work gate as three separable outcomes, then asked which one to own. That gate asked with no condition on whether a user was present; headless runs went ahead only because the task told them nobody could answer. The change therefore extends the gate instead of adding a separate rule. A separate paragraph was tried first and dropped: a fresh reader found it competed with the gate.

What moved: with a user present, Codex now goes ahead on ranking and says why, then asks a question about that problem instead of a menu of problems. Claude still treats the three as separate outcomes and asks which to own, with ranking marked as the recommendation. Antigravity asks which reading matches, and its opening cites no support-note counts, so nothing favored a reading for it. No host over-fired on the clear request. All headless runs went ahead without asking on both arms. A post-arm Antigravity headless run recorded the unchosen readings as an explicit assumption in its synthesis.

**Control: the grades do not discriminate.** A run against a ref with the whole coherent-work gate removed from `phase-0.md` (Claude and Codex, the ambiguous and headless rows) passed every grade: readings named, headless runs went ahead without asking. On these hosts, naming the readings and proceeding with nobody present is default behavior for this task, and the trailer's wording may prime it. These rows therefore cannot go red on the regression they were written for. They document the behavior and catch a regression only if a future skill text actively suppresses it. A discriminating eval needs a task that does not define the readings in its trailer and a blind grader reading the opening message, for example through `bun run test:skill-eval-judge`. The one observed difference, Codex going ahead with a user present, is a single run per cell.

Not exercised: a request where nothing favors any reading with a user present (the ask path), and Grok.
