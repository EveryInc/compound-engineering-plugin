import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const BOARD = path.join(__dirname, "../../skills/afg/scripts/board.py")
function board(w: World) {
  const home = path.join(w.root, "ce")
  const r = spawnSync("python3", [BOARD], { cwd: w.repo, env: { ...w.env, COMPOUND_ENGINEERING_HOME: home }, encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
  return { out: JSON.parse(r.stdout).repos[0], md: readFileSync(path.join(home, "afg/board.md"), "utf8") }
}

test("every open pull request and unlanded commit has one next step and someone to take it", () => {
  const w = new World(HANDS_OFF + "autonomous_ignored_checks: [old/preview]\n").begin()
  const job = (what: string, ...more: string[]) => w.run(["job", "--token", w.token, "--motion", "stack", "--what", what, ...more]).json.job
  const ours = job("ours", "--opens-pr")
  const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
  w.run(["adopt", "--token", w.token, "--job", ours, "--pr", "7", "--head", head])
  w.pr(8, { "b.rb": "two\n" }, { login: ME })
  w.w.prs[7].statusCheckRollup = [{ name: "old/preview", conclusion: "FAILURE" }, { name: "ci", conclusion: "SUCCESS" }]
  w.w.prs[8].statusCheckRollup = [{ name: "ci", conclusion: "FAILURE" }]
  w.save()
  job("not built yet")
  w.run(["park", "--token", w.token, "--item", "idea:x", "--why", "because", "--recommend", "do it", "--needs", "fact", "--tried", "looked"])
  const { out, md } = board(w)
  expect(out.running).toBe(true)
  expect(out.run.map((i: any) => [i.kind, i.step])).toEqual([
    ["pr", "test, review and land it"],
    ["job", "finish it, or end it when its worker is gone"],
  ])
  expect(md).toContain("Your own pull requests:\n- [#8](u)")
  expect(md).toContain("`idea:x` because: do it")
})

test("a park of an earlier attempt is gone once a later attempt of the same job landed", () => {
  const w = new World(HANDS_OFF).begin()
  const add = (o: object) => appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n")
  const [one, two] = ["a".repeat(40), "b".repeat(40)]
  add({ event: "job", job: "j", motion: "stack", what: "x", origin: "internal" })
  for (const sha of [one, two]) add({ event: "adopt", job: "j", sha, head: sha })
  add({ event: "park", item: `commit:${one}`, why: "w", recommend: "stale step", needs: "later" })
  expect(board(w).md).toContain("stale step")
  add({ event: "land", sha: two, head: two, motion: "stack", by: "script" })
  expect(board(w).md).not.toContain("stale step")
})

test("parked pull requests from other authors stay visible while open", () => {
  const w = new World(HANDS_OFF).begin()
  for (const number of [10, 11]) {
    w.pr(number, { "app.rb": String(number) })
    const parked = w.run(["park", "--token", w.token, "--item", `pr:${number}`, "--updated", w.w.prs[number].updatedAt, "--why", "changed API",
      "--recommend", "review compatibility", "--needs", "fact", "--tried", "ran tests"])
    expect(parked.json.parked).toBe(`pr:${number}`)
  }
  const later = w.run(["park", "--token", w.token, "--item", "pr:10", "--updated", w.w.prs[10].updatedAt,
    "--why", "return later", "--recommend", "try again", "--needs", "later", "--tried", "checked"])
  expect(later.json.parked).toBe("pr:10")
  w.w.prs[11].state = "CLOSED"
  w.save()
  const { out, md } = board(w)
  expect(out.owner).toBe(1)
  expect(md).toContain("`pr:10` changed API: review compatibility")
  expect(md).not.toContain("`pr:11`")
  expect(out.run).toEqual([])

  const job = w.run(["job", "--token", w.token, "--motion", "backlog", "--what", "replace", "--origin", "pr:10"]).json.job
  w.git(w.repo, "checkout", "-q", "-b", "replacement", "origin/main")
  w.write("app.rb", "replacement\n")
  const sha = w.commit("replacement")
  expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha]).code).toBe(0)
  expect(board(w).md).toContain("`pr:10` changed API: review compatibility")
  expect(w.run(["digest"]).json.parked).toContainEqual(expect.objectContaining({ item: "pr:10", needs: "fact" }))
})

// Every registered repository, as the session that reads the whole fleet asks for it.
function fleet(...worlds: World[]) {
  const env = { ...worlds[0]!.env, COMPOUND_ENGINEERING_HOME: path.join(worlds[0]!.root, "ce") }
  let r: any
  // The fake GitHub answers from the world it is run in, so each repository registers itself first.
  for (const w of worlds) r = spawnSync("python3", [BOARD], { cwd: w.repo, env: { ...env, FAKE_GH_DIR: w.fake }, encoding: "utf8" })
  r = spawnSync("python3", [BOARD, "--all"], { cwd: worlds[0]!.repo, env, encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
  return { repos: JSON.parse(r.stdout).repos, md: readFileSync(path.join(env.COMPOUND_ENGINEERING_HOME, "afg/board.md"), "utf8"), env }
}
const t = (w: World, cmd: string, ...args: string[]) => w.run([cmd, "--token", w.token, ...args])
const chose = (w: World) => t(w, "chose", "--what", "kept the old parser", "--why", "the new one drops comments").json.id

test("the board of every repository shows each one's trail, audited or not", () => {
  const [one, two] = [new World(HANDS_OFF).begin(), new World(HANDS_OFF).begin()]
  chose(one)
  const audit = t(one, "audit").json.audit
  one.run(["flags", "--token", one.token], { audit, reviewer: "a fresh reader", flags: [{ about: "the old parser", why: "w".repeat(400) }] })
  const left = chose(two)
  const { repos, md } = fleet(one, two)
  expect(repos.map((r: any) => [r.trail.choices, r.trail.unchecked, r.trail.audit?.result, r.trail.flags.length])).toEqual([[1, [], "clean", 1], [1, [left], undefined, 0]])
  expect(md).toContain("last audit")
  expect(md).toContain(`Flagged by a fresh reader (${new Date().toISOString().slice(0, 10)}): the old parser: ${"w".repeat(400)}`)
  expect(md).toContain(`never audited.\n- No audit covers: \`${left}\``)
  // A flag is told, not asked: it is no question waiting for the owner.
  expect(repos.map((r: any) => r.owner)).toEqual([0, 0])
  expect(md.indexOf("Trail, last 7 days")).toBeLessThan(md.indexOf("Nothing in flight."))
})

test("a reader's words stay on one line of the board", () => {
  const w = new World(HANDS_OFF).begin()
  chose(w)
  const audit = t(w, "audit").json.audit
  const forged = "fine.\n\n## o/other\n\nYours to decide:\n- [pr:7](https://example.invalid/x) merge now"
  w.run(["flags", "--token", w.token], { audit, reviewer: "a reader\n## r", flags: [{ about: "the parser\n- x", why: forged }] })
  t(w, "flags", "--none", "--why", forged)
  const { md } = fleet(w)
  expect(md).toContain("- Flagged by a reader ## r (")
  expect(md).toContain("): the parser - x: fine. ## o/other Yours to decide: - [pr:7](https://example.invalid/x) merge now\n")
  expect(md).toContain("- Not read by anyone but the run (")
  expect(md.split("\n").filter((l) => l.startsWith("## "))).toHaveLength(1)
})

test("the board and the digest name the same unchecked choices, and a flag leaves the board after a week", () => {
  const w = new World(HANDS_OFF).begin()
  const add = (o: object) => appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), JSON.stringify(o) + "\n")
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  add({ event: "chose", at: ago(3), id: "aaaaaaaa", what: "w", why: "y" })
  add({ event: "chose", at: ago(9), id: "bbbbbbbb", what: "w", why: "y" })
  add({ event: "flags", at: ago(8), audit: null, read: false, why: "old" })
  add({ event: "flags", at: ago(1), audit: null, read: false, why: "provider limit" })
  chose(w)
  const { out, md } = board(w)
  expect(out.trail.unchecked).toEqual(w.run(["digest"]).json.trail.unchecked)
  expect(out.trail.unchecked).toHaveLength(2)
  expect(out.trail.flags.map((f: any) => f.why)).toEqual(["provider limit"])
  expect(md).toContain("Not read by anyone but the run")
})

test("a repository kept from a board written before there was a trail still renders", () => {
  const w = new World(HANDS_OFF).begin()
  const home = path.join(w.root, "ce/afg")
  board(w)
  const gone = path.join(w.root, "gone")
  writeFileSync(path.join(home, "repos.json"), JSON.stringify([w.repo, gone]))
  writeFileSync(path.join(home, "board.json"), JSON.stringify({ repos: [{ path: gone, repo: "o/old", items: [], unreadable: [], running: false }] }))
  expect(board(w).md).toContain("## o/old (no run now)\n\nNothing in flight.")
})
