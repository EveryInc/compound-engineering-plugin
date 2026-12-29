import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const BOARD = path.join(__dirname, "../../skills/afg/scripts/board.py")
function board(w: World) {
  const home = path.join(w.root, "ce")
  const r = spawnSync("python3", [BOARD], { cwd: w.repo, env: { ...w.env, COMPOUND_ENGINEERING_HOME: home }, encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
  return {
    out: JSON.parse(r.stdout).repos[0],
    json: JSON.parse(readFileSync(path.join(home, "afg/board.json"), "utf8")).repos[0],
    md: readFileSync(path.join(home, "afg/board.md"), "utf8"),
  }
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

test("a stale later park on an earlier commit is not a run step once a newer commit represents the same active direct job", () => {
  const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
  const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "ship parser fix"]).json.job
  w.git(w.repo, "checkout", "-q", "-b", "work", "origin/main")
  const attempt = (content: string, msg: string) => {
    w.write("app.rb", content)
    const sha = w.commit(msg, ["app.rb"])
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--sha", sha]).json.sha).toBe(sha)
    return sha
  }
  const first = attempt("attempt one\n", "attempt A")
  expect(w.run(["park", "--token", w.token, "--item", `commit:${first}`, "--why", "first attempt unfinished",
    "--recommend", "redo attempt A", "--needs", "later", "--tried", "ran checks"]).json.parked).toBe(`commit:${first}`)
  attempt("attempt two\n", "attempt B")
  const latest = attempt("attempt three\n", "attempt C")
  expect(w.run(["park", "--token", w.token, "--item", `commit:${latest}`, "--why", "touches restricted path",
    "--recommend", "approve attempt C", "--needs", "authority", "--tried", "checked gate"]).json.parked).toBe(`commit:${latest}`)

  const { out, md } = board(w)
  expect(out.run).toEqual([])
  expect(out.owner).toBe(1)
  expect(md).toContain(`Yours to decide:\n- \`${latest.slice(0, 10)}\` ship parser fix: approve attempt C`)
  expect(md).not.toContain("The run's:")
  expect(md).not.toContain("redo attempt A")
  expect(md).not.toContain(`commit:${first}`)
})

const addLedger = (w: World, o: object) =>
  appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n")

test.each([
  ["later-parked latest commit", true, "continue attempt C"],
])("the latest job step stays actionable when an earlier later park is superseded (%s)", (_label, parkLatest, expectedStep) => {
  const w = new World(HANDS_OFF).begin()
  const [a, b, c] = ["a".repeat(40), "b".repeat(40), "c".repeat(40)]
  addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
  addLedger(w, { event: "adopt", job: "j", sha: a, head: a })
  addLedger(w, { event: "park", item: `commit:${a}`, why: "first attempt unfinished", recommend: "redo attempt A", needs: "later" })
  addLedger(w, { event: "adopt", job: "j", sha: b, head: b })
  addLedger(w, { event: "adopt", job: "j", sha: c, head: c })
  if (parkLatest) addLedger(w, { event: "park", item: `commit:${c}`, why: "needs follow-up", recommend: "continue attempt C", needs: "later" })

  const { out, md } = board(w)
  expect(out.owner).toBe(0)
  expect(out.run.map((i: any) => [i.kind, i.id, i.step])).toEqual([["commit", c.slice(0, 10), expectedStep]])
  expect(md).not.toContain("redo attempt A")
  expect(md).not.toContain(`commit:${a}`)
})

test.each([
  ["re-parked after B before C", true],
  ["re-parked after C", false],
])("an explicit later re-park made after replacement stays visible (%s)", (_label, adoptCAfterRepark) => {
  const w = new World(HANDS_OFF).begin()
  const [a, b, c] = ["a".repeat(40), "b".repeat(40), "c".repeat(40)]
  addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
  addLedger(w, { event: "adopt", job: "j", sha: a, head: a })
  addLedger(w, { event: "park", item: `commit:${a}`, why: "first pause", recommend: "first attempt A", needs: "later" })
  addLedger(w, { event: "adopt", job: "j", sha: b, head: b })
  if (adoptCAfterRepark) {
    addLedger(w, { event: "park", item: `commit:${a}`, why: "re-parked after replacement", recommend: "revisit attempt A", needs: "later" })
    addLedger(w, { event: "adopt", job: "j", sha: c, head: c })
  } else {
    addLedger(w, { event: "adopt", job: "j", sha: c, head: c })
    addLedger(w, { event: "park", item: `commit:${a}`, why: "re-parked after replacement", recommend: "revisit attempt A", needs: "later" })
  }
  addLedger(w, { event: "park", item: `commit:${c}`, why: "restricted path", recommend: "approve attempt C", needs: "authority" })

  const { out, md } = board(w)
  expect(out.owner).toBe(1)
  expect(out.run.map((i: any) => [i.kind, i.id, i.step])).toEqual([["parked", `commit:${a}`, "revisit attempt A"]])
  expect(md).toContain("revisit attempt A")
  expect(md).toContain("approve attempt C")
})

test.each([
  ["ended job", "ended"],
  ["ambiguous job ownership", "ambiguous"],
] as const)("ended and ambiguous jobs preserve later parks (%s)", (_label, mode) => {
  const w = new World(HANDS_OFF).begin()
  const [a, b] = ["a".repeat(40), "b".repeat(40)]
  addLedger(w, { event: "job", job: "j1", motion: "stack", what: "first job", origin: "internal" })
  addLedger(w, { event: "adopt", job: "j1", sha: a, head: a })
  if (mode === "ambiguous") {
    addLedger(w, { event: "job", job: "j2", motion: "stack", what: "second job", origin: "internal" })
    addLedger(w, { event: "adopt", job: "j2", sha: a, head: a })
  }
  addLedger(w, { event: "park", item: `commit:${a}`, why: "keep A", recommend: "continue A", needs: "later" })
  if (mode === "ended") {
    addLedger(w, { event: "adopt", job: "j1", sha: b, head: b })
    addLedger(w, { event: "job-end", job: "j1", why: "stopped" })
  } else {
    addLedger(w, { event: "adopt", job: "j1", sha: b, head: b })
    addLedger(w, { event: "job-end", job: "j2", why: "stopped" })
  }

  const { out, md } = board(w)
  expect(out.run.some((i: any) => i.kind === "parked" && i.id === `commit:${a}` && i.step === "continue A")).toBe(true)
  expect(md).toContain(`\`commit:${a}\` keep A: continue A`)
})

test.each(["fact"] as const)(
  "an earlier unanswered owner request hidden by a later needs:later stays an owner hold (%s)",
  (needs) => {
    const w = new World(HANDS_OFF).begin()
    const [a, b, c] = ["a".repeat(40), "b".repeat(40), "c".repeat(40)]
    addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
    addLedger(w, { event: "adopt", job: "j", sha: a, head: a })
    addLedger(w, { event: "park", item: `commit:${a}`, why: `owner ${needs} hold`, recommend: `decide ${needs} A`, needs })
    addLedger(w, { event: "park", item: `commit:${a}`, why: "paused later", recommend: "retry A later", needs: "later" })
    addLedger(w, { event: "adopt", job: "j", sha: b, head: b })
    addLedger(w, { event: "adopt", job: "j", sha: c, head: c })
    addLedger(w, { event: "park", item: `commit:${c}`, why: "restricted path", recommend: "approve attempt C", needs: "authority" })

    const { out, md } = board(w)
    expect(out.run).toEqual([])
    expect(out.owner).toBe(2)
    expect(md).toContain(`\`commit:${a}\` owner ${needs} hold: decide ${needs} A`)
    expect(md).toContain(`\`${c.slice(0, 10)}\` ship parser fix: approve attempt C`)
    expect(md).not.toContain("retry A later")
    expect(md).not.toContain("The run's:")
  },
)

test("an unanswered owner hold on the latest commit stays owner-held when followed by needs:later", () => {
  const w = new World(HANDS_OFF).begin()
  const [a, c] = ["a".repeat(40), "c".repeat(40)]
  addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
  addLedger(w, { event: "adopt", job: "j", sha: a, head: a })
  addLedger(w, { event: "park", item: `commit:${a}`, why: "stale A", recommend: "redo A", needs: "later" })
  addLedger(w, { event: "adopt", job: "j", sha: c, head: c })
  addLedger(w, { event: "park", item: `commit:${c}`, why: "restricted path", recommend: "approve attempt C", needs: "authority" })
  addLedger(w, { event: "park", item: `commit:${c}`, why: "paused C", recommend: "retry C later", needs: "later" })

  const { out, md } = board(w)
  expect(out.run).toEqual([])
  expect(out.owner).toBe(1)
  expect(md).toContain(`Yours to decide:\n- \`${c.slice(0, 10)}\` ship parser fix: approve attempt C`)
  expect(md).not.toContain("redo A")
  expect(md).not.toContain("retry C later")
})

test("an earlier owner hold that was answered and then parked later is suppressed once superseded", () => {
  const w = new World(HANDS_OFF).begin()
  const [a, b] = ["a".repeat(40), "b".repeat(40)]
  addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
  addLedger(w, { event: "adopt", job: "j", sha: a, head: a })
  addLedger(w, { event: "park", item: `commit:${a}`, why: "question", recommend: "answer A", needs: "fact" })
  addLedger(w, { event: "answer", id: "ans1", item: `commit:${a}`, situation: "s", options: [], choice: "go", reason: null, reason_from: "none", scope: "once", replaces: null })
  addLedger(w, { event: "park", item: `commit:${a}`, why: "unfinished", recommend: "redo A", needs: "later" })
  addLedger(w, { event: "adopt", job: "j", sha: b, head: b })

  const { out, md } = board(w)
  expect(out.owner).toBe(0)
  expect(out.run.map((i: any) => [i.kind, i.id, i.step])).toEqual([["commit", b.slice(0, 10), "test, review and land it"]])
  expect(md).not.toContain("redo A")
  expect(md).not.toContain("answer A")
})

test.each([
  ["owner hold on same job", "same-owner"],
  ["later park on unrelated job", "unrelated-later"],
] as const)("exact full SHA identity prevents 10-character prefix collisions from hiding parked commits (%s)", (_label, mode) => {
  const w = new World(HANDS_OFF).begin()
  const prefix = "1234567890"
  const shaA = prefix + "a".repeat(30)
  const shaB = prefix + "b".repeat(30)
  if (mode === "same-owner") {
    addLedger(w, { event: "job", job: "j", motion: "stack", what: "ship parser fix", origin: "internal" })
    addLedger(w, { event: "adopt", job: "j", sha: shaA, head: shaA })
    addLedger(w, { event: "park", item: `commit:${shaA}`, why: "owner hold on A", recommend: "decide full sha A", needs: "authority" })
    addLedger(w, { event: "adopt", job: "j", sha: shaB, head: shaB })
  } else {
    addLedger(w, { event: "job", job: "j1", motion: "stack", what: "ended job", origin: "internal" })
    addLedger(w, { event: "adopt", job: "j1", sha: shaA, head: shaA })
    addLedger(w, { event: "park", item: `commit:${shaA}`, why: "unrelated A", recommend: "continue full sha A", needs: "later" })
    addLedger(w, { event: "job-end", job: "j1", why: "stopped" })
    addLedger(w, { event: "job", job: "j2", motion: "stack", what: "active job", origin: "internal" })
    addLedger(w, { event: "adopt", job: "j2", sha: shaB, head: shaB })
  }

  const { out, md } = board(w)
  if (mode === "same-owner") {
    expect(out.owner).toBe(1)
    expect(md).toContain(`\`commit:${shaA}\` owner hold on A: decide full sha A`)
    expect(out.run.map((i: any) => [i.kind, i.id])).toEqual([["commit", prefix]])
  } else {
    expect(out.run.map((i: any) => [i.kind, i.id])).toEqual([
      ["commit", prefix],
      ["parked", `commit:${shaA}`],
    ])
    expect(md).toContain(`\`commit:${shaA}\` unrelated A: continue full sha A`)
  }
})

function runBoardWithStdoutMode(w: World, mode: "truncate-2000" | "closed-before-start" | "readonly-stdout") {
  const home = path.join(w.root, "ce")
  const harness = `
import json, os, subprocess, sys
mode, script = sys.argv[1], sys.argv[2]
received = 0
if mode == "readonly-stdout":
    out_fd = os.open(os.devnull, os.O_RDONLY)
    p = subprocess.Popen([sys.executable, script], stdout=out_fd, stderr=subprocess.PIPE, text=True)
    os.close(out_fd)
    _, err = p.communicate()
else:
    r_fd, w_fd = os.pipe()
    if mode == "closed-before-start":
        os.close(r_fd)
        p = subprocess.Popen([sys.executable, script], stdout=w_fd, stderr=subprocess.PIPE, text=True)
        os.close(w_fd)
        _, err = p.communicate()
    else:
        p = subprocess.Popen([sys.executable, script], stdout=w_fd, stderr=subprocess.PIPE, text=True)
        os.close(w_fd)
        while received < 2000:
            chunk = os.read(r_fd, 2000 - received)
            if not chunk:
                break
            received += len(chunk)
        os.close(r_fd)
        _, err = p.communicate()
print(json.dumps({"returncode": p.returncode, "stderr": err, "received": received}))
`
  const r = spawnSync("python3", ["-c", harness, mode, BOARD], {
    cwd: w.repo,
    env: { ...w.env, COMPOUND_ENGINEERING_HOME: home },
    encoding: "utf8",
  })
  if (r.status !== 0) throw new Error(`harness failed (${r.status}): ${r.stderr}`)
  const res = JSON.parse(r.stdout) as { returncode: number; stderr: string; received: number }
  const afgDir = path.join(home, "afg")
  return {
    ...res,
    files: readdirSync(afgDir).sort(),
    boardJson: JSON.parse(readFileSync(path.join(afgDir, "board.json"), "utf8")),
    boardMd: readFileSync(path.join(afgDir, "board.md"), "utf8"),
    reposJson: JSON.parse(readFileSync(path.join(afgDir, "repos.json"), "utf8")),
  }
}

test.each([
  ["large output truncated by early reader close", "truncate-2000", true],
  ["tiny buffered output with reader already closed", "closed-before-start", false],
] as const)("a closed stdout pipe exits nonzero quietly after saving both board files (%s)", (_label, mode, large) => {
  const w = new World(HANDS_OFF).begin()
  if (large) addLedger(w, { event: "park", item: "idea:big", why: "x".repeat(300_000), recommend: "continue", needs: "later" })
  const res = runBoardWithStdoutMode(w, mode)
  expect(res.returncode).toBe(1)
  expect(res.stderr).toBe("")
  if (large) expect(res.received).toBe(2000)
  expect(res.files).toEqual(["board.json", "board.md", "repos.json"])
  expect(res.reposJson).toEqual([w.repo])
  expect(res.boardJson.repos[0].path).toBe(w.repo)
  expect(res.boardMd).toContain("# In flight")
  if (large) {
    expect(res.boardJson.repos[0].items.some((i: any) => i.id === "idea:big")).toBe(true)
    expect(res.boardMd).toContain("`idea:big`")
  }
})

test("a non-BrokenPipeError stdout failure is not suppressed", () => {
  const w = new World(HANDS_OFF).begin()
  const res = runBoardWithStdoutMode(w, "readonly-stdout")
  expect(res.returncode).not.toBe(0)
  expect(res.stderr).toContain("OSError")
  expect(res.stderr).not.toContain("BrokenPipeError")
})

const futureDay = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

test.each(["access", "authority", "fact"] as const)(
  "an unanswered owner question on an idea stays an owner hold after a needs:later re-park (%s)",
  (needs) => {
    const w = new World(HANDS_OFF).begin()
    expect(w.run(["park", "--token", w.token, "--item", "idea:gate", "--why", `owner ${needs} needed`,
      "--recommend", `decide ${needs} gate`, "--needs", needs, "--tried", "checked scope"]).json).toEqual({ parked: "idea:gate" })
    expect(w.run(["park", "--token", w.token, "--item", "idea:gate", "--why", "deferred follow-up",
      "--recommend", "runner retry later", "--needs", "later", "--tried", "rechecked"]).json).toEqual({ parked: "idea:gate" })
    expect(w.run(["job", "--token", w.token, "--motion", "backlog", "--what", "take up gate", "--origin", "idea:gate"]).json)
      .toMatchObject({ allowed: false, reasons: ["owner-decides"] })

    const { out, json, md } = board(w)
    expect(out.run).toEqual([])
    expect(out.owner).toBe(1)
    expect(json.items).toEqual([
      expect.objectContaining({
        kind: "parked",
        id: "idea:gate",
        who: "owner",
        title: `owner ${needs} needed`,
        step: `decide ${needs} gate`,
      }),
    ])
    expect(md).toContain(`Yours to decide:\n- \`idea:gate\` owner ${needs} needed: decide ${needs} gate`)
    expect(md).not.toContain("The run's:")
    expect(md).not.toContain("runner retry later")
    expect(md).not.toContain("deferred follow-up")
  },
)

test.each(["access", "authority"] as const)(
  "an answered owner question on an idea re-parked as needs:later stays the run's (%s)",
  (needs) => {
    const w = new World(HANDS_OFF).begin()
    expect(w.run(["park", "--token", w.token, "--item", "idea:answered", "--why", "old owner hold",
      "--recommend", "old owner advice", "--needs", needs, "--tried", "checked scope"]).json).toEqual({ parked: "idea:answered" })
    expect(w.run(["answer", "--item", "idea:answered", "--situation", "owner reviewed", "--choice", "proceed",
      "--reason-from", "none", "--scope", "once"]).json).toMatchObject({ item: "idea:answered" })
    expect(w.run(["park", "--token", w.token, "--item", "idea:answered", "--why", "queued follow-up",
      "--recommend", "build next run", "--needs", "later", "--tried", "queued"]).json).toEqual({ parked: "idea:answered" })

    const { out, json, md } = board(w)
    expect(out.owner).toBe(0)
    expect(out.run).toEqual([
      expect.objectContaining({
        kind: "parked",
        id: "idea:answered",
        who: "run",
        title: "queued follow-up",
        step: "build next run",
      }),
    ])
    expect(json.items).toEqual([
      expect.objectContaining({
        kind: "parked",
        id: "idea:answered",
        who: "run",
        title: "queued follow-up",
        step: "build next run",
      }),
    ])
    expect(md).toContain("The run's:\n- `idea:answered` queued follow-up: build next run")
    expect(md).not.toContain("Yours to decide:")
    expect(md).not.toContain("old owner hold")
    expect(md).not.toContain("old owner advice")
  },
)

test("a new unanswered owner question after an earlier answer on an idea survives a needs:later re-park", () => {
  const w = new World(HANDS_OFF).begin()
  expect(w.run(["park", "--token", w.token, "--item", "idea:reopened", "--why", "first owner hold",
    "--recommend", "first owner advice", "--needs", "access", "--tried", "checked"]).json).toEqual({ parked: "idea:reopened" })
  expect(w.run(["answer", "--item", "idea:reopened", "--situation", "first answered", "--choice", "granted",
    "--reason-from", "none", "--scope", "once"]).json).toMatchObject({ item: "idea:reopened" })
  expect(w.run(["park", "--token", w.token, "--item", "idea:reopened", "--why", "second owner hold",
    "--recommend", "approve second gate", "--needs", "authority", "--tried", "rechecked"]).json).toEqual({ parked: "idea:reopened" })
  expect(w.run(["park", "--token", w.token, "--item", "idea:reopened", "--why", "paused again",
    "--recommend", "runner retry again", "--needs", "later", "--tried", "paused"]).json).toEqual({ parked: "idea:reopened" })

  const { out, json, md } = board(w)
  expect(out.run).toEqual([])
  expect(out.owner).toBe(1)
  expect(json.items).toEqual([
    expect.objectContaining({
      kind: "parked",
      id: "idea:reopened",
      who: "owner",
      title: "second owner hold",
      step: "approve second gate",
    }),
  ])
  expect(md).toContain("Yours to decide:\n- `idea:reopened` second owner hold: approve second gate")
  expect(md).not.toContain("first owner hold")
  expect(md).not.toContain("runner retry again")
})

test("normal deferred and waiting ideas keep their runner and waiting assignments", () => {
  const w = new World(HANDS_OFF).begin()
  const waitDate = `date:${futureDay(5)}`
  expect(w.run(["park", "--token", w.token, "--item", "idea:deferred", "--why", "deferred work",
    "--recommend", "continue deferred work", "--needs", "later", "--tried", "scoped"]).json).toEqual({ parked: "idea:deferred" })
  expect(w.run(["park", "--token", w.token, "--item", "idea:waiting", "--why", "wait for date",
    "--recommend", "resume after date", "--needs", "later", "--until", waitDate, "--tried", "checked schedule"]).json).toEqual({ parked: "idea:waiting" })
  expect(w.run(["park", "--token", w.token, "--item", "idea:answered-wait", "--why", "old hold",
    "--recommend", "old advice", "--needs", "authority", "--tried", "checked"]).json).toEqual({ parked: "idea:answered-wait" })
  expect(w.run(["answer", "--item", "idea:answered-wait", "--situation", "resolved", "--choice", "go",
    "--reason-from", "none", "--scope", "once"]).json).toMatchObject({ item: "idea:answered-wait" })
  expect(w.run(["park", "--token", w.token, "--item", "idea:answered-wait", "--why", "wait after answer",
    "--recommend", "resume answered work", "--needs", "later", "--until", waitDate, "--tried", "scheduled"]).json).toEqual({ parked: "idea:answered-wait" })

  const { out, json, md } = board(w)
  expect(out.owner).toBe(0)
  expect(out.run).toEqual([
    expect.objectContaining({
      kind: "parked",
      id: "idea:deferred",
      who: "run",
      title: "deferred work",
      step: "continue deferred work",
    }),
  ])
  expect(json.items).toEqual([
    expect.objectContaining({ kind: "parked", id: "idea:deferred", who: "run", step: "continue deferred work" }),
    expect.objectContaining({ kind: "parked", id: "idea:waiting", who: "waiting", step: `resume after date (waiting for ${waitDate})` }),
    expect.objectContaining({ kind: "parked", id: "idea:answered-wait", who: "waiting", step: `resume answered work (waiting for ${waitDate})` }),
  ])
  expect(md).toContain("The run's:\n- `idea:deferred` deferred work: continue deferred work")
  expect(md).toContain(`Waiting (by main as last fetched):\n- \`idea:waiting\` wait for date: resume after date (waiting for ${waitDate})\n- \`idea:answered-wait\` wait after answer: resume answered work (waiting for ${waitDate})`)
  expect(md).not.toContain("Yours to decide:")
})
