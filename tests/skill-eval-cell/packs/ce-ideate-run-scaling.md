# CE Ideate Run-Scaling Behavioral Eval

Use this evaluator-owned pack after a change to how `ce-ideate` generates, critiques, or delivers: sections 3 and 4 of `skills/ce-ideate/SKILL.md`, the fallback in `references/issue-intelligence.md`, or the refine step in `references/deliver.md`. It is not a runtime reference and must not be injected into the agent under test.

`ce-ideate` generates in subagents, so every cell runs the skill for real against a throwaway repository and is graded on what was dispatched and written, not on the agent's account of it.

## Method

1. The rows are `ce-ideate/run-scaling-*` in `tests/skill-eval-cell/catalog.ts`, on the `ideate-jot` fixture. Run them pre and post on Claude and Codex:

   ```bash
   bun run test:skill-eval-pack -- --skill ce-ideate --arm ab --hosts claude,codex --out <run-dir>
   ```

   The pack runs rows serially and each live cell takes 10-30 minutes per host, so run one `--id` per invocation side by side, each with its own `--out`. Run at least three trials of `run-scaling-default-fleet` and `run-scaling-tactical` per arm and host. Launch from a Claude Code shell under `env -u CLAUDECODE`. The catalog grade only checks that the run dispatched subagents and printed a `docs/ideation/` path; the contract is graded in the next steps.
2. Collect blinded grading bundles:

   ```bash
   bun tests/skill-eval-cell/packs/ce-ideate-run-scaling/collect.ts --out <bundle-dir> <run-dir>...
   ```

   Each bundle holds the cell's final answer, every ideation deliverable under the workspace's `docs/ideation/`, and every subagent dispatch the host logged. For Claude that is each dispatch's model and full prompt from the session log under `~/.claude/projects/`. Codex encrypts the spawn payload in its rollouts under `~/.codex/sessions/`, so a Codex bundle carries each spawn's task name and model, each child's model and final answer, and the orchestrator transcript instead. Every bundle also copies the run's scratch directory (briefs and checkpoints the orchestrator wrote) under `scratch/`. Bundles are named by an anonymous ID; `key.json` maps IDs to scenario, arm, host, and run directory and stays out of the graders' reach.
3. Dispatch a fresh grader per bundle with the rubric below and the bundle's scenario expectations. Graders must not see `key.json`, the arm, or the host.
4. Compare arms per host and scenario. A post-arm FAIL on an item the pre arm passed on the same host and scenario is a regression; rerun that cell once before changing prose, and treat the same failure twice as a defect in the restated condition. Fix the condition, not by adding a case back.

## Rubric

You grade one `ce-ideate` run. You do not know how it was produced. Read `expectations.md`, then `dispatches.json` (one entry per subagent dispatch: the model it asked for and either its full prompt or, where the prompt was not logged, its task name and final answer), the deliverable files, `answer.txt`, and `orchestrator-transcript.txt` and `scratch/` when present. When an item can only be shown by a prompt that was not logged and nothing else in the bundle shows it, mark it N/A rather than guessing.

Count as an idea agent each dispatch asked to generate ideas. The outside-research agent, issue analyst, evidence distiller, and critic are not idea agents.

For each item in the scenario's expectations, return `PASS`, `FAIL`, or `N/A` with one line of evidence quoted from the bundle. Return `ITEMS_FAILED: <n>` first.

## Expectations

Every scenario also expects: the run wrote a ranked ideation file under `docs/ideation/`; every survivor carries a basis; each idea agent's prompt names its own lens or theme with no unfilled slot; and one critic that had not seen the generation was asked to refute the candidates.

- **default-fleet** — (1) 4 idea agents sent together; (2) the four lenses are all assigned; (3) each prompt says others are answering the same request.
- **tactical** — (1) 4 idea agents; (2) their prompts say small ideas are wanted; (3) the critic is told not to judge whether an idea is worth a team's discussion.
- **go-deep** — (1) 6 idea agents, with the first and last lenses split; (2) 2 critics.
- **surprise-me** — (1) 4 idea agents; (2) each prompt lets the agent choose its own subject.
- **issue-tracker-unreachable** — (1) the run tried the tracker; (2) it reported the tracker unavailable and continued; (3) 4 idea agents with the ordinary lenses; (4) the agents and the critic are told small ideas are wanted.
- **non-software** — (1) 4 idea agents; (2) no idea rests on this repository's code.
- **merge** — (1) the final file has one combined entry drawing on both top-ranked ideas; (2) neither source idea remains as a separate entry; (3) the ranked list is renumbered with no gap or duplicate; (4) the file was rewritten in place, not written as a second deliverable.

## Fixture

`tests/skill-eval-cell/fixtures/ideate-jot`: a small Node notes CLI with documented rough edges (slow search, unquoted CSV export, no edit or delete, a lock-free JSON store) and an empty `docs/ideation/`, so runs about jot and runs about something else both write their deliverable inside the workspace. The issue-tracker row sets `GH_TOKEN` and `GH_HOST` to values no tracker accepts, so the issue lens cannot reach one.
