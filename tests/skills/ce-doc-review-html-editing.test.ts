import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

const read = (relativePath: string) =>
  readFileSync(path.join(process.cwd(), relativePath), "utf8")

const SETTLE = read("skills/ce-doc-review/references/settle.md")
const OPEN_QUESTIONS = read("skills/ce-doc-review/references/open-questions-defer.md")
const PLAN_HANDOFF = read("skills/ce-plan/references/plan-handoff.md")
const BRAINSTORM_HANDOFF = read("skills/ce-brainstorm/references/handoff.md")
const PLAN_HTML = read("skills/ce-plan/references/html-rendering.md")
const BRAINSTORM_HTML = read("skills/ce-brainstorm/references/html-rendering.md")

describe("ce-doc-review HTML editing", () => {
  test("applies fixes and records deferrals in the document's own format", () => {
    expect(SETTLE).toMatch(/in the document's own format and structure/)
    expect(SETTLE).toMatch(/Never put markdown into HTML/)
    expect(SETTLE).toMatch(/HTML item with an ID, follow its nearest sibling, including the anchor and the visible ID/)
    expect(OPEN_QUESTIONS).toMatch(/Use the document's own format throughout/)
  })

  test("callers review HTML instead of withholding the capability", () => {
    expect(PLAN_HANDOFF).not.toContain('skipped_reason = "output_format_html"')
    expect(PLAN_HANDOFF).not.toMatch(/HTML plans skip[^\n]*doc-review/i)

    const pressureTest = BRAINSTORM_HANDOFF.match(
      /\*\*Pressure-test the requirements\*\*[\s\S]*?(?=\n\d+\. \*\*)/,
    )?.[0]
    expect(pressureTest).toBeDefined()
    expect(pressureTest).not.toMatch(/OUTPUT_FORMAT=md|markdown unified plan/i)
  })

  test("shared HTML rendering contract names ce-doc-review as a consumer", () => {
    for (const rendering of [PLAN_HTML, BRAINSTORM_HTML]) {
      expect(rendering).toContain("consumers that read HTML today (`ce-doc-review`")
    }
  })
})
