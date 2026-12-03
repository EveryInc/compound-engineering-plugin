import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const ALL = HANDS_OFF + "autonomous_motions: [main-red, bugs, security, backlog, stack, climb, create]\n"
const SENTENCE = "If the cache halves the build we keep it, otherwise we drop the idea"
const store = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
const rows = (w: World) => readFileSync(store(w), "utf8").trim().split("\n").map((l) => JSON.parse(l))
const of = (w: World, event: string) => rows(w).filter((r) => r.event === event)
const job = (w: World, motion: string, ...more: string[]) =>
  w.run(["job", "--token", w.token, "--motion", motion, "--what", "x", ...more])

describe("a climb or create job states the decision it changes", () => {
  test.each(["climb", "create"])("%s without the sentence is refused and records nothing", (motion) => {
    const w = new World(ALL).begin()
    const r = job(w, motion)
    expect(r.code).toBe(1)
    expect(r.json).toMatchObject({ allowed: false, reasons: ["decision-missing"], form: expect.stringContaining("otherwise") })
    expect(of(w, "job")).toEqual([])
  })

  test.each([
    ["names one outcome only", "If the cache halves the build we keep it"],
    ["does not begin with if", "We keep the cache, otherwise we drop it"],
    ["stops at otherwise", "If the cache halves the build we keep it, otherwise"],
    ["is blank", "  "],
  ])("a sentence that %s is refused", (_n, sentence) => {
    const w = new World(ALL).begin()
    expect(job(w, "climb", "--decision", sentence).json.reasons).toEqual(["decision-missing"])
    expect(of(w, "job")).toEqual([])
  })

  test.each(["climb", "create"])("%s with the sentence starts, and the ledger keeps it word for word", (motion) => {
    const w = new World(ALL).begin()
    const r = job(w, motion, "--decision", SENTENCE)
    expect(r.code).toBe(0)
    expect(of(w, "job")).toMatchObject([{ job: r.json.job, motion, decision: SENTENCE }])
  })

  test.each([
    ["main-red", []],
    ["bugs", ["--origin", "external"]],
    ["security", ["--origin", "external"]],
    ["backlog", ["--origin", "external"]],
    ["stack", []],
  ])("%s starts without one", (motion, more) => {
    const w = new World(ALL).begin()
    if (motion === "main-red") w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(job(w, motion, ...more).json.job).toBeString()
    expect(of(w, "job")[0]).not.toHaveProperty("decision")
  })

  test("a motion that is off says so before the sentence is looked at", () => {
    const w = new World().begin()
    expect(job(w, "create").json.reasons).toEqual(["motion-off"])
  })
})
