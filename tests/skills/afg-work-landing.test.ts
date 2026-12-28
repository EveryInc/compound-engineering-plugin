import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { ago, store, cleanup, HANDS_OFF, ME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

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

  test.each([4])("refuses while a commit %i back carries an outside status", (n) => {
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

  test.each(["authority"])("keeps an idea that asked the owner for %s, even parked again as later", (needs) => {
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
    ["landed a part and its own job took it up again for nothing", [...landedOnce, row("adopt", { job: "a", sha: "a2", head: "a2" }), ends("a")], true],
    ["had two jobs since, of which one landed", [...landedOnce, ...takes("b"), ...takes("c"), lands("b"), ends("b"), ends("c")], false],
    ["had two jobs since, of which one still works", [...landedOnce, ...takes("b"), ...takes("c"), ends("c")], false],
    ["had two jobs since that both ended", [...landedOnce, ...takes("b"), ...takes("c"), ends("b"), ends("c")], true],
    ["was parked again while its first job worked, which landed after it", [parks, ...takes("a"), parks, ...takes("b"), lands("a"), ends("b")], true],
    ["was answered between cycles and not parked again", [...landedOnce, answers, ...takes("b"), ends("b")], false],
    ["was answered while its second job worked", [...landedOnce, ...takes("b"), answers, ends("b")], false],
    ["was dropped between cycles and not parked again", [...landedOnce, drops, ...takes("b"), ends("b")], false],
    ["was answered, parked again and taken up for nothing", [...landedOnce, answers, parks, ...takes("b"), ends("b")], true],
    ["had its PR rejected and its job ended", [parks, ...takes("a", 7), rejects(7), ends("a")], false],
    ["had its PR rejected, reopened and worked on again", [parks, ...takes("a", 7), rejects(7), row("adopt", { job: "a", pr: 7, head: "n" }), ends("a")], false],
    ["had one PR rejected and its other job ended", [parks, ...takes("a", 7), ...takes("b"), rejects(7), ends("b")], false],
    ["was parked again after its PR was closed, which was recorded later", [parks, ...takes("a", 7), parks, rejects(7)], true],
    ["had its PR rejected, was parked again, and its next job ended with nothing", [parks, ...takes("a", 7), rejects(7), parks, ...takes("b"), ends("b")], true],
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
