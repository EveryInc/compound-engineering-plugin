import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync } from "node:fs"
import { LOCAL, TOLD, BODY, Fork } from "../helpers/afg-fork"
import { cleanup } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

describe("finished", () => {
  test.each([
    ["untested", { skip: ["test"] }, ["test-missing", "gate-not-passed"]],
    ["unreviewed", { skip: ["review"] }, ["review-missing"]],
    ["unreproduced", { skip: ["reproduce"] }, ["reproduce-missing"]],
    ["unsearched", { skip: ["search"] }, ["search-missing"]],
    ["issue first without an issue", { rules: { first: "issue" } }, ["issue-first"]],
    ["a feature", { msg: "feat: a new thing" }, ["not-a-fix"]],
    ["a commit that mentions someone", { msg: "Fix it, thanks @octocat" }, ["mentions-someone"]],
    ["a trailer with a version", { msg: "Fix it\n\nCo-Authored-By: Some Tool 9 <a@example.invalid>" }, ["names-a-model"]],
    ["a commit that refers elsewhere", { msg: "Fix it like #12" }, ["refers-elsewhere"]],
    ["a commit about a security problem", { msg: "Fix the path traversal" }, ["looks-like-security"]],
  ])("denied: %s", (_n, o: any, reasons) => {
    const w = new Fork()
    const j = w.prove(o)
    expect(w.compose(j).reasons).toEqual(reasons)
  })

  test.each([
    ["a heading dropped", { body: BODY.replace("## What\n", "") }, "template-missing"],
    ["a heading only in a comment", { body: BODY.replace("## What\n", "<!--\n## What\n-->\n") }, "text-hidden"],
    ["a box dropped", { body: BODY.replace(/- \[ \].*\n/, "") }, "template-missing"],
    ["an invisible character", { body: BODY + "\u202eo\n" }, "text-hidden"],
    ["a ticked box", { body: BODY.replace("[ ]", "[x]") }, "box-ticked"],
    ["a box added and ticked", { body: BODY + "- - [X] Everything is fine\n" }, "box-ticked"],
    ["a tick after a carriage return", { body: BODY + "x\r- [x] fine\n" }, "box-ticked"],
    ["an entity for a mention", { body: BODY + "&commat;octocat\n" }, "text-hidden"],
    ["a disclosure in a link definition", { body: BODY.replace(TOLD, `[//]: # (${TOLD})`) }, "text-hidden"],
    ["a disclosure inside another line", { body: BODY.replace(TOLD, `Not: ${TOLD}`) }, "disclosure-missing"],
    ["a credit with a version", { body: BODY + "Generated with Some Tool 9.\n" }, "names-a-model"],
    ["a title that names a version of a tool in markup", { title: "Fix <b>it</b>" }, "title-invalid"],
    ["a mention in code", { body: BODY + "`@octocat`\n" }, "mentions-someone"],
    ["another issue", { body: BODY + "See #4\n" }, "refers-elsewhere"],
    ["a path on this machine", { body: BODY + "/Users/someone/x\n" }, "private-text"],
    ["a security problem", { body: BODY + "An attacker gets code execution.\n" }, "looks-like-security"],
    ["a feature title", { title: "feat: more" }, "not-a-fix"],
    ["an unknown template", { template: "other.md" }, "template-unknown"],
  ])("denied text: %s", (_n, over, reason) => {
    const w = new Fork()
    expect(w.compose(w.prove(), over).reasons).toContain(reason)
  })




  test.each([
    ["## \u2705 Checklist", []],
    ["## `<type>: <subject>` Q&amp;A", []],
    ["- [ ] No security vulnerabilities are introduced", []],
    ["- [ ] Linked (e.g. Fixes #123)", ["refers-elsewhere"]],
    ["- [ ] Told @o/reviewers", ["mentions-someone"]],
  ])("the template's own words: %s", (line, calls) => {
    const w = new Fork(LOCAL, undefined, `## What\n\n${line}\n`)
    expect(w.compose(w.prove(), { body: `## What\n\n${line}\n\n${TOLD}\n` }).template_calls_out).toEqual(calls)
  })

  test.each([["_@octocat_", "mentions-someone"], ["_GH-12_", "refers-elsewhere"], ["/var/folders/x/T/a", "private-text"], ["~/Code/x", "private-text"]])("denied in text: %s", (more, reason) => {
    const w = new Fork()
    expect(w.compose(w.prove(), { body: `${BODY}${more}\n` }).reasons).toEqual([reason])
  })

  test("a reference to the issue it answers is fine", () => {
    const w = new Fork()
    w.w.issues["3"] = { number: 3, state: "open", locked: false, user: { login: "someone" }, updated_at: "t" }
    w.save()
    const j = w.prove({ origin: "issue:3" })
    expect(w.compose(j, { body: BODY + "Fixes #3\n" }).ready).toBe(j.job)
    w.w.issues["3"].state = "closed"
    w.save()
    expect(w.compose(j).reasons).toContain("issue-not-open")
  })

  test("a reproduction must fail first, with that text, and pass after", () => {
    const w = new Fork()
    const { sha } = w.prove({ skip: ["reproduce", "search"] })
    expect(w.reproduce(sha, "another text").json.reasons).toEqual(["does-not-fail-first"])
    expect(w.t("reproduce", "--sha", sha, "--run", "true", "--expect", "text").json.reasons).toEqual(["does-not-fail-first"])
    expect(w.t("reproduce", "--sha", sha, "--run", "sh test/app_test.rb; exit 1", "--expect", "app-is-broken").json.reasons).toEqual(["does-not-pass-after"])
    expect(w.git(w.repo, "worktree", "list").split("\n").length).toBe(1)
  })

  test("a command that fails without the tests proves nothing about them", () => {
    const w = new Fork()
    const { sha } = w.prove({ skip: ["reproduce", "search"] })
    expect(w.t("reproduce", "--sha", sha, "--run", "grep -q fixed app.rb || { echo app-is-broken; exit 1; }", "--expect", "app-is-broken").json.reasons).toEqual(["not-the-tests"])
  })

  test("a version bump in a text file is not documentation", () => {
    const w = new Fork()
    const j = w.prove({ files: { "data/words.txt": "a\n" }, skip: ["reproduce"] })
    expect(w.compose(j, { kind: "docs" }).reasons).toContain("not-docs")
  })

  test("a fix without a test is not reproduced, and docs need none", () => {
    const w = new Fork()
    const { sha } = w.prove({ files: { "app.rb": "fixed\n" }, skip: ["reproduce", "search"] })
    expect(w.reproduce(sha).json.reasons).toEqual(["no-test-in-change"])
    const d = new Fork()
    const j = d.prove({ files: { "docs/use.md": "right\n" }, skip: ["reproduce"] })
    expect(d.compose(j, { kind: "docs" }).ready).toBe(j.job)
  })

  test("a parent that moves during a run leaves its work, shown as behind; the next run starts on the new tip", () => {
    const w = new Fork()
    const j = w.prove()
    const began = w.git(w.repo, "rev-parse", "refs/afg/parent/main")
    w.write("other.rb", "x\n")
    const moved = w.commit("moved", ["other.rb"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    w.git(w.repo, "update-ref", "refs/afg/parent/main", moved)
    expect(w.compose(j).ready).toBe(j.job)
    expect(w.run(["upstream"]).json.tip).toBe(began)
    expect(w.git(w.repo, "rev-parse", "refs/afg/parent/main")).toBe(began)
    expect(w.run(["digest"]).json.prepared).toMatchObject([{ sha: j.sha, behind: true }])
    w.t("end")
    w.begin()
    expect(w.run(["upstream"]).json.tip).toBe(moved)
    expect(w.compose(j).reasons).toEqual(expect.arrayContaining(["author-not-trusted", "test-missing", "reproduce-missing"]))
  })

  test("a private draft is kept, and its job is refused", () => {
    const w = new Fork()
    const j = w.finished()
    const r = w.tin({ kind: "security", title: "Private", body: "A code execution report." }, "ready", "--job", j.job).json
    expect(readFileSync(r.file, "utf8")).toContain("code execution")
    expect(w.compose(j).reasons).toEqual(["security-draft"])
  })

  test("a reply is held to the same text, and only answers on an own PR", () => {
    const w = new Fork()
    const j = w.prove()
    expect(w.tin({ kind: "reply", title: "t", body: `Because of the lock.\n${TOLD}`, disclosure: TOLD }, "ready", "--job", j.job).json.reasons).toEqual(["not-your-pr"])
    const reply = w.tin({ kind: "reply", title: "t", body: "@octocat see #4 in /Users/me/x, written by Some Tool 9, code execution\n- [x] done <span hidden>" }, "ready", "--job", j.job).json.reasons
    expect(reply).toEqual(expect.arrayContaining(["mentions-someone", "refers-elsewhere", "private-text", "looks-like-security", "names-a-model", "not-your-pr", "box-ticked", "text-hidden", "disclosure-missing"]))
  })

  test("a reader who sees a model named says so", () => {
    const w = new Fork()
    const j = w.prove()
    expect(w.verdict(j, w.compose(j).body_sha, { names_a_model: true }).no).toEqual(["names_a_model"])
  })

  test.each(["truthful", "is_fix", "within_rules", "not_a_duplicate"])("a reader's no on %s stands", (k) => {
    const w = new Fork()
    const j = w.prove()
    const r = w.compose(j)
    expect(w.verdict(j, r.body_sha, { [k]: false }).no).toEqual([k])
    expect(w.verdict(j, r.body_sha)).toMatchObject({ reasons: ["verdict-no"], no: [], held_by: "prior-verdict" })
  })

  test("a verdict is about the title it read", () => {
    const w = new Fork()
    const j = w.prove()
    const first = w.compose(j)
    expect(w.compose(j, { title: "Fix another answer" }).ready).toBe(j.job)
    expect(w.verdict(j, first.body_sha).reasons).toEqual(["head-moved"])
  })
})
