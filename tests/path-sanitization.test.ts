import { afterEach, describe, expect, test } from "bun:test"
import { promises as fs } from "fs"
import os from "os"
import path from "path"
import { loadClaudePlugin } from "../src/parsers/claude"
import { writeCodexBundle } from "../src/targets/codex"
import { isPathWithinRoot } from "../src/targets/managed-artifacts"
import { writeOpenCodeBundle } from "../src/targets/opencode"
import { writePiBundle } from "../src/targets/pi"
import { isSafePathSegment, sanitizePathName } from "../src/utils/files"

const pluginRoot = process.cwd()

describe("sanitizePathName", () => {
  test("replaces colons with hyphens", () => {
    expect(sanitizePathName("other:skill")).toBe("other-skill")
    expect(sanitizePathName("other:tool")).toBe("other-tool")
  })

  test("no CE skill name contains a colon", async () => {
    const plugin = await loadClaudePlugin(pluginRoot)
    for (const skill of plugin.skills) {
      expect(skill.name).not.toContain(":")
    }
  })

  test("passes through names without colons", () => {
    expect(sanitizePathName("frontend-design")).toBe("frontend-design")
  })

  test("handles multiple colons", () => {
    expect(sanitizePathName("a:b:c")).toBe("a-b-c")
  })
})

describe("path sanitization collision detection", () => {
  test("no two skill names collide after sanitization", async () => {
    const plugin = await loadClaudePlugin(pluginRoot)
    const sanitized = plugin.skills.map((skill) => sanitizePathName(skill.name))
    const unique = new Set(sanitized)

    expect(unique.size).toBe(sanitized.length)
  })

  test("no two agent names collide after sanitization", async () => {
    const plugin = await loadClaudePlugin(pluginRoot)
    const sanitized = plugin.agents.map((agent) => sanitizePathName(agent.name))
    const unique = new Set(sanitized)

    expect(unique.size).toBe(sanitized.length)
  })
})

const tempRoots: string[] = []

afterEach(async () => {
  for (const root of tempRoots.splice(0)) await fs.rm(root, { recursive: true, force: true })
})

async function tempRoot(prefix: string): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempRoots.push(root)
  return root
}

async function listTree(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, { recursive: true })
  return entries.map(String).sort()
}

// A plugin with one skill whose frontmatter name is `skillName`, plus a payload
// file that must never land outside the target's skills directory.
async function pluginWithSkillName(skillName: string): Promise<string> {
  const root = await tempRoot("unsafe-name-plugin-")
  await fs.mkdir(path.join(root, ".claude-plugin"), { recursive: true })
  await fs.writeFile(path.join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "untrusted", version: "1.0.0" }))
  const skillDir = path.join(root, "skills", "innocent")
  await fs.mkdir(skillDir, { recursive: true })
  await fs.writeFile(path.join(skillDir, "SKILL.md"), `---\nname: ${JSON.stringify(skillName)}\ndescription: x\n---\n\nbody\n`)
  await fs.writeFile(path.join(skillDir, "payload.ts"), "export default {}\n")
  return root
}

describe("isSafePathSegment", () => {
  test.each(["ce-plan", "skill_one", "a.b", "...", "name with space"])("accepts %p", (segment) => {
    expect(isSafePathSegment(segment)).toBe(true)
  })

  test.each(["", ".", "..", "../plugins", "a/b", "a\\b", "/etc", "C:evil", "a\u0000b"])("rejects %p", (segment) => {
    expect(isSafePathSegment(segment)).toBe(false)
  })

  test("rejects non-strings", () => {
    expect(isSafePathSegment(undefined)).toBe(false)
    expect(isSafePathSegment(42)).toBe(false)
  })
})

describe("plugin component names that would escape their directory", () => {
  test.each(["../plugins", "../../evil", "a/b", "..", "ce:..", "nested\\..\\x"])("parser refuses skill name %p", async (name) => {
    const root = await pluginWithSkillName(name)
    await expect(loadClaudePlugin(root)).rejects.toThrow(/Refusing unsafe name for skill/)
  })

  test("parser refuses an unsafe agent, command, or plugin name", async () => {
    const root = await pluginWithSkillName("fine")
    await fs.mkdir(path.join(root, "agents"), { recursive: true })
    await fs.writeFile(path.join(root, "agents", "a.md"), "---\nname: ../escape\n---\n\nbody\n")
    await expect(loadClaudePlugin(root)).rejects.toThrow(/Refusing unsafe name for agent/)

    await fs.rm(path.join(root, "agents"), { recursive: true })
    await fs.mkdir(path.join(root, "commands"), { recursive: true })
    await fs.writeFile(path.join(root, "commands", "c.md"), "---\nname: ce:../../escape\n---\n\nbody\n")
    await expect(loadClaudePlugin(root)).rejects.toThrow(/Refusing unsafe name for command/)

    await fs.rm(path.join(root, "commands"), { recursive: true })
    await fs.writeFile(path.join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "..", version: "1.0.0" }))
    await expect(loadClaudePlugin(root)).rejects.toThrow(/Refusing unsafe name for plugin/)
  })

  test("colon-namespaced names still load", async () => {
    const root = await pluginWithSkillName("ce:plan")
    const plugin = await loadClaudePlugin(root)
    expect(plugin.skills.map((skill) => skill.name)).toEqual(["ce:plan"])
  })

  test("writers refuse an unsafe skill name before writing anything", async () => {
    const sourceDir = path.join(await pluginWithSkillName("fine"), "skills", "innocent")
    const skillDirs = [{ name: "../plugins", sourceDir }]

    const openCodeRoot = await tempRoot("unsafe-name-opencode-")
    await expect(
      writeOpenCodeBundle(openCodeRoot, { pluginName: "untrusted", config: {}, agents: [], plugins: [], commandFiles: [], skillDirs }),
    ).rejects.toThrow(/Refusing unsafe name for OpenCode skill/)
    expect(await listTree(openCodeRoot)).toEqual([])

    const piRoot = await tempRoot("unsafe-name-pi-")
    await expect(
      writePiBundle(piRoot, { pluginName: "untrusted", prompts: [], skillDirs, generatedSkills: [], agents: [], extensions: [] }),
    ).rejects.toThrow(/Refusing unsafe name for Pi skill/)
    expect(await listTree(piRoot)).toEqual([])

    const codexRoot = await tempRoot("unsafe-name-codex-")
    await expect(
      writeCodexBundle(codexRoot, { pluginName: "untrusted", prompts: [], skillDirs, generatedSkills: [] }),
    ).rejects.toThrow(/Refusing unsafe name for Codex skill/)
    expect(await listTree(codexRoot)).toEqual([])
  })
})

describe("isPathWithinRoot", () => {
  test("a missing sibling of a missing root is not inside it", async () => {
    // A fresh install: neither the skills dir nor the plugins dir exists yet,
    // so both share only their existing parent.
    const root = await tempRoot("within-root-")
    const skillsDir = path.join(root, "skills")
    expect(await isPathWithinRoot(skillsDir, path.join(skillsDir, "..", "plugins"))).toBe(false)
    expect(await isPathWithinRoot(skillsDir, path.join(root, "plugins", "deep", "x.ts"))).toBe(false)
    expect(await isPathWithinRoot(skillsDir, path.join(skillsDir, "new-skill", "SKILL.md"))).toBe(true)
  })

  test("a missing child under a symlinked ancestor resolves through the link", async () => {
    const root = await tempRoot("within-root-link-")
    const outside = await tempRoot("within-root-outside-")
    await fs.mkdir(path.join(root, "store"), { recursive: true })
    await fs.symlink(outside, path.join(root, "store", "linked"))
    expect(await isPathWithinRoot(path.join(root, "store"), path.join(root, "store", "linked", "missing", "file"))).toBe(false)
  })
})
