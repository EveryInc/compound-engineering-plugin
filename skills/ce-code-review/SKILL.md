---
name: ce-code-review
description: "Review a named diff or PR for bugs, regressions, tests, and standards. Use when asked to review code or when a shipping skill needs a review receipt. Use when asked to apply this review's findings locally. Use ce-resolve-pr-feedback for feedback already left on a PR."
argument-hint: "[mode:agent] [apply:local] [blank to review current branch, or provide PR link]"
---

# Code Review

Help the caller deliver a correct change within the agreed scope. Find the defects whose consequences justify action, judged against the change's intent and the project's own rules, not against a rewrite you would prefer. A serious defect matters however small the diff. A sound change needs no findings.

**Done when:** every finding you report is supported by source you read, and the caller has the result with any remaining limits on coverage.

Report only, unless the user asked you to apply fixes. Never push, open a PR, file a ticket, or switch branches: a PR or branch argument names what to review, not permission to change the checkout. Never stop to ask a question; infer, and say in Coverage what you inferred.

## Arguments

What is left after removing these tokens is a PR number, a GitHub URL, or a branch name; nothing left means the current branch.

| Token | Effect |
|---|---|
| `mode:agent` (older name `mode:headless`) | Return one JSON object instead of a markdown report. Never applies fixes. |
| `apply:local` | After reviewing, apply the verified fixes in this checkout. An explicit request from the user to fix what this review finds means the same. |
| `base:<ref>` | Review the current checkout against this ref. |
| `plan:<path>`, `plan_group:<label>` | The plan to check completeness against, and the one PR group of it that this diff builds. |
| `depth:full` | Use the full review whatever the change looks like. |
| `grouping:off`, `grouping:always` | Never, or always, group findings by theme. The default groups them when they span separate concerns. |

Ignore `mode:report-only`, `mode:autofix`, `depth:auto`, and `grouping:auto`; they grant nothing. Stop with a one-line reason when `base:` comes with a PR or branch, when `apply:local` comes with `mode:agent`, when two different `mode:` or `grouping:` tokens appear, or when the mode is one not named here. In `mode:agent` every stop is JSON: `{"status":"failed","reason":"..."}`.

When the user asks for a quick, fast, or light review and `mode:agent` is not set, run the host's built-in code review on the same target and stop. If the host has none, continue here.

## Artifact Root

<!-- ce-docs-root:start -->
**Resolve the CE artifact root `<root>` before composing any artifact path.**

- **Read** `docs_root` from `<repo-root>/.compound-engineering/config.yaml` only (`<repo-root>` = `git rev-parse --show-toplevel`). Do not read it from `config.local.yaml`. Unset -> `<root>` is `docs`, exactly as before.
- **Validate** a set value: a repo-relative directory whose real, symlink-resolved path stays inside the repo and is neither the repo root nor under `.git/`. Otherwise stop with an error naming `docs_root` and the value -- never fall back to `docs`.
- **Use** `<root>` as the sole artifact location: create it if absent, compose each path as `<root>/<subdir>` with this skill's own subdirectory, and never also read `docs`.
<!-- ce-docs-root:end -->

## 1. Settle the scope

Read each file named here in its own tool call. Some hosts cut the middle out of long output without saying so, so read a shortened part again.

Read `references/scope.md` and follow it. It resolves the diff without touching the checkout, creates the run directory, and finds the criteria, packs, review policy, intent, and plan that the review is judged by.

## 2. Choose the depth

Decide from what the change does, not from its size or file names.

- **Lite:** you review alone. Use it when neither case below applies.
- **Focused:** you review, and one independent adversarial reader reviews too. Use it when the user asks for an adversarial review, or when you can name a believable failure of this change that means unauthorized access or disclosure, lost money, lost or corrupted stored data, an external effect that cannot be undone, or a substantial outage. A check counts when the repository shows that it guards against such a failure, such as a gate before a production deploy. That a check could pass wrongly is not enough by itself. So does prose or configuration that governs such behavior.
- **Full:** you review with separate readers as well. Use it for `depth:full`, when the scope helper reports `hard_block_full`, or when the change alters authentication, money handling, or a public contract that others depend on. Add the adversarial reader only when the focused condition holds.

Size, CI paths, routine storage or API use, and doubt do not call for the adversarial reader by themselves. Move up if the diff turns out riskier than it looked; never move down.

## 3. Review

Read `references/reviewing.md`. It says what to look for, what makes a finding, and what each finding carries. It is the brief for you and for every reader you send.

On focused and full, read `references/readers.md` and send the readers before you start your own review, so the work overlaps. Then review the diff yourself, at every depth. A reader is worth its cost because it starts from a separate context, so never show one reader another's findings or yours.

Tell the user in a line or two what is being reviewed, which readers are running, and why each one was added. Say nothing in `mode:agent`.

## 4. Finish

Once every reader has returned or its time is up, read `references/finish.md`. It settles which findings survive, the verdict, and the report or JSON. When fixes were authorized, it sends you to `references/apply-local.md` first.

The report or JSON is the last thing this skill writes, including when the review failed or was skipped. It ends this skill, not the turn: when another skill called this one, that skill continues from the result.
