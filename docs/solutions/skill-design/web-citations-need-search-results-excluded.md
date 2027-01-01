---
title: "\"Open every cited link\" lets Codex cite pages it only saw in search results"
date: 2026-11-30
last_updated: 2026-12-21
category: skill-design
module: skills/ce-brainstorm
problem_type: design_pattern
component: development_workflow
severity: medium
applies_when:
  - "A skill requires the agent to open, check, or verify a web page before citing it"
  - "Codex is a supported host and has a web search tool"
  - "Grading whether a skill's cited links are real"
tags:
  - skill-design
  - citations
  - web-research
  - cross-host
  - lexical-matching
  - skill-eval
  - ce-brainstorm
  - ce-plan
related_components:
  - testing_framework
---

# "Open every cited link" lets Codex cite pages it only saw in search results

## Context

`ce-brainstorm`'s domain vocabulary lens cites one real project, paper, or system per term, and its rule was: "Cite only links you opened in this run. Open each one and check that the page is the project, paper, or system you named." The before/after eval (`tests/skill-eval-cell/packs/ce-brainstorm-domain-vocabulary.md`) graded every cited link by opening it.

Claude followed the rule as written. It fetched pages and all of its citations resolved to the named thing. Codex did not. Its transcripts showed only `web search:` query lines and no page loads. It cited a PDF that returned 404, plus pages behind bot walls, all taken from search results. In its own reading, a search hit that listed the page counted as having seen it.

## Guidance

When a rule asks the agent to open or check a page before citing it, name the action that does not count:

> Open each one by loading the page itself, and check that it is the project, paper, or system you named. A search result that lists a page does not count as opening it.

`skills/CODING_STANDARDS.md` ("Cited sources") holds this as a review condition. Grade with transcripts as well as the cited URLs. Codex records a page it loaded as a URL entry in its `web search:` lines, and a query entry otherwise.

## Why This Matters

A dead or wrong citation is worse than none in a lens whose purpose is to hand the user names they can trust. The verb "open" reads as satisfied by the cheapest action a literal host has. This is the same failure as an exclusion keyed on an echoed word (`key-exclusions-on-the-deciding-property-not-an-echoed-word.md`): the fix names the deciding property, a page load, and does not add more emphasis.

## When to Apply

- Writing or reviewing any skill prose that asks for checked web citations.
- A cross-host eval shows Codex citations that fail when a grader opens them.

## Examples

Measured on the vocabulary lens fire scenario, Codex post arm, confirmed by the grader over cited:

| Wording | Confirmed / cited | Dead links | Pages opened per transcript |
|---|---|---|---|
| "Open each one and check ..." (two rounds) | 11 / 14 | 2 (refused-connection PDF, 404 PDF), plus 1 bot-walled page | none observed in the failing citations |
| Adds "by loading the page itself ... A search result that lists a page does not count" | 8 / 9 | 0 | some, not all |

The added clause made Codex open some pages, but Codex still cited other pages it had only searched; those happened to resolve. Claude confirmed every citation under both wordings.

The clause did not carry over to a research digest. Added to `ce-plan`'s web-researcher persona (on a task asking for a sourced digest on webhook idempotency, two trials per arm, same batch), it did not change what Codex cited. Codex links it never loaded, judged from its `web search:` lines:

| Arm | Cited but not opened |
|---|---|
| Before the clause | 4 / 17 (0 / 9, 4 / 8) |
| With the clause | 6 / 18 (0 / 9, 6 / 9) |

Every cited URL returned 200 in both arms, so the dead-link symptom never appeared. Claude cited only pages it had opened in both arms. The persona change was dropped, since it showed no effect.

So the clause helped one short lens and did nothing measurable in a long digest. Do not assume it transfers: before adding it to another skill, measure the unopened-citation rate in that skill on Codex, before and after. Keep grading citations against transcripts, not only by whether the links load. A link that loads can still be one the agent never read.

## Related

- `prefetched-evidence-dossiers-vs-read-and-cite-rule.md`: the same goal for repo citations (quote a line read in this run), where the host split ran the other way.
- `key-exclusions-on-the-deciding-property-not-an-echoed-word.md`: a literal host satisfying a rule by its weakest reading.
