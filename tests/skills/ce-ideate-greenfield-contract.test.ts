import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

const SKILL_DIR = path.join(process.cwd(), "skills/ce-ideate")
const read = (rel: string) => readFileSync(path.join(SKILL_DIR, rel), "utf8")
const GREENFIELD = "references/greenfield-ideation.md"
const SCOPE_GATES = read("references/scope-gates.md")

describe("ce-ideate greenfield route", () => {
  test("the route is decided and its reference loaded before anything is dispatched", () => {
    const decision = SCOPE_GATES.indexOf("**Decision 3 — improvement or greenfield.**")
    const load = SCOPE_GATES.indexOf(`read \`${GREENFIELD}\` now`)
    const substanceGate = SCOPE_GATES.indexOf("#### 0.4 Context-Substance Gate")
    expect(decision, "Phase 0.3 must carry the improvement-or-greenfield decision.").toBeGreaterThan(-1)
    expect(load, "The greenfield reference must be loaded where the route is decided.").toBeGreaterThan(decision)
    expect(load, "The load must precede Phase 0.4, so it precedes every grounding dispatch.").toBeLessThan(substanceGate)
  })

  test("every phase the reference changes points at it beside the step", () => {
    for (const rel of [
      "references/grounding.md",
      "references/decomposition.md",
      "references/divergent-ideation.md",
      "references/post-ideation-workflow.md",
      "references/universal-ideation.md",
      "references/ideation-sections.md",
    ]) {
      expect(read(rel).includes(GREENFIELD), `${rel} must point at ${GREENFIELD} where it applies.`).toBe(true)
    }
  })

  test("the reference owns a section for each of those pointers", () => {
    const body = read(GREENFIELD)
    for (const heading of [
      "## Grounding",
      "## Axes",
      "## Frames",
      "## Per-idea contract",
      "## Generation",
      "## Development pass",
      "## Filtering and ranking",
      "## Deliverable",
    ]) {
      expect(body.includes(`\n${heading}\n`), `${GREENFIELD} must keep "${heading}".`).toBe(true)
    }
  })
})
