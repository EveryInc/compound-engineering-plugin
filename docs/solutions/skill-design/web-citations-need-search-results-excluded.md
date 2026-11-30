---
title: "\"Open every cited link\" lets Codex cite pages it only saw in search results"
date: 2026-11-30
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
| "Open each one and check ..." (two rounds) | 11 / 14 | 1 (404 PDF) | none |
| Adds "by loading the page itself ... A search result that lists a page does not count" | 8 / 9 | 0 | some, not all |

The added clause made Codex open some pages, but every round-3 run still cited at least one page it had only searched; those happened to resolve. Treat the clause as a strong nudge, not a guarantee, and keep grading citations by opening them. Claude confirmed every citation under both wordings.

## Related

- `prefetched-evidence-dossiers-vs-read-and-cite-rule.md`: the same goal for repo citations (quote a line read in this run), where the host split ran the other way.
- `key-exclusions-on-the-deciding-property-not-an-echoed-word.md`: a literal host satisfying a rule by its weakest reading.
