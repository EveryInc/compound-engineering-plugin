import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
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
const stamp = () => new Date().toISOString().replace(/\.\d+Z/, "Z")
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
  ])("a sentence that %s is refused", (_n, sentence) => {
    const w = new World(ALL).begin()
    expect(job(w, "climb", "--decision", sentence).json.reasons).toEqual(["decision-missing"])
    expect(of(w, "job")).toEqual([])
  })

  test.each([
    ["security", ["--origin", "external"]],
  ])("%s starts without one", (motion, more) => {
    const w = new World(ALL).begin()
    expect(job(w, motion, ...more).json.job).toBeString()
    expect(of(w, "job")[0]).not.toHaveProperty("decision")
  })
})

describe("a digest shows the decision beside what became of the job", () => {
  const sha = (c: string) => c.repeat(40)
  const shown = (w: World, id: string) => w.run(["digest"]).json.decided.find((r: any) => r.job === id)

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
    ["parked", [{ event: "adopt", job: "j", sha: sha("a"), head: sha("a") }, { event: "park", item: `commit:${sha("a")}`, needs: "access" }]],
    ["parked", [{ event: "adopt", job: "j", pr: 9, head: sha("b") }, { event: "park", item: "pr:9", needs: "authority" }]],
    ["closed", [{ event: "adopt", job: "j", pr: 9, head: sha("b") }, { event: "park", item: "pr:9", needs: "authority" }, { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("d")}` }]],
    ["in flight", [{ event: "adopt", job: "j", pr: 9, head: sha("b") }, { event: "park", item: "pr:9" }, { event: "answer", item: "pr:9" }]],
  ])("a job shows as %s", (outcome, after) => {
    const w = new World(ALL).begin()
    for (const r of [{ event: "job", job: "j", motion: "climb", what: "x", origin: "internal", decision: SENTENCE }, ...after]) ledgerRow(w, r)
    // Another job's landing is not this one's, and a job that stated no decision reads as it always did.
    for (const r of [{ event: "job", job: "k", motion: "stack", what: "y", origin: "internal" }, { event: "adopt", job: "k", sha: sha("c"), head: sha("c") },
      { event: "land", sha: sha("c"), head: sha("c"), merge_sha: sha("c"), motion: "stack", by: "script" }]) ledgerRow(w, r)
    expect(shown(w, "j")).toMatchObject({ decision: SENTENCE, outcome })
    expect(shown(w, "j")).not.toHaveProperty("why")
    const digest = w.run(["digest"]).json
    expect(digest.decided.map((r: any) => r.job)).toEqual(["j"])
    for (const r of digest.job) expect(Object.keys(r).sort()).toEqual(["at", "job", "motion", "origin", "what"])
  })

  test.each<[string, string, any[]]>([
    ["closed", "when re-adopted before a same-second close", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "adopt", job: "j", pr: 9, head: sha("d") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
    ]],
    ["in flight", "when re-adopted after a same-second close", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "adopt", job: "j", pr: 9, head: sha("d") },
    ]],
    ["in flight", "when only an unrelated issue or other PR closes", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "issue:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "close", item: "pr:10", how: "fixed", evidence: `commit:${sha("e")}` },
    ]],
    ["landed", "when a closed PR also landed", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "land", pr: 9, head: sha("b"), merge_sha: sha("b"), motion: "climb", by: "script" },
    ]],
    ["rejected", "when a closed PR was rejected", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "rejected", pr: 9, head: sha("b"), motion: "climb" },
    ]],
    ["parked", "when parked again after close", [
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "park", item: "pr:9", needs: "authority" },
    ]],
  ])("a job shows as %s %s", (outcome, _case, after) => {
    const w = new World(ALL).begin()
    const at = stamp()
    for (const r of [{ event: "job", job: "j", motion: "climb", what: "x", origin: "internal", decision: SENTENCE }, ...after]) {
      ledgerRow(w, { at, ...r })
    }
    expect(shown(w, "j")).toMatchObject({ decision: SENTENCE, outcome })
    expect(shown(w, "j")).not.toHaveProperty("why")
  })

  test("job-end keeps precedence over a closed PR", () => {
    const w = new World(ALL).begin()
    const at = stamp()
    for (const r of [
      { event: "job", job: "j", motion: "climb", what: "x", origin: "internal", decision: SENTENCE },
      { event: "adopt", job: "j", pr: 9, head: sha("b") },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${sha("e")}` },
      { event: "job-end", job: "j", why: "superseded" },
    ]) ledgerRow(w, { at, ...r })
    expect(shown(w, "j")).toMatchObject({ decision: SENTENCE, outcome: "ended", why: "superseded" })
  })

  test("a long sentence, and a job older than the recent few, are shown whole", () => {
    const w = new World(ALL).begin()
    const long = `If ${"the cache halves the build and ".repeat(8)}nothing breaks we keep it, otherwise we drop the idea`
    ledgerRow(w, { event: "job", job: "j", motion: "create", what: "x", origin: "internal", decision: long })
    for (const n of [1, 2, 3, 4, 5, 6]) ledgerRow(w, { event: "job", job: `k${n}`, motion: "stack", what: "y", origin: "internal" })
    const digest = w.run(["digest"]).json
    expect(digest.left_out).toEqual({ job: 2 })
    expect(digest.job.map((r: any) => r.job)).not.toContain("j")
    expect(digest.decided).toEqual([{ at: expect.any(String), job: "j", motion: "create", what: "x", origin: "internal", decision: long, outcome: "started" }])
  })
})

describe("a chain of follow-ups on one idea stops after two", () => {
  const park = (w: World, item: string, needs = "later", ...more: string[]) =>
    w.run(["park", "--token", w.token, "--item", item, "--why", "x", "--recommend", "y", "--needs", needs, "--tried", `looked at ${item}`, ...more]).json
  const take = (w: World, idea: string, motion = "climb", what = "x") =>
    w.run(["job", "--token", w.token, "--motion", motion, "--what", what, "--origin", idea, "--decision", SENTENCE])
  /** Take the idea up and end with nothing, so the place is free for the next job. */
  const spend = (w: World, idea: string, motion = "climb", what = "x", why = "no gain") => {
    const id = take(w, idea, motion, what).json.job
    expect(id).toBeString()
    expect(w.run(["job-end", "--token", w.token, "--job", id, "--why", why]).json).toEqual({ ended: id })
    return id
  }
  const refusals = (w: World) => of(w, "park").filter((r) => r.why === "follow-up-limit")
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

  test("the third job in a row is refused while another idea is untried, and the idea is parked with what the two learned", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    const first = spend(w, "idea:a", "climb", "cache the build", "no gain: the cache was cold")
    const second = spend(w, "idea:a", "climb", "warm the cache first", "no gain: warm was no faster")
    const r = take(w, "idea:a")
    expect(r.code).toBe(1)
    expect(r.json).toEqual({ allowed: false, reasons: ["follow-up-limit"], target: "idea:a", jobs: [first, second], untried: ["idea:b"] })
    expect(of(w, "job")).toHaveLength(2)
    const [row] = refusals(w)
    expect(row).toMatchObject({ item: "idea:a", needs: "later", jobs: [first, second], recommend: expect.stringContaining("idea:b"),
      parked_as: { why: "x", recommend: "y", tried: "looked at idea:a" } })
    for (const said of ["cache the build", "no gain: the cache was cold", "warm the cache first", "no gain: warm was no faster"]) expect(row.tried).toContain(said)
    const seen = w.run(["observe"]).json.parked_other.find((p: any) => p.item === "idea:a")
    expect(seen).toMatchObject({ why: "follow-up-limit", tried: row.tried })
  })

  test("with no other idea to try, the third job starts", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    spend(w, "idea:a")
    spend(w, "idea:a")
    expect(take(w, "idea:a").json.job).toBeString()
    expect(refusals(w)).toEqual([])
  })

  test("a job on another idea in between starts the count again", () => {
    const w = new World(ALL).begin()
    for (const idea of ["idea:a", "idea:b", "idea:c"]) park(w, idea)
    spend(w, "idea:a")
    spend(w, "idea:a")
    spend(w, "idea:b")
    // idea:c is still untried, so only the interruption lets this one start.
    expect(take(w, "idea:a").json.job).toBeString()
  })

  test.each<[string, (w: World) => void]>([
    ["is a question for the owner", (w) => park(w, "idea:b", "fact")],
    ["was taken up once, by any motion", (w) => { park(w, "idea:b"); spend(w, "idea:b", "stack") }],
    ["waits for a day still to come", (w) => expect(park(w, "idea:b", "later", "--until", `date:${day(3)}`)).toEqual({ parked: "idea:b" })],
  ])("another idea that %s is not one to try first", (_n, other) => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    other(w)
    spend(w, "idea:a")
    spend(w, "idea:a")
    expect(take(w, "idea:a").json.job).toBeString()
  })

  test("the count is each motion's own", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a", "climb")
    spend(w, "idea:a", "climb")
    expect(take(w, "idea:a", "create").json.job).toBeString()
  })

  test("the owner's answer on the idea starts the count again", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a")
    spend(w, "idea:a")
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    w.run(["answer", "--item", "idea:a", "--situation", "s", "--choice", "keep at it", "--reason-from", "none", "--scope", "once"])
    spend(w, "idea:a")
    spend(w, "idea:a")
    // The answer is now the idea's latest row, and the refusal still carries the words the run parked it with.
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(refusals(w).at(-1).parked_as).toEqual({ why: "x", recommend: "y", tried: "looked at idea:a" })
  })

  test("a motion whose work is asked for has no limit", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a", "stack")
    spend(w, "idea:a", "stack")
    expect(take(w, "idea:a", "stack").json.job).toBeString()
  })

  test("asking again is refused again and parks nothing more", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a")
    spend(w, "idea:a")
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(refusals(w)).toHaveLength(1)
  })

  test("while the second job's PR is still to come, the third is told that, and nothing is parked", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a")
    const pr = () => w.run(["job", "--token", w.token, "--motion", "climb", "--what", "x", "--origin", "idea:a", "--decision", SENTENCE, "--opens-pr"]).json
    expect(pr().job).toBeString()
    expect(pr().reasons).toEqual(["job-unfinished"])
    expect(refusals(w)).toEqual([])
  })

  test("a refusal while the second job is still going is told again with how it ended", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a")
    const second = take(w, "idea:a").json.job
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(refusals(w).at(-1).tried).toContain("x: started")
    w.run(["job-end", "--token", w.token, "--job", second, "--why", "warm was no faster"])
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(refusals(w)).toHaveLength(2)
    expect(refusals(w).at(-1).tried).toContain("warm was no faster")
    expect(refusals(w).at(-1).tried).not.toContain("started")
    expect(refusals(w).at(-1).parked_as).toEqual({ why: "x", recommend: "y", tried: "looked at idea:a" })
  })

  test("follow-up history records a parked and closed PR as closed", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a", "climb", "first try", "no gain")
    const second = take(w, "idea:a", "climb", "try pr nine").json.job
    const at = stamp()
    for (const r of [
      { event: "adopt", job: second, pr: 9, head: "b".repeat(40) },
      { event: "park", item: "pr:9", needs: "authority" },
      { event: "close", item: "pr:9", how: "fixed", evidence: `commit:${"d".repeat(40)}` },
    ]) ledgerRow(w, { at, ...r })
    expect(take(w, "idea:a").json.reasons).toEqual(["follow-up-limit"])
    expect(refusals(w).at(-1).tried).toContain("try pr nine: closed")
    expect(refusals(w).at(-1).tried).not.toContain("in flight")
  })

  test("a busy machine answers that it is busy, records nothing and does not renew the lease", () => {
    const w = new World(ALL).begin()
    park(w, "idea:a")
    park(w, "idea:b")
    spend(w, "idea:a")
    spend(w, "idea:a")
    const state = path.join(w.repo, ".context/compound-engineering/afg/state.json")
    writeFileSync(state, JSON.stringify({ ...JSON.parse(readFileSync(state, "utf8")), at: "2020-01-01T00:00:00Z" }))
    const before = readFileSync(store(w), "utf8")
    w.env.AFG_LOAD_LIMIT = "0"
    expect(take(w, "idea:a").json.reasons).toEqual(["machine-busy"])
    expect(JSON.parse(readFileSync(state, "utf8")).at).toBe("2020-01-01T00:00:00Z")
    expect(readFileSync(store(w), "utf8")).toBe(before)
  })
})
