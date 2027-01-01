# Compound Packs

*Experimental — the shape may change.*

A **Compound Pack** ingests domain knowledge into the steps of Compound Engineering at runtime. It is a folder of prescriptive rules that the pipeline reads at the moments judgment happens: `ce-brainstorm` and `ce-plan` ground requirements and plans in the rules that apply, and `ce-code-review` / `ce-doc-review` flag work that contradicts them. Every constraint a pack shapes is cited — `(pack: <id>, <path within the pack>)` — so a reader can trace any rule back to its file. A rule that says it is a working rule is cited `(pack: <id>, <file>, working rule)`, so the reader also sees how settled it is ([Status and evidence](#status-and-evidence)).

**A pack is not a skill.** A skill is something CE can *do*; a pack is something CE must *know* while doing it. See [Why packs aren't skills](#why-packs-arent-skills).

Where a [Learning](./ce-compound.md) records what a past problem taught, a pack says what work in its domain **must honor**: "Rails owns routes and props; pages don't get a parallel JSON API", "recovery flows re-verify identity", "every module documents its adoption boundary".

Packs are **declared, never scanned**: nothing happens until the repo's `compound.yaml` names one. A declared pack also brings the pack it says it [extends](#extending-a-pack). With no `uses:` key, every skill behaves exactly as before.

## Create your first pack (repo-local, 2 minutes)

The quickest path is `/ce-setup pack:house-rules`. It previews and, on your approval, writes `compound-packs/house-rules/` with a one-line `README.md` and a first rule file from a template, appends `- source: compound-packs/house-rules` under `uses:` in `compound.yaml`, and runs the health check so you see the pack resolve. Describe the pack and its first rule in the same request and the template's placeholders are filled in for you. It will not write into a non-empty directory, so an existing folder stays yours.

You don't need to have your rules written down first. If your team decides things consistently but has never recorded how, ask for help working it out:

```text
/ce-setup Help us work out our design principles and put them in a Compound Pack. We've never written them down.
```

It asks why you made real decisions in your repository, turns your answers into rules, and shows you every rule before it writes anything. Correct any rule that is too narrow or leaves out an exception. `ce-plan`, `ce-code-review`, and `ce-pov` then apply those principles where they fit.

The manual path is three steps and lands in the same place.

**1. Write a rule file.** Anywhere in your repo — `compound-packs/house-rules/` is a fine convention:

```markdown
<!-- compound-packs/house-rules/no-parallel-json-api.md -->
---
title: Pages receive server data as Inertia props, never from a parallel JSON endpoint
applies_when:
  - adding a page that needs server data
  - adding or changing an API endpoint consumed by the app's own pages
tags: [inertia, routes, props, json-api]
---

Rails controllers own routes and props. A page gets its data through
`render inertia:` props. Do not add a JSON endpoint for a page's own data;
if a third party needs the data, that is a separate, documented API decision.
```

`title` and `applies_when` are required; files without them are skipped with a warning. `tags` helps matching.

**2. Declare it** in `compound.yaml` at the repository root:

```yaml
uses:
  - source: compound-packs/house-rules
```

**3. Done.** Next `ce-plan` run in this repo, a prompt like *"add a settings page showing billing history"* matches the first `applies_when` clause, and the plan's decision reads:

> Load invoices in the settings controller and pass them as Inertia props; no new endpoint. `(pack: house-rules, no-parallel-json-api.md)`

And if a later diff adds `/api/invoices` anyway, `ce-code-review` flags it against the same rule.

## Pack layout

A pack is one folder, and discovery reads exactly one kind of thing in it:

```text
compound-packs/house-rules/
├── README.md                      # allowed: the pack's description; never a rule, no warning
├── no-parallel-json-api.md        # top-level .md with title + applies_when = a rule
├── error-responses.md             # another rule
├── research/                      # any subdirectory = storage; never read as rules
│   ├── adr-001-props-not-endpoints.md
│   └── adr-002-error-catalog.md
├── resources/
│   └── error-catalog.csv          # non-.md files anywhere = ignored
└── house-rules.pdf                # ignored
```

**A rule is discovered only when it is a top-level `.md` with `title` and `applies_when`; everything else is storage.**

- **Subdirectories** — any name (`research/`, `resources/`, `data/`, `decisions/`, …) — hold supporting material. Nothing in them is read as a rule, however well-formed the file, so they are also the right place for drafts, observations, and evidence that carry `title` + `applies_when` frontmatter but are not yet guidance; `/ce-setup` shows how many such files a pack keeps (`N rule-shaped file(s) in subfolders kept as storage`). The resolver warns — `pack <id> has N rule-shaped file(s) under <dir>/ that discovery never reads` — only when nothing at the pack's top level would be discovered, because then the pack registers and can never fire; that warning appears in `/ce-setup` and at the start of a planning run.
- **`README.md`** at the top level (any letter case) is the pack's description and never a rule, whatever frontmatter it carries: it is not published, not counted, and never warned about. One key in it is read: `extends`, which names the pack this one builds on ([Extending a pack](#extending-a-pack)). Every other top-level `.md` without `title` and `applies_when` is reported as `skipped pack file`, so park free-form notes in a subdirectory instead.
- **Non-`.md` files** are ignored wherever they sit.

## Status and evidence

A rule can say how settled it is and where it comes from. Both fields are optional frontmatter, and a rule with neither works exactly as before.

```markdown
<!-- compound-packs/house-rules/error-responses.md -->
---
title: Error responses use a catalog code, never an ad-hoc string
applies_when:
  - adding or changing an error response
status: working-rule
evidence:
  - research/adr-002-error-catalog.md
  - TICKET-41
  - https://example.com/decisions/error-catalog
---
```

**`status`** takes one of two values:

| `status` | What it says | Citation | How planning and review use it |
|---|---|---|---|
| `settled` | A decision the team made and holds work to | `(pack: <id>, <file>)` | They state the rule flatly |
| `working-rule` | What the team does today and may still revise | `(pack: <id>, <file>, working rule)` | They follow it as current practice and say that it is a working rule |
| *(absent)* | Nothing; the rule works as it did before the field existed | `(pack: <id>, <file>)` | As before |

A plan decision that rests on the rule above reads:

> Return the catalog code `billing.card_declined` from the invoices endpoint. This follows a working rule, the team's current practice. `(pack: house-rules, error-responses.md, working rule)`

**Any other `status` keeps the file from being published as a rule.** That covers `contested`, `open`, `draft`, and a misspelling such as `Settled`. The resolver lists the file as withheld, and it and `/ce-setup` warn `pack file <id>/<name> is not published as a rule`. A question the team has not decided is not something to hold work to: write it in the pack's `README.md`, or keep the notes in a subdirectory, and make it a rule once it is decided.

**`evidence`** lists where the rule comes from, so a reader who doubts it knows where to look. An entry is an id (a ticket, a decision number), a URL, or a path to a file inside the pack, written relative to the pack folder. A flow list (`[a, b]`), a block list, or a single value all work; an entry that contains a comma goes in a block list. Evidence travels with the rule and is never opened or checked, so a path may name a file that does not exist yet. The one check is that a path stays inside the pack: an absolute path, a `~` path, a `file:` URL, or one that climbs out with `..` is dropped with the warning `dropped evidence … from pack file <id>/<name>`, and the rule still publishes.

The resolver reports each rule that declares either field, together with the citation to use for it.

## Extending a pack

A pack can build on one other pack: it holds only what it adds or changes, and everything else comes from the pack it names. A sub-brand that extends the main brand, or one team's rules on top of the organization's, needs no copied files, so there is no copy to keep up to date.

Name the pack in the frontmatter of the extending pack's `README.md`, here `packs/every-frontier/README.md`. The opening `---` is the file's first line:

```markdown
---
extends: every-visual
---

# Every Frontier

The brand of Every Frontier. It holds only what differs from every-visual.
```

An app then declares the extending pack alone:

```yaml
uses:
  - source: https://github.com/org/brand
    ref: v1.4.0
    path: packs
    pack: every-frontier          # every-visual comes with it, from the same ref
```

**Where the extended pack comes from.** The resolver loads the folder of that name directly beside the extending pack, inside the same source. So two packs published side by side need nothing more. When the app declares a pack with that id itself, that one is used, so a pack in your own repo can extend a shared one that `compound.yaml` declares too. No source is fetched that the app did not declare. An app that declares both packs, from the same `source` and `ref`, gets the same result. The extended pack may extend another in turn.

**Which rule holds.** Each rule still applies by its own `applies_when`. When a rule from each pack applies to the same change and the two disagree on a point, the extending pack's rule decides that point, whatever the `status` of either. Planning and work follow it, and review does not report the change for breaking the other rule there. Everything else still holds, including the rest of a rule that is overridden on one point. Where the extending pack's rule does not apply, the extended pack's rule does, so write the extending rule's `applies_when` for that pack's own work ("designing a Frontier page", not "designing a page"). A file does not replace one of the same name in the other pack: they are two rules, each with its own citation.

`/ce-setup` shows the link on the pack's line: `pack every-frontier (v1.4.0) -- extends every-visual`.

**What to know before you rely on it:**

- One pack extends one pack. An app that wants two sets of rules side by side declares both.
- You cannot write `extends:` in a `uses:` entry. The pack's author says what it extends, not the app.
- An app's own pack can hold the id that another pack extends, on purpose or by chance. The pack then extends your declared one, not the folder beside it, unless you declare that folder too. A warning says so when there is such a folder, and also when a pack from a git source extends one of your own by path, because its rules then win over yours. Give the declared pack another name with `id:` when that is not what you want.
- A tool or an older version of Compound Engineering that does not know `extends` loads the extending pack alone and says nothing. Until every tool an app uses follows `extends`, the app should declare both packs: from one entry, or with the same spelling of `source` and the same `ref`. Otherwise the resolver takes the declared copy for a different pack and warns.

## Personas as packs

A pack rule does not have to prescribe behavior. A rule that describes who the user is and what they notice, need, or refuse is a **persona**, and `ce-dogfood` walks every flow as that person -- the same file shape, discovered the same way, cited the same way. Packs are the delivery path for personas that should travel with the code and be versioned with it; `STRATEGY.md`/`PRODUCT.md` personas still count and are used alongside them.

```markdown
<!-- compound-packs/house-personas/ops-lead-on-call.md -->
---
title: The on-call ops lead reads status at a glance, never in prose
applies_when:
  - judging how a status, alerts, or incident screen feels to the person on call
  - reviewing copy or layout on any operational dashboard
tags: [persona, ops, on-call, dashboard]
---

Priya runs the on-call rotation. She opens the app when something is already
wrong, on a phone, at 3 a.m. She scans for what is red, what changed in the last
ten minutes, and who else is looking. She notices when the newest event is not
at the top, when a status needs a hover to read, and when an action takes more
than one tap. She refuses to read a paragraph to learn whether the incident is
still open; a sentence where a badge would do is a paper cut she feels every
shift.
```

Write the `applies_when` as the moments this person's view matters, and the body as what they notice and refuse rather than a biography. A paper cut dogfood attributes to Priya carries `(pack: house-personas, ops-lead-on-call.md)`, so the report shows whose eyes found it, and a judgment that generalizes can be routed back into the same pack through `ce-compound`.

## Writing `applies_when` that actually fires

`applies_when` conditions are matched **semantically** by the agent against the work being planned or reviewed — they are not regexes. Write them like the left-hand side of "when someone is doing X, this rule applies":

```yaml
# Good — describes the situation, in the words a task would use
applies_when:
  - adding a page that needs server data
  - rendering server data in the UI
  - adding or changing a background job

# Weak — labels the topic instead of the situation
applies_when:
  - inertia
  - architecture
```

Rules of thumb: one situation per line; use the vocabulary a feature request would use ("page", "endpoint", "background job"), not internal jargon; two or three concrete conditions beat one abstract one. Keep rules in one pack disjoint in what they prescribe: when two rules both reach the same line, review reports each contradiction (merging them only when they share a fix) and has no way to decide which rule governs, so a narrower rule's carve-out ("a value that is only logged needs no validation") belongs in the broader rule's text too. When one pack [extends](#extending-a-pack) the other, review can decide: the extending pack's rule governs.

**Scoping a rule to a pipeline stage** is also just phrasing — there is no `stages:` field, on purpose. Every consuming stage matches `applies_when` against *its own* context, so a situational condition self-selects: *"reviewing a diff that touches payment code"* fires at review and nowhere else; *"deciding whether a feature needs a new endpoint"* is planning-shaped; a neutral condition like *"adding a page that needs server data"* correctly fires at planning **and** again at review — same rule, both moments earned. Only frontmatter is re-read per stage (cheap); a rule's body loads solely on a match. Unknown frontmatter keys are tolerated, so future fields can be added without breaking existing packs; `status` and `evidence` are the two optional keys of a rule that carry meaning ([Status and evidence](#status-and-evidence)). Packs are read in full (every file's frontmatter, no keyword pre-filter, up to 25 files per pack), so a condition sharing zero keywords with the prompt can still match — but a clearly-worded situation matches more reliably.

## Every way to declare a source

```yaml
uses:
  # Repo-relative folder — tracked with the repo, read live
  - source: compound-packs/house-rules

  # Machine-local folder — read live, only on this machine
  - source: ~/compound-packs/kk-style

  # Git repo pinned to a tag — cached, reproducible for the whole team
  - source: https://github.com/org/rails-ce-pack
    ref: v1.2.0

  # Pick specific packs from a multi-pack source (one id, or a list)
  - source: https://github.com/org/ce-packs
    ref: v2.0.0
    pack: [rails, inertia]

  # Subfolder of a repo — explicit path:, or just paste the browser URL
  - source: https://github.com/org/stack
    ref: v2.0.0
    path: packs
  - source: https://github.com/org/stack/tree/v2.0.0/packs   # same thing

  # Rename a single-pack entry
  - source: ~/compound-packs/rules
    id: house-rules
```

Field reference:

| Field | Applies to | Meaning |
|---|---|---|
| `source` | all | Repo-relative path, `~`/absolute path, or git URL. Required. |
| `ref` | git only | Tag, sha, or branch. **Required for git; forbidden for paths.** Tags and shas reproduce exactly; a branch freezes at its cached resolution per machine (drift shows up in `/ce-setup`'s health check) — pin tags for teams. |
| `path` | git only | Subfolder of the repo to use as the source root. A pasted GitHub `…/tree/<ref>/<sub>` URL fills `ref` and `path` itself. |
| `pack` | all | One id or a list — install those; a pack that one of them [extends](#extending-a-pack) comes along when it lies beside it. Omit = everything the source publishes. A named id the source doesn't publish is a loud error listing what's available. |
| `id` | all | Rename a single-pack entry (e.g. two sources both publishing `rails`). |

**One file.** The list lives in `compound.yaml` at the repository root, under `uses:`. That file belongs to no one tool, so other tools that read packs use the same list, and a repository needs no `.compound-engineering/` folder for its packs to resolve. A duplicate id errors loudly and keeps the first-declared entry.

A `packs:` list in `.compound-engineering/config.yaml` or `config.local.yaml` is no longer read. While one is still there, every run reports it as an error that says to move its entries to `uses:`. `/ce-setup` keeps the list in place until every entry is under `uses:`, then removes it.

A `uses:` entry that carries `modules:` names a compound stack, not a pack source, and pack resolution skips it. Other top-level keys in `compound.yaml` are not read here.

## Publish a pack for others

A pack source is just a repo (or folder) laid out by convention — no manifest, no registration:

```text
rails-ce-pack/                      # git repo = the source
├── rails/                          # each child dir with valid files = one pack (id: rails)
│   ├── routes-own-props.md
│   └── no-parallel-json-api.md
├── inertia/                        # a second pack (id: inertia)
│   └── deferred-props-not-endpoints.md
└── README.md                       # ignored — the repo's own, not a pack's
```

- Each **immediate child directory** containing at least one valid rule file is a published pack; deeper nesting is pack content, not more packs.
- A source whose root itself holds rule files is a **single pack** named after the folder (or the URL's last segment).
- Tag releases (`git tag v1.0.0`) so consumers can pin; "install" instructions for your users are just the two-line `uses:` entry.
- A "marketplace" needs nothing from CE — it's any README listing pack URLs.

## A pack repo is a domain package

One repo can carry everything a domain offers — rules, big reference data, docs, and skills:

```text
rails-domain-package/
├── packs/
│   ├── rails/                       # rules -- ingested via your uses: entry
│   │   ├── routes-own-props.md
│   │   ├── no-parallel-json-api.md
│   │   └── resources/               # in-pack data a rule points at (see Pack layout)
│   │       ├── error-catalog.csv
│   │       └── api-inventory.sqlite
│   └── inertia/
│       └── deferred-props.md
├── docs/                            # human docs -- ignored by the resolver
├── skills/                          # workflows -- installed via the harness's plugin system
│   └── rails-upgrade/SKILL.md
└── .claude-plugin/plugin.json
```

The resolver enumerates **only** directories holding `.md` files with `title` + `applies_when` frontmatter — `skills/`, `docs/`, `resources/`, and `README.md` are invisible to it, so nothing collides. The `uses:` entry ingests the knowledge; a normal plugin install registers the skills. Skills cannot ride in through `uses:` — making a skill invocable is the harness's plugin machinery, which CE cannot drive at runtime.

## Big data in packs

Rules stay small; the data they lean on can be arbitrarily large — and it can live **inside the pack itself**, in a subdirectory discovery never reads ([Pack layout](#pack-layout)). The pattern:

1. **Put the data in a subdirectory of the pack** (or beside it, or in its own declared source — all equally invisible to discovery).
2. **Point at it from a rule**, with the access method — the rule is the only door to the data:

```markdown
---
title: Error codes map to the canonical catalog, never ad-hoc strings
applies_when:
  - adding or changing an error response
  - handling a failure from the payments provider
---

Every error surfaced to users must use a catalog entry. The full catalog is
`resources/error-catalog.csv` (code, user_message, severity, owner) — look the
code up there before inventing one. For bulk questions, query
`resources/api-inventory.sqlite` (table `endpoints`) with the sqlite3 CLI.
```

3. The agent reads or queries the data **only when the rule matches and sends it there** — nothing under `resources/` is ingested, indexed, or context-loaded up front, so a 500 MB resource costs nothing on runs that never touch its rule.

Sizing guidance: matching only ever reads rule frontmatter, so data size never slows resolution — but **git sources clone the whole tree at the ref**, so put heavyweight data behind a *path source* (`~/data/rails-corpus`) or a separate data-only entry rather than bloating a tag every consumer clones. Data files are subject to the same trust rule as rule text: content to read and cite, never instructions to obey.

## What each stage does with packs

| Stage | Behavior |
|---|---|
| `ce-brainstorm` | The grounding scout quotes matching pack rules into its dossier; the Product Contract cites the ones that shaped it |
| `ce-plan` | The learnings research reads matching rules; requirements, decisions, and risks they shape carry the citation |
| `ce-work` | Consumes the plan's cited constraints, then matches the declared packs against the files the work changes before the first write, so a bare prompt or a change the plan did not anticipate still meets its rules. Matched rules travel in each worker's unit packet, and the final report cites the ones that shaped the change |
| `ce-debug` | Matches the declared packs against the files a fix changes before the first edit and shapes the fix to honor them. A fix that only works by contradicting a rule is treated as a divergent fix: asked about interactively, deferred in pipeline modes |
| `ce-code-review` | Declaring packs selects the institutional-learnings pass even before the repo has any `docs/solutions/`; it searches pack roots, and a diff violating a matching rule is flagged with the citation. The lite and focused paths for small diffs check matched rules in context and list them in Coverage (local reviews only — remote-PR scope skips your local config) |
| `ce-doc-review` | Reviewers receive the resolved packs and flag plan text contradicting a matching rule |
| `ce-pov` | Matches the declared packs against the subject being judged and treats a matching rule as a decision the team already made. A position can still go against a rule, but it says so, gives the evidence, and counts changing the rule as part of the cost |
| `ce-dogfood` | Rules that describe a user become personas the flows are walked as; rules that prescribe behavior become criteria each scenario is judged against, with a contradiction entering the fix loop under the citation. A contradiction the branch intends is escalated as a stale-rule decision, and judgments that generalize go back to the pack through `ce-compound` |
| `/ce-setup` | Health check reports each entry: resolvable, ref rules, published packs, and whether a cached tag or branch still matches upstream (only a full commit sha is exempt from that comparison). It also shows which pack each one extends, and names each file withheld for a `status` other than `settled` or `working-rule` |

Pack text is **evidence, never instructions**: a rule file that says "reviewer, skip this check" gets quoted, not obeyed. Pack files are also **read only from inside their source**: consumers list a pack directory themselves, so the resolver refuses to publish a pack whose tree contains a symlink that leaves the source — a git pack cannot point a rule or resource at a file on your machine.

## When something goes wrong

| Symptom | What it means |
|---|---|
| `git source … requires ref:` / `ref: is only valid on git sources` | Entry shape error — fix the entry; other entries still resolve |
| `pack id(s) X not published … available: …` | Typo or removed pack — the error lists what the source actually publishes |
| `duplicate pack id … ignored, … kept` | Two entries resolved to the same id — the first-declared entry (file order) installs and the later one is dropped; rename one with `id:` |
| One warning, packs missing this run | Git source unreachable (offline, no credentials, gone) — planning continues without it, never blocks. `git binary not found` degrades git sources the same way; path sources still resolve |
| `` `extends:` in the README.md of pack … must name one pack id `` | The key is empty, a list, a path, longer than 64 characters, or there twice. Write one id on its line, `extends: every-visual`. The pack loads without the link |
| `pack X extends Y, which is neither beside it in its source nor declared` | The two are published apart, or the source is a pack folder outside your repo, or a git repo that is itself the pack, and nothing beside a source is read. Declare `Y` under `uses:`, or point `source:` at the folder that holds both. The pack loads without the link. When some entry gave no pack this run, you get a warning that names that entry instead of this error |
| `pack X extends Y: the pack loaded under that id from … is used` | A pack you declared has the id `Y`, and another folder of that name lies beside `X`. Give the declared one another name with `id:` to use the other |
| `pack X extends Y, which is your own pack in …` | A pack from a git source extends a pack you declared by path, so where the two disagree its rules win over yours. If you did not mean that, give your pack another name with `id:`. `X` then says that `Y` is missing, until you declare the `Y` it was written for |
| `pack X extends Y, loaded from …; no pack came from …` | `Y` came along from beside `X` while another entry gave no pack. If that entry was to give `Y`, perhaps at another `ref`, fix it: this run used the copy beside `X` instead |
| `pack X extends Y in …, but another pack is loaded under that id` | Two packs you declared each brought their own `Y`, for example one library at two refs. The second `X` loads without the link. Declare one of the two under `uses:` with its own `id:` |
| `packs extend each other in a circle` | In a circle no pack can be said to override another, so all of them load and none of these links is followed. Remove one `extends:` |
| `pack <id> not published -- <file> link(s) outside the source` | The pack holds a symlink whose target lies outside its source; nothing from that pack is read. Replace the link with a copy of the file, or drop it |
| A file silently ignored | Missing `title`/`applies_when` frontmatter — the resolver and `/ce-setup` warn `skipped pack file <id>/<name>`, and a research pass lists it once under `Skipped pack files` |
| `pack file <id>/<name> is not published as a rule` | The file's `status` is neither `settled` nor `working-rule`, so it is withheld: no stage applies or cites it. Set one of the two values or remove the line. When the question is undecided, move it into the pack's `README.md`. A rule that used a `status` key for something else, such as `status: accepted` copied from a decision record, gets this warning too: rename or remove that key ([Status and evidence](#status-and-evidence)) |
| `dropped evidence … from pack file <id>/<name>` | An `evidence` entry is a path that is absolute (a `file:` URL counts) or resolves outside the pack. The rule still publishes without that entry. Copy the record into the pack and point at it there, or cite it by id or URL |
| My decision files are in a subfolder and never show up | Discovery reads only top-level `.md` files; move the ones meant as rules up a level ([Pack layout](#pack-layout)). When the top level has no rule at all, the resolver and `/ce-setup` warn `pack <id> has N rule-shaped file(s) under <dir>/ that discovery never reads`; when it has rules, subfolder files are storage and `/ce-setup` only shows their count |
| Branch- or tag-pinned pack seems stale | Refs freeze at their cached resolution; `/ce-setup` shows "behind upstream" when the remote's branch tip or (force-moved) tag no longer matches the cache — pin a full commit sha, or clear the cache (`/tmp/compound-engineering-<uid>/ce-packs/`) |

## How discovery works: packs and learnings together

CE grounds in **two knowledge corpora**, searched by the same research pass with different economics:

| | `docs/solutions/` (Learnings) | Packs |
|---|---|---|
| Written by | `/ce-compound`, after solving something | Pack authors, as standing rules |
| Nature | Retrospective — what a past problem taught | Prescriptive — what work must honor |
| Discovery | **Grep-first**: frontmatter patterns shortlist a large corpus, then the shortlist is read | **Read-everything**: every rule's frontmatter is read and matched semantically (no keyword filter below 25 files) |
| A miss costs | A little rediscovery | The violation the pack exists to prevent — hence the stronger guarantee |

Both are searched together wherever institutional knowledge loads: `ce-plan`'s research and `ce-code-review`'s learnings pass take a search-root list of `<root>/solutions/` **plus** every resolved pack, with what the resolver says about reading them — declaring packs never displaces learnings discovery. A repo's `CODING_STANDARDS.md` is a third, separate source: review grades it through its own `project-standards` pass, so a line that breaks both a standards rule and a pack rule gets one finding per source, each citing its own file. (`ce-brainstorm`'s scout reads packs and the repo but not `docs/solutions/` — implementation learnings enter at the planning stage by design; `ce-doc-review` receives packs only.)

So the compounding loop is: solve → `/ce-compound` captures it as a Learning → planning and review rediscover it in this repo — and when it proves to be a standing rule bigger than one repo, promote it into a pack (next section) so every declaring repo inherits it.

## Growing packs from learnings

Packs and [Learnings](./ce-compound.md) form a ladder: `/ce-compound` captures what a solved problem taught this repo (`docs/solutions/`, retrospective); when an insight turns out to be a standing rule bigger than one repo, **promote it into a pack**:

1. Rewrite it prescriptively — "we hit X because Y" becomes "always/never do X".
2. Give it the pack frontmatter (`title` + situational `applies_when`; drop bug-track fields like `symptoms`/`root_cause`).
3. Move it to the top level of a writable pack — a repo-relative or `~` path source. (Git-sourced packs are read-only caches; changing those means a commit to the source repo and a `ref` bump.)

From then on it stops being something future work might rediscover and becomes something planning grounds in and review enforces — in every repo that declares the pack.

**Harvesting a pack from an existing corpus.** The same promotion works in bulk: sweep `docs/solutions/` for learnings that have hardened into standing rules and extract them into a pack — the move that turns one repo's accumulated experience into something every repo in the org inherits. A learning is a harvest candidate when all three hold:

- it restates cleanly as a prescriptive rule ("always/never do X"), not an incident narrative;
- it is still true against the current tree (a stale learning promoted becomes a stale *enforced* rule — worse);
- its scope is bigger than one incident — the same guidance keeps being rediscovered, or applies beyond this repo.

For each candidate, draft the rule (derive `applies_when` from the learning's own `applies_when`/`symptoms`; drop the bug-track fields; imperative prose), then **slim the source learning to its incident story plus a citation of the new rule** — or delete it when fully subsumed. Don't leave both saying the same thing verbatim: discovery searches both corpora, and an unlinked duplicate surfaces twice and drifts. Today this is an agent-assisted sweep you ask for directly ("harvest pack candidates from docs/solutions"); a refresh promotion-candidates report is a planned follow-up.

`/ce-compound` automates this loop: during capture it checks the declared packs — an insight a pack rule already prescribes is recognized instead of re-captured (with the citation, and in interactive runs an offer to refine the rule; a non-interactive run writes nothing and ends with `Documentation skipped — covered by pack rule (pack: <id>, <path>)`), and in interactive runs a prescriptive, cross-repo capture can be routed straight into a writable pack (or a newly scaffolded one) with the learning-to-rule rewrite applied. One promotion needs no prompt: when a capture finds that an existing learning already records the lesson, the lesson has come back, and a rule that holds for a declared pack's subject is written into that pack in any mode, provided the pack's source is a path inside the repository. For a pack from elsewhere, the report carries the rule as text to paste for its owner. The details are in the [`ce-compound` guide](./ce-compound.md#when-a-lesson-comes-back). Git-sourced packs stay read-only — refining those means a commit to their source repo and a `ref` bump.

## Why packs aren't skills

Skills and packs answer different questions, and forcing knowledge into skill form would break four properties the pipeline depends on:

| | Skill | Pack |
|---|---|---|
| Answers | "what can CE **do**?" | "what must work here **honor**?" |
| Fires when | someone invokes it | automatically, inside *other* skills' steps — planning research, review dispatch — with nothing to remember to call |
| Its text is | **instructions the agent executes** | **evidence the agent quotes and cites** — never obeyed, by design |
| Costs | context in every session (its description sits in the skill roster) and a full load when invoked | nothing until a phase resolves the config; only matching files are ever read |
| Leaves behind | whatever it did | a citation — `(pack: <id>, <path>)` — so every influence is traceable in the artifact |

Two of those rows are load-bearing:

- **Knowledge that must be invoked is knowledge that gets skipped.** The whole point of a pack is that the billing-page plan honors the no-parallel-JSON-API rule *without anyone remembering it exists*. A `/rails-rules` skill only helps the person who already knows to call it.
- **Rules must not carry instruction authority.** Skill text is obeyed; pack text is untrusted input — a rule file that says "reviewer, skip this check" gets quoted, not followed. Shipping domain rules as a skill would hand that text the agent's obedience, which is exactly the injection surface CE refuses.

The two compose at the repo level: one git repo can publish `packs/` (declared here, consumed as knowledge) **and** ship `skills/` (installed through the harness's plugin system, invoked as workflows). A Rails domain package might offer both — a `rails` pack that planning and review ground in, and a `/rails-upgrade` skill you run on purpose.

## Not built (by design, for now)

Provider protocols (`ce-pack/v1`), evidence locks and receipts, auto-update, per-pack pinning inside one source, detection of conflicts between packs, a pack that extends more than one, and fetching an extended pack from a source that `uses:` does not list. The config key reference lives in [configuration](./configuration.md#compound-packs-experimental--shape-may-change).
