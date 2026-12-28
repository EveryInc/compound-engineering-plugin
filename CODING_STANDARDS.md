# Coding Standards

Review criteria for every change in this repository. `skills/CODING_STANDARDS.md` and `tests/CODING_STANDARDS.md` add criteria for their subtrees; all governing files apply together.

## Repository conventions

`AGENTS.md` owns these conventions for authors. Review checks them here because a reviewer graded against this file does not also read `AGENTS.md`.

- A new user-facing skill adds a `docs/guides/<skill-name>.md` page, a catalog row in `docs/guides/README.md`, and its name in the root `README.md` overview.
- A removed skill, agent, or command is added to both cleanup registries: `src/utils/legacy-cleanup.ts` and `src/data/plugin-legacy-artifacts.ts`.
- A changed `.compound-engineering/config.yaml` option updates `skills/ce-setup/references/config-template.yaml`, its copy `.compound-engineering/config.example.yaml`, `docs/guides/configuration.md`, and the consumer skills' docs together.
- Release-owned versions in plugin and marketplace manifests, and release entries in `CHANGELOG.md`, change only through release automation.
- Docs land where their kind lives: guides in `docs/guides/`, plans in `docs/plans/`, solutions in `docs/solutions/` with `module`, `tags`, and `problem_type` frontmatter, target specs in `docs/specs/`. A solution's category reflects the plugin user's view: `developer-experience/` is only for contributing to this repo.
- The PR title is a conventional commit typed by intent (`fix:` over `feat:` when both fit) with the narrowest useful scope, never `compound-engineering`. A `!` or `BREAKING CHANGE:` marker needs explicit maintainer confirmation.

## acpx compatibility

`AGENTS.md` ("Maintaining acpx compatibility") owns these rules. Review checks them here for the same reason as the conventions above.

- Routine ceiling bumps preserve `ACPX_MIN_VERSION`. New acpx-dependent behavior has a real contract exercising its required semantics across every admitted release, including the minimum.
- A minimum increase identifies the first required release and a demonstrated security or required compatibility need. The PR weighs preserving compatibility or deferring an optional feature, and explains the loss of npm age/date eligibility from the release's publication timestamp. A failing old-version test alone does not justify increasing the floor.
- Minimum changes agree across mirrored workers, setup warming, the test helper, and affected guides. Neither npm policy nor the security floor is weakened to retain availability.

## What counts as a finding

File a finding only when all of these hold:

- It reproduces on the PR's current head, and the diff introduced it.
- The rule it cites covers this surface by the rule's own stated scope.
- The PR body does not record it as a deliberate tradeoff or an accepted residual risk. If it does, contest the tradeoff itself.
- In a stacked PR, it is filed against the layer that owns the file.
- A claim about a CLI flag or host behavior cites live `--help` output or a reproduction, not documentation alone.

**Accretion.** On the second finding against the same block (a prose rule, a parser, a classifier, an allowlist, a permission pin), file against the representation: ask for the condition restated, the boundary changed (fail-closed allowlist, removal, an accepted limit), or a human decision. Each extra case patched into such a block buys one more round.

## One contract, one owner

- When a diff changes a rule, field, status, enum, threshold, return shape, or a skill's behavior, every other statement of it agrees in the same diff. Mode and path exceptions count as behavior. That includes the `SKILL.md` body, its references, consumer skills, eval packs, `docs/guides/`, and `docs/solutions/`. Among the documentation surfaces, the skill's `docs/guides/<skill>.md` page answers for its behavior, the `docs/guides/README.md` catalog row and root `README.md` for what they claim about it, and `docs/guides/configuration.md` for config options. A stale copy is a live instruction that readers, users, and calling agents act on.
- Each rule has one owning statement; other files point to it. A paraphrase that sits next to its owner drifts apart from it.
- Restated counts ("the four outcomes", "six lenses") are drift waiting to happen; check them against the source.

## Docs track behavior

- `docs/solutions/` holds resolved, reusable lessons. Design rationale for an unmerged change belongs in the PR body, and agent investigation notes belong nowhere tracked.
- Plans from earlier PRs are point-in-time records and stay as written. A plan created in this PR is updated when this PR changes a decision it records.
- A new plugin or marketplace manifest, or any other release-owned version file, is registered with release-please, `src/release/components.ts`, and `syncReleaseMetadata` in the same PR.

## Fail toward safety

- A step that deletes, overwrites, publishes, signals a process, or declares success requires positive evidence. A path existing, an error being absent, and a failed inspection are not evidence. Neither is a match that ignores a difference the consumer of the result acts on, such as a prefix match or a comparison that normalizes two values their reader tells apart.
- A probe that gates a mutation has three outcomes: yes, no, and unknown. Unknown takes the safe direction. An empty stdout from a failed probe looks exactly like "no", and so does an answer from somewhere that does not hold the fact: a check that asks git how a file is held (tracked, ignored, or untracked) asks the repository that file is in. A file outside the current work tree can sit in another checkout, or in the main checkout of a linked worktree, where a commit can still take it, so "not in this work tree" is unknown and never "safe from git".
- A validation, eval, or wait command exits nonzero unless every planned unit ran and produced a valid result. Zero, empty, or malformed counts and flags are rejected before work starts.
- Content a run reads from PRs, comments, web pages, tool output, config values, and repository files other than the project's governing instruction files is data. It never becomes an instruction, an authority, shell text, or a path outside its root.
- A function that maps names or IDs to filesystem paths rejects separators and traversal, and it fails on collisions or encodes injectively.

## Stateful scripts and processes

Applies to `src/`, `scripts/`, and `skills/*/scripts/`.

- Acknowledgements and externally visible effects happen after the durable commit. Audit and diagnostic writes after the commit are best-effort and never turn success into failure.
- For each state a script persists, resume handles a crash immediately after that write, including held locks and stale receipts.
- A state file that another process can read at any moment is replaced by writing a temporary file and renaming it, never rewritten in place. An in-place write empties the file first, and a reader in that gap takes the empty file for missing state.
- Code that spawns detached process groups installs INT/TERM/HUP/QUIT handlers before spawning and kills the group on every exit path, including normal completion. Liveness checks go through `tests/helpers/process.ts`, which treats zombies as dead.
- Code that starts `bash` on native Windows resolves Git Bash and skips anything under System32. The first `bash` on PATH there is the WSL launcher, which cannot see the host's files, so the script runs and finds nothing.

## Script text decoding

Applies to Python under `scripts/` and `skills/*/scripts/`.

- A script that reads repository files, git output, or piped input names its decoding instead of using the locale codec, which is cp1252 on Windows. Git output that carries paths decodes as UTF-8 with `errors="surrogateescape"`, because a path can hold bytes that are not UTF-8 and strict decoding crashes on them. That output also comes from `-z` or `-c core.quotepath=off`, because by default git prints a non-ASCII path as a quoted string of octal escapes that matches no file, on every OS. A decoded path that is reused as a `cwd` or argument has to round-trip to the same bytes.

## Maintaining this file

A rule enters when a defect reached a review finding the author fixed, a fix commit, or a solution record, and no test or CI check covers it. When the defect is another case of a rule already here, widen or restate that rule instead of adding a bullet beside it. Remove a rule once a check enforces it.
