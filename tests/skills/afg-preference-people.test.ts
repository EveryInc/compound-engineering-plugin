import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { Asked, begun, board } from "../helpers/afg-preference"
import { cleanup, HANDS_OFF, ME } from "../helpers/afg-world"

// Whose work a run under a saved answer may touch, and when its own work is the person's.
setDefaultTimeout(60_000)
afterAll(cleanup)

const issue = (w: Asked, n: number, over: object = {}) => {
  w.w.issues[n] = { number: n, user: { login: "someone" }, state: "open", assignees: [], updated_at: "t", ...over }
  w.save()
}

describe("other people's work", () => {
  const close = (w: Asked, kind: string, n: number, evidence: string) =>
    w.t("close", "--kind", kind, "--number", `${n}`, "--as", "fixed", "--evidence", evidence, "--comment", "This was fixed by an earlier change.").json
  const tip = (w: Asked) => `commit:${w.git(w.repo, "rev-parse", "origin/main")}`

  test.each([
    ["in a shared repository", "merge", ["teammate"], null], ["with a pull request answer", "pr", [], null],
    ["before merging is earned", "merge", [], null], ["under a hands-off file this person capped", "pr", [], HANDS_OFF],
  ] as const)("closing it is refused %s", (_n, answer, others, team) => {
    const w = begun(answer, [...others], team, ...(answer === "merge" && !others.length ? ["--whole-repository"] : []))
    issue(w, 7)
    w.pr(8, { "b.rb": "b\n" }, { login: "someone" })
    expect(close(w, "issue", 7, tip(w)).reasons).toContain("not-yours")
    expect(close(w, "pr", 8, tip(w)).reasons).toContain("not-yours")
    expect(w.writes()).toEqual([])
  })

  test("a job takes up an issue nobody has, and no pull request or issue that is somebody's", () => {
    const w = begun()
    issue(w, 1)
    issue(w, 2, { assignees: [{ login: ME }] })
    issue(w, 3, { assignees: [{ login: "teammate" }] })
    w.pr(8, { "b.rb": "b\n" }, { login: "someone" })
    const from = (origin: string) => w.job("backlog", "--origin", origin).reasons
    expect([from("issue:3"), from("pr:8"), from("issue:1"), from("issue:2")]).toEqual([["issue-taken"], ["not-yours"], undefined, undefined])
    w.w.issue_list = [1, 3].map((n) => ({ number: n, title: "t", author: { login: "someone" }, updatedAt: "t", labels: [], assignees: w.w.issues[n].assignees }))
    w.save()
    const seen = w.run(["observe"]).json
    expect(seen.issues.map((i: any) => [i.number, i.for_this_run])).toEqual([[1, true], [3, false]])
    expect(seen.prs.map((p: any) => [p.number, p.for_this_run])).toEqual([[8, false]])
  })

  test.each([["another account may push", ["teammate"]], ["nobody can tell who may push", null]])("running the whole repository reaches them until %s, which the person hears once", (_n, others) => {
    const w = begun("merge", [], null, "--whole-repository")
    w.pr(8, { "b.rb": "b\n" }, { login: "someone" })
    expect(w.run(["observe"]).json.prs[0].for_this_run).toBeUndefined()
    expect(w.job("backlog", "--origin", "pr:8").job).toBeString()
    w.access(true, others ?? [])
    if (!others) { delete w.w.collaborators; w.save() }
    expect(w.job("backlog", "--origin", "pr:8").reasons).toEqual(["not-yours"])
    w.t("end")
    const first = w.run(["begin"]).json
    expect([first.whole_repository, typeof first.tell_owner]).toEqual([false, "string"])
    w.token = first.token
    w.t("end")
    expect(w.run(["begin"]).json.tell_owner).toBeUndefined()
  })

  test("an answer given where others push never grows to cover them", () => {
    const w = begun("merge", ["teammate"])
    w.access(true, [])
    w.pr(8, { "b.rb": "b\n" }, { login: "someone" })
    expect(w.job("backlog", "--origin", "pr:8").reasons).toEqual(["not-yours"])
  })

  test.each([["merge", null, "author-not-trusted"], ["pr", HANDS_OFF, "level-pr"]] as const)("nobody else's pull request lands under %s", (answer, team, reason) => {
    const w = begun(answer, [], team, ...(answer === "merge" ? ["--whole-repository"] : []))
    const head = w.pr(8, { "package.json": '{\n  "dependencies": { "left": "1.2.1" }\n}\n' })
    expect(w.land(8, head).json.reasons).toContain(reason)
    expect(w.writes()).toEqual([])
  })

  test("AFG takes back its own pull request, except where the file forbids closing", () => {
    const w = begun()
    w.opened(11)
    expect(close(w, "pr", 11, tip(w))).toEqual({ closed: "pr:11" })
    const careful = begun("pr", ["teammate"], "autonomous_profile: cautious\n")
    careful.opened(11)
    expect(close(careful, "pr", 11, tip(careful)).reasons).toEqual(["level-pr"])
  })
})

describe("claiming an issue", () => {
  const RULE = "Ask to be assigned before you start."
  const ready = (answer = "pr") => {
    const w = new Asked().access(true, ["teammate"]) as Asked
    w.write("CONTRIBUTING.md", "Welcome.\n\nAsk to be assigned\nbefore you start.\n")
    w.push("CONTRIBUTING.md")
    w.set(answer)
    w.begin()
    issue(w, 1)
    return { w, job: w.job("backlog", "--origin", "issue:1").job as string }
  }
  const claim = (w: Asked, job: string, rule = RULE, ...how: string[]) => w.t("claim", "--job", job, "--rule", rule, "--rule-file", "CONTRIBUTING.md", ...how).json

  test("is done once, for a rule the project has, on the issue the job is about", () => {
    const { w, job } = ready()
    expect(claim(w, job, "Assign yourself to everything.", "--assign").reasons).toEqual(["rule-not-found"])
    expect(claim(w, w.job().job, RULE, "--assign").reasons).toEqual(["job-missing"])
    expect(claim(w, job, RULE, "--assign")).toEqual({ claimed: 1 })
    expect(claim(w, job, RULE, "--comment", "I would like to work on this.").reasons).toEqual(["already-claimed"])
    expect(w.writes().length).toBe(1)
  })

  test("is not made twice when a run stopped before it could record its comment", () => {
    const { w, job } = ready()
    w.w.comments[1] = [{ user: { login: ME }, body: "I would like to work on this.\n" }]
    w.save()
    expect(claim(w, job, RULE, "--comment", "I would like to work on this.")).toEqual({ claimed: 1 })
    expect(w.writes()).toEqual([])
  })

  test("is not taken as done when GitHub did not assign the issue", () => {
    const { w, job } = ready()
    w.w.assign_ignored = true
    w.save()
    expect(claim(w, job, RULE, "--assign").reasons).toEqual(["not-confirmed-claimed"])
  })

  test("is refused once somebody has the issue, and for an answer that publishes nothing", () => {
    const { w, job } = ready()
    issue(w, 1, { assignees: [{ login: "teammate" }] })
    expect(claim(w, job, RULE, "--comment", "I would like to work on this.").reasons).toEqual(["issue-taken"])
    const b = ready("branch")
    expect(claim(b.w, b.job, RULE, "--assign").reasons).toEqual(["publishes-nothing"])
    expect([...w.writes(), ...b.w.writes()]).toEqual([])
  })
})

describe("finished work", () => {
  test("a reviewed pull request with no checks to wait for is the person's, and no later run takes it up", () => {
    const w = begun()
    const { sha } = w.opened(11)
    for (const at of [sha, w.git(w.repo, "rev-parse", "origin/main")]) w.w.checks[at] = []
    w.w.workflows = []
    w.save()
    expect(board(w).items.map((i: any) => i.who)).toEqual(["run"])
    expect(w.run(["review", "--token", w.token, "--pr", "11"], w.reviewJson(sha)).json.ok).toBe(true)
    expect(board(w).items.map((i: any) => [i.who, i.step])).toEqual([["owner", "read it and merge it"]])
    w.t("end")
    w.begin()
    expect(w.run(["observe"]).json.prs[0]).toMatchObject({ handling: "own", finished: true })
    w.w.prs[11].reviewDecision = "CHANGES_REQUESTED"
    w.save()
    expect(w.run(["observe"]).json.prs[0].finished).toBe(false)
  })

  test("a prepared branch is the person's too", () => {
    const w = begun("branch")
    const job = w.job().job
    const sha = w.work("fix")
    w.t("adopt", "--job", job, "--sha", sha)
    expect(board(w).items[0].who).toBe("run")
    w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha))
    expect(board(w).items.map((i: any) => [i.kind, i.who])).toEqual([["commit", "owner"]])
  })

  test("one pull request counts as one landing, although its commit was recorded first", () => {
    const w = begun("merge")
    const { sha } = w.opened(11)
    w.git(w.repo, "push", "-q", "origin", `${sha}:main`)
    w.w.prs[11] = { ...w.w.prs[11], state: "MERGED", mergeCommit: { oid: sha } }
    w.save()
    w.t("end")
    w.begin()
    expect(w.run(["digest"]).json.land.map((r: any) => [r.pr, r.by])).toEqual([[11, "person"]])
  })
})
