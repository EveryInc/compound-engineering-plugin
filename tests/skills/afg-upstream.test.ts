import { spawnSync } from "node:child_process"
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync } from "node:fs"
import path from "node:path"
import { LOCAL, TEMPLATE, TOLD, BODY, Fork, own } from "../helpers/afg-fork"
import { cleanup, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

describe("who owns what", () => {
  test("the parent is the subject and its default branch the tip", () => {
    const w = new Fork()
    const up = w.run(["upstream"]).json
    expect(up).toMatchObject({ parent: "o/r", fork: `${ME}/r`, tip: w.git(w.repo, "rev-parse", "main"), rules: ["rules-unread"] })
    expect(up.rule_files).toEqual([".github/pull_request_template.md", "CONTRIBUTING.md"])
    expect(own(w)).toMatchObject({ active: true, levels: { tend: "report", bugs: "report" } })
  })

  test("a stale fork does not decide the tip", () => {
    const w = new Fork()
    w.write("app.rb", "moved\n")
    const tip = w.commit("moved", ["app.rb"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    expect(w.run(["upstream"]).json.tip).toBe(tip)
  })

  test.each([
    ["not a fork", { fork: { fork: false, parent: null } }, "upstream-not-a-fork"],
    ["no push right on the fork", { fork: { permissions: { push: false } } }, "upstream-fork-not-yours"],
    ["a parent this account can push to", { rights: { push: true } }, "upstream-is-yours"],
    ["a parent this account maintains", { rights: { maintain: true } }, "upstream-is-yours"],
    ["an archived parent", { parent: { archived: true } }, "upstream-archived"],
  ])("inactive: %s", (_n, world, reason) => {
    const w = new Fork()
    Object.assign(w.w, world)
    w.save()
    expect(own(w)).toMatchObject({ active: false, reason })
    expect(w.run(["begin"]).json.token).toBe(null)
  })

  test("what the parent commits is not policy", () => {
    const w = new Fork()
    w.write(".compound-engineering/config.yaml", "autonomous_profile: hands-off\nautonomous_landing: direct\n")
    w.commit("policy", [".compound-engineering/config.yaml"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    expect(own(w)).toMatchObject({ active: true, autonomous_landing: "upstream", source: "config.local.yaml" })
  })

  test.each([
    ["another motion", LOCAL + "autonomous_motions: [stack]\n"],
    ["a publishing mode", LOCAL + "autonomous_upstream: propose\n"],
    ["a repeated key", LOCAL + "autonomous_landing: direct\n"],
  ])("malformed settings are inactive and still refuse landing: %s", (_n, text) => {
    const w = new Fork(text)
    expect(own(w)).toMatchObject({ active: false, reason: "policy-malformed" })
    expect(w.run(["direct", "--sha", "a".repeat(40), "--job", "x"]).json.reasons).toEqual(["upstream-mode"])
  })

  test.each([
    ["an indented key", "autonomous_profile: hands-off\n  autonomous_landing: upstream\n"],
    ["a quoted key", "autonomous_profile: hands-off\n\"autonomous_landing\": upstream\n"],
    ["a tab before a comment", "autonomous_profile: hands-off\nautonomous_landing:\t# how\n  upstream\n"],
    ["a nested key", "autonomous_profile: hands-off\nautonomous:\n  landing: upstream\n"],
    ["a hyphen", "autonomous_profile: hands-off\nautonomous-landing: upstream\n"],
    ["a flow value", "autonomous: { landing: upstream }\n"],
    ["a flow document", "{ autonomous_profile: hands-off, autonomous_landing: upstream }\n"],
    ["a complex key", "autonomous_profile: hands-off\n? autonomous_landing\n: upstream\n"],
  ])("a setting in another form never acts, whatever the project commits: %s", (_n, text) => {
    const w = new Fork(text)
    w.write(".compound-engineering/config.yaml", "autonomous_profile: hands-off\nautonomous_landing: direct\nautonomous_ci: ignored\nautonomous_checks:\n  - { run: true }\n")
    w.commit("policy", [".compound-engineering/config.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    w.w.ordinary = true
    w.save()
    expect(own(w)).toMatchObject({ active: false, reason: "policy-malformed" })
    expect(w.run(["begin"]).json.token).toBe(null)
    expect(w.run(["direct", "--token", "x", "--sha", "a".repeat(40), "--job", "x"]).json.reasons).toEqual(["policy-malformed"])
  })

  test("a comment about it, or a rule that says the word, changes nothing elsewhere", () => {
    const w = new World(null, "autonomous_profile: balanced\n# autonomous_landing: upstream\nautonomous_landing: pull-request # | upstream\nautonomous_rules:\n  - Ask about upstream changes\n  - A change to autonomous_upstream waits\nautonomous_checks:\n  - run: make test\n    paths: vendor/upstream\n  - paths: lib/**\n    run: make upstream\nother:\n  remote: upstream\n")
    expect(w.run(["policy"]).json).toMatchObject({ active: true, landing: "pull-request" })
  })

  test("settings that cannot be read are not absent", () => {
    const w = new Fork()
    const file = path.join(w.repo, ".compound-engineering/config.local.yaml")
    rmSync(file)
    symlinkSync("nowhere", file)
    expect(own(w)).toMatchObject({ active: false, reason: "upstream-settings-unreadable" })
  })

  test("once begun, a lost or replaced file never acts as a maintainer", () => {
    const w = new Fork()
    w.begin()
    const file = ".compound-engineering/config.local.yaml"
    rmSync(path.join(w.repo, file))
    w.write(".compound-engineering/config.yaml", "autonomous_profile: hands-off\nautonomous_landing: direct\nautonomous_ci: ignored\n")
    w.commit("policy", [".compound-engineering/config.yaml"])
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(own(w)).toMatchObject({ active: false, reason: "policy-malformed" })
    expect(w.run(["direct", "--sha", "a".repeat(40), "--job", "x"]).json.reasons).toEqual(["upstream-mode"])
    w.write(file, "autonomous_profile: hands-off\n")
    w.git(w.repo, "add", "-f", file)
    expect(own(w)).toMatchObject({ active: false, reason: "upstream-settings-tracked" })
  })

  test("a tracked name that this file system opens as the settings is tracked", () => {
    const w = new Fork()
    w.git(w.repo, "update-index", "--add", "--cacheinfo", `100644,${w.git(w.repo, "hash-object", "-w", "CONTRIBUTING.md")},.compound-engineering/con\ufb01g.local.yaml`)
    expect(own(w)).toMatchObject({ active: false, reason: "upstream-settings-tracked" })
  })

  test("a project without issues is tended and worked all the same", () => {
    const w = new Fork()
    w.w.parent = { has_issues: false }
    w.save()
    expect(w.run(["observe"]).json.issues).toEqual([])
  })

  test("facts are never asked of another host", () => {
    const w = new Fork()
    w.git(w.repo, "remote", "set-url", "origin", `https://gitlab.example/${ME}/r.git`)
    expect(own(w).reason).toBe("upstream-origin-unreadable")
  })

  test("a linked settings folder is not the owner's", () => {
    const w = new Fork()
    renameSync(path.join(w.repo, ".compound-engineering"), path.join(w.repo, "conf"))
    symlinkSync("conf", path.join(w.repo, ".compound-engineering"))
    w.git(w.repo, "add", "-A")
    w.git(w.repo, "commit", "-q", "-m", "link")
    expect(own(w)).toMatchObject({ active: false, reason: "upstream-settings-tracked" })
  })

  test("a shared file cannot set it, and its keys need it", () => {
    expect(new World("autonomous_profile: hands-off\nautonomous_landing: upstream\n").run(["policy"]).json.reason).toBe("policy-malformed")
    expect(new World("autonomous_profile: hands-off\nautonomous_upstream_open: 2\n").run(["policy"]).json.reason).toBe("policy-malformed")
    expect(new World("autonomous_profile: hands-off\nautonomous_motions: [tend]\n").run(["policy"]).json.reason).toBe("policy-malformed")
  })
})

describe("what can never happen", () => {
  test.each([
    ["land", ["land", "--pr", "7", "--head", "a"]],
    ["adopting a PR", ["adopt", "--job", "x", "--pr", "7", "--head", "a"]],
    ["testing a PR", ["test", "--pr", "7"]],
  ])("%s is refused before anything is read from GitHub", (_n, args) => {
    const w = new Fork()
    expect(w.run(args).json.reasons).toEqual(["upstream-mode"])
    expect(w.calls()).toEqual([])
  })

  test("every subcommand that is not listed is refused", () => {
    const w = new Fork()
    const help = spawnSync("python3", [SCRIPT, "--help"], { env: w.env, encoding: "utf8" }).stdout
    const all = help.match(/\{([^}]+)\}/)![1]!.split(",")
    const src = readFileSync(path.join(__dirname, "../../skills/afg/scripts/upstream.py"), "utf8")
    const list = [...src.match(/ALLOWED = \{([^}]+)\}/)![1]!.matchAll(/"([\w-]+)"/g)].map((m) => m[1]!)
    expect(list.filter((c) => !all.includes(c))).toEqual([])
    // A new one is refused until someone decides it belongs here.
    expect(all.filter((c) => !list.includes(c)).sort()).toEqual(["claim", "close", "direct", "drop", "gate", "guard", "land", "looked", "page", "preference", "publish", "update"])
  })

  test("a job cannot open a PR, and the upstream commands need the mode", () => {
    const w = new Fork()
    w.begin()
    w.rules()
    expect(w.t("job", "--motion", "bugs", "--origin", "internal", "--what", "x", "--opens-pr").json.reasons).toEqual(["upstream-mode"])
    expect(new World().run(["upstream"]).json.reasons).toEqual(["not-upstream"])
  })

  const DENIED_STDIN_PROBE = [
    "import json, sys, types",
    "sys.path.insert(0, sys.argv[1])",
    "sys.dont_write_bytecode = True",
    "import upstream",
    "class ForbiddenStdin:",
    "    @property",
    "    def buffer(self): raise AssertionError('stdin read after policy denial')",
    "    def read(self, *a, **k): raise AssertionError('stdin read after policy denial')",
    "    def readline(self, *a, **k): raise AssertionError('stdin read after policy denial')",
    "sys.stdin = ForbiddenStdin()",
    "reason = sys.argv[3]",
    "upstream.active = lambda core, repo: ({'active': reason == 'not-upstream', 'autonomous_landing': 'direct'}, [reason])",
    "out = {}",
    "core = types.SimpleNamespace(deny=lambda *reasons, **extra: out.update(reasons=list(reasons), extra=extra) or 1)",
    "code = getattr(upstream, sys.argv[2])(core, types.SimpleNamespace(), types.SimpleNamespace())",
    "print(json.dumps({'code': code, **out}))",
  ].join("\n")

  test.each([
    ["rules", "cmd_rules", "not-upstream"],
    ["ready", "cmd_ready", "not-upstream"],
    ["verdict", "cmd_verdict", "not-upstream"],
  ])("%s returns a policy denial without reading stdin", (_label, fn, reason) => {
    const r = spawnSync("python3", ["-c", DENIED_STDIN_PROBE, path.dirname(SCRIPT), fn, reason], {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    })
    expect(r.stderr).toBe("")
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({ code: 1, reasons: [reason], extra: {} })
  })

  const UNREADABLE_STDIN_PROBE = [
    "import io, json, sys, types",
    "sys.path.insert(0, sys.argv[1])",
    "sys.dont_write_bytecode = True",
    "import upstream",
    "sys.stdin = types.SimpleNamespace(buffer=io.BytesIO(b'not-json'))",
    "upstream.active = lambda core, repo: ({'active': True, 'autonomous_landing': 'upstream'}, [])",
    "out = {}",
    "core = types.SimpleNamespace(deny=lambda *reasons, **extra: out.update(reasons=list(reasons), extra=extra) or 1)",
    "code = getattr(upstream, sys.argv[2])(core, types.SimpleNamespace(), types.SimpleNamespace())",
    "print(json.dumps({'code': code, **out}))",
  ].join("\n")

  test.each([
    ["rules", "cmd_rules", "rules-unreadable"],
    ["ready", "cmd_ready", "ready-unreadable"],
    ["verdict", "cmd_verdict", "verdict-unreadable"],
  ])("%s still denies unreadable stdin when upstream mode is active", (_label, fn, reason) => {
    const r = spawnSync("python3", ["-c", UNREADABLE_STDIN_PROBE, path.dirname(SCRIPT), fn, reason], {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    })
    expect(r.stderr).toBe("")
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({ code: 1, reasons: [reason], extra: {} })
  })

  test("a run's choices are recorded, audited and read here too, and nothing is written to GitHub", () => {
    const w = new Fork()
    const j = w.finished()
    const id = w.t("chose", "--what", "fixed the parser only", "--why", "the rules ask for one change", "--job", j.job, "--evidence", `commit:${j.sha}`).json.id
    const a = w.t("audit").json
    expect(a.choices.map((c: any) => [c.id, c.found])).toEqual([[id, "exists"]])
    expect(a.jobs).toMatchObject([{ job: j.job, head: j.sha, reproduce: { base: expect.any(String) }, verdict: { ok: true, no: [] } }])
    expect(w.tin({ audit: a.audit, reviewer: "r", flags: [] }, "flags").json).toEqual({ read: true, flags: 0 })
    expect(w.run(["digest"]).json.trail).toMatchObject({ unchecked: [], unchecked_jobs: [], audit: { result: "clean" } })
    expect(w.published()).toEqual([])
  })

  test("a finished change publishes nothing", () => {
    const w = new Fork()
    const before = [w.refs(w.fork), w.refs(path.join(w.root, "origin.git"))]
    const j = w.finished()
    expect([w.refs(w.fork), w.refs(path.join(w.root, "origin.git"))]).toEqual(before)
    expect(w.published()).toEqual([])
    const p = w.run(["digest"]).json.prepared
    expect(p).toMatchObject([{ job: j.job, sha: j.sha, confirmed: true }])
    expect(readFileSync(p[0].file, "utf8")).toBe(BODY)
  })
})

describe("the project's rules", () => {
  test("no work starts before they are recorded, or after they change", () => {
    const w = new Fork()
    w.begin()
    expect(w.job().json.reasons).toEqual(["rules-unread"])
    expect(w.rules().code).toBe(0)
    w.write("CONTRIBUTING.md", "No more.\n")
    w.commit("guide", ["CONTRIBUTING.md"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    expect(w.job().json.reasons).toEqual(["rules-stale"])
  })

  test.each([
    ["a file not read", {}, { read: ["CONTRIBUTING.md"] }, "rules-unread"],
    ["a lax reading without its reason", {}, { because: { cla: "They say nothing of it." } }, "rules-unexplained"],
    ["an unknown value", {}, { ai: "fine" }, "rules-unreadable"],
  ])("denied: %s", (_n, o: any, over, reason) => {
    const w = new Fork(LOCAL, o.guide)
    w.begin()
    expect(w.rules(over).json.reasons).toEqual([reason])
  })

  test("a project that wants no AI work gets none", () => {
    const w = new Fork()
    w.begin()
    w.rules({ ai: "forbidden" })
    expect(w.job().json.reasons).toEqual(["ai-not-welcome"])
  })

  test.each(["PULL_REQUEST_TEMPLATE.md"])("an organization's template at %s counts", (at) => {
    const w = new Fork()
    w.git(w.repo, "rm", "-q", ".github/pull_request_template.md")
    w.git(w.repo, "commit", "-q", "-m", "no template")
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    w.w.profile = { contributing: null, pull_request_template: { url: `https://api.github.com/repos/o/.github/contents/${at}` } }
    w.w.contents = { [at]: TEMPLATE }
    w.save()
    const j = w.prove({ rules: { read: ["CONTRIBUTING.md", `o/.github:${at}`] } })
    expect(w.compose(j, { body: `Trust me. ${TOLD}\n` }).reasons).toContain("template-missing")
    expect(w.compose(j).ready).toBe(j.job)
  })

  test("a rule file that is a link is read through it", () => {
    const w = new Fork()
    w.git(w.repo, "mv", "CONTRIBUTING.md", "docs-guide.md")
    w.write("docs-guide.md", "Commits need Signed-off-by.\n")
    symlinkSync("docs-guide.md", path.join(w.repo, "CONTRIBUTING.md"))
    w.commit("link", ["docs-guide.md", "CONTRIBUTING.md"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    w.begin()
    expect(w.rules().code).toBe(0)
    w.write("docs-guide.md", "We take no AI patches.\n")
    w.commit("target", ["docs-guide.md"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    expect(w.job().json.reasons).toEqual(["rules-stale"])
  })

  test("a link to a folder, or through one, is read", () => {
    const w = new Fork()
    w.write(".agents/rules/one.md", "Run make gate.\n")
    symlinkSync(".agents", path.join(w.repo, "linked"))
    mkdirSync(path.join(w.repo, ".cursor/rules"), { recursive: true })
    symlinkSync("../../linked/rules", path.join(w.repo, ".cursor/rules/shared"))
    symlinkSync("linked/rules/one.md", path.join(w.repo, "AGENTS.md"))
    w.commit("links", [".agents", "linked", ".cursor", "AGENTS.md"])
    w.git(w.repo, "push", "-q", "https://github.com/o/r.git", "main")
    expect(w.run(["upstream"]).json.rule_files).toEqual(expect.arrayContaining([".cursor/rules/shared", "AGENTS.md"]))
  })

  test("finished work is confirmed only under the rules as they are", () => {
    const w = new Fork()
    w.finished()
    w.rules({ ai: "forbidden" })
    expect(w.run(["digest"]).json.prepared).toMatchObject([{ confirmed: false, behind: false }])
  })

  test("a parent that is a fork has no profile", () => {
    const w = new Fork()
    w.w.parent = { fork: true }
    w.save()
    expect(w.run(["upstream"]).json.rule_files).toContain("CONTRIBUTING.md")
  })
})
