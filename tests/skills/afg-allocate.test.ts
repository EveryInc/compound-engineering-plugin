import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, WELCOME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const ALLOCATE = path.join(path.dirname(SCRIPT), "allocate.py")
const TERMS = `contract: 1
owner: ${ME}
late_answers_go_to: deputy
work:
  bugs:
    must: { tests: pass }
    open_to: { team: auto-merge }
  polish:
    must: { fits: examples }
    open_to: { team: "human looks, 3 days" }
`
const setup = (budget: (w: World) => string, terms: string | null = TERMS) => {
  const w = new World(HANDS_OFF + "autonomous_motions: [bugs, stack, climb, create]\n")
  if (terms) {
    w.write("compound.yaml", WELCOME(terms))
    w.commit("contract")
    w.git(w.repo, "push", "-q", "origin", "main")
  }
  w.env.COMPOUND_ENGINEERING_HOME = path.join(w.root, "ce")
  w.env.AFG_USAGE_DIR = path.join(w.root, "usage")
  mkdirSync(path.join(w.root, "ce/afg"), { recursive: true })
  mkdirSync(w.env.AFG_USAGE_DIR)
  writeFileSync(path.join(w.root, "ce/afg/budget.yaml"), budget(w))
  const go = (...args: string[]) => {
    const r = spawnSync("python3", [ALLOCATE, ...args], { cwd: w.root, env: w.env, encoding: "utf8" })
    try { return JSON.parse(r.stdout) } catch { throw new Error(r.stdout + r.stderr) }
  }
  return { w, go, file: path.join(w.repo, ".context/compound-engineering/afg/allowance.json") }
}
const PLAIN = (w: World, more = "", work = "everything") => `budget: 1
tokens_per_month: 10 million
keep_for_me: 20%
grant_tokens: 2 million
${more}repos:
  - { path: ${w.repo}, share: 60%, work: ${work} }
`
const spend = (w: World, tokens: number, cwd = w.repo, at = new Date(Date.now() + 1000).toISOString(), id = "m" + tokens) =>
  writeFileSync(path.join(w.env.AFG_USAGE_DIR!, `${id}.jsonl`), JSON.stringify({ timestamp: at, cwd, message: { id, usage: { input_tokens: tokens, output_tokens: 0 } } }) + "\n")

describe("budget", () => {
  test("accepts private Jira settings without exposing them in check or status", () => {
    const { go } = setup(w => PLAIN(w, `jira:
  api_token: sentinel-jira-token
  jql: 'project = TEAM AND status = "Ready"'
  cloud_id: example-site
`))
    const check = go("check")
    const status = go("status")
    expect(check.sound).toBe(true)
    expect(status.tokens_per_month).toBe(10_000_000)
    expect(JSON.stringify([check, status])).not.toContain("sentinel-jira-token")
  })

  test.each([
    'jira:\n  api_token: "sentinel-jira-token\n',
    "jira:\n  api_token: sentinel-jira-token\n",
    "jira:\n  sentinel-jira-token: unknown\n",
  ])("rejects invalid Jira config without echoing credentials", jira => {
    const { go } = setup(w => PLAIN(w, jira))
    const check = go("check")
    expect(check.why).toBe("unsound")
    expect(JSON.stringify(check)).not.toContain("sentinel-jira-token")
  })

  test.each([
    ["another version", (w: World) => PLAIN(w).replace("budget: 1", "budget: 2")],
    ["an unknown key", (w: World) => PLAIN(w, "surprise: 1\n")],
    ["a share that is not one", (w: World) => PLAIN(w).replace("60%", "lots")],
    ["no repository", () => "budget: 1\nrepos: []\n"],
    ["one twice", (w: World) => PLAIN(w) + `  - { path: ${w.repo} }\n`],
    ["no limit", (w: World) => PLAIN(w).replace("tokens_per_month: 10 million\n", "")],
    ["hours that are not", (w: World) => PLAIN(w, "my_hours: morning\n")],
  ])("refuses %s", (_n, text) => {
    const { go, file } = setup(text)
    expect(go("next")).toMatchObject({ run: false, why: "unsound" })
    expect(existsSync(file)).toBe(false)
  })

  test("without a budget nothing runs", () => {
    const { w, go } = setup(PLAIN)
    w.env.COMPOUND_ENGINEERING_HOME = path.join(w.root, "elsewhere")
    expect(go("next")).toMatchObject({ run: false, why: "no-budget" })
  })
})

describe("next", () => {
  test("gives one grant, which the repository's own runs obey, and takes it back", () => {
    const { w, go, file } = setup(PLAIN)
    expect(go("next", "--dry-run").dry_run).toBe(true)
    expect(existsSync(file)).toBe(false)
    const { grant } = go("next")
    expect(grant).toMatchObject({ path: w.repo, work: ["bugs", "polish"], tokens: 2_000_000, jobs: 1 })
    expect(w.run(["policy"]).json.allowance).toMatchObject({ state: "current", jobs: 1, tokens: 2_000_000 })
    expect(go("next")).toMatchObject({ run: false, why: "still-running" })
    spend(w, 1000)
    const { report } = go("finish", "--claim", grant.id, "--why", "nothing-left")
    expect(report).toMatchObject({ spent: 1000, landed: 0, why: "nothing-left" })
    // A run by hand is not held to a grant that is over.
    expect(existsSync(file)).toBe(false)
    expect(go("finish", "--claim", grant.id, "--why", "done").finished).toBe(false)
    expect(go("next").repositories[w.repo]).toBe("nothing-left")
  })

  test("a finished grant releases its own allowance even if its ledger is unreadable", () => {
    const { go, file } = setup(PLAIN)
    const { grant } = go("next")
    const at = new Date().toISOString()
    const rows = [
      { event: "adopt", job: "x", sha: "source" }, { event: "adopt", job: "x", sha: "merge", joined: true },
      { event: "land", sha: "source", by: "person" }, { event: "land", sha: "merge", by: "script" },
    ]
    writeFileSync(path.join(path.dirname(file), "ledger.jsonl"), rows.map((r) => JSON.stringify({ at, ...r })).join("\n") + "\n")
    expect(go("finish", "--claim", grant.id, "--why", "done").report.unread).toBeTruthy()
    expect(existsSync(file)).toBe(false)
  })

  test("a timed-out ownership lookup closes the grant and preserves its allowance", () => {
    const { w, go, file } = setup(PLAIN)
    const { grant } = go("next")
    const probe = `
import subprocess, sys
from unittest.mock import patch
import allocate
with patch.object(allocate, "given", side_effect=subprocess.TimeoutExpired("git", 1)):
    sys.exit(allocate.main())
`
    const result = spawnSync("python3", ["-B", "-c", probe, "finish", "--claim", grant.id, "--why", "done"], {
      cwd: path.dirname(ALLOCATE), env: w.env, encoding: "utf8",
    })
    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout).report.unread).toContain("timed out")
    expect(JSON.parse(readFileSync(file, "utf8")).claim).toBe(grant.id)
    expect(go("finish", "--claim", grant.id, "--why", "done").finished).toBe(false)
  })

  test("only the kinds that were granted may start, and none once the tokens are spent", () => {
    const { w, go } = setup((x) => PLAIN(x, "", "[bugs]"))
    go("next")
    w.begin()
    const job = (motion: string, kind: string, origin: string) => w.run(["job", "--token", w.token, "--motion", motion, "--kind", kind, "--what", "x", "--origin", origin,
      "--decision", "If readers finish the page we keep it, otherwise we drop it"]).json
    expect(job("create", "polish", "internal").reasons).toEqual(["allowance-other-work"])
    spend(w, 2_000_000, path.join(w.repo, "app"))
    expect(job("bugs", "bugs", "external").reasons).toEqual(["allowance-tokens-spent"])
  })

  test("stops at the budget less what is kept, counting an unmeasured grant as spent", () => {
    const { w, go } = setup((x) => PLAIN(x).replace("10 million", "2500000"))
    const { grant } = go("next")
    expect(grant.tokens).toBe(2_000_000)
    // Nothing recorded what this run spent, so it is charged all of it.
    expect(go("finish", "--claim", grant.id, "--why", "done").report.spent).toBeNull()
    expect(go("next")).toMatchObject({ run: false, why: "budget-spent" })
    expect(go("status").month[w.repo]).toMatchObject({ grants: 1, unmeasured: 1 })
  })

  test("other folders, earlier sessions and repeated lines are not this repository's spending", () => {
    const { w, go } = setup(PLAIN)
    const { grant } = go("next")
    spend(w, 500, w.root + "/repo-other", undefined, "a")
    spend(w, 700, w.repo, "2020-01-01T00:00:00Z", "b")
    const line = (n: number) => JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), cwd: w.repo, message: { id: "c", usage: { input_tokens: 10, cache_read_input_tokens: 100, output_tokens: n } } }) + "\n"
    writeFileSync(path.join(w.env.AFG_USAGE_DIR!, "c.jsonl"), line(1) + line(30) + "not json \"usage\"\n")
    expect(go("finish", "--claim", grant.id, "--why", "done").report.spent).toBe(50)
  })

  test("a full queue leaves only work that merges by itself", () => {
    const { w, go } = setup((x) => PLAIN(x, "waiting_limit: 1\n"))
    const items = (by: string) => writeFileSync(path.join(w.root, "ce/afg/board.json"), JSON.stringify({ repos: [{ path: w.repo, items: [{ who: "owner", by }] }] }))
    items("owner")
    expect(go("next", "--dry-run").grant.work).toEqual(["bugs", "polish"])
    writeFileSync(path.join(w.root, "ce/afg/board.json"), JSON.stringify({
      repos: [{ path: w.repo, items: [], unreadable: ["parked pull requests"] }],
    }))
    expect(go("next", "--dry-run")).toMatchObject({ only_auto_merge: true, grant: { work: ["bugs"] } })
    items("afg")
    expect(go("next", "--dry-run")).toMatchObject({ only_auto_merge: true, grant: { work: ["bugs"] } })
  })

  test("a repository without its own settings, with a run, or with another allocator is left alone", () => {
    const { w, go, file } = setup(PLAIN)
    w.begin()
    expect(go("next").repositories[w.repo]).toBe("run-active")
    w.run(["end", "--token", w.token])
    writeFileSync(file, JSON.stringify({ version: 1, jobs: 2, expires_at: "2020-01-01T00:00:00Z", claim: "erf" }))
    expect(go("next").repositories[w.repo]).toBe("another-allocator")
    expect(go("clear", "--path", w.repo).cleared).toBe(false)
    expect(JSON.parse(readFileSync(file, "utf8")).claim).toBe("erf")
    const none = setup(PLAIN, null)
    none.w.git(none.w.repo, "rm", "-q", "-r", ".compound-engineering")
    none.w.commit("off")
    none.w.git(none.w.repo, "push", "-q", "origin", "main")
    expect(none.go("next").repositories[none.w.repo]).toBe("no-profile")
  })

  test("what was spent in a worktree that is gone still counts", () => {
    const { w, go } = setup(PLAIN)
    const { grant } = go("next")
    w.begin()
    const tree = path.join(w.root, "tree")
    w.git(w.repo, "worktree", "add", "-q", "--detach", tree)
    spend(w, 900, tree)
    w.run(["clean", "--token", w.token])
    w.git(w.repo, "worktree", "remove", "--force", tree)
    expect(go("finish", "--claim", grant.id, "--why", "done").report.spent).toBe(900)
  })

  test("a grant charged in full is not made cheaper by what came after it, and one never given costs nothing", () => {
    const { w, go } = setup(PLAIN)
    const a = go("next").grant
    go("finish", "--claim", a.id, "--why", "done")
    spend(w, 15)
    go("next", "--dry-run")
    expect(go("status").charged).toBe(2_000_000)
    const s = path.join(w.root, "ce/afg/allocator.json")
    const st = JSON.parse(readFileSync(s, "utf8"))
    st.claims.push({ ...a, id: "lost", expires_at: "2020-01-01T00:00:00Z", given: false })
    writeFileSync(s, JSON.stringify(st))
    go("next")
    expect(JSON.parse(readFileSync(s, "utf8")).claims.find((c: { id: string }) => c.id === "lost").spent).toBe(0)
  })

  test("a queue that cannot be read leaves only work that merges by itself", () => {
    const { w, go } = setup(PLAIN)
    writeFileSync(path.join(w.root, "ce/afg/board.json"), "not json")
    expect(go("next", "--dry-run").only_auto_merge).toBe(true)
  })

  test("an allowance that is not one stops only its repository, and a bare repository is refused", () => {
    const { w, go, file } = setup(PLAIN)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, "[]")
    expect(go("next").repositories[w.repo]).toContain("not an allowance")
    const bare = path.join(w.root, "origin.git")
    writeFileSync(path.join(w.root, "ce/afg/budget.yaml"), PLAIN(w).replace(w.repo, bare))
    expect(go("next").repositories[bare]).toContain("bare")
  })

  test("a claim whose allowance was never written can be cleared, and another's file is never replaced", () => {
    const { w, go, file } = setup(PLAIN)
    const { grant } = go("next")
    const s = path.join(w.root, "ce/afg/allocator.json")
    const st = JSON.parse(readFileSync(s, "utf8"))
    st.claims[0].expires_at = "2020-01-01T00:00:00Z"
    writeFileSync(s, JSON.stringify(st))
    expect(JSON.parse(readFileSync(file, "utf8")).claim).toBe(grant.id)
    expect(go("clear", "--path", w.repo).cleared).toBe(true)
    const r = spawnSync("python3", ["-c", `
import sys; sys.dont_write_bytecode = True; sys.path.insert(0, ${JSON.stringify(path.dirname(ALLOCATE))})
import allocate; open(sys.argv[1], "w").write("theirs"); print(allocate.create(sys.argv[1], {}), open(sys.argv[1]).read())`, file], { encoding: "utf8" })
    expect(r.stdout.trim()).toBe("False theirs")
  })

  test("never writes through a link", () => {
    const { w, go } = setup(PLAIN)
    mkdirSync(path.join(w.root, "away"))
    symlinkSync(path.join(w.root, "away"), path.join(w.repo, ".context"))
    expect(go("next").repositories[w.repo]).toContain("link")
    expect(existsSync(path.join(w.root, "away/compound-engineering"))).toBe(false)
  })

  test("shares decide who is next", () => {
    const a = setup(PLAIN)
    const b = new World(HANDS_OFF)
    Object.assign(b.env, { COMPOUND_ENGINEERING_HOME: a.w.env.COMPOUND_ENGINEERING_HOME })
    // One gh answers for both, so the second repository is a clone beside the first.
    const second = path.join(a.w.root, "second")
    a.w.git(a.w.root, "clone", "-q", path.join(a.w.root, "origin.git"), second)
    a.w.git(second, "remote", "set-url", "origin", "https://github.com/o/r.git")
    a.w.git(second, "config", `url.${path.join(a.w.root, "origin.git")}.insteadOf`, "https://github.com/o/r.git")
    writeFileSync(path.join(a.w.root, "ce/afg/budget.yaml"), `budget: 1\ntokens_per_month: 100 million\ngrant_tokens: 1 million\nrepos:\n  - { path: ${a.w.repo}, share: 70% }\n  - { path: ${second}, share: 30% }\n`)
    const order: string[] = []
    for (let i = 0; i < 4; i++) {
      const { grant } = a.go("next")
      order.push(path.basename(grant.path))
      a.go("finish", "--claim", grant.id, "--why", "done")
    }
    expect(order).toEqual(["repo", "second", "repo", "repo"])
  })

  test("a grant that a crash left is closed by the next run, and pause stops everything", () => {
    const { w, go, file } = setup(PLAIN)
    const { grant } = go("next")
    const s = path.join(w.root, "ce/afg/allocator.json")
    const old = JSON.parse(readFileSync(s, "utf8"))
    old.claims[0].expires_at = "2020-01-01T00:00:00Z"
    writeFileSync(s, JSON.stringify(old))
    expect(go("next").grant.id).not.toBe(grant.id)
    expect(JSON.parse(readFileSync(file, "utf8")).claim).not.toBe(grant.id)
    go("pause")
    expect(go("next")).toMatchObject({ run: false, why: "paused" })
    expect(go("resume").paused).toBe(false)
  })

  test("a repository without a contract gets a grant for everything, never for part of it", () => {
    expect(setup(PLAIN, null).go("next").grant.work).toBeNull()
    const { w, go } = setup((x) => PLAIN(x, "", "[bugs]"), null)
    expect(go("next").repositories[w.repo]).toBe("no-contract")
  })
})
