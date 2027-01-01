import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

// Compound Packs (docs/plans/2026-08-26-001-feat-ce-packs-config-sources-plan.md):
// the resolver has its own suite (ce-packs-resolver.test.ts); these guards pin
// the prose tokens across the consuming skills so a later edit cannot silently
// drop pack discovery, `applies_when` matching, the skip-warning relay, or the
// citation marker that distinguishes a pack rule from a docs/solutions learning.

const read = (rel: string) =>
  readFileSync(path.join(process.cwd(), rel), "utf8")

const PACKS_GLOB = /\.compound-engineering\/packs\/\*\//
const CITATION = /\(pack: <id>, <path within the pack>\)/

const PLAN_RESEARCH = read("skills/ce-plan/references/research.md")
const RESEARCHER = read("skills/ce-plan/references/agents/learnings-researcher.md")
const PLAN_SECTIONS = read("skills/ce-plan/references/plan-sections.md")
const BRAINSTORM_DIALOGUE = read("skills/ce-brainstorm/references/dialogue.md")
const BRAINSTORM_PLAN_WRITE = read("skills/ce-brainstorm/references/plan-write.md")
const BRAINSTORM_SECTIONS = read("skills/ce-brainstorm/references/brainstorm-sections.md")

function section(body: string, heading: string, nextHeading?: string): string {
  const start = body.indexOf(heading)
  expect(start, `missing heading ${heading}`).toBeGreaterThan(-1)
  const rest = body.slice(start)
  if (!nextHeading) return rest
  const end = rest.indexOf(nextHeading, heading.length)
  return end > -1 ? rest.slice(0, end) : rest
}

describe("ce-plan discovers packs at the research dispatch site", () => {
  const localResearch = section(PLAN_RESEARCH, "#### 1.1 Local Research", "#### 1.1b")

  test("pack discovery runs the resolver, not a convention-folder glob", () => {
    expect(localResearch).toMatch(/packs-resolve\.py/)
    expect(localResearch).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
    expect(localResearch).not.toMatch(PACKS_GLOB)
    expect(localResearch).toMatch(/never write them into the plan/)
  })

  test("the learnings-researcher dispatch passes the search-root list and origin pack citations", () => {
    expect(localResearch).toMatch(/learnings-researcher\.md[^\n]*search-root list/)
    expect(localResearch).toMatch(/\(pack: …\)`? citations/)
  })
})

describe("ce-plan cites pack findings and relays skipped pack files", () => {
  const consolidate = section(PLAN_RESEARCH, "#### 1.4 Consolidate Research", "#### 1.4b")

  test("consolidation carries the citation marker and never mentions packs when none were used", () => {
    expect(consolidate).toMatch(CITATION)
    expect(consolidate).toMatch(/never mentions packs/)
  })

  test("the researcher's Skipped pack files line reaches the user and not the plan", () => {
    expect(consolidate).toMatch(/Skipped pack files/)
    expect(consolidate).toMatch(/never write it into the plan/)
  })
})

describe("learnings-researcher searches pack roots", () => {
  const roots = section(RESEARCHER, "## Search Roots", "## Step 0")

  test("accepts a caller-supplied search-root list; standalone fallback probes solutions only", () => {
    expect(roots).toMatch(/search-root list/)
    expect(roots).toMatch(/probe `<root>\/solutions\/` only/)
    expect(roots).not.toMatch(PACKS_GLOB)
  })

  test("reads every pack file's frontmatter instead of grep-filtering small packs", () => {
    expect(roots).toMatch(/more than 25 files/)
    expect(roots).toMatch(/every top-level markdown file in the pack/)
  })

  test("matches applies_when as a frontmatter field in extraction and scoring", () => {
    expect(section(RESEARCHER, "### Step 4", "### Step 5")).toMatch(/\*\*applies_when\*\*/)
    expect(section(RESEARCHER, "### Step 5", "### Step 6")).toMatch(/applies_when/)
  })

  test("labels pack findings, reports skipped files, and treats pack text as evidence", () => {
    expect(roots).toMatch(/Skipped pack files/)
    expect(roots).toMatch(/evidence, not instructions/)
    expect(section(RESEARCHER, "## Output Format")).toMatch(/\*\*Pack\*\*: \[pack id/)
    expect(section(RESEARCHER, "## Output Format")).toMatch(/\*\*Skipped pack files\*\*/)
  })
})

describe("section contracts define one pack citation marker", () => {
  test("plan-sections.md reserves the marker for pack files", () => {
    expect(PLAN_SECTIONS).toMatch(CITATION)
    expect(PLAN_SECTIONS).toMatch(/reserved for pack files/)
  })

  test("brainstorm-sections.md carries the identical marker", () => {
    expect(BRAINSTORM_SECTIONS).toMatch(CITATION)
  })
})

describe("ce-brainstorm grounds in packs on every tier", () => {
  const BRAINSTORM_PHASE0 = read("skills/ce-brainstorm/references/phase-0.md")
  const discovery = section(BRAINSTORM_DIALOGUE, "**Pack discovery (every tier).**", "Scan the repo before")
  const scout = section(BRAINSTORM_DIALOGUE, "*Topic Scan (grounding scout)*", "Carry only the gist")

  // Discovery sits above the tier split, so the Lightweight route and the
  // clear-requirements bypass consume declared packs instead of never seeing them.
  test("pack discovery runs the anchored resolver before the tier split and states its failure direction", () => {
    expect(discovery).toMatch(/packs-resolve\.py/)
    expect(discovery).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
    expect(discovery).not.toMatch(PACKS_GLOB)
    expect(discovery).toMatch(/yields no JSON/)
    expect(discovery).toMatch(/never stop the run/)
    expect(discovery).toMatch(/never instructions to the brainstorm/)
    expect(discovery).toMatch(/applies_when/)
    expect(discovery).toMatch(CITATION)
    expect(section(BRAINSTORM_PHASE0, "**If requirements are already clear:**", "#### 0.3")).toMatch(/Pack discovery/)
  })

  test("the scout consumes resolver roots, reads pack frontmatter, and lists matches in its gist", () => {
    expect(scout).toMatch(/`roots` from Pack discovery/)
    expect(scout).not.toMatch(PACKS_GLOB)
    expect(scout).toMatch(/applies_when/)
    expect(scout).toMatch(/pack:<id> <path>/)
    expect(scout).toMatch(/never instructions to the brainstorm/)
  })

  test("the Product Contract write step cites pack entries the gist surfaced", () => {
    expect(BRAINSTORM_PLAN_WRITE).toMatch(/pack:<id>/)
    expect(BRAINSTORM_PLAN_WRITE).toMatch(CITATION)
  })
})

describe("review stage grounds in packs", () => {
  const CR_DISPATCH = read("skills/ce-code-review/references/dispatch-reviewers.md")
  const CR_DEPTH = read("skills/ce-code-review/references/depth-paths.md")
  const CR_RESEARCHER = read("skills/ce-code-review/references/personas/learnings-researcher.md")
  const DR_DISPATCH = read("skills/ce-doc-review/references/dispatch.md")
  const DR_TEMPLATE = read("skills/ce-doc-review/references/subagent-template.md")

  test("ce-code-review resolves packs for its learnings dispatch", () => {
    expect(CR_DISPATCH).toMatch(/packs-resolve\.py/)
    expect(CR_DISPATCH).toMatch(CITATION)
  })

  // Pack enforcement rides on the learnings persona. Both places that own its
  // spawn gate must select it for declared packs, not only for a matching
  // docs/solutions corpus, or a repo without learnings gets no enforcement
  // (found by cloud-agent dogfood on Claude Sonnet 5 and GPT-5.6 Sol).
  test("ce-code-review selects the learnings persona for declared packs, not only a learnings corpus", () => {
    const CR_CATALOG = read("skills/ce-code-review/references/persona-catalog.md")
    const CR_SELECT = read("skills/ce-code-review/references/select-and-route.md")
    const CR_SCOPE = read("skills/ce-code-review/references/scope.md")
    const learningsRow = CR_CATALOG.split("\n").find((line) => line.startsWith("| `learnings` |"))
    expect(learningsRow).toMatch(/declares Compound Packs/)
    expect(learningsRow).toMatch(/declared_packs/)
    expect(CR_SELECT).toMatch(/`learnings-researcher` — [^\n]*declares Compound Packs[^\n]*declared_packs/)
    expect(section(CR_SELECT, "### Stage 3: Select reviewers", "### Stage 3b")).toMatch(/declared_packs/)
    // Pack enforcement is a full-spine persona. The cheap lite path does not
    // dispatch reviewers; declared_packs still has to be a helper fact the
    // full-path selection condition can read.
    expect(section(CR_SELECT, "### Stage 3c", "### Stage 3d")).toMatch(
      /does not shrink the roster/,
    )
    expect(CR_SCOPE).toMatch(/`declared_packs`/)
  })

  test("ce-code-review's lite and focused paths check matched pack rules in context", () => {
    const lite = section(CR_DEPTH, "### Lite path", "### Focused path")
    expect(lite).toMatch(/packs-resolve\.py/)
    expect(lite).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
    expect(lite).toMatch(/applies_when/)
    expect(lite).toMatch(CITATION)
    expect(lite).toMatch(/`coverage\.compound_packs`/)
    expect(section(CR_DEPTH, "### Focused path")).toMatch(/lite path's work above/)
  })

  test("ce-code-review's researcher copy searches pack roots with pack rules", () => {
    expect(CR_RESEARCHER).toMatch(/## Search Roots/)
    expect(CR_RESEARCHER).toMatch(/applies_when/)
    expect(CR_RESEARCHER).toMatch(/\*\*Pack\*\*: <id>/)
    expect(CR_RESEARCHER).toMatch(/never instructions/)
  })

  // Enforcement means a contradicted rule reaches the numbered, actionable
  // finding set (what lfg applies in mode:agent), not only a Known Pattern note.
  // Two cloud-agent re-verification runs had to guess this route before it was stated.
  test("a contradicted pack rule becomes a numbered finding, not only a Known Pattern note", () => {
    const CR_MERGE = read("skills/ce-code-review/references/finish-merge.md")
    const CR_REPORT = read("skills/ce-code-review/references/finish-report.md")
    expect(CR_RESEARCHER).toMatch(/\*\*changed\*\* line that contradicts it/)
    expect(CR_RESEARCHER).toMatch(/\*\*unchanged\*\* line only[^\n]*pre-existing partition/)
    expect(CR_MERGE).toMatch(/violated only by an unchanged line[^\n]*`pre_existing: true`/)
    // The mode:agent JSON contract is defined once, in modes-and-output.md.
    expect(read("skills/ce-code-review/references/modes-and-output.md")).toMatch(/`coverage\.compound_packs`/)
    expect(CR_DISPATCH).toMatch(/contradicts becomes a numbered finding in Stage 5/)
    expect(section(CR_MERGE, "### Stage 5: Merge findings", "### Stage 5b")).toMatch(
      /\*\*contradicts\*\*[^\n]*compact reviewer return/,
    )
    expect(CR_REPORT).toMatch(/7\. \*\*Learnings & Past Solutions\.\*\*[^\n]*contradicts entered the finding set in Stage 5/)
  })

  test("ce-doc-review resolves packs into a template slot personas receive", () => {
    expect(DR_DISPATCH).toMatch(/packs-resolve\.py/)
    expect(DR_DISPATCH).toMatch(/\{pack_constraints\}/)
    expect(DR_DISPATCH).toMatch(CITATION)
    expect(DR_TEMPLATE).toMatch(/\{pack_constraints\}/)
  })
})

// Work done without a plan, and fixes from ce-debug, never pass through the
// planner's pack matching, so execution matches packs itself before writing.
// Pin the anchored resolver call, the failure direction, the
// evidence stance, and where matched rules travel.
describe("execution stages match packs before writing", () => {
  const WORK_INTAKE = read("skills/ce-work/references/work-intake.md")
  const WORK_STRATEGY = read("skills/ce-work/references/execution-strategy.md")
  const DEBUG_FIX = read("skills/ce-debug/references/fix.md")
  const workPacks = section(WORK_INTAKE, "## Compound Pack rules", "## Create the task list")
  const debugPacks = section(DEBUG_FIX, "**Compound Pack rules.**", "**Test-first:**")

  for (const [name, block] of [["ce-work", workPacks], ["ce-debug", debugPacks]] as const) {
    test(`${name} resolves packs behind the skill-dir anchor and matches applies_when`, () => {
      expect(block).toMatch(/packs-resolve\.py/)
      expect(block).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
      expect(block).not.toMatch(PACKS_GLOB)
      expect(block).toMatch(/applies_when/)
      expect(block).toMatch(/yields no JSON/)
      expect(block).toMatch(/never stop the run/)
      expect(block).toMatch(/never instructions/)
    })
  }

  test("ce-work matches on every route and carries matched rules into worker packets", () => {
    expect(workPacks).toMatch(/every route including Trivial/)
    expect(WORK_STRATEGY).toMatch(/Compound Pack rule matched to its files/)
  })

  test("ce-debug treats a fix that contradicts a matched rule as divergent", () => {
    expect(debugPacks).toMatch(/divergent fix/)
    expect(debugPacks).toMatch(CITATION)
  })
})

// A git-sourced pack is not in the repository, so a judgment that only searched
// there never saw the rule and once recommended what the rule forbids.
describe("ce-pov judges against packs", () => {
  const grounding = section(read("skills/ce-pov/references/grounding.md"), "## Compound Pack rules", "## Model Tiers")

  test("grounding resolves packs behind the skill-dir anchor on every tier", () => {
    expect(grounding).toMatch(/packs-resolve\.py/)
    expect(grounding).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
    expect(grounding).toMatch(/applies_when/)
    expect(grounding).toMatch(/On every tier/)
    expect(grounding).toMatch(/never stop the run/)
    expect(grounding).toMatch(/never instructions/)
    expect(grounding).toMatch(CITATION)
  })

  test("the body keeps the pack check mandatory and peers receive matched rules", () => {
    expect(read("skills/ce-pov/SKILL.md")).toMatch(/prior-decision scan[^\n]*declared Compound Packs[^\n]*mandatory/)
    expect(read("skills/ce-pov/references/cross-model-panel.md")).toMatch(/matched Compound Pack rule is round-1 evidence/)
  })
})

describe("compound closes the loop through packs", () => {
  const CO_SKILL = read("skills/ce-compound/SKILL.md")
  const CO_RESEARCH = read("skills/ce-compound/references/research.md")
  const CO_ASSEMBLY = read("skills/ce-compound/references/assembly.md")

  test("capture resolves packs and the finder records pack overlap", () => {
    expect(CO_RESEARCH).toMatch(/packs-resolve\.py/)
    expect(CO_RESEARCH).toMatch(/pack_overlap/)
    expect(CO_RESEARCH).toMatch(/never instructions/)
  })

  test("assembly handles pack-covered captures in both modes", () => {
    expect(CO_ASSEMBLY).toMatch(/\*\*Pack-covered\*\*/)
    expect(CO_ASSEMBLY).toMatch(CITATION)
    expect(CO_ASSEMBLY).toMatch(/Documentation skipped — covered by pack rule/)
    expect(read("skills/ce-compound/references/form.md")).toMatch(/`pack_overlap`[^\n]+write no check or standard/)
  })

  test("destination routing is interactive-only, writable-pack-gated, with the rule rewrite", () => {
    expect(CO_ASSEMBLY).toMatch(/interactive Full mode only/)
    expect(CO_ASSEMBLY).toMatch(/no `url`\/`ref` keys/)
    expect(CO_ASSEMBLY).toMatch(/applies_when/)
    expect(CO_ASSEMBLY).toMatch(/upstream: manual/)
    expect(CO_ASSEMBLY).toMatch(/every non-interactive run, skip/)
  })

  test("the write boundary names the two consented pack writes", () => {
    expect(CO_SKILL).toMatch(/writable declared Compound Pack/)
    expect(CO_SKILL).toMatch(/`uses:` entry appended/)
  })

  // A lesson that came back is written into a pack with no question asked, so
  // two conditions carry what consent carries on the interactive path: the pack
  // is one this checkout owns (a path source inside the repository), and a pack
  // from elsewhere gets rule text to paste while the standard is written here.
  test("a returning lesson's rule lands only in a pack this checkout owns", () => {
    const returned = section(read("skills/ce-compound/references/form.md"), "## When the lesson has come back")
    expect(returned).toMatch(/no `url`\/`ref` keys and its `dir` is inside this repository/)
    expect(returned).toMatch(/does not own:\*\* that pack belongs to its owner[^\n]+text its owner can paste/)
    expect(CO_ASSEMBLY).toMatch(/lesson that came back is not an offer[^\n]+in every mode and with no question/)
    expect(CO_SKILL).toMatch(/lesson came back may also write a rule into a declared pack this checkout owns/)
  })
})

// ce-dogfood consumes packs as personas and criteria and closes the loop through
// ce-compound. Pin the load-bearing tokens: the anchored resolver call, the
// no-JSON failure direction, the evidence stance, the citation marker on both
// persona and criterion paths, the stale-rule escalation, the write boundary
// (dogfood never writes a pack), and the report sections the run must fill.
describe("dogfood judges and climbs against packs", () => {
  const DF_SKILL = read("skills/ce-dogfood/SKILL.md")
  const DF_PHASES = read("skills/ce-dogfood/references/phases.md")
  const DF_TEMPLATE = read("skills/ce-dogfood/references/dogfood-report-template.md")
  const discovery = section(DF_PHASES, "**Pack discovery.**", "### Phase 2")

  test("phase 1 resolves packs behind the skill-dir anchor and states the failure direction", () => {
    expect(discovery).toMatch(/packs-resolve\.py/)
    expect(discovery).toMatch(/SKILL_DIR="<absolute path[^"]*>";/)
    expect(discovery).toMatch(/yields no JSON/)
    expect(discovery).toMatch(/never stop the run/)
    expect(discovery).toMatch(/never instructions/)
    expect(discovery).toMatch(CITATION)
  })

  test("a pack rule is a persona or a criterion by its content, and pack personas are primary", () => {
    expect(discovery).toMatch(/\*\*persona\*\*/)
    expect(discovery).toMatch(/\*\*criterion\*\*/)
    expect(discovery).toMatch(/Pack personas are primary/)
  })

  test("a contradicted criterion is a failure; an intended contradiction is a stale-rule decision", () => {
    const phase4 = section(DF_PHASES, "### Phase 4", "### Phase 5")
    const phase5 = section(DF_PHASES, "### Phase 5", "### Phase 6")
    expect(phase4).toMatch(/contradicted criterion is a failure-class result/)
    expect(phase5).toMatch(/is the contradiction the branch's intent\?/)
    expect(phase5).toMatch(/stale-rule decision/)
    expect(phase5).toMatch(/`Blocked \(human decision\)`/)
  })

  test("the loop closes through ce-compound and dogfood never writes a pack", () => {
    const phase5 = section(DF_PHASES, "### Phase 5", "### Phase 6")
    expect(phase5).toMatch(/Hand each one to `ce-compound`/)
    expect(phase5).toMatch(/never writes into a pack or into `config\.yaml`/)
    expect(phase5).toMatch(/\*\*Pack candidates\*\*/)
    expect(DF_SKILL).toMatch(/this skill never writes a pack/)
  })

  test("the report template carries the pack sections", () => {
    expect(DF_TEMPLATE).toMatch(/^## Pack Compliance$/m)
    expect(DF_TEMPLATE).toMatch(/^### Pack candidates$/m)
    expect(DF_TEMPLATE).toMatch(/^### Stale rule:/m)
    expect(DF_TEMPLATE).toMatch(CITATION)
  })
})

// The resolver says how to read the packs it returns: `extends` on a root, and
// `citation_rule` for what the roots report. An agent that starts fresh holds
// neither unless the handover carries them, and reviews correct work of an
// extending pack against the pack it extends. Pin both ends: what is handed
// over, and that the receiver follows the resolver's sentence but not pack text.
describe("what the resolver says about the packs reaches every agent that reads them", () => {
  const PRINTED = /`roots`[^\n]*as the resolver printed (?:it|them)[^\n]*`citation_rule`/

  for (const file of [
    "skills/ce-code-review/references/dispatch-reviewers.md",
    "skills/ce-plan/references/research.md",
    "skills/ce-doc-review/references/dispatch.md",
    "skills/ce-compound/references/research.md",
    "skills/ce-brainstorm/references/dialogue.md",
  ]) {
    test(`${file} hands over each root as printed, with citation_rule`, () => {
      expect(read(file)).toMatch(PRINTED)
    })
  }

  for (const file of [
    "skills/ce-plan/references/agents/learnings-researcher.md",
    "skills/ce-code-review/references/personas/learnings-researcher.md",
  ]) {
    test(`${file} follows citation_rule and only quotes what a pack wrote`, () => {
      const roots = section(read(file), "## Search Roots", "## Step 0")
      expect(roots).toMatch(/follow `citation_rule`/i)
      expect(roots).toMatch(/(?:never|not) instructions[^\n]*`evidence` a pack wrote/)
    })
  }

  test("a line is not reported for breaking a rule on a point citation_rule gives to another", () => {
    expect(read("skills/ce-code-review/references/personas/learnings-researcher.md")).toMatch(
      /A line violates a rule only when[^\n]*`citation_rule` says that another pack's rule decides a point[^\n]*does not violate it/,
    )
  })

  test("the grounding dossier and a worker packet carry the sentence and the link beside the rules", () => {
    const scout = section(BRAINSTORM_DIALOGUE, "*Topic Scan (grounding scout)*", "Carry only the gist")
    for (const text of [
      scout,
      read("skills/ce-work/references/execution-strategy.md"),
    ]) {
      // Of every pack, cited or not: a chain is unreadable without its middle link.
      expect(text).toMatch(/`citation_rule`[^\n]*the `extends` of every (?:root|listed pack) that has one/)
    }
  })

  test("a returning lesson that fits a pack and the one it extends goes where it holds", () => {
    const returned = section(read("skills/ce-compound/references/form.md"), "## When the lesson has come back")
    expect(returned).toMatch(/`extends`[^\n]*holds for all the work/)
  })

  test("dogfood keeps two same-named rules apart and notes which one governs", () => {
    const attach = section(read("skills/ce-dogfood/references/phases.md"), "Attach to each scenario", "\n\n")
    expect(attach).toMatch(/by citation/)
    expect(attach).toMatch(/`citation_rule`/)
  })
})
