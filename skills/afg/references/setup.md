# Set up who pays

Interactive only. This is the payer's own setup, once, on one machine: how many tokens to spend, on which repositories, and when. It changes no repository and decides nothing that happens inside one. A repository's own settings are `references/welcome.md`.

Use one question at a time, through the host's blocking question tool as `references/welcome.md` describes. With `~/.compound-engineering/afg/budget.yaml` present, show the safe settings from `allocate.py check` and ask only about what the user wants to change. Offer choices based on the repositories, their contracts, and the host's schedules.

The budget file may contain a Jira credential. Keep the raw file out of the conversation and preserve its Jira block when editing the budget. If an edit requires reading the credential, have the operator edit the file directly.

## Questions

1. **Which repositories, in what share.** Each by its local folder. Say which have settings, which have a contract, and which have neither and will be skipped. `everything`, or the kinds of work from its contract.
2. **How many tokens a month.** Only tokens are counted, and only where this host's transcripts can be read (Claude Code today); a grant that cannot be measured is charged in full. Say that subscription limits are not read, so a run still ends where the provider ends it.
3. **How much to keep for the user.** A percentage that is never granted (default 20%), and hours in which nothing starts.
4. **How much at once.** Tokens and hours for one grant (default two hours), and jobs at a time (default 1).
5. **How many questions may wait for the user** (default 5). At that many, only work that merges by itself is granted.

Write `~/.compound-engineering/afg/budget.yaml`:

```yaml
budget: 1
tokens_per_month: 50 million
keep_for_me: 20%
my_hours: 09:00-12:00
jobs_at_once: 1
grant_hours: 2
grant_tokens: 2 million
waiting_limit: 5
repos:
  - { path: ~/my-app, share: 60%, work: everything }
  - { path: ~/team-app, share: 40%, work: [speed, bugs] }
```

`allocate.py check` must call it sound. Then show `allocate.py next --dry-run`, which grants nothing.

## Schedule

One schedule for the user, not one per repository: hourly, with the prompt `/afg next` (rendered as `references/welcome.md` says), from any project. Look at the host's schedules first. A schedule that still runs `/afg` in one of these repositories spends without a grant: list those and ask whether to stop them. Never stop, start or resume one unasked.

Where the host already has an allocator that writes the same allowance file, say so: this one leaves a repository alone while another's allowance is there, so only one of them should have it.
