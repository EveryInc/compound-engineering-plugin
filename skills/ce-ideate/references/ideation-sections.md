# Ideation Sections

This is the section contract for the ce-ideate artifact — it describes
*what* a persisted ideation document contains, independent of output
format. It is paired with a format-rendering reference
(`references/markdown-rendering.md` or `references/html-rendering.md`)
that describes *how* the resolved format presents these sections. The
same content renders in either format; only presentation differs.

Load this file at save time alongside the rendering reference matching
`OUTPUT_FORMAT` (see `references/post-ideation-workflow.md` §4.1).

## What the artifact contains

An ideation artifact is a ranked, critiqued candidate set, the grounding
the candidates were qualified against, and a record of what was cut. It
is a human-facing discovery document, not a requirements doc or plan —
keep it about the ideas and their basis, not implementation.

### Metadata

- **date** — composition date (YYYY-MM-DD).
- **topic** — kebab-case topic slug.
- **focus** — the focus hint, when one was given. Omit when open-ended.
- **mode** — `repo-grounded`, `elsewhere-software`, or
  `elsewhere-non-software`.

Markdown renders metadata as YAML frontmatter at the top of the file.
HTML renders it as visible text placed as `references/html-rendering.md`
describes, with one visible copy per value and no hidden machine-readable
copy.

**No status field — not on the doc, not per idea.** An ideation doc is a
point-in-time discovery artifact, not a tracked work item: it carries no
`active → completed` lifecycle and no per-idea "explored" marker.
Tracking mutable workflow progress inside the artifact would create a
second source of truth that drifts — whether an idea was later pursued is
knowable from downstream artifacts (a brainstorm or plan that picked it
up), so it is not duplicated here.

### Grounding Context

The Phase 1 grounding summary the ideas were qualified against — labeled
"Codebase Context" in repo mode, "Topic Context" in elsewhere mode.

### Topic Axes (conditional)

The 3-5 axes from Phase 1.5, one per line. When Phase 1.5 was skipped, a
single line records why (`Decomposition skipped — atomic subject` or
`Decomposition skipped — surprise-me mode`). On a greenfield run the line
is `Decomposition skipped — greenfield`, followed by the trait list the
greenfield reference describes. Omit the section entirely when not
applicable.

### Ranked Ideas

The surviving candidates, ranked. Each idea carries:

- **title**
- **description** — concrete explanation.
- **axis** — the topic axis this idea targets. Omit when decomposition
  was skipped.
- **basis** — the evidence the idea rests on, opened by its kind in
  words: "Quoted from <source>:" for a `direct:` basis, "Prior art:" for
  `external:`, "Argument:" for `reasoned:`. The tags are working
  vocabulary for generation and verification and are never printed.
- **rationale** — how the basis connects to the move's significance.
- **downsides** — tradeoffs or costs, and any weakness the verifier
  found that the idea survived with.
- **complexity** — Low / Medium / High.

On a greenfield run, the Deliverable section of
`references/greenfield-ideation.md` says what description, basis, rationale,
downsides, and the Grounding Context and Topic Axes sections carry.

**Keep idea cards expanded; add a jump-list when the section is long.**
Unlike plan Implementation Units, ideation idea cards are meant to be read
in full to choose a direction — do not hide their substance behind
default-closed `<details>`. But the Ranked Ideas section is typically 5-7
cards and runs long in HTML, so add a within-section jump-list of the
ranked titles (anchor links to each card) at the top of the section, per
the rendering reference's within-section sub-nav affordance.

**Illustrative visuals — draw what a reader would otherwise have to
imagine.** For each survivor, ask whether two readers given only the prose
would picture the same thing. When they would not, draw it. What needs
drawing is usually a scene (what someone sees and decides at the idea's
key moment), an arrangement of parts, a sequence, a before and after, a
comparison of quantities, or the mapping an analogy rests on. When the prose already is the picture (a
list, a single proposition, a renamed thing, a drop-in swap), draw
nothing. These per-idea visuals have no quota and no cap: a run may draw
one for most survivors or for none.

You wrote the prose, so it reads as clear to you, and that feeling is not
a reason to skip. Skip only when a reader who did not write the prose
would picture what you mean. How large or abstract the idea feels does
not decide it either.

Decoration is the failure: a visual that restates the title, or shows
nothing the reader had to imagine.

**One overview of the set.** When five or more ideas survive, the Ranked
Ideas section opens, after its jump-list, with one two-axis map. Each axis
is one of the two differences that most separate the survivors, and every
survivor is placed on it. A sentence above the map names the two
differences. The reader is choosing among the ideas, and this is the only
place they appear side by side. The positions are a judgment, and the
caption says so.

Four constraints on every visual:

- **Illustrative, not a spec.** Every visual's caption says it is
  illustrative. A sketch of a moment shows the situation and carries no
  layout, styling, or copy that could be read as a design decision. Detailed
  architecture, sequence diagrams, and interface wireframes belong
  downstream in ce-brainstorm and ce-plan, once a direction is chosen.
- **The prose stands alone.** Every label, relationship, and fact in a
  visual is also in the prose. A fact the drawing needs and the prose
  lacks goes into the prose or stays out of the drawing. When drawing a
  scene shows that the prose contradicts itself, fix the prose.
- **Look at what you drew.** When the host can render the page (a headless
  browser, a preview tool), render it and read the image before finishing.
  Fix any label that overlaps another, overflows its shape, or sits on a
  stroke, and any stroke that reads as part of another shape.
- **When the host cannot render, build every visual, the overview
  included, from what survives unseen:** boxes, straight connectors, and
  labels placed beside shapes. Leave to the prose any scene that needs
  more than those.

Rendering mechanics follow the rendering reference's "Diagrams and
wireframes" section: inline SVG in HTML, with its "Labels clear of
strokes" rule. That section's framing of diagrams as authoritative plan
content, and its limit on which documents may carry a wireframe, do not
apply here. In markdown, use a fenced mermaid block where the shape suits
one. Describe in prose any scene that mermaid cannot draw, and write the
overview as a table.

### Rejection Summary

A table of considered-and-cut ideas with a one-line reason each. When an
axis ended with zero survivors despite recovery, record it as its own
row so the coverage gap is visible rather than silently absent.

## Markdown skeleton

The section shape both formats carry. In markdown it is written
literally (omit clearly irrelevant fields only when necessary); in HTML
the same sections render per `html-rendering.md`.

```markdown
---
date: YYYY-MM-DD
topic: <kebab-case-topic>
focus: <optional focus hint>
mode: <repo-grounded | elsewhere-software | elsewhere-non-software>
---

# Ideation: <Title>

## Grounding Context
[Grounding summary from Phase 1 — "Codebase Context" in repo mode, "Topic Context" in elsewhere mode]

## Topic Axes
[3-5 axes from Phase 1.5, one per line, OR a single `Decomposition skipped — ...` line. Omit the section if not applicable.]

## Ranked Ideas

### 1. <Idea Title>
**Description:** [Concrete explanation]
**Axis:** [Topic axis this idea targets — omit when decomposition was skipped]
**Basis:** ["Quoted from <source>:" / "Prior art:" / "Argument:" — then the quote, the named prior art, or the written-out argument]
**Rationale:** [How the basis connects to the move's significance]
**Downsides:** [Tradeoffs or costs, and any weakness the verifier found that the idea survived with]
**Complexity:** [Low / Medium / High]

## Rejection Summary

| # | Idea | Reason Rejected |
|---|------|-----------------|
| 1 | <Idea> | <Reason rejected> |

[When applicable, append axis-coverage gaps as their own rows so the gap is visible:]
| - | axis: <name> | recovery skipped (cap reached) — no survivors on this axis |
```

## No process exhaust

Keep engineering-process metadata out of the artifact — no "captured at
Phase X" notes, no skill-pointer "next steps", no italic provenance
lines. The reader wants the ideas and their basis. (HTML carries a
single visible composition-signal footer per the html-rendering
invariant; that is the one provenance element that belongs in the doc.)
