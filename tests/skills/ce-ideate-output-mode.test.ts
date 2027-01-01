import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"
import { load as parseYaml } from "js-yaml"

const read = (file: string) => readFileSync(path.join(process.cwd(), "skills/ce-ideate", file), "utf8")
const SKILL = read("SKILL.md")
const OUTPUT_MODE = read("references/output-mode.md")
const DELIVER = read("references/deliver.md")
const SECTIONS = read("references/ideation-sections.md")

// Same exclusive output mode as ce-plan and ce-brainstorm, with the default inverted to HTML.
describe("ce-ideate output mode (html default)", () => {
  test("SKILL.md requires the format read before grounding and keeps the default in the window", () => {
    expect(SKILL.indexOf("Read `references/output-mode.md` now")).toBeGreaterThan(-1)
    expect(SKILL.indexOf("Read `references/output-mode.md` now")).toBeLessThan(SKILL.indexOf("## 2. Ground"))
    expect(SKILL).toMatch(/HTML by default; one format per run, never both/)
    expect(SKILL).toContain("ideate_output")
  })

  test("argument-hint advertises output:md", () => {
    const frontmatter = parseYaml(SKILL.match(/^---\n([\s\S]*?)\n---/)![1]) as Record<string, unknown>
    expect(frontmatter["argument-hint"]).toContain("output:md")
  })

  test("precedence is request, stated preference, config, then html", () => {
    const at = ["1. **This request.**", "2. **A preference the user already stated,**", "3. **Config.**", "4. **Default.** `OUTPUT_FORMAT=html`"].map((s) =>
      OUTPUT_MODE.indexOf(s),
    )
    expect(at.every((i) => i > -1)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(OUTPUT_MODE).toContain("Do not open or search instruction files")
    // Decision 2026-09-10: a headless run resolves the format the same way; nothing forces markdown.
    expect(OUTPUT_MODE).toContain("a headless run resolves it the same way")
    expect(SKILL + OUTPUT_MODE).not.toMatch(/forces? `?(OUTPUT_FORMAT=)?md/i)
  })

  test("a commented config line and an unknown value do not choose a format", () => {
    expect(OUTPUT_MODE).toMatch(/line starting with `#` is a comment/)
    expect(OUTPUT_MODE).toContain("using <resolved_format> instead")
  })

  test("a continued file keeps its format, whichever it is", () => {
    expect(OUTPUT_MODE).toContain("`*.md` or `*.html`")
    expect(OUTPUT_MODE).toContain("Keep the existing file's format unless this request names another one")
  })

  test("rendering references load when the file is written, not earlier", () => {
    expect(OUTPUT_MODE).toContain("Do not load the rendering references yet")
    for (const file of ["ideation-sections", "html-rendering", "markdown-rendering"]) expect(DELIVER).toContain(`references/${file}.md`)
  })

  test("the file is always written, and never into the user's working directory", () => {
    expect(DELIVER).toContain("Write it every run, without asking.")
    expect(DELIVER).toContain("Never write into the user's working directory")
    expect(DELIVER).toContain("Do not reprint the file in the session.")
  })

  test("the section contract names its sections and carries no status field", () => {
    expect(SECTIONS).toContain("### Ranked Ideas")
    expect(SECTIONS).toContain("### Rejection Summary")
    // Mutable workflow state does not belong in a point-in-time discovery artifact.
    expect(SECTIONS).toMatch(/no status field/i)
  })
})
