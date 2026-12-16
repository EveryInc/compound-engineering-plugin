import { readdirSync, readFileSync, statSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"
import { load } from "js-yaml"
import { formatFrontmatter, parseFrontmatter } from "../src/utils/frontmatter"

describe("frontmatter", () => {
  test("parseFrontmatter returns body when no frontmatter", () => {
    const raw = "Hello\nWorld"
    const result = parseFrontmatter(raw)
    expect(result.data).toEqual({})
    expect(result.body).toBe(raw)
  })

  test("formatFrontmatter round trips", () => {
    const body = "Body text"
    const formatted = formatFrontmatter({ name: "agent", description: "Test" }, body)
    const parsed = parseFrontmatter(formatted)
    expect(parsed.data.name).toBe("agent")
    expect(parsed.data.description).toBe("Test")
    expect(parsed.body.trim()).toBe(body)
  })

  test("formatFrontmatter quotes reserved scalar strings so they keep their type", () => {
    // Emitted bare, each of these reparses as null/bool/number/date. See #613
    // for the array-item sibling of the same YAML-safety class.
    const reserved = ["null", "true", "false", "123", "1.5", "~", "0x1A", "2026-07-21", ""]
    for (const value of reserved) {
      const parsed = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(parsed.data.description, `"${value}" changed type on round-trip`).toBe(value)
    }
  })

  test("formatFrontmatter leaves strings YAML reads back as themselves unquoted", () => {
    const formatted = formatFrontmatter({ description: "yes", name: "off" }, "body")
    expect(formatted).toContain("description: yes")
    expect(formatted).toContain("name: off")
  })

  test("formatFrontmatter round trips strings with YAML comment markers", () => {
    const values = [
      "Use #1 tool for debugging",
      "#leading hash",
      "tab\t#comment",
    ]
    for (const value of values) {
      const parsed = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(parsed.data.description, `${JSON.stringify(value)} corrupted on round-trip`).toBe(value)
    }
  })

  test("formatFrontmatter round trips strings with leading or trailing whitespace", () => {
    const values = [
      " leading space",
      "trailing space ",
      "   ",
      "\tleading tab",
      "trailing tab\t",
    ]
    for (const value of values) {
      const parsed = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(parsed.data.description, `${JSON.stringify(value)} corrupted on round-trip`).toBe(value)
    }
  })

  test("formatFrontmatter round trips strings with leading or embedded quotes", () => {
    const values = [
      '"quoted" and more',
      "'single' and more",
      '"quoted"',
      "'single'",
    ]
    for (const value of values) {
      const parsed = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(parsed.data.description, `${JSON.stringify(value)} corrupted on round-trip`).toBe(value)
    }
  })

  test("formatFrontmatter round trips strings starting with YAML indicator tokens", () => {
    const values = [
      "> greater than",
      "| pipe",
      "*star",
      "&anchor",
      "&anchor text",
      "!tag",
      "!!str foo",
      "@handle",
      "`backtick",
      "%directive",
      "- dash",
      "? query",
      ",comma",
    ]
    for (const value of values) {
      const parsed = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(parsed.data.description, `${JSON.stringify(value)} corrupted on round-trip`).toBe(value)
    }
  })

  test("formatFrontmatter round trips YAML arrays with tricky strings and empty arrays", () => {
    const trickyItems = [
      "Use #1 tool for debugging",
      "#leading hash",
      " leading space",
      "trailing space ",
      '"quoted" and more',
      "'single' and more",
      "> greater than",
      "| pipe",
      "*star",
      "&anchor text",
      "!tag",
      "@handle",
      "- dash",
      "? query",
      "null",
      "123",
      "",
      "plain item",
    ]
    const parsed = parseFrontmatter(formatFrontmatter({ items: trickyItems, empty: [] }, "body"))
    expect(parsed.data.items).toEqual(trickyItems)
    expect(parsed.data.empty).toEqual([])
  })

  test("formatFrontmatter round trips multiline strings in scalars and arrays", () => {
    const cases = [
      "line 1\nline 2",
      "line 1\nline 2\n",
      "line 1\nline 2\n\n",
      "\n",
      "  indented\nline 2",
      "before\n---\nafter",
      "line 1\r\nline 2",
    ]
    for (const value of cases) {
      const soloScalar = parseFrontmatter(formatFrontmatter({ description: value }, "body"))
      expect(soloScalar.data.description, `solo scalar ${JSON.stringify(value)} corrupted`).toBe(value)
      expect(soloScalar.body.trim()).toBe("body")

      const scalarParsed = parseFrontmatter(
        formatFrontmatter({ description: value, after: "ok" }, "body"),
      )
      expect(scalarParsed.data.description, `scalar ${JSON.stringify(value)} corrupted`).toBe(value)
      expect(scalarParsed.data.after).toBe("ok")
      expect(scalarParsed.body.trim()).toBe("body")

      const soloArray = parseFrontmatter(formatFrontmatter({ items: [value] }, "body"))
      expect(soloArray.data.items, `solo array ${JSON.stringify(value)} corrupted`).toEqual([value])
      expect(soloArray.body.trim()).toBe("body")

      const arrayParsed = parseFrontmatter(
        formatFrontmatter({ items: [value, "plain"], after: "ok" }, "body"),
      )
      expect(arrayParsed.data.items, `array ${JSON.stringify(value)} corrupted`).toEqual([value, "plain"])
      expect(arrayParsed.data.after).toBe("ok")
      expect(arrayParsed.body.trim()).toBe("body")
    }
  })

})

/**
 * Collect all markdown files with YAML frontmatter from a plugin directory.
 * Returns [relativePath, yamlText] pairs for each file with a frontmatter block.
 */
function collectFrontmatterFiles(pluginRoot: string): [string, string][] {
  const results: [string, string][] = []

  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if ([
          "node_modules",
          ".git",
          "docs",
          "src",
          "tests",
          "scripts",
          ".github",
          ".claude",
          ".codex",
          ".cursor",
          ".windsurf",
          ".agents",
          ".opencode",
          ".pi",
        ].includes(entry.name)) continue
        walk(full)
        continue
      }
      if (!entry.name.endsWith(".md")) continue
      const raw = readFileSync(full, "utf8")
      const lines = raw.split(/\r?\n/)
      if (lines[0]?.trim() !== "---") continue
      let end = -1
      for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() === "---") { end = i; break }
      }
      if (end === -1) continue
      const yaml = lines.slice(1, end).join("\n")
      const rel = path.relative(pluginRoot, full)
      results.push([rel, yaml])
    }
  }

  walk(pluginRoot)
  return results
}

describe("frontmatter YAML validity", () => {
  const MAX_SKILL_DESCRIPTION_LENGTH = 1024
  const pluginRoots = [
    ".",
  ]

  for (const pluginRoot of pluginRoots) {
    const root = path.join(process.cwd(), pluginRoot)
    try { statSync(root) } catch { continue }
    const files = collectFrontmatterFiles(root)

    for (const [rel, yaml] of files) {
      test(`${pluginRoot}/${rel} has valid strict YAML frontmatter`, () => {
        expect(() => load(yaml)).not.toThrow()
      })

      test(`${pluginRoot}/${rel} description has no unwrapped angle-bracket tokens`, () => {
        const parsed = load(yaml) as Record<string, unknown> | null
        const description = parsed && typeof parsed.description === "string" ? parsed.description : ""
        // Strip backtick-delimited spans; what remains must not contain a bare <tag>.
        // Cowork's plugin validator parses descriptions as HTML and rejects
        // unknown tags with a silent "Plugin validation failed" banner. See issue #602.
        const stripped = description.replace(/`[^`]*`/g, "")
        const bareTag = stripped.match(/<[A-Za-z][\w-]*>/)
        expect(bareTag, `Backtick-wrap or rephrase: ${bareTag?.[0] ?? ""}`).toBeNull()
      })

      if (/^skills\/[^/]+\/SKILL\.md$/.test(rel)) {
        test(`${pluginRoot}/${rel} skill description fits 1024-char harness limit`, () => {
          const parsed = load(yaml) as Record<string, unknown> | null
          const description = parsed && typeof parsed.description === "string" ? parsed.description : ""
          expect(
            [...description].length,
            `Shorten description to ${MAX_SKILL_DESCRIPTION_LENGTH} chars or less`,
          ).toBeLessThanOrEqual(MAX_SKILL_DESCRIPTION_LENGTH)
        })

        // Pi rejects skill names that don't match the parent directory or contain
        // characters outside [a-z0-9-]. Upgrading from a pre-v3 install with
        // `name: ce:brainstorm` frontmatter in a renamed `ce-brainstorm` directory
        // triggered issue #449. Catch any reintroduction at the source.
        test(`${pluginRoot}/${rel} skill frontmatter name matches directory and uses valid characters`, () => {
          const parsed = load(yaml) as Record<string, unknown> | null
          const name = parsed && typeof parsed.name === "string" ? parsed.name : ""
          const dirName = path.basename(path.dirname(rel))
          expect(name, `frontmatter name must be present`).not.toBe("")
          expect(name, `frontmatter name "${name}" must match parent directory "${dirName}"`).toBe(dirName)
          expect(name, `frontmatter name "${name}" must be lowercase a-z, 0-9, and hyphens`).toMatch(/^[a-z0-9-]+$/)
        })

        // All compound-engineering skills (and agents) must use the `ce-` prefix
        // so they are unambiguously identifiable as compound-engineering
        // components. See AGENTS.md "Naming
        // Convention". A small allowlist preserves three pre-existing skills
        // that predate the rule, plus `wtf`, whose invocation is the name a
        // confused user types, and `afg`, the scheduled form of `lfg`. No other entries should be added.
        if (pluginRoot === ".") {
          const SKILL_PREFIX_ALLOWLIST = new Set([
            "every-style-editor",
            "file-todos",
            "lfg",
            "afg",
            "wtf",
          ])
          test(`${pluginRoot}/${rel} skill name uses ce- prefix`, () => {
            const dirName = path.basename(path.dirname(rel))
            if (SKILL_PREFIX_ALLOWLIST.has(dirName)) return
            expect(
              dirName.startsWith("ce-"),
              `Skill "${dirName}" must use the ce- prefix. ` +
                `If this is a legacy skill that predates the rule, add it to ` +
                `SKILL_PREFIX_ALLOWLIST in tests/frontmatter.test.ts.`,
            ).toBe(true)
          })
        }
      }

      if (
        pluginRoot === "." &&
        /^agents\/[^/]+\.md$/.test(rel)
      ) {
        test(`${pluginRoot}/${rel} agent name uses ce- prefix`, () => {
          const fileName = path.basename(rel, ".md")
          expect(
            fileName.startsWith("ce-"),
            `Agent "${fileName}" must use the ce- prefix.`,
          ).toBe(true)
        })

        // Pure document-reasoning reviewers operate on document text already
        // passed in their prompt and do not look at the codebase. Granting
        // Bash invites the model -- especially on weaker models like haiku --
        // to externalize state via temp-file scratchpads, which can hang
        // indefinitely on platforms whose bash tool blocks on heredocs (see
        // issue #832 for the OpenCode coherence-reviewer stall).
        const NO_BASH_AGENTS = new Set([
          "ce-coherence-reviewer",
        ])
        const agentName = path.basename(rel, ".md")
        if (NO_BASH_AGENTS.has(agentName)) {
          test(`${pluginRoot}/${rel} pure document reviewer must not allow Bash`, () => {
            const parsed = load(yaml) as Record<string, unknown> | null
            const tools = parsed && typeof parsed.tools === "string" ? parsed.tools : ""
            const toolList = tools.split(",").map((s) => s.trim())
            expect(
              toolList.includes("Bash"),
              `Agent "${agentName}" reviews documents from prompt context only and does ` +
                `not need shell access. Remove Bash from the tools allowlist (see issue #832).`,
            ).toBe(false)
          })
        }
      }
    }
  }
})
