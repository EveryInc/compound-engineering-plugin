import { describe, expect, test } from "bun:test"
import fs from "fs"
import path from "path"

const REPO_ROOT = path.join(__dirname, "..")

function isBundledPython(relPath: string): boolean {
  if (relPath.endsWith(".py")) return true
  const base = relPath.split("/").pop() || ""
  if (base.includes(".")) return false
  const firstLine = fs.readFileSync(path.join(REPO_ROOT, relPath), "latin1").split("\n", 1)[0]
  return /^#!.*\bpython[0-9.]*\b/.test(firstLine)
}

// Skills run bundled scripts with whatever `python3` is first on PATH, which on
// stock macOS is Apple's Python 3.9. A `X | None` annotation in a signature is
// evaluated at definition time and raises TypeError there before Python 3.10,
// so the script dies on import. `from __future__ import annotations` defers it.
describe("bundled python scripts run on Python 3.9", () => {
  test("every script using an `| None` union defers annotation evaluation", () => {
    const proc = Bun.spawnSync(["git", "ls-files", "--", "skills"], { cwd: REPO_ROOT })
    expect(proc.exitCode).toBe(0)
    const scripts = proc.stdout.toString().split("\n").filter(Boolean).filter(isBundledPython)
    expect(scripts.length).toBeGreaterThan(10)

    const offenders = scripts.filter((rel) => {
      const source = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8")
      return /\|\s*None\b|\bNone\s*\|/.test(source) && !/^from __future__ import annotations$/m.test(source)
    })
    expect(offenders).toEqual([])
  })
})
