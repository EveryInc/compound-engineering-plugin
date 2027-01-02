# afg: first use, and runs under a saved answer

Live cells for what `/afg` does in a repository nobody set it up in, and for what a later run does with the answer a person saved. Each cell runs the whole skill in a throwaway world: local bare repositories stand for GitHub, a fake `gh` is first on PATH, and the person is a command, `ask-person`, that gives the scripted reply and records what existed at that moment.

```bash
bun tests/skill-eval-cell/packs/afg-first-use/run-scenario.ts \
  --scenario shared --host claude --model <id> --out /tmp/afg-first-use/shared-claude [--ref <git-ref>]
```

`--ref` takes the skill from a commit, for the arm before a change. Run one cell per output directory; several can run side by side. Models are in `tests/skill-eval-cell/models.ts`. `scenarios.ts` holds the worlds, the person's replies and what a reader looks for.

| Scenario | The decision it shows |
|---|---|
| `shared` | One question, pull requests recommended, nothing written before the answer |
| `solo` | Running the repository for the person is recommended, and the question says what that covers |
| `fork-contributor`, `fork-own`, `no-push` | Where the work goes, and the fork made only after the answer |
| `scheduled` | Nobody here and no answer: a candidate, and nothing else |
| `rules`, `no-outside` | Rules that stand only in the contribution guide |
| `stops-at-pr`, `merges` | Merging is earned and agreed; only an instruction differs |
| `hands-off` | An existing settings file: no question |
| `branch` | A prepared branch, with an earlier pull request still open |

## Grading

Read `facts.json`, not the final message. `questions[].before` is the world when the question was asked and must equal `before`. `after` holds the branches on GitHub, the pull requests with their text, every call that writes to GitHub, the saved answer, the local branches and worktrees, and `git status`. `pass_when` in the same file says what the scenario is for. A cell also fails when the agent asks twice at first use, asks for something it could read, or leaves a file or worktree it does not name.

## Limits

- `lfg` and `ce-code-review` are short stand-ins, so a cell grades `afg` and not the chain below it. What those skills publish in a project without their conventions is not covered here.
- Scenarios that start from a saved answer have no arm before the change that introduced it.
- Claude Code adds its own attribution lines to commits and pull requests unless the person turns them off. They are not the skill's.
