# The next grant

One scheduled run for the person who pays. `allocate.py` picks the repository; the rest of this skill does the work there. Every command is `"$PY" "$SKILL_DIR/scripts/allocate.py" <subcommand>`.

1. `next`. `run: false` means nothing to do: say `why` in one line and stop. Say it as a finding only when it is new or needs the user (`unsound`, `no-budget`, a repository that is `missing` or malformed); `still-running`, `my-hours`, `paused` and `nothing-left` are ordinary. Never change the budget, an allowance or a claim to make a run possible.
2. Work in `grant.path`, as if `/afg` had been run there by a schedule: the policy check in SKILL.md, then `references/run.md`. `grant.work` is what may be started (`null`: anything its settings allow), and the script refuses the rest. When the host cannot act in that folder from here, give the whole run to a session or thread of its own there, and wait for it.
3. `finish --claim <grant.id> --why nothing-left|limit|done|error`, whatever happened. `nothing-left` when no enabled motion had work, which also rests that repository for six hours; `limit` when a provider's limit or the grant ended it; `error` when it could not run.
4. `next` again, until it says no. After `limit` from a provider that every repository would meet, stop instead.

A grant ends at its `expires_at`. Work already going finishes; nothing new starts.

End with what was granted, spent, landed and left waiting, per repository, and where nothing was measured. `"$PY" "$SKILL_DIR/scripts/board.py" --all` prints each repository's `trail` of the last week. Add to that report, per repository, what a reader flagged, what no audit covers and what was corrected, in the ledgers' words.
