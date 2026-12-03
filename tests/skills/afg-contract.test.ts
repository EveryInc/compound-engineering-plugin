import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { readFileSync, symlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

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

const world = (terms: string | null, policy = HANDS_OFF) => {
  const w = new World(policy + "autonomous_motions: [bugs, stack, climb]\n")
  if (terms !== null) {
    w.write("contract.yaml", terms)
    w.commit("contract")
    w.git(w.repo, "push", "-q", "origin", "main")
  }
  return w
}
const check = (text: string) => {
  const w = new World()
  w.write("contract.yaml", text)
  const r = spawnSync("python3", [CONTRACT, "check"], { cwd: w.repo, encoding: "utf8" })
  return JSON.parse(r.stdout)
}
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
  test("a contract of another sort that mentions numbers is not one", () => {
    expect(world("name: x\nchain:\n  contract: 5\n").run(["policy"]).json).toMatchObject({ active: true, contract: null })
    expect(world('{"openapi": "3"}\n').run(["policy"]).json).toMatchObject({ active: true, contract: null })
  })

  test("a file of this name about something else is not a contract", () => {
    expect(world("openapi: 3\npaths: {}\n").run(["policy"]).json).toMatchObject({ active: true, contract: null })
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
    ["a key twice", TERMS() + "owner: other\n", "twice"],
    ["what a parser of real YAML would unescape", TERMS().replace("p95 under 50 ms", '"a \\"b\\" c"'), "quotes"],
    ["a command that is a list", TERMS().replace("page_load: p95 under 50 ms", 'bench: { run: [true, "&&", exit 1] }'), "run"],
    ["a list in a list", TERMS() + "start_here:\n  - - x\n", "one item"],
    ["a setting nothing enforces", TERMS() + "never_auto_merge: [docs]\n", "unknown"],
    ["an anchor", TERMS().replace("owner: " + ME, "owner: &a x"), "&"],
  ])("refuses %s", (_n, text, says) => {
    const out = check(text)
    expect(out.sound).toBe(false)
    expect(out.error).toContain(says)
  })

  test.each([
    ["a byte order mark", "\ufeff" + TERMS("human looks, 3 days")],
    ["quoted", TERMS("human looks, 3 days").replace("contract: 1", '"contract": 1')],
    ["a space before the colon", TERMS("human looks, 3 days").replace("contract: 1", "contract : 1")],
    ["the value on the next line", TERMS("human looks, 3 days").replace("contract: 1", "contract:\n  1")],
    ["no version", TERMS("human looks, 3 days").replace("contract: 1\n", "")],
    ["one flow map", `{contract: 1, owner: ${ME}, late_answers_go_to: x, work: {speed: {must: {tests: pass}, open_to: {team: "human looks, 3 days"}}}}\n`],
    ["old line ends", TERMS("human looks, 3 days").replaceAll("\n", "\r")],
    ["wide characters", TERMS("human looks, 3 days").split("").join("\0")],
    ["indented", TERMS("human looks, 3 days").split("\n").map((l) => l && "  " + l).join("\n")],
  ])("what could be meant as a contract is never taken for none: %s", (_n, text) => {
    const p = world(text).run(["policy"]).json
    expect(p.active === false ? p.reason : p.kinds.speed.team.then).toMatch(/contract-malformed|human/)
  })

  test("a link in its place is refused", () => {
    const w = world(null)
    w.write("other.yaml", TERMS())
    symlinkSync("other.yaml", path.join(w.repo, "contract.yaml"))
    w.commit("link")
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.run(["policy"]).json.reason).toBe("contract-malformed")
  })

  test("a contract that cannot be read stops the repository", () => {
    expect(world(TERMS().replace("contract: 1", "contract: 2")).run(["policy"]).json).toMatchObject({ active: false, reason: "contract-malformed" })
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

  test("a kind that is open only to others does not start", () => {
    const w = world(TERMS().replace("      team: auto-merge\n", "")).begin()
    expect(w.run(["policy"]).json.kinds.speed.team).toBeNull()
    expect(job(w, "climb", "--kind", "bugs").json.reasons).toEqual(["not-listed"])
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

  test("without a contract nothing changes", () => {
    expect(job(world(null).begin(), "climb", ...DECIDED).json.job).toBeString()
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
    const park = () => w.run(["park", "--token", w.token, "--item", "pr:7", "--updated", "2026-01-01T00:00:00Z", "--why", "a person looks", "--recommend", "merge", "--needs", "authority", "--tried", "x"])
    expect(park().json.parked).toBe("pr:7")
    const due = () => w.run(["page", "--pr", "7"]).json.due
    const first = due()
    expect(Math.round((Date.parse(first) - Date.now()) / 86_400_000)).toBe(3)
    // Parking it again does not move what was promised.
    park()
    expect(due()).toBe(first)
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

  test("a change cannot rewrite the contract that judges it", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "contract.yaml": TERMS().replace("human looks, 2 days", "human looks, 9 days") })
    expect(w.gate()).toMatchObject({ reasons: expect.arrayContaining(["hard-limit"]) })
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
    w.write("contract.yaml", TERMS().split("  speed:")[0]!)
    w.commit("no more speed", ["contract.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(w.gate().reasons).toContain("not-listed")
  })

  test("a command under must runs with the checks, and changing it voids the test", () => {
    const run = (cmd: string) => TERMS().replace("page_load: p95 under 50 ms", `bench: { run: ${cmd} }`)
    const w = world(run("test -d .")).begin()
    confirm(w, own(w, 7, "climb", "--kind", "speed"), "speed")
    expect(w.gate().allowed).toBe(true)
    w.write("contract.yaml", run("false"))
    w.commit("stricter", ["contract.yaml"])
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
    expect(new Set(out.waiting_for)).toEqual(new Set(["rule-unjudged"]))
    expect(readFileSync(out.page, "utf8")).toContain("Still missing before it can land")
    const text = readFileSync(out.page, "utf8")
    for (const part of ["1 file, 1 added, 1 removed", "app.rb", "Independent review", "clean", "git revert"]) expect(text).toContain(part)
    expect(w.writes()).toEqual([])
  })

  test("escapes what others wrote, and takes only pictures", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "app.rb": "x\n" }, undefined, { title: "<script>alert(1)</script>" })
    const text = readFileSync(w.run(["page", "--pr", "7"]).json.page, "utf8")
    expect(text).not.toContain("<script>alert")
    expect(w.run(["page", "--pr", "7", "--shot", "before=/etc/passwd"]).json.reasons).toEqual(["shot-invalid"])
  })

  test("does not call a data change undoable", () => {
    const w = world(TERMS()).begin()
    w.pr(7, { "db/migrate/1_x.rb": "remove_column :a, :b\n" })
    expect(w.run(["page", "--pr", "7"]).json.undo).toContain("does not undo it")
  })
})

describe("promises", () => {
  const count = (prs: unknown[]) => {
    const r = spawnSync("python3", ["-c", `
import sys, json; sys.path.insert(0, ${JSON.stringify(path.dirname(CONTRACT))}); sys.dont_write_bytecode = True
import contract; from datetime import datetime, timezone
c = contract.read(sys.argv[1]); g, b = contract.kept(c, json.loads(sys.argv[2]), datetime(2026, 1, 20, tzinfo=timezone.utc))
print(json.dumps([g, b, contract.promise_badge(g, b)[1]]))`, TERMS(), JSON.stringify(prs)], { encoding: "utf8" })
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

  test("a repair may start when the saved checks fail here although hosted checks are green", () => {
    const w = new World(HANDS_OFF.replace("run: true", "run: test -f absent")).begin()
    expect(job(w, "main-red").json.reasons).toEqual(["main-not-red"])
    expect(w.run(["check", "--saved"]).code).toBe(3)
    expect(w.run(["check", "--saved", "--token", w.token]).json.ok).toBe(false)
    expect(job(w, "main-red").json.job).toBeString()
    const ok = new World().begin()
    expect(ok.run(["check", "--saved", "--token", ok.token]).json.ok).toBe(true)
    expect(job(ok, "main-red").json.reasons).toEqual(["main-not-red"])
  })

  test("what was looked at on this tip is remembered until it moves", () => {
    const w = new World().begin()
    w.run(["looked", "--token", w.token, "--motion", "climb", "--what", "all of app"])
    expect(w.run(["observe"]).json.looked.climb.what).toBe("all of app")
    w.write("app.rb", "new\n")
    w.commit("moved", ["app.rb"])
    w.git(w.repo, "push", "-q", "origin", "main")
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
