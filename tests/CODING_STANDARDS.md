# Test and Eval Coding Standards

Criteria for `tests/**`, including `tests/skill-eval-cell/`, on top of the root `CODING_STANDARDS.md`.

## Suite mechanics

`AGENTS.md` ("CI and Quality Gates") owns these rules and the throwaway-repo rule under "Hermetic tests". Review checks them here because a reviewer graded against this file does not also read `AGENTS.md`.

- A test file never depends on another file's leftovers, and it writes only inside its own `mktemp` directory. The suite runs files in parallel worker processes.
- A flaky `TimeoutError` is not answered with a `retry` count: a retry runs inside the same wedged worker, and `scripts/run-tests.ts` already re-runs timeout-only failures in a fresh process.
- No test or script pins a worker count.
- A test file is split or sized by its measured run time, not its line count.

## Guards that can fail

- Each new contract pin or eval grade can fail: it goes red on the regressing variant, and the PR shows that or the reviewer can see it from the assertion. A guard that cannot fail reports false safety and costs more than a missing one.
- A pin reads the file or field that owns the rule, not a concatenated corpus. Its needle does not also match the task prompt, a negation (`commented` inside `non-commented`), or neighboring text.
- A fake of an external service behaves as the real one does wherever the decision under test could depend on it. It returns every field the real service returns, whether or not the code reads it yet; it changes the state a real write would change; and it can fail the way the real one does, so code that promises to go on when a read fails is tested with the service not answering at all, and not only with a not-found answer. A fake shaped only by what the code reads cannot show what the code forgot, and one that can only say found or not found cannot show what an outage does (`docs/solutions/skill-design/unattended-landing-gates-fail-on-assumptions-their-fake-shares.md`).

## Evals

- A grade for a mutation or for an action the skill must take (a commit, a push, a dispatch, a handoff to another skill) checks an artifact the model cannot author: commits since the seed revision, workspace bytes, or shim and handoff-probe logs. Trailers and narration alone let a regression grade itself green.
- A read-only probe that stops at one gate may grade the value it declares (`declared`), because that value is the decision under test. It never stands in for an action: a row whose claim is that something happened runs live and grades the artifact.
- A row that requires a read (`files_read_post`) and also tells the agent where to stop names that stop with the gate the skill itself places after the read, in the skill's words. A stop the row author phrases as a boundary of their own, such as "before reading the handoff", makes capable hosts stop before the required reference, and the row then fails for a reason other than the skill.
- A forbidden call fails loudly under the shim and is graded from the shim's log.
- A row whose expected answer is a block, a refusal, or a deferral also grades the reason the answer must give. A host that cannot do what the task needs, such as find a file in a read-only cell, gives the same answer for a different reason and would pass.
- A row's expected answer holds on every host the row can run on. When the answer depends on a fact about the host, such as its model family, the task states that fact instead of asking the agent to find it. A row that leaves it to the host fails on some hosts for a correct answer.
- The arms of a comparison get the same request and the same scope, and differ only in what is under test, such as whether the skill is supplied. An arm graded against criteria its own task never asked for loses for a reason other than the skill.
- `baseline_ref` is an immutable SHA reachable from `main`. A row that grades behavior the baseline lacks is `post_only`.
- A scenario for a skill or prompt asset that another skill invokes passes exactly what that caller passes, including what the caller resolves before invoking it (a mode token, a scope, the artifact root or search roots), and nothing more. A missing caller fact changes where the agent looks, so an arm can fail or diverge for a reason other than the change under test (`docs/solutions/skill-design/callee-skill-evals-need-caller-shaped-tasks.md`).
- A fixture repository is in the state the flow under test runs in, including which branch holds the change and whether that change has merged. A flow that runs before its change merges gets a fixture with the change committed on a feature branch. A fixture that puts everything on the default branch cannot fail a rule that reads the default branch.
- A fixture's documents (notes, logs, issue text) agree with what its code does when run, including failure rates and units. Hosts run the fixture to check the story, so a mismatch outweighs the variable the row tests and confounds both rows of a target-and-control pair.

## Hermetic tests

- Child processes get an environment built from an allowlist, or one with every harness, proxy, and session variable scrubbed (`CODEX_*`, `CLAUDE_*`, `HTTP_PROXY`).
- Fixture repos set branch name and signing explicitly, and fixtures that walk or snapshot repo trees after commits or local pushes disable Git background auto-maintenance and auto-gc through a fixture gitconfig file reachable by local remotes (not only `GIT_CONFIG_COUNT`, which `git push` strips before spawning `git-receive-pack`, and not `GIT_CONFIG_GLOBAL=/dev/null`, which leaves Git's built-in defaults enabled). Tests that depend on permissions account for running as root.
- Tests synchronize on observable state, never a fixed sleep.
- A test that runs a bundled script that inspects a repository points it at a throwaway repo.

## Subprocess budgets

- A file that spawns subprocesses sets a file-level `setDefaultTimeout`.
- Each subprocess scenario is its own case (`test.each`), not one iteration of a loop inside a single test.
- No per-test override is lower than the file default.

## Settled: answer with the standard

- Requests to replace a string pin with a fresh-agent eval: behavioral evals are best-effort evidence, not CI (AGENTS.md "What belongs where").
- Timeout raises without a reproduction or timing: answer with the measured run.
- Repo conventions applied to fixture content: fixtures model other repos.

## Maintaining this file

The root file's "Maintaining this file" sets the bar. A new case of a rule already here widens or restates that rule instead of adding a bullet beside it.
