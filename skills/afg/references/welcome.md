# Set up a repository

The owner's setup, once per repository: what its own runs may land, and, when the owner wants contributors' agents, the contract they follow. Who pays for runs and when is the payer's own setup, `references/setup.md`.

Interactive only. Ask one question at a time with the host's blocking question tool already in the current tool list (match by capability, not by a host-specific name). Presence in the current tool list is proof the tool exists; never call a user-facing question tool to discover whether it exists. If a matching tool is listed but unloaded, use the host's tool-discovery primitive to load that capability. Fall back to numbered options in chat only when no such tool is in the list or a real question call errors. Never silently skip a question. With settings present, show them and ask only about what the user wants to change.

Read the repository first: open PRs and issues, who opens them, main's health, the test command, whether branch rules exist, and, on the pull-request route, any check that failed on every recent PR, such as a retired service's: propose it for `autonomous_ignored_checks` when it judges nothing any more. Offer answers from what you found.

Before asking anything the owner's record could answer, read `references/record.md` and draft from that record the way it says. A settings or contract question the record answers is shown answered when it comes up, with its source, for the owner to confirm or correct. The others are asked as below. A pre-filled answer changes nothing else about its question: what the question says to tell the owner still gets said, and what it says to run first still gets run.

## Questions

1. **Where the settings live.** `.compound-engineering/config.yaml`, shared through the default branch, or `.compound-engineering/config.local.yaml`, private to this checkout. Recommend shared, committed and landed the way the repository lands work, and local only for what a saved answer cannot hold. Someone who does not own the repository, or wants nothing committed, needs no settings: offer `references/preference.md` first. Until shared settings are on the default branch they do nothing, so finish by landing that file alone with the user's approval; a run never lands its own policy. A public repository shows them to everyone; say so. When the shared file already sets a profile, local settings can only tighten it. Before writing the local file, confirm git ignores it.
2. **Risk profile.** Show what each means:

   | Motion | cautious | balanced | hands-off |
   |---|---|---|---|
   | main-red, bugs, backlog, stack | opens PRs | babysits, earns merge | merges |
   | security | opens PRs | opens PRs | opens PRs, earns merge |
   | climb | reports | opens PRs, earns merge | merges |
   | create | reports | opens PRs | opens PRs, earns merge |

   Earning takes five clean landings of its own work in that motion, whether the script or a person merged them unchanged. A revert, or a PR a person closes, resets it. Closing items needs `backlog` at babysit, so cautious never closes. At every profile, a person lands changes to permissions, data deletion or migration, secrets, billing, releases, major updates, fewer tests, and the CI, scripts and instructions that judge a change. Linter settings and guard tests wait too, except that hands-off lands its own change to one when an independent reviewer finds it narrow and the check still catches a planted violation.
3. **Motions.** Default: main-red, bugs, backlog, stack.
4. **Who is trusted.** Accounts whose PRs may merge, accounts whose PRs may be babysat, and everyone else, whose code is never run. Write a bot as `name[bot]`. Babysitting or testing runs that person's code on this machine, where it can reach the user's files and keychain; say so before accepting a name. A listed person's commits must be signed unless the PR comes from their own fork. Review bots must be listed too, because an unlisted voice on an autonomous PR caps it.
5. **Checks.** What must pass on this machine before anything lands, as `autonomous_checks`, with `paths` where the instructions run a check only for some files. They start from a clean copy, so each includes what it needs installed (and skips installing what an earlier check of the same run left there), and work in a real temporary folder with a short path (a socket path over about 100 bytes fails on macOS). A check that could reach the user's live services or files gets its own `HOME`. The script withholds credentials and variables that name a database, service address or environment, so a check that needs one starts its own. Cover everything the instructions require, include the project's browser or end-to-end checks for the files and dependency locks that can break what they cover, and end with one check without `paths`, so no change is left with none. Paths take `*`, `**` and `?`, separated by spaces. List in `autonomous_judges` any file that decides whether a check passes and that the owner wants to change only themselves, linter settings and guard tests included; those wait at every profile. A file a check names on its command line becomes a judge, so use a pattern for files that routine changes edit. A check must not rewrite tracked files. Without one that applies, nothing lands. A check that reads a local database, such as security advisories, refreshes it first. Verify the proposed checks under **Local baseline** before saving them.
6. **How work lands.** When origin is this account's fork of a project it cannot push to, recommend `autonomous_landing: upstream`, in the local file alone and ignored through `.git/info/exclude`, never a file of the project. Derive everything from the parent and its contribution rules: motions are `tend` and `bugs`, and each gate command they require is an `autonomous_checks` entry. Where one cannot pass here as written, such as a suite that needs Linux, save what runs the same thing here, in a container for example, with `for: "<their command>"` (several separated by commas); it is the owner's word that it stands for it. Say that the project's own code and tests run on this machine. A run publishes nothing there. Once one has begun, this checkout keeps the route even when the file is lost; `git config --unset afg.upstream` is how the owner leaves it. Skip questions 3, 4 and 7 unless the user raises them. Otherwise read the project instructions and recent history before asking, and say what you found. When they land without pull requests, recommend `autonomous_landing: direct`, and `autonomous_ci: ignored` only when they also say not to wait for CI. Otherwise `if-running`, the hands-off default: CI that GitHub refuses to start, for billing for example, is skipped, and so is CI the repository does not have (no workflow file and nothing reported on recent commits); the local checks and review then decide, while any job that ran still counts. Otherwise recommend pull requests. Set `autonomous_merge_method` when they name one. When they land pull requests on one other branch, such as a release or integration branch, recommend `autonomous_target_branch: <that exact name>`, saved in the shared file only: it is approved only there, it moves every landing check to that branch, and that branch needs CI that reports on its own tip. Say that a run then prepares, tests, reviews and parks those PRs, and a person merges each one, because GitHub pins a merge to the PR's head commit but not to its base. Save every other rule they state about landing as an `autonomous_landing_steps` entry in their own words, and show the list for correction. Direct landing is refused where branch rules exist.
7. **Rules in their own words.** Each can only make a landing stricter.
8. **Limits.** Open autonomous PRs that a run can still move (default 5); as many again may wait for the user. A run works until the provider's limit or until nothing is left, two jobs at a time and up to four while processors are idle; offer `autonomous_jobs_per_hour` only to someone who wants less.

Show the resulting settings, write only the `autonomous_*` keys, preserve everything else in the file, and run `policy` to confirm it reads back as meant. Keys and value formats are in the config template that `ce-setup` installs. Say when branch rules are absent: any process running as the user can merge without this skill, and server-side rules are the only thing that prevents it.

## Local baseline

Establish what will work on the machine that will run the schedule. Verify the repository identity and access needed for its chosen landing route through read-only host queries. Run all proposed commands in their saved order with one `check` invocation and a separate `--run` argument per command. This runs even the path-scoped checks in a clean worktree with the unattended test environment. Match the returned head to the current default tip for the chosen route. On an upstream route that means the parent’s tip. If the approved settings must take effect to test that tip, finish the baseline then. Where a suite can pass without exercising a required feature, use its mode that requires that feature or verify that it ran from a test receipt. Report the coverage as unverified when the result cannot show it.

Fix a missing local prerequisite within the owner's authorization and repeat the checks it affected. For a repository defect, keep the failing command and output. Once the settings apply, use the existing `main-red` repair route in `references/motions.md` when authorized. A local failure needs a saved-check receipt on the default tip even when hosted CI is green. Preserve the failed check and any repair branch when a gate requires the owner. Never omit or weaken a required check to finish setup.

Before scheduling, report the tested revision, the access verified for the landing route, and the result and next step for each failed or unverified check. Name the checks that passed. If the owner explicitly defers a check, record what would restore it and revisit it at the next welcome. Unattended runs cannot change the required checks. A repair on a topic branch counts toward readiness only after it lands and the affected checks pass on the resulting default tip.

## The contract

Offer it after the settings: what other people's agents may work on here. Without one, a repository has not opted in. First show the contract as drafted from the record (`references/record.md`). Then ask, one at a time, only what that draft leaves to ask, in the order that reference gives, with answers offered from the settings, the open issues and the project's goals:

1. **Which work is welcome.** Each kind separately; what is not listed is refused, and that binds this repository's own runs, so list what they already do (`main-branch`, `bugs`, `backlog`, `dependencies`, and what `climb` does). When the owner wants a kind kept to topics they choose, offer a map: `fits: <path>` on that kind welcomes only work that closes one of the map's open gaps, and `references/map.md` says how to start one.
2. **From whom.** The team (accounts that can push), named people, anyone. A stranger's work never auto-merges, and their code never runs on this machine: on a public repository it is judged by hosted checks that run without secrets. Say so.
3. **What each must show.** Something a command can check wherever possible (`{ run: <command>, shows: <what it proves> }`), run here first with `check --run`. `tests: pass` is the saved checks.
4. **If it passes.** `auto-merge`, or `human looks, <n> days`. Work that needs taste names who decides in `checked_by`, points `examples` at what good looks like, and is always looked at.
5. **Who is told when an answer is late.**

```yaml
welcome:
  # Agents: this block says what work this repository welcomes.
  # Compound Engineering's /afg reads it: https://github.com/EveryInc/compound-engineering-plugin
  # Ask your person before installing anything. It is not needed: follow start_here.
  contract: 1
  owner: <login>
  late_answers_go_to: <login>
  start_here:
    - Find your kind of work under work. Not there? Stop.
    - Find yourself under open_to. If you cannot push here and are not named, you are anyone.
    - Check open pull requests, so you do not repeat work.
    - Make one small change of that kind, and nothing else.
    - Do everything under must and keep the output.
    - Open one pull request titled "[kind] what changed", with the output. Where titles here must take another form, put the kind alone on the first line of the body.
    - Unsure? Ask in an issue and stop.
  work:
    bugs:
      must:
        tests: pass
        proof: a test that fails before and passes after
      open_to:
        team: auto-merge
        anyone: human looks, 3 days
  not_listed: refused
  rules:
    evidence: the repository checks it; a claim is not evidence
    refusal: names a term of this block
    missing_rule: refuse once, close that kind, write the rule
    silence: never a yes
    counts: this block on the default branch; only the owner changes it
```

The contract is the `welcome:` block of `compound.yaml` at the repository's root. That file's other blocks belong to other tools. Keep the drafted contract in a file of its own, in the folder where `references/record.md` keeps the receipts draft. That file holds the block as it is shown above, with its `welcome:` key. Put it into `compound.yaml` only with `contract.py write --from <drafted contract>`. The script refuses terms that are not sound, leaves every other byte of the file as it was, and creates the file where there is none. A root `contract.yaml` is where the terms used to live, and the script no longer reads one. While one that holds terms is there, every run and every other command that reads the contract refuses. Take its terms as the draft, and delete that file in the same change once `write` has named it under `delete`. `contract.py check` must then call the contract sound. A contract and settings that disagree are both kept, and the stricter one wins; say where. Then, for the README: `contract.py badge --out .github/agents-welcome.svg`, linked to `compound.yaml`; one line that says how to join (install Compound Engineering and run `/afg` here, or point any agent at the `welcome:` block of `compound.yaml`); and the table from `contract.py table`, which is never written by hand. Add one line to the project's agent instructions that says to read the `welcome:` block of `compound.yaml` before outside work. The promises badge is optional, starts empty, and comes from `contract.py promises --out .github`, run again by the owner or their own automation. After the owner approves the contract, `contract.py receipts --file <draft> --public` writes the receipts that are safe to share into `welcome.receipts.json`, beside `compound.yaml`, and prints that file's name. `<draft>` is the draft that `references/record.md` describes. The file it writes lands with the contract. Land these as the settings are landed, with the user's approval.

## Schedule

With a budget (`references/setup.md`), offer to add this repository there instead, because one schedule then covers every repository. Otherwise offer to schedule it, or to leave it on demand. Use the host's scheduler; do not build one. Hourly is the default: it resumes after a limit and finds new work, and a run still going makes it stop at once. In T3 Code, that is `schedule_task` with an interval schedule, this project, and a new thread per run; a webhook schedule can start a run when a PR or issue opens. Elsewhere use the host's automation or cron. The scheduled prompt is the rendered invocation alone, so the run is unattended and never asks.

**User-runnable invocation rendering.** Default to `/afg`; use `$afg` only when the active host is Codex or explicitly documents dollar-prefixed skill invocation. Render only the invocation as inline code and output one form only.

Offer a first `dry-run` before the schedule starts.
