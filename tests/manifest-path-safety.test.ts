import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { readCodexInstallManifest } from "../src/utils/codex-legacy-install"
import { isSafeManagedPath } from "../src/utils/files"

describe("isSafeManagedPath", () => {
  const root = "/tmp/managed-root"

  test("accepts simple relative names", () => {
    expect(isSafeManagedPath(root, "skill-name")).toBe(true)
    expect(isSafeManagedPath(root, "foo.md")).toBe(true)
    expect(isSafeManagedPath(root, "foo/bar")).toBe(true)
    expect(isSafeManagedPath(root, "foo/bar/baz.toml")).toBe(true)
  })

  test("rejects non-string values", () => {
    expect(isSafeManagedPath(root, undefined as unknown)).toBe(false)
    expect(isSafeManagedPath(root, null as unknown)).toBe(false)
    expect(isSafeManagedPath(root, 42 as unknown)).toBe(false)
    expect(isSafeManagedPath(root, {} as unknown)).toBe(false)
  })

  test("rejects empty strings", () => {
    expect(isSafeManagedPath(root, "")).toBe(false)
  })

  test("rejects absolute POSIX paths", () => {
    expect(isSafeManagedPath(root, "/etc/passwd")).toBe(false)
    expect(isSafeManagedPath(root, "/tmp/anything")).toBe(false)
  })

  test("rejects path traversal segments", () => {
    expect(isSafeManagedPath(root, "..")).toBe(false)
    expect(isSafeManagedPath(root, "../escape")).toBe(false)
    expect(isSafeManagedPath(root, "../../../etc/passwd")).toBe(false)
    expect(isSafeManagedPath(root, "foo/../bar")).toBe(false)
    expect(isSafeManagedPath(root, "foo/../../escape")).toBe(false)
  })

  test("rejects windows-style absolute paths", () => {
    // path.isAbsolute recognizes drive letters on win32 only; on posix
    // the backslash form is treated as a literal filename, but the
    // traversal split catches mixed separators.
    expect(isSafeManagedPath(root, "..\\escape")).toBe(false)
    expect(isSafeManagedPath(root, "foo\\..\\..\\escape")).toBe(false)
  })
})

describe("readCodexInstallManifest filters unsafe entries", () => {
  let tempRoot: string

  beforeEach(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "codex-manifest-"))
  })

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true })
  })

  test("drops traversal/absolute entries from skills, prompts, agents", async () => {
    const codexRoot = path.join(tempRoot, ".codex")
    const pluginDir = path.join(codexRoot, "compound-engineering")
    await fs.mkdir(pluginDir, { recursive: true })
    const manifest = {
      version: 1,
      pluginName: "compound-engineering",
      skills: ["safe-skill", "../../../etc/passwd", "/etc/passwd"],
      prompts: ["ok.md", "../../evil.md", "foo/../../escape.md"],
      agents: ["safe-agent.toml", "/tmp/abs.toml", "../escape.toml"],
    }
    await fs.writeFile(path.join(pluginDir, "install-manifest.json"), JSON.stringify(manifest))

    const result = await readCodexInstallManifest(codexRoot, "compound-engineering")
    expect(result).not.toBeNull()
    expect(result!.skills).toEqual(["safe-skill"])
    expect(result!.prompts).toEqual(["ok.md"])
    expect(result!.agents).toEqual(["safe-agent.toml"])
  })

  test("keeps all entries when all are safe", async () => {
    const codexRoot = path.join(tempRoot, ".codex")
    const pluginDir = path.join(codexRoot, "compound-engineering")
    await fs.mkdir(pluginDir, { recursive: true })
    const manifest = {
      version: 1,
      pluginName: "compound-engineering",
      skills: ["a", "b", "c"],
      prompts: ["p.md"],
      agents: ["agent.toml"],
    }
    await fs.writeFile(path.join(pluginDir, "install-manifest.json"), JSON.stringify(manifest))

    const result = await readCodexInstallManifest(codexRoot, "compound-engineering")
    expect(result).not.toBeNull()
    expect(result!.skills).toEqual(["a", "b", "c"])
    expect(result!.prompts).toEqual(["p.md"])
    expect(result!.agents).toEqual(["agent.toml"])
  })
})
