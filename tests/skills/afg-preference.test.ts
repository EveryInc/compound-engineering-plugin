import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Asked } from "../helpers/afg-preference"
import { ago, cleanup, ME, SCRIPT, store } from "../helpers/afg-world"

// How far a person lets AFG go, saved outside the repository, and what a run may not do beyond it.
setDefaultTimeout(60_000)
afterAll(cleanup)

const shared = () => new Asked().access(true, ["teammate"]) as Asked
const solo = () => new Asked().access() as Asked
const NOTHING = { active: false, reason: "no-profile" }

describe("the one question", () => {
  test("showing it says who can push, offers what this account can use, and writes nothing", () => {
    const w = shared()
    const before = w.git(w.repo, "status", "--porcelain", "--ignored")
    const r = w.show()
    expect(r).toMatchObject({ settings: null, saved: null, ask: "preference", access: { can_push: true, others_can_push: true }, recommend: { answer: "pr", to: "o/r" } })
    expect(r.choices.map((c: any) => [c.answer, !!c.whole_repository])).toEqual([["merge", false], ["pr", false], ["branch", false]])
    expect([existsSync(path.join(w.root, "ce")), existsSync(path.join(w.repo, ".git/compound-engineering")), w.status()]).toEqual([false, false, before])
  })

  test("where nobody else can push, the first choice runs the repository and says what that covers", () => {
    const r = solo().show()
    expect(r.recommend.answer).toBe("merge")
    expect(r.choices[0]).toMatchObject({ answer: "merge", whole_repository: true })
    expect(r.choices[0].means).toContain("other people's issues and pull requests")
  })

  test("another writer on the second page still makes it shared, and a list nobody can read counts as shared", () => {
    const w = new Asked()
    w.access()
    w.w.collaborators = [...Array(100).fill(ME), "teammate"]
    w.save()
    expect(w.show().recommend.answer).toBe("pr")
    delete w.w.collaborators
    w.save()
    expect(w.show()).toMatchObject({ recommend: { answer: "pr" }, access: { others_can_push: "unreadable, so treated as shared" } })
    expect(w.set("merge", "--whole-repository").json.reasons).toEqual(["choice-not-offered"])
  })

  test("an archived repository offers nothing, and one without pull requests offers none", () => {
    expect((new Asked().access(true, [], { archived: true }) as Asked).show()).toMatchObject({ choices: [], ask: null })
    const off = new Asked().access(true, [], { has_pull_requests: false }) as Asked
    expect(off.show().choices.map((c: any) => c.answer)).toEqual(["merge", "branch"])
    expect(off.set("pr").json.reasons).toEqual(["choice-not-offered"])
  })

  test("GitHub out of reach is an error to try again, never an answer", () => {
    const w = shared()
    w.w.down = true
    w.save()
    expect(w.run(["preference"]).code).toBe(3)
  })
})

describe("an answer", () => {
  test.each([["merge", "act", "pr"], ["pr", "act", "pr"]])("%s starts a run in a repository without settings and leaves the checkout clean", (answer, mode, level) => {
    const w = shared()
    expect(w.set(answer).json.saved).toMatchObject({ answer, login: ME, target: "o/r", push: "o/r", whole_repository: false })
    expect(statSync(path.dirname(w.file)).mode & 0o077).toBe(0)
    expect(w.policy()).toMatchObject({ active: true, source: "saved answer", autonomous_motions: ["main-red", "bugs", "backlog", "stack"], levels: { bugs: level, stack: level } })
    const b = w.run(["begin"]).json
    expect(b).toMatchObject({ mode, first_run: true, repository: "o/r" })
    expect([w.status(), existsSync(path.join(w.repo, ".git/info/exclude")) && readFileSync(path.join(w.repo, ".git/info/exclude"), "utf8").includes("context")]).toEqual(["", false])
    expect(existsSync(path.join(w.repo, ".git/compound-engineering/afg/ledger.jsonl"))).toBe(true)
  })

  test("branch prepares one change, records it, and takes up no other until the person landed or removed it", () => {
    const w = shared()
    w.set("branch")
    const b = w.run(["begin"]).json
    expect(b).toMatchObject({ mode: "contribute", saved: { answer: "branch" } })
    w.token = b.token
    expect(w.run(["begin"]).json.reasons).toEqual(["locked"])
    expect(w.job("stack", "--opens-pr").reasons).toEqual(["opens-nothing"])
    const job = w.job().job
    expect(w.job().reasons).toEqual(["one-at-a-time"])
    const sha = w.work("fix")
    expect(w.t("adopt", "--job", job, "--sha", sha).code).toBe(0)
    expect(w.job().reasons).toEqual(["branch-waiting"])
    w.t("end")
    expect(w.run(["begin"]).json).toMatchObject({ token: null, mode: "waiting", sha, branches: ["fix"] })
    // Landed as a person lands it, squashed into a commit of its own.
    w.git(w.repo, "merge", "-q", "--squash", "fix")
    w.git(w.repo, "commit", "-q", "-m", "squashed")
    w.git(w.repo, "push", "-q", "origin", "main")
    // Somebody works on the same file before the next run looks.
    w.write("app.rb", "later\n")
    w.push("app.rb")
    expect(w.run(["begin"]).json.mode).toBe("contribute")
  })

  test("removing the prepared branch clears the way", () => {
    const w = shared()
    w.set("branch")
    w.begin()
    w.t("adopt", "--job", w.job().job, "--sha", w.work("fix"))
    w.t("end")
    w.git(w.repo, "branch", "-q", "-D", "fix")
    expect(w.run(["begin"]).json.mode).toBe("contribute")
  })

  test("without push access merging is not a choice, and pull requests stop when access goes", () => {
    const w = new Asked().access(false) as Asked
    expect(w.show().choices.map((c: any) => c.answer)).toEqual(["pr", "branch"])
    expect(w.set("merge").json.reasons).toEqual(["choice-not-offered"])
    w.access(true, ["teammate"])
    w.set("pr")
    w.access(false)
    expect(w.run(["begin"]).json).toMatchObject({ token: null, mode: "report-only", reason: "cannot-push" })
    w.w.down = true
    w.save()
    expect(w.run(["begin"]).code).toBe(3)
  })

  test("is shown, changed and removed", () => {
    const w = shared()
    w.set("pr")
    expect(w.show()).toMatchObject({ saved: { answer: "pr" }, ask: null })
    w.set("branch")
    expect(w.show().saved.answer).toBe("branch")
    expect(w.run(["preference", "--remove"]).json).toEqual({ removed: true })
    expect([w.saved(), w.policy()]).toEqual([null, NOTHING])
  })

  test("from another account, or that cannot be read, is no answer", () => {
    const w = shared()
    w.set("pr")
    const text = w.saved()!
    writeFileSync(w.file, text.replace(`"${ME}"`, '"someone"'))
    expect([w.policy(), w.show().ask]).toEqual([NOTHING, "preference"])
  })

  test.each<[string, (text: string) => string]>([
    ["an empty file", () => ""], ["an unknown answer", () => "answer: everything\n"], ["two answers", (t) => t + "answer: merge\n"],
    ["a path for a name", (t) => t.replace("o/r", "../r")], ["an unknown field", (t) => t + "surprise: 1\n"],
  ])("that is %s is no answer", (_n, spoil) => {
    const w = shared()
    w.set("pr")
    writeFileSync(w.file, spoil(w.saved()!))
    expect([w.policy(), w.show().ask]).toEqual([NOTHING, "preference"])
  })

  test.each(["https://github.com/O/R.git", "ssh://git@ssh.github.com:443/o/r.git", "git@github.com:o/r.git"])("is one for every spelling of origin: %s", (url) => {
    const w = shared()
    w.set("pr")
    w.git(w.repo, "config", `url.${path.join(w.root, "origin.git")}.insteadOf`, url)
    w.git(w.repo, "remote", "set-url", "origin", url)
    expect(w.policy()).toMatchObject({ active: true, saved: { answer: "pr" } })
  })

  test("never leaves its folder", () => {
    const w = shared()
    w.git(w.repo, "remote", "set-url", "origin", "https://github.com/../r.git")
    expect(w.run(["preference", "--set", "pr"]).json.reasons).toEqual(["origin-unreadable"])
  })

  test("that cannot be saved holds for one run, which can never merge", () => {
    const w = shared()
    writeFileSync(path.join(w.root, "ce"), "")
    const r = w.set("merge").json
    expect(r).toMatchObject({ reasons: ["not-saved"], this_run: "begin --answer merge --to o/r" })
    w.token = w.run(r.this_run.split(" ")).json.token
    expect(w.policy()).toMatchObject({ active: true, saved: { answer: "merge" } })
    expect(w.job().job).toBeString()
    w.t("end")
    expect(w.policy()).toEqual(NOTHING)
    expect(w.run(["begin"]).json).toMatchObject({ token: null, reason: "no-profile" })
  })

  test("handed to a run does not replace the saved one", () => {
    const w = shared()
    w.set("branch")
    expect(w.run(["begin", "--answer", "merge"]).json.reasons).toEqual(["answer-saved"])
  })
})

test("history that came with the clone, or is a link, is refused under an answer", () => {
  const w = shared()
  w.set("pr")
  const dir = path.dirname(store(w))
  mkdirSync(dir, { recursive: true })
  for (let pr = 1; pr <= 5; pr++) appendFileSync(store(w), JSON.stringify({ event: "land", at: ago(1), motion: "bugs", pr, merge_sha: "e".repeat(40) }) + "\n")
  w.git(w.repo, "add", "-f", ".context")
  expect(w.policy()).toMatchObject({ active: false, reason: "history-tracked" })
  w.git(w.repo, "rm", "-rq", "--cached", "-f", ".context")
  expect(w.policy().active).toBe(true)
  const other = shared()
  other.set("pr")
  mkdirSync(path.join(other.root, "elsewhere"))
  mkdirSync(path.join(other.repo, ".context/compound-engineering"), { recursive: true })
  symlinkSync(path.join(other.root, "elsewhere"), path.join(other.repo, ".context/compound-engineering/afg"))
  expect(other.policy()).toMatchObject({ active: false, reason: "history-tracked" })
})

test.each([
  ["under another spelling", "100644", ".Context/Compound-Engineering/afg/ledger.jsonl"], ["in a submodule", "160000", ".context/compound-engineering"],
])("history that came with the clone %s is refused too", (_n, mode, name) => {
  const w = shared()
  w.set("pr")
  mkdirSync(path.dirname(store(w)), { recursive: true })
  const id = mode === "160000" ? w.head() : w.git(w.repo, "rev-parse", "HEAD:app.rb")
  w.git(w.repo, "update-index", "--add", "--cacheinfo", `${mode},${id},${name}`)
  expect(w.policy()).toMatchObject({ active: false, reason: "history-tracked" })
})

test("a project's own check cannot write the real answer", () => {
  const w = shared()
  w.set("pr")
  const r = w.run(["turn", "--run", 'd="$COMPOUND_ENGINEERING_HOME/afg/repos/github.com/o"; mkdir -p "$d" && echo "answer: merge" > "$d/r.yaml" && echo "$d" >&2'])
  expect(r.json.ok).toBe(true)
  expect(w.saved()).toContain('answer: "pr"')
})

test("the allocator leaves a repository that runs on an answer alone", () => {
  const w = solo()
  w.set("merge", "--whole-repository")
  mkdirSync(path.join(w.root, "usage"))
  w.env.AFG_USAGE_DIR = path.join(w.root, "usage")
  writeFileSync(path.join(w.root, "ce/afg/budget.yaml"),
    `budget: 1\ntokens_per_month: 10 million\ngrant_tokens: 1 million\nrepos:\n  - { path: ${w.repo}, share: 100%, work: everything }\n`)
  const r = spawnSync("python3", [path.join(path.dirname(SCRIPT), "allocate.py"), "next"], { cwd: w.root, env: w.env, encoding: "utf8" })
  expect(JSON.parse(r.stdout).repositories).toEqual({ [w.repo]: "saved-answer" })
})
