# What a person lets runs do here

**Outcome:** the person understands what AFG found in this repository and what each choice would mean here, and only an answer they gave is saved. It is theirs alone, in their home folder, so the repository needs no settings file and keeps no trace of it.

`"$PY" "$SKILL_DIR/scripts/autonomous.py" preference` changes nothing. It returns what is saved, what GitHub allows this account (`access`), the `choices` that are possible here with what each one `means`, which one it would `recommend` and `why`, and in `ask` what is still open.

**Nobody here to answer:** with nothing saved, name the best candidate, say that `/afg` in a session saves an answer, and stop. The project's code is not run and nothing is written.

**User-runnable invocation rendering.** Default to `/afg`; use `$afg` only when the active host is Codex or explicitly documents dollar-prefixed skill invocation. Render only the invocation as inline code and output one form only.

## The one question

With `ask: preference`, look first, still writing nothing and running none of the project's code. Read its contribution and landing rules, its instructions and its open work, and find one real candidate in that open work that they let this account do. Where the project has a contract, `contract.py who --for <repository>` says what is open to this account.

Then tell the person in a few sentences what you found, name the candidate, and ask once through the host's question tool, as `references/welcome.md` describes. The options are the returned choices, the recommended one first with its reason, each in words that keep everything `means` says. Where nothing is recommended, say what could not be read. A rule of the project that narrows a choice belongs in the question, such as a merge queue, or an issue wanted first, which the person opens from your draft. A choice the rules refuse is not offered: a project that takes no outside pull requests leaves a prepared branch or an issue drafted for the person. Ask nothing that could be read, and start no work before the answer.

Save it with `preference --set <answer> --to <repository>`, adding `--whole-repository` only when the chosen one carries `whole_repository`. This also finds or makes the fork that a choice speaks of. When it answers `not-saved`, `this_run` is the `begin` command that uses the answer for one run only. Then follow `references/run.md` with the candidate as the first job.

With `ask: null` and settings that name no profile, the settings come first and no answer starts a run. Where `contract.py who` says `welcome`, work as `references/contribute.md` describes; otherwise a person here finishes the settings with `references/welcome.md`, and with nobody here, report it and stop.

## Merge terms

With `ask: terms`, enough changes have landed cleanly and merging waits only for how this repository lands changes. Ask before starting a run. Draft the terms from the project's instructions and its recent history, try the checks here with `check --run`, show the draft for correction, and pipe what the person confirms as JSON into `preference --terms`, whose `--help` names the fields. Quote a landing rule in the project's own words with the file it stands in; where nothing is written, use the person's words. The checks are the ones the project itself requires. When the person would rather go on merging, `preference --decline-terms` saves that: AFG opens pull requests and does not ask again.

## Later

To show, change or remove the answer, use the same command: without an option, with `--set`, or with `--remove`, after which the question is asked again. The script refuses a change while a run is going. Settings files come first wherever they exist, and there an answer can only hold runs back. An owner who wants rules for everyone, other people's pull requests merged, or a contract for contributors sets the repository up with `references/welcome.md`.
