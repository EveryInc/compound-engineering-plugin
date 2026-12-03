import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, readFileSync } from "node:fs"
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
const stamp = (ms = 0) => new Date(Date.now() - ms).toISOString().replace(/\.\d+Z/, "Z")
const ledgerRow = (w: World, r: any) => appendFileSync(store(w), JSON.stringify({ at: stamp(), ...r }) + "\n")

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

describe("a digest shows the decision beside what became of the job", () => {
  const sha = (c: string) => c.repeat(40)
  const shown = (w: World, id: string) => w.run(["digest"]).json.job.find((r: any) => r.job === id)

  test("a job that ended with nothing shows its sentence, that it ended, and why", () => {
    const w = new World(ALL).begin()
    const id = job(w, "climb", "--decision", SENTENCE).json.job
    w.run(["job-end", "--token", w.token, "--job", id, "--why", "the build was already cached"])
    expect(shown(w, id)).toEqual({ at: expect.any(String), job: id, motion: "climb", what: "x", origin: "internal",
      decision: SENTENCE, outcome: "ended", why: "the build was already cached" })
  })

  test.each<[string, any[]]>([
    ["landed", [{ event: "adopt", job: "j", sha: sha("a"), head: sha("a") }, { event: "land", sha: sha("a"), head: sha("a"), merge_sha: sha("a"), motion: "climb", by: "script" }]],
    ["rejected", [{ event: "adopt", job: "j", pr: 9, head: sha("b") }, { event: "rejected", pr: 9, head: sha("b"), motion: "climb" }]],
    ["in flight", [{ event: "adopt", job: "j", pr: 9, head: sha("b") }]],
    ["started", []],
  ])("a job shows as %s", (outcome, after) => {
    const w = new World(ALL).begin()
    for (const r of [{ event: "job", job: "j", motion: "climb", what: "x", origin: "internal", decision: SENTENCE }, ...after]) ledgerRow(w, r)
    // Another job's landing is not this one's, and a job that stated no decision reads as it always did.
    for (const r of [{ event: "job", job: "k", motion: "stack", what: "y", origin: "internal" }, { event: "adopt", job: "k", sha: sha("c"), head: sha("c") },
      { event: "land", sha: sha("c"), head: sha("c"), merge_sha: sha("c"), motion: "stack", by: "script" }]) ledgerRow(w, r)
    expect(shown(w, "j")).toMatchObject({ decision: SENTENCE, outcome })
    expect(shown(w, "j")).not.toHaveProperty("why")
    expect(Object.keys(shown(w, "k")).sort()).toEqual(["at", "job", "motion", "origin", "what"])
  })
})
