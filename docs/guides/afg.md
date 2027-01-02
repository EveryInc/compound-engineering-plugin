# `afg`

> Autonomous mode for a repository. Run `/afg` and answer one question: how far may it take work here? It then picks the work itself, gets each job done through the other skills, and delivers it as far as you said. It stops at a usage limit or when nothing is left.

`/lfg` takes one request you name. `afg` (always going) decides what to work on. Once started it keeps going. A schedule, about hourly, starts it again after a limit or when new work arrives.

```text
host schedule -> /afg -> look -> pick by motion order -> delegate to lfg, ce-debug, ce-babysit-pr, ...
                                                           -> review and test the exact head
                                                           -> script decides -> land | babysit | close | park
```

---

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Repairs main, works bugs and the PR and issue backlog, updates dependencies, and proposes improvements, within your settings |
| When to use it | Any repository whose routine work should start without you, yours or one you contribute to |
| What it needs first | Nothing. It asks once per repository and keeps your answer in your home folder |
| What it produces | Landed or open PRs, evidence-backed closes, and a digest of what needs you |
| What's next | Answer the parked items; the next run picks them up |

---

## Example invocations

```text
# The first time here: looks around and asks how far it may go. After that: works until a limit
/afg

# Show, change or remove that answer
/afg preference

# Set a repository up for everyone: what its runs may land, and what contributors' agents may do
/afg welcome

# Set up your token budget and the one schedule that spends it
/afg setup

# What the schedule runs: pick a repository, give it a grant, work there
/afg next

# Answer what waits, or stop and start the schedule
/afg answer
/afg pause
/afg resume

# The share of promises this repository kept
/afg promises

# Show the settings and what happened recently
/afg status

# Say what a run would do, and write nothing
/afg dry-run
```

---

## First use: one question

`/afg` needs no setup and no committed file. The first time in a repository it reads what GitHub allows your account, the project's contribution and landing rules, and the open work. It writes nothing and runs none of the project's code. Then it names one piece of work it could do and asks how far it may go:

| Answer | What happens |
|---|---|
| Merge my own work | It opens pull requests, and merges its own once that is earned and the repository's rules allow it |
| Open pull requests | It opens them and never merges |
| Prepare a branch | It finishes one change at a time on your machine and publishes nothing |

Only choices that are possible here are offered, and it recommends one and says why: pull requests where others can push, merging where only you can. The first run delivers the work it named and reports. Later runs keep going, and a schedule can start them. With nobody there and no answer saved, a run names its best candidate and stops.

**Being able to merge is not the same as being asked to.** Your access, the project's written rules and your answer are three separate things, and a run does only what all three allow. An instruction such as "background agents stop at an open pull request" holds whatever you answered.

**Merging is earned.** After five of its changes have landed cleanly, `/afg` asks how this repository lands changes: the route, the method, the checks and, where others can push, the project's landing rule in its own words. It merges only after you confirm. A revert, or someone closing one of its pull requests, starts the count again, and when the quoted rule changes, merging waits for you to look again.

**Other people's work is left alone.** It touches only pull requests it opened and takes only issues that nobody else has. Where no other account can push, you can let it run the whole repository for you. It then also reviews other people's issues and pull requests, and may close one with evidence once merging is earned. It never merges or pushes to somebody else's pull request on a saved answer.

**Forks.** In a fork made to contribute, pull requests go to the original project, from a branch in your fork, and its maintainers decide what merges. In a fork that has become a project of its own, work stays in the fork. It says which it found, and you can choose the other. Without push access or a fork, choosing pull requests lets it make one.

**What stays behind.** Nothing in the checkout. The answer is `~/.compound-engineering/afg/repos/<host>/<owner>/<name>.yaml`, tied to the GitHub account that gave it. Delete it, or use `/afg preference`, and you are asked again. The run history is inside the clone's `.git` folder. What it publishes follows the project's own conventions, without Compound Engineering's.

**When a settings file is worth having.** When the rules should hold for everyone, when other people's pull requests should merge, when you want limits for each kind of work, or when `/afg next` should spend a budget over several repositories: `/afg welcome` writes it. Settings you already have keep working as they did, and you are not asked the question. There, a saved answer can only hold your own runs back.

---

## What makes it novel

**The skills do the work.** Each job goes through `lfg`, also where work lands straight on main; measured speed work uses `ce-optimize`. The script refuses work whose run does not name the skill it went through, and the digest lists them.

**A script decides landings.** The agent does the work; a bundled script reads policy from the default branch and facts from GitHub, then allows or denies. A PR cannot change the policy that judges it, and text in an issue or PR grants nothing.

**With a settings file, four settings combine.** A profile sets a start and a ceiling for each motion. Overrides lower a motion or an author. Rules in your own words make a landing stricter. Five clean landings raise a motion to its ceiling, and a revert or a closed PR resets it.

**Main first.** On the pull-request route, while main is not green, only a repair that fixes every failing check may land. Then one item lands at a time.

**The repository's own landing rules.** Setup reads how the project lands work and saves it as settings: the route (pull request or straight to main), whether hosted CI gates it, the merge method, which checks run for which files, and steps in your own words. The script enforces them. A landing step in your words must be confirmed at the exact commit.

**The first local run.** During welcome, AFG checks access to the repository and exercises the proposed checks on a clean copy of the default branch on the scheduling machine. It fixes local setup problems it has permission to fix and routes eligible repository repairs through the existing main-repair workflow. The setup report identifies any check that still needs a working dependency, a repair or owner action.

**The exact commit.** A landing needs a passing local test and a clean review of the PR's current head on the current base. Either moving voids both.

**Landing on another branch.** On the pull-request route, `autonomous_target_branch: <name>` in `config.yaml` on the default branch makes that one branch, such as a release or integration branch, the base of every PR a run opens and the branch every landing check reads. Policy, the contract and maps are still read from the default branch; nothing on the target branch, in a PR, or in a local file can approve or change the target, and the name takes no pattern. Everything about landing is then judged on the target: the base a PR must have, its tip for tests, reviews and receipts, its CI health, its branch rules and merge queue. Evidence gathered for one branch never counts for another. A PR into any other branch, the default included, is refused. The script never merges or updates a PR into that branch. GitHub's merge and update calls hold the PR's head commit but not its base, so a retarget just before either would send it to a branch you never approved, and noticing afterward cannot undo that. A run prepares each PR instead: tests, review, rules and a page, then parks it for you with `target-merge-unpinned`, and you merge it after checking its base. Trust earned on one branch does not count on another, and a revert on either the target or the default branch resets it. The target needs CI that reports on its own tip, or no PR on it is ever ready.

**Some changes always wait for you.** Permissions, data deletion and migrations, secrets, billing, releases, major updates, fewer tests, and the CI, scripts and instructions that judge a change. Linter settings and guard tests wait too, except in hands-off. There, its own change to one lands when an independent reviewer finds it narrow and the script sees the check still catch a planted violation; the digest tells you afterward. A file listed in `autonomous_judges` always waits.

**Saying "act on your recommendations".** In a session with you, those words let that session land, after its own read and an independent review, changes a run would leave for you. It still asks about data, migrations, secrets, billing, releases, settings, CI permissions, files in `autonomous_judges`, changes that make a check accept more, security fixes that may not be published yet, and messages to other people.

**Nothing is forgotten.** `~/.compound-engineering/afg/board.md` lists everything in flight in every repository it runs in on this machine, rebuilt from GitHub and the ledgers: open pull requests, unlanded commits and parked items, each with a next step and who takes it, or the date or pull request it waits for. A pull request it opened is its own to finish.

**What it chose, and whether that holds up.** A run records the choices its other records miss, such as an approach it dropped or a step it cut short, with the reason and the commit or pull request that shows it. Before it ends, the script checks that each of those exists and which adopted work has a passing test and a review on record, and a reader that took no part in the work lists what you should look at. The reader stays within your limit on models and providers; when none can run, the report says nothing was read and why. `digest` shows this for one repository and `board.py --all` for every one, including work no audit covered. None of it allows or blocks a landing.

**It decides before it parks.** Parking records what only you can supply and what the run tried first. Parking a pull request for your approval is refused when nothing but its own unfinished steps holds it back. When you answer, each parked item comes with what changed since it was parked: new commits or a rewritten head, checks that flipped, review, mergeability and state changes, who commented or reviewed (counts and links, not the text), and what landed on main.

---

**Projects that are not yours.** In your own fork of a project you cannot push to, `autonomous_landing: upstream` works on the parent's behalf without acting as its maintainer. It tends your open PRs, then fixes bugs it can reproduce. It only prepares: a tested, reviewed branch on your machine, with a title and body in the project's template and no box ticked, after a duplicate search the script makes itself. You push it and open the PR. Nothing is pushed, opened, commented on or closed. Its own files are ignored through `.git/info/exclude`, so a parent that ever commits files at those same paths would overwrite them on a pull. With more than `autonomous_upstream_open` (default 3) of your PRs open there, or that many branches waiting for you, it only tends. A project that takes no AI work gets none.

---

## Agents welcome: the contract

The `welcome:` block of `compound.yaml` on a repository's default branch says what work it welcomes, from whom (the team, named people, anyone), what a change must show, and whether passing work auto-merges or a person looks within a number of days. `/afg welcome` writes it with the owner and leaves the file's other blocks, which belong to other tools, exactly as they were. Anything not listed is refused.

**It is drafted from what the owner already said.** Before it asks anything, `/afg welcome` reads the owner's record: the project's instructions and standards, its learnings, recorded decisions, the owner's review comments, the saved settings, and any place the host already reaches where their words are kept. It connects nothing new. Each drafted term carries a receipt (the quote, where it is, who said it and when) and a status: settled, working rule or contested. `contract.py receipts` confirms every quote is in the source it cites before the owner sees the draft, which proves the words are there and not what they meant, so a second reader checks each term's first quote where it was said. The owner confirms what is filled in and answers only the contradictions and the gaps. The same holds for the settings questions the record answers. Nothing in the record grants authority: the owner approves the settings and the contract as before. Receipts live beside the contract, in `welcome.receipts.json`, not in it. A quote from a private source stays in a file git ignores on the owner's machine, and the committed copy keeps only where it is, who said it and when.

- **Any agent can follow it.** It starts with steps that need no plugin. With Compound Engineering, `/afg` in a clone or fork reads it, does one change of a kind that is open to you, and leaves the pull request to you. You set nothing up.
- **It only makes a landing stricter.** Work the contract calls auto-merge still needs everything above. It binds the repository's own runs too, so list what they do.
- **A stranger's work never auto-merges**, and their code is not run on the owner's machine.
- **The terms are confirmed at the exact commit.** A command under `must` runs with the checks; a sentence under `must` is confirmed like a rule.
- **A kind can be locked to a map.** `fits: MAP.md` on a kind points at a file that lists the project's areas and its gaps in rank order. Work of that kind is welcome only when it closes one open gap and names its id, and `create` and `climb` take their next target from it. Each result goes back on the gap's row, a failed attempt included, so nobody retries it. Only the owner adds or reopens a gap.
- **What a person decides comes as one page:** what changed, why they are needed, what the repository checked, what it touches, and how to undo it. The script builds it from the commit and the receipts. By default it saves the page. `page --inline` returns the same HTML in the JSON response.
- **Promises are counted.** `contract.py promises` compares each outside pull request that names its kind, as `[kind]` at the start of its title or alone on the first line of its body, with when a maintainer first answered. Under ten in 90 days there is no share to show. The badge is optional, and it can look bad.

A `compound.yaml` with no `welcome:` block holds no contract, and nothing outside that block is read. Terms left in a root `contract.yaml`, where they lived before, are not read either, and they are not dropped in silence: every run, and every `contract.py` command that reads the contract, refuses until they are moved under `welcome:` and that file is deleted. A `contract.yaml` about something else is left alone. Work that has started is judged by the contract as it is when it lands. Work keeps the kind it was first recorded under, and that it is that kind is confirmed with its other terms. `rules` and `start_here` are for readers; what is enforced is `work`.

## The budget

`/afg setup` is for whoever pays, once: tokens a month, what is kept back, which repositories in which share. One hourly schedule runs `/afg next`, which picks the repository furthest below its share, writes it a grant (jobs, tokens, kinds of work, an end), runs `/afg` there, and takes the grant back. When too many questions wait for you, it grants only work that merges by itself.

Tokens are read from Claude Code's transcripts on this machine. Where nothing can be read, a grant is charged in full. Work by other hosts inside a measured grant is not counted. Subscription limits are not read. A run stops starting work at its grant's tokens; what is going finishes, so it can pass them.

---

## Motions

| Motion | Work | Today |
|---|---|---|
| `main-red` | Repair a failing default branch | Full |
| `bugs` | Fix reported bugs, including what `/ce-sweep` collected | Full |
| `backlog` | Land, close or park every open PR and issue | Full |
| `stack` | Dependency and framework updates | Full; major versions wait for you |
| `security` | Find and fix security problems | Private repositories; public ones get digest entries only |
| `climb` | Improve a number with `/ce-optimize` | Full, for measured targets with behavior checks and caps |
| `tend` | Upstream only: your open PRs' conflicts, failing checks and review questions | Prepared here; you push and answer |
| `create` | Content, animation and polish with `/ce-ideate` and `/lfg` | Opens PRs; off by default |

---

## Safety

- With no settings file and no saved answer, it asks you once, or reports and stops when nobody is there.
- A saved answer can never allow what a settings file or the project's rules refuse. Settings that are malformed or partial turn it off; they are not read as none.
- Code from people you have not listed is never checked out or run. Code from people you list runs here with access to your files and keychain.
- Closing needs a merged fix, an older duplicate, or a merged replacement, checked by the script.
- Any process running as you can merge without this skill. Branch rules on the server are the only thing that prevents that.
- Runs are locked per checkout. Two machines running it on one repository are not coordinated.
- It needs the GitHub CLI and file locking, so it does not act on native Windows.

Settings, the saved answer and their layering are in [Compound Engineering configuration](./configuration.md).

## Scheduling

One schedule with `/afg next` covers every repository in your budget. The budget skips repositories that have only a saved answer. Without a budget, and for those, use your host's scheduler with the prompt `/afg` in each repository. In T3 Code, use an interval schedule with a new thread per run; a webhook schedule can start a run when an issue or PR opens. When one parked repair blocks every landing and a run has come back with nothing, later runs say it once and stop, until you answer, the default branch moves, or a day passes. It does not read remaining subscription quota: it works until a provider reports a limit, moves to another provider where you allow one, and otherwise waits for the next scheduled run. Two jobs go at once, up to four while processors are idle. Hosted CI that GitHub refuses to start, or that the repository does not have, is skipped in hands-off; a job that ran and failed still blocks. `autonomous_jobs_per_hour` limits it further if you want that.

When something else shares this machine's capacity across repositories, it can write `.context/compound-engineering/afg/allowance.json`: `{"version": 1, "jobs": 2, "expires_at": "2026-01-01T12:00:00Z"}`. While that file exists, `afg` has no more jobs and workers than `jobs` at once, and starts none after `expires_at`; a file it cannot read starts none, and neither does a run that began with one and lost it. Work already going finishes. It may also hold `work` (the contract's kinds that may start) and `tokens` with `granted_at`. `policy` reports it under `allowance`, and a denial names the file. Without it nothing changes; remove it to stop limiting the repository.
