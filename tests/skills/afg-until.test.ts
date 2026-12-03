import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const BOARD = path.join(__dirname, "../../skills/afg/scripts/board.py")
const STORE = ".context/compound-engineering/afg/ledger.jsonl"
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10)
const ago = (n: number) => new Date(Date.now() - n * 86400_000).toISOString().replace(/\.\d+/, "")
const TEENS = Array.from({ length: 28 }, (_, n) => day(n + 2)).find((d) => d[8] === "1" && d[9]! > "0")!
const OTHER = { login: "someone" }

function world() {
  const w = new World(HANDS_OFF).begin()
  for (const n of [7, 8, 9]) w.pr(n, { [`f${n}.rb`]: "x\n" }, OTHER, { statusCheckRollup: [{ name: "ci", conclusion: "SUCCESS" }] })
  w.pr(5, { "own.rb": "x\n" }, { login: ME })
  return w
}
function park(w: World, item: string, until: string, needs = "later") {
  const n = item.split(":")[1]!
  const updated = item.startsWith("pr:") ? ["--updated", w.w.prs[n]?.updatedAt ?? "x"] : item.startsWith("issue:") ? ["--updated", w.w.issues[n].updated_at] : []
  return w.run(["park", "--token", w.token, "--item", item, ...updated, "--why", "because", "--recommend", "do it", "--needs", needs, "--tried", "looked", "--until", until,
    ...(needs === "authority" ? ["--instruction", "a person decides this one, always"] : [])]).json
}
/** What waits, by observe and by the board. */
function waits(w: World, item: string) {
  const o = w.run(["observe"]).json
  if (item.startsWith("pr:")) {
    const p = o.prs.find((x: any) => `pr:${x.number}` === item)
    // One that is due says neither.
    expect(p.parked).toBe(p.waiting === true)
    return p.waiting === true
  }
  const seen = o.parked_other.find((r: any) => r.item === item).waiting === true
  const r = spawnSync("python3", [BOARD], { cwd: w.repo, env: { ...w.env, COMPOUND_ENGINEERING_HOME: path.join(w.root, "ce") }, encoding: "utf8" })
  const b = JSON.parse(readFileSync(path.join(w.root, "ce/afg/board.json"), "utf8")).repos[0].items.find((i: any) => i.id === item)
  expect(b.who).toBe(seen ? "waiting" : "run")
  expect(JSON.parse(r.stdout).repos[0].run.some((i: any) => i.id === item)).toBe(!seen)
  return seen
}
const edit = (w: World, make: (rows: any[]) => void) => {
  const rows = readFileSync(path.join(w.repo, STORE), "utf8").trim().split("\n").map((l) => JSON.parse(l))
  make(rows)
  writeFileSync(path.join(w.repo, STORE), rows.map((r) => JSON.stringify(r)).join("\n") + "\n")
}

test("an idea waits for its day or its pull request, and comes back", () => {
  const w = world()
  expect(park(w, "idea:a", `date:${day(30)}`)).toEqual({ parked: "idea:a" })
  expect(park(w, "idea:b", "pr:8")).toEqual({ parked: "idea:b" })
  expect([waits(w, "idea:a"), waits(w, "idea:b")]).toEqual([true, true])
  expect(readFileSync(path.join(w.root, "ce/afg/board.md"), "utf8")).toContain(`Waiting (by main as last fetched):\n- \`idea:a\` because: do it (waiting for date:${day(30)})`)
  w.w.prs[8].state = "MERGED"
  w.save()
  expect([waits(w, "idea:a"), waits(w, "idea:b")]).toEqual([true, false])
  edit(w, (rows) => rows.forEach((r) => r.item === "idea:a" && (r.until = `date:${day(0)}`)))
  expect(waits(w, "idea:a")).toBe(false)
})

describe("only an idea or another author's pull request waits", () => {
  test.each<[string, string, string, string]>([
    ["a security item", "security:x", `date:${day(3)}`, "later"],
    ["main", "main", `date:${day(3)}`, "later"],
    ["a setting", "setting:x", `date:${day(3)}`, "later"],
    ["a sweep", "sweep:x", `date:${day(3)}`, "later"],
    ["a commit", `commit:${"a".repeat(40)}`, `date:${day(3)}`, "later"],
    ["an issue", "issue:3", `date:${day(3)}`, "later"],
    ["an own pull request", "pr:5", `date:${day(3)}`, "later"],
    ["a question for a person", "idea:a", `date:${day(3)}`, "fact"],
    ["a question of authority", "pr:7", `date:${day(3)}`, "authority"],
    ["more than 30 days", "idea:a", `date:${day(31)}`, "later"],
    ["today", "idea:a", `date:${day(0)}`, "later"],
    ["full-width digits", "idea:a", `date:${day(3).replace(/\d/g, (d) => String.fromCharCode(0xff10 + +d))}`, "later"],
    ["one full-width digit", "idea:a", `date:${TEENS.slice(0, -1)}\uff11`, "later"],
    ["no such day", "idea:a", "date:2026-13-41", "later"],
    ["trailing text", "idea:a", `date:${day(3)}\n`, "later"],
    ["nothing", "idea:a", "", "later"],
    ["itself", "pr:7", "pr:7", "later"],
    ["a closed pull request", "idea:a", "pr:6", "later"],
    ["full-width number", "idea:a", "pr:８", "later"],
  ])("refused: %s", (_n, item, until, needs) => {
    const w = world()
    w.pr(6, { "g.rb": "x\n" }, OTHER, { state: "CLOSED" })
    w.w.issues[3] = { number: 3, user: OTHER, updated_at: "x", state: "open" }
    w.save()
    expect(park(w, item, until, needs).reasons).toEqual(["until-invalid"])
  })

  test("an unreadable pull request is no condition", () => {
    const w = world()
    expect(park(w, "idea:a", "pr:99").error ?? "").toContain("gh pr view")
  })

  test("an open question for the owner", () => {
    const w = world()
    w.run(["park", "--token", w.token, "--item", "idea:a", "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", "z"])
    expect(park(w, "idea:a", `date:${day(3)}`).reasons).toEqual(["owner-decides"])
    expect(park(w, "idea:b", `date:${day(3)}`)).toEqual({ parked: "idea:b" })
    edit(w, (rows) => rows.splice(1, 0, { event: "park", at: rows[0].at, item: "idea:b", needs: "fact", why: "x", recommend: "y" }))
    expect(waits(w, "idea:b")).toBe(false)
  })

  test("a condition that itself waits, now or once main is green again", () => {
    const w = world()
    expect(park(w, "pr:7", "pr:8")).toEqual({ parked: "pr:7" })
    expect(park(w, "pr:8", "pr:7").reasons).toEqual(["until-waits"])
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(park(w, "pr:8", "pr:7").reasons).toEqual(["until-waits"])
    expect(park(w, "pr:8", "pr:9")).toEqual({ parked: "pr:8" })
    expect(park(w, "pr:9", "pr:7").reasons).toEqual(["until-waits"])
  })
})

describe("it shows again the moment something happens", () => {
  test.each<[string, (w: World) => void]>([
    ["main is red", (w) => w.fail(w.git(w.repo, "rev-parse", "origin/main"))],
    ["its head moved", (w) => { w.w.prs[7].headRefOid = w.w.prs[8].headRefOid }],
    ["it was updated", (w) => { w.w.prs[7].updatedAt = "2026-02-01T00:00:00Z" }],
    ["it conflicts", (w) => { w.w.prs[7].mergeable = "CONFLICTING" }],
    ["a check failed", (w) => { w.w.prs[7].statusCheckRollup = [{ name: "ci", conclusion: "FAILURE" }] }],
    ["a check appeared", (w) => { w.w.prs[7].statusCheckRollup.push({ context: "lint", state: "PENDING" }) }],
    ["it was reviewed", (w) => { w.w.prs[7].reviewDecision = "CHANGES_REQUESTED" }],
    ["the condition closed", (w) => { w.w.prs[8].state = "CLOSED" }],
    ["the condition cannot be read", (w) => { delete w.w.prs[8].state }],
    ["a month passed", (w) => edit(w, (rows) => rows.forEach((r) => r.event === "park" && (r.at = r.since = ago(31))))],
    ["main's health is unknown", (w) => { w.w.checks[w.git(w.repo, "rev-parse", "origin/main")] = [{ name: "ci", status: "in_progress" }] }],
    ["its row is dated in the future", (w) => edit(w, (rows) => rows.forEach((r) => r.event === "park" && (r.at = `${day(400)}T00:00:00Z`)))],
    ["its wait began in the future", (w) => edit(w, (rows) => rows.forEach((r) => r.event === "park" && (r.since = `${day(400)}T00:00:00Z`)))],
    ["its row makes no sense", (w) => edit(w, (rows) => rows.forEach((r) => r.event === "park" && (r.until = 7)))],
    ["it became the owner's", (w) => appendFileSync(path.join(w.repo, STORE), JSON.stringify({ event: "park", at: new Date().toISOString().replace(/\.\d+/, ""), item: "pr:7", needs: "fact", why: "x", recommend: "y" }) + "\n")],
  ])("%s", (_n, change) => {
    const w = world()
    expect(park(w, "pr:7", "pr:8")).toEqual({ parked: "pr:7" })
    expect(waits(w, "pr:7")).toBe(true)
    change(w)
    w.save()
    expect(waits(w, "pr:7")).toBe(false)
  })

  test.each<[string, (w: World) => void]>([
    ["main is red", (w) => w.fail(w.git(w.repo, "rev-parse", "origin/main"))],
    ["the condition cannot be read", (w) => { w.w.view_fails = true; w.save() }],
  ])("an idea too, on the board as well: %s", (_n, change) => {
    const w = world()
    park(w, "idea:a", "pr:8")
    expect(waits(w, "idea:a")).toBe(true)
    change(w)
    expect(waits(w, "idea:a")).toBe(false)
  })
})

describe("30 days count from the first park of an unbroken wait", () => {
  const aged = (w: World, days: number) => edit(w, (rows) => rows.forEach((r) => r.event === "park" && r.until && (r.at = r.since = ago(days))))
  test.each<[string, string, (w: World) => void]>([
    ["parked again", "idea:a", () => {}],
    ["parked as plain later in between", "idea:a", (w) => w.run(["park", "--token", w.token, "--item", "idea:a", "--why", "x", "--recommend", "y", "--needs", "later", "--tried", "z"])],
    ["main red for a moment", "idea:a", (w) => w.fail(w.git(w.repo, "rev-parse", "origin/main"))],
    ["a pull request parked again", "pr:7", () => {}],
  ])("%s", (_n, item, between) => {
    const w = world()
    expect(park(w, item, "pr:8")).toEqual({ parked: item })
    aged(w, 29)
    between(w)
    expect(park(w, item, `date:${day(2)}`)).toMatchObject({ reasons: ["until-invalid"] })
    expect(park(w, item, `date:${day(1)}`)).toEqual({ parked: item })
    edit(w, (rows) => rows.forEach((r) => r.since && (r.since = ago(31))))
    w.w.checks = {}
    w.save()
    expect(waits(w, item)).toBe(false)
  })

  test.each(["pr:8", `date:${day(2)}`])("a wait that used its 30 days does not begin again for %s while its condition is open", (until) => {
    const w = world()
    park(w, "idea:a", "pr:8")
    aged(w, 31)
    expect(waits(w, "idea:a")).toBe(false)
    expect(park(w, "idea:a", until)).toMatchObject({ reasons: ["until-invalid"], waits_since: expect.any(String) })
    expect(waits(w, "idea:a")).toBe(false)
  })

  test("the first date of a chain of parks is what counts", () => {
    const w = world()
    park(w, "idea:a", "pr:8")
    aged(w, 20)
    expect(park(w, "idea:a", "pr:9")).toEqual({ parked: "idea:a" })
    expect(park(w, "idea:a", `date:${day(11)}`)).toMatchObject({ reasons: ["until-invalid"] })
    expect(park(w, "idea:a", `date:${day(10)}`)).toEqual({ parked: "idea:a" })
  })

  test.each<[string, (w: World) => void]>([
    ["what it waited for came", (w) => { w.w.prs[8].state = "MERGED"; w.save() }],
    ["the owner answered", (w) => edit(w, (rows) => rows.push({ event: "answer", at: ago(1), item: "idea:a", answer: "x" }))],
    ["it was dropped", (w) => edit(w, (rows) => rows.push({ event: "drop", at: ago(1), item: "idea:a", why: "x" }))],
  ])("a new wait begins once %s", (_n, end) => {
    const w = world()
    park(w, "idea:a", "pr:8")
    aged(w, 29)
    end(w)
    expect(park(w, "idea:a", `date:${day(30)}`)).toEqual({ parked: "idea:a" })
    expect(waits(w, "idea:a")).toBe(true)
  })
})

test("the board fetches nothing, and says which main it used", () => {
  const w = world()
  park(w, "idea:a", `date:${day(3)}`)
  const old = w.git(w.repo, "rev-parse", "origin/main")
  // Moved from the other side: a push by path also moves origin/main here on some git versions.
  w.git(path.join(w.root, "origin.git"), "fetch", "-q", w.repo, "+pr7:refs/heads/main")
  expect(w.git(path.join(w.root, "origin.git"), "rev-parse", "main")).not.toBe(old)
  expect(w.git(w.repo, "rev-parse", "origin/main")).toBe(old)
  spawnSync("python3", [BOARD], { cwd: w.repo, env: { ...w.env, COMPOUND_ENGINEERING_HOME: path.join(w.root, "ce") } })
  expect(w.git(w.repo, "rev-parse", "origin/main")).toBe(old)
  expect(readFileSync(path.join(w.root, "ce/afg/board.md"), "utf8")).toContain("Waiting (by main as last fetched):")
})
