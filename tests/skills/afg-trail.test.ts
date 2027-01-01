import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const store = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
const statePath = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/state.json")
const rows = (w: World, event: string) => readFileSync(store(w), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.event === event)
const add = (w: World, o: object) => appendFileSync(store(w), JSON.stringify(o) + "\n")
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d+Z/, "Z")
const t = (w: World, cmd: string, ...args: string[]) => w.run([cmd, "--token", w.token, ...args])
const chose = (w: World, ...args: string[]) => t(w, "chose", "--what", "kept the old parser", "--why", "the new one drops comments", ...args)
const job = (w: World, ...more: string[]) => t(w, "job", "--motion", "stack", "--what", "x", ...more).json.job
const NOWHERE = "c".repeat(40)

// A job whose pull request is adopted, with the receipts asked for.
function adopted(w: World, n = 7, receipts = true) {
  const id = job(w, "--opens-pr")
  const head = w.pr(n, { [`f${n}.rb`]: "two\n" }, { login: ME })
  expect(t(w, "adopt", "--job", id, "--pr", `${n}`, "--head", head).json.job).toBe(id)
  if (receipts) w.receipts(n, head)
  return { id, head }
}

describe("recording a choice", () => {
  test("a choice is appended with what, why and who made it, and gets an id", () => {
    const w = new World().begin()
    const id = chose(w, "--result", "comments kept").json.id
    expect(id).toMatch(/^[0-9a-f]{8}$/)
    expect(rows(w, "chose")).toEqual([expect.objectContaining({ id, what: "kept the old parser", why: "the new one drops comments", result: "comments kept", by: "run" })])
  })

  test("a worker's choice is recorded as the worker's, on its job", () => {
    const w = new World().begin()
    const id = job(w)
    chose(w, "--by", "worker", "--job", id)
    expect(rows(w, "chose")[0]).toMatchObject({ by: "worker", job: id })
  })

  test("it names a job that exists, or an item as park names one, never both", () => {
    const w = new World().begin()
    expect(chose(w, "--job", "nope").json.reasons).toEqual(["job-missing"])
    expect(chose(w, "--item", "thing:1").json.reasons).toEqual(["item-invalid"])
    expect(chose(w, "--item", "idea:faster-parser").json.id).toBeTruthy()
    expect(() => chose(w, "--job", "a", "--item", "idea:x")).toThrow()
    expect(rows(w, "chose")).toHaveLength(1)
  })

  test.each([`commit:${NOWHERE}`])("evidence %s is taken as written, without being looked up", (ref) => {
    const w = new World().begin()
    expect(chose(w, "--evidence", ref).json.id).toBeTruthy()
    expect(w.calls().filter((c) => c[0] === "api" && /pulls|issues|commits/.test(c[1]!))).toEqual([])
  })

  test("evidence of another kind is refused", () => {
    const w = new World().begin()
    expect(chose(w, "--evidence", "file:app.rb").json.reasons).toEqual(["evidence-invalid"])
    expect(chose(w, "--evidence", "commit:abc").json.reasons).toEqual(["evidence-invalid"])
  })

  test("a replacement stands in for the earlier choice, which stays in the ledger", () => {
    const w = new World().begin()
    const id = job(w)
    const first = chose(w, "--job", id).json.id
    const second = t(w, "chose", "--what", "moved to the new parser", "--why", "it now keeps comments", "--replaces", first).json.id
    expect(rows(w, "chose").map((r) => [r.id, r.job, r.replaces])).toEqual([[first, id, null], [second, id, first]])
    expect(w.run(["digest"]).json.chose.map((r: any) => r.id)).toEqual([second])
    expect(w.run(["digest", "--full"]).json.chose.map((r: any) => r.id).sort()).toEqual([first, second].sort())
  })

  test("only a choice that still stands can be replaced, and it keeps its job", () => {
    const w = new World().begin()
    const [one, two] = [job(w), job(w)]
    const first = chose(w, "--job", one).json.id
    expect(chose(w, "--replaces", first, "--job", two).json.reasons).toEqual(["choice-moved"])
    chose(w, "--replaces", first)
    expect(chose(w, "--replaces", first).json.reasons).toEqual(["choice-unknown"])
    expect(chose(w, "--replaces", "00000000").json.reasons).toEqual(["choice-unknown"])
    const answer = w.run(["answer", "--item", "pr:1", "--situation", "s", "--choice", "c", "--reason-from", "none", "--scope", "once"]).json.id
    expect(chose(w, "--replaces", answer).json.reasons).toEqual(["choice-unknown"])
  })

  test("nothing shaped like a run's token is stored", () => {
    const w = new World().begin()
    chose(w, "--result", `ran with ${w.token}`)
    t(w, "chose", "--what", `w ${w.token}`, "--why", `y ${w.token}`)
    // An item is a name, so it is refused, not rewritten.
    expect(t(w, "chose", "--what", "w", "--why", "y", "--item", `idea:${w.token}`).json.reasons).toEqual(["item-invalid"])
    expect(t(w, "chose", "--what", "w", "--why", "y", "--item", `commit:${w.head()}`).code).toBe(0)
    const audit = t(w, "audit").json.audit
    const said = `it ran as ${w.token}`
    expect(w.run(["flags", "--token", w.token], { audit, reviewer: said, flags: [{ about: said, why: said }] }).code).toBe(0)
    expect(t(w, "flags", "--none", "--why", said).code).toBe(0)
    expect(rows(w, "flags")).toHaveLength(2)
    expect(readFileSync(store(w), "utf8")).not.toContain(w.token)
  })

  test("it needs the run's token", () => {
    const w = new World().begin()
    expect(w.run(["chose", "--what", "a", "--why", "b"]).code).toBe(3)
    expect(w.run(["chose", "--token", "0".repeat(16), "--what", "a", "--why", "b"]).code).toBe(3)
    expect(rows(w, "chose")).toEqual([])
  })
})

describe("the audit", () => {
  test("a commit that exists here or on GitHub is found, one nobody has is missing, and no evidence is none", () => {
    const w = new World().begin()
    const elsewhere = "d".repeat(40)
    w.w.published = [elsewhere]
    w.save()
    const ids = [`commit:${w.head()}`, `commit:${elsewhere}`, `commit:${NOWHERE}`].map((e) => chose(w, "--evidence", e).json.id)
    ids.push(chose(w).json.id)
    const a = t(w, "audit")
    expect(a.code).toBe(0)
    expect(a.json.result).toBe("missing")
    expect(a.json.choices.map((c: any) => [c.id, c.found])).toEqual([[ids[0], "exists"], [ids[1], "exists"], [ids[2], "missing"], [ids[3], "none"]])
    expect(a.json.choices[0].why).toBe("the new one drops comments")
    expect(rows(w, "audit")[0]).toMatchObject({ id: a.json.audit, result: "missing" })
  })

  test("a pull request is found with its state, an unknown one is missing, and an unreadable one is unchecked alone", () => {
    const w = new World().begin()
    w.pr(7, { "app.rb": "two\n" })
    const [open, gone] = [chose(w, "--evidence", "pr:7").json.id, chose(w, "--evidence", "issue:404").json.id]
    let a = t(w, "audit").json
    expect(a.choices.map((c: any) => [c.id, c.found, c.state])).toEqual([[open, "exists", "open"], [gone, "missing", undefined]])
    const [down, fine] = [chose(w, "--evidence", "pr:7").json.id, chose(w, "--evidence", `commit:${w.head()}`).json.id]
    w.w.pull_error = "gh: Bad Gateway (HTTP 502)"
    w.save()
    a = t(w, "audit").json
    expect(a.result).toBe("unchecked")
    expect(a.choices.map((c: any) => [c.id, c.found])).toEqual([[down, "unchecked"], [fine, "exists"]])
    // What could not be read is read again; what was read is not.
    delete w.w.pull_error
    w.save()
    expect(t(w, "audit").json.choices.map((c: any) => [c.id, c.found])).toEqual([[down, "exists"]])
  })

  test("GitHub not answering at all leaves a choice unchecked and the audit recorded", () => {
    const w = new World().begin()
    w.pr(7, { "app.rb": "two\n" }, { login: ME })
    const [pull, absent] = [chose(w, "--evidence", "pr:7").json.id, chose(w, "--evidence", `commit:${"c".repeat(40)}`).json.id]
    w.w.down = true
    w.save()
    const a = t(w, "audit")
    expect([a.code, a.json.result]).toEqual([0, "unchecked"])
    expect(a.json.choices.map((c: any) => [c.id, c.found])).toEqual([[pull, "unchecked"], [absent, "unchecked"]])
    expect(rows(w, "audit")).toHaveLength(1)
  })

  test("an adopted job shows the skills the run named and the receipts the ledger holds for that head", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    t(w, "adopt", "--job", id, "--pr", "7", "--head", head)
    expect(t(w, "test", "--pr", "7").json.ok).toBe(true)
    chose(w, "--job", id)
    const a = t(w, "audit").json
    expect(a.jobs).toEqual([expect.objectContaining({ job: id, head, named_by_run: ["lfg"], choices: 1, review: null })])
    expect(a.jobs[0].test.base).toMatch(/^[0-9a-f]{40}$/)
  })

  function rebasedReview() {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const files = { "lib/example.rb": "two\n" }
    const reviewed = w.pr(7, files, { login: ME })
    t(w, "adopt", "--job", id, "--pr", "7", "--head", reviewed)
    expect(w.run(["review", "--token", w.token, "--pr", "7"], w.reviewJson(reviewed)).json.ok).toBe(true)
    const review = rows(w, "receipt")[0]

    w.write("docs/other.md", "x\n")
    const base = w.commit("unrelated change")
    w.git(w.repo, "push", "-q", "origin", "main")
    w.git(w.repo, "rebase", "main", "pr7")
    const head = w.head()
    w.git(w.repo, "push", "-q", "--force", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/heads/pr7")
    w.git(w.repo, "checkout", "-q", "main")
    w.w.prs[7].headRefOid = head
    w.w.prs[7].api_commits[0].sha = head
    w.save()
    expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", head).json.job).toBe(id)
    return { w, review, base, head, reviewed }
  }

  test("a PR audit keeps the review carried by the landing gate", () => {
    const { w, head, review, reviewed } = rebasedReview()
    expect(t(w, "test", "--pr", "7").json.ok).toBe(true)
    expect(w.land(7, head).json.landed).toBe(7)
    const [report] = t(w, "audit").json.jobs
    expect(report.head).toBe(head)
    expect(report.review).toEqual({ base: review.base, carried_from: reviewed })
  })

  test.each(["late review", "other PR", "person", "missing base", "symbolic base", "different branch"])(
    "a landed PR cannot inherit a review without matching gate evidence: %s", (reason) => {
      const { w, head, base, review } = rebasedReview()
      const onto = reason === "different branch" ? "release" : undefined
      if (onto) add(w, { ...rows(w, "adopt").at(-1), onto })
      if (reason === "late review") add(w, { ...review, ok: false })
      const landing = { at: ago(0), pr: 7, head, motion: "stack", onto }
      const recorded = reason === "missing base" ? undefined : reason === "symbolic base" ? "main" : base
      add(w, { ...landing, event: "land-intent", pr: reason === "other PR" ? 8 : 7, base: recorded })
      add(w, { ...landing, event: "land", by: reason === "person" ? "person" : "script", merge_sha: head })
      if (reason === "late review") add(w, review)
      expect(t(w, "audit").json.jobs[0].review).toBeNull()
    },
  )

  test("pending work uses its recorded target, ignoring an unconfirmed intent and a different current policy", () => {
    const { w, head, base, review, reviewed } = rebasedReview()
    const onto = "release"
    w.git(w.repo, "push", "-q", "origin", `${base}:refs/heads/release`, `${head}:refs/heads/main`)
    add(w, { ...rows(w, "adopt").at(-1), onto })
    add(w, { ...review, onto })
    add(w, { at: ago(0), event: "land-intent", pr: 7, head, onto, base: head })
    add(w, { ...review, ok: false })
    expect(t(w, "audit").json.jobs[0].review).toEqual({ base: review.base, carried_from: reviewed })
  })

  test("a passing test made before main moved still counts for the same head, with the base it ran on", () => {
    const w = new World().begin()
    const { head } = adopted(w)
    const before = w.git(w.repo, "rev-parse", "origin/main")
    w.write("other.rb", "x\n")
    w.commit("main moves")
    w.git(w.repo, "push", "-q", "origin", "main")
    const [report] = t(w, "audit").json.jobs
    expect(report.head).toBe(head)
    expect(report.test).toEqual({ base: before })
  })

  test("a failing review or test receipt on an adopted head is reported instead of null, omitting run_id when it holds the lease token", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    const base = w.git(w.repo, "rev-parse", "origin/main")
    t(w, "adopt", "--job", id, "--pr", "7", "--head", head)
    const shaShapedWithToken = `${w.token.toUpperCase()}${"a".repeat(40 - w.token.length)}`
    const bad = w.reviewJson(head, { verdict: "Not ready", run_id: shaShapedWithToken, findings: [{ severity: "P2", summary: "regression" }] })
    expect(w.run(["review", "--token", w.token, "--pr", "7"], bad).json.reasons).toEqual(["review-not-ready"])
    add(w, { event: "receipt", at: ago(0), kind: "test", subject: "pr:7", head, base, ok: false, exit: 1 })
    const [failed] = t(w, "audit").json.jobs
    expect(failed.review).toEqual({ base, ok: false })
    expect(JSON.stringify(failed.review).toLowerCase()).not.toContain(w.token.toLowerCase())
    expect(failed.test).toEqual({ base, ok: false })
  })

  test("a later passing review on the same head supersedes an earlier failure in the audit", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const head = w.pr(8, { "f8.rb": "two\n" }, { login: ME })
    const base = w.git(w.repo, "rev-parse", "origin/main")
    t(w, "adopt", "--job", id, "--pr", "8", "--head", head)
    expect(w.run(["review", "--token", w.token, "--pr", "8"], w.reviewJson(head, { verdict: "Not ready", run_id: "review-fail-02" })).json.reasons).toEqual(["review-not-ready"])
    expect(w.run(["review", "--token", w.token, "--pr", "8"], w.reviewJson(head, { run_id: "review-pass-02" })).json.ok).toBe(true)
    const [passed] = t(w, "audit").json.jobs
    expect(passed.review).toEqual({ base })
  })

  test("a later failing review on the same head supersedes an earlier pass in the audit", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const head = w.pr(9, { "f9.rb": "two\n" }, { login: ME })
    const base = w.git(w.repo, "rev-parse", "origin/main")
    t(w, "adopt", "--job", id, "--pr", "9", "--head", head)
    expect(w.run(["review", "--token", w.token, "--pr", "9"], w.reviewJson(head, { run_id: "review-pass-03" })).json.ok).toBe(true)
    expect(w.run(["review", "--token", w.token, "--pr", "9"], w.reviewJson(head, { verdict: "Not ready", run_id: "review-fail-03" })).json.reasons).toEqual(["review-not-ready"])
    const [regressed] = t(w, "audit").json.jobs
    expect(regressed.review).toEqual({ base, ok: false, run_id: "review-fail-03" })
  })

  function directWorld() {
    return new World(
      "autonomous_profile: hands-off\nautonomous_checks:\n  - { run: true }\nautonomous_landing: direct\nautonomous_ci: ignored\n",
    ).begin()
  }

  function directCommit(w: World, files: Record<string, string>, msg = "work") {
    w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
    for (const [p, text] of Object.entries(files)) w.write(p, text)
    const sha = w.commit(msg, Object.keys(files))
    w.git(w.repo, "checkout", "-q", "main")
    return sha
  }

  test("an adopted direct commit parked after failed review and hard-limit test refusal reports minimal park evidence", () => {
    const w = directWorld()
    const id = job(w)
    const base = w.git(w.repo, "rev-parse", "origin/main")
    const sha = directCommit(w, { "app/policies/user_policy.rb": "class UserPolicy; end\n" })
    expect(t(w, "adopt", "--job", id, "--sha", sha).json.sha).toBe(sha)
    expect(t(w, "test", "--sha", sha).json.reasons).toEqual(["hard-limit"])
    expect(w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha, { verdict: "Not ready", run_id: "review-park-01" })).json.reasons).toEqual(["review-not-ready"])
    expect(t(w, "park", "--item", `commit:${sha}`, "--needs", "authority",
      "--why", `hard-limit on private note ${w.token}`,
      "--recommend", `inspect /private/page.html ${w.token}`,
      "--tried", `review failed and test refused ${w.token}`).json.parked).toBe(`commit:${sha}`)
    const a = t(w, "audit").json
    expect(a.jobs).toEqual([expect.objectContaining({
      job: id,
      head: sha,
      subject: `direct:${sha}`,
      test: null,
      review: { base, ok: false, run_id: "review-park-01" },
      parked: { needs: "authority" },
    })])
    expect(rows(w, "audit")[0].jobs[0].parked).toEqual({ needs: "authority" })
    for (const serialized of [JSON.stringify(a), JSON.stringify(rows(w, "audit")[0])]) {
      expect(serialized).not.toContain(w.token)
      expect(serialized).not.toContain("private note")
      expect(serialized).not.toContain("/private/page.html")
      expect(serialized).not.toContain("test refused")
    }
  })

  test.each(["answered", "landed", "re-adopted"])("a direct commit park is omitted after it is %s", (how) => {
    const w = directWorld()
    const id = job(w)
    const sha = directCommit(w, { "app.rb": "two\n" })
    expect(t(w, "adopt", "--job", id, "--sha", sha).json.sha).toBe(sha)
    expect(t(w, "park", "--item", `commit:${sha}`, "--needs", how === "landed" ? "later" : "authority",
      "--why", "waiting", "--recommend", "review", "--tried", "checked").json.parked).toBe(`commit:${sha}`)
    let expectedHead = sha
    if (how === "answered") {
      expect(w.run(["answer", "--item", `commit:${sha}`, "--situation", "s", "--choice", "c", "--reason-from", "none", "--scope", "once"]).code).toBe(0)
    } else if (how === "landed") {
      expect(t(w, "test", "--sha", sha).json.ok).toBe(true)
      expect(w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha)).json.ok).toBe(true)
      expect(t(w, "direct", "--sha", sha, "--job", id).json.landed).toBe(sha)
    } else {
      expectedHead = directCommit(w, { "app.rb": "three\n" }, "work 2")
      expect(t(w, "adopt", "--job", id, "--sha", expectedHead).json.sha).toBe(expectedHead)
    }
    const [report] = t(w, "audit").json.jobs
    expect(report.head).toBe(expectedHead)
    expect(report.parked).toBeUndefined()
  })

  test("an adopted PR with a matching head park reports its needs and preserves an unclosed owner question", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const head = w.pr(7, { "app/policies/user_policy.rb": "class UserPolicy; end\n" }, { login: ME })
    expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", head).json.job).toBe(id)
    expect(t(w, "park", "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
      "--why", `owner review ${w.token}`, "--recommend", "check policy", "--tried", "gated").json.parked).toBe("pr:7")
    expect(t(w, "park", "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "later",
      "--why", "revisited", "--recommend", "wait", "--tried", "checked again").json.parked).toBe("pr:7")
    const a = t(w, "audit").json
    expect(a.jobs[0].parked).toEqual({ needs: "authority" })
    expect(JSON.stringify(a)).not.toContain(w.token)
    expect(JSON.stringify(a)).not.toContain("owner review")
  })

  test.each(["head moved", "missing snapshot", "wrong subject"])("a PR audit omits park evidence on %s", (reason) => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const first = w.pr(7, { "app/policies/user_policy.rb": "class UserPolicy; end\n" }, { login: ME })
    expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", first).json.job).toBe(id)
    let expectedHead = first
    if (reason === "head moved") {
      expect(t(w, "park", "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
        "--why", "policy", "--recommend", "review", "--tried", "gated").json.parked).toBe("pr:7")
      w.git(w.repo, "checkout", "-q", "pr7")
      w.write("app.rb", "three\n")
      expectedHead = w.commit("pr 7 follow-up", ["app.rb"])
      w.git(w.repo, "push", "-q", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/heads/pr7")
      w.git(w.repo, "checkout", "-q", "main")
      w.w.prs[7].headRefOid = expectedHead
      w.w.prs[7].api_commits.push({ sha: expectedHead, author: { login: ME }, commit: { verification: { verified: true } } })
      w.save()
      expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", expectedHead).json.job).toBe(id)
    } else if (reason === "missing snapshot") {
      add(w, { event: "park", at: ago(0), item: "pr:7", needs: "authority", why: "policy", recommend: "review", tried: "gated" })
    } else {
      add(w, { event: "park", at: ago(0), item: `commit:${first}`, needs: "authority", why: "other subject", recommend: "r", tried: "t" })
      add(w, { event: "park", at: ago(0), item: "pr:8", needs: "authority", why: "other pr", recommend: "r", tried: "t", snapshot: { head: first } })
    }
    const [report] = t(w, "audit").json.jobs
    expect(report.head).toBe(expectedHead)
    expect(report.parked).toBeUndefined()
  })

  test("a later park on a new PR head does not inherit an older head's owner question", () => {
    const w = new World().begin()
    const id = job(w, "--opens-pr")
    const first = w.pr(7, { "app/policies/user_policy.rb": "class UserPolicy; end\n" }, { login: ME })
    expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", first).json.job).toBe(id)
    expect(t(w, "park", "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
      "--why", "policy", "--recommend", "review", "--tried", "gated").json.parked).toBe("pr:7")
    w.git(w.repo, "checkout", "-q", "pr7")
    w.write("app.rb", "three\n")
    const second = w.commit("pr 7 second", ["app.rb"])
    w.git(w.repo, "push", "-q", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/heads/pr7")
    w.git(w.repo, "checkout", "-q", "main")
    w.w.prs[7].headRefOid = second
    w.w.prs[7].updatedAt = "2026-01-02T00:00:00Z"
    w.w.prs[7].api_commits.push({ sha: second, author: { login: ME }, commit: { verification: { verified: true } } })
    w.save()
    expect(t(w, "adopt", "--job", id, "--pr", "7", "--head", second).json.job).toBe(id)
    expect(t(w, "park", "--item", "pr:7", "--updated", "2026-01-02T00:00:00Z", "--needs", "later",
      "--why", "paused", "--recommend", "continue", "--tried", "started").json.parked).toBe("pr:7")
    const [report] = t(w, "audit").json.jobs
    expect(report.head).toBe(second)
    expect(report.parked).toEqual({ needs: "later" })
  })

  test("an audit rejects untrusted park needs values and computes park state at most once across jobs", () => {
    const w = directWorld()
    const heads = [1, 2, 3].map((n) => {
      const id = job(w)
      const sha = directCommit(w, { [`f${n}.rb`]: `v${n}\n` }, `work ${n}`)
      expect(t(w, "adopt", "--job", id, "--sha", sha).json.sha).toBe(sha)
      return { id, sha }
    })
    add(w, { event: "park", at: ago(0), item: `commit:${heads[0]!.sha}`, needs: `bad-${w.token}`, why: "x", recommend: "y", tried: "z" })
    expect(t(w, "park", "--item", `commit:${heads[1]!.sha}`, "--needs", "fact", "--why", "x", "--recommend", "y", "--tried", "z").json.parked).toBe(`commit:${heads[1]!.sha}`)
    const probe = [
      "import io, json, sys",
      "sys.path.insert(0, sys.argv.pop(1))",
      "import autonomous",
      "calls = 0",
      "real_parked = autonomous.parked",
      "def counted(rows):",
      "    global calls",
      "    calls += 1",
      "    return real_parked(rows)",
      "autonomous.parked = counted",
      "buf = io.StringIO()",
      "real_stdout = sys.stdout",
      "sys.stdout = buf",
      "code = autonomous.main()",
      "sys.stdout = real_stdout",
      "print(json.dumps({'code': code, 'calls': calls, 'out': json.loads(buf.getvalue())}))",
    ].join("\n")
    const r = spawnSync("python3", ["-B", "-c", probe, path.dirname(SCRIPT), "audit", "--token", w.token], {
      cwd: w.repo, env: w.env, encoding: "utf8",
    })
    expect(r.status).toBe(0)
    const res = JSON.parse(r.stdout)
    expect(res.code).toBe(0)
    expect(res.calls).toBe(1)
    expect(res.out.jobs.map((j: any) => j.parked)).toEqual([undefined, { needs: "fact" }, undefined])
    expect(JSON.stringify(res.out)).not.toContain(w.token)
  })

  test("a job that was started and neither adopted nor ended is listed as still going", () => {
    const w = new World().begin()
    const [going, ended] = [job(w), job(w)]
    t(w, "job-end", "--job", ended, "--why", "nothing to do")
    expect(t(w, "audit").json).toEqual({ result: "nothing-new", still_going: [{ job: going, what: "x" }] })
  })

  test("each audit covers only what came after the last, and writes nothing when there is nothing", () => {
    const w = new World().begin()
    const first = chose(w).json.id
    const one = adopted(w, 7)
    expect(t(w, "audit").json.choices.map((c: any) => c.id)).toEqual([first])
    expect(t(w, "audit").json.result).toBe("nothing-new")
    const two = adopted(w, 8, false)
    const second = chose(w).json.id
    const a = t(w, "audit").json
    expect(a.choices.map((c: any) => c.id)).toEqual([second])
    expect(a.jobs.map((j: any) => j.job)).toEqual([two.id])
    expect(one.id).not.toBe(two.id)
    expect(rows(w, "audit")).toHaveLength(2)
  })

  test("a replacement of a missing choice is audited alone and shown as a correction", () => {
    const w = new World().begin()
    const wrong = chose(w, "--evidence", `commit:${NOWHERE}`).json.id
    expect(t(w, "audit").json.result).toBe("missing")
    const right = t(w, "chose", "--what", "kept the old parser", "--why", "see the commit", "--evidence", `commit:${w.head()}`, "--replaces", wrong).json.id
    const a = t(w, "audit").json
    expect(a.choices.map((c: any) => c.id)).toEqual([right])
    expect(a.result).toBe("clean")
    expect(w.run(["digest"]).json.trail.corrected).toEqual([{ id: right, what: "kept the old parser", replaces: wrong }])
  })

  test("choices an earlier run left unaudited are covered by the next run", () => {
    const w = new World().begin()
    const left = chose(w).json.id
    w.run(["end", "--token", w.token])
    w.begin()
    expect(t(w, "audit").json.choices.map((c: any) => c.id)).toEqual([left])
  })

  test.each(["missing"])("the run ends as before after an audit that says %s", (result) => {
    const w = new World().begin()
    if (result === "missing") chose(w, "--evidence", `commit:${NOWHERE}`)
    const a = t(w, "audit")
    expect([a.code, a.json.result]).toEqual([0, result])
    expect(JSON.stringify(a.json)).not.toContain(w.token)
    expect(w.run(["end", "--token", w.token])).toEqual({ code: 0, json: { ended: true } })
    expect(w.run(["heartbeat", "--token", w.token]).code).toBe(3)
  })
})

describe("the reader", () => {
  const audited = () => {
    const w = new World().begin()
    chose(w)
    return { w, audit: t(w, "audit").json.audit as string }
  }
  const flags = (w: World, input: unknown) => w.run(["flags", "--token", w.token], input)
  const backdateLease = (w: World) => {
    const s = JSON.parse(readFileSync(statePath(w), "utf8"))
    s.at = ago(0.01)
    const raw = JSON.stringify(s)
    writeFileSync(statePath(w), raw)
    return raw
  }

  test("what it flagged is kept whole, tied to the audit it read", () => {
    const { w, audit } = audited()
    const said = [{ about: "the old parser", why: "it was kept without a test" }, { about: "pr:7", why: "review was skipped" }]
    expect(flags(w, { audit, reviewer: "a fresh reader", flags: said }).json).toEqual({ read: true, flags: 2 })
    expect(rows(w, "flags")).toEqual([expect.objectContaining({ audit, reviewer: "a fresh reader", read: true, flags: said })])
  })

  test("nothing flagged is a result, and differs from not read", () => {
    const { w, audit } = audited()
    expect(flags(w, { audit, reviewer: "r", flags: [] }).json).toEqual({ read: true, flags: 0 })
    expect(t(w, "flags", "--none", "--why", "provider limit").json).toEqual({ read: false })
    expect(w.run(["digest"]).json.trail.flags.map((f: any) => [f.read, f.flags, f.why])).toEqual([[true, [], null], [false, null, "provider limit"]])
  })

  test("a result for an audit that never ran is refused", () => {
    const { w } = audited()
    expect(flags(w, { audit: "00000000", reviewer: "r", flags: [] }).json.reasons).toEqual(["audit-unknown"])
  })

  test.each([
    ["not an object", "nonsense"],
    ["no reviewer", { flags: [] }],
    ["eleven flags", { reviewer: "r", flags: Array(11).fill({ about: "a", why: "b" }) }],
    ["a flag too long to be one", { reviewer: "r", flags: [{ about: "a", why: "b".repeat(401) }] }],
    ["a flag with no reason", { reviewer: "r", flags: [{ about: "a" }] }],
  ])("%s is unreadable and records nothing", (_n, input: any) => {
    const { w, audit } = audited()
    const stateBefore = backdateLease(w)
    const res = flags(w, typeof input === "string" ? input : { audit, ...input })
    expect(res.code).toBe(1)
    expect(res.json.reasons).toEqual(["flags-unreadable"])
    expect(rows(w, "flags")).toEqual([])
    expect(readFileSync(statePath(w), "utf8")).toBe(stateBefore)
  })

  test.each([
    { label: "missing", args: [] },
    { label: "empty", args: ["--token", ""] },
  ])("flags rejects the $label token before reading stdin", ({ args }) => {
    const { w } = audited()
    const stateBefore = backdateLease(w)
    const ledgerBefore = readFileSync(store(w), "utf8")
    // World.run closes stdin. Make a read fail immediately instead of hanging on an open pipe.
    const probe = [
      "import sys",
      "sys.path.insert(0, sys.argv.pop(1))",
      "import autonomous",
      "sys.stdin = None",
      "sys.exit(autonomous.main())",
    ].join("\n")
    const r = spawnSync("python3", ["-B", "-c", probe, path.dirname(SCRIPT), "flags", ...args], {
      cwd: w.repo, env: w.env, encoding: "utf8",
    })
    expect(r.status).toBe(3)
    expect(JSON.parse(r.stdout).error).toContain("token-missing")
    expect(readFileSync(statePath(w), "utf8")).toBe(stateBefore)
    expect(readFileSync(store(w), "utf8")).toBe(ledgerBefore)
  })

  test("that no reader ran needs its reason", () => {
    const { w } = audited()
    expect(t(w, "flags", "--none").json.reasons).toEqual(["why-missing"])
  })
})

describe("the digest", () => {
  test("recent choices are shown short and counted, and everything with --full", () => {
    const w = new World().begin()
    for (let n = 0; n < 7; n++) t(w, "chose", "--what", `choice ${n}`, "--why", "y".repeat(300))
    const d = w.run(["digest"]).json
    expect(d.chose.map((r: any) => r.what)).toEqual([2, 3, 4, 5, 6].map((n) => `choice ${n}`))
    expect(d.chose[0].why.length).toBeLessThan(170)
    expect(d.left_out.chose).toBe(2)
    expect(w.run(["digest", "--full"]).json.chose).toHaveLength(7)
  })

  test("work adopted after the last audit is named as unchecked", () => {
    const w = new World().begin()
    chose(w)
    t(w, "audit")
    const { id, head } = adopted(w, 7, false)
    expect(w.run(["digest"]).json.trail).toMatchObject({ unchecked: [], unchecked_jobs: [{ job: id, head: head.slice(0, 12) }] })
    expect(w.run(["digest", "--full"]).json.trail.unchecked_jobs).toEqual([{ job: id, head }])
  })

  test("of much adopted work no audit covers, the latest five are named and the rest counted", () => {
    const w = new World().begin()
    const heads = [1, 2, 3, 4, 5, 6, 7].map((n) => {
      const head = String(n).repeat(40)
      add(w, { event: "adopt", at: ago(0.01), job: `j${n}`, pr: n, head, sha: head })
      return head
    })
    const d = w.run(["digest"]).json
    expect(d.trail.unchecked_jobs).toEqual([3, 4, 5, 6, 7].map((n) => ({ job: `j${n}`, head: heads[n - 1]!.slice(0, 12) })))
    expect(d.left_out.unchecked_jobs).toBe(2)
    expect(w.run(["digest", "--full"]).json.trail.unchecked_jobs).toHaveLength(7)
  })

  test("the window never hides an unchecked choice, and a choice past seven days is no longer one", () => {
    const w = new World().begin()
    add(w, { event: "chose", at: ago(3), id: "aaaaaaaa", what: "w", why: "y", by: "run" })
    add(w, { event: "chose", at: ago(8), id: "bbbbbbbb", what: "w", why: "y", by: "run" })
    const d = w.run(["digest", "--hours", "1"]).json
    expect(d.chose).toEqual([])
    expect(d.trail.unchecked).toEqual(["aaaaaaaa"])
  })

  test("a day with many long choices, an audit and a full set of flags stays short", () => {
    const w = new World().begin()
    for (let n = 0; n < 10; n++) t(w, "chose", "--what", "w".repeat(300), "--why", "y".repeat(300), "--result", "r".repeat(300))
    const audit = t(w, "audit").json.audit
    w.run(["flags", "--token", w.token], { audit, reviewer: "r", flags: Array(10).fill({ about: "a".repeat(40), why: "f".repeat(400) }) })
    const d = w.run(["digest"]).json
    expect(d.trail.flags[0].flags).toHaveLength(10)
    expect(JSON.stringify(d, null, 2).length).toBeLessThan(9000)
  })

  test("a reader's flag is printed whole", () => {
    const w = new World().begin()
    chose(w)
    const audit = t(w, "audit").json.audit
    const why = "z".repeat(400)
    w.run(["flags", "--token", w.token], { audit, reviewer: "r", flags: [{ about: "a", why }] })
    const d = w.run(["digest"]).json
    expect(d.trail.flags[0].flags[0].why).toBe(why)
    expect(d.trail.audit).toMatchObject({ id: audit, result: "clean" })
    expect(JSON.stringify(d)).not.toContain(w.token)
  })
})

describe("what the run is told", () => {
  const ref = (name: string) => readFileSync(path.join(__dirname, "../../skills/afg/references", name), "utf8")

  test("starting a job and ending the run both point at the trail's own file", () => {
    const run = ref("run.md")
    const section = (title: string) => run.split(/^## /m).find((s) => s.startsWith(title))!
    expect(section("Start a job")).toContain("references/trail.md")
    expect(section("End")).toContain("references/trail.md")
    for (const command of ["`chose --token", "`audit --token", "`flags --token"]) expect(ref("trail.md")).toContain(command)
  })

  test("a brief leaves each helper on the model its own skill chooses, within the owner's limit (#2207)", () => {
    expect(ref("run.md")).toContain("within the owner's limit, each native helper runs on the model chosen by the skill that starts it")
  })
})
