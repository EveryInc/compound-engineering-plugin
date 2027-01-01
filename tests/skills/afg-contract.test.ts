import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { ago, cleanup, HANDS_OFF, ME, SCRIPT, store, WELCOME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const CONTRACT = path.join(path.dirname(SCRIPT), "contract.py")
const TERMS = (speed = "auto-merge", extra = "") => `# Agents: start here
contract: 1
owner: ${ME}
late_answers_go_to: deputy
work:
  bugs:
    must: { tests: pass }
    open_to: { team: auto-merge }
  speed:
    must:
      tests: pass
      page_load: p95 under 50 ms
    open_to:
      team: ${speed}
      anyone: human looks, 2 days
${extra}`

// A repository whose default branch holds these files at its root.
const holding = (files: Record<string, string>, policy = HANDS_OFF) => {
  const w = new World(policy + "autonomous_motions: [bugs, stack, climb]\n")
  for (const [name, text] of Object.entries(files)) w.write(name, text)
  if (Object.keys(files).length) {
    w.commit("terms")
    w.git(w.repo, "push", "-q", "origin", "main")
  }
  return w
}
const world = (terms: string | null, policy = HANDS_OFF) => holding(terms === null ? {} : { "compound.yaml": WELCOME(terms) }, policy)
// What `check` says in a folder that holds these files.
const checked = (files: Record<string, string>) => {
  const w = new World()
  for (const [name, text] of Object.entries(files)) w.write(name, text)
  const r = spawnSync("python3", [CONTRACT, "check"], { cwd: w.repo, encoding: "utf8" })
  return { code: r.status, ...JSON.parse(r.stdout) }
}
const check = (terms: string) => checked({ "compound.yaml": WELCOME(terms) })
// Blocks other tools own, in shapes the contract's reader refuses.
const USES = `uses:
  packs: &packs [review, writing]
  notes: |
    Not: a key
    \tand not a list
  again: { <<: *packs, more: !!str 1 }
`
const H3 = TERMS("human looks, 3 days")
const MOVED = "contract.yaml is no longer read: move its keys under welcome: in compound.yaml, then delete contract.yaml"
const job = (w: World, motion: string, ...more: string[]) =>
  w.run(["job", "--token", w.token, "--motion", motion, "--what", "x", "--origin", "internal", ...more])
// What a climb job needs besides its kind: the decision its result changes.
const DECIDED = ["--decision", "If the page loads faster we keep it, otherwise we revert it"]
// A pull request of this account's own, from a recorded job.
const own = (w: World, n: number, motion: string, ...more: string[]) => {
  const j = job(w, motion, ...DECIDED, ...more).json.job
  const head = w.pr(n, { "app.rb": `v${n}\n` }, { login: ME })
  expect(w.run(["adopt", "--token", w.token, "--job", j, "--pr", `${n}`, "--head", head]).json.reasons).toBeUndefined()
  w.receipts(n, head)
  return head
}

const confirm = (w: World, head: string, kind: string, verdict = "pass") => {
  for (const r of w.run(["policy"]).json.kinds[kind].rules)
    expect(w.run(["rule", "--token", w.token, "--pr", "7", "--rule", r, "--head", head, "--verdict", verdict, "--why", "44 ms"]).json.recorded).toBe(verdict)
}

describe("reading a contract", () => {
  test.each([
    ["no compound.yaml", {}],
    ["a welcome key inside another block", { "compound.yaml": USES + "  welcome:\n    contract: 1\n" }],
    ["a longer key that starts the same", { "compound.yaml": "welcome_page:\n  contract: 1\n" }],
  ] as [string, Record<string, string>][])("a repository without the block has no contract: %s", (_n, files) => {
    expect(holding(files).run(["policy"]).json).toMatchObject({ active: true, contract: null })
  })

  test.each([
    ["between two", USES + WELCOME(TERMS()) + "later:\n  - &x 1\n"],
    ["with a comment in the first column between two kinds", WELCOME(TERMS()).replace("    speed:", "# the slow page\n    speed:")],
    ["with a quoted key", WELCOME(TERMS()).replace("welcome:", '"welcome":')],
    ["with a space before the colon", WELCOME(TERMS()).replace("welcome:", "welcome :")],
  ])("only the welcome block is read: %s", (_n, text) => {
    expect(checked({ "compound.yaml": text })).toMatchObject({ code: 0, sound: true, owner: ME, work: { bugs: {}, speed: {} } })
  })

  test("a file that opens with comments, lists steps for a visiting agent and spaces its kinds apart is sound", () => {
    const out = checked({ "compound.yaml": `# What this repository asks of tools that work in it.
# One block a tool.

welcome:
  # Agents: start here.
  start_here:
    - Read the kinds under work and pick one that is open to you.
    - Run the checks its must names before you open anything.
    - Open one pull request, with the output in its body.
  contract: 1
  owner: ${ME}
  late_answers_go_to: deputy

  work:
    bugs:
      about: one defect, with a test that failed before the fix
      must: { tests: pass }
      checked_by: repository
      open_to:
        team: auto-merge
        anyone: human looks, 5 days

    docs:
      about: one page that says what the code does today
      must: { tests: pass }
      open_to:
        anyone: human looks, 5 days

  not_listed: refused
  rules: Ask in an issue before a change no kind covers.
` })
    expect(out).toMatchObject({ code: 0, sound: true, work: { bugs: { open_to: { anyone: { then: "human", days: 5 } } }, docs: { motion: "climb" } } })
  })

  test("an error names the line in compound.yaml", () => {
    expect(checked({ "compound.yaml": USES + WELCOME(TERMS() + "owner: other\n") }).error).toBe("line 23: owner is set twice")
  })

  test.each([
    ["a stranger who auto-merges", TERMS().replace("human looks, 2 days", "auto-merge"), "never auto-merges"],
    ["no deadline", TERMS().replace("human looks, 2 days", "human looks"), "days"],
    ["another version", TERMS().replace("contract: 1", "contract: 2"), "only version"],
    ["a kind without a motion", TERMS("auto-merge", "  magic:\n    must: { tests: pass }\n    open_to: { team: auto-merge }\n"), "motion"],
    ["taste that auto-merges", TERMS("auto-merge", "  design:\n    must: { fits: examples }\n    checked_by: jack\n    open_to: { team: auto-merge }\n"), "cannot auto-merge"],
    ["nothing to show", TERMS("auto-merge", "  docs:\n    open_to: { team: auto-merge }\n"), "must"],
    ["an unknown key", TERMS() + "surprise: yes\n", "unknown"],
    ["a tab", TERMS().replace("  bugs:", "\tbugs:"), "tab"],
    ["what a parser of real YAML would unescape", TERMS().replace("p95 under 50 ms", '"a \\"b\\" c"'), "quotes"],
    ["a command that is a list", TERMS().replace("page_load: p95 under 50 ms", 'bench: { run: [true, "&&", exit 1] }'), "run"],
    ["a list in a list", TERMS() + "start_here:\n  - - x\n", "one item"],
    ["an anchor", TERMS().replace("owner: " + ME, "owner: &a x"), "&"],
  ])("refuses %s", (_n, text, says) => {
    const out = check(text)
    expect(out.sound).toBe(false)
    expect(out.error).toContain(says)
  })

  test.each([
    ["a byte order mark", "\ufeff" + WELCOME(H3)],
    ["a quoted key in the block", WELCOME(H3.replace("contract: 1", '"contract": 1'))],
    ["a space before a colon in the block", WELCOME(H3.replace("contract: 1", "contract : 1"))],
    ["the value on the next line", WELCOME(H3.replace("contract: 1", "contract:\n  1"))],
    ["no version", WELCOME(H3.replace("contract: 1\n", ""))],
    ["one flow map", `{uses: {}, welcome: {contract: 1, owner: ${ME}, late_answers_go_to: x, work: {speed: {must: {tests: pass}, open_to: {team: "human looks, 3 days"}}}}}\n`],
    ["old line ends", WELCOME(H3).replaceAll("\n", "\r")],
    ["wide characters", WELCOME(H3).split("").join("\0")],
    ["indented", WELCOME(H3).split("\n").map((l) => l && "  " + l).join("\n")],
    ["a quoted block key", WELCOME(H3).replace("welcome:", "'welcome':")],
  ])("what could be meant as a contract is never taken for none: %s", (_n, text) => {
    const p = holding({ "compound.yaml": text }).run(["policy"]).json
    expect(p.active === false ? p.reason : p.kinds.speed.team.then).toMatch(/contract-malformed|human/)
  })

  test.each([
    ["set twice", WELCOME(TERMS()) + USES + WELCOME(TERMS()), "twice"],
    ["with its terms on its own line", `welcome: { contract: 1, owner: ${ME} }\n`, "lines under it"],
    ["with nothing under it", USES + "welcome:\n", "nothing under it"],
    ["with a list at its own depth", "welcome:\n- contract: 1\n", "nothing under it"],
    ["written as a ? key", "? welcome\n: { contract: 1 }\n", "plain key"],
    ["in a file that is one map in braces", `{ "welcome": { contract: 1 } }\n`, "braces"],
    ["that holds a list", "welcome:\n  - one\n", "only version"],
  ])("a welcome key that cannot hold terms stops the repository: %s", (_n, text, says) => {
    const p = holding({ "compound.yaml": text }).run(["policy"]).json
    expect(p).toMatchObject({ active: false, reason: "contract-malformed" })
    expect(p.detail).toContain(says)
  })

  test.each(["compound.yaml", "contract.yaml"])("a link in the place of %s is refused", (name) => {
    const w = world(null)
    w.write("other.yaml", WELCOME(TERMS()))
    symlinkSync("other.yaml", path.join(w.repo, name))
    w.commit("link")
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["policy"]).json).toMatchObject({ reason: "contract-malformed", detail: `${name} is a link or a folder` })
  })

  test.each([
    ["alone", { "contract.yaml": TERMS() }],
    ["beside a sound block", { "contract.yaml": TERMS("human looks, 9 days"), "compound.yaml": WELCOME(TERMS()) }],
    ["that the old reader refused", { "contract.yaml": TERMS().replace("contract: 1", "contract: 2") }],
    ["in braces", { "contract.yaml": `{contract: 1, work: {speed: {open_to: {team: auto-merge}}}}\n` }],
  ] as [string, Record<string, string>][])("terms left in contract.yaml stop the repository and say where they moved: %s", (_n, files) => {
    expect(holding(files).run(["policy"]).json).toMatchObject({ active: false, reason: "contract-malformed", detail: MOVED })
  })

  test("check refuses terms left in contract.yaml with the same words", () => {
    expect(checked({ "contract.yaml": TERMS(), "compound.yaml": WELCOME(TERMS()) })).toMatchObject({ code: 1, sound: false, error: MOVED })
  })

  test("a draft under another name is read alone, even in a file named contract.yaml", () => {
    const w = new World()
    w.write("drafts/contract.yaml", WELCOME(TERMS()))
    const r = spawnSync("python3", [CONTRACT, "check", "--file", "drafts/contract.yaml"], { cwd: w.repo, encoding: "utf8" })
    expect(JSON.parse(r.stdout)).toMatchObject({ sound: true, owner: ME })
  })

  const ELSE = [
    ["an API description", "openapi: 3\npaths: {}\n"],
    ["another sort of contract that mentions numbers", "name: x\nchain:\n  contract: 5\n"],
    ["JSON", '{"openapi": "3"}\n'],
  ]
  test.each(ELSE)("a contract.yaml about something else is not a contract: %s", (_n, other) => {
    expect(holding({ "contract.yaml": other }).run(["policy"]).json).toMatchObject({ active: true, contract: null })
  })
  test.each(ELSE.slice(0, 1))("a contract.yaml about something else leaves the welcome block read: %s", (_n, other) => {
    expect(holding({ "contract.yaml": other, "compound.yaml": WELCOME(H3) }).run(["policy"]).json.kinds.speed.team.then).toBe("human")
  })

  // The route `who` and `promises` read by, with GitHub answering from this list of root files. A file it lacks is a 404.
  const remote = (files: Record<string, string>) => {
    const r = spawnSync("python3", ["-c", `
import base64, json, sys; sys.path.insert(0, ${JSON.stringify(path.dirname(CONTRACT))}); sys.dont_write_bytecode = True
import contract
files = json.loads(sys.argv[1])
def gh(*args):
    name = args[1].split("/contents/")[1].split("?")[0]
    if name not in files:
        raise OSError("gh: Not Found (HTTP 404)")
    return {"content": base64.b64encode(files[name].encode()).decode()}
contract.gh = gh
try:
    c = contract.remote_contract({"full_name": "o/r", "default_branch": "main"})
    print(json.dumps(c and sorted(c["work"])))
except contract.Unsound as e:
    print(json.dumps({"unsound": str(e)}))`, JSON.stringify(files)], { encoding: "utf8" })
    if (r.status !== 0) throw new Error(r.stderr)
    return JSON.parse(r.stdout)
  }
  test.each([
    ["the block", { "compound.yaml": USES + WELCOME(TERMS()) }, ["bugs", "speed"]],
    ["no file", {}, null],
    ["no block", { "compound.yaml": USES }, null],
    ["terms left in contract.yaml", { "contract.yaml": TERMS(), "compound.yaml": WELCOME(TERMS()) }, { unsound: MOVED }],
  ] as [string, Record<string, string>, unknown][])("read through GitHub, the default branch says the same: %s", (_n, files, says) => {
    expect(remote(files)).toEqual(says)
  })

  test("the README table comes from the contract", () => {
    const w = world(TERMS())
    const r = spawnSync("python3", [CONTRACT, "table"], { cwd: w.repo, encoding: "utf8" })
    expect(r.stdout).toContain("| speed | tests pass, page_load p95 under 50 ms | Team: auto-merge. Anyone: a human looks, 2 days |")
  })
})

describe("starting work", () => {
  test("only a listed kind starts, under its own motion", () => {
    const w = world(TERMS()).begin()
    expect(job(w, "climb").json.reasons).toEqual(["kind-missing"])
    expect(job(w, "climb", "--kind", "features").json.reasons).toEqual(["not-listed"])
    expect(job(w, "climb", "--kind", "bugs").json.reasons).toEqual(["not-listed"])
    expect(job(w, "climb", "--kind", "speed", ...DECIDED).json.job).toBeString()
  })

  test("a kind that is open only to others reports no team terms", () => {
    const w = world(TERMS().replace("      team: auto-merge\n", "")).begin()
    expect(w.run(["policy"]).json.kinds.speed.team).toBeNull()
  })

  test.each([["cannot-push", { permissions: { push: false } }], ["fork", { fork: true, permissions: { push: true } }]])(
    "settings that came with a clone do not make this account a maintainer: %s", (why, facts) => {
      const w = world(TERMS())
      w.w.repo_facts = facts
      w.save()
      expect(w.run(["begin"]).json).toMatchObject({ token: null, mode: "contribute", why })
      const plain = world(null)
      plain.w.repo_facts = facts
      plain.save()
      expect(plain.run(["begin"]).json.mode).toBe("act")
    })

  test("the maintainer of a fork says so in a local file", () => {
    const w = world(TERMS())
    w.w.repo_facts = { fork: true, permissions: { push: true } }
    w.save()
    w.write(".compound-engineering/config.local.yaml", "autonomous_profile: balanced\n")
    expect(w.run(["begin"]).json.mode).toBe("act")
  })
})

describe("landing", () => {
  test("what the contract lets merge still needs what it has to show", () => {
    const w = world(TERMS()).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    expect(new Set(w.gate().reasons)).toEqual(new Set(["rule-unjudged"]))
    confirm(w, head, "speed", "fail")
    expect(w.land(7, head).json.reasons).toContain("rule-denied")
    confirm(w, head, "speed")
    expect(w.land(7, head).json.landed).toBe(7)
  })

  test("another kind's terms are not asked", () => {
    const w = world(TERMS()).begin()
    w.w.issues["3"] = { number: 3, user: { login: ME }, state: "open" }
    w.save()
    const started = w.run(["job", "--token", w.token, "--motion", "bugs", "--kind", "bugs", "--what", "x", "--origin", "issue:3"]).json.job
    const head = w.pr(7, { "app.rb": "fix\n" }, { login: ME })
    w.run(["adopt", "--token", w.token, "--job", started, "--pr", "7", "--head", head])
    w.receipts(7, head)
    confirm(w, head, "bugs")
    expect(w.gate()).toMatchObject({ allowed: true, kind: "bugs" })
  })

  test("work a person looks at never lands by itself, and the wait has a date", () => {
    const w = world(TERMS("human looks, 3 days")).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    confirm(w, head, "speed")
    expect(w.gate()).toMatchObject({ reasons: ["contract-human"], promised: { kind: "speed", days: 3, by: ME, late: "deputy" } })
    expect(w.land(7, head).json.reasons).toEqual(["contract-human"])
    expect(w.writes()).toEqual([])
    const park = (...args: string[]) => w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--why", "a person looks", "--recommend", "merge", "--needs", "authority", "--tried", "x", ...args])
    expect(park().json.parked).toBe("pr:7")
    const due = () => w.run(["page", "--pr", "7"]).json.due
    const first = due()
    expect(Math.round((Date.parse(first) - Date.now()) / 86_400_000)).toBe(3)
    // Parking it again does not move what was promised.
    park()
    expect(due()).toBe(first)
    // The board reads the latest park, even when an instruction also requires a person.
    expect(park("--instruction", "A maintainer reviews every speed change.").json.parked).toBe("pr:7")
    const ledger = readFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), "utf8")
    expect(JSON.parse(ledger.trim().split("\n").pop()!)).toMatchObject({ due: first, promised: { late: "deputy" } })
  })

  test("the contract only tightens: it raises no level", () => {
    const w = world(TERMS(), HANDS_OFF.replace("hands-off", "cautious")).begin()
    own(w, 7, "climb", "--kind", "speed")
    expect(w.gate().reasons).toEqual(expect.arrayContaining(["level-report"]))
  })

  test("a dependency bot lands only when dependencies are listed", () => {
    const w = world(TERMS()).begin()
    const head = w.pr(7, { "package.json": '{\n  "dependencies": { "left": "1.2.1" }\n}\n' })
    w.receipts(7, head)
    expect(w.gate().reasons).toEqual(["not-listed"])
    const d = world(TERMS("auto-merge", "  dependencies:\n    must: { tests: pass }\n    open_to: { team: auto-merge }\n")).begin()
    const h = d.pr(7, { "package.json": '{\n  "dependencies": { "left": "1.2.1" }\n}\n' })
    d.receipts(7, h)
    confirm(d, h, "dependencies")
    expect(d.gate().allowed).toBe(true)
  })

  test.each([
    ["the terms", "compound.yaml", WELCOME(TERMS().replace("human looks, 2 days", "human looks, 9 days"))],
    ["a file that would switch every run off", "contract.yaml", TERMS()],
  ])("a change cannot rewrite the contract that judges it: %s", (_n, name, text) => {
    const w = world(TERMS()).begin()
    w.pr(7, { [name]: text })
    expect(w.gate()).toMatchObject({ reasons: expect.arrayContaining(["hard-limit"]), hard_limits: [`judge:${name}`] })
  })

  test("a change cannot rewrite the script a term runs", () => {
    const w = world(TERMS().replace("page_load: p95 under 50 ms", "bench: { run: node scripts-x/bench.js }")).begin()
    w.pr(7, { "scripts-x/bench.js": "process.exit(0)\n" })
    expect(w.gate()).toMatchObject({ hard_limits: ["judge:scripts-x/bench.js"] })
  })

  test("the same work does not become an easier kind", () => {
    const w = world(TERMS("human looks, 3 days", "  docs:\n    must: { tests: pass }\n    open_to: { team: auto-merge }\n")).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    const j = job(w, "climb", "--kind", "docs", ...DECIDED).json.job
    expect(w.run(["adopt", "--token", w.token, "--job", j, "--pr", "7", "--head", head]).json.reasons).toEqual(["kind-changed"])
    expect(w.gate().kind).toBe("speed")
  })

  test.each([["none", "contract-human"], ["write", null]])("a trusted outsider is the team only when they can push: %s", (permission, why) => {
    const w = world(TERMS("auto-merge", "  backlog:\n    must: { tests: pass }\n    open_to: { team: auto-merge, anyone: \"human looks, 2 days\" }\n"),
      HANDS_OFF.replace("autonomous_trusted_authors:\n", "autonomous_trusted_authors:\n  - friend\n").replace(/$/, "")).begin()
    w.w.permission = permission
    const head = w.pr(7, { "app.rb": "x\n" }, { login: "friend" }, { isCrossRepository: true })
    void head
    const reasons = w.gate().reasons
    expect(reasons.includes("contract-human")).toBe(why !== null)
  })

  test("taking a kind off the list stops work that was started under it", () => {
    const w = world(TERMS()).begin()
    own(w, 7, "climb", "--kind", "speed")
    w.write("compound.yaml", WELCOME(TERMS().split("  speed:")[0]!))
    w.commit("no more speed", ["compound.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.gate().reasons).toContain("not-listed")
  })

  test("a command under must runs with the checks, and changing it voids the test", () => {
    const run = (cmd: string) => TERMS().replace("page_load: p95 under 50 ms", `bench: { run: ${cmd} }`)
    const w = world(run("test -d .")).begin()
    confirm(w, own(w, 7, "climb", "--kind", "speed"), "speed")
    expect(w.gate().allowed).toBe(true)
    w.write("compound.yaml", WELCOME(run("false")))
    w.commit("stricter", ["compound.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.gate().reasons).toEqual(expect.arrayContaining(["test-missing"]))
  })
})

describe("the page a person reads", () => {
  test("says what was done, why a person is needed and what was checked, from the change", () => {
    const w = world(TERMS("human looks, 3 days")).begin()
    own(w, 7, "climb", "--kind", "speed")
    const out = w.run(["page", "--pr", "7"]).json
    expect(out.why_you).toEqual(["The contract says a person looks at this kind of work."])
    expect(out.waiting_for).toEqual(["rule-unjudged"])
    expect(readFileSync(out.page, "utf8")).toContain("Still missing before it can land")
    const text = readFileSync(out.page, "utf8")
    for (const part of ["1 file, 1 added, 1 removed", "app.rb", "Independent review", "clean", "git revert"]) expect(text).toContain(part)
    expect(w.writes()).toEqual([])
  })

  test("a passing review can still have findings for the person deciding", () => {
    const w = world(H3).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    const review = w.reviewJson(head, { findings: [{ severity: "P2", title: "private detail" }, { severity: "P3" }] })
    expect(w.run(["review", "--token", w.token, "--pr", "7"], review).json.ok).toBe(true)
    const out = w.run(["page", "--pr", "7"]).json
    expect(new Set(out.waiting_for)).toEqual(new Set(["rule-unjudged"]))
    const html = readFileSync(out.page, "utf8")
    expect(html).toContain("passed with 2 findings")
    expect(html).not.toContain("private detail")
    expect(readFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), "utf8")).not.toContain("private detail")
  })

  test.each([undefined, false, -1])("a passing receipt without a valid count (%j) only proves a pass", (count) => {
    const w = world(H3).begin()
    own(w, 7, "climb", "--kind", "speed")
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const rows = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    const review = rows.findLast((row) => row.event === "receipt" && row.kind === "review")
    review.finding_count = count
    writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n")
    expect(w.run(["page", "--pr", "7", "--inline"]).json.html).toContain("Independent review</td><td>passed<")
  })

  test("a failed review with no findings still did not pass", () => {
    const w = world(H3).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    const review = w.reviewJson(head, { verdict: "Not ready" })
    expect(w.run(["review", "--token", w.token, "--pr", "7"], review).json.reasons).toContain("review-not-ready")
    expect(w.run(["page", "--pr", "7", "--inline"]).json.html).toContain("did not pass")
  })

  test("a direct page keeps the finding count when the same change moves to a new base", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const id = job(w, "stack").json.job
    const adopt = () => {
      w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
      w.write("lib/app.rb", "new\n")
      const sha = w.commit("work", ["lib/app.rb"])
      expect(w.run(["adopt", "--token", w.token, "--job", id, "--sha", sha]).json.reasons).toBeUndefined()
      return sha
    }
    const first = adopt()
    const review = w.reviewJson(first, { findings: [{ severity: "P2" }] })
    expect(w.run(["review", "--token", w.token, "--sha", first], review).json.ok).toBe(true)
    w.git(w.repo, "checkout", "-q", "main")
    w.write("docs/guide.md", "unrelated\n")
    w.commit("docs", ["docs/guide.md"])
    w.git(w.repo, "push", "-q", "origin", "main")
    const html = w.run(["page", "--sha", adopt(), "--inline"]).json.html
    expect(html).toContain("passed with 1 finding<")
  })

  test("returns decision HTML from a linked worktree without creating a shared page", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "app.rb": "updated\n" })
    const linked = path.join(w.root, "linked")
    w.git(w.repo, "worktree", "add", "--detach", linked, "HEAD")
    const result = spawnSync("python3", [SCRIPT, "page", "--pr", "7", "--inline"], {
      cwd: linked, env: w.env, encoding: "utf8",
    })
    expect(result.status).toBe(0)
    const inline = JSON.parse(result.stdout)
    expect(inline.html).toContain("not done on this version")
    expect(existsSync(path.join(w.repo, ".context", "compound-engineering", "afg", "pages"))).toBe(false)
    const saved = w.run(["page", "--pr", "7"]).json
    expect(inline.html).toBe(readFileSync(saved.page, "utf8"))
    expect(inline.waiting_for).toEqual(saved.waiting_for)
    expect(inline.page).toBeUndefined()
  })

  test("escapes what others wrote, and takes only pictures", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "app.rb": "x\n" }, undefined, { title: "<script>alert(1)</script>" })
    const text = readFileSync(w.run(["page", "--pr", "7"]).json.page, "utf8")
    expect(text).not.toContain("<script>alert")
    expect(w.run(["page", "--pr", "7", "--shot", "before=/etc/passwd"]).json.reasons).toEqual(["shot-invalid"])
  })

  test("a release path warns about possible effects without claiming publication", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "tests/ReleaseNotesTest.rb": "assert true\n" })
    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.html).toContain("release:tests/ReleaseNotesTest.rb")
    expect(page.why_you).toContain("It touches something only a person may land.")
    expect(page.undo).toMatch(/^If .*publishes/i)
    expect(page.undo).not.toContain("git revert")
  })

  test("does not call a data change undoable", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "db/migrate/1_x.rb": "remove_column :a, :b\n" })
    expect(w.run(["page", "--pr", "7"]).json.undo).toContain("does not undo it")
  })

  const gatedAdoptedPr = () => {
    const w = new World().begin()
    const id = job(w, "stack", "--opens-pr").json.job
    expect(id).toBeString()
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME }, { mergeStateStatus: "UNSTABLE" })
    expect(w.run(["adopt", "--token", w.token, "--job", id, "--pr", "7", "--head", head]).json.reasons).toBeUndefined()
    w.receipts(7, head)
    w.fail(head)
    expect(w.gate().reasons).toEqual(["merge-state-unstable", "checks-red"])
    return { w, id, head }
  }

  const directReady = () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const id = job(w, "stack").json.job
    const commit = (files: Record<string, string>, msg = "work") => {
      w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
      for (const [p, text] of Object.entries(files)) w.write(p, text)
      const sha = w.commit(msg, Object.keys(files))
      w.git(w.repo, "checkout", "-q", "main")
      expect(w.run(["adopt", "--token", w.token, "--job", id, "--sha", sha]).json.reasons).toBeUndefined()
      expect(w.run(["test", "--token", w.token, "--sha", sha]).json.ok).toBe(true)
      expect(w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha)).json.ok).toBe(true)
      return sha
    }
    const sha = commit({ "lib/app.rb": "new\n" })
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.would_push).toBe(sha)
    return { w, id, sha, commit }
  }

  const appendLedger = (w: World, row: object) =>
    writeFileSync(store(w), readFileSync(store(w), "utf8") + JSON.stringify(row) + "\n")

  test("a gated PR with a current authority hold explains why a person is needed and keeps private park text out", () => {
    const { w } = gatedAdoptedPr()
    expect(w.run([
      "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
      "--instruction", "PRIVATE_INSTRUCTION_RULE: maintainer review required before merge.",
      "--why", "PRIVATE_WHY_NOTE", "--recommend", "PRIVATE_RECOMMEND /private/local/note.txt", "--tried", "PRIVATE_TRIED_NOTE",
    ]).json.parked).toBe("pr:7")

    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.why_you).toEqual(["It is parked for a person to decide."])
    expect(page.waiting_for).toEqual(["merge-state-unstable", "checks-red"])
    expect(page.html).toContain("It is parked for a person to decide.")
    expect(page.html).not.toContain("It is not ready yet.")
    expect(page.html).toContain("Still missing before it can land")
    expect(w.gate().reasons).toEqual(["merge-state-unstable", "checks-red"])

    // Deferring the same head with `later` preserves the open owner question.
    expect(w.run([
      "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "later",
      "--why", "DEFERRED_WHY_NOTE", "--recommend", "DEFERRED_REC", "--tried", "DEFERRED_TRIED",
    ]).json.parked).toBe("pr:7")
    const deferred = w.run(["page", "--pr", "7", "--inline"]).json
    expect(deferred.why_you).toEqual(["It is parked for a person to decide."])
    expect(deferred.waiting_for).toEqual(["merge-state-unstable", "checks-red"])

    for (const serialized of [JSON.stringify(page), page.html, JSON.stringify(deferred), deferred.html]) {
      for (const secret of [
        "PRIVATE_INSTRUCTION_RULE", "PRIVATE_WHY_NOTE", "PRIVATE_RECOMMEND", "/private/local/note.txt",
        "PRIVATE_TRIED_NOTE", "DEFERRED_WHY_NOTE", "DEFERRED_REC", "DEFERRED_TRIED",
      ]) expect(serialized).not.toContain(secret)
    }
  })

  test("a parked PR preserves existing gate reasons alongside its current hold", () => {
    const w = world(H3).begin()
    const head = own(w, 7, "climb", "--kind", "speed")
    confirm(w, head, "speed")
    expect(w.run([
      "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
      "--why", "PRIVATE_GATE_WHY", "--recommend", "PRIVATE_GATE_REC", "--tried", "gated",
    ]).json.parked).toBe("pr:7")
    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.why_you).toEqual([
      "The contract says a person looks at this kind of work.",
      "It is parked for a person to decide.",
    ])
    expect(page.waiting_for).toEqual([])
    expect(page.html).toContain("The contract says a person looks at this kind of work.")
    expect(page.html).toContain("It is parked for a person to decide.")
    expect(page.html).not.toContain("PRIVATE_GATE_WHY")
    expect(page.html).not.toContain("PRIVATE_GATE_REC")
  })

  test.each([
    ["authority", "It is parked for a person to decide."],
    ["access", "It is parked because it needs access only a person has."],
    ["fact", "It is parked because it needs a fact only a person has."],
  ])("a parked direct head with a green gate explains its %s hold instead of saying it can land", (needs, expected) => {
    const { w, id, sha } = directReady()
    expect(w.run([
      "park", "--token", w.token, "--item", `commit:${sha}`, "--needs", needs,
      "--why", "PRIVATE_DIRECT_WHY", "--recommend", "PRIVATE_DIRECT_REC /private/direct.txt", "--tried", "PRIVATE_DIRECT_TRIED",
    ]).json.parked).toBe(`commit:${sha}`)

    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.why_you).toEqual([expected])
    expect(page.waiting_for).toEqual([])
    expect(page.html).toContain(expected)
    expect(page.html).not.toContain("Nothing needs you: it can land.")
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.would_push).toBe(sha)
    for (const secret of ["PRIVATE_DIRECT_WHY", "PRIVATE_DIRECT_REC", "/private/direct.txt", "PRIVATE_DIRECT_TRIED"]) {
      expect(JSON.stringify(page)).not.toContain(secret)
      expect(page.html).not.toContain(secret)
    }
  })

  test.each([
    "answered",
    "moved-head",
    "moved-head-later",
    "later",
    "unknown",
    "mismatched-item",
    "missing-snapshot",
  ])("a PR page ignores a park that is %s", (kind) => {
    const { w, id, head } = gatedAdoptedPr()
    const parkAuthority = () => expect(w.run([
      "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "authority",
      "--instruction", "A maintainer reviews every billing change.",
      "--why", "policy", "--recommend", "review", "--tried", "gated",
    ]).json.parked).toBe("pr:7")
    const advancePr = () => {
      w.git(w.repo, "checkout", "-q", "pr7")
      w.write("app.rb", "three\n")
      const nextHead = w.commit("pr 7 follow-up", ["app.rb"])
      w.git(w.repo, "push", "-q", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/heads/pr7")
      w.git(w.repo, "checkout", "-q", "main")
      w.w.prs[7].headRefOid = nextHead
      w.w.prs[7].updatedAt = "2026-01-02T00:00:00Z"
      w.w.prs[7].api_commits.push({ sha: nextHead, author: { login: ME }, commit: { verification: { verified: true } } })
      w.save()
      w.fail(nextHead)
      expect(w.run(["adopt", "--token", w.token, "--job", id, "--pr", "7", "--head", nextHead]).json.reasons).toBeUndefined()
      return nextHead
    }

    if (kind === "answered") {
      parkAuthority()
      expect(w.run(["answer", "--item", "pr:7", "--situation", "s", "--choice", "c", "--reason-from", "none", "--scope", "once"]).code).toBe(0)
    } else if (kind === "moved-head") {
      parkAuthority()
      advancePr()
    } else if (kind === "moved-head-later") {
      parkAuthority()
      advancePr()
      expect(w.run([
        "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-02T00:00:00Z", "--needs", "later",
        "--why", "paused", "--recommend", "continue", "--tried", "started",
      ]).json.parked).toBe("pr:7")
    } else if (kind === "later") {
      expect(w.run([
        "park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--needs", "later",
        "--why", "paused", "--recommend", "continue", "--tried", "started",
      ]).json.parked).toBe("pr:7")
    } else if (kind === "unknown") {
      appendLedger(w, {
        event: "park", at: ago(0), item: "pr:7", needs: "SECRET_UNKNOWN_NEED",
        why: "w", recommend: "r", tried: "t", snapshot: { head },
      })
    } else if (kind === "mismatched-item") {
      appendLedger(w, { event: "park", at: ago(0), item: `commit:${head}`, needs: "authority", why: "w", recommend: "r", tried: "t" })
      appendLedger(w, { event: "park", at: ago(0), item: "pr:8", needs: "authority", why: "w", recommend: "r", tried: "t", snapshot: { head } })
    } else if (kind === "missing-snapshot") {
      appendLedger(w, { event: "park", at: ago(0), item: "pr:7", needs: "authority", why: "w", recommend: "r", tried: "t" })
    }

    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.why_you).toEqual([])
    expect(page.html).toContain("It is not ready yet.")
    expect(JSON.stringify(page)).not.toContain("SECRET_UNKNOWN_NEED")
  })

  test.each(["answered", "later", "re-adopted"])("a direct page returns to ready when a park is %s", (kind) => {
    const { w, sha, commit } = directReady()
    let target = sha
    if (kind === "answered") {
      expect(w.run([
        "park", "--token", w.token, "--item", `commit:${sha}`, "--needs", "authority",
        "--why", "hold", "--recommend", "review", "--tried", "checked",
      ]).json.parked).toBe(`commit:${sha}`)
      expect(w.run(["answer", "--item", `commit:${sha}`, "--situation", "s", "--choice", "c", "--reason-from", "none", "--scope", "once"]).code).toBe(0)
    } else if (kind === "later") {
      expect(w.run([
        "park", "--token", w.token, "--item", `commit:${sha}`, "--needs", "later",
        "--why", "paused", "--recommend", "continue", "--tried", "checked",
      ]).json.parked).toBe(`commit:${sha}`)
    } else {
      expect(w.run([
        "park", "--token", w.token, "--item", `commit:${sha}`, "--needs", "authority",
        "--why", "hold", "--recommend", "review", "--tried", "checked",
      ]).json.parked).toBe(`commit:${sha}`)
      target = commit({ "lib/app.rb": "newer\n" }, "work 2")
    }

    const page = w.run(["page", "--sha", target, "--inline"]).json
    expect(page.why_you).toEqual([])
    expect(page.waiting_for).toEqual([])
    expect(page.html).toContain("Nothing needs you: it can land.")
  })

  test("reports absent saved-check results without claiming tests did not run when a rule records separate test runs", () => {
    const w = world(H3).begin()
    const j = job(w, "climb", "--kind", "speed", ...DECIDED).json.job
    const head = w.pr(7, { "db/migrate/1_x.rb": "add_column :a, :b, :string\n" }, { login: ME })
    expect(w.run(["adopt", "--token", w.token, "--job", j, "--pr", "7", "--head", head]).json.reasons).toBeUndefined()
    const blocked = w.run(["test", "--token", w.token, "--pr", "7"])
    expect(blocked.code).toBe(1)
    expect(blocked.json.reasons).toEqual(["hard-limit"])
    for (const r of w.run(["policy"]).json.kinds.speed.rules) {
      expect(w.run([
        "rule", "--token", w.token, "--pr", "7", "--rule", r, "--head", head,
        "--verdict", "pass", "--why", "separate test suite passed on this version",
      ]).json.recorded).toBe("pass")
    }

    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.html).toContain("<td>Saved checks</td><td>no recorded results on this version</td>")
    expect(page.html).not.toContain("not run on this version")
    expect(page.html).not.toContain("<td>The tests</td>")
    expect(page.html).toContain("yes: separate test suite passed on this version")
    expect(page.html).toContain("<td>Independent review</td><td>not done on this version</td>")
    expect(new Set(page.why_you)).toEqual(new Set([
      "The contract says a person looks at this kind of work.",
      "It touches something only a person may land.",
    ]))
    expect(page.waiting_for).toEqual(["test-missing", "review-missing"])
    expect(new Set(w.gate().reasons)).toEqual(new Set(["hard-limit", "contract-human", "test-missing", "review-missing"]))
  })

  test("a direct page without a matching test receipt reports absent saved-check results", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    const id = job(w, "stack").json.job
    w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
    w.write("lib/app.rb", "new\n")
    const sha = w.commit("work", ["lib/app.rb"])
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", id, "--sha", sha]).json.reasons).toBeUndefined()

    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.html).toContain("<td>Saved checks</td><td>no recorded results on this version</td>")
    expect(page.html).not.toContain("not run on this version")
    expect(page.html).not.toContain("<td>The tests</td>")
    expect(page.html).toContain("<td>Independent review</td><td>not done on this version</td>")
    expect(page.waiting_for).toEqual(["test-missing", "review-missing"])
  })

  test.each([
    ["passes", "true", "passes", []],
    ["FAILS", "false", "FAILS", ["test-failed"]],
  ] as const)("preserves matching saved-check command results (%s)", (_label, cmd, expected, testReasons) => {
    const w = world(H3, HANDS_OFF.replace("{ run: true }", `{ run: ${cmd} }`)).begin()
    const j = job(w, "climb", "--kind", "speed", ...DECIDED).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    expect(w.run(["adopt", "--token", w.token, "--job", j, "--pr", "7", "--head", head]).json.reasons).toBeUndefined()
    const tested = w.run(["test", "--token", w.token, "--pr", "7"])
    expect(tested.json.ok).toBe(expected === "passes")

    const page = w.run(["page", "--pr", "7", "--inline"]).json
    expect(page.html).toContain(`<td>${cmd}</td><td>${expected}</td>`)
    expect(page.html).not.toContain("<td>Saved checks</td>")
    expect(page.html).not.toContain("no recorded results on this version")
    expect(page.html).toContain("<td>Independent review</td><td>not done on this version</td>")
    expect(page.waiting_for).toEqual([...testReasons, "review-missing", "rule-unjudged"])
  })

  const directBelowMerge = (files: Record<string, string> = { "lib/app.rb": "new\n" }, receipts = true) => {
    const w = new World(
      HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\nautonomous_overrides:\n  - { motion: stack, max: pr }\n",
    ).begin()
    const id = job(w, "stack").json.job
    w.git(w.repo, "checkout", "-q", "--detach", "origin/main")
    for (const [p, text] of Object.entries(files)) w.write(p, text)
    const sha = w.commit("work", Object.keys(files))
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", id, "--sha", sha]).json.reasons).toBeUndefined()
    if (receipts) {
      expect(w.run(["test", "--token", w.token, "--sha", sha]).json.ok).toBe(true)
      expect(w.run(["review", "--token", w.token, "--sha", sha], w.reviewJson(sha)).json.ok).toBe(true)
    }
    return { w, id, sha }
  }

  test("a direct candidate blocked only by level-below-merge explains the authority hold without promising landing", () => {
    const { w, id, sha } = directBelowMerge()
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.reasons).toEqual(["level-below-merge"])

    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.why_you).toEqual(["Its level is below merge, so the branch stays unpublished and only a person may land it."])
    expect(page.waiting_for).toEqual([])
    expect(page.html).toContain("Its level is below merge, so the branch stays unpublished and only a person may land it.")
    expect(page.html).not.toContain("level-below-merge")
    expect(page.html).not.toContain("Still missing before it can land")
    expect(page.html).not.toContain("It is not ready yet.")
    expect(page.html).not.toContain("Nothing needs you: it can land.")
    expect(page.html).toContain("the branch stays unpublished, so land it yourself.")
    expect(page.html).toContain("A yes in a session cannot raise a level; nothing here lands it for you.")
    expect(page.html).not.toContain("say so in a session")
    expect(page.html).not.toContain("and it lands")
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.reasons).toEqual(["level-below-merge"])
    expect(w.writes()).toEqual([])
  })

  test("a direct candidate with level-below-merge and missing receipts preserves remaining blockers and avoids promising landing", () => {
    const { w, id, sha } = directBelowMerge({ "lib/app.rb": "new\n" }, false)
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.reasons).toEqual([
      "level-below-merge", "test-missing", "review-missing",
    ])

    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.why_you).toEqual(["Its level is below merge, so the branch stays unpublished and only a person may land it."])
    expect(page.waiting_for).toEqual(["test-missing", "review-missing"])
    expect(page.html).toContain("Still missing before it can land")
    expect(page.html).toContain("test-missing")
    expect(page.html).toContain("review-missing")
    expect(page.html).not.toContain("level-below-merge")
    expect(page.html).toContain("the branch stays unpublished, so land it yourself once the above is settled.")
    expect(page.html).toContain("A yes in a session cannot raise a level; nothing here lands it for you.")
    expect(page.html).not.toContain("and it lands")
  })

  test("a direct candidate with level-below-merge and another authority blocker preserves both reasons", () => {
    const { w, id, sha } = directBelowMerge({ "db/migrate/1_x.rb": "add_column :a, :b, :string\n" }, false)
    expect(w.run(["direct", "--dry-run", "--sha", sha, "--job", id]).json.reasons).toEqual([
      "level-below-merge", "hard-limit", "test-missing", "review-missing",
    ])

    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.why_you).toEqual([
      "Its level is below merge, so the branch stays unpublished and only a person may land it.",
      "It touches something only a person may land.",
    ])
    expect(page.waiting_for).toEqual(["test-missing", "review-missing"])
    expect(page.html).toContain("the branch stays unpublished, so land it yourself once the above is settled.")
    expect(page.html).toContain("A yes in a session cannot raise a level; nothing here lands it for you.")
    expect(page.html).not.toContain("and it lands")
  })

  test("a direct candidate at merge level keeps the session yes handoff", () => {
    const { w, sha } = directReady()
    const page = w.run(["page", "--sha", sha, "--inline"]).json
    expect(page.why_you).toEqual([])
    expect(page.waiting_for).toEqual([])
    expect(page.html).toContain("Yes: say so in a session and it lands.")
  })
})

describe("promises", () => {
  const count = (prs: unknown[]) => {
    const r = spawnSync("python3", ["-c", `
import sys, json; sys.path.insert(0, ${JSON.stringify(path.dirname(CONTRACT))}); sys.dont_write_bytecode = True
import contract; from datetime import datetime, timezone
c = contract.read(sys.argv[1]); g, b = contract.kept(c, json.loads(sys.argv[2]), datetime(2026, 1, 20, tzinfo=timezone.utc))
print(json.dumps([g, b, contract.promise_badge(g, b)[1]]))`, WELCOME(TERMS()), JSON.stringify(prs)], { encoding: "utf8" })
    if (r.status !== 0) throw new Error(r.stderr)
    return JSON.parse(r.stdout)
  }
  const pr = (over: object = {}) => ({ title: "[speed] x", author: { login: "stranger" }, authorAssociation: "NONE", createdAt: "2026-01-10T00:00:00Z", comments: [], reviews: [], ...over })
  const said = (at: string, who = "OWNER", login = ME) => ({ comments: [{ authorAssociation: who, createdAt: at, author: { login } }] })

  test("counts an answer in time, a late one and silence", () => {
    expect(count([pr(said("2026-01-11T00:00:00Z"))]).slice(0, 2)).toEqual([1, 0])
    expect(count([pr(said("2026-01-15T00:00:00Z"))]).slice(0, 2)).toEqual([0, 1])
    expect(count([pr()]).slice(0, 2)).toEqual([0, 1])
    expect(count([pr({ createdAt: "2026-01-19T12:00:00Z" })]).slice(0, 2)).toEqual([0, 0])
  })
  test("other contributors, bots and the author are not an answer", () => {
    expect(count([pr(said("2026-01-11T00:00:00Z", "NONE"))])[1]).toBe(1)
    expect(count([pr(said("2026-01-11T00:00:00Z", "MEMBER", "helper[bot]"))])[1]).toBe(1)
    expect(count([pr({ closedAt: "2026-01-11T00:00:00Z", closedBy: "stranger" })]).slice(0, 2)).toEqual([0, 0])
    // Closed by someone else without a word, or given up after the date.
    expect(count([pr({ closedAt: "2026-01-11T00:00:00Z", closedBy: ME })])[1]).toBe(1)
    expect(count([pr({ closedAt: "2026-01-15T00:00:00Z", closedBy: "stranger" })])[1]).toBe(1)
  })
  test("unlisted kinds and the team's own work promise nothing", () => {
    expect(count([pr({ title: "[magic] x" }), pr({ title: "x" }), pr({ authorAssociation: "MEMBER" }), pr({ title: "[bugs] x" })]).slice(0, 2)).toEqual([0, 0])
  })
  // A repository whose titles take another form: the kind is alone on the first line a reader of the body sees.
  const TEMPLATE = "<!--\nSay what changed.\nspeed\n-->\n"
  test.each([
    ["the kind alone", "speed\n\nMatches inside words now.", 1],
    ["in the title's brackets", "[speed]\nMatches inside words now.", 1],
    ["in another letter case, with spaces around it", "  Speed  \r\nMatches inside words now.", 1],
    ["under a template's comment", TEMPLATE + "\nspeed\n\n## Summary\n", 1],
    ["under a comment that never closes", "<!-- kind\nspeed\n", 0],
    ["behind a label", "kind: speed\n", 0],
    ["with more on the line", "speed fix\n", 0],
    ["on the second line", "## Summary\nspeed\n", 0],
    ["no body", undefined, 0],
  ] as [string, string | undefined, number][])("a title of another form leaves the kind to the body's first line: %s", (_n, body, broken) => {
    expect(count([pr({ title: "fix(search): match inside words", body })]).slice(0, 2)).toEqual([0, broken])
  })
  test.each([
    ["a word that is no kind", "[wip] x", "speed"],
  ])("a title that starts with a bracketed word is the kind, whatever the body says: %s", (_n, title, body) => {
    expect(count([pr({ title, body })]).slice(0, 2)).toEqual([0, 0])
  })
  test("the search asks GitHub for the body, so a kind named only there is counted", () => {
    const node = {
      number: 7, title: "fix(search): match inside words", body: "speed\n\nMatches inside words now.", author: { login: "stranger" }, authorAssociation: "NONE",
      createdAt: "2026-01-10T00:00:00Z", closedAt: null, mergedAt: null, mergedBy: null, comments: { nodes: [] }, reviews: { nodes: [] }, timelineItems: { nodes: [] },
    }
    const r = spawnSync("python3", ["-c", `
import sys, json, re; sys.path.insert(0, ${JSON.stringify(path.dirname(CONTRACT))}); sys.dont_write_bytecode = True
import contract; from datetime import datetime, timezone
node = json.loads(sys.argv[2])
def gh(*args):
    # GitHub answers with the fields a query names, and no others.
    query = next(a for a in args if a.startswith("query="))
    found = {k: v for k, v in node.items() if re.search(r"\\b" + k + r"\\b", query)}
    return {"data": {"search": {"issueCount": 1, "pageInfo": {"hasNextPage": False, "endCursor": None}, "nodes": [found]}}}
contract.gh = gh
prs = contract.outside("o/r", "2026-01-01")
print(json.dumps(contract.kept(contract.read(sys.argv[1]), prs, datetime(2026, 1, 20, tzinfo=timezone.utc))))`, WELCOME(TERMS()), JSON.stringify(node)], { env: GIT_ENV, encoding: "utf8" })
    if (r.status !== 0) throw new Error(r.stderr)
    expect(JSON.parse(r.stdout)).toEqual([0, 1])
  })
  test("shows no share until ten are counted, and can look bad", () => {
    expect(count(Array(9).fill(pr(said("2026-01-11T00:00:00Z"))))[2]).toBeNull()
    expect(count([...Array(8).fill(pr(said("2026-01-11T00:00:00Z"))), pr(), pr()])[2]).toBe(80)
  })
})

describe("what running it taught", () => {
  const red = () => new World(HANDS_OFF + "autonomous_landing: direct\n").begin()
  const parkRepair = (w: World) => {
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    const j = w.run(["job", "--token", w.token, "--motion", "main-red", "--what", "repair"]).json.job
    w.git(w.repo, "checkout", "-q", "-b", "fix")
    w.write("app.rb", "fixed\n")
    const sha = w.commit("fix", ["app.rb"])
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["adopt", "--token", w.token, "--job", j, "--sha", sha]).json.reasons).toBeUndefined()
    expect(w.run(["park", "--token", w.token, "--item", `commit:${sha}`, "--why", "major", "--recommend", "land", "--needs", "authority", "--tried", "x"]).json.parked).toBeString()
    return sha
  }
  const again = (w: World, ...more: string[]) => {
    const r = w.run(["begin", ...more]).json
    if (r.token) w.token = r.token
    return r
  }

  test("one answer that blocks every landing is said once, and then runs stop", () => {
    const w = red()
    const sha = parkRepair(w)
    w.run(["end", "--token", w.token])
    expect(again(w).mode).toBe("act")
    w.run(["end", "--token", w.token])
    expect(again(w)).toMatchObject({ token: null, mode: "blocked", item: `commit:${sha}`, tell_owner: true })
    expect(again(w)).toMatchObject({ mode: "blocked", tell_owner: false })
    expect(again(w, "--anyway").mode).toBe("act")
    w.run(["end", "--token", w.token])
    w.run(["answer", "--item", `commit:${sha}`, "--situation", "s", "--choice", "c", "--reason-from", "none", "--scope", "once"])
    expect(again(w).mode).toBe("act")
  })

  test("a default branch that is green again, or a run that made something, is not blocked", () => {
    for (const free of ["green", "adopt"]) {
      const w = red()
      parkRepair(w)
      w.run(["end", "--token", w.token])
      again(w)
      if (free === "green") w.w.checks = {}
      else {
        const j = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.job
        w.git(w.repo, "checkout", "-q", "-b", "made")
        w.write("made.rb", "x\n")
        const sha = w.commit("made", ["made.rb"])
        w.git(w.repo, "checkout", "-q", "main")
        expect(w.run(["adopt", "--token", w.token, "--job", j, "--sha", sha]).json.reasons).toBeUndefined()
      }
      w.save()
      w.run(["end", "--token", w.token])
      expect(again(w).mode).toBe("act")
    }
  })

  test("a moved default branch ends the block", () => {
    const w = red()
    parkRepair(w)
    w.run(["end", "--token", w.token])
    again(w)
    w.run(["end", "--token", w.token])
    w.write("other.rb", "x\n")
    w.commit("moved", ["other.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(again(w).mode).toBe("act")
  })

  test("ignored hosted CI does not block runs when a direct repair is parked", () => {
    const w = new World(HANDS_OFF + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    parkRepair(w)
    w.run(["end", "--token", w.token])
    expect(again(w).mode).toBe("act")
    w.run(["end", "--token", w.token])
    expect(again(w).mode).toBe("act")
    expect(w.run(["check", "--saved", "--token", w.token]).json.ok).toBe(true)
    w.run(["end", "--token", w.token])
    expect(again(w).mode).toBe("act")
  })

  test("a fresh failing saved check still blocks a direct repository that ignores hosted CI", () => {
    const w = new World(HANDS_OFF.replace("run: true", "run: test -f absent") + "autonomous_landing: direct\nautonomous_ci: ignored\n").begin()
    expect(w.run(["check", "--saved", "--token", w.token]).json.ok).toBe(false)
    const sha = parkRepair(w)
    w.w.checks = {}
    w.save()
    w.run(["end", "--token", w.token])
    expect(again(w).mode).toBe("act")
    w.run(["end", "--token", w.token])
    expect(again(w)).toMatchObject({ token: null, mode: "blocked", item: `commit:${sha}`, tell_owner: true })
    expect(again(w)).toMatchObject({ mode: "blocked", tell_owner: false })
    expect(again(w, "--anyway").mode).toBe("act")
  })

  test("a repair may start when the saved checks fail here although hosted checks are green", () => {
    const w = new World(HANDS_OFF.replace("run: true", "run: test -f absent")).begin()
    const tip = w.run(["observe"]).json.tip
    const note = (motion: string, what: string) =>
      w.run(["looked", "--token", w.token, "--tip", tip, "--motion", motion, "--what", what])
    note("main-red", "checks passed")
    note("backlog", "no issues")
    expect(w.run(["observe"]).json.looked["main-red"].what).toBe("checks passed")
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
    expect(w.run(["check", "--saved"]).code).toBe(3)
    expect(w.run(["check", "--saved", "--token", w.token]).json.ok).toBe(false)
    const { looked } = w.run(["observe"]).json
    expect(looked["main-red"]).toBeUndefined()
    expect(looked.backlog.what).toBe("no issues")
    expect(job(w, "main-red").json.job).toBeString()
    note("main-red", "repair in progress")
    expect(w.run(["observe"]).json.looked["main-red"].what).toBe("repair in progress")
    const ok = new World().begin()
    expect(ok.run(["check", "--saved", "--token", ok.token]).json.ok).toBe(true)
    expect(job(ok, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  const shPath = (root: string, name: string) =>
    `"${path.join(root, name).replace(/(["$`\\])/g, "\\$1")}"`
  const savedChecks = (runs: string[]) =>
    HANDS_OFF.replace("  - { run: true }\n", runs.map((run) => `  - run: '${run}'\n`).join(""))
  const worldWithChecks = (build: (root: string) => string[]) => {
    const w = new World().begin()
    const runs = build(w.root)
    w.write(".compound-engineering/config.yaml", savedChecks(runs))
    w.commit("checks", [".compound-engineering/config.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    return { w, runs }
  }
  const mainChecks = (w: World) => {
    const file = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    return existsSync(file)
      ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.event === "main-check")
      : []
  }

  test("saved check clean retry rebuilds prerequisites for flaky and later checks in one retry", () => {
    const { w } = worldWithChecks((root) => {
      const trace = shPath(root, "trace")
      return [
        `touch prepared && echo setup >> ${trace}`,
        `echo flaky >> ${trace}; test -f prepared && (test -f ../flag || { touch ../flag; echo transient; exit 2; })`,
        `echo after >> ${trace}; test -f prepared`,
      ]
    })
    const res = w.run(["check", "--saved", "--token", w.token])
    expect(res.code).toBe(0)
    expect(res.json).toMatchObject({ ok: true, ran: [{ exit: 0, tail: "" }, { exit: 0, tail: "" }, { exit: 0, tail: "" }] })
    expect(readFileSync(path.join(w.root, "trace"), "utf8").trim().split("\n")).toEqual([
      "setup", "flaky", "after", "setup", "flaky", "after",
    ])
    expect(mainChecks(w)).toEqual([expect.objectContaining({ ok: true, failed: [] })])
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  test("saved check clean retry preserves genuine failure, keeps later setup, and stops after one retry", () => {
    const { w, runs } = worldWithChecks((root) => {
      const trace = shPath(root, "trace")
      return [
        `touch prepared && echo setup >> ${trace}`,
        `echo failing >> ${trace}; if test -f prepared; then echo genuine-error; exit 2; else echo missing-setup; exit 9; fi`,
        `echo after >> ${trace}; test -f prepared`,
      ]
    })
    const res = w.run(["check", "--saved", "--token", w.token])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({
      ok: false,
      ran: [{ exit: 0, tail: "" }, { exit: 2, tail: "genuine-error\n" }, { exit: 0, tail: "" }],
    })
    expect(readFileSync(path.join(w.root, "trace"), "utf8").trim().split("\n")).toEqual([
      "setup", "failing", "after", "setup", "failing", "after",
    ])
    expect(mainChecks(w)).toEqual([expect.objectContaining({ ok: false, failed: [runs[1]] })])
  })

  test("saved check clean retry retains a prerequisite failure if replay fails", () => {
    const { w, runs } = worldWithChecks((root) => {
      const once = shPath(root, "prereq-once")
      return [
        `test -f ${once} && { echo prereq-failed; exit 4; }; touch ${once} prepared`,
        "test ! -f prepared",
      ]
    })
    const res = w.run(["check", "--saved", "--token", w.token])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({
      ok: false,
      ran: [{ exit: 4, tail: "prereq-failed\n" }, { exit: 0, tail: "" }],
    })
    expect(mainChecks(w)).toEqual([expect.objectContaining({ ok: false, failed: [runs[0]] })])
  })

  test("saved check fails closed without a dirty retry or main-red authorization when retry preparation fails", () => {
    const { w } = worldWithChecks((root) => {
      const runs = shPath(root, "runs")
      return [
        `test -f dirty && exit 0; touch dirty; echo run >> ${runs}; touch "$(git rev-parse --git-path index.lock)"; echo boom; exit 3`,
      ]
    })
    const res = w.run(["check", "--saved", "--token", w.token])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({ ok: false, ran: [{ exit: 3, tail: "boom\n" }] })
    expect(readFileSync(path.join(w.root, "runs"), "utf8").trim().split("\n")).toEqual(["run"])
    expect(mainChecks(w)).toEqual([])
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  test("saved check tracked mutation does not retry, record a main-check, or authorize main-red", () => {
    const { w } = worldWithChecks((root) => {
      const runs = shPath(root, "runs")
      return [
        `echo run >> ${runs}; echo mutated >> app.rb`,
      ]
    })
    const res = w.run(["check", "--saved", "--token", w.token])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({ ok: false, ran: [{ exit: "changed-the-tree" }] })
    expect(readFileSync(path.join(w.root, "runs"), "utf8").trim().split("\n")).toEqual(["run"])
    expect(mainChecks(w)).toEqual([])
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  test("unsaved check runs ordered commands in one pass without retry or ledger entry", () => {
    const w = new World()
    const trace = shPath(w.root, "trace")
    const res = w.run([
      "check",
      "--run", `touch prepared && echo setup >> ${trace}`,
      "--run", `echo failing >> ${trace}; test -f prepared && { echo real; exit 2; }`,
    ])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({ ok: false, ran: [{ exit: 0, tail: "" }, { exit: 2, tail: "real\n" }] })
    expect(readFileSync(path.join(w.root, "trace"), "utf8").trim().split("\n")).toEqual(["setup", "failing"])
    expect(mainChecks(w)).toEqual([])
  })

  test("saved check timeout does not retry or record a main-check entry", () => {
    const { w } = worldWithChecks((root) => [
      `echo run >> ${shPath(root, "runs")}; sleep 5`,
    ])
    const res = w.run(["check", "--saved", "--token", w.token, "--timeout", "1"])
    expect(res.code).toBe(1)
    expect(res.json).toMatchObject({ ok: false, ran: [{ exit: "timeout" }] })
    expect(readFileSync(path.join(w.root, "runs"), "utf8").trim().split("\n")).toEqual(["run"])
    expect(mainChecks(w)).toEqual([])
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  test("what was looked at on this tip is remembered until it moves", () => {
    const w = new World().begin()
    const tip = w.run(["observe"]).json.tip
    expect(w.run(["looked", "--token", w.token, "--tip", tip, "--motion", "climb", "--what", "all of app"]).json)
      .toEqual({ looked: "climb", tip })
    expect(w.run(["observe"]).json.looked.climb.what).toBe("all of app")
    w.write("app.rb", "new\n")
    w.commit("moved", ["app.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["observe"]).json.looked).toEqual({})
  })

  test("a survey cannot mark a newer tip as looked at", () => {
    const w = new World().begin()
    const tip = w.run(["observe"]).json.tip
    w.write("app.rb", "new\n")
    w.commit("moved during the survey", ["app.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
    const ledger = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const before = readFileSync(ledger, "utf8")
    const result = w.run(["looked", "--token", w.token, "--tip", tip, "--motion", "main-red", "--what", "checked CI"])
    expect(result.json.reasons).toEqual(["base-moved"])
    expect(readFileSync(ledger, "utf8")).toBe(before)
    expect(w.run(["observe"]).json.looked).toEqual({})
  })

  test("looked cannot silently default to the current tip", () => {
    const w = new World().begin()
    const result = spawnSync("python3", [SCRIPT, "looked", "--token", w.token, "--motion", "stack", "--what", "lockfiles"], {
      cwd: w.repo, env: w.env, encoding: "utf8",
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("--tip")
    expect(w.run(["observe"]).json.looked).toEqual({})
  })

  test("a measurement runs alone even when processors are idle", () => {
    const w = new World()
    const slot = (...more: string[]) => Bun.spawn(["python3", SCRIPT, "turn", ...more, "--run", `echo in >> ${w.root}/log; sleep 4; echo out >> ${w.root}/log`], { cwd: w.repo, env: { ...w.env, AFG_SPARE_LIMIT: "100000" }, stdout: "ignore", stderr: "ignore" })
    const order = async (a: string[], b: string[]) => {
      writeFileSync(path.join(w.root, "log"), "")
      const p = [slot(...a), slot(...b)]
      for (const x of p) expect(await x.exited).toBe(0)
      return readFileSync(path.join(w.root, "log"), "utf8").trim().split("\n").join(" ")
    }
    return (async () => {
      expect(await order([], [])).toBe("in in out out")
      expect(await order(["--alone"], [])).toBe("in out in out")
      expect(await order([], ["--alone"])).toBe("in out in out")
    })()
  })
})

// --- receipts: the owner's words behind each term ---------------------------------

const RULES = `# Working here

Every bug fix comes with a test that fails
before the fix and passes after it.

We never merge without tests. Dependency updates are welcome from anyone.
`
const GIT_ENV = {
  PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
}
const records: string[] = []
afterAll(() => records.forEach((r) => rmSync(r, { recursive: true, force: true })))

// A repository whose record is one tracked file of the owner's rules. Git ignores .context/.
const record = () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-record-")))
  records.push(dir)
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, env: GIT_ENV, encoding: "utf8" })
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
  }
  const write = (p: string, text: string) => {
    mkdirSync(path.dirname(path.resolve(dir, p)), { recursive: true })
    writeFileSync(path.resolve(dir, p), text)
  }
  git("init", "-q", "-b", "main")
  git("config", "commit.gpgsign", "false")
  write("AGENTS.md", RULES)
  write(".gitignore", ".context/\n")
  git("add", "-A")
  git("commit", "-q", "-m", "record")
  return { dir, git, write }
}
const DRAFT = ".context/draft.receipts.json"
const verify = (r: ReturnType<typeof record>, doc: unknown, more: string[] = [], file = DRAFT) => {
  r.write(file, typeof doc === "string" ? doc : JSON.stringify(doc))
  const p = spawnSync("python3", [CONTRACT, "receipts", "--file", file, ...more], { cwd: r.dir, env: GIT_ENV, encoding: "utf8" })
  return { code: p.status, json: JSON.parse(p.stdout) }
}
const said = (quote: string, more: object = {}) => ({ quote, source: "AGENTS.md", where: "AGENTS.md, Working here", who: ME, when: "2026-03-02", ...more })
const PROOF = "a test that fails before the fix and passes after it"
const term = (more: object = {}) => ({ term: "work.bugs.must.proof", says: "a test that fails before and passes after", status: "working-rule", receipts: [said(PROOF)], ...more })
const draft = (terms: object[], more: object = {}) => ({ receipts: 1, speakers: [ME], terms, ...more })

describe("receipts", () => {
  test("a quote is found across a line break, on the line where it starts", () => {
    const r = verify(record(), draft([term()]))
    expect(r.code).toBe(0)
    expect(r.json).toMatchObject({ sound: true, speakers: [ME], found: [{ term: "work.bugs.must.proof", under: "receipts", source: "AGENTS.md", line: 3 }] })
    expect(r.json.filled).toEqual([{ term: "work.bugs.must.proof", says: "a test that fails before and passes after", status: "working-rule" }])
    expect(r.json.ask).toEqual([])
  })

  test.each([
    ["another letter case", "A test that fails before the fix"],
    ["another punctuation mark", "never merge without tests,"],
    ["a start inside a word", "ever merge without tests"],
    ["an end inside a word", "We never merge without test"],
  ])("a quote that is not in its source word for word is refused: %s", (_n, quote) => {
    const r = verify(record(), draft([term({ receipts: [said(quote)] })]))
    expect(r.code).toBe(1)
    expect(r.json.sound).toBe(false)
    expect(r.json.problems).toEqual([{ term: "work.bugs.must.proof", problem: "quote-not-found", detail: expect.stringContaining("AGENTS.md") }])
  })

  test("every problem is listed in one run", () => {
    const r = verify(record(), draft([term({ receipts: [said("a test that passes before the fix")] }), term({ term: "work.bugs", receipts: [said("we always merge without tests")] })]))
    expect(r.code).toBe(1)
    expect(r.json.problems.map((p: any) => [p.term, p.problem])).toEqual([["work.bugs.must.proof", "quote-not-found"], ["work.bugs", "quote-not-found"]])
  })

  test.each([
    ["source-missing", [term({ receipts: [said(PROOF, { source: "REVIEW.md" })] })]],
    ["quote-too-short", [term({ receipts: [said("never merge")] })]],
    ["bad-date", [term({ receipts: [said(PROOF, { when: "2026-02-30" })] })]],
    ["bad-date", [term({ answered: "last week" })]],
    ["unknown-status", [term({ status: "likely" })]],
    ["missing-field", [term({ receipts: [said(PROOF, { where: "" })] })]],
    ["missing-field", [term({ says: undefined })]],
    ["unknown-key", [term({ receipts: [said(PROOF, { confidence: "high" })] })]],
    ["repeated-term", [term(), term()]],
  ] as [string, object[]][])("a term that cannot be checked says why: %s", (problem, terms) => {
    const r = verify(record(), draft(terms))
    expect(r.code).toBe(1)
    expect(r.json.problems.map((p: any) => p.problem)).toEqual([problem])
    expect(r.json.problems[0].term).toBe("work.bugs.must.proof")
  })

  const OTHER = said("Dependency updates are welcome from anyone", { who: "passerby" })
  test.each([
    ["as a receipt it is refused", { receipts: [OTHER] }, "not-a-speaker"],
    ["as context it is checked, and the term has no receipt", { receipts: [], context: [OTHER] }, "no-receipt"],
  ] as [string, object, string][])("someone else's words are never a term's basis: %s", (_n, more, problem) => {
    const r = verify(record(), draft([term(more)]))
    expect(r.code).toBe(1)
    expect(r.json.problems.map((p: any) => p.problem)).toEqual([problem])
  })

  test.each([
    ["the same statement cited twice", { receipts: [said(PROOF), said(PROOF)] }, "settled-once"],
    ["said again on another day", { receipts: [said(PROOF), said("We never merge without tests.", { when: "2026-04-11" })] }, null],
    ["said once and acted on", { acted: "the test command runs on every pull request" }, null],
  ] as [string, object, string | null][])("settled is said more than once, or acted on: %s", (_n, more, problem) => {
    const r = verify(record(), draft([term({ status: "settled", ...more })]))
    expect(r.json.sound).toBe(problem === null)
    expect((r.json.problems ?? []).map((p: any) => p.problem)).toEqual(problem ? [problem] : [])
    expect(r.code).toBe(problem ? 1 : 0)
  })

  test.each([
    ["no other side", {}, false],
    ["the repository does something else", { differs: "the last three bug fixes landed without a test" }, true],
  ] as [string, object, boolean][])("contested names the other side, and is asked instead of filled in: %s", (_n, more, sound) => {
    const r = verify(record(), draft([term({ status: "contested", ...more })]))
    expect(r.json.sound).toBe(sound)
    if (sound) {
      expect(r.json.ask).toEqual([{ term: "work.bugs.must.proof", why: "contested", says: "a test that fails before and passes after" }])
      expect(r.json.filled).toEqual([])
    } else expect(r.json.problems.map((p: any) => p.problem)).toEqual(["contested-one-sided"])
  })

  test("the list to ask is contested terms, then gaps, in file order, without what the owner answered", () => {
    const against = [said("Dependency updates are welcome from anyone")]
    const r = verify(record(), draft(
      [term({ term: "a", status: "contested", against }), term({ term: "b" }), term({ term: "c", status: "contested", against, answered: "2026-05-01" })],
      { gaps: [{ term: "g1", ask: "Who looks at design work?" }, { term: "g2", ask: "How long may an answer take?", says: "3 days", answered: "2026-05-01" }] },
    ))
    expect(r.code).toBe(0)
    expect(r.json.ask.map((x: any) => [x.term, x.why])).toEqual([["a", "contested"], ["g1", "gap"]])
    expect(r.json.ask[1].ask).toBe("Who looks at design work?")
    expect(r.json.filled.map((x: any) => x.term)).toEqual(["b", "c", "g2"])
  })

  const COVERED = [term({ term: "work.bugs" }), term()]
  test.each([
    ["a must name nobody explained", COVERED, {}, ["work.bugs.must.tests"]],
    ["a gap covers it", COVERED, { gaps: [{ term: "work.bugs.must.tests", ask: "Which command proves the tests pass?" }] }, []],
  ] as [string, object[], object, string[]][])("every kind and must name of a draft contract has a term or a gap: %s", (_n, terms, more, uncovered) => {
    const r = record()
    r.write(".context/draft.yaml", WELCOME(`contract: 1\nowner: ${ME}\nlate_answers_go_to: ${ME}\nwork:\n  bugs:\n    must:\n      tests: pass\n      proof: a test that fails before and passes after\n    open_to: { team: auto-merge }\n`))
    const out = verify(r, draft(terms, more), ["--contract", ".context/draft.yaml"])
    expect((out.json.problems ?? []).map((p: any) => [p.term, p.problem])).toEqual(uncovered.map((t) => [t, "uncovered"]))
    expect(out.code).toBe(uncovered.length ? 1 : 0)
  })

  test("a contract beside terms left in contract.yaml is refused with the words every route uses", () => {
    const r = record()
    r.write("compound.yaml", WELCOME(TERMS()))
    r.write("contract.yaml", TERMS())
    expect(verify(r, draft([term()]), ["--contract", "compound.yaml"])).toMatchObject({ code: 1, json: { sound: false, error: MOVED } })
  })

  test.each([
    ["not JSON", "receipts: 1", /not JSON/],
    ["another version", draft([term()], { receipts: 2 }), /receipts: 1/],
    ["nobody may speak", draft([term()], { speakers: [] }), /speakers/],
    ["a bot may speak", draft([term()], { speakers: [ME, "review[bot]"] }), /bot/],
    ["an unknown key", draft([term()], { notes: "x" }), /unknown: notes/],
  ] as [string, unknown, RegExp][])("a file that cannot be read as receipts is not sound: %s", (_n, doc, error) => {
    const r = verify(record(), doc)
    expect(r.code).toBe(1)
    expect(r.json.sound).toBe(false)
    expect(r.json.error).toMatch(error)
  })
})

// What the owner said somewhere git does not hold: the run saves the text it read, and quotes from that copy.
const CHAT = "maintainer, 2026-05-20:\nDesign changes need my sign-off\nbefore any code is written. Ask me first.\n"
const SIGNOFF = "Design changes need my sign-off before any code is written."
const SAVED = ".context/saved/chat.txt"
const heard = (more: object = {}) => said(SIGNOFF, { source: SAVED, where: "team chat, design channel", when: "2026-05-20", ...more })
const design = (more: object = {}) => term({ term: "work.design", says: "the owner looks at every design change", receipts: [heard()], ...more })

describe("private quotes", () => {
  test.each([
    ["the receipts file", "draft.receipts.json", SAVED, "draft.receipts.json", SAVED],
    ["the saved source", DRAFT, "saved/chat.txt", "saved/chat.txt", DRAFT],
  ])("a private quote is refused where git could track %s", (_n, file, saved, named, unnamed) => {
    const r = record()
    r.write(saved, CHAT)
    const out = verify(r, draft([design({ receipts: [heard({ source: saved })] })]), [], file)
    expect(out.code).toBe(1)
    expect(out.json.problems).toEqual([{ term: "work.design", problem: "private-quote-exposed", detail: expect.stringContaining(named) }])
    expect(out.json.problems[0].detail).not.toContain(unnamed)
  })

  test.each([
    ["context", { receipts: [said(PROOF)], context: [heard({ who: "passerby" })] }],
  ] as [string, object][])("a private quote under %s is held to the same rule", (_n, more) => {
    const r = record()
    r.write(SAVED, CHAT)
    const out = verify(r, draft([design({ status: "contested", differs: "design changes land without a look", ...more })]), [], "draft.receipts.json")
    expect(out.code).toBe(1)
    expect(out.json.problems.map((p: any) => p.problem)).toEqual(["private-quote-exposed"])
  })

  test("in a folder git ignores, a quote from a saved copy is sound and marked private", () => {
    const r = record()
    r.write(SAVED, CHAT)
    const out = verify(r, draft([design(), term()]))
    expect(out.code).toBe(0)
    expect(out.json.found).toEqual([
      { term: "work.design", under: "receipts", source: SAVED, line: 2, private: true },
      { term: "work.bugs.must.proof", under: "receipts", source: "AGENTS.md", line: 3, private: false },
    ])
  })

  test("outside the work tree nothing can be tracked", () => {
    const r = record()
    const away = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-record-away-")))
    records.push(away)
    writeFileSync(path.join(away, "chat.txt"), CHAT)
    const out = verify(r, draft([design({ receipts: [heard({ source: path.join(away, "chat.txt") })] })]), [], path.join(away, "draft.receipts.json"))
    expect(out.json).toMatchObject({ sound: true, found: [{ private: true }] })
  })

  // Each file is judged by the repository it sits in, wherever the command runs.
  const nowhere = () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-record-away-")))
    records.push(dir)
    return dir
  }
  test.each([
    ["the receipts file, run from no repository", nowhere, "notes/draft.receipts.json", SAVED],
    ["the saved source, run from another repository", () => record().dir, DRAFT, "notes/chat.txt"],
  ] as [string, () => string, string, string][])("a private quote is refused where a second repository could track %s", (_n, from, file, saved) => {
    const r = record()
    r.write(saved, CHAT)
    r.write(file, JSON.stringify(draft([design({ receipts: [heard({ source: path.join(r.dir, saved) })] })])))
    const p = spawnSync("python3", [CONTRACT, "receipts", "--file", path.join(r.dir, file)], { cwd: from(), env: GIT_ENV, encoding: "utf8" })
    expect(p.status).toBe(1)
    expect(JSON.parse(p.stdout).problems).toEqual([{ term: "work.design", problem: "private-quote-exposed", detail: expect.stringContaining("notes/") }])
  })

  test("a file another repository tracks is that repository's own, and its words stay private", () => {
    const r = record()
    const theirs = path.join(record().dir, "AGENTS.md")
    const out = verify(r, draft([term({ receipts: [said(PROOF, { source: theirs })] })]), ["--public"])
    expect(out.json).toMatchObject({ sound: true, found: [{ source: theirs, private: true }] })
    expect(readFileSync(path.join(r.dir, "welcome.receipts.json"), "utf8")).not.toContain("before the fix")
  })

  test("a repository git cannot read is not taken for no repository", () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-record-broken-")))
    records.push(dir)
    writeFileSync(path.join(dir, ".git"), "gitdir: ./nowhere\n")
    writeFileSync(path.join(dir, "chat.txt"), CHAT)
    writeFileSync(path.join(dir, "draft.receipts.json"), JSON.stringify(draft([design({ receipts: [heard({ source: "chat.txt" })] })])))
    const p = spawnSync("python3", [CONTRACT, "receipts", "--file", "draft.receipts.json"], { cwd: dir, env: GIT_ENV, encoding: "utf8" })
    expect(p.status).toBe(1)
    expect(JSON.parse(p.stdout)).toEqual({ sound: false, error: expect.stringContaining("git") })
  })

  test("the shareable copy keeps each private quote's pointer, speaker and date, and none of its words", () => {
    const r = record()
    r.write(SAVED, CHAT)
    r.write(".context/saved/pr-41.txt", "maintainer, 2026-06-01, review of pull request 41:\nI close refactors that arrive without an issue.\n")
    const comment = said("I close refactors that arrive without an issue.", { source: ".context/saved/pr-41.txt", where: "pull request 41, review", when: "2026-06-01", private: false })
    const out = verify(r, draft([
      term(),
      design({ status: "contested", against: [heard({ quote: "Ask me first." })], context: [heard({ quote: "before any code is written", who: "passerby" })] }),
      term({ term: "work.refactoring", says: "refused without an issue", receipts: [comment] }),
    ]), ["--public"])
    expect(out.code).toBe(0)
    expect(out.json.wrote).toBe("welcome.receipts.json")
    const bytes = readFileSync(path.join(r.dir, "welcome.receipts.json"), "utf8")
    for (const words of [SIGNOFF, "sign-off", "Ask me first", "before any code", ".context/saved"]) expect(bytes).not.toContain(words)
    const copy = JSON.parse(bytes)
    const pointer = { where: "team chat, design channel", who: ME, when: "2026-05-20", private: true }
    expect(copy.speakers).toEqual([ME])
    expect(copy.terms[0].receipts).toEqual([said(PROOF)])
    expect(copy.terms[1]).toMatchObject({ term: "work.design", says: "the owner looks at every design change", status: "contested", receipts: [pointer], against: [pointer], context: [{ ...pointer, who: "passerby" }] })
    expect(copy.terms[2].receipts).toEqual([{ quote: comment.quote, where: comment.where, who: ME, when: "2026-06-01", private: false }])
  })

  test("no copy is written from a file that is not sound", () => {
    const r = record()
    r.write(SAVED, CHAT)
    const out = verify(r, draft([design({ receipts: [heard({ quote: "Design changes never need my sign-off" })] })]), ["--public", "shared.json"])
    expect(out.code).toBe(1)
    expect(out.json.wrote).toBeUndefined()
    expect(existsSync(path.join(r.dir, "shared.json"))).toBe(false)
  })
})

describe("writing the terms", () => {
  // A folder that holds these files, after `write` put the draft's block into its compound.yaml.
  const put = (files: Record<string, string | Uint8Array>, draft = WELCOME(TERMS())) => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-write-")))
    records.push(dir)
    for (const [name, text] of Object.entries({ ...files, "draft.yaml": draft })) writeFileSync(path.join(dir, name), text)
    const p = spawnSync("python3", [CONTRACT, "write", "--from", "draft.yaml"], { cwd: dir, env: GIT_ENV, encoding: "utf8" })
    const at = path.join(dir, "compound.yaml")
    return { dir, code: p.status, json: JSON.parse(p.stdout), bytes: existsSync(at) ? readFileSync(at, "utf8") : null }
  }
  const BEFORE = "# What this repository asks of tools.\r\n\r\n"
  const AFTER = "\r\n# what this repository uses\r\n" + USES.replaceAll("\n", "\r\n").trimEnd()
  const OLD_BLOCK = WELCOME(TERMS("human looks, 9 days"))

  test.each([
    ["between a comment and a block with other line ends, in a file that ends without one", BEFORE, OLD_BLOCK, AFTER],
    ["first, before an empty line, a comment and another block", "", OLD_BLOCK, "\n# what this repository uses\n" + USES],
    ["last, in a file that ends inside it", USES + "\n", OLD_BLOCK.trimEnd(), ""],
    ["under a byte order mark", "\ufeff", OLD_BLOCK, USES],
  ])("only the lines of the block change: %s", (_n, before, block, after) => {
    const out = put({ "compound.yaml": before + block + after }, "# a draft\n" + WELCOME(TERMS()))
    expect(out).toMatchObject({ code: 0, json: { wrote: "compound.yaml", created: false } })
    expect(out.bytes).toBe(before + WELCOME(TERMS()) + after)
  })

  test.each([
    ["a file of other blocks", USES, USES + "\n" + WELCOME(TERMS())],
    ["a file that ends without a line end", USES.trimEnd(), USES + "\n" + WELCOME(TERMS())],
    ["a file that ends with an empty line", USES + "\n", USES + "\n" + WELCOME(TERMS())],
  ])("where there is no block it is added after what is there: %s", (_n, before, after) => {
    expect(put({ "compound.yaml": before })).toMatchObject({ code: 0, json: { created: false }, bytes: after })
  })

  test("where there is no file it is created, and check calls it sound", () => {
    const out = put({}, "\ufeff# a draft\n" + WELCOME(TERMS()) + USES)
    expect(out).toMatchObject({ code: 0, json: { wrote: "compound.yaml", created: true }, bytes: WELCOME(TERMS()) })
    const r = spawnSync("python3", [CONTRACT, "check"], { cwd: out.dir, env: GIT_ENV, encoding: "utf8" })
    expect(JSON.parse(r.stdout)).toMatchObject({ sound: true, owner: ME })
  })

  test.each([
    ["terms that are not sound", { "compound.yaml": USES + OLD_BLOCK }, WELCOME(TERMS().replace("human looks, 2 days", "auto-merge")), "never auto-merges"],
    ["a draft with no block", { "compound.yaml": USES + OLD_BLOCK }, TERMS(), "no welcome: block in draft.yaml"],
    ["a file that sets the block twice", { "compound.yaml": OLD_BLOCK + USES + OLD_BLOCK }, WELCOME(TERMS()), "twice"],
    ["a file whose blocks start in another column", { "compound.yaml": "  uses:\n    packs: [a]\n" }, WELCOME(TERMS()), "another column"],
    ["a file that is one map in braces", { "compound.yaml": "{ uses: { packs: [a] } }\n" }, WELCOME(TERMS()), "one key a line"],
    ["a map the terms name that is not there", {}, WELCOME(TERMS().replace("  speed:", "  speed:\n    fits: MAP.md")), "MAP.md"],
  ] as [string, Record<string, string>, string, string][])("nothing is written for %s", (_n, files, draft, says) => {
    const out = put(files, draft)
    expect(out).toMatchObject({ code: 1, json: { sound: false }, bytes: files["compound.yaml"] ?? null })
    expect(out.json.error).toContain(says)
  })

  test("a file that is not UTF-8 is refused by name and left as it was", () => {
    const latin = Buffer.from("uses:\n  caf\xe9: [a]\n", "latin1")
    const out = put({ "compound.yaml": latin })
    expect(out).toMatchObject({ code: 1, json: { sound: false, error: "the file is not plain UTF-8" } })
    expect(readFileSync(path.join(out.dir, "compound.yaml")).equals(latin)).toBe(true)
    const r = spawnSync("python3", [CONTRACT, "check"], { cwd: out.dir, env: GIT_ENV, encoding: "utf8" })
    expect(JSON.parse(r.stdout)).toEqual({ sound: false, error: "the file is not plain UTF-8" })
  })

  test("a link in the file's place is refused, and what it points at is left as it was", () => {
    const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "afg-write-")))
    records.push(dir)
    writeFileSync(path.join(dir, "other.yaml"), USES)
    writeFileSync(path.join(dir, "draft.yaml"), WELCOME(TERMS()))
    symlinkSync("other.yaml", path.join(dir, "compound.yaml"))
    const p = spawnSync("python3", [CONTRACT, "write", "--from", "draft.yaml"], { cwd: dir, env: GIT_ENV, encoding: "utf8" })
    expect(p.status).toBe(1)
    expect(JSON.parse(p.stdout).error).toContain("link or a folder")
    expect(readFileSync(path.join(dir, "other.yaml"), "utf8")).toBe(USES)
    expect(lstatSync(path.join(dir, "compound.yaml")).isSymbolicLink()).toBe(true)
  })

  test("a contract.yaml about something else is not named to delete", () => {
    const out = put({ "contract.yaml": "openapi: 3\npaths: {}\n" })
    expect(out).toMatchObject({ code: 0, json: { created: true } })
    expect(out.json).not.toHaveProperty("delete")
  })

  test("a contract.yaml that cannot be read as text is not named to delete, and the terms stay unsound until a person looks", () => {
    const out = put({ "contract.yaml": Buffer.from("work: plan\n", "utf16le") })
    expect(out).toMatchObject({ code: 0, json: { created: true } })
    expect(out.json).not.toHaveProperty("delete")
    const r = spawnSync("python3", [CONTRACT, "check"], { cwd: out.dir, env: GIT_ENV, encoding: "utf8" })
    expect(r.status).toBe(1)
  })

  test("terms left in contract.yaml do not stop the write, which names that file to delete", () => {
    const out = put({ "contract.yaml": TERMS() })
    expect(out).toMatchObject({ code: 0, json: { created: true, delete: "contract.yaml" } })
    const r = spawnSync("python3", [CONTRACT, "check"], { cwd: out.dir, env: GIT_ENV, encoding: "utf8" })
    expect(JSON.parse(r.stdout).error).toContain("delete contract.yaml")
  })
})

describe("the setup prose and the script agree", () => {
  const AFG = path.join(path.dirname(SCRIPT), "..")
  const prose = (name: string) => (existsSync(path.join(AFG, "references", name)) ? readFileSync(path.join(AFG, "references", name), "utf8") : "")

  test("welcome sends the run to the record reference before its questions", () => {
    const welcome = prose("welcome.md")
    expect(prose("record.md")).not.toBe("")
    expect(welcome).toContain("read `references/record.md` and draft from that record")
    expect(welcome.indexOf("read `references/record.md`")).toBeLessThan(welcome.indexOf("## Questions"))
  })

  // Every `contract.py <subcommand> ...` the two references write, with the flags they pass it.
  const written = new Map<string, Set<string>>()
  for (const name of ["welcome.md", "record.md"])
    for (const m of prose(name).matchAll(/`contract\.py ([a-z]+)([^`]*)`/g)) {
      const flags = written.get(m[1]!) ?? new Set<string>()
      for (const f of m[2]!.match(/--[a-z-]+/g) ?? []) flags.add(f)
      written.set(m[1]!, flags)
    }
  test.each([...written].map(([sub, flags]) => [sub, [...flags]] as [string, string[]]))("contract.py %s takes what the prose passes it", (sub, flags) => {
    const r = spawnSync("python3", [CONTRACT, sub, "--help"], { env: GIT_ENV, encoding: "utf8" })
    expect(r.status).toBe(0)
    for (const f of flags) expect(r.stdout).toMatch(new RegExp(`${f}(?![a-z-])`))
  })

  test("the contract template the prose shows is one the script calls sound", () => {
    const template = prose("welcome.md").match(/```yaml\n(welcome:\n[\s\S]*?)```/)?.[1] ?? ""
    expect(checked({ "compound.yaml": template.replaceAll("<login>", ME) })).toMatchObject({ code: 0, sound: true, work: { bugs: {} } })
  })

  test("the prose names the receipts subcommand", () => {
    expect([...written.keys()]).toContain("receipts")
  })
})
