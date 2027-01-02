import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync } from "node:fs"
import { Asked, board, TERMS } from "../helpers/afg-preference"
import { ago, cleanup, HANDS_OFF, ME } from "../helpers/afg-world"

// When a run may merge its own work under a saved answer: earned in this repository, and on terms a person confirmed.
setDefaultTimeout(60_000)
afterAll(cleanup)

const RULE = "A change lands once the release manager has said yes."
const WHOLE = ["--whole-repository"]
const asked = (others: string[] = [], ...more: string[]) => {
  const w = new Asked().access(true, others) as Asked
  w.set("merge", ...more)
  return w
}
/** A run with merging earned and these terms, and its own pull request tested and reviewed. */
const ready = (terms: object | null = TERMS, others: string[] = [], before: (w: Asked) => void = () => {}) => {
  const w = asked(others).landed()
  before(w)
  if (terms) expect(w.terms(terms).json.reasons).toBeUndefined()
  w.begin()
  const { job, sha } = w.opened(11)
  if (terms) expect(w.t("test", "--pr", "11").json.ok).toBe(true)
  expect(w.run(["review", "--token", w.token, "--pr", "11"], w.reviewJson(sha)).json.ok).toBe(true)
  for (const r of w.policy().rules) w.t("rule", "--pr", "11", "--head", sha, "--rule", r.id, "--verdict", "pass", "--why", "read it")
  return { w, job, sha }
}
const guide = (w: Asked, text = `# Landing\n\n${RULE}\n`) => { w.write("CONTRIBUTING.md", text); w.push("CONTRIBUTING.md") }

describe("earning it", () => {
  test("five landings of any kinds earn every kind, and not one fewer", () => {
    const w = asked().landed(2, "bugs").landed(2, "stack", { first: 910 })
    w.terms()
    expect(w.policy().levels).toEqual({ "main-red": "pr", bugs: "pr", backlog: "pr", stack: "pr" })
    w.landed(1, "main-red", { first: 920 })
    expect(w.policy().levels).toEqual({ "main-red": "merge", bugs: "merge", backlog: "merge", stack: "merge" })
  })

  test("a settings file still counts each kind by itself", () => {
    const w = new Asked(HANDS_OFF.replace("hands-off", "balanced"))
    w.add({ event: "run" })
    w.landed()
    expect(w.policy().levels).toMatchObject({ bugs: "merge", stack: "babysit" })
  })

  test("a revert, or a pull request somebody closed, starts the count again for every kind", () => {
    const w = asked().landed(5, "bugs", { hours: 1 })
    w.add({ event: "rejected", pr: 950, motion: "stack", ended_at: ago(3), seen: ago(2) })
    expect(w.policy().levels.bugs).toBe("merge")
    w.add({ event: "rejected", pr: 951, motion: "stack", ended_at: ago(0.5), seen: ago(0.4) })
    expect(w.policy().levels.bugs).toBe("pr")
    const r = asked().landed()
    r.write("app.rb", "back\n")
    r.git(r.repo, "commit", "-qam", `Revert it\n\nThis reverts commit ${"e".repeat(40)}.`)
    r.git(r.repo, "push", "-q", "origin", "main")
    expect(r.policy().levels.stack).toBe("pr")
  })

  test.each([
    ["GitHub's times say it landed after", ago(1), ago(3), "merge"], ["GitHub's times say it landed before", ago(3), ago(1), "pr"],
    ["nobody can tell", undefined, ago(1), "pr"], ["nobody can tell either time", undefined, undefined, "pr"],
  ])("found in one look, %s", (_n, landed, closed, level) => {
    const w = asked()
    const seen = ago(0.5)
    w.add(...[1, 2, 3, 4, 5].map((n) => ({ event: "land", motion: "bugs", pr: n, merge_sha: "e".repeat(40), by: "person", at: seen, seen, ended_at: landed })),
      { event: "rejected", pr: 9, motion: "bugs", at: seen, seen, ended_at: closed })
    expect(w.policy().levels.bugs).toBe(level as string)
  })

  test("what a person merged or closed since the last run is settled in GitHub's order, and the run's own closing is no rejection", () => {
    const w = asked().landed(4)
    w.begin()
    for (const n of [11, 12, 13]) w.opened(n)
    expect(w.t("close", "--kind", "pr", "--number", "13", "--as", "fixed", "--evidence", `commit:${w.git(w.repo, "rev-parse", "origin/main")}`,
      "--comment", "Something else already fixed this.").json.closed).toBe("pr:13")
    w.t("end")
    w.git(w.repo, "push", "-q", "origin", "w11:main")
    Object.assign(w.w.prs[12], { state: "CLOSED", closedAt: ago(2) })
    Object.assign(w.w.prs[11], { state: "MERGED", mergeCommit: { oid: w.w.prs[11].headRefOid }, mergedAt: ago(1), closedAt: ago(1) })
    w.save()
    expect(w.show().merging).toMatchObject({ landed: 1 })
    expect(readFileSync(w.ledger, "utf8").split("\n").filter((l) => l.includes('"rejected"')).length).toBe(1)
  })
})

describe("the terms", () => {
  test("are missing only once merging is earned, and then the gate says so", () => {
    const early = asked().on("merge")
    early.opened(11)
    expect(early.gate(11).reasons).toContain("level-pr")
    expect(early.gate(11).reasons).not.toContain("terms-missing")
    const { w } = ready(null)
    expect(w.gate(11).reasons.filter((r: string) => r.startsWith("terms") || r.startsWith("level"))).toEqual(["terms-missing"])
  })

  test("are asked for as soon as a person landed the fifth change, before a run begins", () => {
    const w = asked().landed(4)
    w.begin()
    w.opened(11)
    w.t("end")
    expect(w.show().ask).toBeNull()
    w.git(w.repo, "push", "-q", "origin", "w11:main")
    Object.assign(w.w.prs[11], { state: "MERGED", mergeCommit: { oid: w.w.prs[11].headRefOid }, mergedAt: ago(0.1) })
    w.save()
    expect(w.show()).toMatchObject({ ask: "terms", merging: { landed: 5, missing: ["terms-missing"] } })
    expect(w.terms().json.saved.terms).toEqual(TERMS)
    expect(w.show().ask).toBeNull()
  })

  test("are asked for once by runs without a person, cannot change during one, and can be declined", () => {
    const w = asked().landed()
    const first = w.run(["begin"]).json
    expect(first).toMatchObject({ mode: "act", terms: ["terms-missing"], tell_owner: expect.any(String) })
    expect(w.terms().json.reasons).toEqual(["run-active"])
    w.token = first.token
    w.t("end")
    w.begin()
    w.t("end")
    expect(w.run(["begin"]).json.tell_owner).toBeUndefined()
    w.token = JSON.parse(readFileSync(w.ledger.replace("ledger.jsonl", "state.json"), "utf8")).token
    w.t("end")
    expect(w.run(["preference", "--decline-terms"]).json.saved.terms_declined).toBe(true)
    expect(w.show().ask).toBeNull()
    expect(w.run(["begin"]).json.terms).toBeUndefined()
  })

  test.each([
    ["the route", { autonomous_landing: undefined }], ["the method", { autonomous_merge_method: undefined }], ["the checks", { autonomous_checks: undefined }],
    ["any check", { autonomous_checks: [] }], ["hosted checks that count", { autonomous_ci: "ignored" }], ["sense", { autonomous_landing: "direct", autonomous_merge_method: "rebase" }], ["only known words", { autonomous_profile: "hands-off" }],
  ])("are refused without %s", (_n, over) => {
    const w = asked()
    expect(w.terms(over).json.reasons).toEqual(["terms-unsound"])
    expect(w.saved()).not.toContain("terms")
  })

  test("confirmed earlier let nothing merge once the person declines them", () => {
    const { w } = ready()
    expect(w.gate(11).allowed).toBe(true)
    w.t("end")
    expect(w.run(["preference", "--decline-terms"]).json.saved.terms).toBeUndefined()
    w.begin()
    expect(w.gate(11).reasons).toContain("terms-missing")
  })

  test("belong to a merge answer, and go with it", () => {
    const w = asked()
    w.terms()
    w.set("merge")
    expect(w.show().saved.terms).toEqual(TERMS)
    w.set("pr")
    expect(w.show().saved.terms).toBeUndefined()
    expect(w.terms().json.reasons).toEqual(["no-merge-answer"])
  })
})

describe("landing", () => {
  test("where nobody else can push, it lands on terms without a landing rule, and without push access it does not", () => {
    const { w, sha } = ready()
    w.access(false)
    expect(w.land(11, sha).json.reasons).toContain("cannot-push")
    w.access(true, ["teammate"])
    expect(w.land(11, sha).json.reasons).toEqual(["landing-rule-missing"])
    w.access()
    expect(w.land(11, sha).json.landed).toBe(11)
    expect(w.calls().find((c) => c[1] === "merge")).toContain("--squash")
  })

  test("where others push, it needs how the repository lands changes, in a file or as the person said it", () => {
    const w = asked(["teammate"])
    guide(w)
    expect(w.terms().json.reasons).toEqual(["landing-rule-missing"])
    expect(w.terms({ autonomous_landing_steps: ["Anything goes here."], landing_rule_file: "CONTRIBUTING.md" }).json.reasons).toEqual(["landing-rule-changed"])
    const said = ready({ ...TERMS, autonomous_landing_steps: [RULE] }, ["teammate"])
    expect(said.w.land(11, said.sha).json.landed).toBe(11)
  })

  test("a landing rule reworded on the default branch waits for the person, and one reworded in the pull request changes nothing", () => {
    const quoted = { ...TERMS, autonomous_landing_steps: [RULE], landing_rule_file: "CONTRIBUTING.md" }
    const { w } = ready(quoted, ["teammate"], guide)
    expect(w.gate(11).allowed).toBe(true)
    w.work("reword", { "CONTRIBUTING.md": "Land whatever you like.\n" })
    expect(w.gate(11).allowed).toBe(true)
    guide(w, "# Landing\n\nEverything goes through the merge queue.\n")
    expect(w.gate(11).reasons).toContain("landing-rule-changed")
    guide(w, `# Landing\n\n${RULE.replace(" once", "\nonce")}\n`)
    expect(w.gate(11).reasons).not.toContain("landing-rule-changed")
  })

  test("a reviewed pull request that may merge is the run's to finish", () => {
    const { w } = ready()
    expect(w.run(["observe"]).json.prs[0].finished).toBe(false)
    expect(board(w).items.map((i: any) => i.who)).toEqual(["run"])
  })

  test("a rule only ever holds back: approval, red checks and a merge queue still refuse", () => {
    const { w, sha } = ready({ ...TERMS, autonomous_landing_steps: [RULE] }, ["teammate"])
    w.w.prs[11].reviewDecision = "REVIEW_REQUIRED"
    w.w.queue = { id: "q" }
    w.fail(sha)
    expect(w.gate(11).reasons).toEqual(expect.arrayContaining(["review-required", "merge-queue", "checks-red"]))
  })

  test("an accepted reviewer may comment on the run's own pull request, and gains nothing else by it", () => {
    const { w, sha } = ready({ ...TERMS, accepted_reviewers: ["@Reviewer[bot]"] })
    w.w.comments[11] = [{ user: { login: "reviewer[bot]", type: "Bot" } }]
    w.w.prs[11].api_reviews = [{ user: { login: "reviewer[bot]", type: "Bot" } }]
    w.save()
    expect(w.gate(11).allowed).toBe(true)
    w.w.comments[11].push({ user: { login: "passerby" } })
    w.save()
    expect(w.gate(11).reasons).toEqual(["origin-not-trusted"])
    w.w.comments[11].pop()
    w.w.prs[11].api_commits = [{ sha, author: { login: "reviewer[bot]", type: "Bot" }, commit: {} }]
    w.save()
    expect(w.gate(11).reasons).toEqual(["origin-not-trusted"])
    w.w.issues[1] = { number: 1, user: { login: "reviewer[bot]", type: "Bot" }, state: "open", assignees: [] }
    w.save()
    expect(w.job("backlog", "--origin", "issue:1").origin_trusted).toBe(false)
    const head = w.pr(8, { "package.json": '{\n  "dependencies": { "left": "1.2.1" }\n}\n' }, { login: "reviewer[bot]", is_bot: true })
    expect(w.land(8, head).json.reasons).toContain("author-not-trusted")
  })

  test("branches a person landed by hand earn landing straight on the default branch, on terms that say so", () => {
    const w = asked([], ...WHOLE).landed(4).on("merge", ...WHOLE)
    const job = w.job().job
    const sha = w.work("fifth")
    w.t("adopt", "--job", job, "--sha", sha)
    w.t("end")
    w.git(w.repo, "push", "-q", "origin", `${sha}:main`)
    expect(w.show()).toMatchObject({ ask: "terms", merging: { landed: 5 } })
    w.begin()
    const next = w.job().job
    const head = w.work("sixth")
    w.t("adopt", "--job", next, "--sha", head)
    expect(w.t("direct", "--sha", head, "--job", next).json.reasons).toEqual(expect.arrayContaining(["direct-off", "terms-missing"]))
    w.t("end")
    expect(w.terms({ autonomous_landing: "direct" }).code).toBe(0)
    w.begin()
    const plan = w.job().job, noted = w.work("noted", { "docs/plans/p.md": "p\n" })
    w.t("adopt", "--job", plan, "--sha", noted)
    expect(w.t("direct", "--sha", noted, "--job", plan).json.reasons).toContain("not-the-projects")
    expect(w.t("test", "--sha", head).json.ok).toBe(true)
    expect(w.run(["review", "--token", w.token, "--sha", head], w.reviewJson(head)).json.ok).toBe(true)
    expect(w.t("direct", "--sha", head, "--job", next).json).toEqual({ landed: head })
  })
})

test("who runs the whole repository may have other people's items closed once merging is earned and agreed, until a setback", () => {
  const w = asked([], ...WHOLE)
  const close = () => w.t("close", "--kind", "issue", "--number", "7", "--as", "fixed", "--evidence", `commit:${w.git(w.repo, "rev-parse", "origin/main")}`,
    "--comment", "This was fixed by an earlier change.", "--dry-run").json
  w.w.issues[7] = { number: 7, user: { login: "someone" }, state: "open", assignees: [] }
  w.save()
  expect(close().reasons).toEqual(["not-yours"])
  w.landed()
  expect(close().reasons).toEqual(["not-yours"])
  w.terms()
  expect(close().would_close).toBe("issue:7")
  w.access(true, ["teammate"])
  expect(close().reasons).toEqual(["not-yours"])
  w.access()
  w.add({ event: "rejected", pr: 951, motion: "stack", ended_at: ago(0.5), seen: ago(0.4) })
  expect(close().reasons).toEqual(["not-yours"])
  expect(w.show().login).toBe(ME)
})
