import { describe, expect, test } from "bun:test"
import { readFileSync } from "fs"
import path from "path"

// #2071: these sites encoded this repo's own workflow (protected main, PR for
// everything, origin as truth) as universal, so a user whose standing
// instruction says to commit on local main, never push, or use a named browser
// driver had it silently overridden. Each site must let that instruction decide.
const read = (rel: string) =>
  readFileSync(path.join(import.meta.dir, "..", "..", rel), "utf8")

describe("standing instructions decide default-branch, push, and driver policy (#2071)", () => {
  test("ce-debug and ce-work honor a standing default-branch or no-push instruction", () => {
    const debug = read("skills/ce-debug/SKILL.md")
    // Detached HEAD still branches: a commit there is orphaned whatever the policy.
    expect(debug).toMatch(/Branch\.\*\*[^\n]*\(not detached\)[^\n]*standing instruction/)
    expect(debug).toMatch(/Contextual override[^\n]*standing/)
    expect(read("skills/ce-debug/references/post-fix-handoff.md")).toMatch(
      /Contextual overrides come first\.\*\*[^\n]*standing/,
    )
    expect(read("skills/ce-work/references/workspace-setup.md")).toMatch(
      /commit on the default branch only when[^\n]*standing instruction/i,
    )
    // The always-loaded body must agree, or a literal reader obeys it over the reference.
    expect(read("skills/ce-work/SKILL.md")).toMatch(
      /never write on the real default branch unless[^\n]*standing instruction/,
    )
  })

  test("browser skills honor a named driver and do not hardcode main", () => {
    const browser = read("skills/ce-test-browser/SKILL.md")
    const dogfood = read("skills/ce-dogfood/SKILL.md")
    for (const body of [browser, dogfood]) {
      expect(body).toMatch(/standing instruction[^\n]*(browser|driver)/i)
    }
    expect(browser).not.toContain("main...")
  })
})
