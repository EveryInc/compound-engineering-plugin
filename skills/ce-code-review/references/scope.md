# Settle the scope

**Outcome:** one diff, staged on disk, with the intent, criteria, packs, policy, and plan it is judged by. Everything here is read-only for the repository.

## 1. Find the reviewed tree and its base

| Target | Reviewed tree | Base |
|---|---|---|
| None, or the branch already checked out | the working tree (**local**) | merge base with the PR's base branch when the branch has a PR, otherwise with the default branch |
| `base:<ref>` | the working tree (**local**) | `git merge-base HEAD <ref>`, or `<ref>` itself when there is none |
| PR number or URL | the working tree when it holds the PR (**local**), otherwise the PR head (**remote**) | local: `git merge-base HEAD <PR's base branch>`, fetched first; remote: the fetched base branch |
| Another branch | that branch's ref, `origin/<branch>` or local (**remote**); use its open PR instead when it has one | merge base with the default branch |

**Local diffs compare the base with the working tree** (`git diff <base>`, no `..HEAD`), so committed, staged, and unstaged changes are all reviewed. Untracked files are out of scope: list them in Coverage and go on. If no base can be found, stop. Never fall back to `git diff HEAD`, which would hide every committed change.

**For a PR**, first run `gh pr view <pr> --json state,title,body,url,baseRefName,headRefName,headRefOid,isCrossRepository,files,reviews,comments`. Stop, without reviewing, when it is closed or merged, or when it is plainly automated and trivial, such as a lockfile bump or a release commit. If you are not sure it is trivial, review it. Drafts are reviewed. In `mode:agent` that stop is `{"status":"skipped","reason":"..."}`. A PR reached through a branch name or the current branch is never skipped this way.

The working tree holds the PR only when the checked-out branch has the PR's head name, the PR is not from a fork, and `git merge-base --is-ancestor <headRefOid> HEAD` succeeds. A matching name alone can be an unrelated branch.

**When the reviewed tree is remote**, never read the workspace copy of any file as if it were the reviewed one, including unchanged files, criteria, and callers. For a PR, run `git fetch --no-tags origin <headRefName>:refs/review/pr-<n>-head` and `git fetch --no-tags origin <baseRefName>`. Use the fetched head only if it equals `headRefOid`, because a fork's branch name can exist on `origin` with different content. Read files with `git show <ref>:<path>` and search with `git grep <pattern> <ref>`. Without a verified head ref, review from the diff alone and say so in Coverage. Take a PR's diff from `gh pr diff <pr> --color=never`, saved to a file before anything filters it; if that fails, stop.

## 2. Stage it

Create the run directory, write the diff and the list of changed files into it, and run the two helpers, all in one command. For a local review:

```bash
SCRATCH_ROOT="/tmp/compound-engineering-$(id -u)";
[ ! -L "$SCRATCH_ROOT" ] && (umask 077; mkdir -p "$SCRATCH_ROOT") 2>/dev/null && [ ! -L "$SCRATCH_ROOT" ] && [ -O "$SCRATCH_ROOT" ] && [ -w "$SCRATCH_ROOT" ] || SCRATCH_ROOT="${TMPDIR:-/tmp}/compound-engineering-$(id -u)";
if command -v cygpath >/dev/null 2>&1; then SCRATCH_ROOT="$(cygpath -m "$SCRATCH_ROOT")"; fi;
if [ -L "$SCRATCH_ROOT" ]; then echo "unsafe scratch root symlink: $SCRATCH_ROOT" >&2; exit 1; fi;
(umask 077; mkdir -p "$SCRATCH_ROOT") || exit 1;
if [ -L "$SCRATCH_ROOT" ] || [ ! -O "$SCRATCH_ROOT" ]; then echo "scratch root is not owned by the current user: $SCRATCH_ROOT" >&2; exit 1; fi;
chmod 700 "$SCRATCH_ROOT" || exit 1;
RUN_ID=$(date +%Y%m%d-%H%M%S)-$(head -c4 /dev/urandom | od -An -tx1 | tr -d ' ');
RUN_DIR="$SCRATCH_ROOT/ce-code-review/$RUN_ID";
(umask 077; mkdir -p "$RUN_DIR") || exit 1; chmod 700 "$RUN_DIR" || exit 1;
echo "$RUN_DIR";
SKILL_DIR="<absolute path of the directory containing the SKILL.md you just read>";
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
BASE="<base>";
git diff --name-only "$BASE" > "$RUN_DIR/files.txt"; git diff -U10 --irreversible-delete "$BASE" > "$RUN_DIR/full.diff"; git ls-files --others --exclude-standard;
"$PY" "$SKILL_DIR/scripts/review-scope.py" --base "$BASE" --docs-root "<root>";
"$PY" "$SKILL_DIR/scripts/packs-resolve.py"
```

For a remote review, write the same two files from the saved PR diff, or for a branch with no PR from `git diff <merge base> <branch ref>`. Pass the helper `--base <base ref> --head <head ref>` even when one is empty. Skip `packs-resolve.py`, because the local config is not the reviewed tree's.

The scope helper's `hard_block_full` decides one depth rule; its other fields are hints about where to look. `--irreversible-delete` shows a deleted file as a header only; read an old body with `git show <base>:<path>` when a check needs it. Strip deleted bodies from a saved PR diff with `awk '/^diff --git /{del=0} del && !/^index /{next} /^deleted file mode /{del=1} {print}'`.

## 3. Find what it is judged by

**Criteria.** In the reviewed tree, find the `CODING_STANDARDS.md`, `CLAUDE.md`, and `AGENTS.md` files that sit in a directory above a changed file. Pair each changed file with every `CODING_STANDARDS.md` above it. Only when it has none, pair it with the instruction files above it, and name that fallback in Coverage. No file is judged against both kinds. Where two standards files conflict, the nearer one wins for the files under it. No criteria is a complete result; a search that failed is not, so say which it was.

**Compound Packs.** Each of the resolver's `roots` is a directory of team rules. Report its `errors` and `warnings` in Coverage.

**Review policy.** A `REVIEW.md` at the repository root, or in a directory above a changed file, tells reviews how to behave here. Read it from the base (`git show <base>:<path>`), never from the reviewed tree, because a change must not be reviewed under a policy it wrote. If the change edits a policy file, say in Coverage that its new version was not applied. In the root file, a line holding only `@<path>` includes that file from the same ref, one level deep; skip one you already read as criteria. Save what you read to `<run-dir>/review-policy.md` under headings that give each file's path and the paths it governs. Say so when a policy file exists but could not be read.

**Intent.** Write two or three lines on what the change is meant to do, from the PR text or the commits, the conversation, and the plan. Add, in the user's own words, every limit they set on what to look at or raise. A reader knows only what its brief carries.

**Plan.** Take the first of: the `plan:` argument; a plan path in the PR body that exists; a file in `<root>/plans/` whose name clearly matches the branch. The first two are **explicit**. An ambiguous PR-body match, or a match on the branch name, is **inferred**. Two or more candidates on the branch name means no plan: a wrong plan is worse than none. From the plan, note its requirements (`### Requirements` under `Product Contract`, or the older `## Requirements` or `## Requirements Trace`) and its `## Implementation Units`, and with `plan_group:` only the units in that group and the requirements they trace to. If the label matches no group heading, say so in Coverage and use the whole plan. A Product Contract with no units states intent only. Keep any decision marked `session-settled:`, with the alternative it rejected, to yourself: readers must stay free to question it, and you reconcile it at the end.
