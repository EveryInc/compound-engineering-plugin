# Work locked to a map

A map is a file on the default branch that lists the repository's areas and the gaps its owner wants closed. A kind of the contract (`welcome:` in `compound.yaml`) that carries `fits: <path>` welcomes one thing: a change that closes one open gap of that map. That holds for this repository's own runs and for every contributor. A kind without `fits` is not affected by anything here.

## The file

It is markdown, so a person reads it on the host and a script reads its two tables. Everything outside the tables is for people.

```markdown
## Areas

| Area | Status | Notes |
|---|---|---|
| Search | partly | exact match only |
| Export | not explored | |

## Gaps

| Id | Gap | Area | Status | Result |
|---|---|---|---|---|
| G3 | Search finds a word inside a longer one | Search | open | |
| G1 | Search ignores case | Search | landed | #41 |
| G2 | Fuzzy search by edit distance | Search | tried | too slow without an index |
```

- **Areas** names each part of the project once, as `not explored`, `partly` or `explored`, so a reader sees how much of the project the gaps cover.
- **Gaps** has one row for each piece of work the owner welcomes, in one of the listed areas. Open rows are ranked by their order, top first. A closed row is `landed` or `tried`, keeps its place, and is never deleted: a `tried` row is how a later run, on any machine, knows not to repeat the attempt.
- **Id** starts with a letter, holds letters, digits and `-`, and is never used for a second gap, because pull request titles, job records and parked ideas name the gap by it.
- **Result** is empty while the gap is open and says what happened once it is closed.
- A `|` inside a cell is written `\|`.

The script reads nothing else as a map: other headings for the two tables, other columns or other status words make the whole file unreadable. `contract.py check` refuses a contract whose map is missing or unreadable, lists each fitting kind's open gaps under `maps`, and lists a kind whose map has no open gap under `closed_for_now`. Closed for now is not an error. Nothing of that kind starts, and `contract.py who` does not offer it, until the owner opens a gap.

## One change, one gap

A change of a fitting kind takes one open gap and closes that gap's row itself, so the gap stops being open in the same landing that did the work.

- `landed`, when the change holds the work. The result names the pull request (`#57`) once it has a number, in a commit pushed before the work is adopted. Where no pull request exists when the row is written, as on the `direct` route or on a branch a person opens later, the result says `this change`: a commit cannot hold its own hash, and blame on the row names it.
- `tried`, when the attempt did not work. The change is that row alone, and its result says what was learned in a line the next person can act on. It is a change of its kind like any other, so where the kind's terms ask for what a failed attempt cannot show, it waits for the owner.

The row keeps its id, its wording, its area and its place. The same change may move the gap's area forward, from `not explored` to `partly` to `explored`, and rewrite that area's note. The pull request is titled `[<kind>] <gap id> <what changed>`. Where the repository requires another form of title, the title keeps the gap's id and the kind stands alone on the first line of the body.

The kind's own rule in `policy` says this, so it is confirmed at the exact commit with the kind's other terms.

## Who may change what

Adding a gap, reopening one, rewording or re-ranking an open one, removing a row, rewriting a result, or any other edit beyond the two above changes what the repository welcomes. Only the owner lands those. `contract.py widens --map <path> --base <the default branch's tip> --head <the commit>` decides it for any change: exit 0 with `widens: false` and the gaps it closes when a run may land it, exit 1 with the lines that are the owner's. Whoever confirms the kind's rule runs it.

A run that finds work the map does not list does not add it. It puts the row it would add in the digest, among what needs the owner.

## How a run takes a gap

For `create` and `climb`, where the kind the job starts as fits a map (`fits` under that kind in `policy`), the map replaces the motion's own search for a target. The target is the first open gap, top down, that nothing in flight already closes: no open pull request names its id, and no parked item does. The gap's text is what the callee is given as its subject, goal or area.

- Start it with `job ... --kind <kind> --gap <id>`. `job` reads the map on the default branch. `gap-missing` and `gap-not-open` list the open ids in rank order. `map-unreadable` needs the owner to repair the file: park `setting:map` with the detail. `gap-without-map` means the kind fits none.
- The gap's id is its idea slug. Wherever a motion records a target as `idea:<slug>` (a gap left unfinished, stopped at a question, or tried without a gain), the slug is the gap's id, `--origin idea:<gap id>` takes it up again, and `drop` clears it once its row has landed. A change that waits for a person is parked with the gap's id in its `--why`.
- When no gap can be taken, the motion holds nothing for that kind. Do not choose a target the map does not list. `looked` records the motion, naming the map, once its other kinds hold nothing either.

## Starting a map

`welcome` offers one when the owner wants a kind kept to topics they choose. The owner decides what goes on it.

- **Areas** come from reading the repository: its parts, each with the status its code, tests and docs support today.
- **Gaps** come from the owner's answers, with candidates offered from the open issues and the project's goals. The owner picks, words and ranks them. No gap is listed as open that the owner did not confirm.
- The file is `MAP.md` at the root unless the owner names another path inside the repository. No folder or file name in the path starts with a dot.
- Each kind that should follow it gets `fits: <path>`, and `contract.py check` must call the contract sound and show the open gaps. The contract's `start_here` gains a line that says to take one open gap from the map and name its id in the title.
- The settings gain a rule in `autonomous_rules`, in the owner's words, that only the owner adds, reopens, rewords, re-ranks or removes a gap. It is confirmed on every landing, so a change of another kind cannot widen the map either. An owner who wants to land every change to the map themselves lists the file in `autonomous_judges`; each result then waits for them.

It lands with the contract, the way the contract lands.
