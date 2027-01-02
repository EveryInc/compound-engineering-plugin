import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { ago, cleanup, HANDS_OFF, SCRIPT, store, World } from "../helpers/afg-world"

// Where a repository's run history is, and that every script finds it there.
setDefaultTimeout(60_000)
afterAll(cleanup)

const SHARED = "compound-engineering/afg"
const shared = (w: World) => path.join(w.repo, ".git", SHARED)
const moveHistory = (w: World) => {
  mkdirSync(path.dirname(shared(w)), { recursive: true })
  renameSync(path.dirname(store(w)), shared(w))
}
const script = (w: World, name: string, ...args: string[]) =>
  JSON.parse(spawnSync("python3", [path.join(path.dirname(SCRIPT), name), ...args],
    { cwd: w.repo, env: { ...w.env, COMPOUND_ENGINEERING_HOME: path.join(w.root, "ce") }, encoding: "utf8" }).stdout)
const earn = (file: string) => {
  for (const pr of [1, 2, 3, 4, 5]) appendFileSync(file, JSON.stringify({ event: "land", at: ago(1), motion: "bugs", pr, merge_sha: "e".repeat(40) }) + "\n")
}

test("history in the git folder keeps its landings and its run, and takes what comes next", () => {
  const w = new World(HANDS_OFF.replace("hands-off", "balanced")).begin()
  earn(store(w))
  moveHistory(w)
  expect(w.run(["policy"]).json.levels.bugs).toBe("merge")
  expect(w.run(["begin"]).json.reasons).toEqual(["locked"])
  expect(w.run(["heartbeat", "--token", w.token]).json).toEqual({ held: true })
  expect(existsSync(store(w))).toBe(false)
})

test("history in the checkout stays where it is when the settings that put it there are gone", () => {
  const w = new World(HANDS_OFF).begin()
  w.git(w.repo, "rm", "-q", ".compound-engineering/config.yaml")
  w.commit("no settings")
  w.git(w.repo, "push", "-q", "origin", "main")
  expect(w.run(["end", "--token", w.token]).json).toEqual({ ended: true })
  expect(existsSync(shared(w))).toBe(false)
})

test("settings that land during a run leave its lock and history where they were", () => {
  const w = new World(null, HANDS_OFF).begin()
  moveHistory(w)
  w.write(".compound-engineering/config.yaml", HANDS_OFF)
  w.commit("settings", [".compound-engineering/config.yaml"])
  w.git(w.repo, "push", "-q", "origin", "main")
  expect(w.run(["begin"]).json.reasons).toEqual(["locked"])
  expect(w.run(["end", "--token", w.token]).json).toEqual({ ended: true })
  expect(existsSync(store(w))).toBe(false)
})

test("history in both places stops every script and names both", () => {
  const w = new World(HANDS_OFF).begin()
  mkdirSync(shared(w), { recursive: true })
  writeFileSync(path.join(shared(w), "ledger.jsonl"), "")
  const r = w.run(["policy"])
  expect(r.code).toBe(3)
  for (const at of [path.dirname(store(w)), shared(w)]) {
    expect(r.json.error).toContain(at)
    expect(JSON.stringify(script(w, "board.py").repos[0].unreadable)).toContain(at)
  }
})

test("the board shows parked items and the run of history in the git folder", () => {
  const w = new World(HANDS_OFF).begin()
  w.run(["park", "--token", w.token, "--item", "idea:x", "--why", "because", "--recommend", "do it", "--needs", "authority", "--tried", "looked"])
  moveHistory(w)
  const [r] = script(w, "board.py").repos
  expect([r.running, r.owner]).toEqual([true, 1])
  expect(readFileSync(path.join(w.root, "ce/afg/board.md"), "utf8")).toContain("`idea:x` because: do it")
})

test("an allowance at its documented place limits a run whose history is elsewhere, and moves nothing", () => {
  const w = new World(HANDS_OFF).begin()
  moveHistory(w)
  mkdirSync(path.dirname(store(w)), { recursive: true })
  writeFileSync(path.join(path.dirname(store(w)), "allowance.json"), JSON.stringify({ version: 1, jobs: 0, expires_at: new Date(Date.now() + 3600_000).toISOString() }))
  expect(w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.reasons).toEqual(["allowance-spent"])
  expect(existsSync(store(w))).toBe(false)
})

test("the allocator sees a run that is going when its history is in the git folder", () => {
  const w = new World(HANDS_OFF).begin()
  moveHistory(w)
  const home = path.join(w.root, "ce/afg")
  mkdirSync(home, { recursive: true })
  mkdirSync(path.join(w.root, "usage"))
  w.env.AFG_USAGE_DIR = path.join(w.root, "usage")
  writeFileSync(path.join(home, "budget.yaml"),
    `budget: 1\ntokens_per_month: 10 million\ngrant_tokens: 1 million\nrepos:\n  - { path: ${w.repo}, share: 100%, work: everything }\n`)
  expect(script(w, "allocate.py", "next").repositories).toEqual({ [w.repo]: "run-active" })
  w.run(["end", "--token", w.token])
  expect(script(w, "allocate.py", "next").repositories).toEqual({ [w.repo]: "no-contract" })
  expect(existsSync(store(w))).toBe(false)
})
