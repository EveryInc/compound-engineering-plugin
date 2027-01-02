import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { Asked, begun } from "../helpers/afg-preference"
import { cleanup, HANDS_OFF, ME } from "../helpers/afg-world"

// What a run under a saved answer may publish.
setDefaultTimeout(60_000)
afterAll(cleanup)

describe("publishing", () => {
  test("one push is allowed for one commit, branch and base, and only its pull request is then the run's own", () => {
    const w = begun()
    w.pr(4, { "mine.rb": "x\n" }, { login: ME })
    const j = w.made("fix")
    expect(w.publish(j, "fix")).toMatchObject({ authorized: j.sha, push: ["origin", `${j.sha}:refs/heads/fix`], repository: "o/r", base: "main", pr: null })
    const adopt = (n: number, o: object) => {
      w.open(n, j.sha, "fix", o)
      return w.t("adopt", "--job", j.job, "--pr", `${n}`, "--head", j.sha).json.reasons
    }
    expect(adopt(5, { baseRefName: "release" })).toEqual(["not-authorized"])
    expect(adopt(5, { headRefName: "other" })).toEqual(["not-authorized"])
    // One the person had open before the push was asked for.
    expect(adopt(3, {})).toEqual(["not-authorized"])
    expect(adopt(5, {})).toBeUndefined()
    expect(w.status()).toBe("")
  })

  /** A recorded commit in a worktree of its own, and its open pull request unless it waits. */
  const inTree = (w: Asked, name: string, pr?: number) => {
    const j = w.made(name, { [`${name}.rb`]: "x\n" })
    w.git(w.repo, "worktree", "add", "-q", `${w.root}/${name}`, name)
    w.t("adopt", "--job", j.job, "--sha", j.sha)
    if (!pr) return
    w.publish(j, name)
    w.open(pr, j.sha, name)
    expect(w.t("adopt", "--job", j.job, "--pr", `${pr}`, "--head", j.sha).json.reasons).toBeUndefined()
  }

  test("once its pull request holds a commit, the worktree and branch it was made in go, and unpublished work stays", () => {
    const w = begun()
    inTree(w, "sent", 5)
    inTree(w, "waits")
    expect(w.t("clean").json).toMatchObject({ removed: [`${w.root}/sent`, "refs/heads/sent"], left: [] })
    expect(w.git(w.repo, "branch", "--format=%(refname:short)").split("\n")).toEqual(["main", "waits"])
  })

  test("a commit its pull request no longer holds stays, with its worktree", () => {
    const w = begun()
    inTree(w, "sent", 5)
    const theirs = w.work("rewritten", { "other.rb": "o\n" })
    w.git(w.repo, "push", "-q", "-f", "origin", `${theirs}:refs/heads/sent`, `${theirs}:refs/pull/5/head`)
    w.w.prs[5].headRefOid = theirs
    w.save()
    expect(w.t("clean").json.removed).toEqual([])
  })

  test("one job opens one pull request", () => {
    const w = begun()
    const { job } = w.opened(11)
    const sha = w.work("second", { "2.rb": "2\n" })
    w.t("adopt", "--job", job, "--sha", sha)
    expect(w.publish({ job, sha }, "second").reasons).toContain("job-already-used")
  })

  test.each([["exactly its two parents", false, undefined], ["a change of its own", true, ["not-authorized"]]])("a branch brought up to date by a merge that holds %s", (_n, more, reasons) => {
    const w = begun()
    const { job, sha } = w.opened(11)
    w.add({ event: "update", pr: 11, head: sha })
    w.write("app.rb", "theirs\n")
    const main = w.push("app.rb")
    w.git(w.repo, "checkout", "-q", "--detach", sha)
    w.git(w.repo, "merge", "-q", "--no-commit", "--no-ff", main)
    if (more) w.write("app.rb", "slipped in\n")
    const head = w.commit("up to date", ["app.rb"])
    w.git(w.repo, "checkout", "-q", "main")
    w.open(11, head, "w11")
    expect(w.t("adopt", "--job", job, "--pr", "11", "--head", head).json.reasons).toEqual(reasons)
  })

  test("a pull request nobody asked about first is never the run's own", () => {
    const w = begun()
    const j = w.made("fix")
    w.open(5, j.sha, "fix")
    expect(w.t("adopt", "--job", j.job, "--pr", "5", "--head", j.sha).json.reasons).toEqual(["not-authorized"])
  })

  test("is refused for another commit, somebody's commit, the default branch and a branch that exists", () => {
    const w = begun()
    const j = w.made("fix")
    expect(w.publish({ ...j, sha: w.work("other", { "b.rb": "b\n" }) }, "fix").reasons).toEqual(["not-adopted"])
    expect(w.publish(j, "main").reasons).toContain("default-branch")
    w.git(w.repo, "push", "-q", "origin", "origin/main:refs/heads/taken")
    expect(w.publish(j, "taken").reasons).toEqual(["branch-taken"])
    w.git(w.repo, "config", "user.email", "else@example.invalid")
    expect(w.publish(j, "fix").reasons).toEqual(["author-not-trusted"])
  })

  test("is refused when push access goes, when the project takes no pull requests, and when only a branch was asked for", () => {
    const w = begun()
    const j = w.made("fix")
    w.access(false)
    expect(w.publish(j, "fix").reasons).toContain("cannot-push")
    w.access(true, ["teammate"], { has_pull_requests: false })
    expect(w.publish(j, "fix").reasons).toEqual(["pull-requests-off"])
    const b = begun("branch")
    const job = b.job().job
    const sha = b.work("fix")
    b.t("adopt", "--job", job, "--sha", sha)
    expect(b.publish({ job, sha }, "fix").reasons).toEqual(["publishes-nothing"])
  })

  test.each([["pull requests", HANDS_OFF], ["direct landing", HANDS_OFF + "autonomous_landing: direct\n"]])("a branch answer publishes nothing under a hands-off file with %s", (_n, team) => {
    const w = begun("branch", ["teammate"], team)
    const job = w.job().job
    const sha = w.work("fix")
    w.t("adopt", "--job", job, "--sha", sha)
    expect(w.publish({ job, sha }, "fix").reasons).toEqual(["publishes-nothing"])
    expect(w.t("direct", "--sha", sha, "--job", job).json.reasons).toContain("level-below-merge")
  })

  test("work carries no Compound Engineering files into a project that has none, and may where it keeps them", () => {
    const w = begun()
    const j = w.made("fix", { "app.rb": "x\n", "docs/plans/p.md": "p\n", "docs/solutions/a/s.md": "s\n" })
    expect(w.publish(j, "fix")).toMatchObject({ reasons: ["not-the-projects"], files: ["docs/plans/p.md", "docs/solutions/a/s.md"] })
    w.write("docs/plans/first.md", "first\n")
    w.push("docs/plans/first.md")
    const k = w.made("again", { "app.rb": "y\n", "docs/plans/p.md": "p\n" })
    expect(w.publish(k, "again").authorized).toBe(k.sha)
  })

  test("three open is the most where others push, repairs and parked ones included, and a fix to one of them still goes out", () => {
    const w = begun("merge")
    const first = w.opened(11)
    w.opened(12)
    w.opened(13)
    w.t("park", "--item", "pr:12", "--updated", "2026-01-01T00:00:00Z", "--why", "x", "--recommend", "y", "--needs", "fact", "--tried", "z")
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(w.job("stack", "--opens-pr").reasons).toEqual(["open-pr-cap"])
    expect(w.job("main-red", "--opens-pr").reasons).toEqual(["open-pr-cap"])
    const late = w.job("stack").job
    const sha = w.work("late", { "late.rb": "l\n" })
    w.t("adopt", "--job", late, "--sha", sha)
    expect(w.publish({ job: late, sha }, "late").reasons).toEqual(["open-pr-cap"])
    const fix = w.work("more", { "f11.rb": "fixed\n" }, first.sha)
    expect(w.publish({ job: first.job, sha: fix }, "w11", "--pr", "11").authorized).toBe(fix)
    expect(w.publish({ job: first.job, sha: fix }, "w12", "--pr", "12").reasons).toEqual(["not-yours"])
    w.open(11, fix, "w11")
    expect(w.t("adopt", "--job", first.job, "--pr", "11", "--head", fix).json.reasons).toBeUndefined()
  })

  test("an update never rewrites what is there, nor adds to a branch somebody else moved", () => {
    const w = begun()
    const { job } = w.opened(11)
    expect(w.publish({ job, sha: w.work("apart", { "z.rb": "z\n" }) }, "w11", "--pr", "11").reasons).toContain("not-fast-forward")
    const theirs = w.git(w.repo, "commit-tree", "-p", "w11", "-m", "theirs", "w11^{tree}")
    w.open(11, theirs, "w11")
    expect(w.publish({ job, sha: theirs }, "w11", "--pr", "11").reasons).toEqual(["not-yours"])
  })

  test("another account that may push from now on brings the shared limit at once", () => {
    const w = begun("merge", [])
    for (const n of [11, 12, 13]) w.opened(n)
    const j = w.made("fourth", { "4.rb": "4\n" })
    w.access(true, ["teammate"])
    expect(w.publish(j, "fourth").reasons).toEqual(["open-pr-cap"])
    w.access(true, [])
    expect(w.publish(j, "fourth").authorized).toBe(j.sha)
  })
})
