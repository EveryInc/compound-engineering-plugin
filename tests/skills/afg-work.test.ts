import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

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

  test("an unrecorded PR by the same account is not its own work", () => {
    const w = new World()
    w.pr(7, { "app.rb": "two\n" }, { login: ME })
    expect(w.gate().reasons).toContain("author-not-trusted")
  })

  test("a forged record for someone else's PR does not count", () => {
    const w = new World().begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: "stranger" })
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    writeFileSync(file, readFileSync(file, "utf8") + JSON.stringify({ event: "adopt", at: "2026-01-01T00:00:00Z", pr: 7, job, head }) + "\n")
    expect(w.gate().reasons).toContain("author-not-trusted")
  })

  test.each([[ME, undefined], ["stranger", "origin-not-trusted"]])("a bug asked for by %s", (login, reason) => {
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

  test("five clean landings raise a motion to its ceiling and a revert resets it", () => {
    const w = new World(HANDS_OFF.replace("hands-off", "balanced"))
    w.begin()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const land = (i: number) => JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", motion: "stack", merge_sha: `${i}`.repeat(40) })
    writeFileSync(file, [1, 2, 3, 4].map(land).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels.stack).toBe("babysit")
    writeFileSync(file, [1, 2, 3, 4, 5].map(land).join("\n") + "\n")
    expect(w.run(["policy"]).json.levels).toMatchObject({ stack: "merge", bugs: "babysit" })
    w.git(w.repo, "commit", "-q", "--allow-empty", "-m", `Revert\n\nThis reverts commit ${"5".repeat(40)}.`)
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["policy"]).json.levels.stack).toBe("babysit")
  })
})

test("checks take turns on one machine, and a swamped machine starts no job", async () => {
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
  w.env.AFG_LOAD_LIMIT = "0"
  expect(w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.reasons).toEqual(["machine-busy"])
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
  w.env.AFG_LOAD_LIMIT = "100000"
  for (const _ of [1, 2]) w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"])
  expect(room()).toMatchObject({ reasons: ["no-room-yet"], going: 2 })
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
    ["an allowance of three and three going", 3, 3, false], ["an allowance of nothing", 0, 0, false],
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
  ["stack", ["compound-engineering:ce-optimize"], ["lfg"], []],
  ["stack", ["compound-engineering:ce-work"], ["lfg"], []],
  ["stack", ["compound-engineering:"], ["lfg"], []],
  ["stack", ["compound-engineering:compound-engineering:lfg"], ["lfg"], []],
  ["stack", ["compound-engineering:lfg "], ["lfg"], []],
  ["stack", ["Compound-Engineering:lfg"], ["lfg"], []],
  ["stack", ["other:lfg"], ["lfg"], []],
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

describe("a review after a rebase", () => {
  function moved(files: Record<string, string>, change = "two\n", review: any = {}, back = false, start = "two\n", before?: string) {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    if (before) {
      w.write("lib/app.rb", before)
      w.commit("before", ["lib/app.rb"])
      w.git(w.repo, "push", "-q", "origin", "main")
    }
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    const commit = (text: string) => {
      w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
      w.write("lib/app.rb", text)
      const sha = w.commit("work", ["lib/app.rb"])
      w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
      w.run(["test", "--token", w.token, "--sha", sha])
      return sha
    }
    const first = commit(start)
    w.run(["review", "--token", w.token, "--sha", first], w.reviewJson(first, review))
    w.git(w.repo, "checkout", "-q", "main")
    for (const [p, t] of Object.entries(files)) w.write(p, t)
    w.commit("other", Object.keys(files))
    w.git(w.repo, "config", "log.showSignature", "true")
    if (back) w.git(w.repo, "revert", "--no-edit", "HEAD")
    w.git(w.repo, "push", "-q", "origin", "main")
    const second = commit(change)
    const result = w.run(["direct", "--token", w.token, "--sha", second, "--job", job]).json
    return { ...result, w, first }
  }

  test("still counts for the same change beside unrelated work and appears in the audit after landing", () => {
    const { w, first, landed } = moved({ "docs/a.md": "x\n" })
    expect(landed).toBeTruthy()
    const [report] = w.run(["audit", "--token", w.token]).json.jobs
    expect(report.head).toBe(landed)
    expect(report.review).toMatchObject({ carried_from: first })
  })
  test.each([
    ["the change differs", { "docs/a.md": "x\n" }, "three\n", {}, "review-missing", false],
    ["its neighbours moved", { "lib/b.rb": "x\n" }, "two\n", {}, "review-missing", false],
    ["something below it moved", { "lib/app/b.rb": "x\n" }, "two\n", {}, "review-missing", false],
    ["its neighbours moved and came back", { "lib/b.rb": "x\n" }, "two\n", {}, "review-missing", true],
    ["it was not clean", { "docs/a.md": "x\n" }, "two\n", { verdict: "Not ready" }, "review-missing", false],
  ])("is asked again when %s", (_n, files, change, review, reason, back) => {
    expect(moved(files as Record<string, string>, change as string, review, !!back).reasons).toEqual([reason])
  })
  test("a commit the tip moved past says so to every step, and nothing is recorded for it", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
    w.write("app.rb", "two\n")
    const sha = w.commit("work", ["app.rb"])
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    w.run(["test", "--token", w.token, "--sha", sha])
    const clean = w.reviewJson(sha), refusal = w.reviewJson(sha, { verdict: "Not ready" })
    w.git(w.repo, "checkout", "-q", "main")
    w.write("docs/a.md", "x\n")
    w.commit("other", ["docs"])
    w.git(w.repo, "push", "-q", "origin", "main")
    const before = readFileSync(store(w), "utf8")
    for (const cmd of [["test", "--sha", sha], ["direct", "--sha", sha, "--job", job]])
      expect(w.run([cmd[0]!, "--token", w.token, ...cmd.slice(1)]).json.reasons).toEqual(["base-moved"])
    for (const said of [clean, refusal]) expect(w.run(["review", "--token", w.token, "--sha", sha], said).json.reasons[0]).toBe("base-moved")
    expect(readFileSync(store(w), "utf8")).toBe(before)
    w.w.published = [sha]
    w.save()
    expect(w.run(["test", "--token", w.token, "--sha", sha]).json.reasons).toEqual(["author-not-trusted"])
  })

  test("is asked again when the same lines go elsewhere in the file, which patch-id does not see", () => {
    const at = (n: number) => "same\n".repeat(n) + "new\n" + "same\n".repeat(60 - n)
    expect(moved({ "docs/a.md": "x\n" }, at(40), {}, false, at(10), "same\n".repeat(60)).reasons).toEqual(["review-missing"])
  })
})

test("parking says what was tried", () => {
  const w = new World().begin()
  const r = w.run(["park", "--token", w.token, "--item", "main:x", "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", " "])
  expect(r.json.reasons).toEqual(["nothing-tried"])
})

test("a PR is parked for authority only when something a person must supply refuses it", () => {
  const park = (w: World, ...more: string[]) => {
    w.w.issues["7"] = { number: 7, updated_at: "2026-01-01T00:00:00Z" }
    w.save()
    return w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--why", "x", "--recommend", "y", "--needs", "authority", "--tried", "z", ...more]).json
  }
  const ready = new World()
  ready.ready()
  expect(park(ready).reasons).toEqual(["nothing-refuses"])
  ready.fail(ready.git(ready.repo, "rev-parse", "origin/main"))
  expect(park(ready)).toMatchObject({ reasons: ["nothing-refuses"], gate: ["main-not-green"] })
  expect(park(ready, "--instruction", "short").reasons).toEqual(["instruction-missing"])
  expect(park(ready, "--instruction", "The owner merges every change to pricing.").parked).toBe("pr:7")
  const theirs = new World()
  theirs.ready()
  theirs.w.prs[7].mergeable = "CONFLICTING"
  theirs.save()
  expect(park(theirs).parked).toBe("pr:7")
  const limited = new World()
  limited.begin().pr(7, { "app/policies/user_policy.rb": "x\n" })
  expect(limited.gate().reasons).toContain("hard-limit")
  expect(park(limited).parked).toBe("pr:7")
})

describe("direct landing", () => {
  function direct(w: World, motion = "stack") {
    w.begin()
    const job = w.run(["job", "--token", w.token, "--motion", motion, "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    w.write("app.rb", "two\n")
    const sha = w.commit("work", ["app.rb"])
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    w.run(["test", "--token", w.token, "--sha", sha])
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
    return { sha, job, go: () => w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]) }
  }

  test("is off by default", () => {
    expect(direct(new World()).go().json.reasons).toEqual(["direct-off"])
  })

  test("fast-forwards the exact tested commit when enabled", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    expect(d.go().json.landed).toBe(d.sha)
    expect(w.git(path.join(w.root, "origin.git"), "rev-parse", "main")).toBe(d.sha)
  })

  test("without CI a repair can start on an unknown main, and still needs its own receipts", () => {
    const start = (more: string) => {
      const w = new World(HANDS_OFF + more)
      w.w.checks[w.head()] = []
      w.save()
      w.begin()
      return w.run(["job", "--token", w.token, "--motion", "main-red", "--what", "x"]).json
    }
    expect(start("autonomous_landing: direct\nautonomous_ci: ignored\n").job).toBeTruthy()
    expect(start("autonomous_landing: direct\n").reasons).toEqual(["main-not-red"])
    expect(start("").reasons).toEqual(["main-not-red"])
  })

  test.each([["only joins", false, undefined], ["adds something", true, "not-one-merged-commit"]])("a merge commit that %s", (_n, adds, reason) => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\nautonomous_merge_method: merge\n").begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    w.write("app.rb", "two\n")
    w.commit("work", ["app.rb"])
    w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
    w.git(w.repo, "merge", "-q", "--no-ff", "-m", "Merge work", "work")
    if (adds) {
      w.write("app.rb", "three\n")
      w.git(w.repo, "commit", "-q", "-a", "--amend", "--no-edit")
    }
    const sha = w.head()
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha]).code).toBe(0)
    w.run(["test", "--token", w.token, "--sha", sha])
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
    const r = w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]).json
    if (reason) expect(r.reasons).toEqual([reason])
    else expect(r.landed).toBe(sha)
  })

  test("never runs or lands a commit this account did not record", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const head = w.pr(8, { "app.rb": "evil\n" }, { login: "stranger" })
    w.w.published = [head]
    w.save()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    expect(w.run(["test", "--token", w.token, "--sha", head]).json.reasons).toEqual(["author-not-trusted"])
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", head]).json.reasons).toEqual(["author-not-trusted"])
    expect(w.run(["direct", "--token", w.token, "--sha", head, "--job", job]).json.reasons).toEqual(["author-not-trusted"])
  })

  test.each([
    ["shortened", (s) => s.slice(0, 12)],
    ["in capitals", (s) => s.toUpperCase()],
    ["named by its branch", () => "work"],
  ] as [string, (s: string) => string][])("a commit %s is refused as no commit hash, and nothing is recorded", (_n, as) => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    w.write("app.rb", "two\n")
    const sha = w.commit("work", ["app.rb"])
    const ledger = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const before = readFileSync(ledger, "utf8")
    const refused = { code: 1, json: { allowed: false, reasons: ["sha-invalid"] } }
    expect(w.run(["test", "--token", w.token, "--sha", as(sha)])).toEqual(refused)
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", as(sha)])).toEqual(refused)
    expect(readFileSync(ledger, "utf8")).toBe(before)
  })

  test("a dry run says what would refuse the commit later, and an own commit that is not adopted is called that", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    expect(w.run(["test", "--token", w.token, "--sha", d.sha, "--dry-run"]).json).toMatchObject({ head: d.sha, landing: [], guards: [] })
    w.write("again.rb", "x\n")
    const two = w.commit("again", ["again.rb"])
    expect(w.run(["test", "--token", w.token, "--sha", two, "--dry-run"]).json.reasons).toEqual(["not-adopted"])
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "y"]).json.job
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", two])
    expect(w.run(["test", "--token", w.token, "--sha", two, "--dry-run"]).json.landing).toEqual(["not-one-commit"])
  })

  test("a tested commit lands on a main whose hosted checks are red, and an untested one does not", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(d.go().json.landed).toBe(d.sha)
    const u = new World(HANDS_OFF.replace("run: true", "run: false") + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    expect(direct(u).go().json.reasons).toEqual(["test-failed"])
  })

  test("a commit GitHub already knows, or cannot answer for, is not this account's work", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    w.w.published = [d.sha]
    w.save()
    expect(d.go().json.reasons).toEqual(["author-not-trusted"])
    w.w.published = []
    w.w.commit_error = "HTTP 500"
    w.save()
    expect(d.go().json.reasons).toEqual(["author-not-trusted"])
  })

  test("a commit stays with its first job, and a job lands once", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    const other = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "y"]).json.job
    expect(w.run(["adopt", "--token", w.token, "--job", other, "--sha", d.sha]).json.reasons).toEqual(["commit-already-used"])
    expect(d.go().json.landed).toBe(d.sha)
    w.write("app.rb", "four\n")
    const next = w.commit("next", ["app.rb"])
    expect(w.run(["adopt", "--token", w.token, "--job", d.job, "--sha", next]).json.reasons).toEqual(["job-already-used"])
  })

  test("a red-main repair lands directly on its own test when CI is required", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\n")
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(direct(w, "main-red").go().json.landed).toBeTruthy()
  })

  test("a repository that stops landing directly can still open PR jobs", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    direct(w)
    expect(w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).code).toBe(0)
  })

  test("CI still gates a direct landing when settings require it", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\n")
    const d = direct(w)
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(d.go().json.reasons).toEqual(["main-not-green"])
  })

  test("more than one commit does not land directly", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    w.write("app.rb", "three\n")
    const sha = w.commit("more", ["app.rb"])
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    expect(d.sha).not.toBe(sha)
    expect(w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]).json.reasons).toContain("not-one-commit")
  })

  test("a tip that moved since the test voids it", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    w.git(w.repo, "checkout", "-q", "main")
    w.write("other.rb", "x\n")
    w.commit("base", ["other.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(d.go().json.landed).toBeUndefined()
  })

  function movedBeforeAdoption(make: (w: World) => string) {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    const sha = make(w)
    w.git(w.repo, "checkout", "-q", "main")
    w.write("other.rb", "x\n")
    w.commit("base", ["other.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    const before = readFileSync(store(w), "utf8")
    const result = w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    expect(readFileSync(store(w), "utf8")).toBe(before)
    return { w, job, sha, before, result }
  }

  function ownCommit(w: World) {
    w.write("app.rb", "two\n")
    return w.commit("work", ["app.rb"])
  }

  function foreignCommit(w: World) {
    w.write("app.rb", "two\n")
    w.git(w.repo, "add", "-A", "--", "app.rb")
    w.git(w.repo, "commit", "-q", "--author", "other <other@example.invalid>", "-m", "foreign")
    return w.head()
  }

  test("initial adopt reports base-moved and accepts the work after rebase", () => {
    const { w, job, sha, before, result } = movedBeforeAdoption(ownCommit)
    expect(result).toEqual({ code: 1, json: { allowed: false, reasons: ["base-moved"] } })
    expect(w.run(["test", "--token", w.token, "--sha", sha]).json.reasons).toEqual(["author-not-trusted"])
    expect(readFileSync(store(w), "utf8")).toBe(before)
    w.git(w.repo, "checkout", "-q", "work")
    w.git(w.repo, "rebase", "-q", "origin/main")
    const rebased = w.head()
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", rebased])).toMatchObject({
      code: 0,
      json: { job, sha: rebased },
    })
  })

  test.each<[string, (w: World) => string]>([
    ["a foreign commit", foreignCommit],
    ["an own commit stacked on a foreign commit", (w) => {
      foreignCommit(w)
      w.write("app.rb", "three\n")
      return w.commit("own on foreign", ["app.rb"])
    }],
    ["a published commit", (w) => {
      const sha = ownCommit(w)
      w.w.published = [sha]
      w.save()
      return sha
    }],
    ["an own commit when GitHub cannot answer", (w) => {
      w.w.commit_error = "HTTP 500"
      w.save()
      return ownCommit(w)
    }],
    ["the earlier tip itself", (w) => w.head()],
    ["an unknown commit hash", () => "a".repeat(40)],
  ])("initial adopt after main moves still refuses %s as author-not-trusted", (_name, make) => {
    const { result } = movedBeforeAdoption(make)
    expect(result).toEqual({ code: 1, json: { allowed: false, reasons: ["author-not-trusted"] } })
  })

  test("a repository that lands directly merges no PR", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    w.ready()
    expect(w.gate().reasons).toEqual(["lands-directly"])
  })

  test.each([
    ["protected", { protected: true }],
    ["ruled", { rules: [{ type: "pull_request" }] }],
    ["unreadable", { rules_error: "HTTP 500" }],
  ])("is refused when the branch is %s", (_n, over) => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n")
    const d = direct(w)
    Object.assign(w.w, over)
    w.save()
    expect(d.go().json.reasons).toEqual(["default-branch-protected"])
  })
})

describe("a repository with no hosted CI", () => {
  // Every GitHub answer is stated: the fake's defaults are a workflow file and a passing check on every commit.
  function quiet(over: any = {}, more = "") {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\n" + more)
    for (const n of [1, 2, 3, 4, 5, 6]) {
      w.write(`m${n}.rb`, "x\n")
      w.commit(`main ${n}`, [`m${n}.rb`])
    }
    w.git(w.repo, "push", "-q", "origin", "main")
    for (const sha of w.git(w.repo, "rev-list", "main").split("\n")) w.w.checks[sha] = []
    w.w.workflows = []
    Object.assign(w.w, over)
    w.save()
    return w
  }
  const back = (w: World, n: number) => w.git(w.repo, "rev-parse", `origin/main~${n}`)
  function direct(w: World) {
    w.begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    w.write("app.rb", "two\n")
    const sha = w.commit("work", ["app.rb"])
    w.w.checks[sha] = []
    w.save()
    w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha])
    w.run(["test", "--token", w.token, "--sha", sha])
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
    return { sha, go: () => w.run(["direct", "--token", w.token, "--sha", sha, "--job", job]) }
  }

  test("lands the tested, reviewed commit when CI need only run if it exists", () => {
    const w = quiet()
    const d = direct(w)
    expect(d.go().json.landed).toBe(d.sha)
  })

  test("still refuses when CI is required", () => {
    expect(direct(quiet({}, "autonomous_ci: required\n")).go().json.reasons).toEqual(["main-not-green"])
  })

  test.each([1, 4])("refuses while a commit %i back carries an outside status", (n) => {
    const w = quiet()
    w.w.statuses = { [back(w, n)]: [{ context: "outside-ci", state: "success" }] }
    w.save()
    expect(direct(w).go().json.reasons).toEqual(["main-not-green"])
  })

  test("refuses when a workflow file exists and nothing has reported yet", () => {
    expect(direct(quiet({ workflows: [{ path: ".github/workflows/ci.yml", state: "active" }] })).go().json.reasons).toEqual(["main-not-green"])
  })

  test("refuses when the workflows cannot be read", () => {
    expect(direct(quiet({ workflows_error: "HTTP 500" })).go().json.reasons).toEqual(["main-not-green"])
  })

  test("refuses in a shallow clone that hides the earlier commits", () => {
    const w = quiet()
    writeFileSync(path.join(w.repo, ".git/shallow"), back(w, 1) + "\n")
    expect(direct(w).go().json.reasons).toEqual(["main-not-green"])
  })

  test("lands past the workflows GitHub generates and a Dependabot update on main", () => {
    const w = quiet({ workflows: [
      { path: "dynamic/dependabot/dependabot-updates", state: "active" },
      { path: "dynamic/copilot-swe-agent/copilot", state: "active" },
    ] })
    const tip = back(w, 0)
    w.w.flows[tip] = [{ event: "dynamic", path: "dynamic/dependabot/dependabot-updates", name: "Dependabot Updates", status: "completed", conclusion: "success", check_suite_id: 5 }]
    w.w.checks[tip] = [{ name: "Dependabot", status: "completed", conclusion: "success", check_suite: { id: 5 } }]
    w.save()
    const d = direct(w)
    expect(d.go().json.landed).toBe(d.sha)
  })

  function ownPr(w: World, files: Record<string, string>, more = 0) {
    w.w.workflows = []
    w.begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json.job
    let head = w.pr(7, files, { login: ME })
    if (more) {
      w.git(w.repo, "checkout", "-q", "pr7")
      for (let n = 0; n < more; n++) {
        w.write(`p${n}.rb`, "x\n")
        head = w.commit(`pr more ${n}`, [`p${n}.rb`])
      }
      w.git(w.repo, "push", "-q", "-f", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/heads/pr7")
      w.git(w.repo, "checkout", "-q", "main")
      const shas = w.git(w.repo, "rev-list", "--reverse", "origin/main..pr7").split("\n")
      w.w.prs[7].headRefOid = head
      w.w.prs[7].api_commits = shas.map((sha) => ({ sha, author: { login: ME }, commit: { verification: { verified: true } } }))
    }
    for (const sha of w.git(w.repo, "rev-list", head).split("\n")) w.w.checks[sha] = []
    w.save()
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head]).code).toBe(0)
    expect(w.run(["test", "--token", w.token, "--pr", "7"]).json.ok).toBe(true)
    const scope = { ...w.reviewJson(head).scope, files_changed: Object.keys(files).length + more }
    expect(w.run(["review", "--token", w.token, "--pr", "7"], w.reviewJson(head, { scope })).json.ok).toBe(true)
    return head
  }

  test("a long PR still waits when the branch it forked from carries an outside status", () => {
    const w = new World(HANDS_OFF)
    ownPr(w, { "app.rb": "two\n" }, 6)
    w.w.statuses = { [w.git(w.repo, "rev-parse", "origin/main")]: [{ context: "outside-ci", state: "success" }] }
    w.save()
    expect(w.gate().reasons ?? []).toContain("checks-unknown")
  })

  test("a PR this mode opened is not refused for unknown checks", () => {
    const w = new World(HANDS_OFF)
    w.w.workflows = []
    w.begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    for (const sha of w.git(w.repo, "rev-list", head).split("\n")) w.w.checks[sha] = []
    w.save()
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head]).code).toBe(0)
    w.receipts(7, head)
    expect(w.gate().reasons ?? []).toEqual([])
  })
})

describe("closing", () => {
  const comment = "Fixed on main by the linked change, so closing."
  function issue(w: World) {
    w.w.issues["9"] = { number: 9, user: { login: "stranger" }, state: "open", updated_at: "t" }
    w.save()
    w.begin()
    return (as: string, evidence: string, text = comment, ...more: string[]) =>
      w.run(["close", "--token", w.token, "--kind", "issue", "--number", "9", "--as", as, "--evidence", evidence, "--comment", text, ...more])
  }

  test("closes as fixed by a commit on main, with a comment", () => {
    const w = new World()
    const close = issue(w)
    const ev = `commit:${w.git(w.repo, "rev-parse", "origin/main")}`
    expect(close("fixed", ev, comment, "--dry-run").json.would_close).toBe("issue:9")
    expect(w.writes()).toEqual([])
    expect(close("fixed", ev).json.closed).toBe("issue:9")
    expect(w.writes().map((c) => c[1])).toEqual(["close", "comment"])
  })

  test("an item that stays open is neither recorded nor commented on", () => {
    const w = new World()
    const close = issue(w)
    w.w.close_ignored = true
    w.save()
    expect(close("fixed", `commit:${w.git(w.repo, "rev-parse", "origin/main")}`).json.reasons).toEqual(["not-confirmed-closed"])
    expect(w.run(["digest"]).json.close).toEqual([])
    expect(w.writes().map((c) => c[1])).toEqual(["close"])
  })

  test("refuses unproven evidence and a missing comment", () => {
    const w = new World()
    const close = issue(w)
    w.pr(7, { "app.rb": "two\n" })
    w.w.issues["12"] = { number: 12, state: "open" }
    w.save()
    expect(close("replaced", "pr:7").json.reasons).toEqual(["evidence-unproven"])
    expect(close("duplicate", "issue:12").json.reasons).toEqual(["evidence-unproven"])
    expect(close("fixed", `commit:${"a".repeat(40)}`).json.reasons).toEqual(["evidence-unproven"])
    expect(close("fixed", `commit:${w.git(w.repo, "rev-parse", "origin/main")}`, "x").json.reasons).toEqual(["comment-missing"])
    expect(w.writes()).toEqual([])
  })

  test("a cautious profile does not close", () => {
    const w = new World("autonomous_profile: cautious\n")
    const close = issue(w)
    expect(close("fixed", `commit:${w.git(w.repo, "rev-parse", "origin/main")}`).json.reasons).toEqual(["level-pr"])
  })
})

test("a parked item stays parked until it changes", () => {
  const w = new World().begin()
  w.pr(7, { "app.rb": "two\n" })
  w.w.issues["7"] = { number: 7, updated_at: "2026-01-01T00:00:00Z" }
  w.save()
  w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", "z"])
  expect(w.run(["observe"]).json.prs[0].parked).toBe(true)
  w.w.prs[7].updatedAt = "2026-01-02T00:00:00Z"
  w.save()
  expect(w.run(["observe"]).json.prs[0].parked).toBe(false)
  expect(w.run(["digest"]).json.parked).toHaveLength(1)
})

test("a main whose checks have not finished does not bring a parked item back, and a settled change does", () => {
  const w = new World().begin()
  w.pr(7, { "app.rb": "two\n" })
  const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
  const parkedUnder = (main: string) => {
    const at = new Date().toISOString().slice(0, 19) + "Z"
    appendFileSync(file, JSON.stringify({ event: "park", at, item: "pr:7", updated: w.w.prs[7].updatedAt, main, needs: "fact", why: "x", recommend: "y", tried: "z" }) + "\n")
    return w.run(["observe"]).json
  }
  expect(parkedUnder("green")).toMatchObject({ main: "green", prs: [{ parked: true }] })
  expect(parkedUnder("red").prs[0].parked).toBe(false)
  w.w.checks[w.git(w.repo, "rev-parse", "origin/main")] = [{ name: "ci", status: "in_progress" }]
  w.save()
  expect(parkedUnder("red")).toMatchObject({ main: "unknown", prs: [{ parked: true }] })
  delete w.w.checks[w.git(w.repo, "rev-parse", "origin/main")]
  w.save()
  // Recorded before the checks finished: green is no news, red is.
  expect(parkedUnder("unknown")).toMatchObject({ main: "green", prs: [{ parked: true }] })
  // Checks that could not start, and now do, may be what it waited for.
  expect(parkedUnder("not-run").prs[0].parked).toBe(false)
  w.fail(w.git(w.repo, "rev-parse", "origin/main"))
  for (const before of ["unknown", "not-run", "green"]) expect(parkedUnder(before)).toMatchObject({ main: "red", prs: [{ parked: false }] })
})

test("park and observe read main under the same settings", () => {
  const w = new World(HANDS_OFF + "autonomous_ignored_checks: [preview]\n").begin()
  w.pr(7, { "app.rb": "two\n" })
  w.w.issues["7"] = { number: 7, updated_at: w.w.prs[7].updatedAt }
  w.w.checks[w.git(w.repo, "rev-parse", "origin/main")] = [
    { name: "ci", status: "completed", conclusion: "success" }, { name: "preview", status: "completed", conclusion: "failure" }]
  w.save()
  w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", w.w.prs[7].updatedAt, "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", "z"])
  expect(w.run(["observe"]).json).toMatchObject({ main: "green", prs: [{ parked: true }] })
})

describe("what changed since a park", () => {
  const later = () => new Date(Date.now() + 60_000).toISOString().slice(0, 19) + "Z"
  const park = (w: World, item: string, ...more: string[]) =>
    w.run(["park", "--token", w.token, "--item", item, "--why", "x", "--recommend", "merge it", "--needs", "fact", "--tried", "z", ...more]).json
  const parkedPr = (config = HANDS_OFF) => {
    const w = new World(config).begin()
    const head = w.pr(7, { "app.rb": "two\n" }, { login: "stranger" }, { statusCheckRollup: [{ name: "ci", status: "COMPLETED", conclusion: "SUCCESS" }] })
    expect(park(w, "pr:7", "--updated", w.w.prs[7].updatedAt).parked).toBe("pr:7")
    return { w, head, since: () => w.run(["since", "--item", "pr:7"]).json }
  }

  test("an untouched PR has nothing to show", () => {
    const { since } = parkedPr()
    expect(since()).toMatchObject({ snapshot: "taken", changed: false, head: { moved: false }, checks: [], transitions: {}, landed: [],
      talk: { comments: { count: 0 }, reviews: { count: 0 }, review_comments: { count: 0 } }, parked: { recommend: "merge it" } })
  })

  test("adopting a local replacement keeps the external PR's owner question until answered", () => {
    const { w, since } = parkedPr(HANDS_OFF + "autonomous_landing: direct\n")
    const job = w.run(["job", "--token", w.token, "--motion", "backlog", "--what", "replace", "--origin", "pr:7"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "replacement", "origin/main")
    w.write("app.rb", "replacement\n")
    const sha = w.commit("replacement")
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha]).code).toBe(0)
    expect(park(w, `commit:${sha}`).parked).toBe(`commit:${sha}`)

    expect(w.run(["observe"]).json.prs[0]).toMatchObject({ number: 7, handling: "diff-only", parked: true })
    expect(since()).toMatchObject({ snapshot: "taken", parked: { needs: "fact", recommend: "merge it" } })
    expect(w.run(["direct", "--token", w.token, "--sha", sha, "--job", job, "--dry-run"]).json.reasons).toContain("origin-not-trusted")

    w.w.prs[7].updatedAt = later()
    w.save()
    expect(w.run(["observe"]).json.prs[0].parked).toBe(false)
    expect(since().changed).toBe(true)
    expect(w.run(["answer", "--item", "pr:7", "--situation", "external", "--choice", "keep open",
      "--reason-from", "none", "--scope", "once"]).code).toBe(0)
    expect(since().reasons).toEqual(["not-parked"])
    expect(w.run(["digest"]).json.parked).toMatchObject([{ item: `commit:${sha}` }])
  })

  test("a new commit is listed after the parked head", () => {
    const { w, head, since } = parkedPr()
    w.w.prs[7].headRefOid = "b".repeat(40)
    w.w.prs[7].api_commits.push({ sha: "b".repeat(40), author: { login: "stranger" } })
    w.w.prs[7].updatedAt = later()
    w.save()
    expect(since()).toMatchObject({ changed: true, head: { moved: true, was: head, rewritten: false, new_commits: [{ sha: "b".repeat(40), author: "stranger" }] } })
  })

  test("a force-push that drops the parked head is rewritten", () => {
    const { w, since } = parkedPr()
    w.w.prs[7].headRefOid = "c".repeat(40)
    w.w.prs[7].api_commits = [{ sha: "c".repeat(40), author: { login: "stranger" } }]
    w.save()
    const s = since()
    expect(s.head).toMatchObject({ moved: true, rewritten: true })
    expect(s.head.new_commits).toBeUndefined()
  })

  test("a check that flips shows even though observe still sees the item as parked", () => {
    const { w, since } = parkedPr()
    w.w.prs[7].statusCheckRollup = [{ name: "ci", status: "COMPLETED", conclusion: "FAILURE" }, { name: "lint", status: "IN_PROGRESS" }]
    w.save()
    expect(w.run(["observe"]).json.prs[0].parked).toBe(true)
    expect(since()).toMatchObject({ changed: true, head: { moved: false },
      checks: [{ check: "ci", was: "SUCCESS", now: "FAILURE" }, { check: "lint", was: null, now: "IN_PROGRESS" }] })
  })

  test("comments, reviews and review comments since the park are counted, with authors and links only", () => {
    const { w, since } = parkedPr()
    w.w.comments = { 7: [{ user: { login: "stranger" }, created_at: "2026-01-01T00:00:00Z", html_url: "old", body: "before" },
      { user: { login: "Stranger" }, created_at: later(), html_url: "c1", body: "secret plan" }] }
    w.w.prs[7].api_reviews = [{ user: { login: "reviewer" }, submitted_at: later(), html_url: "r1", body: "no" }, { user: { login: "drafty" }, state: "PENDING" }]
    w.w.prs[7].api_comments = [{ user: { login: "app/dependabot" }, created_at: later(), html_url: "rc1", body: "x" }]
    w.w.prs[7].reviewDecision = "CHANGES_REQUESTED"
    w.save()
    const s = since()
    expect(s).toMatchObject({ changed: true, transitions: { review: { was: "", now: "CHANGES_REQUESTED" } }, talk: {
      comments: { count: 1, authors: ["stranger"], links: ["c1"] },
      reviews: { count: 1, authors: ["reviewer"], links: ["r1"] },
      review_comments: { count: 1, authors: ["dependabot[bot]"], links: ["rc1"] } } })
    expect(JSON.stringify(s)).not.toContain("secret plan")
  })

  test("an issue shows its state and comment count, and an idea what landed since", () => {
    const w = new World().begin()
    w.w.issues["3"] = { number: 3, user: { login: "stranger" }, state: "open", comments: 0, updated_at: "2026-01-01T00:00:00Z" }
    w.save()
    park(w, "issue:3", "--updated", "2026-01-01T00:00:00Z")
    Object.assign(w.w.issues["3"], { state: "closed", comments: 2, updated_at: later() })
    w.save()
    expect(w.run(["since", "--item", "issue:3"]).json).toMatchObject({ snapshot: "taken", changed: true,
      transitions: { state: { was: "open", now: "closed" }, comments: { was: 0, now: 2 } } })
    expect(w.run(["since", "--item", "issue:3"]).json.head).toBeUndefined()

    park(w, "idea:x", "--needs", "later")
    const quiet = w.run(["since", "--item", "idea:x"]).json
    expect(quiet).toMatchObject({ snapshot: "none", changed: false, landed: [] })
    expect(quiet.talk).toBeUndefined()
    const sha = w.git(w.repo, "rev-parse", "origin/main")
    appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"),
      JSON.stringify({ event: "land", at: later(), sha, pr: 9, motion: "stack", by: "run" }) + "\n")
    expect(w.run(["since", "--item", "idea:x"]).json).toMatchObject({ changed: true, landed: [{ pr: 9, sha: sha.slice(0, 12), motion: "stack" }] })
    expect(w.run(["since", "--item", "idea:y"]).json.reasons).toEqual(["not-parked"])
  })

  test("a parked commit says when main has moved past it", () => {
    const w = new World().begin()
    w.git(w.repo, "checkout", "-q", "-b", "work")
    w.write("app.rb", "two\n")
    const sha = w.commit("work", ["app.rb"])
    w.git(w.repo, "checkout", "-q", "main")
    expect(park(w, `commit:${sha}`, "--needs", "later").parked).toBe(`commit:${sha}`)
    expect(w.run(["since", "--item", `commit:${sha}`]).json).toMatchObject({ behind: false, changed: false })
    w.write("other.rb", "x\n")
    w.commit("main moves", ["other.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    const tip = w.git(w.repo, "rev-parse", "origin/main")
    expect(w.run(["since", "--item", `commit:${sha}`]).json).toMatchObject({ behind: true, changed: true, main: { tip: { now: tip } } })
  })

  test("a park recorded before snapshots falls back to when and where it was parked", () => {
    const w = new World().begin()
    w.pr(7, { "app.rb": "two\n" }, { login: "stranger" })
    const tip = w.git(w.repo, "rev-parse", "origin/main")
    appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), JSON.stringify({ event: "park",
      at: new Date().toISOString().slice(0, 19) + "Z", item: "pr:7", updated: "2025-12-01T00:00:00Z", main: "green", tip, needs: "fact", why: "x", recommend: "y", tried: "z" }) + "\n")
    const s = w.run(["since", "--item", "pr:7"]).json
    expect(s).toMatchObject({ snapshot: "none", changed: true, updated: { was: "2025-12-01T00:00:00Z", now: w.w.prs[7].updatedAt },
      main: { tip: { was: tip, now: tip }, state: { was: "green", now: "green" } }, talk: { comments: { count: 0 } } })
    for (const k of ["head", "checks", "transitions"]) expect(s[k]).toBeUndefined()
  })
})

describe("a finished parked item", () => {
  const park = (w: World, item: string, needs: string) =>
    w.run(["park", "--token", w.token, "--item", item, "--why", "x", "--recommend", "y", "--needs", needs, "--tried", "z"])
  const drop = (w: World, item: string, sha: string) => w.run(["drop", "--token", w.token, "--item", item, "--landed", sha, "--why", "done there"]).json
  const landed = (w: World) => {
    const sha = w.git(w.repo, "rev-parse", "origin/main")
    appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"),
      JSON.stringify({ event: "land", at: new Date(Date.now() + 2000).toISOString().slice(0, 19) + "Z", sha, motion: "stack", by: "run" }) + "\n")
    return sha
  }

  test("is dropped by a landing this repository recorded, and the digest shows it", () => {
    const w = new World().begin()
    park(w, "idea:x", "later")
    const sha = landed(w)
    expect(drop(w, "idea:x", sha).dropped).toBe("idea:x")
    const d = w.run(["digest"]).json
    expect(d.parked).toEqual([])
    expect(d.drop).toMatchObject([{ item: "idea:x", landed: sha }])
    expect(drop(w, "idea:x", sha).reasons).toEqual(["not-parked"])
    // Parked again, the same landing no longer speaks for it.
    park(w, "idea:x", "later")
    expect(drop(w, "idea:x", sha).reasons).toEqual(["landing-unrecorded"])
  })

  test("is dropped by a merged PR, and only by what is on main and by the run that holds the lease", () => {
    const w = new World().begin()
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const land = (merge_sha: string) => appendFileSync(file, JSON.stringify({ event: "land", at: new Date().toISOString().slice(0, 19) + "Z", pr: 7, head: "h", motion: "stack", by: "script", merge_sha }) + "\n")
    w.git(w.repo, "checkout", "-q", "-b", "off", "origin/main")
    w.write("off.rb", "x\n")
    const off = w.commit("off", ["off.rb"])
    const sha = w.git(w.repo, "rev-parse", "origin/main")
    park(w, "idea:x", "later")
    land(off)
    land(sha)
    expect(drop(w, "idea:x", off).reasons).toEqual(["landing-unrecorded"])
    expect(w.run(["drop", "--token", "other", "--item", "idea:x", "--landed", sha, "--why", "y"]).json.error).toContain("lease-lost")
    expect(drop(w, "idea:x", sha).dropped).toBe("idea:x")
  })

  test("an answer does not make the owner's question the run's", () => {
    const w = new World().begin()
    park(w, "idea:x", "authority")
    w.run(["answer", "--item", "idea:x", "--situation", "s", "--choice", "do it", "--reason-from", "none", "--scope", "once"])
    park(w, "idea:x", "later")
    expect(drop(w, "idea:x", landed(w)).reasons).toEqual(["owner-decides"])
  })

  test("is not dropped without one, or when it was ever the owner's question", () => {
    const w = new World().begin()
    park(w, "idea:x", "later")
    expect(drop(w, "idea:x", w.git(w.repo, "rev-parse", "origin/main")).reasons).toEqual(["landing-unrecorded"])
    const sha = landed(w)
    for (const needs of ["authority", "access", "fact"]) {
      park(w, `idea:${needs}`, needs)
      park(w, `idea:${needs}`, "later")
      landed(w)
      expect(drop(w, `idea:${needs}`, sha).reasons).toEqual(["owner-decides"])
    }
    // A commit's job is ended instead, so the board does not offer it for landing again.
    for (const item of ["security:x", `commit:${sha}`]) {
      park(w, item, "later")
      landed(w)
      expect(drop(w, item, sha).reasons).toEqual(["item-invalid"])
    }
    expect(w.run(["digest"]).json.parked.map((r: any) => r.item)).toContain("security:x")
  })

  test("is not dropped by a landing from before it was parked", () => {
    const w = new World().begin()
    const sha = w.git(w.repo, "rev-parse", "origin/main")
    appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"),
      JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", sha, motion: "stack", by: "run" }) + "\n")
    park(w, "idea:x", "later")
    expect(drop(w, "idea:x", sha).reasons).toEqual(["landing-unrecorded"])
  })
})

describe("a job that takes up a parked idea", () => {
  const park = (w: World, needs: string) =>
    w.run(["park", "--token", w.token, "--item", "idea:x", "--why", "x", "--recommend", "y", "--needs", needs, "--tried", "z"])
  const job = (w: World, motion = "stack") => w.run(["job", "--token", w.token, "--motion", motion, "--what", "y", "--origin", "idea:x"]).json
  const adopt = (w: World, id: string) => {
    w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
    w.write("app.rb", "two\n")
    expect(w.run(["adopt", "--token", w.token, "--job", id, "--sha", w.commit("change", ["app.rb"])])).toMatchObject({ code: 0 })
  }
  const items = (w: World) => w.run(["digest"]).json.parked.map((r: any) => r.item)
  const answer = (w: World) => w.run(["answer", "--item", "idea:x", "--situation", "s", "--choice", "do it", "--reason-from", "none", "--scope", "once"])

  test("starts as trusted work, and adopting it clears the idea", () => {
    const w = new World().begin()
    park(w, "later")
    const started = job(w)
    expect(started.origin_trusted).toBe(true)
    expect(started.job).toBeString()
    expect(items(w)).toEqual(["idea:x"])
    adopt(w, started.job)
    expect(items(w)).toEqual([])
    // Later work on it names the same origin.
    expect(job(w).origin_trusted).toBe(true)
  })

  test.each(["authority", "access", "fact"])("keeps an idea that asked the owner for %s, even parked again as later", (needs) => {
    const w = new World().begin()
    park(w, "later")
    const started = job(w)
    expect(started.job).toBeString()
    park(w, needs)
    park(w, "later")
    adopt(w, started.job)
    expect(items(w)).toEqual(["idea:x"])
    answer(w)
    expect(items(w)).toEqual([])
  })

  test("does not start while its question for the owner is open", () => {
    const w = new World().begin()
    park(w, "authority")
    park(w, "later")
    expect(job(w).reasons).toEqual(["owner-decides"])
    answer(w)
    expect(job(w).job).toBeString()
  })

  test("gives the idea back when the job ends without landing, unless another took it up or the owner spoke", () => {
    const end = (w: World, id: string) => w.run(["job-end", "--token", w.token, "--job", id, "--why", "x"])
    const w = new World().begin()
    park(w, "later")
    const first = job(w).job
    adopt(w, first)
    const second = job(w).job
    w.git(w.repo, "checkout", "-q", "-b", "more", "origin/main")
    w.write("app.rb", "three\n")
    w.run(["adopt", "--token", w.token, "--job", second, "--sha", w.commit("more", ["app.rb"])])
    end(w, first)
    expect(items(w)).toEqual([])
    end(w, second)
    expect(items(w)).toEqual(["idea:x"])
    answer(w)
    expect(items(w)).toEqual([])
  })

  test("does not give back an idea that was dropped meanwhile", () => {
    const w = new World().begin()
    park(w, "later")
    const id = job(w).job
    adopt(w, id)
    park(w, "later")
    const tip = w.git(w.repo, "rev-parse", "origin/main")
    appendFileSync(store(w), JSON.stringify({ event: "land", at: "2026-01-01T00:00:00Z", sha: tip, head: tip, merge_sha: tip, motion: "stack" }) + "\n")
    expect(w.run(["drop", "--token", w.token, "--item", "idea:x", "--landed", tip, "--why", "done there"]).json.dropped).toBe("idea:x")
    w.run(["job-end", "--token", w.token, "--job", id, "--why", "x"])
    expect(items(w)).toEqual([])
  })

  test("does not give it back once its work landed", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    park(w, "later")
    const id = job(w).job
    adopt(w, id)
    const sha = w.head()
    w.run(["test", "--token", w.token, "--sha", sha])
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
    expect(w.run(["direct", "--token", w.token, "--sha", sha, "--job", id]).json.landed).toBe(sha)
    w.run(["job-end", "--token", w.token, "--job", id, "--why", "x"])
    expect(items(w)).toEqual([])
  })

  // One ledger per story: each job takes the idea up, then lands, ends, or has its PR rejected.
  const row = (event: string, o: any = {}) => ({ event, at: new Date().toISOString().replace(/\.\d+Z/, "Z"), ...o })
  const parks = row("park", { item: "idea:x", needs: "later", why: "x", recommend: "y" })
  const takes = (job: string, pr?: number) => [row("job", { job, origin: "idea:x", motion: "stack" }), row("adopt", { job, ...(pr ? { pr, head: job } : { sha: job, head: job }) })]
  const lands = (sha: string) => row("land", { sha, head: sha, merge_sha: sha, motion: "stack" })
  const ends = (job: string) => row("job-end", { job })
  const answers = row("answer", { id: "1", item: "idea:x", scope: "once" })
  const drops = row("drop", { item: "idea:x", landed: "a" })
  const rejects = (pr: number) => row("rejected", { pr, motion: "stack", head: "h" })
  const landedOnce = [parks, ...takes("a"), lands("a"), parks]
  test.each<[string, any[], boolean]>([
    ["landed a part, was parked again, and its next job ended with nothing", [...landedOnce, ...takes("b"), ends("b")], true],
    ["is being worked on again", [...landedOnce, ...takes("b")], false],
    ["landed in its second cycle", [...landedOnce, ...takes("b"), lands("b"), ends("b")], false],
    ["had nothing land in its third cycle", [...landedOnce, ...takes("b"), lands("b"), parks, ...takes("c"), ends("c")], true],
    ["landed in its third cycle after two that did not", [parks, ...takes("a"), ends("a"), parks, ...takes("b"), ends("b"), parks, ...takes("c"), lands("c")], false],
    ["landed a part and its own job took it up again for nothing", [...landedOnce, row("adopt", { job: "a", sha: "a2", head: "a2" }), ends("a")], true],
    ["had two jobs since, of which one landed", [...landedOnce, ...takes("b"), ...takes("c"), lands("b"), ends("b"), ends("c")], false],
    ["had two jobs since, of which one still works", [...landedOnce, ...takes("b"), ...takes("c"), ends("c")], false],
    ["had two jobs since that both ended", [...landedOnce, ...takes("b"), ...takes("c"), ends("b"), ends("c")], true],
    ["was parked again while its first job worked, which ended before the second", [parks, ...takes("a"), parks, ends("a"), ...takes("b"), ends("b")], true],
    ["was parked again while its first job worked, which landed after it", [parks, ...takes("a"), parks, ...takes("b"), lands("a"), ends("b")], true],
    ["was answered between cycles and not parked again", [...landedOnce, answers, ...takes("b"), ends("b")], false],
    ["was answered while its second job worked", [...landedOnce, ...takes("b"), answers, ends("b")], false],
    ["was dropped between cycles and not parked again", [...landedOnce, drops, ...takes("b"), ends("b")], false],
    ["was answered, parked again and taken up for nothing", [...landedOnce, answers, parks, ...takes("b"), ends("b")], true],
    ["had its PR rejected", [parks, ...takes("a", 7), rejects(7)], false],
    ["had its PR rejected and its job ended", [parks, ...takes("a", 7), rejects(7), ends("a")], false],
    ["had its PR rejected, reopened and worked on again", [parks, ...takes("a", 7), rejects(7), row("adopt", { job: "a", pr: 7, head: "n" }), ends("a")], false],
    ["had one PR rejected and its other job ended", [parks, ...takes("a", 7), ...takes("b"), rejects(7), ends("b")], false],
    ["was parked again after its PR was rejected", [parks, ...takes("a", 7), rejects(7), parks], true],
    ["was parked again after its PR was closed, which was recorded later", [parks, ...takes("a", 7), parks, rejects(7)], true],
    ["had its PR rejected, was parked again, and its next job ended with nothing", [parks, ...takes("a", 7), rejects(7), parks, ...takes("b"), ends("b")], true],
    ["had its PR rejected while another job works on it", [parks, ...takes("a", 7), ...takes("b"), rejects(7)], false],
    ["had its PR rejected and the job moved on to another one", [parks, ...takes("a", 7), rejects(7), row("adopt", { job: "a", pr: 8, head: "n" })], false],
    ["had its PR rejected and later landed after all", [parks, ...takes("a", 7), rejects(7), row("land", { pr: 7, merge_sha: "m", head: "a", motion: "stack" })], false],
  ])("is settled by what happened since it was last parked: it %s", (_n, rows, back) => {
    const w = new World().begin()
    appendFileSync(store(w), rows.map((r) => JSON.stringify(r) + "\n").join(""))
    expect(items(w)).toEqual(back ? ["idea:x"] : [])
  })

  test("is refused for an idea nobody parked", () => {
    expect(job(new World().begin()).reasons).toEqual(["origin-unknown"])
  })

  test("does not stand in for the report a bug needs", () => {
    const w = new World().begin()
    park(w, "later")
    expect(job(w, "bugs").reasons).toEqual(["origin-missing"])
  })
})

test("a digest leaves out what a reader does not need", () => {
  const w = new World().begin()
  w.run(["park", "--token", w.token, "--item", "idea:x", "--why", "x", "--recommend", "y", "--needs", "later", "--tried", "a long account"])
  expect(Object.keys(w.run(["digest"]).json.parked[0]).sort()).toEqual(["at", "item", "needs", "recommend", "why"])
})

test("test and turn give checks a short TMPDIR when the caller's is long", () => {
  const check = HANDS_OFF.replace("  - { run: true }", () => '  - run: test -d "$TMPDIR" && printf "%s" "$TMPDIR" > "$HOME/test-tmpdir.txt"')
  const w = new World(check).begin()
  const longTmp = path.join(w.root, "very-long-caller-tmpdir-segment-for-unix-socket-limit-test-1234567890")
  mkdirSync(longTmp, { recursive: true })
  w.env.TMPDIR = longTmp

  const turnOut = path.join(w.env.HOME!, "turn-tmpdir.txt")
  expect(w.run(["turn", "--run", 'test -d "$TMPDIR" && printf "%s" "$TMPDIR" > "$HOME/turn-tmpdir.txt"']).code).toBe(0)
  const seenTurn = readFileSync(turnOut, "utf8")
  expect(seenTurn.length).toBeGreaterThan(0)
  expect(seenTurn.length).toBeLessThanOrEqual(40)
  expect(existsSync(seenTurn)).toBe(false)

  const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json.job
  const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
  expect(w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head, "--via", "lfg"]).code).toBe(0)
  expect(w.run(["test", "--token", w.token, "--pr", "7"]).code).toBe(0)
  const seenTest = readFileSync(path.join(w.env.HOME!, "test-tmpdir.txt"), "utf8")
  expect(seenTest.length).toBeGreaterThan(0)
  expect(seenTest.length).toBeLessThanOrEqual(40)
  expect(existsSync(seenTest)).toBe(false)
})

describe("recorded decisions", () => {
  const answer = (w: World, ...more: string[]) =>
    w.run(["answer", "--item", "pr:7", "--situation", "lane full", "--option", "wait", "--option", "start", "--choice", "wait", ...more])
  const stated = ["--reason", "overlapping gates slow both", "--reason-from", "stated", "--scope", "future"]

  test("an answer unparks its item and is offered next time", () => {
    const w = new World().begin()
    w.pr(7, { "app.rb": "two\n" })
    w.w.issues["7"] = { number: 7, updated_at: "2026-01-01T00:00:00Z" }
    w.save()
    w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", "z"])
    const id = answer(w, ...stated).json.id
    expect(w.run(["observe"]).json.prs[0].parked).toBe(false)
    expect(w.run(["decisions"]).json.decisions).toMatchObject([{ id, choice: "wait", reason: "overlapping gates slow both" }])
  })

  test("a one-time answer is not a precedent and a skipped guess is not recorded", () => {
    const w = new World()
    answer(w, "--reason", "my guess", "--reason-from", "none", "--scope", "once")
    expect(w.run(["decisions"]).json.decisions).toEqual([])
    expect(w.run(["digest"]).json.answer[0].reason).toBeNull()
    expect(answer(w, "--reason-from", "stated", "--scope", "future").json.reasons).toEqual(["reason-missing"])
  })

  test("a newer decision replaces an older one and a wrong one is retired", () => {
    const w = new World()
    const first = answer(w, ...stated).json.id
    const second = answer(w, ...stated, "--replaces", first).json.id
    expect(w.run(["decisions"]).json.decisions.map((d: any) => d.id)).toEqual([second])
    w.run(["retire", "--id", second, "--why", "wrong"])
    expect(w.run(["decisions"]).json.decisions).toEqual([])
  })

  test("a decision never changes what the gate allows", () => {
    const w = new World()
    w.pr(7, { "db/migrate/1.rb": "x\n" }, { login: "stranger" })
    const before = w.gate().reasons
    answer(w, ...stated)
    expect(w.gate().reasons).toEqual(before)
  })
})

const store = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString().replace(/\.\d+Z/, "Z")

test("adoption still takes up ordinary deferrals and PR-to-PR replacements", () => {
  const w = new World().begin()
  const rows = [
    { event: "park", item: "pr:7", needs: "later" },
    { event: "job", job: "local", motion: "backlog", origin: "pr:7" },
    { event: "adopt", job: "local", sha: "a".repeat(40) },
    { event: "park", item: "pr:8", needs: "authority" },
    { event: "job", job: "remote", motion: "backlog", origin: "pr:8" },
    { event: "adopt", job: "remote", pr: 9, head: "b".repeat(40) },
  ]
  appendFileSync(store(w), rows.map(r => JSON.stringify({ at: ago(1), ...r }) + "\n").join(""))
  expect(w.run(["digest"]).json.parked).toEqual([])
})

test.each([["pull requests", true], ["commits", false]])("a busy day's digest of %s is short, counts what it leaves out, and keeps what the owner must see", (_n, prs) => {
  const w = new World().begin()
  const rows = Array.from({ length: 60 }, (_, n) => {
    const job = `j${n}`, sha = n.toString(16).padStart(40, "a")
    return [
      { event: "job", at: ago(1), job, motion: "stack", what: "w".repeat(400), opens_pr: true },
      { event: "adopt", at: ago(1), job, pr: n + 1, head: sha, sha, via: ["lfg", "ce-work", "ce-code-review", "ce-commit-push-pr"], trees: ["/some/where/a/worktree"], refs: ["refs/heads/work"] },
      { event: "land", at: ago(1), ...(prs ? { pr: n + 1 } : { sha }), motion: "stack", head: sha, by: "script", merge_sha: sha },
    ]
  }).flat()
  appendFileSync(store(w), rows.map((r) => JSON.stringify(r) + "\n").join(""))
  const d = w.run(["digest"]).json
  expect(JSON.stringify(d, null, 2).length).toBeLessThan(9500)
  expect(d.land).toHaveLength(60)
  expect(d.land[59]).toEqual({ motion: "stack", by: "script", merge_sha: "a".repeat(12), ...(prs ? { pr: 60 } : {}) })
  expect(d.left_out).toEqual({ job: 55, skills: 55, unchecked_jobs: 55 })
  expect(d.skills.j59).toHaveLength(4)
  const full = w.run(["digest", "--full"]).json
  expect([full.land.length, full.job.length, full.left_out]).toEqual([60, 60, {}])
  expect(full.job[0].what).toHaveLength(400)
  for (let i = 0; i < 7; i++)
    w.run(["park", "--token", w.token, "--item", `idea:${i}`, "--why", "x".repeat(300), "--recommend", "y", "--needs", "fact", "--tried", "z"])
  const { parked } = w.run(["digest"]).json
  expect(parked).toHaveLength(7)
  expect(parked[0].why).toHaveLength(300)
})

test("a digest never drops or cuts what the owner is told: landings, closes, rejections, decisions and dropped ideas", () => {
  const w = new World().begin()
  const long = "x".repeat(400)
  const sha = (n: number) => `${n}`.repeat(40)
  for (let n = 1; n < 8; n++) {
    const rows = [
      { event: "land", sha: sha(n), head: sha(n), merge_sha: sha(n), motion: "stack", by: "script" },
      { event: "close", item: `issue:${n}`, how: "fixed", comment: long },
      { event: "rejected", pr: n, motion: "stack", head: sha(n) },
      { event: "answer", id: `${n}`, item: "idea:x", choice: long, reason: long, scope: "once" },
      { event: "drop", item: `idea:${n}`, landed: sha(n), why: long },
    ]
    appendFileSync(store(w), rows.map((r) => JSON.stringify({ at: ago(1), ...r }) + "\n").join(""))
  }
  const d = w.run(["digest"]).json
  expect([d.land, d.close, d.rejected, d.answer, d.drop].map((x) => x.length)).toEqual([7, 7, 7, 7, 7])
  expect([d.close[0].comment, d.answer[0].choice, d.answer[0].reason, d.drop[0].why]).toEqual([long, long, long, long])
  expect(d.land[0].merge_sha).toBe(sha(1).slice(0, 12))
  expect(d.left_out).toEqual({})
})

test.each([["a commit", false], ["a pull request", true]])("the landing a digest prints for %s clears the idea it finished", (_n, pr) => {
  const w = new World().begin()
  w.run(["park", "--token", w.token, "--item", "idea:x", "--why", "x", "--recommend", "y", "--needs", "later", "--tried", "z"])
  const tip = w.git(w.repo, "rev-parse", "origin/main")
  const row = { event: "land", at: new Date().toISOString().replace(/\.\d+Z/, "Z"), motion: "stack", by: "script", merge_sha: tip, ...(pr ? { pr: 7, head: "b".repeat(40) } : { head: tip, sha: tip }) }
  appendFileSync(store(w), JSON.stringify(row) + "\n")
  const { merge_sha } = w.run(["digest"]).json.land[0]
  const drop = (landed: string) => w.run(["drop", "--token", w.token, "--item", "idea:x", "--landed", landed, "--why", "done there"]).json
  // Too short, or the start of two landings, names none.
  expect(drop(tip.slice(0, 11)).reasons).toEqual(["landing-unrecorded"])
  const twin = tip.slice(0, 12) + "0".repeat(28)
  const plain = readFileSync(store(w), "utf8")
  appendFileSync(store(w), JSON.stringify({ ...row, pr: 8, sha: undefined, merge_sha: twin }) + "\n")
  expect(drop(merge_sha).reasons).toEqual(["landing-unrecorded"])
  writeFileSync(store(w), plain)
  expect(drop(merge_sha).dropped).toBe("idea:x")
  expect(JSON.parse(readFileSync(store(w), "utf8").trim().split("\n").at(-1)!).landed).toBe(tip)
})
