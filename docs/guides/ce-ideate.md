# `ce-ideate`

> When you don't have an idea yet, get a ranked set of grounded directions you can pick from, discuss, or discard.

`ce-ideate` is the optional discovery step. Use it when the question is "which directions are worth exploring?" rather than "help me refine this one I already have." It grounds first (the repo, past learnings, prior art on the web, and your issue tracker when you ask for it), has four agents generate candidates independently, and keeps only the ones that survive a critic trying to refute them. Every survivor cites a basis you can check. Rejected ideas come with reasons.

It works on software in this repo, on a product outside the repo, and on topics with no software at all: names, narrative, personal decisions, business strategy. The method and the basis rule are the same for all of them.

This is the first step in the compound-engineering ideation chain. Skip it when you already know what to explore:

```text
/ce-ideate         /ce-brainstorm      /ce-plan             /ce-work
"What's worth      "What does this     "What's needed       "Build it."
 exploring?"        need to be?"        to accomplish
                                        this?"
```

Acting on a survivor goes to `ce-brainstorm`. In a repo, don't skip from ideation to `ce-plan`. Outside a software build, the saved idea set can be the end of the run.

If the options are already on the table and you need a verdict, use `ce-pov` instead.

---

## TL;DR

| Question | Answer |
|----------|--------|
| What does it do? | Grounds in real material, sends four agents to generate ideas independently, critiques them all, and presents 5-7 survivors, each with a cited basis |
| When to use it | You don't have a specific idea yet: greenfield, a codebase audit, issue-tracker mining, surprise-me, naming, a decision, a strategy question |
| What it produces | A ranked ideation file, HTML by default. `output:md` writes markdown. Lands in `docs/ideation/` when that tree exists, otherwise a temp path under `/tmp/compound-engineering-<effective-uid>/` |
| What's next | `ce-brainstorm` on one survivor, stay here and discuss or refine the set, or keep the file and stop |

---

## Example invocations

```text
# Generate grounded product or codebase opportunities
/ce-ideate what should we improve in this repository?

# Focus ideation on a specific product surface
/ce-ideate onboarding improvements for new team administrators

# Find solution opportunities across patterns in open GitHub issues
/ce-ideate what product opportunities do you see across our open GitHub issues?

# Ideate from the open work in an accessible Linear project
/ce-ideate find solution opportunities across https://linear.app/acme/project/customer-onboarding-1234

# Ask for non-obvious directions without naming a subject
/ce-ideate surprise me

# Invent something that does not exist yet
/ce-ideate an ambitious iPhone game that uses location and the phone's other sensors

# Use the same engine for non-software ideation
/ce-ideate names for a neighborhood coffee shop

# Ask for Markdown instead of the default self-contained HTML artifact
/ce-ideate developer experience improvements, and write the artifact in Markdown

# Equivalent shorthand when a repeatable automation needs it
/ce-ideate developer experience improvements output:md
```

---

## Why not just ask the model for ideas?

Because one "give me ideas" prompt returns plausible bullets with no grounding in the actual subject. They come from the model's most-trained directions, ranked by nothing, with no record of what was considered and cut. `ce-ideate` separates grounding, generation, critique, and selection, and gets its quality from explicit rejection with reasons.

- It reads the subject and looks for outside prior art before having any idea
- Four agents generate at once, each from a different starting lens, and none sees the others' work
- Every idea carries a basis: a line of code it cites, named prior art, or a written-out argument
- Ideas without a basis are dropped
- A fresh critic tries to refute every candidate
- Survivors are ranked and shown with their downsides, and a rejection summary shows what was cut and why

---

## How it works

### Grounding before any idea is generated

The skill reads the subject itself first: the code, docs, strategy, and `docs/solutions/` in a repo, or what you supplied for anything else. One agent looks outside for prior art and for how other fields solve the same problem. That pass stops the run from remixing only what is already in the repo or in your head. Say `no external research` to skip it.

You can also point the prompt at your own research (a survey export, an analytics dump, a social-listening report). It informs the ideas; it does not replace the outside search. A file of rules or requests binds them instead.

### Every idea cites its evidence

Each idea rests on one of three things:

- a line of code or text the agent read itself, cited as `path:line`
- named prior art with its source
- an argument written out, not a gesture

Plausible speculation with no basis is dropped. An idea that is only unproven, with untested demand or uncertain feasibility, stays in and says so on its card.

### Four independent agents, then a cut

One prompt gives you the ideas a model reaches for first. Four agents working alone give you a wider set, and each starts somewhere different:

- pain and friction, and what could be inverted, removed, or automated
- leverage: a choice that makes later ones cheaper or stronger
- analogy from another field, past the obvious one
- breaking assumptions and flipping constraints

A lens is a starting point an agent may leave. On Claude Code the agents read your project but do not search the web: they share the one outside search, and the critic checks anything they add from memory. On other hosts they may search for themselves, because results there were weaker without it. Each agent is told that others are answering the same request and will reach for the same first ideas, and that one great idea is worth more than the rest of its list. When several return the same idea, it was an obvious one and has to be strong to stay. The main thread then adds combinations and anything the agents missed.

A critic that never saw the generation tries to refute each candidate: does the cited line say that, is the prior art real, does the argument hold, does the project already do this? When your session runs on a larger Claude model, the outside search and the critic run on Sonnet: it costs less, and the final ideas were no worse in testing. Every other agent runs on your session's model, and so does every agent on other models, unless you name one. The main thread makes the final cut, and every rejection gets a one-line reason.

### What changes the run

- `go deep` sends six agents and two critics.
- `quick wins`, `polish`, or `small fixes` tells the agents and the critic that small ideas are wanted.
- `surprise me` skips naming a subject. Each agent picks its own from the grounding.
- Phrases like "what users are reporting" or "biggest issue patterns" read GitHub, Linear, or Jira, whichever is reachable, and the strongest themes replace the lenses. The skill asks at most one question, and only when the tracker is genuinely split. It says what it did and did not analyze.

The method is the same for improving something, inventing something new, and topics with no software in them.

---

## Quick example

You invoke `ce-ideate "DX improvements"` from inside a repo. The skill names the agents it will send and reminds you that `no external research` skips the outside search.

It reads the code and past learnings, and one agent returns prior art on developer-experience patterns. Four agents then generate about ten ideas each, reading the code they cite. The main thread merges the list, adds combinations, and has a fresh critic try to refute it.

A default run keeps 5-7 ideas out of about 40. The session summary looks like `Wrote 6 ranked ideas (38 candidates) -> <path>`.

The full cards (basis, rationale, downsides, complexity) plus the rejection summary land in a self-contained HTML file that opens in the browser. A card carries a sketch wherever two readers would picture the idea differently from its prose, and a set of five or more opens with one view that places the ideas against each other. The session shows a one-line count, a ranked one-liner per survivor, and the path. Then a menu:

1. Open in browser, or publish a copy to the publisher you named or the host's artifact tool (omitted on a markdown run with neither)
2. Brainstorm one idea with `ce-brainstorm`
3. Discuss or refine the ideas first

You can also stop there; the file is already saved. Say `discard` if you don't want a file kept this run. Discard does not delete a resumed existing doc.

---

## When to reach for it

Reach for `ce-ideate` when:

- You don't have a specific idea yet and want a qualified candidate set
- The thinking is greenfield or big-picture
- You want a focus area explored without committing to a direction
- You want a surprising direction (`surprise me`)
- You want to mine the issue tracker for patterns
- The topic is not software at all

Skip `ce-ideate` when:

- You already have a specific feature or decision in mind → `/ce-brainstorm`
- The options are already on the table and you need a verdict → `/ce-pov`
- Requirements are ready and you need execution guardrails → `/ce-plan`
- You're debugging a known bug → `/ce-debug`

---

## Use as part of the chained workflow

```text
/ce-ideate            "What's worth exploring?"
   |
   |   chosen survivor (with basis + rationale)
   v
/ce-brainstorm        "What does this need to be?"
   |
   |   requirements / brief (R-IDs, A-IDs, F-IDs, AE-IDs in software mode)
   v
/ce-plan              "What's needed to accomplish this?"
   |
   |   structured plan (U-IDs, files, test scenarios: guardrails, not code)
   v
/ce-work              "Build it."
```

Each artifact feeds the next. The survivor's basis seeds the brainstorm's evidence; the brainstorm's decisions become the plan's requirements and scope; the plan's U-IDs and test scenarios are what `ce-work` executes against. When you pick "Brainstorm one idea," `ce-brainstorm` loads with that idea's basis, rationale, and tradeoffs. The ideation file is already saved.

In a repo, acting on an idea always goes to `ce-brainstorm`, not `ce-plan`. `ce-plan` wants a brainstorm-grounded Product Contract.

The chain works outside software too: weekend-trip directions feed a brainstorm that defines the trip, which can feed a plan that structures bookings, packing, and itinerary. In that mode brainstorming is optional deeper development, not a required next rung.

---

## Use standalone

`ce-ideate` is a complete ideation cycle on its own: a ranked, reasoned idea set saved as a file you can open, share, brainstorm from, or discard.

**Software:**

- Codebase audits: `/ce-ideate "what to improve in this repo"` (pair with `STRATEGY.md` for strategy-aligned weighting)
- Issue triage: `/ce-ideate "biggest issue themes in the last quarter"`
- Pricing or positioning: `/ce-ideate "pricing page A/B test ideas"`
- Surprise-me runs: `/ce-ideate "surprise me"` from inside any repo

**Non-software:**

- Naming: coffee shops, baby names, products, brands
- Personal decisions: career options, sabbatical destinations
- Plot or narrative ideation: short story directions, character beats
- Business strategy: go-to-market, positioning against a competitor
- Travel and events: trip themes, wedding-venue concepts

The file is written every run. Say `discard` to delete a file created this run. If a related ideation file from the last 30 days exists, the skill offers to resume it instead of starting a duplicate.

---

## Reference

| Argument | Effect |
|----------|--------|
| _(empty)_ | Open-ended; asks for a subject or routes to surprise-me |
| `<concept>` | e.g., `DX improvements`, `auth quality` |
| `<path>` | a directory or file to focus on |
| `<constraint>` | e.g., `low-complexity quick wins`, `polish-only` |
| `surprise me` | Surprise-me mode |
| `go deep` | Six idea agents and two critics |
| `top issue themes in <area>` | Triggers issue-tracker intent |
| `top 3` / `100 ideas` | How many ideas to keep, or how many to generate |
| `output:md` | Write the artifact as markdown instead of the default self-contained HTML (`output:html` forces HTML). Also settable per-project via `ideate_output` in CE config (`config.local.yaml` then `config.yaml`); see the [configuration reference](./configuration.md). A headless or pipeline run resolves the format the same way; nothing forces markdown. |

Say `no external research` anywhere in the prompt to skip the outside search.

---

## FAQ

**Why a basis requirement?**
Without one, plausible-sounding ideas pass through unfiltered. Every survivor cites real evidence, real prior art, or a written-out argument, so you can audit it.

**Can I go straight to `ce-plan` from a survivor?**
Not from inside a repo. Acting on an idea loads `ce-brainstorm` with a substance seed; `ce-plan` wants a brainstorm-grounded Product Contract. Outside a software build, the saved idea set can be the end of the run, and brainstorming there is optional deeper development of one idea.

**What if I want to talk through the ideas before committing to a brainstorm?**
Pick "Discuss or refine the ideas first." Stay in `ce-ideate` and work across the set: adjust or interrogate one idea, compare several, or combine them. Adjustments and merges update the saved file; pure Q&A and comparison do not. The file is written automatically, so if you didn't want a new one kept, say `discard`.

**What if my prompt is ambiguous?**
The skill asks what to ideate on when the prompt names only a quality (`improvements`, `quick wins`) rather than a specific thing. "Surprise me" is a real option, not a fallback.

---

## See also

- [`ce-brainstorm`](./ce-brainstorm.md): once you've picked a survivor, brainstorm the chosen direction into a requirements-only unified plan
- [`ce-pov`](./ce-pov.md): when the options are already known and you need a verdict, not a new candidate set
- [`ce-plan`](./ce-plan.md): once requirements are clear, plan the implementation
- [`ce-strategy`](./ce-strategy.md): anchor ideation to a documented product strategy
- [`ce-doc-review`](./ce-doc-review.md): review a saved markdown or HTML planning artifact for clarity and completeness
- [`ce-proof`](./ce-proof.md): publish the artifact to Proof for a shareable link when you name Proof (markdown output only; Proof can't ingest HTML)
