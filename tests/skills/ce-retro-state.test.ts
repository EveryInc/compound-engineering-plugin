import { Database } from "bun:sqlite"
import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

setDefaultTimeout(30_000)

const SCRIPT = path.join(__dirname, "../../skills/ce-retro/scripts/retro-state.py")

const EXIT_NOT_GIT = 3
const EXIT_UNWRITABLE = 4
const EXIT_UNSAFE = 5
const EXIT_INVALID = 6

function sandbox(): { root: string; env: NodeJS.ProcessEnv } {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "ce-retro-state-")))
  const home = path.join(root, "home")
  mkdirSync(home)
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  }
  return { root, env }
}

function git(env: NodeJS.ProcessEnv, cwd: string, ...args: string[]): string {
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" })
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`)
  return r.stdout.trim()
}

function repo(env: NodeJS.ProcessEnv, root: string, name = "repo"): string {
  const dir = path.join(root, name)
  mkdirSync(dir)
  git(env, dir, "init", "-q", "-b", "main")
  writeFileSync(path.join(dir, "README.md"), "x\n")
  git(env, dir, "add", ".")
  git(env, dir, "commit", "-q", "-m", "init")
  return dir
}

function run(env: NodeJS.ProcessEnv, cwd: string, args: string[], input?: string) {
  const r = spawnSync("python3", [SCRIPT, ...args], { cwd, env, input, encoding: "utf8" })
  let json: any
  try {
    json = JSON.parse(r.stdout)
  } catch {
    json = undefined
  }
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr, json }
}

function record(env: NodeJS.ProcessEnv, cwd: string, rec: object) {
  return run(env, cwd, ["record"], JSON.stringify(rec))
}

const rejected = {
  target: "AGENTS.md",
  kind: "missing-test-command",
  state: "rejected",
  reason: "user prefers the README pointer",
  session_ids: ["s1"],
  harness: "claude",
}

describe("retro-state roots", () => {
  test("a non-git directory exits with the not-a-repo status", () => {
    const { root, env } = sandbox()
    const plain = path.join(root, "plain")
    mkdirSync(plain)
    const r = run(env, plain, ["roots"])
    expect(r.code).toBe(EXIT_NOT_GIT)
    expect(r.json.error).toBe("not-a-git-repo")
  })

  test("lists the common dir, main checkout, and every worktree", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const wt = path.join(root, "wt")
    git(env, main, "worktree", "add", "-q", "-b", "side", wt)
    const r = run(env, wt, ["roots"])
    expect(r.code).toBe(0)
    expect(r.json.common_dir).toBe(path.join(main, ".git"))
    expect(r.json.main_checkout).toBe(main)
    expect(r.json.bare).toBe(false)
    expect(r.json.worktrees).toEqual([main, wt])
  })
})

describe("retro-state store", () => {
  test("a linked worktree and the main checkout resolve the same store at the main checkout", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    writeFileSync(path.join(main, ".gitignore"), ".context/\n")
    const wt = path.join(root, "wt")
    git(env, main, "worktree", "add", "-q", "-b", "side", wt)

    const fromWt = run(env, wt, ["store"])
    const fromMain = run(env, main, ["store"])
    const expected = path.join(main, ".context/compound-engineering/ce-retro")
    expect(fromWt.code).toBe(0)
    expect(fromWt.json.store).toBe(expected)
    expect(fromMain.json.store).toBe(expected)
    expect(fromWt.json.gitignored).toBe(true)
    expect(existsSync(expected)).toBe(true)
    expect(existsSync(path.join(wt, ".context"))).toBe(false)
  })

  test("a bare common repository keeps the store under its git common dir, even with a worktree attached", () => {
    const { root, env } = sandbox()
    const src = repo(env, root, "src")
    const bare = path.join(root, "b.git")
    git(env, root, "clone", "-q", "--bare", src, bare)
    const wt = path.join(root, "wt")
    git(env, bare, "worktree", "add", "-q", wt, "main")

    const r = run(env, wt, ["store"])
    expect(r.code).toBe(0)
    expect(r.json.store).toBe(path.join(bare, "compound-engineering/ce-retro"))
    expect(existsSync(path.join(wt, ".context"))).toBe(false)
  })

  test("Windows backup paths stay under the backup directory", () => {
    const probe = [
      "import importlib.util, ntpath, sys, json",
      `spec = importlib.util.spec_from_file_location("rs", ${JSON.stringify(SCRIPT)})`,
      "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
      "base = 'D:\\\\repo\\\\.context\\\\compound-engineering\\\\ce-retro\\\\backups\\\\r1'",
      "print(json.dumps([m.backup_dest(base, s, ntpath) for s in sys.argv[1:]]))",
    ].join("\n")
    const r = spawnSync("python3", ["-c", probe, "C:\\Users\\Test\\.claude\\settings.json", "\\\\server\\share\\cfg.json"], { encoding: "utf8" })
    expect(r.status).toBe(0)
    const [local, unc] = JSON.parse(r.stdout)
    const base = "D:\\repo\\.context\\compound-engineering\\ce-retro\\backups\\r1\\"
    expect(local).toBe(base + "C\\Users\\Test\\.claude\\settings.json")
    expect(unc).toBe(base + "server_share\\cfg.json")
  })

  test("a symlinked ledger file is refused and its target is left untouched", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    expect(run(env, main, ["store"]).code).toBe(0)
    const outside = path.join(root, "home", "settings.json")
    writeFileSync(outside, "original\n")
    symlinkSync(outside, path.join(main, ".context/compound-engineering/ce-retro/decisions.jsonl"))

    const r = run(env, main, ["record"], JSON.stringify({ target: "AGENTS.md", kind: "stale-path", state: "rejected", reason: "not worth it", session_ids: ["s1"], harness: "claude" }))
    expect(r.code).toBe(5)
    expect(readFileSync(outside, "utf8")).toBe("original\n")
  })

  test("a symlinked .context is refused with a reason", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const elsewhere = path.join(root, "elsewhere")
    mkdirSync(elsewhere)
    symlinkSync(elsewhere, path.join(main, ".context"))

    const r = run(env, main, ["store"])
    expect(r.code).toBe(EXIT_UNSAFE)
    expect(r.json.reason).toContain("symlink")
    expect(readdirSync(elsewhere)).toEqual([])
  })

  test("an existing shared .context/compound-engineering keeps its mode; the store is owner-only", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const shared = path.join(main, ".context/compound-engineering")
    mkdirSync(shared, { recursive: true })
    chmodSync(path.join(main, ".context"), 0o755)
    chmodSync(shared, 0o755)

    const r = run(env, main, ["store"])
    expect(r.code).toBe(0)
    expect(statSync(path.join(main, ".context")).mode & 0o777).toBe(0o755)
    expect(statSync(shared).mode & 0o777).toBe(0o755)
    expect(statSync(r.json.store).mode & 0o777).toBe(0o700)
  })

  test.skipIf(process.getuid?.() === 0)(
    "a read-only store exits with the unwritable status and writes nothing",
    () => {
      const { root, env } = sandbox()
      const main = repo(env, root)
      const store = path.join(main, ".context/compound-engineering/ce-retro")
      mkdirSync(store, { recursive: true })
      chmodSync(store, 0o500)
      try {
        const r = run(env, main, ["store"])
        expect(r.code).toBe(EXIT_UNWRITABLE)
        expect(readdirSync(store)).toEqual([])
      } finally {
        chmodSync(store, 0o700)
      }
    },
  )
})

describe("retro-state ledger", () => {
  test("the newest record for a key wins; the target and kind history returns both", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    expect(record(env, main, rejected).code).toBe(0)
    const again = { ...rejected, state: "accepted", reason: undefined, signal: "no more lookups" }
    expect(record(env, main, again).code).toBe(0)

    const latest = run(env, main, ["read"])
    expect(latest.code).toBe(0)
    expect(latest.json.decisions).toHaveLength(1)
    expect(latest.json.decisions[0].state).toBe("accepted")
    expect(latest.json.decisions[0].key).toBe("AGENTS.md::missing-test-command")

    const history = run(env, main, ["read", "--target", "AGENTS.md", "--kind", "missing-test-command"])
    expect(history.json.history.map((r: any) => r.state)).toEqual(["rejected", "accepted"])
  })

  test("a harness absent from every run record has no cutoff", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const runs = [
      { cutoffs: { claude: "2026-11-01T00:00:00Z", codex: "2026-11-02T00:00:00Z" } },
      { cutoffs: { claude: "2026-11-05T00:00:00Z" } },
    ]
    for (const r of runs) expect(run(env, main, ["record-run"], JSON.stringify(r)).code).toBe(0)

    const r = run(env, main, ["read"])
    expect(r.json.cutoffs).toEqual({ claude: "2026-11-05T00:00:00Z", codex: "2026-11-02T00:00:00Z" })
  })

  test("a record appended after an unfinished line is still read", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = run(env, main, ["store"]).json.store
    writeFileSync(path.join(store, "decisions.jsonl"), '{"key": "trunc')
    expect(record(env, main, rejected).code).toBe(0)
    const read = run(env, main, ["read"])
    expect(read.json.decisions.map((d: any) => d.target)).toEqual([rejected.target])
    expect(read.json.unreadable_lines).toBe(1)
  })

  test("a record with a field outside the schema is refused and nothing is written", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const r = record(env, main, { ...rejected, excerpt: "verbatim transcript text" })
    expect(r.code).toBe(EXIT_INVALID)
    expect(r.json.reason).toContain("excerpt")
    expect(run(env, main, ["read"]).json.decisions).toEqual([])
  })

  test.each([
    ["an unknown state", { ...rejected, state: "maybe" }],
    ["an accepted record without a signal", { ...rejected, state: "accepted", reason: undefined }],
    ["a rejected record without a reason", { ...rejected, reason: undefined }],
  ])("%s is refused and nothing is written", (_, rec) => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const r = record(env, main, rec)
    expect(r.code).toBe(EXIT_INVALID)
    expect(existsSync(path.join(main, ".context/compound-engineering/ce-retro/decisions.jsonl"))).toBe(false)
  })

  test("concurrent writers lose no records", async () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const writers = Array.from({ length: 8 }, (_, i) =>
      new Promise<number>((resolve) => {
        const child = spawn("python3", [SCRIPT, "record"], { cwd: main, env })
        child.stdin.end(JSON.stringify({ ...rejected, kind: `kind-${i}` }))
        child.on("close", (code) => resolve(code ?? -1))
      }),
    )
    expect(await Promise.all(writers)).toEqual(Array(8).fill(0))
    expect(run(env, main, ["read"]).json.decisions).toHaveLength(8)
  })

  test("backup copies an outside file byte-identical into the run's subdirectory", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const outside = path.join(root, "home", "CLAUDE.md")
    const bytes = Buffer.from([0x23, 0x20, 0xff, 0x00, 0x0a, 0xe2, 0x9c, 0x93])
    writeFileSync(outside, bytes)

    const r = run(env, main, ["backup", "--run", "2026-11-10-a", "--file", outside])
    expect(r.code).toBe(0)
    const store = path.join(main, ".context/compound-engineering/ce-retro")
    expect(r.json.backup.startsWith(path.join(store, "backups/2026-11-10-a") + path.sep)).toBe(true)
    expect(readFileSync(r.json.backup).equals(bytes)).toBe(true)
  })

  test("a second backup in the same run keeps the first copy", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const outside = path.join(root, "home", "settings.json")
    writeFileSync(outside, "original\n")
    const first = run(env, main, ["backup", "--run", "r1", "--file", outside])
    expect(first.code).toBe(0)
    writeFileSync(outside, "changed\n")

    const second = run(env, main, ["backup", "--run", "r1", "--file", outside])
    expect(second.code).toBe(0)
    expect(second.json.existing).toBe(true)
    expect(second.json.backup).toBe(first.json.backup)
    expect(readFileSync(first.json.backup, "utf8")).toBe("original\n")
  })

  test.skipIf(process.getuid?.() === 0)("a failed backup leaves nothing a retry would accept as finished", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const outside = path.join(root, "home", "settings.json")
    writeFileSync(outside, "original\n")
    chmodSync(outside, 0o000)

    const failed = run(env, main, ["backup", "--run", "r1", "--file", outside])
    expect(failed.code).not.toBe(0)

    chmodSync(outside, 0o600)
    const retry = run(env, main, ["backup", "--run", "r1", "--file", outside])
    expect(retry.code).toBe(0)
    expect(retry.json.existing).toBe(false)
    expect(readFileSync(retry.json.backup, "utf8")).toBe("original\n")
    expect(readdirSync(path.dirname(retry.json.backup)).filter((n) => n.startsWith("."))).toEqual([])
  })

  test("--dest-root places the backup there and writes nothing into the repo", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const outside = path.join(root, "home", "CLAUDE.md")
    writeFileSync(outside, "x\n")
    const scratch = path.join(root, "scratch")
    mkdirSync(scratch)

    const r = run(env, main, ["backup", "--run", "r1", "--file", outside, "--dest-root", scratch])
    expect(r.code).toBe(0)
    expect(r.json.backup).toBe(path.join(scratch, "backups/r1", outside))
    expect(readFileSync(r.json.backup, "utf8")).toBe("x\n")
    expect(existsSync(path.join(main, ".context"))).toBe(false)
  })

  function windowsDiscoveryShell({ root, env }: ReturnType<typeof sandbox>, pathDirs: string[]) {
    const main = repo(env, root)
    const probe = [
      "import importlib.util, json, shutil, subprocess, sys",
      `spec = importlib.util.spec_from_file_location("rs", ${JSON.stringify(SCRIPT)})`,
      "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
      "m.IS_WINDOWS = True",
      "git, real = shutil.which('git'), subprocess.run",
      "def run(argv, **kw):",
      "    if argv[0] == 'git': return real([git, *argv[1:]], **kw)",
      "    print(json.dumps({'shell': argv[0]})); sys.exit(0)",
      "subprocess.run = run",
      "m.os.environ['PATH'] = sys.argv[2]",
      "sys.argv = ['retro-state.py', 'sessions', '--days', '7', '--out', sys.argv[1]]",
      "m.main()",
    ].join("\n")
    const out = mkdtempSync(path.join(root, "run-"))
    const winEnv = {
      ...env,
      SystemRoot: path.join(root, "Windows"),
      ProgramW6432: "",
      ProgramFiles: path.join(root, "no-program-files"),
      "ProgramFiles(x86)": "",
      LOCALAPPDATA: "",
      CE_PEER_BASH: "",
      CLAUDE_CODE_GIT_BASH_PATH: "",
    }
    const r = spawnSync("python3", ["-c", probe, out, pathDirs.join(path.delimiter)], { cwd: main, env: winEnv, encoding: "utf8" })
    return { code: r.status, json: JSON.parse(r.stdout) }
  }

  function fakeBash(dir: string) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path.join(dir, "bash.exe"), "")
    return path.join(dir, "bash.exe")
  }

  test.skipIf(process.platform === "win32")("on Windows, discovery runs Git Bash even when System32's WSL bash comes first on PATH", () => {
    const box = sandbox()
    const system32 = path.join(box.root, "Windows", "System32")
    fakeBash(system32)
    const gitBash = fakeBash(path.join(box.root, "Git", "bin"))
    const r = windowsDiscoveryShell(box, [system32, path.dirname(gitBash)])
    expect(r.code).toBe(0)
    expect(r.json.shell).toBe(gitBash)
  })

  test.skipIf(process.platform === "win32")("on Windows, discovery refuses to fall back to System32's WSL bash", () => {
    const box = sandbox()
    const system32 = path.join(box.root, "Windows", "System32")
    fakeBash(system32)
    const r = windowsDiscoveryShell(box, [system32])
    expect(r.code).toBe(EXIT_INVALID)
    expect(r.json.reason).toContain("Git Bash")
  })

  test.skipIf(process.platform === "win32")("Windows sessions can read Git Bash drive paths before filtering by cwd", () => {
    const { root, env: base } = sandbox()
    const env = { PATH: base.PATH, HOME: base.HOME, GIT_CONFIG_NOSYSTEM: "1" }
    const main = path.join(root, "repo")
    git(env, root, "init", "-q", "-b", "main", main)
    // On POSIX, a directory named D: lets the real metadata reader open D:/... but not /d/...
    const project = "D:/Users/Zoë Test/.claude/projects/repo"
    mkdirSync(path.join(main, project), { recursive: true })
    const session = { type: "user", gitBranch: "main", sessionId: "archived", cwd: path.join(main, ".claude/worktrees/gone") }
    writeFileSync(path.join(main, project, "one.jsonl"), JSON.stringify(session))
    writeFileSync(path.join(main, project, "two.jsonl"), JSON.stringify({ ...session, sessionId: "other", cwd: path.join(root, "other") }))
    const bash = path.join(root, "bash.exe")
    writeFileSync(bash, `#!/bin/sh\nprintf '%s\\n' '/d/Users/Zoë Test/.claude/projects/repo/one.jsonl' '${project}/two.jsonl'\n`, {
      mode: 0o755,
    })
    const probe = [
      "import importlib.util",
      `spec = importlib.util.spec_from_file_location("rs", ${JSON.stringify(SCRIPT)})`,
      "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
      "m.IS_WINDOWS = True",
      "m.main()",
    ].join("\n")
    const r = spawnSync("python3", ["-B", "-c", probe, "sessions", "--days", "7", "--out", root], {
      cwd: main,
      env: { ...env, CE_PEER_BASH: bash },
      encoding: "utf8",
    })
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toMatchObject({ files_processed: 2, parse_errors: 0, filtered_by_cwd: 1 })
    expect(JSON.parse(readFileSync(path.join(root, "sessions.jsonl"), "utf8"))).toMatchObject({
      session: "archived",
      file: `${project}/one.jsonl`,
    })
  })

  test("sessions recover a removed sibling worktree only when Claude ties it to this checkout", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const cwd = path.join(root, "repo-feature")
    git(env, main, "worktree", "add", "-q", "--detach", cwd)
    const project = path.join(env.HOME!, ".claude/projects/feature")
    mkdirSync(project, { recursive: true })
    function transcript(sessionId: string, originalCwd: string, worktreePath = cwd, stateId = sessionId) {
      const worktreeSession = { originalCwd, worktreePath, sessionId: stateId }
      const state = { type: "worktree-state", sessionId: stateId, worktreeSession }
      const user = { type: "user", gitBranch: "main", sessionId, cwd }
      writeFileSync(path.join(project, `${sessionId}.jsonl`), JSON.stringify(state) + "\n" + JSON.stringify(user))
    }
    transcript("archived", main)
    transcript("other-repo", main + "-other")
    transcript("different-space", main + " ")
    transcript("nested-repo", path.join(main, "nested"))
    transcript("other-path", main, cwd + "-other")
    transcript("other-session", main, cwd, "stale")
    const children = path.join(project, "archived/subagents")
    mkdirSync(children, { recursive: true })
    const child = { type: "user", gitBranch: "main", sessionId: "archived", cwd }
    writeFileSync(path.join(children, "agent-a.jsonl"), JSON.stringify(child))
    writeFileSync(path.join(children, "agent-b.jsonl"), JSON.stringify({ ...child, cwd: cwd + "-other" }))
    git(env, main, "worktree", "remove", cwd)

    const out = mkdtempSync(path.join(root, "run-"))
    const found = run({ PATH: env.PATH, HOME: env.HOME }, main, ["sessions", "--days", "7", "--out", out])
    expect(found.code, found.stderr).toBe(0)
    expect(found.json).toMatchObject({ files_processed: 8, filtered_by_cwd: 6, parse_errors: 0 })
    const rows = readFileSync(path.join(out, "sessions.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line))
    expect(rows).toMatchObject([
      { session: "archived", cwd, subagents: 1 },
      { parent_session: "archived", cwd, file: path.join(children, "agent-a.jsonl") },
    ])
  })

  test("sessions and extract fold subagents under their parent and extract them together", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const home = env.HOME as string
    const sealed = {
      ...env,
      CLAUDE_CONFIG_DIR: path.join(home, ".claude"),
      CODEX_HOME: path.join(home, ".codex"),
      PI_CODING_AGENT_DIR: path.join(home, ".pi"),
      XDG_DATA_HOME: path.join(home, ".local/share"),
    }
    const parentId = "11111111-2222-3333-4444-555555555555"
    const project = path.join(home, ".claude/projects/-tmp-repo")
    const fixture = (name: string) =>
      readFileSync(path.join(__dirname, "../fixtures/session-history", name), "utf8").replaceAll(
        "/Users/test/Code/my-repo",
        main,
      )
    mkdirSync(path.join(project, parentId, "subagents"), { recursive: true })
    writeFileSync(path.join(project, `${parentId}.jsonl`), fixture("claude-session.jsonl").replaceAll("test-claude-session-1", parentId))
    for (const agent of ["agent-a1.jsonl", "agent-b2.jsonl"]) {
      writeFileSync(path.join(project, parentId, "subagents", agent), fixture("claude-subagent-session.jsonl"))
    }
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(sealed, main, ["sessions", "--days", "7", "--out", out])
    expect(found.code).toBe(0)
    expect(found.json.by_harness).toEqual({ claude: { sessions: 1, subagents: 2 } })
    const rows = readFileSync(path.join(out, "sessions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(rows[0]).toMatchObject({ session: parentId, subagents: 2 })
    expect(rows.slice(1).every((r) => r.parent_session === parentId)).toBe(true)

    const ex = run(sealed, main, ["extract", "--out", out, "11111111"])
    expect(ex.code).toBe(0)
    expect(ex.json.sessions[parentId].files).toBe(3)
    expect(ex.json.failed).toEqual([])
    expect(readdirSync(path.join(out, "extracts", parentId)).sort()).toEqual([
      `${parentId}.jsonl.errors.txt`,
      `${parentId}.jsonl.skeleton.txt`,
      "agent-a1.jsonl.errors.txt",
      "agent-a1.jsonl.skeleton.txt",
      "agent-b2.jsonl.errors.txt",
      "agent-b2.jsonl.skeleton.txt",
    ])

    expect(run(sealed, main, ["extract", "--out", out, "99999999"]).code).toBe(EXIT_INVALID)
  })

  test("extract includes a subagent's own subagents under the top-level session", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const out = mkdtempSync(path.join(root, "run-"))
    const source = path.join(__dirname, "../fixtures/session-history/codex-session.jsonl")
    const file = (name: string) => {
      const p = path.join(root, `${name}.jsonl`)
      writeFileSync(p, readFileSync(source))
      return p
    }
    const rows = [
      { platform: "codex", session: "root-1", file: file("root") },
      { platform: "codex", session: "child-1", parent_session: "root-1", file: file("child") },
      { platform: "codex", session: "grandchild-1", parent_session: "child-1", file: file("grandchild") },
    ]
    writeFileSync(path.join(out, "sessions.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n")

    const ex = run(env, main, ["extract", "--out", out, "root-1"])
    expect(ex.code).toBe(0)
    expect(ex.json.sessions["root-1"].files).toBe(3)
    expect(readdirSync(path.join(out, "extracts", "root-1"))).toContain("grandchild.jsonl.skeleton.txt")
  })

  function antigravityStore(store: string, conversations: { id: string; workspace: string; parent?: string; steps?: object[] }[], columns = true) {
    mkdirSync(store, { recursive: true })
    const db = new Database(path.join(store, "conversation_summaries.db"))
    db.run(
      columns
        ? "create table conversation_summaries (conversation_id text, title text, step_count integer, last_modified_time datetime, workspace_uris text, parent_conversation_id text)"
        : "create table conversation_summaries (conversation_id text, title text)",
    )
    for (const c of conversations) {
      if (columns) {
        db.run("insert into conversation_summaries values (?, ?, ?, ?, ?, ?)", [
          c.id, "t", c.steps?.length ?? 0, new Date().toISOString(), JSON.stringify([`file://${c.workspace}`]), c.parent ?? "",
        ])
      } else {
        db.run("insert into conversation_summaries values (?, ?)", [c.id, "t"])
      }
      const logs = path.join(store, "brain", c.id, ".system_generated", "logs")
      mkdirSync(logs, { recursive: true })
      writeFileSync(path.join(logs, "transcript_full.jsonl"), (c.steps ?? []).map((s) => JSON.stringify(s)).join("\n") + "\n")
    }
    db.close()
  }

  const agySteps = [
    { step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", content: "<USER_REQUEST>\nfix the build\n</USER_REQUEST>" },
    { step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", tool_calls: [{ name: "run_command", args: { CommandLine: "npm test" } }] },
    { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", content: "Created At: t\nCommand exited with code 1.\n\nCommand output:\nnpm ERR! Missing script: \"test:unit\"" },
    { step_index: 3, source: "MODEL", type: "GENERIC", status: "DONE", content: "Created At: t\nCommand exited with code 0.\n\nCommand output:\nok" },
    { step_index: 4, source: "MODEL", type: "GENERIC", status: "ERROR", error: "file does not exist", content: "x" },
  ]

  test("sessions finds Antigravity conversations in a store a host app moved, and extract condenses them", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = path.join(root, "host-app", "antigravity-acp")
    antigravityStore(store, [
      { id: "aaaa1111", workspace: main, steps: agySteps },
      { id: "bbbb2222", workspace: path.join(main, "sub"), parent: "aaaa1111", steps: agySteps },
      { id: "cccc3333", workspace: path.join(root, "other-repo"), steps: agySteps },
    ])
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `antigravity=${store}`])
    expect(found.code).toBe(0)
    expect(found.json.by_harness).toEqual({ antigravity: { sessions: 1, subagents: 1 } })
    expect(found.json.stores_searched.antigravity).toEqual([realpathSync(store)])

    const ex = run(env, main, ["extract", "--out", out, "aaaa"])
    expect(ex.code).toBe(0)
    expect(ex.json.unrecognized).toEqual([])
    const dir = path.join(out, "extracts", "aaaa1111")
    expect(readdirSync(dir).sort()).toEqual([
      "aaaa1111.jsonl.errors.txt",
      "aaaa1111.jsonl.skeleton.txt",
      "bbbb2222.jsonl.errors.txt",
      "bbbb2222.jsonl.skeleton.txt",
    ])
    const skeleton = readFileSync(path.join(dir, "aaaa1111.jsonl.skeleton.txt"), "utf8")
    expect(skeleton).toContain("fix the build")
    expect(skeleton).toContain("run_command: npm test")
    const errors = readFileSync(path.join(dir, "aaaa1111.jsonl.errors.txt"), "utf8")
    expect(errors).toContain('exit 1: npm ERR! Missing script: "test:unit"')
    expect(errors).toContain("file does not exist")
    expect(errors).not.toContain("ok")
  })

  test("Antigravity discovery skips a conversation id that is not a plain name and reads a store path with # in it", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = path.join(root, "host #1?", "antigravity-acp")
    antigravityStore(store, [{ id: "ffff6666", workspace: main, steps: agySteps }])
    const db = new Database(path.join(store, "conversation_summaries.db"))
    db.run("insert into conversation_summaries values (?, 't', 0, ?, ?, 'ffff6666')", ["../escape", new Date().toISOString(), JSON.stringify([`file://${main}`])])
    db.close()
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `antigravity=${store}`])
    expect(found.json.by_harness).toEqual({ antigravity: { sessions: 1, subagents: 0 } })
    expect(found.json.warnings.join(" ")).toContain("not a plain name")
  })

  test("extract refuses an Antigravity child id that would leave the extracts folder", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const out = mkdtempSync(path.join(root, "run-"))
    const file = path.join(root, "t.jsonl")
    writeFileSync(file, `${JSON.stringify(agySteps[0])}\n`)
    const rows = [
      { platform: "antigravity", session: "top-1", file },
      { platform: "antigravity", session: "../../escape", parent_session: "top-1", file },
    ]
    writeFileSync(path.join(out, "sessions.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n")

    expect(run(env, main, ["extract", "--out", out, "top-1"]).code).toBe(EXIT_INVALID)
    expect(existsSync(path.join(out, "escape.jsonl.skeleton.txt"))).toBe(false)
  })

  test("an Antigravity conversation without a transcript is reported, not dropped", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = path.join(root, "agy")
    antigravityStore(store, [
      { id: "aaaa7777", workspace: main, steps: agySteps },
      { id: "bbbb8888", workspace: main, parent: "aaaa7777", steps: agySteps },
    ])
    for (const id of ["aaaa7777", "bbbb8888"]) rmSync(path.join(store, "brain", id), { recursive: true })
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `antigravity=${store}`])
    expect(found.json.warnings.join(" ")).toContain("aaaa7777 has no transcript file")
    const ex = run(env, main, ["extract", "--out", out, "aaaa7777"])
    expect(ex.code).toBe(0)
    expect(ex.json.no_transcript.sort()).toEqual(["aaaa7777", "bbbb8888"])
  })

  test("an Antigravity conversation with an unreadable date is dated by its transcript, and skipped with a warning when it has none", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = path.join(root, "agy")
    antigravityStore(store, ["recent", "stale", "undated"].map((id) => ({ id, workspace: main, steps: agySteps })))
    const db = new Database(path.join(store, "conversation_summaries.db"))
    db.run("update conversation_summaries set last_modified_time = 'not-a-date'")
    db.close()
    const old = new Date(Date.now() - 30 * 86_400_000)
    utimesSync(path.join(store, "brain", "stale", ".system_generated", "logs", "transcript_full.jsonl"), old, old)
    rmSync(path.join(store, "brain", "undated"), { recursive: true })
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `antigravity=${store}`]).json
    const listed = readFileSync(path.join(out, "sessions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).session)
    expect(listed).toEqual(["recent"])
    expect(found.warnings.join(" ")).toContain("skipped conversation undated")
  })

  test("an Antigravity store without workspace columns is a warning, not zero sessions", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    antigravityStore(path.join(env.HOME as string, ".gemini", "antigravity-cli"), [{ id: "dddd4444", workspace: main }], false)
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out])
    expect(found.code).toBe(0)
    expect(found.json.warnings.join(" ")).toContain("lack workspace_uris")
  })

  test("--store claude=DIR searches a Claude home a host app moved", () => {
    const { root, env: base } = sandbox()
    const env = { ...base, CLAUDE_CONFIG_DIR: path.join(base.HOME as string, ".claude") }
    const main = repo(env, root)
    const moved = path.join(root, "host-app", "claude")
    const project = path.join(moved, "projects", "-tmp-repo")
    mkdirSync(project, { recursive: true })
    const id = "22222222-3333-4444-5555-666666666666"
    writeFileSync(
      path.join(project, `${id}.jsonl`),
      readFileSync(path.join(__dirname, "../fixtures/session-history/claude-session.jsonl"), "utf8")
        .replaceAll("/Users/test/Code/my-repo", main)
        .replaceAll("test-claude-session-1", id),
    )
    const out = mkdtempSync(path.join(root, "run-"))

    expect(run(env, main, ["sessions", "--days", "7", "--out", out]).json.by_harness).toEqual({})
    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `claude=${moved}`])
    expect(found.code).toBe(0)
    expect(found.json.by_harness).toEqual({ claude: { sessions: 1, subagents: 0 } })
  })

  const codexRollout = (home: string, main: string, name: string, extra = "") => {
    const day = path.join(home, "sessions", "2026", "12", "01")
    mkdirSync(day, { recursive: true })
    const meta = { timestamp: "2026-12-01T00:00:00Z", type: "session_meta", payload: { id: name, timestamp: "2026-12-01T00:00:00Z", cwd: main, source: "cli" } }
    writeFileSync(path.join(day, `rollout-${name}.jsonl`), `${JSON.stringify(meta)}\n${extra}`)
  }

  test("extracts a fork and its original by their own Codex session ids", () => {
    const { root, env: base } = sandbox()
    const home = path.join(base.HOME as string, ".codex")
    const env = { ...base, CODEX_HOME: home }
    const main = repo(env, root)
    const out = mkdtempSync(path.join(root, "run-"))
    const source = readFileSync(path.join(__dirname, "../fixtures/session-history/codex-session.jsonl"), "utf8")
      .replaceAll("/Users/test/Code/my-repo", main)
    const day = path.join(home, "sessions", "2026", "12", "01")
    mkdirSync(day, { recursive: true })
    writeFileSync(path.join(day, "rollout-original.jsonl"), source)
    codexRollout(home, main, "fork-2", source)

    expect(run(env, main, ["sessions", "--days", "7", "--out", out]).code).toBe(0)
    const rows = readFileSync(path.join(out, "sessions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))
    expect(rows).toContainEqual(expect.objectContaining({ session: "fork-2", ts: "2026-12-01T00:00:00Z" }))
    expect(run(env, main, ["extract", "--out", out, "fork-2"]).code).toBe(0)
    expect(run(env, main, ["extract", "--out", out, "test-codex-session-1"]).code).toBe(0)
  })

  test.skipIf(process.platform === "win32")("sessions finds Orca's Codex homes unasked and lists a rollout kept in two of them once", () => {
    const { root, env: base } = sandbox()
    const home = base.HOME as string
    const env = { ...base, XDG_CONFIG_HOME: "", CODEX_HOME: path.join(home, ".codex") }
    const main = repo(env, root)
    const orca = path.join(home, ".config", "orca")
    const account = path.join(orca, "codex-accounts", "acct", "home")
    codexRollout(path.join(home, ".codex"), main, "usual")
    mkdirSync(account, { recursive: true })
    symlinkSync(path.join(home, ".codex", "sessions"), path.join(account, "sessions"))
    codexRollout(path.join(orca, "codex-runtime-home", "home"), main, "older")
    codexRollout(path.join(account, ".orca-set-aside-rollouts"), main, "older", `${JSON.stringify({ type: "event_msg", payload: {} })}\n`)
    const longer = `${JSON.stringify({ type: "event_msg", payload: {} })}\n`
    codexRollout(path.join(orca, "codex-runtime-home", "home"), main, "newer", longer)
    codexRollout(path.join(account, ".orca-set-aside-rollouts"), main, "newer")
    writeFileSync(path.join(home, ".codex", "sessions", "rollout-packed.jsonl.zst"), "x")
    writeFileSync(path.join(home, ".codex", "sessions", "rollout-older.jsonl.zst"), "x")
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out])
    expect(found.json.by_harness).toEqual({ codex: { sessions: 3, subagents: 0 } })
    const listed = readFileSync(path.join(out, "sessions.jsonl"), "utf8")
    expect(listed).toMatch(/\.orca-set-aside-rollouts\/[^"]*rollout-older/)
    expect(listed).toMatch(/codex-runtime-home\/[^"]*rollout-newer/)
    expect(found.json.warnings.join(" ")).toContain("1 recent Codex session files across all projects are compressed")
    expect(found.json.stores_to_find.map((s: { harness: string }) => s.harness)).toEqual(["claude"])

    const inOrca = run({ ...env, CODEX_HOME: account }, main, ["sessions", "--days", "7", "--out", out])
    expect(inOrca.json.by_harness).toEqual({ codex: { sessions: 3, subagents: 0 } })
  })

  test.skipIf(process.platform === "win32")("plain Claude Code and Codex homes are searched with no host app, also through a symlinked projects folder", () => {
    const { root, env: base } = sandbox()
    const home = base.HOME as string
    const env = { ...base, CLAUDE_CONFIG_DIR: "", CODEX_HOME: "" }
    const main = repo(env, root)
    codexRollout(path.join(home, ".codex"), main, "plain")
    const project = path.join(home, ".claude", "projects", "-tmp-repo")
    mkdirSync(project, { recursive: true })
    writeFileSync(
      path.join(project, "c.jsonl"),
      readFileSync(path.join(__dirname, "../fixtures/session-history/claude-session.jsonl"), "utf8").replaceAll("/Users/test/Code/my-repo", main),
    )
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out]).json
    expect(found.by_harness).toEqual({ claude: { sessions: 1, subagents: 0 }, codex: { sessions: 1, subagents: 0 } })
    expect(found.stores_searched).toEqual({})
    expect(found).toMatchObject({ stores_to_find: [], warnings: [] })

    const linked = path.join(root, "linked-claude")
    mkdirSync(linked)
    symlinkSync(path.join(home, ".claude", "projects"), path.join(linked, "projects"))
    expect(run({ ...env, CLAUDE_CONFIG_DIR: linked }, main, ["sessions", "--days", "7", "--out", out]).json.by_harness).toEqual(found.by_harness)
  })

  test("a session in ~/.agents/sessions does not make an empty Orca Codex home look current", () => {
    const { root, env: base } = sandbox()
    const home = base.HOME as string
    const env = { ...base, CODEX_HOME: "" }
    const main = repo(env, root)
    codexRollout(path.join(home, ".agents"), main, "shared")
    mkdirSync(path.join(home, ".config", "orca", "codex-runtime-home", "home", "sessions"), { recursive: true })
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out]).json
    expect(found.by_harness).toEqual({ codex: { sessions: 1, subagents: 0 } })
    expect(found.stores_to_find.map((s: { harness: string }) => s.harness)).toEqual(["codex", "claude"])
  })

  test("a known host app whose store moved is listed under stores_to_find, even with the old store left behind", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const userdata = path.join(env.HOME as string, ".t3", "userdata")
    const store = path.join(userdata, "providers", "antigravity", "abc", "antigravity-acp")
    antigravityStore(store, [{ id: "aaaa9999", workspace: main, steps: agySteps }])
    const out = mkdtempSync(path.join(root, "run-"))
    const search = () => run(env, main, ["sessions", "--days", "7", "--out", out]).json

    const fresh = search()
    expect(fresh.by_harness).toEqual({ antigravity: { sessions: 1, subagents: 0 } })
    expect(fresh.stores_to_find).toEqual([])
    const old = new Date(Date.now() - 30 * 86_400_000)
    utimesSync(path.join(store, "conversation_summaries.db"), old, old)
    expect(search().stores_to_find).toMatchObject([{ app: "T3 Code", harness: "antigravity" }])
  })

  test("--store pi=DIR is searched even when the caller sets PI_CODING_AGENT_SESSION_DIR", () => {
    const { root, env: base } = sandbox()
    const main = repo(base, root)
    const moved = path.join(root, "host-app", "pi")
    const bucket = path.join(moved, "sessions", `--${main.replace(/^\//, "").replaceAll("/", "-")}--`)
    mkdirSync(bucket, { recursive: true })
    writeFileSync(
      path.join(bucket, "s.jsonl"),
      readFileSync(path.join(__dirname, "../fixtures/session-history/pi-session.jsonl"), "utf8").replaceAll("/Users/test/Code/my-repo", main),
    )
    const elsewhere = path.join(root, "elsewhere")
    mkdirSync(elsewhere)
    const env = { ...base, PI_CODING_AGENT_DIR: path.join(root, "empty"), PI_CODING_AGENT_SESSION_DIR: elsewhere }
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `pi=${moved}`])
    expect(found.code).toBe(0)
    expect(found.json.by_harness).toEqual({ pi: { sessions: 1, subagents: 0 } })
  })

  test.skipIf(process.platform !== "win32")("an Antigravity workspace URI with a drive letter matches the Windows checkout", () => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const store = path.join(root, "agy")
    antigravityStore(store, [{ id: "eeee5555", workspace: "@URI@", steps: agySteps }])
    const db = new Database(path.join(store, "conversation_summaries.db"))
    db.run("update conversation_summaries set workspace_uris = ?", [JSON.stringify([`file:///${main.replaceAll("\\", "/")}`])])
    db.close()
    const out = mkdtempSync(path.join(root, "run-"))

    const found = run(env, main, ["sessions", "--days", "7", "--out", out, "--store", `antigravity=${store}`])
    expect(found.json.by_harness).toEqual({ antigravity: { sessions: 1, subagents: 0 } })
  })

  test.each(["cursor=@DIR@", "claude=@DIR@/missing"])("--store %p is refused", (spec) => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const out = mkdtempSync(path.join(root, "run-"))
    expect(run(env, main, ["sessions", "--days", "7", "--out", out, "--store", spec.replaceAll("@DIR@", root)]).code).toBe(EXIT_INVALID)
  })

  test.each(["..", ".", "a/b"])("--run %p is refused", (name) => {
    const { root, env } = sandbox()
    const main = repo(env, root)
    const outside = path.join(root, "home", "CLAUDE.md")
    writeFileSync(outside, "x\n")
    const r = run(env, main, ["backup", "--run", name, "--file", outside])
    expect(r.code).toBe(EXIT_INVALID)
    expect(existsSync(path.join(main, ".context"))).toBe(false)
  })
})


test("metadata batches stay under the Windows command-line limit", () => {
  const probe = [
    "import importlib.util",
    `spec = importlib.util.spec_from_file_location("rs", ${JSON.stringify(SCRIPT)})`,
    "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
    "paths = [f'C:\\\\Users\\\\example user\\\\AppData\\\\Roaming\\\\compound-engineering\\\\sessions\\\\2026-12-20\\\\session-{i:04d}.jsonl' for i in range(400)]",
    "command = ['-I', 'extract-metadata.py', '--no-ancestor', '--cwd', 'C:\\\\Users\\\\example user\\\\repo']",
    "batches = list(m.metadata_batches(paths, command))",
    "assert [p for b in batches for p in b] == paths",
    "assert all(len(m.sys.executable) + 1 + sum(len(a) + 1 for a in command) + 256 + sum(len(p) + 3 for p in b) <= m.METADATA_ARG_BUDGET for b in batches)",
    "assert len(batches) > 1",
  ].join("\n")
  const r = spawnSync("python3", ["-c", probe], { encoding: "utf8" })
  expect(r.status, r.stderr).toBe(0)
})
