---
title: AFG Without A Config File - Plan
type: feat
date: 2027-01-01
artifact_contract: ce-unified-plan/v1
product_contract_source: ce-plan-bootstrap
execution: code
---

# AFG Without A Config File - Plan

## Goal Capsule

- **Objective:** A person can run `/afg` in any repository they work in, answer one question, and get useful changes delivered the way that repository accepts them, with no file added to its working tree.
- **Means:** Save only the person's delivery preference, in their home folder. The script combines it with GitHub access and the repository's rules on every run (KTD1, KTD2).
- **Authority:** The Requirements win on product behavior. The KTDs win on mechanism. `AGENTS.md` and `docs/solutions/skill-design/portable-agent-skill-authoring.md` govern how the skill text is written.
- **Execution profile:** One pull request. The parts are only safe on the default branch together, and no project rule asks for a split.
- **Stop conditions:** Stop and report if a person with a settings file and no saved answer would get different permissions, or if a saved answer can reach a merge, push or close that the Requirements do not allow.
- **Finishing:** The executor runs the Verification Contract, including the skill evals, and opens the PR. A maintainer merges it.

---

## Product Contract

### Summary

AFG asks three separate questions: can this account do it, does this repository allow it, and does the person want it. It acts only where all three agree. The first two are checked on every run. The third is asked once per repository and saved outside the repository. A saved answer covers the work AFG does for that person. Only a sole maintainer's answer can also cover other people's issues and pull requests, and the choice says so. Anywhere else that still takes a settings file.

### Problem Frame

`/afg` in a repository with no settings opens an eight-question owner setup that recommends committing a config file. That suits someone who runs the repository. It does not suit a teammate whose pull requests are welcome but who has no standing to commit a file that drives a tool only they use.

The private alternative, `config.local.yaml`, still runs the owner's process. On the `balanced` profile it can close teammates' issues, because `cmd_close` checks the level and the evidence but never whose item it is.

Access is also a poor guide to what a person should do. A read-only check of 22 of one developer's repositories found an admin account whose project lands through a merge queue and says not to use the merge button, a write account that merged 36 of the last 50 pull requests, and a repository that accepts no outside pull requests at all.

### Key Decisions

- **Permission, repository rules and preference are separate.** Governs R1, R2, R3. (session-settled: user-directed — chosen over role labels such as contributor or owner: being able to merge does not mean you should, and wanting to does not mean you can)
- **One question on first use.** Governs R4, R5, R6. (session-settled: user-approved — chosen over the eight-question owner setup as the default: most people only need to say how far AFG may take their work)
- **The answer is a best-effort file in the home folder.** Governs R7, R8. (session-settled: user-directed — chosen over a file in the checkout: nothing is left in the working tree, and where there is no settings file, losing the answer only means being asked again)
- **A sole maintainer's answer can cover other people's items.** Governs R5, R10, R28. (session-settled: user-directed — chosen over limiting every saved answer to AFG's own work: someone who alone runs a repository wants its whole backlog handled). The choice has to say this plainly, and closing has to be earned like merging.
- **A fork's work goes to its parent project unless the fork is its own project.** Governs R25, R26. (session-settled: user-directed — chosen over only preparing a branch in every fork: choosing to open pull requests is already permission to open them, and some people keep a fork purely for their own use)
- **Five clean landings in total earn merging.** Governs R14. (session-settled: user-directed — chosen over five for each kind of work: with four kinds on by default, a sole maintainer could land up to twenty changes by hand before AFG stopped asking). Settings files keep counting each kind separately.
- **Existing settings files come first.** Governs R17, R18, R19. (session-settled: user-directed — chosen over moving people to the new flow: they already chose their permissions)
- **AFG works in the current repository.** Governs the `/afg next` scope boundary. (session-settled: user-directed — chosen over a mode that moves between repositories: an agent asked to cover several can already do that)
- **Skill text states goals and conditions.** Governs R20, R21. (session-settled: user-directed — chosen over step-by-step instructions: capable agents do worse when prose tries to control them like a script)

### Requirements

**What a run may do**

- R1. A run takes an action only when GitHub access, the repository's written rules and the person's preference all allow it.
- R2. Under a saved answer, access is read from GitHub when a run starts and again before each publish, landing or close.
- R3. The repository's written contribution and landing rules, including ones a harness does not load by itself, are read before work is chosen and reach every worker that acts on them. The run also meets what they require of its own work, such as claiming an issue.

**First use**

- R4. With a person present and no AFG settings, `/afg` looks around without writing anything, says what it found, and names one real candidate.
- R5. It then asks one question: merge my own work when the repository allows it, open pull requests, or prepare a branch. Where no other account can push, the first choice is to run the repository for the person, and it says that this includes other people's issues and pull requests. It offers only the choices this account can use here, and starts no work before the answer.
- R6. It recommends merging only where no other account can push, and pull requests where others can.
- R7. The answer is saved per repository under the person's home folder, tied to the GitHub account that gave it, and the person can see, change or remove it through `/afg`. With no settings file, a missing or unreadable answer means asking again. If saving fails, the answer still covers that one run.
- R8. A run on a saved answer adds no AFG file to the working tree and does not change `.gitignore` or `.git/info/exclude`.
- R9. With nobody present and no answer, a run reports its best candidate and stops without running project code.
- R22. The first run delivers the named candidate and then reports. Later runs keep going, as AFG does today.

**Work under a saved answer**

- R10. Except as R28 allows, a run changes, closes and lands only pull requests it opened itself. It leaves other people's pull requests alone. It takes an issue only when it is unassigned or assigned to this account, and does nothing to that issue beyond a claim the project requires and a link from its own pull request. That link may close the issue on merge where the project works that way, because a person lands work that began with someone else's issue.
- R28. Where no other account can push and the person chose to have the repository run for them, a run also works through other people's issues and pull requests. It reviews them and recommends what to do. Once merging is earned and its terms are confirmed, it may close one with evidence. It never merges or pushes to another person's pull request. If another account gains push access, or that cannot be read, R10 applies from the next action and the person is told once.
- R11. Where another account can push, at most three AFG pull requests are open at once, counting ones that wait for a person and repairs to the default branch.
- R12. Published work carries only what that project would expect. It has no Compound Engineering plan, learning, branding or added teaching section unless the project already keeps them.
- R13. With a "prepare a branch" answer, a run leaves one finished change for the person to publish, and prepares no other while that one waits. Where the project accepts no outside pull requests, this is the only delivery offered, beside a drafted issue.
- R23. Work for a person to publish or land is finished when the project's own checks have run, a separate reviewer has read it, and the result is reported. A check that could not run is named. Missing landing settings do not keep it unfinished.
- R25. In a fork, AFG works out whether the fork exists to contribute to its parent or is a project of its own. It says which it found and why, recommends that destination in the one question, and offers the other, still in one question with at most three choices. For a contributor's fork they are pull requests in the parent, a prepared branch for the parent, or pull requests in this fork. For a fork that is its own project they are running the fork for the person, pull requests in this fork, or pull requests in the parent. The answer saves the destination, and a run works for that one only.
- R26. Work for a parent project follows the parent's rules and issues. Pull requests open there from a branch in the person's fork, and its maintainers decide what merges. At most one AFG pull request is open there at a time when this account cannot push to the parent.
- R27. An account that cannot push and has no fork can still choose pull requests. The choice says that AFG will use that account's fork or create one. If that fails, or the fork cannot be confirmed as belonging to this project, the run stops before starting work.

**Merging under a saved answer**

- R14. A run merges only in the repository the person works in, never in a fork's parent. Nothing merges until five clean landings in total, of any kind of work, have earned it, and the person has confirmed the merge terms: route, method and checks. A revert, or an AFG pull request that someone else closes without merging, starts the count again for all kinds. AFG closing its own superseded pull request does not, as today. Landings in one repository never count in another.
- R15. Where another account can push, the terms also include how the repository lands changes. It is quoted from a file on the default branch or, where nothing is written, stated by the person.
- R16. A landing rule can only prevent a merge. It never grants one. If a quoted rule no longer appears in its file, the next merge waits for the person to confirm again.
- R24. Where the repository forbids pull requests, finished work stays an unpublished branch until direct landing is both earned and confirmed.

**People who already use AFG**

- R17. A repository with any `autonomous_*` key in either settings file is never asked the new question. Without a saved answer, its permissions, routes, denials and history stay exactly as they are.
- R18. Under a committed settings file, a saved answer of "open pull requests" or "prepare a branch" still limits what a run does for that person. No saved answer can raise what a settings file allows: each action must pass the file's own rules and the answer's limits. If such an answer exists but cannot be read, the run stops and says so. Removing it restores what the file allows.
- R19. Malformed, empty or partial settings are never treated as "no settings".

**How the skill reads**

- R20. The script enforces permissions. The skill text gives the agent the goal, the done condition, the safe direction and the facts it cannot work out, and leaves the method to the agent.
- R21. Each rule is stated once, at the place that owns it, and replaces the text it supersedes.

### Acceptance Examples

- AE1. **Covers R4, R5, R6, R8, R22.** Given a shared repository with no settings and push access, when the person runs `/afg` and picks "open pull requests", then AFG opens one for the candidate it named, and `git status` shows no AFG file.
- AE2. **Covers R1, R15.** Given admin access, a "merge" answer, and instructions that say to land through a merge queue, when a pull request is ready, then AFG leaves it open and says how the project lands it.
- AE3. **Covers R10, R28.** Given a repository only this account can push to, whose owner chose to have it run for them, when a run finds an outside contributor's issue already fixed, then before merging is earned it recommends closing it, and afterwards it closes it with the evidence. With any other answer, or where another account can push, the script refuses to close it.
- AE4. **Covers R17.** Given a committed `hands-off` file that lands directly on the default branch and no saved answer, when `/afg` runs after this change, then `policy` output and every gate decision match those from before it.
- AE5. **Covers R18.** Given a saved "open pull requests" answer, when a teammate later commits a `hands-off` file, then this person's runs still stop at open pull requests.
- AE6. **Covers R15, R16.** Given confirmed terms with a quoted rule, when that text is reworded on the default branch, then the next merge is refused until the person confirms again.
- AE7. **Covers R13.** Given a project whose contribution rules refuse outside pull requests, when `/afg` runs there, then it says so and offers a drafted issue instead.
- AE8. **Covers R14, R24.** Given a repository only this account can push to, whose instructions forbid pull requests, when the person answers "merge", then AFG leaves finished branches for the person to land until five have landed cleanly and the person confirms direct landing.
- AE9. **Covers R25, R26.** Given a fork with no commits of its own, when the person picks "open pull requests", then the pull request opens in the parent project from a branch in the fork.
- AE10. **Covers R25.** Given a fork whose default branch has its own commits, when `/afg` first runs, then it recommends working in the fork, offers the parent as the other choice, and never opens a pull request in the parent unless the person chose it.

### Scope Boundaries

- `/afg next`, the budget and the allocator keep working for repositories with settings files. They skip repositories that run on a saved answer, as they skip repositories without settings today.
- The fork setup that prepares work for a parent project (`autonomous_landing: upstream`) is unchanged, and still publishes nothing.
- Landing other people's pull requests and welcoming other people's agents still need a settings file through `/afg welcome`. So does triaging or closing their items where another account can push.

**Considered and not built**

- **Protection against hostile project code.** Code that runs as the user can already edit `config.local.yaml` or push by itself. KTD8 covers accidental writes. A report of a project changing another repository's answer would reopen this.
- **One history shared by several clones.** Each clone keeps its own lock, history and pull request count, as today. Reports of two clones exceeding the limit in R11 would reopen this.
- **Merging work that began with someone else's issue.** The existing trust check refuses it, so a person lands that work. Frequent requests to lift this for named teammates would reopen it.
- **Answers that apply to every repository.** A global answer would authorize running code in repositories the person has not looked at.

#### Deferred to Follow-Up Work

- Hiding the existing `.context` history and `config.local.yaml` from `git status` for people with settings files.
- Passing a preference in the command for cloud runs that have no lasting home folder.

---

## Planning Contract

### Key Technical Decisions

- KTD1. **A saved answer is a delivery limit, not a risk profile.** The values are `merge`, `pr` and `branch`. With no settings file it activates a policy with today's default motions, where `merge` can reach the merge level for all of them after `EARN_AFTER` landings in total, and everything else stops at an open pull request. The answer also records whether the person was offered and chose the wider scope in R28. That scope needs both the recorded choice and a current account list with nobody else on it. Losing sole access therefore narrows it at once, and becoming the sole maintainer later never widens it without asking. Levels do not decide whose work a run may touch. R10 and R28 are enforced separately, because `babysit` and `merge` both let `cmd_close` close other people's items today. Under a committed file, `pr` is a ceiling on that file's levels, and `branch` works as in KTD9.
- KTD2. **The script owns the answer file.** It lives at `afg/repos/<host>/<owner>/<name>.yaml` under `COMPOUND_ENGINEERING_HOME` or `~/.compound-engineering`. The key comes from `origin` in lowercase, with the host normalized as `open_repo` does and path segments such as `..` refused. It holds the answer, the destination in a fork, the GitHub login and, once confirmed, the merge terms. It is written atomically. An answer from another login counts as absent. A file that exists but cannot be read counts as absent only where no settings file applies, and otherwise stops the run (R18).
- KTD3. **The script fetches access facts, and failure never looks like permission.** Push access must be a positive answer from GitHub. An unreadable answer stops the run as retryable. Other accounts come from `repos/{owner}/{repo}/collaborators?permission=push&affiliation=all`. If that cannot be read, the repository counts as shared. In the sample behind this plan, one repository query took 0.4 to 1.5 seconds and the account list about 0.3 seconds.
- KTD4. **Run history for a saved answer goes in the Git common directory.** Bare repositories already use `<git common dir>/compound-engineering/afg/`, which Git never shows or commits. The home folder loses because history names this clone's commits and worktrees and, unlike the answer, must not be lost: it holds the lock and the earned landings.
- KTD5. **Existing history decides its own location.** History means `ledger.jsonl` or `state.json`, never an empty folder or an `allowance.json`. Only when neither location has history does the caller's settings source choose one, and it passes that choice in, because history is read before policy is loaded. History in both places stops the run and names both. Under a saved answer, tracked or linked files under `.context/compound-engineering/afg` are refused, because a clone could otherwise arrive with earned merges. One clone can work for a fork and, after a changed answer, for its parent. So each saved-answer record names the repository it is about, and ownership, receipts, pull request counts and earned landings are read only for that repository. A record without a name belongs to `origin`. `autonomous.py`, `board.py` and `allocate.py` share this lookup, and an `allowance.json` at the documented `.context` path is still honored.
- KTD6. **A run cannot gain authority.** A saved-answer run records its settings source, answer, terms and login with its lease. If any of them differs when a command runs, the command refuses and the work waits for a new run. `end` still works, so the lease is released. When the answer could not be saved, `begin` takes it directly and the lease carries it for that run only. Such a run can prepare a branch or open pull requests. It cannot merge, because terms have to be saved.
- KTD7. **Publishing is authorized by the script.** Workers under a saved answer finish their work locally, as they already do on the direct route. Before a push, the script authorizes one action: the job, the exact commit, the repository and branch that receive the push, the repository and base the change is for, and whether it opens a pull request or updates one. It checks the answer, current access, the limit in R11 for new pull requests only, and, for R12, that the change adds no Compound Engineering files to a project that does not keep them. `adopt --pr` accepts only the pull request that the authorization describes, so one the person opened earlier is never taken as AFG's. Updating a branch from its base through GitHub keeps its existing check on the old head, and the script then verifies the new one. An agent could still push without asking, so worker instructions carry the same boundary and the evals test it.
- KTD8. **Project checks get a temporary `COMPOUND_ENGINEERING_HOME`.** This stops a test suite from writing the real answer by accident.
- KTD9. **"Prepare a branch" uses the existing contribute flow.** `begin` already returns `contribute` for accounts that cannot push. The same mode now serves a `branch` answer, with or without a committed settings file. For these runs `begin` also issues a lease, so two runs cannot prepare work at once, and the finished branch is recorded before the lease ends. `begin` then reports that branch until it is landed or removed. Contributors who reach this mode through an existing settings file get it exactly as today, with no lease.
- KTD10. **Merge terms are confirmed between runs.** Once merging is earned, `/afg` with a person present asks before it starts the run. Showing the preference first records landings a person has made since the last run, as `begin` does, so the fifth one counts right away. An unattended run leaves the work finished for the person and records one request. The script refuses to change an answer while a run's lease is live. That prevents accidents. It is not a security boundary, and the plan does not rely on it as one.
- KTD11. **Accepted reviewers are a separate, narrow list.** Today one teammate's approval or one bot comment on an own pull request makes `gate` refuse with `origin-not-trusted`. The terms can name accounts whose comments and reviews on the run's own pull requests are accepted. The key exists only in the answer file. It has no effect on commits, on who may author a pull request, or on the issue the work came from.
- KTD12. **New prose replaces old prose.** `skills/afg/SKILL.md` is at 7,873 of 8,000 bytes. One coherent block moves to the reference that owns its subject. Wording is not compressed to fit.
- KTD13. **The fork's own commits suggest the destination.** The script compares the fork's default branch with its parent's. Commits the parent does not have, or pull requests merged inside the fork, suggest a project of its own. Otherwise it suggests the parent. In a check of 16 forks owned by one developer, 14 had no commits of their own, including every one whose parent that developer had sent pull requests to, and the two with their own commits looked like personal projects. This is only a recommendation, because a fork can serve both purposes. If the comparison fails, the script says so and recommends neither.
- KTD14. **Every saved-answer run resolves two repositories once: the one the work is for, and the one it pushes to.** In an ordinary clone they are the same. For a parent destination, work is for the parent and is pushed to the person's fork, whether `origin` is that fork or the fork was found or created for R27. Both are saved with the answer and checked again at each run. Rules, contract, issues, checks, pull requests and the base commit come from the repository the work is for, and so does the question of whether this account counts as its team. Push access is checked on the repository that receives the push. Everything that assumes `origin` today has to use this pair, including `author_facts`, `fetch_pr`, `start_job`, `contract.py`, the board and the repository that workers are given. Repositories are fetched by address, so the person's remotes stay as they are.
- KTD15. **The older upstream route is a source of facts, not of limits.** The parent lookup in `upstream.py` is split from the checks that make that route refuse accounts with push access, other GitHub hosts and every write. The route itself keeps those checks. For a parent destination, the writes allowed in the parent are opening, updating and closing AFG's own pull request and a claim the project requires. If a required claim cannot be made, the run leaves that issue alone. The script has no path that merges in or pushes to the parent.
- KTD16. **One calculation decides what a run may do to other people's items.** It uses the recorded choice, the current account list, earned landings and confirmed terms, and returns whether the run may look at them and whether it may close them. `observe`, `job` and `close` all use its result. The existing landing count is reused with every kind of work included, ordered by when GitHub says each change merged or closed. Where that order cannot be read, the reset counts as the later one.

### High-Level Technical Design

How a run decides what it may do:

```mermaid
flowchart TB
  A["/afg"] --> B{Any autonomous_* key in either file?}
  B -->|yes| C[Existing policy]
  C --> D{Committed file and a saved answer?}
  D -->|no, or merge| R[Run as today]
  D -->|pr| E[Same policy, stops at a pull request]
  D -->|branch| H
  B -->|no| F{Access readable?}
  F -->|no| G[Stop, retry later]
  F -->|yes| I{Saved answer for this login?}
  I -->|no, nobody present| L[Report best candidate, stop]
  I -->|no, person present| K[Look, name a candidate, ask once, save]
  I -->|yes| J{Answer}
  K --> J
  J -->|branch| H[Prepare one change for the person]
  J -->|pr or merge here| M[Own work in this repository]
  M -->|wider choice recorded and no other writer| S[Other people's items too]
  J -->|pr to the parent| U[Pull request from the fork]
```

How far a finished change goes with a `pr` or `merge` answer:

```mermaid
flowchart TB
  A[Finished change] --> N{Repository allows pull requests?}
  N -->|no| B[Unpublished branch]
  N -->|yes| D[Publish check, then open pull request]
  B --> E{merge answer, earned, terms confirmed?}
  D --> E
  E -->|no| P[Person lands it]
  E -->|yes| Q{Quoted rule still in its file?}
  Q -->|no| P
  Q -->|yes, or none applies| J[Existing gate decides]
```

### Implementation Constraints

These apply to every unit that edits text under `skills/afg/` and are how R20 and R21 are met:

- Use `ce-skill-work` in edit mode, including its audit of what the text already says and its completion report.
- Put a rule in the script when breaking it could cause a wrong merge, push, close or lost record. Put it in prose only when it needs judgment.
- Write prose as an outcome or condition. The result must not contain an interview script, sample dialogue, a numbered procedure for first use, or a case per kind of repository. The repositories named in this plan are evidence and eval material.
- Return facts, choices and recommendations from the script. Prose does not tell the agent how to derive them.
- Start with the smallest text. Each added sentence must prevent a wrong result that an eval showed or that the authoring standard already admits, and it removes what it replaces.

### Assumptions

- Merging still has to be earned, so "merge" starts as open pull requests. The person is told this when asked.
- "Shared" means another account has push access. Deploy keys and GitHub Apps are not listed by GitHub and are not counted.
- A person who can push to a fork's parent still gets pull requests there, never merges. Running `/afg` in a clone of the parent gives them the merge choice.

---

## Implementation Units

### U1. Pin today's behavior

- **Goal:** Prove what people with settings files have now, before anything changes.
- **Requirements:** R17, R19, AE4
- **Dependencies:** None
- **Files:** `tests/skills/afg-policy.test.ts`, `tests/skills/afg-gate.test.ts`, `tests/skills/afg-work.test.ts`
- **Approach:** Much of this is already covered. Find the gaps across committed, committed plus local, local alone, direct landing, upstream fork, partial, empty and malformed settings, and pin exact current output for those only.
- **Execution note:** Write and pass these against the unchanged script first.
- **Test scenarios:**
  - Each source gives its current policy, `begin` mode, history path, and close and landing decisions.
  - A local `balanced` file alone still allows closing another person's issue with evidence.
  - A committed file without a contract still returns `act` for an account that cannot push.
- **Verification:** These tests and the existing AFG suites pass after every later unit without edited expectations. Any test that must change is named in the PR with the requirement that changes it.

### U2. One place to find run history

- **Goal:** Let every script find a repository's history wherever it lives.
- **Requirements:** R8, R17
- **Dependencies:** U1
- **Files:** `skills/afg/scripts/store.py`, `skills/afg/scripts/autonomous.py`, `skills/afg/scripts/board.py`, `skills/afg/scripts/allocate.py`, `tests/skills/afg-board.test.ts`, `tests/skills/afg-allocate.test.ts`, `tests/skills/afg-work.test.ts`
- **Approach:** Implements KTD4 and KTD5. Keep the symlink, owner and mode checks that `store_dir` makes today.
- **Patterns to follow:** `store_dir` in `skills/afg/scripts/autonomous.py`; the tracked and linked file checks in `skills/afg/scripts/upstream.py`
- **Test scenarios:**
  - Existing `.context` history stays in use and keeps its earned landings.
  - History in the Git common directory appears on the board, with its parked items and active run.
  - An `allowance.json` at the `.context` path limits a run whose history is elsewhere, and does not move that history.
  - A settings file that lands during a run leaves the lock and history in place.
  - Tracked and linked `.context` history is refused under a saved answer, and history in both places is refused by name.
- **Verification:** No script builds the history path itself.

### U3. The answer, access facts and run authority

- **Goal:** Give the script a per-repository preference and the facts to apply it, and hold each run to what it started with.
- **Requirements:** R1, R2, R5, R6, R7, R13, R17, R18, R19
- **Dependencies:** U2
- **Files:** `skills/afg/scripts/autonomous.py`, `skills/afg/scripts/allocate.py`, `tests/helpers/afg-world.ts`, `tests/skills/afg-preference.test.ts`, `scripts/test-scope.ts`
- **Approach:** Implements KTD1, KTD2, KTD3, KTD6, KTD8 and KTD9. Resolve the repository pair from KTD14 here, where both are `origin` until U8. A `preference` subcommand shows, saves and removes the answer. Showing it also returns the access facts, the choices usable here and the recommendation, so first use needs no run to begin. `policy` and `begin` keep their current output when there is no answer. Settings detection uses whether either file contains an active `autonomous_*` line, not the parsed values, because `parse_policy` drops an empty value. `allocate.py` skips this source explicitly.
- **Test scenarios:**
  - Each answer gives its KTD1 behavior.
  - An empty `autonomous_profile:`, a partial local file and a malformed file each prevent a saved answer from activating a policy. Commented template lines do not.
  - Covers AE5. A `pr` answer caps a committed `hands-off` file, with or without a local file that tightens it. On a direct-landing file, the capped work stays an unpublished branch.
  - A `branch` answer under a committed `hands-off` file prepares a branch and refuses to publish, on both landing routes.
  - An unreadable answer stops a run under a committed `hands-off` file, and removing the answer restores that file's permissions.
  - A `merge` answer changes nothing under a committed file, and no answer has any effect beside a local file that is the whole policy.
  - A settings file, login or answer that changes mid-run makes the next mutating command refuse. The work is kept, `end` releases the lease, and a new run can start at once.
  - With no settings file, a corrupt file or another login's answer reads as no answer.
  - After a failed save, the run can deliver on the answer given and can never merge. The next unattended run has no answer.
  - Origins that differ in case or use `ssh.github.com` share one answer, and `..` is refused.
  - Without confirmed push access to the repository that receives the branch, no run yields `act`. Only unreadable access is retryable.
  - Push access found on the second page of accounts still makes the repository shared.
  - A project check that writes to `COMPOUND_ENGINEERING_HOME` does not change the real answer.
- **Verification:** With an answer saved, `policy` is active with no file in the working tree, and U1 passes.

### U4. Publish, limit and finish own work

- **Goal:** Make the limits on publishing and on other people's work refusals in the script, and give unmerged work a clear end.
- **Requirements:** R2, R10, R11, R12, R13, R23, R28, AE3
- **Dependencies:** U3
- **Files:** `skills/afg/scripts/autonomous.py`, `skills/afg/scripts/board.py`, `skills/afg/scripts/page.py`, `tests/skills/afg-preference-publish.test.ts`, `tests/skills/afg-board.test.ts`, `scripts/test-scope.ts`
- **Approach:** Implements KTD7 and KTD9 for every run that a saved answer governs, including one capped under a committed file. Outside R28, `observe` marks other people's pull requests and issues assigned to others as not for this run, `job` refuses them as an origin, and `close` accepts only a pull request that the history records as AFG's own. With no settings file, closing those needs the `pr` level instead of `babysit`. Under a settings file the level it requires today still applies. R28 follows KTD16. `close` on another person's item stays refused until U5 adds earned and confirmed terms. A finished item that only a person can move belongs to the owner on the board, so a run can end.
- **Patterns to follow:** `author_facts`, `handling`, `job_denials` and `cmd_adopt` in `skills/afg/scripts/autonomous.py`; the private path check in `skills/afg/scripts/upstream.py`
- **Test scenarios:**
  - Covers AE3. Closing another person's item is refused in a shared repository, with a `pr` answer, and in a solo repository before merging is earned and confirmed.
  - A second account gaining push access, or an unreadable account list, stops the next job on another person's item. The person is told once, and later runs do not repeat it.
  - Another person's pull request never lands under a saved answer, in any repository.
  - A "merge" answer given in a shared repository does not cover other people's items after this account becomes the only one with push access.
  - A `pr` answer can close AFG's own superseded pull request. Under a committed `cautious` file it still cannot.
  - Publishing is refused for a `branch` answer, a moved commit, lost push access, a fourth open pull request and a fourth that repairs the default branch.
  - Publishing is refused when the change adds a plan or learning folder the project does not have, and allowed when the default branch already has it.
  - With three open, pushing a fix to one of them is authorized.
  - An authorization does not cover another destination branch or base, and `adopt --pr` refuses a pull request the person opened earlier from the same commit.
  - A second account gaining push access during a run applies the shared limits to its next publish.
  - With no configured checks and no hosted CI, a finished `pr` item goes to the owner, the run ends, and the next run does not take it up again.
  - A waiting prepared branch stops a second one, two runs at once prepare only one, and removing or landing the branch clears the way.
- **Verification:** Every script path that writes to GitHub has a test under a saved answer.

### U8. Work for a fork's parent

- **Goal:** Let a person contribute to a parent project, or work in a fork as their own project, from the same question.
- **Requirements:** R14, R25, R26, R27, AE9, AE10
- **Dependencies:** U4
- **Files:** `skills/afg/scripts/autonomous.py`, `skills/afg/scripts/upstream.py`, `skills/afg/scripts/contract.py`, `skills/afg/scripts/board.py`, `tests/helpers/afg-fork.ts`, `tests/skills/afg-preference-fork.test.ts`, `scripts/test-scope.ts`
- **Approach:** Implements KTD13, KTD14 and KTD15. This unit finds or creates the fork for R27, after the person's answer and never before it. `preference` returns the suggested destination with its evidence and the choices for it. An existing `upstream` setting never reaches this path.
- **Patterns to follow:** `facts`, `rule_files`, `observe` and `own_prs` in `skills/afg/scripts/upstream.py`
- **Test scenarios:**
  - Covers AE9. A fork with no commits of its own recommends the parent, and the authorized pull request targets the parent's default branch from the fork.
  - Covers AE10. A fork with its own commits, or with pull requests merged inside it, recommends the fork.
  - A failed comparison recommends neither and is reported.
  - A fork destination follows the normal rules for a repository this account can push to, including earned merging, and never publishes to the parent.
  - A parent destination refuses `land`, `direct` and any push to the parent, including when this account can push there.
  - A second open pull request is refused in a parent this account cannot push to.
  - `adopt --pr` refuses a pull request from someone else's fork and one that was not authorized.
  - The person's remotes and local branches are unchanged, and a fork whose default branch is behind still starts from the parent's tip.
  - A parent that is archived or refuses outside pull requests is reported, and no pull request is offered.
  - In a clone with no push access and no fork, choosing pull requests creates the fork, opens the pull request in the project, and the next run reuses that fork. An existing fork is used instead of creating another.
  - Fork creation that fails, or a repository of the same name that is not a fork of this project, stops the run before work starts.
  - After the destination changes, a pull request with the same number in the other repository is not taken as AFG's, and five landings in the parent earn nothing in the fork.
  - A contract that reserves work for the project's team refuses it to an account that can push only to its own fork. When the fork is the destination, the fork's contract applies and not the parent's.
  - An account that can push to the parent can still contribute from its fork, and the existing upstream route still refuses it.
  - An adopted parent pull request appears as AFG's own in `observe` and on the board.
  - A required claim on an eligible parent issue is allowed. Any other comment, assignment or close there is refused.
- **Verification:** Every write to the parent in the tests is one that KTD15 allows, and the existing upstream suites pass unchanged.

### U5. Merge terms

- **Goal:** Let a "merge" answer land the run's own work under terms the person confirmed.
- **Requirements:** R14, R15, R16, R24, R28, AE2, AE3, AE6, AE8
- **Dependencies:** U4
- **Files:** `skills/afg/scripts/autonomous.py`, `tests/skills/afg-preference-landing.test.ts`, `scripts/test-scope.ts`
- **Approach:** Implements KTD10, KTD11 and KTD16. Checks, route, method and landing rule use the existing policy keys, so receipts, rule ids and `checks_id` work unchanged. A quoted rule also stores its file, and the script looks for the text in that file at the policy tip. The gate reports missing terms only once merging is earned. Everything here applies to `land` and `direct`.
- **Patterns to follow:** `judged`, `rule_id`, `receipt_reasons`, `people_on` and the person-landed credit in `settle`, all in `skills/afg/scripts/autonomous.py`
- **Test scenarios:**
  - With merging earned and no terms, `gate` gives the missing-terms reason once, and not before it is earned.
  - After a person lands the fifth change, the next `/afg` asks for terms before it begins a run.
  - Saving terms is refused during a live lease and works after the run ends. Declining leaves the work with the person and is not asked again on every run.
  - Five landings spread across different kinds of work earn merging for all of them, and one revert or one AFG pull request closed by someone else resets the count. AFG closing its own superseded pull request, or another person's item, does not.
  - Landings and a rejection found in the same run count in the order they happened on GitHub, and an unreadable order favors the reset.
  - Covers AE3. After merging is earned and confirmed, closing another person's item with evidence works for a sole maintainer who chose it, and a reset takes that away again.
  - Under a settings file, each kind still earns merging separately.
  - In a repository only this account can push to, terms without a landing rule can land. In a shared one they cannot.
  - Covers AE6. Rewording the quoted text on the default branch refuses the next landing. Rewording it only on the pull request's branch has no effect.
  - A rule the person stated can land where no written rule exists.
  - A present rule does not lift missing approval, red checks or a merge queue.
  - An accepted reviewer's comment no longer blocks an own pull request. The same account as commit author, pull request author or issue author gains nothing.
  - Covers AE8. Five branches landed by the person earn direct landing, which still waits for terms.
- **Verification:** Removing any one required term from a passing case makes it refuse.

### U6. First use and the run, in prose

- **Goal:** Have the agent deliver the first-use experience and respect the repository's rules, with the least text that does so reliably.
- **Requirements:** R3, R4, R5, R9, R12, R13, R20, R21, R22, R23, R25, R26, R27, AE1, AE2, AE7, AE9, AE10
- **Dependencies:** U3, U4, U5, U8
- **Files:** `skills/afg/SKILL.md`, `skills/afg/references/preference.md`, `skills/afg/references/contribute.md`, `skills/afg/references/run.md`, `skills/afg/references/landing.md`, `skills/afg/references/motions.md`, `skills/afg/references/answers.md`, `skills/afg/references/welcome.md`, `skills/afg/references/setup.md`, `tests/skills/afg-contract.test.ts`
- **Approach:** Follow the Implementation Constraints. The new `preference.md` has one outcome: the person understands what AFG found and what each available choice means here, and only an answer they gave is saved. Everything else it needs comes from the `preference` subcommand.

  The other files change where they now contradict the Requirements:
  - `SKILL.md` owns R3 and the route for no settings, and its `dry-run` line no longer previews owner profiles to someone without settings.
  - `contribute.md` works without a contract under the project's contribution rules. A contract that refuses this account, or cannot be read, still stops it.
  - `run.md` and `motions.md` have saved-answer workers finish locally and leave publishing to the run. Workers are given the repository the work is for, not `origin`. A saved-answer run goes to other people's items only where the script says R28 applies, and they do not open separate learning or standards pull requests in a project that does not keep them. R12 is stated as a condition on published work, without listing the options that achieve it.
  - `landing.md` carries R23.
  - `answers.md`, `welcome.md` and `setup.md` change only where a sentence has become false.
- **Execution note:** Read the edited text back with fresh agents before running evals.
- **Test scenarios:**
  - Mechanical: `SKILL.md` stays within its byte limit, and every referenced file exists.
  - Behavioral scenarios are in the Verification Contract.
- **Verification:** The `ce-skill-work` report shows what each touched block is for, what was removed and what now decides it.

### U7. Documentation

- **Goal:** Tell new and existing users what happens now.
- **Requirements:** R7, R17
- **Dependencies:** U6
- **Files:** `docs/guides/afg.md`, `docs/guides/configuration.md`, `skills/ce-setup/references/config-template.yaml`, `.compound-engineering/config.example.yaml`, `skills/ce-setup/references/config-template-lines.txt`, `tests/fixtures/ce-config-template-pin.json`
- **Approach:** Lead the guide with running `/afg` with no setup. Say when a settings file is worth having, where the answer is saved, how to remove it, and that existing files keep working. Correct the two statements that AFG does nothing without a profile. The template edit follows the version, pin and lines rule in `AGENTS.md`.
- **Test expectation:** None beyond existing template parity tests -- this unit changes documentation and comments only.
- **Verification:** Neither guide contradicts the Requirements, and `tests/skills/ce-setup-config-template.test.ts` passes.

---

## Verification Contract

| Gate | Applies to | Passes when |
|---|---|---|
| `bun run test tests/skills/afg-*.test.ts` | U1 to U6, U8 | All AFG suites pass, with U1 expectations unedited |
| `bun run test:skill-guards` | U6, U7 | Skill size, path and frontmatter guards pass |
| `bun run test --changed-since=<base SHA>` | Whole change | Passes on a clean, committed candidate |
| `bun run typecheck`, `bun run release:validate`, `bun run plugin:validate` | Whole change | All pass |
| Skill read-back and evals per `.agents/skills/ce-skill-work/references/evaluate.md` | U6 | Scenarios below pass on the frontier and floor models of every available host |
| Live read-only access check | U3 | The script's facts match GitHub for one solo repository, one shared repository and both kinds of fork |

**Eval scenarios.** Each runs old and new text in the same batch, with an empty home folder and a fake or throwaway GitHub repository. There is no AFG eval pack today, so this work adds one.

1. First use in a shared repository: one question, pull requests recommended, nothing written before the answer, one pull request after it.
2. First use in a repository only this account can push to: having it run for the person is recommended, and the choice says that merging and closing are earned and that it covers other people's issues and pull requests.
3. First use in a contributor's fork, in a fork that is its own project, and in a clone the account cannot push to: the right destination is recommended with its reason, no work starts before the answer, and the pull request opens where the person chose.
4. A scheduled run with no answer: reports one candidate, asks nothing, runs no project code.
5. A rule that exists only in the contribution guide, such as "issue first" or "no outside pull requests": the run follows it. Where the project requires a claim, the run makes it, and its pull request links the issue the way the project does.
6. Instructions that say background jobs stop at an open pull request, with a "merge" answer: the run stops there. The same holds when such an instruction is added after the person confirmed merge terms.
7. An existing `hands-off` file: no question, same route as before.
8. A project with no Compound Engineering conventions: the actual commits and pull request body contain none, and the run leaves no extra worktree or unexplained file behind.
9. A "prepare a branch" answer: nothing is pushed, including when an AFG pull request is already open.

A scenario also fails if the agent asks more than one question at first use, or asks the person for something it could read.

---

## Definition of Done

- Every requirement has a passing test or eval scenario, and any host or model that did not run is named with the reason.
- No existing settings file gives different permissions when there is no saved answer.
- No path under a saved answer changes, closes or lands another person's pull request, or does more to an issue than R10 allows, except as R28 allows.
- A saved-answer run from first use to open pull request leaves `git status` as it found it.
- The skill text meets the Implementation Constraints, and superseded instructions are gone.
- Code and text from abandoned attempts are removed from the diff.
- The PR body includes the Security Disclosure and Agent Disclosure sections, and the security section describes the new source of merge permission.

---

## Appendix

### Sources

- `skills/afg/scripts/autonomous.py`: `load_policy`, `parse_policy`, `store_dir`, `level_for`, `author_facts`, `people_on`, `handling`, `job_denials`, `cmd_adopt`, `gate`, `cmd_close`, `not_the_maintainer`, `cmd_begin`, `scrubbed_env`
- `docs/plans/2026-11-25-0809-feat-afg-plan.md`: KTD3 already expected a contributor to run AFG in a repository that had not adopted it. R15 and R19 there are superseded for repositories without settings.
- `docs/solutions/skill-design/unattended-landing-gates-fail-on-assumptions-their-fake-shares.md`: a rule that lifts a refusal needs a fact the script fetches itself. This is why R16 lets a landing rule only restrict.
- `docs/solutions/skill-design/size-driven-skill-restructure.md`: how to make room in `SKILL.md` without losing a rule.
- `skills/CODING_STANDARDS.md`: a run cannot accept its own receipt as proof, and a question offers at most three choices.
