import { existsSync, readdirSync, readFileSync, statSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

const PLUGIN_ROOT = process.cwd()
const SKILLS_DIR = path.join(PLUGIN_ROOT, "skills")
const PREFIX = "ce-"
const REF = `AGENTS.md "Naming Convention"`

function collectMarkdownFiles(root: string): string[] {
  if (!existsSync(root)) return []
  const files: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectMarkdownFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(fullPath)
    }
  }
  return files
}

describe("compound-engineering local prompt assets", () => {
  const promptFiles = collectMarkdownFiles(SKILLS_DIR).filter((file) => {
    const normalized = file.split(path.sep).join("/")
    return normalized.includes("/references/agents/") || normalized.includes("/references/personas/")
  })

  for (const filePath of promptFiles) {
    const relPath = path.relative(PLUGIN_ROOT, filePath)

    test(`prompt asset "${relPath}" is unprefixed`, () => {
      expect(
        path.basename(filePath).startsWith(PREFIX),
        `Skill-local prompt assets are internal and should not use the public "${PREFIX}" prefix — see ${REF}`,
      ).toBe(false)
    })

    test(`prompt asset "${relPath}" has no YAML frontmatter`, () => {
      expect(statSync(filePath).isFile()).toBe(true)
      const body = readFileSync(filePath, "utf8")
      expect(body.startsWith("---\n")).toBe(false)
    })
  }
})

describe("compound-engineering agentless dispatch prose", () => {
  const skillMarkdownFiles = collectMarkdownFiles(SKILLS_DIR)

  for (const filePath of skillMarkdownFiles) {
    const relPath = path.relative(PLUGIN_ROOT, filePath)

    test(`skill prose "${relPath}" does not instruct typed-agent dispatch`, () => {
      const body = readFileSync(filePath, "utf8")

      expect(body).not.toMatch(/subagent_type\s*:/)
    })
  }
})
