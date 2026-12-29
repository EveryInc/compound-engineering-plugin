# Skill Coding Standards

Criteria for `skills/**` instruction prose, on top of the root `CODING_STANDARDS.md`. The standard these enforce is `docs/solutions/skill-design/portable-agent-skill-authoring.md`; the review procedure (classifying findings, Change/Verify/Consider, output shape) is `.agents/skills/ce-skill-work/references/review-skill.md`. Bundled scripts under `skills/*/scripts/` get ordinary code review under the root file.

## What a finding is here

- A gap in the goal, the done condition, or the safe failure direction.
- Over-prescription that degrades degrees of freedom.
- A mechanism at the wrong owning layer:
  - commands prescribed in a skill that delegates that work;
  - repeated command blocks where one parameterized recipe would decide the same behavior;
  - a model-invoked description that opens with identity boilerplate or catalogs one branch, a category opener that omits the distinctive mechanism, or a quoted-utterance catalog on a model-invoked skill;
  - per-step done checks that protect no fragile gate;
  - repeated ask-first gates that do not each mark a different external, destructive, scope, or user-only boundary;
  - a rule placed where it will not fire;
  - a Claude-only construct in a cross-host skill;
  - a rendering that breaks on another harness.

A case a stated condition already covers is not a finding; answer it with the condition. Before filing "what if X", read the rule's condition and check whether it decides X; if the condition is wrong or missing, file that. Request every fix as a condition or an owning-layer move. A block restated to the standard is the expected shape of an edit when the restatement covers every path the old text served; checking that coverage is the review.

## Routes and loading

- Every route ends in a result, a routed action, a required question, or a blocker. That includes pipeline, headless, lite, no-artifact, and failure paths. Routes reachable without a user end without a blocking question, and they report success only on positive evidence.
- A gate that accepts an artifact, file, or recorded phrase as proof that a required step happened also requires that proof to come from outside the run it gates. A run that can write its own receipt can approve itself, so evidence this run wrote or edited does not open the gate.
- A condition that decides a mutation, an ask, or the next route is in always-loaded prose, or it is read before the first step it governs. Reference pointers often go unread on Codex.
- A contract that several paths depend on lives in a reference every one of those paths reads.
- A verdict or next route for a case is stated only by the block that owns that decision. A block that owns something else, such as how deeply to read or another rule's exclusions, says the case is outside it and leaves the verdict to the owner. A second flat verdict competes with the owner, and agents follow the one they met first. See `docs/solutions/skill-design/a-verdict-stated-outside-its-owning-block-competes-with-it.md`.
- A rule about how to name, format, or place something also says that it is not a reason to create that thing, when another block decides whether it should exist. Agents read a rule about an item's shape as a prompt to add the item. An eval of such a rule compares how many items each arm produced, because a check of the shape alone passes the extra ones.
- When a run ends in a structured result whose fields one block lists, everything the skill requires the run to report is a named field in that list. A report rule stated only in another block does not reach the result on Codex, which returns the listed fields. See `docs/solutions/skill-design/a-report-rule-outside-the-return-field-list-is-dropped-on-codex.md`.
- A step that gathers input for a runnable command comes before that command's block, and the command shows a slot for the input. Agents run a command block when they reach it, so a step placed after the block is often skipped.
- A blocking question offers at most three explicit options and no explicit "Other", because Codex's question tool renders no more and adds its own.

## Cited sources

- A rule that requires the agent to open or check a web page before citing it also says that a search result listing the page does not count as opening it. Without that clause Codex cites pages it only saw in search results, dead links included (`docs/solutions/skill-design/web-citations-need-search-results-excluded.md`).

## Handoffs

- When a diff changes one side of something two files must hold alike, the other side changes in the same diff, or a parity test pins both. That covers what a skill accepts, rejects, emits, or returns, where every caller and callee changes, and one copy of a mirrored block (the code-review/doc-review workers, the ce-pov copies, paired references), where the twin changes identically. Each invocation of another skill says how control resumes.
- When a job starts a flow that also runs on its own, such as a reference one mode follows that another mode now hands off to, the flow's own text decides for the started case each thing it assumes about running alone. That includes which tree it reads as the truth, who prints the final report, and who commits. A change to the caller alone leaves the flow applying those rules where they do not hold.
- A dispatched subagent's prompt carries every input its steps name:
  - the persona text;
  - the governing project and scoped instructions for files it may change;
  - the skill directory's absolute path when it reads skill files;
  - the user's constraints;
  - artifacts already on disk.

  A fresh subagent inherits none of the parent's context. The dispatch also says what happens on capacity backpressure versus other failures.
- Prompts and documents go to peer CLIs on stdin or as a file, so they never hit the OS argument limit.
- When text must reach another skill's output intact, such as a section of a PR body, the caller composes it and passes it to be rendered verbatim. Text passed as loose context is the callee's to rewrite, and a callee that sees only the handoff drops part of it on Codex. See `docs/solutions/skill-design/portable-agent-skill-authoring.md`.

## Git and targets

- A step that commits, stashes, switches branches, or pushes keeps pre-existing user changes, including staged and untracked files, out of its result, and restores exactly what it saved.
- The target (host, owner, repo, PR, ref) is resolved once and passed to every read and mutation. A bare `gh` or `git` call falls back to the checkout, which is the wrong repo for forks and Enterprise hosts.
- The default branch and remote are stated as conditions ("the default branch on its tracking remote; unknown means create a branch"), never as literal `main`, `master`, or `origin` and never as an enumerated list of fallback commands.
- In a runnable template, a placeholder filled from branch, PR, or remote metadata is double-quoted, and positional git refs follow `--`.

## Temp directories

The authoring statement is "Temp directories" in `docs/solutions/skill-design/portable-agent-skill-authoring.md`; review checks:

- A directory that something must rediscover without being handed its path (a later invocation that resumes state, attaches to a live session, or polls a job it did not start) is created under the scratch-root preamble copied from a shipped skill. Only a known root makes it findable.
- A directory whose absolute path is passed to everything that uses it, including a worker the run starts and later polls, may be a unique `mktemp -d "${TMPDIR:-/tmp}/<name>-XXXXXX"`. It is created private (0700) and atomically, so moving it under the scratch root adds no privacy. Asking for that move is not a finding.
- A temp path that leaves Bash as text (printed for the agent's file tools, or written into a subagent brief or a prompt file) is converted with `cygpath -m` when `cygpath` exists. Git Bash rewrites a `/tmp` path only when it is an argument to a native program; native tools that receive it as text resolve it to `<current drive>:\tmp` (#2180).
- No skill creates a temp directory with a fixed name or a name from an optional tool such as `openssl`. Two runs then share a path, or a missing tool collapses every run onto one.

## Edits that move or shrink text

- On a relocation, condensation, or size pass, every guard, scope word, quantifier, and safety cue in the old text has an equivalent in the new text. Shortened rules drift into absolutes that forbid paths the original allowed. See `docs/solutions/skill-design/size-driven-skill-restructure.md`.
- An absolute ("always", "never", "only") that a valid case elsewhere in the skill or its consumers contradicts is restated as the condition.

## Settled: answer with the standard

These were accepted case by case before the August 2026 standard. Today they are answered by the rule named, not fixed:

- One more mode, flag, or path-spelling case added to a block that states its condition: answer with the condition (AGENTS.md "State conditions, not procedures or cases").
- A callee's commands re-specified inside a delegating skill: answer with the owning layer (`skill-gates-state-conditions-not-prescribed-git-commands.md`).
- Read-only or tool-less hardening of a cross-model peer beyond what the skill states: answer with the accepted residual. Consent before sending content to a provider the user has not approved is still a finding.

## Maintaining this file

The root file's "Maintaining this file" sets the bar. A skill-authoring practice is stated in `docs/solutions/skill-design/portable-agent-skill-authoring.md`. This file holds only the check a reviewer applies to a diff, with a pointer to that statement, as "Temp directories" does.
