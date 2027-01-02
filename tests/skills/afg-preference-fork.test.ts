import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Away } from "../helpers/afg-away"
import { Fork } from "../helpers/afg-fork"
import { board } from "../helpers/afg-preference"
import { ago, cleanup, ME } from "../helpers/afg-world"

// In a fork, or a clone this account cannot push to: where the work can go, and what changing that leaves behind.
setDefaultTimeout(60_000)
afterAll(cleanup)

const choices = (w: Away) => w.show().choices.map((c: any) => `${c.answer} ${c.to}${c.whole_repository ? " whole" : ""}`)

describe("where the work goes", () => {
  test("a fork with no work of its own is for the project, with three choices", () => {
    const w = new Away(), shown = w.show()
    expect(choices(w)).toEqual(["pr o/r", "branch o/r", `pr ${ME}/r`])
    expect(shown.recommend).toMatchObject({ answer: "pr", to: "o/r", why: expect.stringContaining("no work of its own") })
    expect(shown.access.fork).toEqual({ of: "o/r", commits_of_its_own: 0, merged_inside: false, pull_requests: "accepted" })
    expect(w.set("pr").json.reasons).toEqual(["destination-missing"])
  })

  test.each([["commits", { ahead: 3 }], ["pull requests merged inside it", { merged: [{ number: 1 }] }]])("a fork with %s of its own is a project", (_n, state) => {
    const w = new Away("fork", state)
    expect(choices(w)).toEqual([`merge ${ME}/r whole`, `pr ${ME}/r`, "pr o/r"])
    expect(w.show().recommend).toMatchObject({ answer: "merge", to: `${ME}/r` })
    w.forkWorld({ collaborators: [ME, "teammate"] })
    expect(choices(w)).toEqual([`merge ${ME}/r`, `pr ${ME}/r`, "pr o/r"])
    expect(w.show().recommend).toMatchObject({ answer: "pr", to: `${ME}/r` })
  })

  test("a failed comparison is reported and recommends neither", () => {
    const shown = new Away("fork", { ahead: null }).show()
    expect(shown.recommend).toBeNull()
    expect(shown.ask).toBe("preference")
    expect(shown.access.fork.unreadable).toContain("500")
  })

  test("a project that is archived or takes no outside pull requests is offered none", () => {
    const w = new Away()
    w.access(false, [], { pull_request_creation_policy: "collaborators_only" })
    expect(choices(w)).toEqual(["branch o/r", `pr ${ME}/r`])
    expect(w.show().access.fork.pull_requests).toBe("no-outside-pull-requests")
    w.access(false, [], { archived: true })
    expect(choices(w).join()).not.toContain("o/r")
    expect(w.show().recommend.why).toContain("archived")
    expect(w.set("pr", "--to", "o/r").json.reasons).toEqual(["choice-not-offered"])
  })
})

test("a changed destination brings nothing along: not the count, not a pull request with the same number", () => {
  const w = new Away("fork", { ahead: 2 })
  w.on("pr", "--to", "o/r")
  const { sha } = w.opened(11)
  for (let n = 1; n < 6; n++) w.add({ event: "land", repo: "o/r", motion: "bugs", pr: n, merge_sha: "e".repeat(40), by: "person", ended_at: ago(5), seen: ago(2) })
  w.t("end")
  w.set("merge", "--to", `${ME}/r`)
  w.begin()
  expect(w.show().merging.landed).toBe(0)
  const pr = { ...w.w.prs[11], isCrossRepository: false, headRepositoryOwner: { login: ME } }
  w.forkWorld({ prs: { 11: pr } })
  w.git(w.repo, "push", "-q", "origin", `${sha}:refs/pull/11/head`)
  expect(w.run(["observe"]).json.prs[0]).toMatchObject({ number: 11, job: null, handling: "diff-only" })
  expect(board(w)).toMatchObject({ repo: `${ME}/r`, items: [{ id: "#11", by: "owner" }] })
  for (let n = 1; n < 6; n++) w.add({ event: "land", repo: `${ME}/r`, motion: "bugs", pr: 20 + n, merge_sha: "d".repeat(40), by: "person", ended_at: ago(5), seen: ago(2) })
  expect(w.show().merging.landed).toBe(5)
  expect(w.show().merging.missing).toEqual(["terms-missing"])
})

describe("a clone this account cannot push to", () => {
  test("says a fork will be found or made, makes it only after the answer, and uses it again", () => {
    const w = new Away("project")
    const shown = w.show()
    expect(choices(w)).toEqual(["pr o/r", "branch o/r"])
    expect(shown.choices[0].means).toContain("finds or creates")
    expect(w.calls().some((c) => c[3] === "repos/o/r/forks")).toBe(false)
    expect(w.set("pr").json.saved).toMatchObject({ target: "o/r", push: `${ME}/r` })
    w.begin()
    const j = w.made("w11", { "f11.rb": "11\n" }), push = w.publish(j, "w11").push
    expect(push[0]).toBe(`https://github.com/${ME}/r.git`)
    w.open(11, j.sha, "w11")
    expect(w.heads("fork/origin.git")).toContain(`w11 ${j.sha}`)
    expect(w.t("adopt", "--job", j.job, "--pr", "11", "--head", j.sha).json.reasons).toBeUndefined()
    w.t("end")
    w.set("pr")
    expect(w.calls().filter((c) => c[3] === "repos/o/r/forks").length).toBe(1)
    expect(w.git(w.repo, "remote", "-v")).not.toContain(ME)
  })

  test.each([["cannot be made", { refused: true }], ["has the name but is no fork of this project", { exists: true, facts: { fork: false, parent: null, source: null } }]])("stops before any work when the fork %s", (_n, state) => {
    const w = new Away("project", state)
    expect(w.set("pr").json.reasons).toEqual(["fork-not-confirmed"])
    expect(w.saved()).toBeNull()
    expect(w.run(["begin", "--answer", "pr"]).json.reasons).toEqual(["fork-not-confirmed"])
  })
})

test("a run that contributes upstream by settings reads its own history beside what a saved answer left", () => {
  const w = new Fork()
  const at = path.join(w.repo, ".git/compound-engineering/afg/ledger.jsonl")
  mkdirSync(path.dirname(at), { recursive: true })
  writeFileSync(at, JSON.stringify({ event: "end", at: ago(2), repo: `${ME}/r` }) + "\n")
  w.begin()
  expect(w.rules().json.reasons).toBeUndefined()
  expect(w.job().json.job).toBeString()
})
