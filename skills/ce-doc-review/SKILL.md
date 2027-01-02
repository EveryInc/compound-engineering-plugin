---
name: ce-doc-review
description: Review requirements, plans, or specs with independent readers. Use when the user wants to improve an existing planning document.
argument-hint: "[mode:non-interactive] [path/to/document.{md,html}]"
---

# Document Review

Help the author finish a sound document that people can use to carry out the agreed work. Find what would make that work come out wrong, and fix what you already have permission to fix. Judge the document by whether it leads to the right work, not by how much detail it has. An adequate document needs no changes.

You may be the document's author, so fresh readers look for the problems. You judge what they find, against the whole document, the code, and what the user decided.

**Done when:** every reader has returned or is named as failed, every finding you kept has a consequence you checked, and every correction you had permission to make is made and checked. What is left is a proposal the user can approve or a choice only the user can make, and it has reached the user or the calling skill.

## Mode

Words starting with `mode:` or `depth:` in the arguments are flags. What is left is the document's path.

- **Interactive** is the default. The user answers questions.
- **`mode:non-interactive <path>`**, or its old name `mode:headless`, asks nothing and returns a result for the calling skill. It changes how open items are delivered, not how they are judged.
- **`depth:full`** forces a full review. Nothing can force a lite one.

Ask questions with the host's own blocking question tool, loading it first if it is listed but not loaded. Match it by what it does, and never call one to find out whether it exists. Only when there is none, or a real call fails, show the options as a numbered list and wait for the answer. Never turn a question into a statement and carry on.

## 1. Get the document

Read each file named here in its own tool call. Some hosts cut the middle out of long output without saying so.

Read `references/intake.md`. It covers a missing document, the four document types, what the user has already settled, and when a finished review can be reused. Send no reader until every path is readable on disk.

Find `<root>` only when no path was given and you look for the most recent plan. A review of a given path, which may lie outside any repository, never needs it.

<!-- ce-docs-root:start -->
**Resolve the CE artifact root `<root>` before composing any artifact path.**

- **Read** `docs_root` from `<repo-root>/.compound-engineering/config.yaml` only (`<repo-root>` = `git rev-parse --show-toplevel`). Do not read it from `config.local.yaml`. Unset -> `<root>` is `docs`, exactly as before.
- **Validate** a set value: a repo-relative directory whose real, symlink-resolved path stays inside the repo and is neither the repo root nor under `.git/`. Otherwise stop with an error naming `docs_root` and the value -- never fall back to `docs`.
- **Use** `<root>` as the sole artifact location: create it if absent, compose each path as `<root>/<subdir>` with this skill's own subdirectory, and never also read `docs`.
<!-- ce-docs-root:end -->

## 2. Decide the depth

Depth follows what a wrong document would cost, not its length. Open the files it names and read enough to see what they touch: a plan that never says "payment" still moves money when the handler it changes marks a booking paid.

**Full** sends a second reader to challenge the document. Use it when any of these holds:

- it takes a position on what to build, why, or what comes first that a knowledgeable person could dispute and nothing upstream settled, or it commits the product to a direction
- it affects who can get in or what they can reach, sensitive data, or money, or it moves or reshapes stored data that cannot easily be restored
- it renames, removes, or changes the meaning of something outside consumers rely on: an API, CLI output or flag, file format, or published schema
- it brings in a new abstraction, framework, or architecture, goes beyond the scope of its origin, or leaves a choice between approaches open
- it is a requirements document whose premise nothing upstream settled
- `depth:full` was passed, or a saved review of this document was full

**Lite** is everything else: one reader. Reading or showing ordinary data, internal storage changes, an addition that leaves existing consumers working, and a choice of mechanism for an agreed outcome do not make a review full.

When the lite reader's return carries an `ESCALATE:` entry, or a finding shows one of these consequences, send the challenge reader before you settle anything.

## 3. Send the readers

Create the run directory first. `<run-id>` is the date and time plus a short random suffix, such as `20261030-0114-a3f9c1`:

```bash
SCRATCH_ROOT="/tmp/compound-engineering-$(id -u)";
[ ! -L "$SCRATCH_ROOT" ] && (umask 077; mkdir -p "$SCRATCH_ROOT") 2>/dev/null && [ ! -L "$SCRATCH_ROOT" ] && [ -O "$SCRATCH_ROOT" ] && [ -w "$SCRATCH_ROOT" ] || SCRATCH_ROOT="${TMPDIR:-/tmp}/compound-engineering-$(id -u)";
if command -v cygpath >/dev/null 2>&1; then SCRATCH_ROOT="$(cygpath -m "$SCRATCH_ROOT")"; fi;
if [ -L "$SCRATCH_ROOT" ]; then echo "unsafe scratch root symlink: $SCRATCH_ROOT" >&2; exit 1; fi;
(umask 077; mkdir -p "$SCRATCH_ROOT") || exit 1;
if [ -L "$SCRATCH_ROOT" ] || [ ! -O "$SCRATCH_ROOT" ]; then echo "scratch root is not owned by the current user: $SCRATCH_ROOT" >&2; exit 1; fi;
chmod 700 "$SCRATCH_ROOT" || exit 1;
RUN_DIR="$SCRATCH_ROOT/ce-doc-review/<run-id>"; (umask 077; mkdir -p "$RUN_DIR") || exit 1; chmod 700 "$RUN_DIR" || exit 1; echo "$RUN_DIR"
```

Read `references/readers.md` and send them. In interactive mode, say in a sentence or two who will read the document and why. Then stay quiet until they are back, unless one fails or takes unusually long.

Save the document's path, the depth, and each reader's JSON in the run directory, and at the end the applied fixes and every decision with its reason, so that a later round can use them.

## 4. Settle and apply

Read `references/settle.md`. It decides which findings stand, which you may apply, and how to write what is left.

## 5. Report

- **Interactive:** `references/interactive.md`
- **Non-interactive:** `references/non-interactive.md`

Then say `Review complete`. That ends this skill, not the turn: a skill that called this one continues in the same session. Do not start planning or implementation because a review finished. When nobody called this skill, you may name `ce-plan` as the next step for requirements or `ce-work` for a plan.

When the user wants another pass, send the document reader again with the earlier decisions, and check the conditions for a full review afresh: an edit that now meets one, or that touched what met one before, sends the challenge reader too. After two passes, recommend stopping, and go on if the user still asks.
