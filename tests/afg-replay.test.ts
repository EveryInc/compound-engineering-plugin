import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { cleanupReplays, replay } from "./helpers/afg-replay"
import { cleanup, World } from "./helpers/afg-world"

setDefaultTimeout(60_000)

let roots: string[] = []
let ran = 0
beforeEach(() => { ran = 0 })
afterEach(() => {
  cleanup()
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

function traceEvents(tracePath: string) {
  if (!existsSync(tracePath)) return []
  return readFileSync(tracePath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { event?: string; name?: string; hierarchy?: string; argv?: string[] })
}

test("World fixture disables background git maintenance during replay, including bare origin.git", () => {
  const traceDir = mkdtempSync(path.join(tmpdir(), "afg-replay-trace-"))
  roots.push(traceDir)
  const tracePath = path.join(traceDir, "trace2.jsonl")
  const w = new World(null)
  w.env.GIT_TRACE2_EVENT = tracePath
  w.pr(7, { "app.rb": "two\n" })
  const events = traceEvents(tracePath)
  const commands = events.filter((e) => e.event === "cmd_name").map((e) => e.name)
  expect(commands).toEqual(expect.arrayContaining(["commit", "push", "receive-pack"]))
  const autoEvents = events.filter((e) =>
    (e.event === "child_start" && e.argv?.some((arg) => arg === "maintenance" || arg === "gc")) ||
    (e.event === "cmd_name" && (e.name === "maintenance" || e.name === "gc")),
  )
  expect(autoEvents).toEqual([])
})

test.each<[string, (w: World) => { dir: string; env: NodeJS.ProcessEnv }]>([
  ["working repo", (w) => ({ dir: w.repo, env: w.env })],
  ["bare origin.git", (w) => ({ dir: path.join(w.root, "origin.git"), env: w.env })],
  [
    "pre-2.32 HOME fallback on bare origin.git",
    (w) => {
      const env = { ...w.env }
      delete env.GIT_CONFIG_GLOBAL
      return { dir: path.join(w.root, "origin.git"), env }
    },
  ],
])("replayed World disables git auto-maintenance config in %s", (_label, target) => {
  const first = new World(null)
  const replayed = new World(null)
  expect(replayed.env.GIT_CONFIG_GLOBAL).toBe(path.join(replayed.root, "home", ".gitconfig"))
  expect(replayed.env.GIT_CONFIG_GLOBAL).not.toBe(first.env.GIT_CONFIG_GLOBAL)

  const { dir, env } = target(replayed)
  const savedEnv = replayed.env
  replayed.env = env
  let lines: string[]
  try {
    lines = replayed.git(dir, "config", "--get-regexp", "^(maintenance|gc|receive)\\.").split("\n")
  } finally {
    replayed.env = savedEnv
  }
  const config = Object.fromEntries(lines.map((line) => line.split(" ", 2) as [string, string]))
  expect(config).toEqual({
    "maintenance.auto": "false",
    "maintenance.autodetach": "false",
    "gc.auto": "0",
    "gc.autodetach": "false",
    "receive.autogc": "false",
  })
})
