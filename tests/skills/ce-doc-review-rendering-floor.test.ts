import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

// Regression guard: findings once reached users as dense prose full of bare IDs
// and code symbols that nobody could decide from. One block in settle.md owns
// how a finding is written, and every surface that shows one points to it or
// repeats its field order.
const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8")

const SETTLE = read("skills/ce-doc-review/references/settle.md")
const INTERACTIVE = read("skills/ce-doc-review/references/interactive.md")
const NON_INTERACTIVE = read("skills/ce-doc-review/references/non-interactive.md")
const HANDOFF = read("skills/ce-plan/references/plan-handoff.md")

describe("ce-doc-review findings are readable without the document open", () => {
  test("one block says how a finding is written, for every surface", () => {
    expect(SETTLE).toMatch(/These rules cover every finding the user or a calling skill sees/)
    expect(SETTLE).toMatch(/\*\*Start with what goes wrong, and for whom,\*\* in a sentence with no identifier/)
    expect(SETTLE).toMatch(/Use at most two such references for each finding/)
    expect(read("skills/ce-doc-review/references/open-questions-defer.md")).toContain(
      "Follow the writing rules in `references/settle.md`",
    )
  })

  test("the non-interactive block gives the decision fields, not a bare title", () => {
    expect(NON_INTERACTIVE).toContain("Recommendation: <Apply | Defer | Skip>")
    expect(NON_INTERACTIVE).toContain("Consequence if unchanged: <one sentence, no identifier>")
  })

  test("the report is shown in the same turn as the question, and repeated in a modal", () => {
    // Re-entry from a menu and modal dialogs once skipped the findings, so users chose from a stem.
    expect(INTERACTIVE).toMatch(/in the same turn as the question that follows it, even when an earlier turn or another skill already showed a result/)
    expect(INTERACTIVE).toMatch(/Repeat those three in one sentence each inside the question/)
    expect(INTERACTIVE).toMatch(/If the host rejects a question that long, ask a short one/)
  })

  test("ce-plan keeps the finding's structure and shows the report again on re-entry", () => {
    expect(HANDOFF).toMatch(/do not re-narrate/i)
    expect(HANDOFF).toContain("Consequence if unchanged")
    expect(HANDOFF).toMatch(/still shows the report in the same turn as its question/)
  })
})
