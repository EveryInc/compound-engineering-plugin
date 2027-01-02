import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import path from "node:path"
import { Away } from "../helpers/afg-away"
import { board } from "../helpers/afg-preference"
import { cleanup, HANDS_OFF, ME, WELCOME } from "../helpers/afg-world"

// Work for the project a fork came from, pushed to the fork: what a run may do there, and what it may not.
setDefaultTimeout(60_000)
afterAll(cleanup)

describe("for the project, from the fork", () => {
  const TO = ["--to", "o/r"]

  test("starts from the project's tip, pushes to the fork and opens in the project", () => {
    const w = new Away(), theirs = w.ahead({ "new.rb": "theirs\n" })
    const before = [w.git(w.repo, "remote", "-v"), w.git(w.repo, "for-each-ref", "refs/heads"), w.heads()]
    w.set("pr", ...TO)
    const began = w.run(["begin"]).json
    w.token = began.token
    expect(began).toMatchObject({ mode: "act", repository: "o/r", default_branch: "main" })
    expect(w.run(["observe"]).json).toMatchObject({ repo: "o/r", tip: theirs })
    const j = w.made("w11", { "f11.rb": "11\n" })
    expect(w.publish(j, "w11")).toMatchObject({ push: ["origin", `${j.sha}:refs/heads/w11`], repository: "o/r", base: "main" })
    w.open(11, j.sha, "w11")
    expect(w.t("adopt", "--job", j.job, "--pr", "11", "--head", j.sha).json.reasons).toBeUndefined()
    expect(w.run(["observe"]).json.prs[0]).toMatchObject({ number: 11, handling: "own", job: j.job })
    expect(board(w)).toMatchObject({ repo: "o/r", items: [{ id: "#11", by: "afg" }] })
    w.git(w.repo, "branch", "-D", "w11")
    expect([w.git(w.repo, "remote", "-v"), w.git(w.repo, "for-each-ref", "refs/heads"), w.heads()]).toEqual(before)
    expect(w.writes()).toEqual([])
    expect(w.job("bugs", "--origin", "external", "--opens-pr").reasons).toEqual(["open-pr-cap"])
  })

  test.each([["cannot", false], ["can", true]])("nothing merges or is pushed there when this account %s push to it", (_n, push) => {
    const w = new Away()
    w.access(push, [])
    w.on("pr", ...TO)
    w.landed(9)
    const { job, sha } = w.opened(11), at = w.heads()
    expect(w.land(11, sha).json.reasons).toContain("level-pr")
    expect(w.t("direct", "--sha", sha, "--job", job).json.reasons).toBeDefined()
    expect(w.set("merge", ...TO).json.reasons).toBeDefined()
    expect(w.heads()).toBe(at)
    expect(w.writes()).toEqual([])
  })

  test("the address to push to is shown without the token that origin's carries", () => {
    const w = new Away("project"), at = `https://${ME}:secret@github.com/`
    for (const [dir, name] of [["fork/origin.git", `${ME}/r`], ["origin.git", "o/r"]]) w.git(w.repo, "config", "--add", `url.${path.join(w.root, dir!)}.insteadOf`, `${at}${name}.git`)
    w.git(w.repo, "remote", "set-url", "origin", `${at}o/r.git`)
    w.on("pr", ...TO)
    const j = w.made("w11")
    expect(w.publish(j, "w11").push).toEqual([`https://github.com/${ME}/r.git`, `${j.sha}:refs/heads/w11`])
  })

  test("only the pull request that was authorized, from this account's own fork, is adopted", () => {
    const w = new Away().on("pr", ...TO) as Away
    const j = w.made("w11", { "f11.rb": "11\n" })
    const adopt = (n: number) => w.t("adopt", "--job", j.job, "--pr", `${n}`, "--head", j.sha).json.reasons
    w.open(10, j.sha, "w11")
    expect(adopt(10)).toEqual(["not-authorized"])
    w.git(w.repo, "push", "-q", "origin", ":w11")
    expect(w.publish(j, "w11").authorized).toBe(j.sha)
    w.open(11, j.sha, "w11", { headRepositoryOwner: { login: "somebody" } })
    expect(adopt(11)).toEqual(["author-not-trusted"])
    w.open(11, j.sha, "w11", { isCrossRepository: false, headRepositoryOwner: { login: "o" } })
    expect(adopt(11)).toEqual(["author-not-trusted"])
    w.open(11, j.sha, "w11")
    expect(adopt(11)).toBeUndefined()
  })

  test("what the run may write there is its own pull request and a claim the project requires", () => {
    const w = new Away(), RULE = "Comment on an issue before you start work on it."
    w.ahead({ "CONTRIBUTING.md": RULE + "\n" })
    for (const n of [1, 2]) w.w.issues[n] = { number: n, user: { login: "someone" }, state: "open", assignees: [] }
    w.save()
    w.on("pr", ...TO)
    const job = w.job("backlog", "--origin", "issue:1").job
    expect(w.t("claim", "--job", job, "--rule", RULE, "--rule-file", "CONTRIBUTING.md", "--comment", "I would like to fix this.").json.claimed).toBe(1)
    expect(w.t("claim", "--job", job, "--rule", "Anyone may close old issues.", "--rule-file", "CONTRIBUTING.md", "--assign").json.reasons).toEqual(["rule-not-found"])
    expect(w.t("close", "--kind", "issue", "--number", "2", "--as", "fixed", "--evidence", `commit:${w.git(w.repo, "rev-parse", "refs/afg/target/main")}`,
      "--comment", "This was fixed by an earlier change.").json.reasons).toEqual(["not-yours"])
    expect(w.writes().map((c) => c.slice(0, 3))).toEqual([["issue", "comment", "1"]])
  })

  test("work the contract keeps for the team is refused to who can push only to the fork, and the fork goes by its own contract", () => {
    const terms = WELCOME(`contract: 1
owner: boss
late_answers_go_to: deputy
work:
  bugs:
    must: { tests: pass }
    open_to: { team: auto-merge }
`)
    const w = new Away()
    w.ahead({ "compound.yaml": terms })
    w.on("pr", ...TO)
    const ask = () => w.job("bugs", "--origin", "external", "--kind", "bugs").reasons
    expect(w.policy().reason).toBeUndefined()
    expect(ask()).toEqual(["not-open-to-author"])
    w.access(true, ["boss"])
    expect(ask()).toBeUndefined()
    w.t("end")
    w.on("pr", "--to", `${ME}/r`)
    expect(w.policy().contract).toBeNull()
  })

  test("a fork that is no longer one of this project stops the run", () => {
    const w = new Away()
    w.set("pr", ...TO)
    w.fork({ facts: { parent: { full_name: "x/y" }, source: { full_name: "x/y" } } })
    expect(w.run(["begin"]).json).toMatchObject({ token: null, mode: "report-only", reason: "fork-not-confirmed" })
  })

  test("settings that arrive in the fork later stop a run that is for another repository", () => {
    const w = new Away()
    w.set("pr", ...TO)
    w.write(".compound-engineering/config.yaml", HANDS_OFF)
    w.push(".compound-engineering/config.yaml")
    expect(w.run(["begin"]).json).toMatchObject({ token: null, reason: "destination-differs" })
  })
})
