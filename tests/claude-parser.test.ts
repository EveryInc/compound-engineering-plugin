import { afterAll, afterEach, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { convertClaudeToOpenCode } from "../src/converters/claude-to-opencode"
import { loadClaudePlugin } from "../src/parsers/claude"
import { filterSkillsByPlatform } from "../src/types/claude"
import { materializeClaudePluginFixture } from "./helpers/claude-plugin-fixture"

const compoundPluginRoot = path.join(import.meta.dir, "..")
const fixtureNames = [
  "sample-plugin",
  "mcp-file",
  "custom-paths",
  "invalid-command-path",
  "invalid-hooks-path",
  "invalid-mcp-path",
] as const
const fixtures = fixtureNames.map((name) =>
  materializeClaudePluginFixture(path.join(import.meta.dir, "fixtures", name)),
)
const [
  fixtureRoot,
  mcpFixtureRoot,
  customPathsRoot,
  invalidCommandPathRoot,
  invalidHooksPathRoot,
  invalidMcpPathRoot,
] = fixtures.map((fixture) => fixture.root)
const tempRoots: string[] = []

afterAll(() => {
  for (const fixture of fixtures) fixture.cleanup()
})

afterEach(async () => {
  for (const root of tempRoots.splice(0, tempRoots.length)) {
    await fs.rm(root, { recursive: true, force: true })
  }
})

async function makeMinimalPluginRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "claude-parser-agent-md-"))
  tempRoots.push(root)
  await fs.mkdir(path.join(root, ".claude-plugin"), { recursive: true })
  await fs.mkdir(path.join(root, "agents"), { recursive: true })
  await fs.writeFile(
    path.join(root, ".claude-plugin", "plugin.json"),
    JSON.stringify({ name: "test-plugin", version: "1.0.0" }, null, 2),
  )
  return root
}

describe("loadClaudePlugin", () => {
  test("repository tree exposes only the root Claude plugin manifest", async () => {
    const manifests: string[] = []
    const glob = new Bun.Glob("**/.claude-plugin/plugin.json")

    for await (const manifest of glob.scan({ cwd: compoundPluginRoot, dot: true, onlyFiles: true })) {
      manifests.push(manifest)
    }

    expect(manifests.sort()).toEqual([".claude-plugin/plugin.json"])
  })

  test("current compound-engineering plugin ships skills but no source commands or standalone agents", async () => {
    const plugin = await loadClaudePlugin(compoundPluginRoot)

    expect(plugin.commands).toHaveLength(0)
    expect(plugin.skills.length).toBeGreaterThan(0)
    expect(plugin.agents).toHaveLength(0)
  })

  test("loads manifest, agents, commands, skills, hooks", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)

    expect(plugin.manifest.name).toBe("compound-engineering")
    expect(plugin.agents.length).toBe(2)
    expect(plugin.commands.length).toBe(7)
    expect(plugin.skills.length).toBe(4)
    expect(plugin.hooks).toBeDefined()
    expect(plugin.mcpServers).toBeDefined()

    const researchAgent = plugin.agents.find((agent) => agent.name === "repo-research-analyst")
    expect(researchAgent?.capabilities).toEqual(["Capability A", "Capability B"])

    const reviewCommand = plugin.commands.find((command) => command.name === "workflows:review")
    expect(reviewCommand?.allowedTools).toEqual([
      "Read",
      "Write",
      "Edit",
      "Bash(ls:*)",
      "Bash(git:*)",
      "Grep",
      "Glob",
      "List",
      "Patch",
      "Task",
    ])

    const planReview = plugin.commands.find((command) => command.name === "plan_review")
    expect(planReview?.allowedTools).toEqual(["Read", "Edit"])

    const skillCommand = plugin.commands.find((command) => command.name === "create-agent-skill")
    expect(skillCommand?.allowedTools).toEqual(["Skill(create-agent-skills)"])

    const modelCommand = plugin.commands.find((command) => command.name === "workflows:work")
    expect(modelCommand?.allowedTools).toEqual(["WebFetch"])

    const patternCommand = plugin.commands.find((command) => command.name === "report-bug")
    expect(patternCommand?.allowedTools).toEqual(["Read(.env)", "Bash(git:*)"])

    const planCommand = plugin.commands.find((command) => command.name === "workflows:plan")
    expect(planCommand?.allowedTools).toEqual(["Question", "TodoWrite", "TodoRead"])

    expect(plugin.mcpServers?.context7?.url).toBe("https://mcp.context7.com/mcp")
  })

  test("parses disable-model-invocation from commands", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)

    const disabledCommand = plugin.commands.find((command) => command.name === "deploy-docs")
    expect(disabledCommand).toBeDefined()
    expect(disabledCommand?.disableModelInvocation).toBe(true)

    const normalCommand = plugin.commands.find((command) => command.name === "workflows:review")
    expect(normalCommand?.disableModelInvocation).toBeUndefined()
  })

  test("parses ce_platforms from skills", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)

    const claudeOnly = plugin.skills.find((skill) => skill.name === "claude-only-skill")
    expect(claudeOnly).toBeDefined()
    expect(claudeOnly?.ce_platforms).toEqual(["claude"])

    const normalSkill = plugin.skills.find((skill) => skill.name === "skill-one")
    expect(normalSkill?.ce_platforms).toBeUndefined()
  })

  test("filterSkillsByPlatform includes skills without platforms field", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)
    const codexSkills = filterSkillsByPlatform(plugin.skills, "codex")

    expect(codexSkills.find((s) => s.name === "skill-one")).toBeDefined()
    expect(codexSkills.find((s) => s.name === "disabled-skill")).toBeDefined()
    expect(codexSkills.find((s) => s.name === "claude-only-skill")).toBeUndefined()
  })

  test("filterSkillsByPlatform includes skills matching the platform", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)
    const claudeSkills = filterSkillsByPlatform(plugin.skills, "claude")

    expect(claudeSkills.find((s) => s.name === "skill-one")).toBeDefined()
    expect(claudeSkills.find((s) => s.name === "claude-only-skill")).toBeDefined()
  })

  test("parses disable-model-invocation from skills", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)

    const disabledSkill = plugin.skills.find((skill) => skill.name === "disabled-skill")
    expect(disabledSkill).toBeDefined()
    expect(disabledSkill?.disableModelInvocation).toBe(true)

    const normalSkill = plugin.skills.find((skill) => skill.name === "skill-one")
    expect(normalSkill?.disableModelInvocation).toBeUndefined()
  })

  test("parses user-invocable: false from skills", async () => {
    const plugin = await loadClaudePlugin(fixtureRoot)

    const agentOnlySkill = plugin.skills.find((skill) => skill.name === "agent-only-skill")
    expect(agentOnlySkill).toBeDefined()
    expect(agentOnlySkill?.userInvocable).toBe(false)

    const normalSkill = plugin.skills.find((skill) => skill.name === "skill-one")
    expect(normalSkill?.userInvocable).toBeUndefined()
  })

  test("loads MCP servers from .mcp.json when manifest is empty", async () => {
    const plugin = await loadClaudePlugin(mcpFixtureRoot)
    expect(plugin.mcpServers?.remote?.url).toBe("https://example.com/stream")
  })

  test.each(["inline", "file"])("merges %s manifest MCP servers into .mcp.json", async (form) => {
    const root = await makeMinimalPluginRoot()
    await fs.writeFile(
      path.join(root, ".mcp.json"),
      JSON.stringify({ mcpServers: { base: { url: "https://base.example" }, shared: { url: "https://old.example" } } }),
    )
    const declared = { extra: { url: "https://extra.example" }, shared: { url: "https://new.example" } }
    await fs.writeFile(path.join(root, "extra-mcp.json"), JSON.stringify({ mcpServers: declared }))
    await fs.writeFile(
      path.join(root, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "test-plugin", version: "1.0.0", mcpServers: form === "inline" ? declared : "./extra-mcp.json" }),
    )

    const plugin = await loadClaudePlugin(root)

    expect(plugin.mcpServers).toEqual({
      base: { url: "https://base.example" },
      extra: { url: "https://extra.example" },
      shared: { url: "https://new.example" },
    })
  })

  test.each(["distinct", "overlapping"])("combines %s default and custom component paths", async (layout) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "claude-parser-components-"))
    tempRoots.push(root)
    await fs.cp(customPathsRoot, root, { recursive: true })
    if (layout === "overlapping") {
      const manifestPath = path.join(root, ".claude-plugin", "plugin.json")
      const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"))
      manifest.agents = ["./custom-agents", "./agents"]
      manifest.commands = ["./custom-commands", "./commands"]
      manifest.skills = ["./custom-skills", "./skills", "./skills/default-skill"]
      await fs.writeFile(manifestPath, JSON.stringify(manifest))
    }
    const plugin = await loadClaudePlugin(root)
    const listsDefaults = layout === "overlapping"
    expect(plugin.agents.map((agent) => agent.name).sort()).toEqual(
      listsDefaults ? ["custom-agent", "default-agent"] : ["custom-agent"],
    )
    expect(plugin.commands.map((command) => command.name).sort()).toEqual(
      listsDefaults ? ["custom-command", "default-command"] : ["custom-command"],
    )
    expect(plugin.skills.map((skill) => skill.name).sort()).toEqual(["custom-skill", "default-skill"])
    expect(plugin.hooks?.hooks.PreToolUse?.[0]?.hooks[0]).toMatchObject({ command: "echo default" })
    expect(plugin.hooks?.hooks.PostToolUse?.[0]?.hooks[0]).toMatchObject({ command: "echo custom" })
  })

  async function writeManifestWithCustomFiles(fields: Record<string, unknown>): Promise<string> {
    const root = await makeMinimalPluginRoot()
    for (const file of ["agents/default-agent.md", "commands/task.md", "commands/other.md", "extra/task.md", "extra/reviewer.md"]) {
      await fs.mkdir(path.join(root, path.dirname(file)), { recursive: true })
      await fs.writeFile(path.join(root, file), `From ${file}.\n`)
    }
    await fs.writeFile(
      path.join(root, ".claude-plugin", "plugin.json"),
      JSON.stringify({ name: "test-plugin", version: "1.0.0", ...fields }),
    )
    return root
  }

  test("loads only the agents and commands a manifest names as files", async () => {
    const root = await writeManifestWithCustomFiles({
      agents: ["./extra/reviewer.md"],
      commands: ["./extra/task.md", "./commands/other.md"],
    })

    const plugin = await loadClaudePlugin(root)

    expect(plugin.agents.map((agent) => agent.name)).toEqual(["reviewer"])
    expect(plugin.commands.map((command) => [command.name, command.body])).toEqual([
      ["task", "From extra/task.md."],
      ["other", "From commands/other.md."],
    ])
  })

  test("a named command file and a default command of the same name give one OpenCode command", async () => {
    const root = await writeManifestWithCustomFiles({ commands: "./extra/task.md" })

    const bundle = convertClaudeToOpenCode(await loadClaudePlugin(root), {
      agentMode: "subagent",
      inferTemperature: false,
      permissions: "none",
    })

    expect(bundle.commandFiles.map((command) => command.name)).toEqual(["task"])
    expect(bundle.commandFiles[0]?.content).toContain("From extra/task.md.")
  })

  test.skipIf(process.platform === "win32")("follows a link to a named file only within the plugin root", async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "claude-parser-outside-"))
    tempRoots.push(outside)
    await fs.writeFile(path.join(outside, "outside.md"), "Outside.\n")
    const root = await writeManifestWithCustomFiles({ agents: ["./linked.md"] })
    await fs.symlink(path.join(root, "extra", "reviewer.md"), path.join(root, "linked.md"))

    expect((await loadClaudePlugin(root)).agents.map((agent) => agent.name)).toEqual(["linked"])

    await fs.rm(path.join(root, "linked.md"))
    await fs.symlink(path.join(outside, "outside.md"), path.join(root, "linked.md"))
    await expect(loadClaudePlugin(root)).rejects.toThrow(
      "Invalid agents path: ./linked.md. Paths must stay within the plugin root.",
    )
  })

  test.each([
    [{ agents: ["./extra/missing.md"] }, "Invalid agents path: ./extra/missing.md. Path not found."],
    [{ commands: "./missing-dir" }, "Invalid commands path: ./missing-dir. Path not found."],
    [{ hooks: "./missing-hooks.json" }, "Invalid hooks path: ./missing-hooks.json. Path not found."],
    [{ mcpServers: ["./missing-mcp.json"] }, "Invalid mcpServers path: ./missing-mcp.json. Path not found."],
    [{ skills: "./missing-skills" }, "Invalid skills path: ./missing-skills. Path not found."],
    [{ agents: ["./extra/notes.txt"] }, "Invalid agents path: ./extra/notes.txt. Files must be Markdown (.md)."],
  ])("rejects a listed component path that is missing or not Markdown: %o", async (fields, message) => {
    const root = await writeManifestWithCustomFiles(fields)
    await fs.writeFile(path.join(root, "extra", "notes.txt"), "Notes.\n")
    await expect(loadClaudePlugin(root)).rejects.toThrow(message)
  })

  test("rejects custom component paths that escape the plugin root", async () => {
    await expect(loadClaudePlugin(invalidCommandPathRoot)).rejects.toThrow(
      "Invalid commands path: ../outside-commands. Paths must stay within the plugin root.",
    )
  })

  test.each(["event map", "wrapped event map", "array of paths and event maps"])(
    "loads hooks the manifest declares inline as %s",
    async (form) => {
      const root = await makeMinimalPluginRoot()
      const inline = { PostToolUse: [{ matcher: "Write", hooks: [{ type: "command" as const, command: "echo inline" }] }] }
      const fromFile = { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command" as const, command: "echo file" }] }] }
      await fs.writeFile(path.join(root, "extra-hooks.json"), JSON.stringify({ hooks: fromFile }))
      const hooks = {
        "event map": inline,
        "wrapped event map": { hooks: inline },
        "array of paths and event maps": ["./extra-hooks.json", inline],
      }[form]
      await fs.writeFile(
        path.join(root, ".claude-plugin", "plugin.json"),
        JSON.stringify({ name: "test-plugin", version: "1.0.0", hooks }),
      )

      const plugin = await loadClaudePlugin(root)

      expect(plugin.hooks?.hooks).toEqual(Array.isArray(hooks) ? { ...fromFile, ...inline } : inline)
    },
  )

  test("rejects hook paths that escape the plugin root", async () => {
    await expect(loadClaudePlugin(invalidHooksPathRoot)).rejects.toThrow(
      "Invalid hooks path: ../outside-hooks.json. Paths must stay within the plugin root.",
    )
  })

  test("rejects MCP paths that escape the plugin root", async () => {
    await expect(loadClaudePlugin(invalidMcpPathRoot)).rejects.toThrow(
      "Invalid mcpServers path: ../outside-mcp.json. Paths must stay within the plugin root.",
    )
  })

  test("loads .agent.md files with explicit frontmatter names", async () => {
    const root = await makeMinimalPluginRoot()
    await fs.writeFile(
      path.join(root, "agents", "repo-research-analyst.agent.md"),
      `---
name: repo-research-analyst
description: Research helper
---

Research prompt.
`,
    )

    const plugin = await loadClaudePlugin(root)

    expect(plugin.agents).toHaveLength(1)
    expect(plugin.agents[0]?.name).toBe("repo-research-analyst")
    expect(plugin.agents[0]?.sourcePath.endsWith("repo-research-analyst.agent.md")).toBe(true)
  })

  test("falls back to the filename stem for .agent.md files without name frontmatter", async () => {
    const root = await makeMinimalPluginRoot()
    await fs.writeFile(
      path.join(root, "agents", "cleanup-specialist.agent.md"),
      `---
description: Cleanup helper
---

Cleanup prompt.
`,
    )

    const plugin = await loadClaudePlugin(root)

    expect(plugin.agents).toHaveLength(1)
    expect(plugin.agents[0]?.name).toBe("cleanup-specialist")
  })
})
