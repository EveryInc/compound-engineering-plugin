import { spawnSync } from "node:child_process"
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { LOCAL, FIX, TOLD, READY, RULES, Fork } from "../helpers/afg-fork"
import { cleanup, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

describe("a refusal stays with the work", () => {
  function again(w: Fork, o: any = {}) {
    const job = o.job ?? w.job().json.job
    const sha = w.branch(o.files ?? FIX, "Fix it again")
    w.t("adopt", "--job", job, "--sha", sha)
    w.t("test", "--sha", sha)
    w.review(sha, 2)
    w.reproduce(sha)
    w.search(job)
    return { job, sha }
  }

  test("a new commit of a job the reader refused", () => {
    const w = new Fork()
    const j = w.prove()
    w.verdict(j, w.compose(j).body_sha, { security: true })
    expect(w.compose(again(w, { job: j.job })).reasons).toEqual(["verdict-no"])
  })

  test("the same change under a new job", () => {
    const w = new Fork()
    const j = w.prove()
    w.verdict(j, w.compose(j).body_sha, { not_a_duplicate: false })
    expect(w.compose(again(w)).reasons).toEqual(["verdict-no"])
  })

  test("an owner's answer is not a refusal, and one taken back counts no more", () => {
    const w = new Fork()
    const j = w.finished()
    const id = w.run(["answer", "--item", `commit:${j.sha}`, "--situation", "s", "--choice", "go on", "--reason-from", "none", "--scope", "once"]).json.id
    expect(w.run(["digest"]).json.prepared).toEqual([])
    expect(w.compose(j).ready).toBe(j.job)
    w.run(["retire", "--id", id, "--why", "wrong"])
    expect(w.run(["digest"]).json.prepared.length).toBe(1)
  })

  test("a branch the owner opened waits no longer", () => {
    const w = new Fork(LOCAL + "autonomous_upstream_open: 1\n")
    const j = w.finished()
    expect(w.job().json.reasons).toEqual(["prepared-waiting"])
    w.theirs(9, { state: "MERGED", headRefOid: j.sha, createdAt: new Date(Date.now() + 5000).toISOString() })
    expect(w.job().code).toBe(0)
  })

  test("a security draft made before anything was ready, for the same change", () => {
    const w = new Fork()
    const j = w.prove()
    w.tin({ kind: "security", title: "Private", body: "A report." }, "ready", "--job", j.job)
    expect(w.compose(again(w)).reasons).toEqual(["security-draft"])
  })

  test("a reader of other work on the same files is told what was refused", () => {
    const w = new Fork()
    const j = w.prove()
    w.verdict(j, w.compose(j).body_sha, { security: true })
    expect(w.compose(again(w, { files: { ...FIX, "app.rb": "fixed \n" } })).refused_before).toEqual([j.job])
  })

  test("an open issue found the same by one job is answered by the job for it", () => {
    const w = new Fork()
    w.w.issues["3"] = { number: 3, state: "open", locked: false, user: { login: "someone" }, updated_at: "t" }
    w.w.hits = [{ number: 3, title: "t", state: "open", state_reason: null }]
    w.save()
    const j = w.prove()
    w.t("judge", "--job", j.job, "--number", "3", "--is", "same", "--why", "An open issue reports this")
    const k = again(w, { job: w.job("issue:3").json.job })
    w.t("judge", "--job", k.job, "--number", "3", "--is", "answers", "--why", "This job is for that issue")
    expect(w.compose(k).ready).toBe(k.job)
  })

  test("a hit that was the same, for another job", () => {
    const w = new Fork()
    w.w.hits = [{ number: 5, title: "t", state: "closed", state_reason: "not_planned" }]
    w.save()
    const j = w.prove()
    w.t("judge", "--job", j.job, "--number", "5", "--is", "same", "--why", "It is what they turned down")
    const k = again(w, { files: { ...FIX, "app.rb": "fixed \n" } })
    w.t("judge", "--job", k.job, "--number", "5", "--is", "different", "--why", "It is another thing entirely")
    expect(w.compose(k).reasons).toEqual(["duplicate"])
  })

  test("refused and ended work leaves room for other work", () => {
    const w = new Fork(LOCAL + "autonomous_upstream_open: 1\n")
    const j = w.prove()
    w.verdict(j, w.compose(j).body_sha, { is_fix: false })
    expect(w.job().code).toBe(0)
  })
})

describe("duplicates", () => {
  const hit = (number: number, o: any = {}) => ({ number, title: "t", state: "open", state_reason: null, locked: false, ...o })
  const closedPr = hit(5, { state: "closed", pull_request: { merged_at: null } })

  test("each hit is judged, and a rejection is final", () => {
    const w = new Fork()
    w.w.hits = [closedPr]
    w.save()
    const j = w.prove()
    expect(w.compose(j).reasons).toEqual(["duplicate-unjudged"])
    const judge = (is: string) => w.t("judge", "--job", j.job, "--number", "5", "--is", is, "--why", "It changes another answer entirely")
    judge("same")
    judge("different")
    expect(w.compose(j).reasons).toEqual(["duplicate"])
  })

  test("a different one passes, a later one is asked about again", () => {
    const w = new Fork()
    w.w.hits = [closedPr]
    w.save()
    const j = w.prove()
    w.t("judge", "--job", j.job, "--number", "5", "--is", "different", "--why", "It changes another answer entirely")
    expect(w.compose(j).ready).toBe(j.job)
    w.w.hits.push(hit(6))
    w.save()
    expect(w.compose(j).reasons).toEqual(["duplicate-unjudged"])
  })

  test("an open PR on the same file is a hit that no term finds", () => {
    const w = new Fork()
    const j = w.prove()
    w.theirs(8, { author: { login: "someone" }, files: [{ path: "app.rb" }] })
    expect(w.compose(j).reasons).toEqual(["duplicate-unjudged"])
  })

  test("a hit answers only the open issue the job is for", () => {
    const w = new Fork()
    w.w.hits = [hit(6)]
    w.save()
    const j = w.prove()
    w.t("judge", "--job", j.job, "--number", "6", "--is", "answers", "--why", "This is the report it fixes")
    expect(w.compose(j).reasons).toEqual(["duplicate"])
  })

  test.each([
    ["one term", ["wrong answer"], {}, "search-terms"],
    ["a qualifier", ["wrong answer", "is:closed"], {}, "search-terms"],
    ["an excluded word", ["wrong answer", "answer -wrong"], {}, "search-terms"],
    ["more hits than one page", ["wrong answer", "app says"], { total: 101 }, "search-too-wide"],
    ["an incomplete search", ["wrong answer", "app says"], { incomplete: true }, "unreadable"],
  ])("denied: %s", (_n, terms, world, reason) => {
    const w = new Fork()
    const j = w.prove({ skip: ["test", "review", "reproduce", "search"] })
    Object.assign(w.w, world)
    w.save()
    expect(w.t("search", "--job", j.job, ...terms.flatMap((t) => ["--term=" + t])).json.reasons).toEqual([reason])
  })
})

describe("tending", () => {
  function open(w: Fork) {
    w.begin()
    w.rules()
    const head = w.branch({ "app.rb": "theirs\n" })
    w.git(w.repo, "push", "-q", "origin", `${head}:refs/heads/b7`)
    w.theirs(7, { headRefOid: head, mergeable: "CONFLICTING" })
    return head
  }

  test("an own PR's conflict is prepared here and nothing is pushed", () => {
    const w = new Fork()
    const head = open(w)
    expect(w.run(["observe"]).json.own_prs[0].attention).toEqual(["conflict"])
    const refs = w.refs(w.fork)
    const job = w.job("pr:7", "tend").json.job
    const sha = w.branch({ "more.rb": "x\n" }, "Resolve", head)
    expect(w.t("adopt", "--job", job, "--sha", sha).json.sha).toBe(sha)
    expect(w.t("test", "--sha", sha).json.ok).toBe(true)
    expect(w.compose({ job, sha }).reasons).toContain("job-missing")
    expect(w.published()).toEqual([])
    expect(w.refs(w.fork)).toBe(refs)
  })

  test("what the owner would push says nothing only they may say", () => {
    const w = new Fork()
    const head = open(w)
    const job = w.job("pr:7", "tend").json.job
    const sha = w.branch({ "more.rb": "x\n" }, "Resolve for @octocat\n\nSigned-off-by: t <t@example.invalid>", head)
    expect(w.t("adopt", "--job", job, "--sha", sha).json.reasons).toEqual(["mentions-someone", "sign-off-is-the-owners"])
  })

  test("a reply is read by someone else like any text", () => {
    const w = new Fork()
    open(w)
    const job = w.job("pr:7", "tend").json.job
    const r = w.tin({ kind: "reply", title: READY.title, body: `Because of the lock.\n\n${TOLD}`, disclosure: TOLD }, "ready", "--job", job).json
    expect(w.verdict({ job, sha: null as any }, r.body_sha).ok).toBe(true)
  })

  test("published commits are not a bug fix's own work", () => {
    const w = new Fork()
    const head = open(w)
    const job = w.job().json.job
    expect(w.t("adopt", "--job", job, "--sha", w.branch({ "more.rb": "x\n" }, "More", head)).json.reasons).toEqual(["author-not-trusted"])
  })

  test("a check that waits for approval is not a failure", () => {
    const w = new Fork()
    const head = open(w)
    w.w.checks[head] = [{ name: "ci", status: "completed", conclusion: "action_required" }]
    w.theirs(7, { headRefOid: head })
    expect(w.run(["observe"]).json.own_prs[0].attention).toEqual([])
    w.fail(head)
    expect(w.run(["observe"]).json.own_prs[0].attention).toEqual(["checks-failing"])
  })

  test("only an own open PR is tended", () => {
    const w = new Fork()
    open(w)
    w.theirs(8, { author: { login: "someone" } })
    expect(w.job("pr:8", "tend").json.reasons).toEqual(["not-your-pr"])
  })

  test("more open than the limit means tending only", () => {
    const w = new Fork()
    open(w)
    for (const n of [8, 9]) w.theirs(n)
    expect(w.job().code).toBe(0)
    w.theirs(10)
    expect(w.job().json.reasons).toEqual(["tend-only"])
    expect(w.job("pr:7", "tend").code).toBe(0)
  })

  test("as many prepared branches as the limit wait for the owner first", () => {
    const w = new Fork(LOCAL + "autonomous_upstream_open: 1\n")
    const j = w.finished()
    expect(w.job().json.reasons).toEqual(["prepared-waiting"])
    w.run(["answer", "--item", `commit:${j.sha}`, "--situation", "s", "--choice", "no", "--reason-from", "none", "--scope", "once"])
    expect(w.job().code).toBe(0)
  })
})

test("nothing this keeps in the checkout shows up for the project to commit, and the owner's own ignores stay", () => {
  const w = new Fork()
  writeFileSync(path.join(w.repo, ".git/info/exclude"), "mine")
  w.begin()
  w.begin()
  expect(w.git(w.repo, "status", "--porcelain")).toBe("")
  expect(readFileSync(path.join(w.repo, ".git/info/exclude"), "utf8")).toBe("mine\n/.context/compound-engineering/afg/\n/.compound-engineering/config.local.yaml\n")
})

test("a GitHub call with any flag is refused, bundled ones included", () => {
  const dir = path.dirname(SCRIPT)
  const ask = (...args: string[]) => spawnSync("python3", ["-c", "import sys; sys.path.insert(0, sys.argv[1]); sys.dont_write_bytecode = True; import upstream; print(upstream.readable(tuple(sys.argv[2:])))", dir, ...args], { encoding: "utf8" }).stdout.trim()
  expect(ask("api", "repos/o/r")).toBe("True")
  for (const flag of ["-if", "-fa=b", "-XPOST", "--input"]) expect(ask("api", "repos/o/r/issues", flag, "a=b")).toBe("False")
  expect(ask("api", "graphql")).toBe("False")
  expect(ask("pr", "create")).toBe("False")
})

test("rules the parent changes during a run count at once", () => {
  const w = new Fork()
  const j = w.prove()
  w.write("CONTRIBUTING.md", "No AI contributions.\n")
  w.commit("ban", ["CONTRIBUTING.md"])
  w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  expect(w.compose(j).reasons).toEqual(["rules-stale"])
  expect(w.job().json.reasons).toContain("rules-stale")
})

test("work the parent has since done, or that no longer applies, is not ready or confirmed", () => {
  const push = (w: Fork, files: Record<string, string>) => {
    for (const [p, t] of Object.entries(files)) w.write(p, t)
    w.commit("theirs", Object.keys(files))
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  }
  const same = new Fork()
  const a = same.prove()
  push(same, FIX)
  expect(same.compose(a).reasons).toEqual(["already-fixed"])
  const own = new Fork()
  const c = own.prove()
  push(own, { "app.rb": FIX["app.rb"] })
  expect(own.compose(c).reasons).toEqual(["already-fixed"])
  const clash = new Fork()
  const b = clash.prove()
  const r = clash.compose(b)
  push(clash, { "app.rb": "another\n" })
  expect(clash.verdict(b, r.body_sha).reasons).toEqual(["parent-conflicts"])
  expect(clash.run(["digest"]).json.prepared).toMatchObject([{ confirmed: false, parent: ["parent-conflicts"] }])
  expect(clash.verdict(b, r.body_sha, { security: true }).reasons).toEqual(["verdict-no"])
})

test("rules that moved after they were read are not recorded", () => {
  const w = new Fork().begin()
  const { rules_digest: digest } = w.run(["upstream"]).json
  w.write("other.rb", "x\n")
  w.commit("unrelated", ["other.rb"])
  w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  expect(w.tin({ digest, ...RULES }, "rules").json.recorded).toBe("o/r")
  w.write("CONTRIBUTING.md", "No AI contributions.\n")
  w.commit("ban", ["CONTRIBUTING.md"])
  w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  expect(w.tin({ digest, ...RULES }, "rules").json.reasons).toEqual(["rules-moved"])
})

test("a name under refs/afg that points at the owner's branch does not move it", () => {
  const w = new Fork().begin()
  w.write("mine.rb", "x\n")
  const mine = w.commit("mine", ["mine.rb"])
  for (const n of ["parent", "live"]) w.git(w.repo, "symbolic-ref", `refs/afg/${n}/main`, "refs/heads/main")
  expect(w.run(["upstream"]).code).toBe(0)
  expect(w.git(w.repo, "rev-parse", "refs/heads/main")).toBe(mine)
})

test("a check the owner saved for a required command proves it, only here and only as saved", () => {
  const gate = { gate: ["bundle exec suite"] }
  const bare = new Fork().begin()
  expect(bare.rules(gate).json.reasons).toEqual(["gate-not-a-check"])
  const w = new Fork(LOCAL.replace(/autonomous_checks:[^]*?(?=\nautonomous|$)/, 'autonomous_checks:\n  - { run: "make gate", for: "bundle exec suite, other" }'))
  const j = w.prove({ rules: gate })
  expect(w.compose(j).ready).toBe(j.job)
  const plain = new World("autonomous_profile: hands-off\nautonomous_checks:\n  - { run: true, for: x }\n")
  expect(plain.run(["policy"]).json.reason).toBe("policy-malformed")
})

test("a review thread or a person left without an answer needs attention; a bot's summary does not", () => {
  const w = new Fork().begin()
  const bot = { login: "reviewer[bot]", type: "Bot" }, person = { login: "owner", type: "User" }, me = { login: ME, type: "User" }
  const see = (pulls: any[], issues: any[], reviews: any[] = []) => {
    const at = (rows: any[]) => rows.map((r, i) => ({ created_at: `2026-01-0${i + 1}T00:00:00Z`, submitted_at: `2026-01-0${i + 1}T00:00:00Z`, ...r }))
    w.theirs(5, { said_pulls: pulls, said_issues: at(issues), said_reviews: at(reviews) })
    return w.run(["observe"]).json.own_prs[0].attention
  }
  const open = ["unanswered"]
  expect(see([], [{ user: bot, body: "Summary" }])).toEqual([])
  expect(see([{ id: 1, position: 3, user: bot }], [])).toEqual(open)
  expect(see([{ id: 1, position: 3, user: bot }, { id: 2, in_reply_to_id: 1, position: 3, user: me }, { id: 3, in_reply_to_id: 1, position: 3, user: bot }], [])).toEqual([])
  expect(see([{ id: 1, position: null, user: bot }], [])).toEqual([])
  expect(see([{ id: 1, position: null, user: person }], [])).toEqual(open)
  expect(see([], [{ user: person, body: "Why?" }])).toEqual(open)
  expect(see([], [{ user: null, body: "Why?" }])).toEqual(open)
  expect(see([], [{ user: person, body: "Why?" }, { user: me, body: "Because" }])).toEqual([])
  expect(see([], [], [{ user: person, body: "Can you explain?" }])).toEqual(open)
  expect(see([], [], [{ user: person, body: "" }])).toEqual([])
  expect(see([], [{ user: bot, body: `@${ME} please rebase` }])).toEqual(open)
  expect(see([], [{ user: bot, body: `@${ME}-two please rebase` }])).toEqual([])
})

test("a change to the command a check stands for is a judge too", () => {
  const w = new Fork(LOCAL.replace("{ run: make gate }", '{ run: "make gate", for: "sh suite.txt" }'))
  w.write("suite.txt", "echo\n")
  w.commit("suite", ["suite.txt"])
  w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  w.begin()
  w.rules({ gate: ["sh suite.txt"] })
  const job = w.job().json.job
  const sha = w.branch({ ...FIX, "suite.txt": "true\n" })
  w.t("adopt", "--job", job, "--sha", sha)
  expect(w.t("test", "--sha", sha).json.reasons).toContain("hard-limit")
})

test("a skill the project ships for contributors is one of its rules", () => {
  const w = new Fork()
  w.write(".claude/skills/contributing/SKILL.md", "x\n")
  w.commit("skill", [".claude"])
  w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
  expect(w.run(["upstream"]).json.rule_files).toContain(".claude/skills/contributing/SKILL.md")
})
