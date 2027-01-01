import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

describe("policy", () => {
  test("no profile observes and denies landing and closing (AE5)", () => {
    const w = new World(null)
    const head = w.pr(7, { "app.rb": "two\n" })
    expect(w.run(["observe"]).json.main).toBe("green")
    expect(w.run(["begin"]).json).toMatchObject({ token: null, mode: "report-only", reason: "no-profile" })
    expect(w.land(7, head).json.reasons).toEqual(["no-profile"])
    w.w.issues["1"] = { number: 1, user: { login: ME }, state: "open" }
    w.save()
    const close = w.run(["close", "--token", "x", "--kind", "issue", "--number", "1", "--as", "fixed", "--evidence", "pr:7", "--comment", "x".repeat(30)])
    expect(close.json.reasons).toEqual(["no-profile"])
    expect(w.writes()).toEqual([])
  })

  test("World disables background git maintenance before first commit and push, and on replay", () => {
    const expected = {
      "maintenance.auto": "false",
      "maintenance.autodetach": "false",
      "gc.auto": "0",
      "gc.autodetach": "false",
      "receive.autogc": "false",
    }
    const readConfig = (run: (cwd: string, ...args: string[]) => string, dir: string) => {
      const entries: Record<string, { origin: string; value: string }> = {}
      for (const line of run(dir, "config", "--list", "--show-origin").split("\n")) {
        const tab = line.indexOf("\t")
        if (tab < 0) continue
        const eq = line.indexOf("=", tab + 1)
        if (eq < 0) continue
        const key = line.slice(tab + 1, eq)
        if (key in expected) entries[key] = { origin: line.slice(0, tab), value: line.slice(eq + 1) }
      }
      return entries
    }
    const expectFixtureConfig = (entries: Record<string, { origin: string; value: string }>, root: string) => {
      const configPath = path.join(root, "home", ".gitconfig")
      expect(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, v.value]))).toEqual(expected)
      for (const { origin } of Object.values(entries)) {
        expect(origin.startsWith("file:")).toBe(true)
        expect(path.resolve(origin.slice("file:".length))).toBe(configPath)
      }
    }

    const seen: { phase: string; repo: ReturnType<typeof readConfig>; origin?: ReturnType<typeof readConfig> }[] = []
    class ProbedWorld extends World {
      override git(cwd: string, ...args: string[]) {
        if (args[0] === "commit") {
          seen.push({ phase: "commit", repo: readConfig((d, ...a) => super.git(d, ...a), cwd) })
        } else if (args[0] === "push") {
          seen.push({
            phase: "push",
            repo: readConfig((d, ...a) => super.git(d, ...a), cwd),
            origin: readConfig((d, ...a) => super.git(d, ...a), path.join(this.root, "origin.git")),
          })
        }
        return super.git(cwd, ...args)
      }
    }

    const marker = `# git-maintenance-probe-${randomUUID()}\n`
    const cold = new ProbedWorld(null, marker)
    expect(seen.map((s) => s.phase)).toEqual(["commit", "push"])
    expectFixtureConfig(seen[0]!.repo, cold.root)
    expectFixtureConfig(seen[1]!.repo, cold.root)
    expectFixtureConfig(seen[1]!.origin!, cold.root)

    const replayed = new ProbedWorld(null, marker)
    expect(seen).toHaveLength(2)
    expect(replayed.root).not.toBe(cold.root)
    expect(replayed.env.HOME).toBe(path.join(replayed.root, "home"))
    expect(replayed.env.GIT_CONFIG_GLOBAL).toBe(path.join(replayed.root, "home", ".gitconfig"))
    expectFixtureConfig(readConfig((d, ...a) => replayed.git(d, ...a), replayed.repo), replayed.root)
    expectFixtureConfig(readConfig((d, ...a) => replayed.git(d, ...a), path.join(replayed.root, "origin.git")), replayed.root)
  })

  test.each([
    ["unknown key", "autonomous_profile: balanced\nautonomous_yolo: true\n"],
    ["bad profile", "autonomous_profile: yolo\n"],
    ["bad override", "autonomous_profile: balanced\nautonomous_overrides:\n  - { motion: stack, max: direct }\n"],
    ["duplicate", "autonomous_profile: cautious\nautonomous_profile: hands-off\n"],
    ["no profile", "autonomous_trusted_authors: [a]\n"],
    ["CI ignored on the PR route", "autonomous_profile: balanced\nautonomous_ci: ignored\n"],
    ["direct with a rebase", "autonomous_profile: balanced\nautonomous_landing: direct\nautonomous_merge_method: rebase\n"],
    ["paths it cannot match", "autonomous_profile: balanced\nautonomous_checks:\n  - { run: x, paths: \"*.{ts}\" }\n"],
    ["check without a command", "autonomous_profile: balanced\nautonomous_checks:\n  - { paths: x }\n"],
    ["bad number", "autonomous_profile: balanced\nautonomous_jobs_per_hour: lots\n"],
  ])("malformed policy denies: %s", (_n, text) => {
    expect(new World(text).run(["policy"]).json).toMatchObject({ active: false, reason: "policy-malformed" })
  })

  test("a local file is the whole policy only when the repository declares none", () => {
    const w = new World(null, "autonomous_profile: hands-off # mine\nautonomous_rules:\n  - \"Ask me: billing\"\n")
    expect(w.run(["policy"]).json).toMatchObject({ active: true, source: "config.local.yaml", levels: { bugs: "merge" } })
    expect(w.run(["policy"]).json.rules[0].text).toBe("Ask me: billing")
  })

  test("a local file can only tighten a repository policy", () => {
    const w = new World(
      "autonomous_profile: balanced\nautonomous_trusted_authors: [a, b]\nautonomous_jobs_per_hour: 3\n",
      "autonomous_profile: hands-off\nautonomous_trusted_authors: [b, evil]\nautonomous_jobs_per_hour: 99\n",
    )
    const p = w.run(["policy"]).json
    expect(p).toMatchObject({ autonomous_profile: "balanced", autonomous_trusted_authors: ["b"], autonomous_jobs_per_hour: 3 })
    const t = new World("autonomous_profile: balanced\nautonomous_checks:\n  - { run: make }\n", "autonomous_checks:\n  - { run: true }\n")
    expect(t.run(["policy"]).json).toEqual({
      active: false,
      reason: "policy-malformed",
      detail: "config.local.yaml cannot replace the repository's autonomous_checks",
    })
    const l = new World("autonomous_profile: balanced\n", "autonomous_landing: direct\n")
    expect(l.run(["policy"]).json).toEqual({
      active: false,
      reason: "policy-malformed",
      detail: "config.local.yaml cannot replace the repository's autonomous_landing",
    })
  })

  test("reports all conflicting local fixed settings in FIXED order without values or commands", () => {
    const w = new World(
      [
        "autonomous_profile: balanced",
        "autonomous_landing: direct",
        "autonomous_ci: required",
        "autonomous_merge_method: squash",
        "autonomous_checks:",
        "  - { run: make team-secret-check }",
        "autonomous_ignored_checks: [team-lint]",
        "autonomous_jobs_per_hour: 5",
        "",
      ].join("\n"),
      [
        "autonomous_profile: cautious",
        "autonomous_jobs_per_hour: 2",
        "autonomous_target_branch: staging",
        "autonomous_ignored_checks: [local-lint]",
        "autonomous_checks:",
        "  - { run: echo local-secret-cmd }",
        "autonomous_merge_method: squash",
        "autonomous_ci: if-running",
        "autonomous_landing: pull-request",
        "",
      ].join("\n"),
    )
    const expected = {
      active: false,
      reason: "policy-malformed",
      detail: "config.local.yaml cannot replace the repository's autonomous_landing, autonomous_ci, autonomous_checks, autonomous_ignored_checks, autonomous_target_branch",
    }
    const policy = w.run(["policy"]).json
    expect(policy).toEqual(expected)
    expect(w.run(["begin"]).json).toEqual({
      token: null,
      mode: "report-only",
      reason: "policy-malformed",
      detail: expected.detail,
    })
  })

  test("the strictest matching override wins", () => {
    const w = new World("autonomous_profile: hands-off\nautonomous_overrides:\n  - { motion: bugs, max: babysit }\n  - motion: bugs\n    max: pr\n")
    expect(w.run(["policy"]).json.levels).toMatchObject({ bugs: "pr", stack: "merge" })
  })

  test("a PR cannot change the policy that judges it", () => {
    const w = new World("autonomous_profile: cautious\nautonomous_checks:\n  - { run: true }\nautonomous_trusted_authors: [dependabot[bot]]\n")
    w.pr(7, { ".compound-engineering/config.yaml": "autonomous_profile: hands-off\n" })
    expect(w.gate().reasons).toEqual(expect.arrayContaining(["hard-limit", "level-pr"]))
  })
})

describe("lease and caps", () => {
  test.each(["lease", "ledger", "partial ledger"])("a failed %s write records no start and permits a retry", (failedWrite) => {
    const w = new World()
    w.begin()
    w.run(["end", "--token", w.token])
    const dir = path.join(w.repo, ".context/compound-engineering/afg")
    const ledger = path.join(dir, "ledger.jsonl")
    const previous = readFileSync(ledger, "utf8").trimEnd()
    writeFileSync(ledger, previous)
    const probe = `
import errno, os, sys
from unittest.mock import patch
sys.path.insert(0, os.path.dirname(sys.argv[1]))
import autonomous
failed = sys.argv[2]
error = OSError(errno.ENOSPC, "simulated full disk")
operation = {"lease": "os.fsync", "ledger": "autonomous.append", "partial ledger": "os.write"}[failed]
real_write = os.write
def partial_write(fd, data):
    if data.startswith(b"\\n{"):
        return real_write(fd, data[:13])
    raise error
sys.argv = [sys.argv[1], "begin"]
with patch(operation, side_effect=partial_write if failed == "partial ledger" else error):
    autonomous.main()
`
    const result = spawnSync("python3", ["-B", "-c", probe, SCRIPT, failedWrite], { cwd: w.repo, env: w.env, encoding: "utf8" })
    expect(result.stderr + result.stdout).toContain("simulated full disk")
    expect(readFileSync(ledger, "utf8")).toBe(previous)
    expect(readdirSync(dir).filter((name) => name.startsWith("tmp"))).toEqual([])
    expect(w.run(["begin"]).json.mode).toBe("act")
  })

  test("a second run is locked out and an old token is refused after takeover", () => {
    const w = new World().begin()
    const refused = w.run(["begin"])
    expect(refused.json.reasons).toEqual(["locked"])
    // A locked-out run can name the holder, and is not handed what would let it act as that run.
    expect(refused.json.holder.worktree).toBe(w.git(w.repo, "rev-parse", "--show-toplevel"))
    expect(Date.parse(refused.json.expires) - Date.parse(refused.json.last_renewed)).toBe(3 * 3600_000)
    w.run(["heartbeat", "--token", w.token])
    expect(w.run(["begin"]).json.holder).toEqual(refused.json.holder)
    for (const r of [refused, w.run(["digest"])]) expect(JSON.stringify(r.json)).not.toContain(w.token)
    const state = path.join(w.repo, ".context/compound-engineering/afg/state.json")
    writeFileSync(state, JSON.stringify({ token: w.token, at: "2020-01-01T00:00:00Z" }))
    expect(w.run(["heartbeat", "--token", w.token]).code).toBe(3)
    expect(w.run(["begin"]).json.reclaimed).toBe(true)
    expect(w.run(["heartbeat", "--token", w.token]).json.error).toContain("lease-lost")
    // Forgetting the token is not losing the lease.
    expect(w.run(["heartbeat"]).json.error).toContain("token-missing")
  })

  // Each form is refused while it is parsed, before anything else is read.
  test.each([
    ["an option the command lacks", "autonomous.py", (t) => ["gate", "--token", t, "--pr", "7"]],
    ["joined to that option", "autonomous.py", (t) => ["gate", `--token=${t}`, "--pr", "7"]],
    ["an abbreviation", "autonomous.py", (t) => ["gate", "--tok", t, "--pr", "7"]],
    ["a joined abbreviation", "autonomous.py", (t) => ["policy", `--tok=${t}`]],
    ["an ambiguous abbreviation", "autonomous.py", (t) => ["room", `--t=${t}`]],
    ["run into the option", "autonomous.py", (t) => ["gate", "--pr", "7", `--token${t}`]],
    ["run into other text", "autonomous.py", (t) => ["gate", "--pr", "7", `abc${t}`]],
    ["in the place of the command", "autonomous.py", (t) => ["--token", t, "gate", "--pr", "7"]],
    ["a stray value", "autonomous.py", (t) => ["heartbeat", "--token", "x", t]],
    ["a number", "autonomous.py", (t) => ["gate", "--pr", t]],
    ["a choice", "autonomous.py", (t) => ["job", "--motion", t, "--what", "x"]],
    ["a flag's value", "autonomous.py", (t) => ["end", `--help=${t}`]],
    ["an upstream command", "autonomous.py", (t) => ["judge", "--job", "j", "--number", t]],
    ["the board", "board.py", (t) => ["--token", t]],
  ] as [string, string, (t: string) => string[]][])("a usage error never prints the token: %s", (_n, script, form) => {
    const at = path.join(path.dirname(SCRIPT), script)
    const usage = (t: string) => {
      const r = spawnSync("python3", [at, ...form(t)], { cwd: path.dirname(SCRIPT), env: { PATH: process.env.PATH }, encoding: "utf8" })
      return { code: r.status, out: r.stdout, err: r.stderr }
    }
    const shown = usage("<token>")
    expect(shown).toMatchObject({ code: 2, out: "" })
    expect(shown.err).toContain("<token>")
    // The same message and exit code, with the value gone and, where text runs into it, the hex beside it.
    expect(usage("0123456789abcdef")).toEqual({ ...shown, err: shown.err.replace("abc<token>", "<token>") })
  })

  test("a usage error still prints a whole commit hash", () => {
    const r = spawnSync("python3", [SCRIPT, "gate", "--pr", "7", "--sha", "a".repeat(40)], { env: { PATH: process.env.PATH }, encoding: "utf8" })
    expect(r.stderr).toContain("a".repeat(40))
  })

  test("an error about a value does not print a token given as that value", () => {
    const w = new World().begin()
    const r = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--origin", w.token])
    expect(r).toMatchObject({ code: 3, json: { allowed: false, reasons: ["unreadable"] } })
    expect(r.json.error === "Failure: origin must be internal, external, issue:N, pr:N or idea:SLUG, not '<token>'").toBe(true)
  })

  test("the ledger keeps a hash of the token, and a run already recorded with a plain one changes nothing", () => {
    const w = new World().begin()
    const ledger = path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const run = JSON.parse(readFileSync(ledger, "utf8"))
    expect(run).toEqual({ event: "run", at: run.at, token_hash: createHash("sha256").update(w.token).digest("hex").slice(0, 12), reclaimed: false, under_allowance: false })
    // The hash is not the token.
    expect(w.run(["heartbeat", "--token", run.token_hash]).json.error).toContain("lease-lost")
    const old = "0123456789abcdef"
    appendFileSync(ledger, JSON.stringify({ event: "run", at: run.at, token: old, reclaimed: true, under_allowance: true }) + "\n")
    expect(w.run(["heartbeat", "--token", old]).json.error).toContain("lease-lost")
    const d = w.run(["digest", "--full"]).json
    expect(d.run).toEqual([{ at: run.at, reclaimed: false, under_allowance: false }, { at: run.at, reclaimed: true, under_allowance: true }])
    // What the older row says about its allowance still decides.
    expect(w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json.reasons).toEqual(["allowance-missing"])
    expect(w.run(["end", "--token", w.token]).json).toEqual({ ended: true })
    expect(w.run(["begin"]).json.mode).toBe("act")
  })

  test("corrupt state denies rather than starting a second run", () => {
    const w = new World().begin()
    writeFileSync(path.join(w.repo, ".context/compound-engineering/afg/state.json"), "{")
    expect(w.run(["begin"]).json.reasons).toEqual(["state-corrupt"])
  })

  test.each([
    ["fields this version does not write", { seen: null, rows: "r", left: [] }],
  ])("a state file with %s and no token starts a run", (_n, state) => {
    const w = new World().begin()
    w.run(["end", "--token", w.token])
    writeFileSync(path.join(w.repo, ".context/compound-engineering/afg/state.json"), JSON.stringify(state))
    const next = w.run(["begin"]).json
    expect(next.token).toBeTruthy()
    expect(w.run(["end", "--token", next.token]).json).toEqual({ ended: true })
  })

  test("without an hourly cap a run keeps taking jobs, two at a time", () => {
    const w = new World().begin()
    const job = () => w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"]).json
    for (let i = 0; i < 4; i++) {
      const id = job().job
      expect(id).toBeTruthy()
      w.run(["job-end", "--token", w.token, "--job", id, "--why", "done"])
    }
    job()
    job()
    expect(job()).toMatchObject({ reasons: ["jobs-at-once"], going: [{ what: "x" }, { what: "x" }] })
    expect(w.run(["policy"]).json.jobs_left).toBeNull()
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    const repair = () => w.run(["job", "--token", w.token, "--motion", "main-red", "--what", "x"]).json
    expect(repair().job).toBeTruthy()
    expect(repair().reasons).toEqual(["jobs-at-once"])
  })

  test("a local file can add an hourly cap", () => {
    const w = new World(HANDS_OFF, "autonomous_jobs_per_hour: 1\n").begin()
    const job = () => w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"])
    expect(job().code).toBe(0)
    expect(job().json.reasons).toEqual(["hourly-cap"])
  })

  test("the open PR cap still allows one red-main repair", () => {
    const w = new World(HANDS_OFF + "autonomous_open_pr_cap: 1\nautonomous_jobs_per_hour: 9\n").begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json.job
    w.pr(7, { "app.rb": "two\n" }, { login: ME })
    w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", w.w.prs[7].headRefOid])
    const next = (m: string) => w.run(["job", "--token", w.token, "--motion", m, "--what", "x", "--opens-pr"])
    expect(next("stack").json.reasons).toEqual(["open-pr-cap"])
    expect(next("main-red").json.reasons).toEqual(["main-not-red"])
    w.fail(w.git(w.repo, "rev-parse", "origin/main"))
    expect(next("main-red").code).toBe(0)
  })

  test("a PR that waits for a person leaves its place to other work, up to as many again", () => {
    const w = new World(HANDS_OFF + "autonomous_open_pr_cap: 1\nautonomous_jobs_per_hour: 9\n").begin()
    const job = () => w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json
    const open = (n: number, id: string) => {
      w.pr(n, { [`app${n}.rb`]: "two\n" }, { login: ME })
      w.run(["adopt", "--token", w.token, "--job", id, "--pr", `${n}`, "--head", w.w.prs[n].headRefOid])
      w.w.issues[`${n}`] = { number: n, updated_at: "2026-01-01T00:00:00Z" }
      w.save()
    }
    const park = (n: number, needs: string) =>
      w.run(["park", "--token", w.token, "--item", `pr:${n}`, "--updated", "2026-01-01T00:00:00Z", "--why", "x", "--recommend", "y", "--needs", needs, "--tried", "z"])
    open(7, job().job)
    expect(job().reasons).toEqual(["open-pr-cap"])
    park(7, "later")
    expect(job().reasons).toEqual(["open-pr-cap"])
    park(7, "fact")
    open(8, job().job)
    park(8, "fact")
    expect(job().reasons).toEqual(["open-pr-cap"])
  })

  describe("an outside allowance", () => {
    const soon = () => new Date(Date.now() + 3_600_000).toISOString()
    const world = (allowance?: unknown) => {
      const w = new World(HANDS_OFF + "autonomous_jobs_per_hour: 9\n").begin()
      if (allowance !== undefined) give(w, allowance)
      return w
    }
    const give = (w: World, a: unknown) =>
      writeFileSync(path.join(w.repo, ".context/compound-engineering/afg/allowance.json"), typeof a === "string" ? a : JSON.stringify(a))
    const job = (w: World) => w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x"])

    test("is not needed, and policy says this version enforces one", () => {
      const w = world()
      expect(job(w).code).toBe(0)
      expect(w.run(["policy"]).json.allowance).toEqual({ enforced: true, state: "none" })
    })

    const ledger = (w: World) => path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl")
    const again = (w: World) => {
      w.run(["end", "--token", w.token])
      return w.begin()
    }

    test("work outlives the run that started it, until it is too old to be going", () => {
      const w = world({ version: 1, jobs: 1, expires_at: soon() })
      const first = job(w).json.job
      const denied = job(again(w)).json
      expect(denied.reasons).toEqual(["allowance-spent"])
      expect(denied.going).toMatchObject([{ job: first, what: "x" }])
      expect(denied.allowance.file).toEndWith("afg/allowance.json")
      writeFileSync(ledger(w), readFileSync(ledger(w), "utf8").replaceAll(/"at": "[^"]+"(?=, "event": "job")/g, '"at": "2020-01-01T00:00:00Z"'))
      expect(job(w).code).toBe(0)
    })

    test("a worker on work in flight takes a place too", () => {
      const w = world({ version: 1, jobs: 1, expires_at: soon() })
      const worker = w.run(["worker", "--token", w.token, "--what", "fix pr 7"]).json.worker
      expect(job(w).json.reasons).toEqual(["allowance-spent"])
      expect(w.run(["worker", "--token", w.token, "--what", "another"]).json.reasons).toEqual(["allowance-spent"])
      w.run(["worker-end", "--token", w.token, "--worker", worker])
      expect(job(w).code).toBe(0)
    })

    test("that disappears mid-run stops the run it bounded, and not the next", () => {
      const w = world()
      give(w, { version: 1, jobs: 5, expires_at: soon() })
      again(w)
      rmSync(path.join(w.repo, ".context/compound-engineering/afg/allowance.json"))
      expect(job(w).json.reasons).toEqual(["allowance-missing"])
      expect(job(again(w)).code).toBe(0)
    })

    test("a pipe or a folder in its place starts nothing and hangs nothing", () => {
      for (const make of ["mkfifo", "mkdir"]) {
        const w = world()
        spawnSync(make, [path.join(w.repo, ".context/compound-engineering/afg/allowance.json")])
        expect(job(w).json.reasons).toEqual(["allowance-unreadable"])
      }
    })

    test.each([
      ["expired", { version: 1, jobs: 3, expires_at: "2020-01-01T00:00:00Z" }, "allowance-expired"],
      ["zero", { version: 1, jobs: 0, expires_at: "2999-01-01T00:00:00Z" }, "allowance-spent"],
      ["not JSON", "{", "allowance-unreadable"],
      ["another version", { version: 2, jobs: 3, expires_at: "2999-01-01T00:00:00Z" }, "allowance-unreadable"],
      ["no expiry", { version: 1, jobs: 3 }, "allowance-unreadable"],
      ["a naive time", { version: 1, jobs: 3, expires_at: "2999-01-01T00:00:00" }, "allowance-unreadable"],
      ["a negative count", { version: 1, jobs: -1, expires_at: "2999-01-01T00:00:00Z" }, "allowance-unreadable"],
      ["true as a count", { version: 1, jobs: true, expires_at: "2999-01-01T00:00:00Z" }, "allowance-unreadable"],
      ["a list", [], "allowance-unreadable"],
      ["true as a version", { version: true, jobs: 3, expires_at: "2999-01-01T00:00:00Z" }, "allowance-unreadable"],
      ["deeply nested", "[".repeat(4000), "allowance-unreadable"],
    ])("that is %s starts nothing", (_name, given, reason) => {
      expect(job(world(given)).json.reasons).toEqual([reason])
    })

    test("that expires mid-run stops new jobs and lets the run finish", () => {
      const w = world({ version: 1, jobs: 2, expires_at: soon() })
      const going = job(w).json.job
      give(w, { version: 1, jobs: 2, expires_at: "2020-01-01T00:00:00Z" })
      expect(job(w).json.reasons).toEqual(["allowance-expired"])
      expect(w.run(["job-end", "--token", w.token, "--job", going, "--why", "done"]).code).toBe(0)
      expect(w.run(["end", "--token", w.token]).code).toBe(0)
    })
  })
})

describe("dry-run CLI help", () => {
  test("top-level --help does not promise blanket no-write --dry-run and notes subcommand availability and bookkeeping", () => {
    const r = spawnSync("python3", [SCRIPT, "--help"], { env: { PATH: process.env.PATH }, encoding: "utf8" })
    expect(r.status).toBe(0)
    expect(r.stdout).not.toMatch(/writes nothing/i)
    expect(r.stdout).toMatch(/--dry-run[\s\S]*subcommand[^\n]*--help/i)
    expect(r.stdout).toMatch(/bookkeeping[\s\S]*clean --dry-run/i)
  })

  test("job rejects --dry-run with usage exit 2", () => {
    const r = spawnSync("python3", [SCRIPT, "job", "--motion", "stack", "--what", "x", "--dry-run"], {
      env: { PATH: process.env.PATH },
      encoding: "utf8",
    })
    expect(r.status).toBe(2)
    expect(r.stderr).toContain("unrecognized arguments: --dry-run")
  })

  test("clean --dry-run removes nothing but renews the lease and records worktrees", () => {
    const w = new World().begin()
    const store = path.join(w.repo, ".context/compound-engineering/afg")
    const stateFile = path.join(store, "state.json")
    const worktreesFile = path.join(store, "worktrees.txt")
    const earlier = new Date(Date.now() - 600_000).toISOString().replace(/\.\d+Z/, "Z")
    const state = JSON.parse(readFileSync(stateFile, "utf8"))
    writeFileSync(stateFile, JSON.stringify({ ...state, at: earlier }))

    const tree = path.join(w.root, "extra")
    w.git(w.repo, "worktree", "add", "-q", "-b", "extra", tree, "origin/main")
    expect(existsSync(worktreesFile)).toBe(false)

    const preview = w.run(["clean", "--token", w.token, "--dry-run"])
    expect(preview.code).toBe(0)
    expect(preview.json.removed).toEqual([])
    expect(existsSync(tree)).toBe(true)

    const after = JSON.parse(readFileSync(stateFile, "utf8"))
    expect(after.at).not.toBe(earlier)
    expect(Date.parse(after.at)).toBeGreaterThan(Date.parse(earlier))
    expect(readFileSync(worktreesFile, "utf8").trim().split("\n")).toContain(tree)
  })
})
