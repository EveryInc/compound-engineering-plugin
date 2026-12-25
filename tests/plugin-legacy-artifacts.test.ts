import { afterEach, describe, expect, test } from "bun:test"
import { promises as fs } from "fs"
import os from "os"
import path from "path"
import { loadCurrentPluginSkills } from "../src/commands/cleanup"
import {
  getLegacyCodexArtifacts,
  getLegacyKiroArtifacts,
  getLegacyOpenCodeArtifacts,
  getLegacyPiArtifacts,
  getLegacyWindsurfArtifacts,
  normalizeLegacyName,
} from "../src/data/plugin-legacy-artifacts"

const repoRoot = path.join(import.meta.dir, "..")

describe("plugin legacy artifacts", () => {
  test("Codex legacy detection is restricted to the explicit historical allow-list", () => {
    const artifacts = getLegacyCodexArtifacts("compound-engineering")

    // Historical CE skills (renamed/removed since) are detected. These are
    // explicitly enumerated in EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN.
    expect(artifacts.skills).toContain("ce-plan")
    expect(artifacts.skills).toContain("ce:plan")
    expect(artifacts.skills).toContain("ce:plan-beta")
    expect(artifacts.skills).toContain("ce-review")
    expect(artifacts.skills).toContain("ce:review-beta")
    expect(artifacts.skills).toContain("ce-document-review")
    expect(artifacts.skills).toContain("demo-reel")
    expect(artifacts.skills).toContain("ce:polish-beta")
    expect(artifacts.skills).toContain("ce:release-notes")
    expect(artifacts.skills).toContain("ce-update")
    expect(artifacts.skills).toContain("creating-agent-skills")
    expect(artifacts.skills).toContain("repo-research-analyst")
    expect(artifacts.skills).toContain("bug-reproduction-validator")
    expect(artifacts.skills).toContain("report-bug")
    expect(artifacts.skills).toContain("reproduce-bug")
    expect(artifacts.skills).toContain("resolve_pr_parallel")
    expect(artifacts.skills).toContain("ce-demo-reel")
    expect(artifacts.skills).toContain("ce-agent-native-architecture")
    // Removed standalone CE agent names are intentionally swept now that the
    // plugin ships those behaviors as skill-local prompt assets.
    expect(artifacts.skills).toContain("ce-repo-research-analyst")
    expect(artifacts.skills).toContain("ce-learnings-researcher")
    expect(artifacts.agents).toContain("ce-repo-research-analyst.toml")
    expect(artifacts.agents).toContain("ce-learnings-researcher.toml")

    expect(artifacts.prompts).toContain("codify.md")
    expect(artifacts.prompts).toContain("compound-plan.md")
    expect(artifacts.prompts).toContain("plan.md")
    expect(artifacts.prompts).toContain("report-bug.md")
    expect(artifacts.prompts).toContain("workflows-review.md")
    expect(artifacts.prompts).toContain("technical_review.md")

    // ce-work-beta is fully retired: both its skill dir and its Codex
    // slash-prompt wrapper (~/.codex/prompts/ce-work-beta.md) must be
    // enumerated so flat installs without a manifest still sweep them.
    expect(artifacts.skills).toContain("ce-work-beta")
    expect(artifacts.prompts).toContain("ce-work-beta.md")
    for (const name of ["ce-compound-refresh", "ce-promote", "ce-test-xcode"]) expect(artifacts.skills).toContain(name)
  })

  test("Codex legacy detection ignores current skills not in the historical allow-list", async () => {
    // ce-debug ships today and was never on the historical flat-path
    // allow-list. A user could plausibly have an unrelated skill at
    // ~/.codex/skills/ce-debug/, and cleanup must not touch it.
    const plugin = await loadCurrentPluginSkills(repoRoot)
    expect(plugin.skills).toContain("ce-debug")

    const artifacts = getLegacyCodexArtifacts(plugin.pluginName)

    expect(artifacts.skills).not.toContain("ce-debug")
  })

  test("Codex legacy detection returns nothing for plugins without an allow-list", () => {
    const artifacts = getLegacyCodexArtifacts("some-third-party-plugin")

    expect(artifacts.skills).toEqual([])
    expect(artifacts.prompts).toEqual([])
    expect(artifacts.agents).toEqual([])
  })

  test("includes current and historical CE artifacts for Pi cleanup", async () => {
    const artifacts = getLegacyPiArtifacts(await loadCurrentPluginSkills(repoRoot))

    expect(artifacts.skills).toContain("bug-reproduction-validator")
    expect(artifacts.skills).toContain("creating-agent-skills")
    expect(artifacts.skills).toContain("repo-research-analyst")
    expect(artifacts.skills).toContain("reproduce-bug")
    expect(artifacts.skills).toContain("resolve_pr_parallel")
    expect(artifacts.skills).not.toContain("ce:plan")
    expect(artifacts.skills).not.toContain("ce-plan")
    expect(artifacts.agents).toContain("repo-research-analyst.md")
    expect(artifacts.agents).toContain("ce-repo-research-analyst.md")

    expect(artifacts.prompts).toContain("codify.md")
    expect(artifacts.prompts).toContain("compound-plan.md")
    expect(artifacts.prompts).toContain("plan.md")
    expect(artifacts.prompts).toContain("report-bug.md")
    expect(artifacts.prompts).toContain("workflows-review.md")
    expect(artifacts.prompts).toContain("technical_review.md")
  })

  test("includes historical CE artifacts for Kiro cleanup", async () => {
    const artifacts = getLegacyKiroArtifacts(await loadCurrentPluginSkills(repoRoot))

    expect(artifacts.skills).toContain("reproduce-bug")
    expect(artifacts.skills).toContain("repo-research-analyst")
    expect(artifacts.skills).toContain("creating-agent-skills")
    expect(artifacts.skills).toContain("compound-plan")
    expect(artifacts.skills).toContain("plan")
    expect(artifacts.skills).toContain("resolve_pr_parallel")
    expect(artifacts.skills).not.toContain("ce-plan")

    expect(artifacts.agents).toContain("repo-research-analyst")
    expect(artifacts.agents).toContain("ce-repo-research-analyst")
  })

  test("OpenCode keeps the flat skill and command stub of a skill that still ships", () => {
    // The retired OpenCode installer wrote `skills/<name>/` for every current
    // skill and a `commands/<name>.md` stub for each one a user may invoke.
    // `lfg` is on the historical command list and ships as a skill today.
    const current = { pluginName: "compound-engineering", skills: ["lfg"], userInvocableSkills: ["lfg"] }

    const shipping = getLegacyOpenCodeArtifacts(current)
    expect(shipping.commands).not.toContain("lfg.md")
    expect(shipping.commands).toContain("codify.md")

    // A skill that opts out of user invocation never had a stub to protect.
    const optedOut = getLegacyOpenCodeArtifacts({ ...current, userInvocableSkills: [] })
    expect(optedOut.commands).toContain("lfg.md")

    // Once a skill stops shipping, its historical names are stale again.
    const retired = getLegacyOpenCodeArtifacts({ ...current, skills: [], userInvocableSkills: [] })
    expect(retired.commands).toContain("lfg.md")
    expect(retired.skills).toContain("ce-plan")
    expect(getLegacyOpenCodeArtifacts({ ...current, skills: ["ce-plan"] }).skills).not.toContain("ce-plan")
  })

  test("includes only historical CE artifacts for deprecated Windsurf cleanup", () => {
    const artifacts = getLegacyWindsurfArtifacts("compound-engineering")

    expect(artifacts.skills).toContain("ce-review")
    expect(artifacts.skills).toContain("creating-agent-skills")
    expect(artifacts.skills).toContain("reproduce-bug")
    expect(artifacts.skills).toContain("resolve_pr_parallel")
    expect(artifacts.skills).toContain("repo-research-analyst")

    expect(artifacts.workflows).toContain("codify.md")
    expect(artifacts.workflows).toContain("compound-plan.md")
    expect(artifacts.workflows).toContain("plan.md")
    expect(artifacts.workflows).toContain("workflows-plan.md")
    expect(artifacts.workflows).toContain("ce-plan.md")
    expect(artifacts.workflows).toContain("technical_review.md")

    // Names of skills that ship today but are NOT on the historical
    // allow-list must never be cleanup candidates, so user-authored files at
    // those paths survive `cleanup --target windsurf`.
    expect(artifacts.skills).not.toContain("ce-debug")
  })
})

describe("normalizeLegacyName", () => {
  const cases = [
    { input: "Security Reviewer", expected: "security-reviewer" },
    { input: "  spaces  ", expected: "spaces" },
    { input: "foo/bar", expected: "foo-bar" },
    { input: "foo\\bar", expected: "foo-bar" },
    { input: "foo:bar", expected: "foo-bar" },
    { input: "foo bar", expected: "foo-bar" },
    { input: "foo\nbar", expected: "foo-bar" },
    { input: "a---b", expected: "a-b" },
    { input: "-leading-", expected: "leading" },
    { input: "", expected: "item" },
    { input: "   ", expected: "item" },
    { input: "!!!", expected: "item" },
    { input: "UPPER_CASE", expected: "upper_case" },
    { input: "foo.bar", expected: "foo-bar" },
    { input: "foo@bar", expected: "foo-bar" },
    { input: "éè", expected: "item" },
    { input: "aéb", expected: "a-b" },
    { input: " workflows:plan ", expected: "workflows-plan" },
  ]

  for (const { input, expected } of cases) {
    test(`normalizes ${JSON.stringify(input)} to ${JSON.stringify(expected)}`, () => {
      expect(normalizeLegacyName(input)).toBe(expected)
    })
  }
})

describe("loadCurrentPluginSkills", () => {
  const tempRoots: string[] = []

  afterEach(async () => {
    for (const root of tempRoots.splice(0)) await fs.rm(root, { recursive: true, force: true })
  })

  async function pluginCheckout(name: string): Promise<string> {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "cleanup-plugin-"))
    tempRoots.push(root)
    await fs.mkdir(path.join(root, ".claude-plugin"), { recursive: true })
    await fs.writeFile(path.join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name, version: "1.0.0" }))
    return root
  }

  async function writeSkill(root: string, dir: string, frontmatter: string): Promise<void> {
    await fs.mkdir(path.join(root, "skills", dir), { recursive: true })
    await fs.writeFile(path.join(root, "skills", dir, "SKILL.md"), `---\n${frontmatter}\n---\n\nbody\n`)
  }

  test("reads each skill's name and whether a user may invoke it", async () => {
    const root = await pluginCheckout("compound-engineering")
    await writeSkill(root, "named", "name: ce-named\ndescription: x")
    await writeSkill(root, "unnamed", "description: x")
    await writeSkill(root, "hidden", "name: ce-hidden\ndescription: x\nuser-invocable: false")

    const plugin = await loadCurrentPluginSkills(root)

    expect(plugin.pluginName).toBe("compound-engineering")
    expect([...plugin.skills].sort()).toEqual(["ce-hidden", "ce-named", "unnamed"])
    expect([...plugin.userInvocableSkills].sort()).toEqual(["ce-named", "unnamed"])
  })

  test("matches the skill directories this repository ships", async () => {
    const shipped = (await fs.readdir(path.join(repoRoot, "skills"), { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)

    const plugin = await loadCurrentPluginSkills(repoRoot)

    expect([...plugin.skills].sort()).toEqual(shipped.sort())
  })

  test("refuses another plugin", async () => {
    const root = await pluginCheckout("some-third-party-plugin")
    await expect(loadCurrentPluginSkills(root)).rejects.toThrow("supports only the compound-engineering plugin")
  })

  test.each(["agents", "commands"])("refuses a checkout that still ships %s", async (dir) => {
    // Their names would otherwise read as stale and be swept, where the
    // converters used to treat them as current.
    const root = await pluginCheckout("compound-engineering")
    await fs.mkdir(path.join(root, dir), { recursive: true })
    await expect(loadCurrentPluginSkills(root)).rejects.toThrow("still ships agents or commands")
  })
})
