import { spawnSync } from "child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "fs"
import { tmpdir } from "os"
import path from "path"
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { load } from "js-yaml"
import { isolatedGitEnv } from "./helpers/packs-fixtures"

// ce-setup's pack scaffold exists because a first pack authored by hand put its
// decision records under research/ and nothing was ever discovered. These guards
// pin the contract across the three surfaces: the SKILL.md trigger, the procedure
// reference it points at, and the bundled rule template the reference writes from.
// The template must itself be what the resolver discovers as a rule, so a
// scaffolded pack publishes before the author replaces a single placeholder.

const REPO = process.cwd()
const read = (rel: string) => readFileSync(path.join(REPO, rel), "utf8")

const SKILL = read("skills/ce-setup/SKILL.md")
const REFERENCE_PATH = "skills/ce-setup/references/pack-scaffold.md"
const TEMPLATE_PATH = "skills/ce-setup/assets/pack-rule-template.md"
const RESOLVER = path.join(REPO, "skills/ce-setup/scripts/packs-resolve.py")

setDefaultTimeout(30000)
const scratch = mkdtempSync(path.join(tmpdir(), "ce-setup-pack-scaffold-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

/** Resolve a throwaway repo whose one pack, `house-rules`, holds `rule` as its only file. */
function resolvePackHolding(name: string, rule: string) {
  const project = mkdtempSync(path.join(scratch, "project-"))
  const init = spawnSync("git", ["init", "-q"], { cwd: project, encoding: "utf8", env: isolatedGitEnv })
  expect(init.status, init.stderr).toBe(0)
  const pack = path.join(project, "compound-packs", "house-rules")
  mkdirSync(pack, { recursive: true })
  writeFileSync(path.join(pack, name), rule)
  writeFileSync(path.join(project, "compound.yaml"), "uses:\n  - source: compound-packs/house-rules\n")
  const res = spawnSync("python3", [RESOLVER], {
    cwd: project,
    encoding: "utf8",
    env: { ...isolatedGitEnv, CE_PACKS_CACHE_ROOT: mkdtempSync(path.join(scratch, "cache-")) },
  })
  expect(res.status, res.stderr).toBe(0)
  return { out: JSON.parse(res.stdout), pack: realpathSync(pack) }
}

function frontmatter(body: string): Record<string, unknown> {
  const match = body.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  expect(match, "frontmatter block").not.toBeNull()
  return load(match![1]) as Record<string, unknown>
}

describe("ce-setup pack scaffold contract", () => {
  test("SKILL.md names the pack:<id> trigger as a condition and routes to the reference", () => {
    const fm = frontmatter(SKILL)
    expect(fm["argument-hint"]).toContain("pack:<id>")
    expect(fm.description).toContain("pack:<id>")

    const section = SKILL.slice(SKILL.indexOf("## Pack Scaffold"), SKILL.indexOf("## Artifact Root Resolution"))
    expect(section).toMatch(/names a Compound Pack to add, create, or scaffold/)
    expect(section).toContain("`pack:<id>`")
    expect(section).toContain("references/pack-scaffold.md")
    expect(section).toMatch(/only after the user approves/)
  })

  test("the reference names the template, the default directory, the config append, and the health check", () => {
    const reference = read(REFERENCE_PATH)
    expect(reference).toContain("assets/pack-rule-template.md")
    expect(reference).toContain("compound-packs/<id>/")
    expect(reference).toContain("- source: compound-packs/<id>")
    expect(reference).toMatch(/`uses:` (list|key)/)
    expect(reference).toContain("compound.yaml")
    expect(reference).toContain("scripts/check-health")
    // The two fragile gates the skill-level done bar cannot protect.
    expect(reference).toMatch(/exists and is not empty/)
    expect(reference).toMatch(/non-interactive[^.]*(wrote nothing|writes nothing)/)
    // The rule the scaffold exists to teach, stated for the author.
    expect(reference).toMatch(/top-level `\.md` with `title` and `applies_when`/)
    expect(reference).toContain("https://everyinc.github.io/compound-engineering-plugin/guides/packs/")
  })

  test("the README opens with extends: only when the user says the pack builds on another", () => {
    expect(read(REFERENCE_PATH)).toMatch(/`README\.md` at the pack's top level: no frontmatter[^\n]*unless[^\n]*`extends: <id>`/)
  })

  test("the template exists, is a rule the resolver discovers, and shows two applies_when situations", () => {
    expect(existsSync(path.join(REPO, TEMPLATE_PATH))).toBe(true)
    const template = read(TEMPLATE_PATH)
    const fm = frontmatter(template)
    expect(typeof fm.title).toBe("string")
    expect(Array.isArray(fm.applies_when)).toBe(true)
    expect((fm.applies_when as unknown[]).length).toBe(2)
    expect(Array.isArray(fm.tags)).toBe(true)

    const probe = spawnSync(
      "python3",
      ["-c", `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("pr", ${JSON.stringify(RESOLVER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
sys.exit(0 if m._is_knowledge_file(${JSON.stringify(path.join(REPO, TEMPLATE_PATH))}) else 3)
`],
      { encoding: "utf8" },
    )
    expect(probe.status, probe.stderr).toBe(0)

    // The body carries the layout reminder as prose the author is told to delete,
    // not as an HTML comment, so it reads the same on every host.
    const body = template.slice(template.indexOf("\n---", 4) + 4)
    expect(body).toMatch(/top-level `\.md` files with `title` and `applies_when`/)
    expect(body).toMatch(/subfolders are storage/)
    expect(body).not.toContain("<!--")
  })

  // The two optional fields ship commented out, so a scaffolded rule claims no
  // status until its author decides one, and resolves as rules always have.
  test("the template shows `status` and `evidence` as one commented line each and publishes without either", () => {
    const template = read(TEMPLATE_PATH)
    const fm = frontmatter(template)
    expect(fm.status).toBeUndefined()
    expect(fm.evidence).toBeUndefined()

    const statusLines = template.split("\n").filter((line) => /^#\s*status:/.test(line))
    expect(statusLines.length).toBe(1)
    expect(statusLines[0]).toContain("`settled`")
    expect(statusLines[0]).toContain("`working-rule`")
    const evidenceLines = template.split("\n").filter((line) => /^#\s*evidence:/.test(line))
    expect(evidenceLines.length).toBe(1)
    expect(evidenceLines[0]).toContain("inside this pack")

    const { out, pack } = resolvePackHolding("first-rule.md", template)
    expect(out).toEqual({
      roots: [{ id: "house-rules", dir: pack, nested_rule_shaped: 0 }],
      warnings: [],
      errors: [],
      entries: 1,
    })
  })

  // An author turns a field on by deleting the leading `# `. The explanation
  // after the value must stay a comment, or it would become part of the value
  // and an unintended status would withhold the rule.
  test("uncommenting the template's two lines yields an accepted status and evidence that stays in the pack", () => {
    const uncommented = read(TEMPLATE_PATH).replace(/^# (status|evidence):/gm, "$1:")
    const fm = frontmatter(uncommented)
    expect(fm.status).toBe("working-rule")
    expect(Array.isArray(fm.evidence)).toBe(true)

    const { out } = resolvePackHolding("first-rule.md", uncommented)
    expect(out.warnings).toEqual([])
    expect(out.roots[0].rules).toEqual([
      {
        file: "first-rule.md",
        status: "working-rule",
        evidence: fm.evidence,
        citation: "(pack: house-rules, first-rule.md, working rule)",
      },
    ])
    expect(out.roots[0].withheld).toBeUndefined()
  })

  test("the guides lead with the scaffold and no longer list a pack-authoring skill as unbuilt", () => {
    const packs = read("docs/guides/packs.md")
    const create = packs.slice(packs.indexOf("## Create your first pack"), packs.indexOf("## Pack layout"))
    expect(create).toContain("`/ce-setup pack:house-rules`")
    expect(packs.slice(packs.indexOf("## Not built"))).not.toMatch(/pack-authoring/)
    expect(read("docs/guides/ce-setup.md")).toContain("## Scaffold a Compound Pack")
  })
})
