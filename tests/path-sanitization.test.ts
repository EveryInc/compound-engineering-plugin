import { afterEach, describe, expect, test } from "bun:test"
import { promises as fs } from "fs"
import os from "os"
import path from "path"
import { sanitizePathName } from "../src/utils/files"
import { isPathWithinRoot, moveLegacyArtifactToBackup } from "../src/utils/legacy-backup"

describe("sanitizePathName", () => {
  test("handles multiple colons", () => {
    expect(sanitizePathName("a:b:c")).toBe("a-b-c")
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

describe("isPathWithinRoot", () => {
  test("a missing sibling of a missing root is not inside it", async () => {
    // Neither the skills dir nor the plugins dir exists yet, so both share
    // only their existing parent.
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

describe("moveLegacyArtifactToBackup", () => {
  async function seededTarget() {
    const target = await tempRoot("legacy-backup-")
    const store = path.join(target, "skills")
    const managed = path.join(target, "compound-engineering")
    await fs.mkdir(store, { recursive: true })
    return { store, managed }
  }

  test("moves a plain legacy artifact into legacy-backup", async () => {
    const { store, managed } = await seededTarget()
    await fs.mkdir(path.join(store, "old-skill"))
    await moveLegacyArtifactToBackup(managed, "skills", store, "old-skill", "skill")
    expect(await fs.readdir(store)).toEqual([])
    expect(await fs.readdir(path.join(managed, "legacy-backup"))).toHaveLength(1)
  })

  test("leaves a symlinked artifact, which is a user's override, in place", async () => {
    const { store, managed } = await seededTarget()
    const fork = await tempRoot("legacy-backup-fork-")
    await fs.symlink(fork, path.join(store, "old-skill"))
    await moveLegacyArtifactToBackup(managed, "skills", store, "old-skill", "skill")
    expect((await fs.lstat(path.join(store, "old-skill"))).isSymbolicLink()).toBe(true)
    expect(await fs.readdir(managed).catch(() => [])).toEqual([])
  })

  test("leaves an artifact reached through a symlinked store directory in place", async () => {
    const target = await tempRoot("legacy-backup-")
    const fork = await tempRoot("legacy-backup-fork-")
    const managed = path.join(target, "compound-engineering")
    await fs.mkdir(path.join(fork, "old-skill"))
    await fs.symlink(fork, path.join(target, "skills"))
    await moveLegacyArtifactToBackup(managed, "skills", path.join(target, "skills"), "old-skill", "skill")
    expect(await fs.readdir(fork)).toEqual(["old-skill"])
    expect(await fs.readdir(managed).catch(() => [])).toEqual([])
  })
})
