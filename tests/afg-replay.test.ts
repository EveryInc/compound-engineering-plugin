import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { cleanupReplays, replay } from "./helpers/afg-replay"

let roots: string[] = []
let ran = 0
beforeEach(() => { ran = 0 })
afterEach(() => {
  cleanupReplays()
  for (const root of roots) rmSync(root, { recursive: true, force: true })
  roots = []
})

function fresh() {
  const root = mkdtempSync(path.join(tmpdir(), "afg-replay-test-"))
  roots.push(root)
  writeFileSync(path.join(root, "seed"), "one")
  return root
}

/** A step that writes its own root into a file, a field, and its result, as the real ones do. */
function step(root: string, inputs: unknown = "same", field = "before") {
  const w = { field }
  const result = replay(root, inputs, { read: () => w.field, write: (v) => { w.field = v } }, () => {
    ran++
    writeFileSync(path.join(root, "made"), `at ${root}`)
    rmSync(path.join(root, "seed"))
    w.field = `left ${root}`
    return { root }
  })
  return { result, field: w.field, made: readFileSync(path.join(root, "made"), "utf8"), seed: existsSync(path.join(root, "seed")) }
}

test("a second identical root gets what the step left, pointed at itself", () => {
  step(fresh())
  const root = fresh()
  expect(step(root)).toEqual({ result: { root }, field: `left ${root}`, made: `at ${root}`, seed: false })
  expect(ran).toBe(1)
})

test.each<[string, (root: string) => unknown]>([
  ["a changed byte", (root) => { writeFileSync(path.join(root, "seed"), "two"); return step(root) }],
  ["a new file", (root) => { writeFileSync(path.join(root, "extra"), ""); return step(root) }],
  ["a changed mode", (root) => { chmodSync(path.join(root, "seed"), 0o600); return step(root) }],
  ["another input", (root) => step(root, "other")],
  ["another field value", (root) => step(root, "same", "changed")],
])("%s runs the step for real", (_, second) => {
  step(fresh())
  second(fresh())
  expect(ran).toBe(2)
})
