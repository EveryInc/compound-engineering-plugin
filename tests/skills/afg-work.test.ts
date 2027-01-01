import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { ago, store, cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

describe("own work", () => {
  function own(w: World, motion: string, origin?: string, files: Record<string, string> = { "app.rb": "two\n" }) {
    w.begin()
    const job = w.run(["job", "--token", w.token, "--motion", motion, "--what", "x", "--opens-pr", ...(origin ? ["--origin", origin] : [])]).json.job
    const head = w.pr(7, files, { login: ME })
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head]).code).toBe(0)
    w.receipts(7, head)
    return head
  }

  test("a forged record for someone else's PR does not count", () => {
    const w = new World().begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: "stranger" })
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    writeFileSync(file, readFileSync(file, "utf8") + JSON.stringify({ event: "adopt", at: "2026-01-01T00:00:00Z", pr: 7, job, head }) + "\n")
    expect(w.gate().reasons).toContain("author-not-trusted")
  })

  test.each([[ME, undefined]])("a bug asked for by %s", (login, reason) => {
    const w = new World()
    w.w.issues["3"] = { number: 3, user: { login }, state: "open" }
    w.save()
    own(w, "bugs", "issue:3")
    expect(w.gate().reasons ?? []).toEqual(reason ? [reason] : [])
  })

  test("an external origin needs a person even when no requester is identified", () => {
    const w = new World()
    own(w, "bugs", "external")
    expect(w.gate().reasons).toEqual(["origin-not-trusted"])
    const page = w.run(["page", "--pr", "7"]).json
    expect(page.why_you).toEqual(["AFG could not verify that all input to this work came from trusted sources."])
  })

  test("a stranger's comment on a trusted issue also counts as an origin", () => {
    const w = new World()
    w.w.issues["3"] = { number: 3, user: { login: ME }, state: "open" }
    w.w.comments = { 3: [{ user: { login: "stranger" } }] }
    w.save()
    own(w, "bugs", "issue:3")
    expect(w.gate().reasons).toEqual(["origin-not-trusted"])
  })

  test("a red-main repair lands only when it fixes every failing check", () => {
    const w = new World()
    const tip = w.git(w.repo, "rev-parse", "origin/main")
    w.fail(tip)
    own(w, "main-red")
    expect(w.gate().allowed).toBe(true)
    w.fail(tip, "other-check")
    expect(w.gate().reasons).toContain("main-not-green")
  })

  test("a push after the recorded head is not the recorded work", () => {
    const w = new World()
    own(w, "stack")
    w.git(w.repo, "branch", "-D", "pr7")
    w.git(w.repo, "push", "-q", "origin", ":refs/pull/7/head", ":refs/heads/pr7")
    w.pr(7, { "app.rb": "three\n" }, { login: ME })
    expect(w.gate().reasons).toContain("author-not-trusted")
    expect(w.run(["observe"]).json.prs[0].handling).toBe("own-moved")
  })

  test("an own PR never becomes trusted by listing the running account", () => {
    const w = new World(HANDS_OFF + "  - maintainer\n")
    w.pr(7, { "app.rb": "two\n" }, { login: ME })
    expect(w.gate().reasons).toContain("author-not-trusted")
  })

  test("another person's commit on an own PR cannot be recorded", () => {
    const w = new World().begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME }, { })
    w.w.prs[7].api_commits[0].author.login = "stranger"
    w.save()
    const adopt = (h: string) => w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", h]).json.reasons
    expect(adopt(head)).toEqual(["commit-not-attributed"])
    expect(adopt("a".repeat(40))).toEqual(["head-moved"])
  })

  test("recording a PR again under an internal job keeps its untrusted origin", () => {
    const w = new World()
    w.w.issues["3"] = { number: 3, user: { login: "stranger" }, state: "open" }
    w.save()
    const head = own(w, "bugs", "issue:3")
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head])
    expect(w.gate().reasons).toEqual(["origin-not-trusted"])
  })

  test.each(["api_comments", "api_reviews"])("a stranger's %s after the work began caps it", (what) => {
    const w = new World()
    own(w, "stack")
    expect(w.gate().allowed).toBe(true)
    w.w.prs[7][what] = [{ user: { login: "stranger" } }]
    w.save()
    expect(w.gate().reasons).toEqual(["origin-not-trusted"])
  })

  test("outside reports are never internal", () => {
    const w = new World().begin()
    const job = (o: string) => w.run(["job", "--token", w.token, "--motion", "bugs", "--what", "x", "--origin", o]).json
    expect(job("internal").reasons).toEqual(["origin-missing"])
    expect(job("external").origin_trusted).toBe(false)
  })

  test("a repair must also turn the failed workflow green", () => {
    const w = new World()
    const tip = w.git(w.repo, "rev-parse", "origin/main")
    w.fail(tip)
    const head = own(w, "main-red")
    const flow = (conclusion: string) => [{ name: "CI", event: "push", status: "completed", conclusion }]
    w.w.flows = { [tip]: flow("failure") }
    w.save()
    expect(w.gate().reasons).toEqual(["main-not-green"])
    w.w.flows[head] = flow("success")
    w.save()
    expect(w.gate().allowed).toBe(true)
  })

  test("a skipped check does not count as repaired", () => {
    const w = new World()
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    const head = own(w, "main-red")
    w.w.checks[head] = [{ name: "ci", status: "completed", conclusion: "skipped" }, { name: "x", status: "completed", conclusion: "success" }]
    w.save()
    expect(w.gate().reasons).toContain("main-not-green")
  })

  test("a person's merge of recorded work is a clean landing, and a closed PR is not", () => {
    const w = new World(HANDS_OFF.replace("hands-off", "balanced"))
    const head = own(w, "stack")
    w.run(["end", "--token", w.token])
    w.git(w.repo, "push", "-q", "origin", `${head}:main`)
    Object.assign(w.w.prs[7], { state: "MERGED", mergeCommit: { oid: head } })
    w.save()
    w.begin()
    expect(w.run(["digest"]).json.land).toMatchObject([{ pr: 7, motion: "stack", by: "person" }])
  })

  test("a squashed revert that names the PR resets earning", () => {
    const w = new World(HANDS_OFF.replace("hands-off", "balanced")).begin()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    writeFileSync(file, [1, 2, 3, 4, 5].map((i) =>
      JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", motion: "stack", pr: i, merge_sha: `${i}`.repeat(40) })).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels.stack).toBe("merge")
    w.git(w.repo, "commit", "-q", "--allow-empty", "-m", "Revert it\n\nReverts o/r#3")
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["policy"]).json.levels.stack).toBe("babysit")
  })

  test("an unreadable PR at the start of a run does not hold the lease", () => {
    const w = new World()
    own(w, "stack")
    w.run(["end", "--token", w.token])
    w.w.view_fails = true
    w.save()
    expect(w.run(["begin"]).json.token).toBeTruthy()
  })

  test("reverting an older landing resets earning", () => {
    const w = new World(HANDS_OFF.replace("hands-off", "balanced")).begin()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    writeFileSync(file, [1, 2, 3, 4, 5, 6].map((i) =>
      JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", motion: "stack", merge_sha: `${i}`.repeat(40) })).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels.stack).toBe("merge")
    w.git(w.repo, "commit", "-q", "--allow-empty", "-m", `Revert\n\nThis reverts commit ${"1".repeat(40)}.`)
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["policy"]).json.levels.stack).toBe("babysit")
  })

  test("a damaged ledger denies instead of forgetting", () => {
    const w = new World()
    w.ready()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    writeFileSync(file, readFileSync(file, "utf8") + "{\n")
    expect(w.run(["gate", "--pr", "7"]).code).toBe(3)
  })

  test("work started under another motion is not a red-main repair", () => {
    const w = new World()
    own(w, "stack")
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(w.gate().reasons).toEqual(["main-not-green"])
  })

  test("five clean landings raise a motion to its ceiling", () => {
    const w = new World(HANDS_OFF.replace("hands-off", "balanced"))
    w.begin()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const land = (i: number) => JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", motion: "stack", merge_sha: `${i}`.repeat(40) })
    writeFileSync(file, [1, 2, 3, 4].map(land).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels.stack).toBe("babysit")
    writeFileSync(file, [1, 2, 3, 4, 5].map(land).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels).toMatchObject({ stack: "merge", bugs: "babysit" })
  })
})

test("checks take turns on one machine", async () => {
  // With a meeting place, each waits inside for the other, so both finish only when they run together.
  const check = HANDS_OFF.replace("  - { run: true }", () => "  - run: echo s >> $HOME/turns; if [ -d $HOME/meet ]; then touch $HOME/meet/$$; n=0; until [ $(ls $HOME/meet | wc -l) -ge 2 ]; do n=$((n+1)); [ $n -lt 15 ] || { rm $HOME/meet/$$; exit 1; }; sleep 1; done; else sleep 4; fi; echo e >> $HOME/turns")
  const w = new World(check)
  const u = new World(check)
  u.env.AFG_TURN_DIR = w.env.AFG_TURN_DIR
  u.env.HOME = w.env.HOME
  for (const x of [w, u]) {
    x.begin()
    x.pr(7, { "app.rb": "two\n" })
  }
  const go = (x: World) => Bun.spawn(["python3", SCRIPT, "test", "--token", x.token, "--pr", "7"], { cwd: x.repo, env: x.env as any, stdout: "ignore", stderr: "ignore" }).exited
  expect(await Promise.all([go(w), go(u)])).toEqual([0, 0])
  expect(readFileSync(path.join(w.env.HOME!, "turns"), "utf8").trim().split("\n")).toEqual(["s", "e", "s", "e"])
  // With processors to spare the second does not wait.
  for (const x of [w, u]) x.env.AFG_SPARE_LIMIT = "100000"
  mkdirSync(path.join(w.env.HOME!, "meet"))
  expect(await Promise.all([go(w), go(u)])).toEqual([0, 0])
})

test("the line is first come first served, and a place left by a dead process is skipped", async () => {
  const w = new World()
  const line = path.join(w.env.AFG_TURN_DIR!, `afg-line-${process.getuid!()}.lock.d`)
  mkdirSync(line)
  writeFileSync(path.join(line, "00000000000000000001-999999"), "")
  expect(w.run(["turn", "--run", "test -f app.rb"]).json).toEqual({ ok: true, exit: 0 })
  expect(readdirSync(line)).toEqual([])
  writeFileSync(path.join(line, `00000000000000000001-${process.pid}`), "")
  const waiting = Bun.spawn(["python3", SCRIPT, "turn", "--run", "true"], { cwd: w.repo, env: w.env as any, stdout: "ignore", stderr: "ignore" })
  await Bun.sleep(2500)
  expect(waiting.exitCode).toBeNull()
  waiting.kill()
  // An unawaited child stays a zombie, which the test runner reads as a lost exit.
  await waiting.exited
})

test("cleanup and startup preserve an unowned checkout with a temporary directory name", () => {
  const w = new World().begin()
  const parent = path.join(w.root, "afg-test-fixture")
  const tree = path.join(parent, "tree")
  w.git(w.repo, "worktree", "add", "-q", "--detach", tree, "origin/main")
  const note = path.join(tree, "notes.txt")
  writeFileSync(note, "unfinished")
  utimesSync(parent, 1, 1)

  const preview = w.run(["clean", "--token", w.token, "--dry-run"])
  expect(preview.code).toBe(0)
  expect(preview.json.removed).toEqual([])
  expect(preview.json.candidates).not.toContain(tree)
  expect(w.run(["clean", "--token", w.token]).code).toBe(0)
  expect(w.run(["end", "--token", w.token]).code).toBe(0)
  w.begin()
  expect(readFileSync(note, "utf8")).toBe("unfinished")
  expect(w.git(w.repo, "worktree", "list", "--porcelain")).toContain(`worktree ${tree}\n`)
})

test("clean removes what landed work left, and nothing else", () => {
  const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
  const make = (name: string, file: string) => {
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "fetch", "-q", "origin")
    const tree = path.join(w.root, name)
    w.git(w.repo, "worktree", "add", "-q", "-b", name, tree, "origin/main")
    writeFileSync(path.join(tree, file), "two\n")
    w.git(tree, "add", "-A")
    w.git(tree, "commit", "-q", "-m", name)
    const sha = w.git(tree, "rev-parse", "HEAD")
    if (name === "landed") {
      w.git(w.repo, "worktree", "add", "-q", "-b", "checking", path.join(w.root, "afg-check-fixture", "tree"), sha)
    }
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    return { job, sha, tree }
  }
  const land = (x: { job: string; sha: string }) => {
    w.run(["test", "--token", w.token, "--sha", x.sha])
    w.run(["review", "--token", w.token, "--sha", x.sha], w.reviewJson(x.sha))
    expect(w.run(["direct", "--token", w.token, "--sha", x.sha, "--job", x.job]).json.landed).toBe(x.sha)
  }
  const landed = make("landed", "a.rb")
  land(landed)
  const preview = w.run(["clean", "--token", w.token, "--dry-run"]).json
  expect(preview.removed).toEqual([])
  expect(preview.candidates).toEqual([landed.tree, "refs/heads/landed"])
  expect(existsSync(landed.tree)).toBe(true)
  expect(w.git(w.repo, "rev-parse", "refs/heads/landed")).toBe(landed.sha)

  const dirty = make("dirty", "b.rb")
  land(dirty)
  writeFileSync(path.join(dirty.tree, "notes.txt"), "mine")
  const open = make("open", "c.rb")
  w.git(w.repo, "worktree", "add", "-q", "-b", "theirs", path.join(w.root, "theirs"), "origin/main~1")
  const checking = path.join(w.root, "afg-check-fixture", "tree")
  const previewAll = w.run(["clean", "--token", w.token, "--dry-run"]).json
  expect(previewAll.removed).toEqual([])
  expect(previewAll.candidates).not.toContain(checking)
  expect(previewAll.candidates).not.toContain("refs/heads/checking")
  const r = w.run(["clean", "--token", w.token]).json
  expect(r.removed).toEqual([landed.tree, "refs/heads/landed"])
  expect(r.left).toEqual([{ worktree: dirty.tree, head: dirty.sha }])
  expect(w.git(w.repo, "branch", "--format=%(refname:short)").split("\n").sort()).toEqual(["checking", "dirty", "main", "open", "theirs"])
  expect(readFileSync(path.join(open.tree, "c.rb"), "utf8")).toBe("two\n")
})

test("clean removes the branch a landed merge joined, and nobody's work on the tip", () => {
  const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\nautonomous_merge_method: merge\n").begin()
  const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
  const work = path.join(w.root, "work")
  w.git(w.repo, "worktree", "add", "-q", "-b", "work", work, "origin/main")
  w.git(w.repo, "worktree", "add", "-q", "-b", "theirs", path.join(w.root, "theirs"), "origin/main")
  writeFileSync(path.join(work, "a.rb"), "two\n")
  w.git(work, "add", "-A")
  w.git(work, "commit", "-q", "-m", "work")
  const join = path.join(w.root, "join")
  w.git(w.repo, "worktree", "add", "-q", "--detach", join, "origin/main")
  w.git(join, "merge", "-q", "--no-ff", "-m", "Merge work", "work")
  const sha = w.git(join, "rev-parse", "HEAD")
  const source = w.git(work, "rev-parse", "HEAD")
  expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", source]).code).toBe(0)
  // A failed push of the source left an intent, but did not move the default branch.
  appendFileSync(store(w), JSON.stringify({ event: "land-intent", at: ago(0), sha: source, head: source, base: w.git(work, "rev-parse", "HEAD^"), motion: "stack" }) + "\n")
  w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
  w.run(["test", "--token", w.token, "--sha", sha])
  w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
  expect(w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]).json.landed).toBe(sha)
  const recorded = readFileSync(store(w), "utf8").trim().split("\n").map((line) => JSON.parse(line))
  expect(recorded.filter((r) => r.event === "land")).toMatchObject([{ sha, by: "script" }])
  // Old ledgers recorded both adoptions as landings, sometimes with the source first.
  const legacy = { event: "land", at: ago(0), sha: source, head: source, merge_sha: source, motion: "stack", by: "person" }
  const merge = recorded.findIndex((r) => r.event === "land")
  recorded.splice(merge, 0, legacy)
  writeFileSync(store(w), recorded.map((r) => JSON.stringify(r)).join("\n") + "\n")
  expect(w.run(["digest", "--full"]).json.land).toMatchObject([{ sha, by: "script" }])
  expect(w.run(["clean", "--token", w.token]).json.removed.sort()).toEqual([join, work, "refs/heads/work"].sort())
  // Before the ledger stored joined branches, only the commit graph identified the source.
  for (const r of recorded) delete r.joined
  legacy.by = "script"
  writeFileSync(store(w), recorded.map((r) => JSON.stringify(r)).join("\n") + "\n")
  expect(w.run(["digest", "--full"]).json.land).toMatchObject([{ sha, by: "script" }])
  expect(w.git(w.repo, "branch", "--format=%(refname:short)").split("\n").sort()).toEqual(["main", "theirs"])

  const shallow = path.join(w.root, "shallow")
  w.git(w.root, "clone", "-q", "--no-local", "--depth=1", path.join(w.root, "origin.git"), shallow)
  const ledger = readFileSync(store(w), "utf8")
  w.repo = shallow
  w.git(shallow, "remote", "set-url", "origin", "https://github.com/o/r.git")
  w.write(".context/compound-engineering/afg/ledger.jsonl", ledger)
  expect(w.run(["digest", "--full"]).json.land).toMatchObject([{ sha, by: "script" }])
  const old = recorded.map((r) => ({ ...r, at: ago(72) }))
  // Both historical commit objects can be missing from another clone.
  const other = new World(HANDS_OFF.replace("hands-off", "balanced"))
  const rejection = { event: "rejected", at: ago(48), pr: 9, motion: "stack" }
  const pr = { event: "land", at: ago(0), motion: "stack", pr: 8, merge_sha: other.head(), by: "person" }
  other.write(".context/compound-engineering/afg/ledger.jsonl", [...old, rejection, pr].map((r) => JSON.stringify(r)).join("\n") + "\n")
  expect(other.run(["digest", "--hours", "24", "--full"]).json.land).toEqual([pr])
  expect(other.run(["policy"]).json.levels?.stack).toBe("babysit")
})

test("a merge that joins the default branch's tip does not claim what sits on it", () => {
  const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
  const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
  const work = path.join(w.root, "work")
  w.git(w.repo, "worktree", "add", "-q", "-b", "work", work, "origin/main")
  writeFileSync(path.join(work, "a.rb"), "two\n")
  w.git(work, "add", "-A")
  w.git(work, "commit", "-q", "-m", "work")
  w.write("b.rb", "x\n")
  w.commit("tip", ["b.rb"])
  w.git(w.repo, "push", "-q", "origin", "main")
  w.git(w.repo, "fetch", "-q", "origin")
  w.git(w.repo, "worktree", "add", "-q", "-b", "theirs", path.join(w.root, "theirs"), "origin/main")
  w.git(work, "merge", "-q", "--no-ff", "-m", "Merge tip", "origin/main")
  w.run(["adopt", "--token", w.token, "--job", job, "--sha", w.git(work, "rev-parse", "HEAD")])
  const adopt = readFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.event === "adopt").at(-1)
  expect(adopt.joined).toEqual({})
})

test("room ends when a job could start", () => {
  const w = new World().begin()
  const room = () => w.run(["room", "--token", w.token, "--timeout", "1"]).json
  expect(room()).toEqual({ room: 2 })
  w.env.AFG_LOAD_LIMIT = "0"
  expect(room().reasons).toEqual(["no-room-yet"])
})

describe("a job that waits for a place", () => {
  const PLAIN = ["--motion", "stack", "--what", "x"]
  const rows = (w: World) => readFileSync(store(w), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.event === "job")
  const state = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/state.json")
  const give = (w: World, jobs: number, expires_at = "2999-01-01T00:00:00Z") =>
    writeFileSync(path.join(w.repo, ".context/compound-engineering/afg/allowance.json"), JSON.stringify({ version: 1, jobs, expires_at }))
  const ledgerRow = (w: World, r: any) => appendFileSync(store(w), JSON.stringify({ at: new Date().toISOString().replace(/\.\d+Z/, "Z"), ...r }) + "\n")

  // Runs one command on a clock that only its own sleeps move. `tick` happens during the nth sleep and may
  // set `busy` or run another command with sub(). Each sleep fails when the store lock is held.
  function sim(w: World, args: string[], tick = "pass", busy = "True") {
    const r = spawnSync("python3", ["-c", `
import sys, os, json, fcntl, subprocess, contextlib, io, types
from datetime import timedelta
sys.path.insert(0, os.path.dirname(sys.argv[1]))
import autonomous as m
script, args = sys.argv[1], sys.argv[2:]
at, n, slept, seen = m.now(), 0, [], []
busy = ${busy}
m.now = lambda: at
m.machine_busy = lambda: busy
store = os.path.join(os.getcwd(), ".context/compound-engineering/afg")
def sub(*a):
    return subprocess.run([sys.executable, script, *a], capture_output=True, text=True)
def sleep(s):
    global at, n, busy
    n += 1
    at += timedelta(seconds=s)
    slept.append(s)
    with open(os.path.join(store, "lock")) as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    seen.append(json.load(open(os.path.join(store, "state.json"))).get("at"))
    ${tick}
# Only the script's own clock: subprocess polls a slow child with time.sleep too.
m.time = types.SimpleNamespace(**{**vars(m.time), "sleep": sleep})
out = io.StringIO()
sys.argv = [script, *args]
with contextlib.redirect_stdout(out):
    code = m.main()
print(json.dumps({"code": code, "json": json.loads(out.getvalue()), "slept": slept, "beats": len(set(seen))}))
`, SCRIPT, ...args], { cwd: w.repo, env: w.env, encoding: "utf8", timeout: 50_000 })
    try { return JSON.parse(r.stdout) } catch { throw new Error(r.stdout + r.stderr) }
  }
  const wait = (w: World, tick?: string, busy?: string, more: string[] = PLAIN, seconds = "7000") =>
    sim(w, ["job", "--token", w.token, "--wait", seconds, ...more], tick, busy)

  test("starts in the same step once the machine is no longer busy, and keeps the lease meanwhile", () => {
    const w = new World().begin()
    const r = wait(w, "busy = n < 100")
    expect(r.json.job).toBeString()
    expect(rows(w).map((x) => x.job)).toEqual([r.json.job])
    expect(r.slept).toHaveLength(100)
    expect(r.beats).toBeGreaterThanOrEqual(4)
  })

  test.each([["the machine's limit", null], ["the allowance", 2]])("starts when another job ends under %s, with no second command", (_n, jobs) => {
    const w = new World().begin()
    if (jobs) give(w, jobs)
    const first = w.run(["job", "--token", w.token, ...PLAIN]).json.job
    w.run(["job", "--token", w.token, ...PLAIN])
    const r = wait(w, `n == 3 and sub("job-end", "--token", "${w.token}", "--job", "${first}", "--why", "x")`, "False")
    expect(r.json.job).toBeString()
    expect(r.slept).toHaveLength(3)
  })

  test("that never finds one says why and records nothing", () => {
    const w = new World().begin()
    const r = wait(w, "pass", "True", PLAIN, "60")
    expect(r).toMatchObject({ code: 1, json: { reasons: ["machine-busy"] } })
    expect(r.slept).toEqual([15, 15, 15, 15])
    expect(rows(w)).toEqual([])
  })

  test("a repair does not wait for a busy machine", () => {
    const w = new World().begin()
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    const r = wait(w, "pass", "True", ["--motion", "main-red", "--what", "x"])
    expect(r.json.job).toBeString()
    expect(r.slept).toEqual([])
  })

  test.each<[string, string, string[], (w: World) => void, string]>([
    ["a motion that is off", HANDS_OFF, ["--motion", "create", "--what", "x"], () => {}, "motion-off"],
    ["a missing origin", HANDS_OFF, ["--motion", "bugs", "--what", "x"], () => {}, "origin-missing"],
    ["an idea nobody parked", HANDS_OFF, [...PLAIN, "--origin", "idea:x"], () => {}, "origin-unknown"],
    ["a question for the owner", HANDS_OFF, [...PLAIN, "--origin", "idea:x"], (w) => ledgerRow(w, { event: "park", item: "idea:x", needs: "fact" }), "owner-decides"],
    ["an unfinished job for the same report", HANDS_OFF, [...PLAIN, "--origin", "issue:1"], (w) => { w.w.issues["1"] = { number: 1, user: { login: ME } }; w.save(); ledgerRow(w, { event: "job", job: "j", motion: "stack", origin: "issue:1", opens_pr: true }) }, "job-unfinished"],
    ["the hourly cap", HANDS_OFF + "autonomous_jobs_per_hour: 1\n", PLAIN, (w) => ledgerRow(w, { event: "job", job: "j", motion: "stack", origin: "internal" }), "hourly-cap"],
    ["an allowance that expired", HANDS_OFF, PLAIN, (w) => give(w, 3, "2020-01-01T00:00:00Z"), "allowance-expired"],
    ["a main that is not red", HANDS_OFF, ["--motion", "main-red", "--what", "x"], (w) => give(w, 0), "main-not-red"],
    ["a level that opens no PR", HANDS_OFF + "autonomous_overrides:\n  - { motion: stack, max: report }\n", [...PLAIN, "--opens-pr"], () => {}, "level-report"],
    ["the cap on open PRs", HANDS_OFF + "autonomous_open_pr_cap: 1\n", [...PLAIN, "--opens-pr"], (w) => ledgerRow(w, { event: "job", job: "j", motion: "stack", origin: "internal", opens_pr: true }), "open-pr-cap"],
  ])("does not wait behind a busy and full machine for %s", (_n, policy, args, before, reason) => {
    const w = new World(policy).begin()
    for (const job of ["p", "q"]) ledgerRow(w, { event: "job", job, at: new Date(Date.now() - 2 * 3_600_000).toISOString().slice(0, 19) + "Z", motion: "stack", origin: "internal" })
    before(w)
    const r = wait(w, "pass", "True", args)
    expect(r.json.reasons).toEqual([reason])
    expect(r.slept).toEqual([])
    // A repair is never refused for a busy machine, so without waiting it hears first that no place is free.
    if (!args.includes("main-red")) expect(sim(w, ["job", "--token", w.token, ...args]).json.reasons).toEqual([reason])
  })

  test("a local follow-up on the run's own PR still counts that PR against the cap", () => {
    const w = new World(HANDS_OFF + "autonomous_open_pr_cap: 1\n").begin()
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    ledgerRow(w, { event: "job", at: ago(30), job: "first", motion: "stack", origin: "internal", opens_pr: true })
    ledgerRow(w, { event: "adopt", at: ago(30), job: "first", pr: 7, head })
    ledgerRow(w, { event: "park", item: "pr:7", needs: "fact" })
    ledgerRow(w, { event: "job", job: "next", motion: "backlog", origin: "pr:7" })
    ledgerRow(w, { event: "adopt", job: "next", sha: "b".repeat(40) })
    expect(w.run(["job", "--token", w.token, ...PLAIN, "--opens-pr"]).json.reasons).toEqual(["open-pr-cap"])
    expect(w.run(["digest", "--hours", "24"]).json.parked).toEqual([])
  })

  test("reads the settings again, so what was turned off meanwhile does not start", () => {
    const w = new World().begin()
    const r = wait(w, `
    if n == 3:
        busy = False
        open(".compound-engineering/config.local.yaml", "w").write("autonomous_motions: [bugs]\\n")`)
    expect(r.json.reasons).toEqual(["motion-off"])
    expect(r.slept).toHaveLength(3)
    expect(rows(w)).toEqual([])
  })

  test("answers within minutes when a setting is turned off while the machine stays busy", () => {
    const w = new World().begin()
    const r = wait(w, `n == 3 and open(".compound-engineering/config.local.yaml", "w").write("autonomous_motions: [bugs]\\n")`)
    expect(r.json.reasons).toEqual(["motion-off"])
    expect(r.slept.length).toBeLessThanOrEqual(22)
  })

  test("reads main again, so a repair records the tip it starts from", () => {
    const w = new World().begin()
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    give(w, 0)
    w.write("more.rb", "x\n")
    const next = w.commit("more", ["more.rb"])
    w.fail(next)
    const r = wait(w, `
    if n == 3:
        subprocess.run(["git", "push", "-q", "origin", "HEAD:main"], check=True)
        json.dump({"version": 1, "jobs": 3, "expires_at": "2999-01-01T00:00:00Z"}, open(os.path.join(store, "allowance.json"), "w"))`,
      "False", ["--motion", "main-red", "--what", "x"])
    expect(r.json.job).toBeString()
    expect(rows(w)[0].red_tip).toBe(next)
  })

  test.each([
    ["a run that ended", `sub("end", "--token", "TOKEN")`],
    ["a lease that another run took", `json.dump({"token": "other", "at": m.iso(at)}, open(os.path.join(store, "state.json"), "w"))`],
  ])("ends on %s and starts nothing", (_n, lose) => {
    const w = new World().begin()
    const r = wait(w, `\n    if n == 2:\n        ${lose.replace("TOKEN", w.token)}\n    busy = n < 100`)
    expect(r.code).toBe(3)
    expect(r.json.error).toContain("lease-lost")
    expect(r.slept.length).toBeLessThanOrEqual(22)
    expect(rows(w)).toEqual([])
  })

  test("two that wait for the last place do not both take it", async () => {
    const w = new World().begin()
    const first = w.run(["job", "--token", w.token, ...PLAIN]).json.job
    w.run(["job", "--token", w.token, ...PLAIN])
    const asked = () => w.calls().filter((c) => c[1]?.includes("check-runs")).length
    const before = asked()
    const go = async () => {
      const p = Bun.spawn(["python3", SCRIPT, "job", "--token", w.token, "--wait", "15", ...PLAIN], { cwd: w.repo, env: w.env as any, stdout: "pipe", stderr: "ignore" })
      const text = await new Response(p.stdout).text()
      await p.exited
      return text
    }
    const both = [go(), go()]
    // Each has asked GitHub once, so each is inside its first attempt or waits.
    for (let i = 0; i < 160 && asked() < before + 2; i++) await Bun.sleep(50)
    expect(w.run(["job-end", "--token", w.token, "--job", first, "--why", "x"]).code).toBe(0)
    const answers = (await Promise.all(both)).map((x) => JSON.parse(x))
    expect(answers.filter((a) => a.job)).toHaveLength(1)
    expect(answers.filter((a) => a.reasons)).toMatchObject([{ reasons: ["jobs-at-once"], going: [{}, {}] }])
    expect(rows(w)).toHaveLength(3)
  })

  test.each(["-1", "7201"])("refuses to wait %s seconds", (seconds) => {
    const w = new World().begin()
    expect(w.run(["job", "--token", w.token, "--wait", seconds, ...PLAIN]).json.reasons).toEqual(["wait-invalid"])
  })

  test.each<[string, string[], string]>([
    ["nothing else against it", [], "machine-busy"],
    ["no free place either", [], "machine-busy"],
    ["a lasting refusal", ["--origin", "idea:x"], "origin-unknown"],
  ])("without it, a busy machine with %s records nothing and does not renew the lease", (name, more, reason) => {
    const w = new World().begin()
    if (name.startsWith("no free")) give(w, 0)
    const was = JSON.parse(readFileSync(state(w), "utf8"))
    writeFileSync(state(w), JSON.stringify({ ...was, at: "2020-01-01T00:00:00Z" }))
    const ledger = readFileSync(store(w), "utf8")
    w.env.AFG_LOAD_LIMIT = "0"
    expect(w.run(["job", "--token", w.token, ...PLAIN, ...more]).json.reasons).toEqual([reason])
    expect(JSON.parse(readFileSync(state(w), "utf8")).at).toBe("2020-01-01T00:00:00Z")
    expect(readFileSync(store(w), "utf8")).toBe(ledger)
  })

  test("without it, an open PR list that cannot be read leaves a busy machine as the answer", () => {
    const w = new World(HANDS_OFF + "autonomous_open_pr_cap: 1\n").begin()
    w.w.prs = null
    w.save()
    const job = () => w.run(["job", "--token", w.token, ...PLAIN, "--opens-pr"])
    expect(job().code).toBe(3)
    w.env.AFG_LOAD_LIMIT = "0"
    expect(job()).toMatchObject({ code: 1, json: { reasons: ["machine-busy"] } })
  })

  test.each<[string, number | null, number, boolean]>([
    ["no allowance and one going", null, 1, true], ["no allowance and two going", null, 2, false],
    ["an allowance of one and one going", 1, 1, false], ["an allowance of three and two going", 3, 2, true],
    ["an allowance of nothing", 0, 0, false],
  ])("room and job agree with %s", (_n, jobs, going, free) => {
    const w = new World().begin()
    for (let i = 0; i < going; i++) ledgerRow(w, { event: "job", job: `j${i}`, motion: "stack", origin: "internal" })
    if (jobs !== null) give(w, jobs)
    const room = w.run(["room", "--token", w.token, "--timeout", "1"]).json
    if (free) expect(room).toEqual({ room: (jobs ?? 2) - going })
    else expect(room).toMatchObject({ reasons: ["no-room-yet"], going })
    expect(Boolean(w.run(["job", "--token", w.token, ...PLAIN]).json.job)).toBe(free)
  })

  test("room does not wait for an allowance that cannot come back by itself", () => {
    const w = new World().begin()
    give(w, 3, "2020-01-01T00:00:00Z")
    const r = sim(w, ["room", "--token", w.token], "pass", "True")
    expect(r.json.reasons).toEqual(["allowance-expired"])
    expect(r.slept).toEqual([])
  })
})

test("setup can try a check on the tip, which leaves nothing behind", () => {
  const w = new World()
  const r = w.run(["check", "--run", "test -f app.rb", "--run", "echo no; false"])
  expect(r.json).toMatchObject({ ok: false, ran: [{ exit: 0 }, { exit: 1, tail: "no\n" }] })
  expect(w.git(w.repo, "worktree", "list").split("\n")).toHaveLength(1)
})

test("a check cannot be pointed at a service in use by the shell it runs from", () => {
  const w = new World(HANDS_OFF.replace("run: true", "run: env > ../seen; cat ../seen; false"))
  Object.assign(w.env, { DATABASE_URL: "leak", BENCH_DB: "leak", PGHOST: "leak", REDIS_URL: "leak", RAILS_ENV: "leak", AUTH_TOKEN: "leak", KEPT: "kept" })
  w.begin()
  w.pr(7, { "app.rb": "two\n" })
  const log = readFileSync(w.run(["test", "--token", w.token, "--pr", "7"]).json.log, "utf8")
  expect(log).toContain("KEPT=kept")
  expect(log).not.toContain("=leak")
})

describe("guards", () => {
  const CHECK = "if grep -hvxFf allow.eslintignore *.rb; then echo refused; exit 1; fi"
  const settings = (profile = "hands-off") =>
    `autonomous_profile: ${profile}\nautonomous_landing: direct\nautonomous_ci: ignored\nautonomous_checks:\n  - { run: "${CHECK}" }\n`
  const probe = "--- a/app.rb\n+++ b/app.rb\n@@ -1 +1 @@\n-two\n+three\n"

  function change(team: string, extra: Record<string, string> = {}) {
    const w = new World(team.replaceAll("allow.eslintignore", ".eslintignore")).begin()
    const job = w.run(["job", "--token", w.token, "--motion", "main-red", "--what", "x"]).json.job
      ?? w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    const files: Record<string, string> = { "app.rb": "two\n", ".eslintignore": "one\ntwo\n", ...extra }
    for (const [p, t] of Object.entries(files)) w.write(p, t)
    const sha = w.commit("guard", Object.keys(files))
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha]).code).toBe(0)
    const tested = w.run(["test", "--token", w.token, "--sha", sha]).json
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha, { scope: { base: w.git(w.repo, "rev-parse", "origin/main"), head_sha: sha, files_changed: Object.keys(files).length } }))
    const verdict = { head_sha: sha, reviewer: "fresh worker", reason: "r", narrow: true, probe_is_real: true, probe, expect: "refused", check: CHECK.replaceAll("allow.eslintignore", ".eslintignore") }
    return {
      w, tested,
      guard: (over: any = {}) => w.run(["guard", "--token", w.token, "--sha", sha, "--file", ".eslintignore"], { ...verdict, ...over }),
      go: () => w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]),
    }
  }

  test("hands-off lands its own guard change only once a probe is caught", () => {
    const c = change(settings())
    expect(c.tested.ok).toBe(true)
    expect(c.go().json.reasons).toEqual(["guard-missing"])
    expect(c.guard().json.ok).toBe(true)
    expect(c.go().json.landed).toBeTruthy()
    expect(c.w.run(["digest"]).json.guards).toHaveLength(1)
  })

  test.each([
    ["a guard that no longer catches anything", { ".eslintignore": "one\ntwo\nthree\n" }, {}, "probe-not-caught"],
    ["a guard the reviewer finds wide", {}, { narrow: false }, "guard-not-narrow"],
    ["a probe the reviewer calls unreal", {}, { probe_is_real: false }, "probe-not-real"],
    ["a failure for another reason", {}, { expect: "some other text" }, "probe-not-caught"],
  ])("%s does not land", (_n, files, over, reason) => {
    const c = change(settings(), files as Record<string, string>)
    expect(c.guard(over).json.reasons).toContain(reason)
    expect(c.go().json.reasons).toEqual(["guard-failed"])
  })

  test.each([
    ["edits the guard", { probe: "--- a/.eslintignore\n+++ b/.eslintignore\n@@ -1,2 +1 @@\n-one\n two\n" }, "probe-touches-a-judge"],
    ["edits a test", { probe: "--- /dev/null\n+++ b/test/a.test.rb\n@@ -0,0 +1 @@\n+x\n" }, "probe-touches-a-judge"],
    ["adds a symlink", { probe: "diff --git a/out b/out\nnew file mode 120000\n--- /dev/null\n+++ b/out\n@@ -0,0 +1 @@\n+/tmp\n\\ No newline at end of file\n" }, "probe-changes-a-mode"],
    ["does not apply", { probe: "nonsense" }, "probe-does-not-apply"],
    ["was written for another head", { head_sha: "0".repeat(40) }, "head-moved"],
    ["names a check of its own", { check: "echo refused; false" }, "check-unknown"],
  ])("a probe that %s is refused", (_n, over, reason) => {
    const c = change(settings())
    expect(c.guard().json.ok).toBe(true)
    expect(c.guard(over).json.reasons).toEqual([reason])
    // A refused verdict about this commit replaces the one before it; a call that names something else says nothing.
    if (reason.startsWith("probe")) expect(c.go().json.reasons).toEqual(["guard-failed"])
  })

  test.each([
    ["below hands-off", settings("balanced"), {}],
    ["when the owner keeps the file", settings() + "autonomous_judges:\n  - .eslintignore\n", {}],
    ["beside another protected file", settings(), { "db/migrate/1_x.rb": "x\n" }],
  ])("a guard waits for a person %s", (_n, team, extra) => {
    const c = change(team, extra as Record<string, string>)
    expect(c.tested.reasons).toEqual(["hard-limit"])
    expect(c.guard().json.reasons).toEqual(["hard-limit"])
    expect(c.go().json.reasons).toContain("hard-limit")
  })
})

test.each<[string, string[], string[] | null, string[]]>([
  ["stack", [], ["lfg"], []],
  ["stack", ["ce-optimize"], ["lfg"], []],
  ["stack", ["lfg"], null, ["lfg"]],
  ["climb", ["ce-optimize"], null, ["ce-optimize"]],
  ["climb", ["ce-work", "ce-simplify-code"], ["ce-optimize", "lfg"], []],
  // The plugin's own name for a callee is that callee. Nothing else is.
  ["stack", ["compound-engineering:lfg", "compound-engineering:ce-work"], null, ["compound-engineering:ce-work", "lfg"]],
  ["stack", ["compound-engineering:lfg", "lfg"], null, ["lfg"]],
  ["climb", ["compound-engineering:ce-optimize"], null, ["ce-optimize"]],
  ["stack", ["compound-engineering:ce-work"], ["lfg"], []],
  ["stack", ["compound-engineering:compound-engineering:lfg"], ["lfg"], []],
  ["stack", ["compound-engineering:lfg "], ["lfg"], []],
  ["stack", ["Compound-Engineering:lfg"], ["lfg"], []],
  ["stack", ["my-compound-engineering:lfg"], ["lfg"], []],
])("a %s job built through %p", (motion, via, callees, recorded) => {
  const w = new World(HANDS_OFF + "autonomous_motions: [stack, climb]\n").begin()
  w.noVia = true
  const job = w.run(["job", "--token", w.token, "--motion", motion as string, "--what", "x", "--opens-pr", "--decision", "If it is faster we keep it, otherwise we drop it"]).json.job
  const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
  const adopt = (v: string[]) => w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head, ...v.flatMap((x) => ["--via", x])]).json
  const r = adopt(via as string[])
  if (callees) expect(r).toMatchObject({ reasons: ["callee-missing"], callees })
  else {
    expect(r.job).toBe(job)
    expect(adopt([]).job).toBe(job)
    expect(w.run(["digest"]).json.skills[job]).toEqual(recorded)
  }
})
