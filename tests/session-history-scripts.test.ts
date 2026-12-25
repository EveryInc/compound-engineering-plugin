import { describe, expect, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"

const SCRIPTS_DIR = path.join(
  __dirname,
  "../skills/ce-compound/scripts/session-history"
)
const FIXTURES_DIR = path.join(__dirname, "fixtures/session-history")

async function runScript(
  scriptName: string,
  args: string[] = [],
  stdin?: string,
  env?: Record<string, string>
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const scriptPath = path.join(SCRIPTS_DIR, scriptName)
  const proc = Bun.spawn(["python3", scriptPath, ...args], {
    stdin: stdin ? new TextEncoder().encode(stdin) : undefined,
    stdout: "pipe",
    stderr: "pipe",
    ...(env ? { env: { ...process.env, ...env } } : {}),
  })
  const stdout = await new Response(proc.stdout).text()
  const stderr = await new Response(proc.stderr).text()
  const exitCode = await proc.exited
  return { stdout, stderr, exitCode }
}

async function writeFixture(targetPath: string, fixtureName: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(targetPath), { recursive: true })
  const fixture = await Bun.file(path.join(FIXTURES_DIR, fixtureName)).text()
  await fs.promises.writeFile(targetPath, fixture)
}

function parseJsonLines(output: string): any[] {
  return output
    .trim()
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
}

function createBranchedPiSession(): string {
  const lines = [
    {
      type: "session",
      version: 3,
      id: "test-pi-branched-session",
      timestamp: "2026-04-07T09:00:00.000Z",
      cwd: "/Users/test/Code/my-repo",
    },
    {
      type: "message",
      id: "root-user",
      parentId: null,
      timestamp: "2026-04-07T09:01:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "fix the shared auth flow" }],
        timestamp: 1775542860000,
      },
    },
    {
      type: "message",
      id: "abandoned-user",
      parentId: "root-user",
      timestamp: "2026-04-07T09:02:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "abandoned_branch_keyword only" }],
        timestamp: 1775542920000,
      },
    },
    {
      type: "message",
      id: "abandoned-bash",
      parentId: "abandoned-user",
      timestamp: "2026-04-07T09:02:10.000Z",
      message: {
        role: "bashExecution",
        command: "bun test abandoned-branch.test.ts",
        output: "abandoned branch failed",
        exitCode: 1,
        cancelled: false,
        timestamp: 1775542930000,
      },
    },
    {
      type: "message",
      id: "active-user",
      parentId: "root-user",
      timestamp: "2026-04-07T09:03:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "active_branch_keyword only" }],
        timestamp: 1775542980000,
      },
    },
    {
      type: "message",
      id: "active-bash",
      parentId: "active-user",
      timestamp: "2026-04-07T09:03:10.000Z",
      message: {
        role: "bashExecution",
        command: "bun test active-branch.test.ts",
        output: "active branch failed",
        exitCode: 1,
        cancelled: false,
        timestamp: 1775542990000,
      },
    },
  ]
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`
}

function createPiSummaryContextSession(): string {
  const lines = [
    {
      type: "session",
      version: 3,
      id: "test-pi-summary-session",
      timestamp: "2026-04-07T09:00:00.000Z",
      cwd: "/Users/test/Code/my-repo",
    },
    {
      type: "message",
      id: "old-user",
      parentId: null,
      timestamp: "2026-04-07T09:01:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "old_compacted_keyword only" }],
        timestamp: 1775542860000,
      },
    },
    {
      type: "message",
      id: "old-bash",
      parentId: "old-user",
      timestamp: "2026-04-07T09:02:30.000Z",
      message: {
        role: "bashExecution",
        command: "bun test old-compacted.test.ts",
        output: "old compacted failure",
        exitCode: 1,
        cancelled: false,
        timestamp: 1775542950000,
      },
    },
    {
      type: "message",
      id: "kept-user",
      parentId: "old-bash",
      timestamp: "2026-04-07T09:02:40.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "kept_after_compaction_keyword only" }],
        timestamp: 1775542960000,
      },
    },
    {
      type: "compaction",
      id: "compact1",
      parentId: "kept-user",
      timestamp: "2026-04-07T09:03:00.000Z",
      summary: "compaction_summary_keyword survived in summary",
      firstKeptEntryId: "kept-user",
      tokensBefore: 50000,
    },
    {
      type: "branch_summary",
      id: "branch-summary1",
      parentId: "compact1",
      timestamp: "2026-04-07T09:04:00.000Z",
      fromId: "abandoned-user",
      summary: "branch_summary_keyword from the abandoned path",
    },
    {
      type: "custom_message",
      id: "custom-message1",
      parentId: "branch-summary1",
      timestamp: "2026-04-07T09:05:00.000Z",
      customType: "test-extension",
      content: [{ type: "text", text: "custom_message_keyword injected context" }],
      display: true,
    },
  ]
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`
}

function createPiToolCallAndCustomSession(): string {
  const lines = [
    {
      type: "session",
      version: 3,
      id: "test-pi-toolcall-custom-session",
      timestamp: "2026-04-07T09:00:00.000Z",
      cwd: "/Users/test/Code/my-repo",
    },
    {
      type: "message",
      id: "user1",
      parentId: null,
      timestamp: "2026-04-07T09:01:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "please check the failing auth flow" }],
        timestamp: 1775542860000,
      },
    },
    {
      type: "message",
      id: "assistant-tool",
      parentId: "user1",
      timestamp: "2026-04-07T09:02:00.000Z",
      message: {
        role: "assistant",
        content: [
          {
            type: "toolCall",
            id: "toolu_pi_1",
            name: "bash",
            arguments: {
              command: "bun test tests/auth-expiry.test.ts",
            },
          },
          {
            type: "toolCall",
            id: "toolu_pi_2",
            name: "readFile",
            arguments: {
              path: "src/auth/session-expiry.ts",
            },
          },
        ],
        timestamp: 1775542920000,
      },
    },
    {
      type: "message",
      id: "custom1",
      parentId: "assistant-tool",
      timestamp: "2026-04-07T09:03:00.000Z",
      message: {
        role: "custom",
        content: [
          {
            type: "text",
            text: "custom_role_keyword extension-injected context",
          },
        ],
        timestamp: 1775542980000,
      },
    },
  ]
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`
}

// ---------------------------------------------------------------------------
// extract-metadata.py
// ---------------------------------------------------------------------------
describe("extract-metadata", () => {
  test("detects Claude Code platform and extracts branch", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "claude-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const session = lines.find((l) => !l._meta)
    expect(session.platform).toBe("claude")
    expect(session.branch).toBe("feat/auth-fix")
    expect(session.session).toBe("test-claude-session-1")
    expect(session.ts).toContain("2026-04-05")
    expect(session.cwd).toBe("/Users/test/Code/my-repo")
  })

  test("detects Codex platform and extracts CWD", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "codex-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const session = lines.find((l) => !l._meta)
    expect(session.platform).toBe("codex")
    expect(session.cwd).toBe("/Users/test/Code/my-repo")
    expect(session.model).toBe("gpt-5.4")
    expect(session.session).toBe("test-codex-session-1")
  })

  test("detects Cursor platform", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "cursor-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const session = lines.find((l) => !l._meta)
    expect(session.platform).toBe("cursor")
  })

  test("detects Pi platform and extracts CWD", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "pi-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const session = lines.find((l) => !l._meta)
    expect(session.platform).toBe("pi")
    expect(session.cwd).toBe("/Users/test/Code/my-repo")
    expect(session.session).toBe("test-pi-session-1")
    expect(session.ts).toContain("2026-04-07")
    expect(session.last_ts).toContain("2026-04-07T09:01:20")
  })

  test("detects omp title-slot shape as omp, not pi", async () => {
    // omp files physically begin with a type:'title' slot line before the
    // pi-shaped session header; try_omp runs before try_pi so the file must
    // not fall through to the pi detector.
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "omp-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const session = lines.find((l) => !l._meta)
    expect(session.platform).toBe("omp")
    expect(session.cwd).toBe("/Users/test/Code/my-repo")
    expect(session.session).toBe("test-omp-session-1")
    expect(session.ts).toContain("2026-04-07")
    expect(session.last_ts).toContain("2026-04-07T09:01:20")
  })

  test("batch mode processes multiple files", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "claude-session.jsonl"),
      path.join(FIXTURES_DIR, "codex-session.jsonl"),
      path.join(FIXTURES_DIR, "cursor-session.jsonl"),
      path.join(FIXTURES_DIR, "pi-session.jsonl"),
      path.join(FIXTURES_DIR, "omp-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const meta = lines.find((l) => l._meta)
    expect(meta.files_processed).toBe(5)
    expect(meta.parse_errors).toBe(0)
    const platforms = lines.filter((l) => !l._meta).map((l) => l.platform)
    expect(platforms).toContain("claude")
    expect(platforms).toContain("codex")
    expect(platforms).toContain("cursor")
    expect(platforms).toContain("pi")
    expect(platforms).toContain("omp")
  })

  test("detects Claude sessions whose metadata preamble exceeds 25 records", async () => {
    // Issue #1727: resumed Claude Code sessions front-load dozens of
    // non-message records (queue-operation, system, hook, file-history-snapshot,
    // ...) before the first user record that carries gitBranch. A scan capped
    // at the first 25 lines drops the session and reports it as a parse error.
    const preamble = [
      ...Array(10).fill("queue-operation"),
      ...Array(10).fill("system"),
      ...Array(10).fill("hook"),
    ]
      .map((t) => JSON.stringify({ type: t, value: "x" }))
      .join("\n")
    const base = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-resumed-meta-"))
    const file = path.join(dir, "session.jsonl")
    fs.writeFileSync(file, preamble + "\n" + base)
    try {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [file])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const session = lines.find((l) => !l._meta)
      expect(session.platform).toBe("claude")
      expect(session.branch).toBe("feat/auth-fix")
      const meta = lines.find((l) => l._meta)
      expect(meta.files_processed).toBe(1)
      expect(meta.parse_errors).toBe(0)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("counts files with no recognizable metadata separately from parse errors", async () => {
    // Issue #1727: a readable file that matches no platform is not a parse
    // error. parse_errors is reserved for files that could not be read.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-nometa-"))
    const file = path.join(dir, "session.jsonl")
    fs.writeFileSync(file, JSON.stringify({ type: "unknown" }) + "\n")
    try {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [file])
      expect(exitCode).toBe(0)
      const meta = parseJsonLines(stdout).find((l) => l._meta)
      expect(meta.files_processed).toBe(1)
      expect(meta.parse_errors).toBe(0)
      expect(meta.files_without_metadata).toBe(1)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("--cwd-filter excludes non-matching Codex sessions", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "other-repo",
      path.join(FIXTURES_DIR, "codex-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const meta = lines.find((l) => l._meta)
    expect(meta.filtered_by_cwd).toBe(1)
    const sessions = lines.filter((l) => !l._meta)
    expect(sessions.length).toBe(0)
  })

  test("--cwd-filter keeps matching Codex sessions", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "my-repo",
      path.join(FIXTURES_DIR, "codex-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const sessions = lines.filter((l) => !l._meta)
    expect(sessions.length).toBe(1)
    expect(sessions[0].cwd).toContain("my-repo")
  })

  test("--cwd-filter keeps matching Pi sessions", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "my-repo",
      path.join(FIXTURES_DIR, "pi-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const sessions = lines.filter((l) => !l._meta)
    expect(sessions.length).toBe(1)
    expect(sessions[0].cwd).toContain("my-repo")
  })

  async function extractWithCwd(
    fixture: string,
    sessionCwd: string,
    cwdFilter: string
  ) {
    const tempDir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "cwd-filter-")
    )
    const sessionPath = path.join(tempDir, path.basename(fixture))
    try {
      const body = (await Bun.file(
        path.join(FIXTURES_DIR, fixture)
      ).text()).replace(
        '"cwd":"/Users/test/Code/my-repo"',
        `"cwd":"${sessionCwd}"`
      )
      await fs.promises.writeFile(sessionPath, body)
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--cwd-filter",
        cwdFilter,
        sessionPath,
      ])
      return { exitCode, lines: parseJsonLines(stdout) }
    } finally {
      await fs.promises.rm(tempDir, { recursive: true, force: true })
    }
  }

  const cwdFilterCases = [
    {
      name: "keeps Claude sessions whose cwd is an ancestor of the repo",
      fixture: "claude-session.jsonl",
      cwd: "/Users/test/Code",
      filter: "/Users/test/Code/my-repo",
      keep: "/Users/test/Code",
    },
    {
      name: "keeps Claude sessions whose cwd is inside the repo",
      fixture: "claude-session.jsonl",
      cwd: "/Users/test/Code/my-repo/packages/app",
      filter: "/Users/test/Code/my-repo",
      keep: "/Users/test/Code/my-repo/packages/app",
    },
    {
      name: "excludes sibling Claude repos when given an absolute repo root",
      fixture: "claude-session.jsonl",
      cwd: "/Users/test/Code/my-repo-old",
      filter: "/Users/test/Code/my-repo",
      keep: null,
    },
    {
      name: "basename match uses path-component boundaries",
      fixture: "codex-session.jsonl",
      cwd: "/Users/test/Code/my-repo-old",
      filter: "my-repo",
      keep: null,
    },
    {
      name: "excludes sibling Pi repos when given an absolute repo root",
      fixture: "pi-session.jsonl",
      cwd: "/Users/test/Code/my-repo-old",
      filter: "/Users/test/Code/my-repo",
      keep: null,
    },
    {
      name: "treats Windows drive paths as case-insensitive",
      fixture: "claude-session.jsonl",
      cwd: "C:/Users/Me/Repo",
      filter: "c:/users/me/repo",
      keep: "C:/Users/Me/Repo",
    },
  ] as const

  for (const cse of cwdFilterCases) {
    test(`--cwd-filter ${cse.name}`, async () => {
      const { exitCode, lines } = await extractWithCwd(
        cse.fixture,
        cse.cwd,
        cse.filter
      )
      expect(exitCode).toBe(0)
      const sessions = lines.filter((l) => !l._meta)
      if (cse.keep) {
        expect(sessions.length).toBe(1)
        expect(sessions[0].cwd).toBe(cse.keep)
      } else {
        expect(sessions.length).toBe(0)
        expect(lines.find((l) => l._meta).filtered_by_cwd).toBe(1)
      }
    })
  }

  test("--cwd-filter drops Claude sessions that have no recorded cwd", async () => {
    const tempDir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), "claude-no-cwd-")
    )
    const sessionPath = path.join(tempDir, "claude-session.jsonl")
    try {
      const body = (await Bun.file(
        path.join(FIXTURES_DIR, "claude-session.jsonl")
      ).text()).replace(',"cwd":"/Users/test/Code/my-repo"', "")
      await fs.promises.writeFile(sessionPath, body)
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--cwd-filter",
        "/Users/test/Code/my-repo",
        sessionPath,
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      expect(lines.filter((l) => !l._meta).length).toBe(0)
      expect(lines.find((l) => l._meta).filtered_by_cwd).toBe(1)
    } finally {
      await fs.promises.rm(tempDir, { recursive: true, force: true })
    }
  })

  test("--cwd-filter still keeps Cursor sessions that have no cwd", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "/Users/test/Code/my-repo",
      path.join(FIXTURES_DIR, "cursor-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    expect(lines.filter((l) => !l._meta).length).toBe(1)
  })

  test("names the parent of a Codex child rollout in parent_session", async () => {
    const { stdout, exitCode } = await runScript("extract-metadata.py", [
      path.join(FIXTURES_DIR, "codex-child-session.jsonl"),
      path.join(FIXTURES_DIR, "codex-session.jsonl"),
    ])
    expect(exitCode).toBe(0)
    const sessions = parseJsonLines(stdout).filter((l) => !l._meta)
    const child = sessions.find((s) => s.session === "test-codex-child-1")
    const plain = sessions.find((s) => s.session === "test-codex-session-1")
    expect(child.parent_session).toBe("test-codex-session-1")
    expect(plain).not.toHaveProperty("parent_session")
  })

  describe("multiple roots and ancestor-only sessions", () => {
    const MAIN = "/Users/test/Code/my-repo"
    const WORKTREE = "/Users/test/.worktrees/feature-x"

    async function extractSessions(
      sessions: { name: string; cwd: string; scrubRepoPaths?: boolean }[],
      flags: string[]
    ) {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "cwd-roots-")
      )
      try {
        const fixture = await Bun.file(
          path.join(FIXTURES_DIR, "claude-session.jsonl")
        ).text()
        const files: string[] = []
        for (const s of sessions) {
          let body = fixture
          if (s.scrubRepoPaths) {
            body = body.replaceAll(`${MAIN}/`, "/Users/test/scratch/")
          }
          body = body
            .replace(`"cwd":"${MAIN}"`, `"cwd":"${s.cwd}"`)
            .replace(
              '"sessionId":"test-claude-session-1"',
              `"sessionId":"${s.name}"`
            )
          const file = path.join(tempDir, `${s.name}.jsonl`)
          await fs.promises.writeFile(file, body)
          files.push(file)
        }
        const { stdout, exitCode } = await runScript("extract-metadata.py", [
          ...flags,
          ...files,
        ])
        expect(exitCode).toBe(0)
        const lines = parseJsonLines(stdout)
        return {
          kept: lines.filter((l) => !l._meta).map((l) => l.session).sort(),
          meta: lines.find((l) => l._meta),
        }
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    }

    test("repeated --cwd-filter keeps sessions under any root and drops a sibling repo", async () => {
      const { kept, meta } = await extractSessions(
        [
          { name: "main", cwd: MAIN },
          { name: "worktree", cwd: `${WORKTREE}/packages/app` },
          { name: "sibling", cwd: "/Users/test/Code/my-repo-old" },
        ],
        ["--cwd-filter", MAIN, "--cwd-filter", WORKTREE]
      )
      expect(kept).toEqual(["main", "worktree"])
      expect(meta.filtered_by_cwd).toBe(1)
    })

    test("--no-ancestor drops an ancestor-cwd session whose content never names the repo", async () => {
      const session = { name: "home", cwd: "/Users/test", scrubRepoPaths: true }
      const without = await extractSessions([session], ["--cwd-filter", MAIN])
      expect(without.kept).toEqual(["home"])

      const withFlag = await extractSessions(
        [session],
        ["--cwd-filter", MAIN, "--no-ancestor"]
      )
      expect(withFlag.kept).toEqual([])
      expect(withFlag.meta.filtered_by_cwd).toBe(1)
    })

    test("--no-ancestor keeps an ancestor-cwd session that edits a file inside the repo", async () => {
      const { kept } = await extractSessions(
        [
          { name: "home-edits-repo", cwd: "/Users/test" },
          { name: "main", cwd: MAIN },
        ],
        ["--cwd-filter", MAIN, "--cwd-filter", WORKTREE, "--no-ancestor"]
      )
      expect(kept).toEqual(["home-edits-repo", "main"])
    })

    test("--no-ancestor matches a Windows repo path written with JSON-escaped backslashes and other casing", async () => {
      const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "ancestor-win-"))
      try {
        const rollout = (name: string, mentioned: string) =>
          [
            { timestamp: "2026-04-06T14:00:00.000Z", type: "session_meta", payload: { id: name, timestamp: "2026-04-06T14:00:00.000Z", cwd: "C:\\Users\\Test", originator: "codex_cli_rs", source: "cli" } },
            { timestamp: "2026-04-06T14:00:02.000Z", type: "event_msg", payload: { type: "user_message", message: `fix ${mentioned}` } },
          ].map((l) => JSON.stringify(l)).join("\n") + "\n"
        const edits = path.join(tempDir, "edits.jsonl")
        const elsewhere = path.join(tempDir, "elsewhere.jsonl")
        await fs.promises.writeFile(edits, rollout("edits", "c:\\users\\test\\repo\\src\\main.py"))
        await fs.promises.writeFile(elsewhere, rollout("elsewhere", "C:\\Users\\Test\\RepoOld\\src\\main.py"))
        const { stdout, exitCode } = await runScript("extract-metadata.py", [
          "--cwd-filter", "C:\\Users\\Test\\Repo", "--no-ancestor", edits, elsewhere,
        ])
        expect(exitCode).toBe(0)
        const kept = parseJsonLines(stdout).filter((l) => !l._meta).map((l) => l.session)
        expect(kept).toEqual(["edits"])
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })
  })

  test("reports clean zero-file result for empty stdin", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-metadata.py",
      [],
      ""
    )
    expect(exitCode).toBe(0)
    const lines = parseJsonLines(stdout)
    const meta = lines.find((l) => l._meta)
    expect(meta.files_processed).toBe(0)
    expect(meta.parse_errors).toBe(0)
  })

  // --keyword mode: opt-in full-file content scan. When set, sessions with zero
  // matches are excluded and each emitted session line carries match_count plus
  // per-keyword counts so the caller can rank candidates without re-scanning.
  describe("--keyword mode", () => {
    test("filters to sessions matching a single keyword", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "middleware",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
        path.join(FIXTURES_DIR, "codex-session.jsonl"),
        path.join(FIXTURES_DIR, "cursor-session.jsonl"),
        path.join(FIXTURES_DIR, "pi-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      // All four fixtures mention middleware.
      expect(sessions.length).toBe(4)
      for (const session of sessions) {
        expect(session.match_count).toBeGreaterThan(0)
        expect(session.keyword_matches.middleware).toBeGreaterThan(0)
      }
    })

    test("excludes sessions with zero matches and counts them in _meta", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "no_such_token_xyz_42",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
        path.join(FIXTURES_DIR, "codex-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(0)
      const meta = lines.find((l) => l._meta)
      expect(meta.files_processed).toBe(2)
      expect(meta.files_matched).toBe(0)
    })

    test("supports multiple comma-separated keywords with OR semantics", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "auth,no_such_token_xyz_42",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(1)
      expect(sessions[0].keyword_matches.auth).toBeGreaterThan(0)
      expect(sessions[0].keyword_matches.no_such_token_xyz_42).toBe(0)
    })

    test("keyword match is case-insensitive", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "AUTH",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(1)
      expect(sessions[0].keyword_matches.AUTH).toBeGreaterThan(0)
    })

    test("Pi bashExecution commands are searchable but output is not", async () => {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "pi-bash-keyword-")
      )
      const sessionPath = path.join(tempDir, "pi-bash-session.jsonl")
      const lines = [
        {
          type: "session",
          version: 3,
          id: "test-pi-bash-session",
          timestamp: "2026-04-07T09:00:00.000Z",
          cwd: "/Users/test/Code/my-repo",
        },
        {
          type: "message",
          id: "msg1",
          parentId: null,
          timestamp: "2026-04-07T09:01:00.000Z",
          message: {
            role: "bashExecution",
            command: "bun test tests/auth.test.ts",
            output: "do_not_index_tool_output_token",
            exitCode: 0,
            cancelled: false,
            timestamp: 1775542860000,
          },
        },
      ]

      try {
        await fs.promises.writeFile(
          sessionPath,
          `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`
        )

        const commandResult = await runScript("extract-metadata.py", [
          "--keyword",
          "auth.test.ts",
          sessionPath,
        ])
        expect(commandResult.exitCode).toBe(0)
        const commandLines = parseJsonLines(commandResult.stdout)
        const commandSessions = commandLines.filter((l) => !l._meta)
        expect(commandSessions.length).toBe(1)
        expect(commandSessions[0].keyword_matches["auth.test.ts"]).toBe(1)

        const outputResult = await runScript("extract-metadata.py", [
          "--keyword",
          "do_not_index_tool_output_token",
          sessionPath,
        ])
        expect(outputResult.exitCode).toBe(0)
        const outputLines = parseJsonLines(outputResult.stdout)
        expect(outputLines.filter((l) => !l._meta).length).toBe(0)
        expect(outputLines.find((l) => l._meta).files_matched).toBe(0)
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })

    test("Pi assistant toolCall targets are searchable", async () => {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "pi-toolcall-keyword-")
      )
      const sessionPath = path.join(tempDir, "pi-toolcall-session.jsonl")

      try {
        await fs.promises.writeFile(
          sessionPath,
          createPiToolCallAndCustomSession()
        )

        for (const keyword of ["auth-expiry.test.ts", "session-expiry.ts"]) {
          const { stdout, exitCode } = await runScript("extract-metadata.py", [
            "--keyword",
            keyword,
            sessionPath,
          ])
          expect(exitCode).toBe(0)
          const lines = parseJsonLines(stdout)
          expect(lines.filter((l) => !l._meta).length).toBe(1)
          expect(lines.find((l) => l._meta).files_matched).toBe(1)
        }
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })

    test("Pi custom-role message content is searchable", async () => {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "pi-custom-keyword-")
      )
      const sessionPath = path.join(tempDir, "pi-custom-session.jsonl")

      try {
        await fs.promises.writeFile(
          sessionPath,
          createPiToolCallAndCustomSession()
        )

        const { stdout, exitCode } = await runScript("extract-metadata.py", [
          "--keyword",
          "custom_role_keyword",
          sessionPath,
        ])
        expect(exitCode).toBe(0)
        const lines = parseJsonLines(stdout)
        expect(lines.filter((l) => !l._meta).length).toBe(1)
        expect(lines.find((l) => l._meta).files_matched).toBe(1)
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })

    test("Pi keyword matching only scans the active branch", async () => {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "pi-branch-keyword-")
      )
      const sessionPath = path.join(tempDir, "pi-branched-session.jsonl")

      try {
        await fs.promises.writeFile(sessionPath, createBranchedPiSession())

        const activeResult = await runScript("extract-metadata.py", [
          "--keyword",
          "active_branch_keyword",
          sessionPath,
        ])
        expect(activeResult.exitCode).toBe(0)
        const activeLines = parseJsonLines(activeResult.stdout)
        expect(activeLines.filter((l) => !l._meta).length).toBe(1)
        expect(activeLines.find((l) => l._meta).files_matched).toBe(1)

        const abandonedResult = await runScript("extract-metadata.py", [
          "--keyword",
          "abandoned_branch_keyword",
          sessionPath,
        ])
        expect(abandonedResult.exitCode).toBe(0)
        const abandonedLines = parseJsonLines(abandonedResult.stdout)
        expect(abandonedLines.filter((l) => !l._meta).length).toBe(0)
        expect(abandonedLines.find((l) => l._meta).files_matched).toBe(0)
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })

    test("Pi keyword matching scans context summaries and honors compaction firstKeptEntryId", async () => {
      const tempDir = await fs.promises.mkdtemp(
        path.join(os.tmpdir(), "pi-summary-keyword-")
      )
      const sessionPath = path.join(tempDir, "pi-summary-session.jsonl")

      try {
        await fs.promises.writeFile(sessionPath, createPiSummaryContextSession())

        for (const keyword of [
          "compaction_summary_keyword",
          "branch_summary_keyword",
          "custom_message_keyword",
          "kept_after_compaction_keyword",
        ]) {
          const { stdout, exitCode } = await runScript("extract-metadata.py", [
            "--keyword",
            keyword,
            sessionPath,
          ])
          expect(exitCode).toBe(0)
          const lines = parseJsonLines(stdout)
          expect(lines.filter((l) => !l._meta).length).toBe(1)
          expect(lines.find((l) => l._meta).files_matched).toBe(1)
        }

        const compactedResult = await runScript("extract-metadata.py", [
          "--keyword",
          "old_compacted_keyword",
          sessionPath,
        ])
        expect(compactedResult.exitCode).toBe(0)
        const compactedLines = parseJsonLines(compactedResult.stdout)
        expect(compactedLines.filter((l) => !l._meta).length).toBe(0)
        expect(compactedLines.find((l) => l._meta).files_matched).toBe(0)
      } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true })
      }
    })

    test("emits files_matched in _meta and preserves files_processed", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "middleware",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
        path.join(FIXTURES_DIR, "codex-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const meta = lines.find((l) => l._meta)
      expect(meta.files_processed).toBe(2)
      expect(meta.files_matched).toBe(2)
      expect(meta.parse_errors).toBe(0)
    })

    test("without --keyword, output shape is unchanged (no match_count field)", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const session = lines.find((l) => !l._meta)
      expect(session.match_count).toBeUndefined()
      expect(session.keyword_matches).toBeUndefined()
      const meta = lines.find((l) => l._meta)
      expect(meta.files_matched).toBeUndefined()
    })

    // Content-only scanning: --keyword must match against user/assistant text,
    // not JSONL metadata fields or tool-call internals. Otherwise common topic
    // words like "session" false-positive on every file via sessionId.
    test("does not match JSONL metadata field names", async () => {
      // sessionId, gitBranch, uuid, parentUuid, timestamp are JSONL field names
      // present in every Claude session file. None should match.
      for (const metaToken of ["sessionId", "gitBranch", "parentUuid"]) {
        const { stdout, exitCode } = await runScript("extract-metadata.py", [
          "--keyword",
          metaToken,
          path.join(FIXTURES_DIR, "claude-session.jsonl"),
        ])
        expect(exitCode).toBe(0)
        const lines = parseJsonLines(stdout)
        const sessions = lines.filter((l) => !l._meta)
        if (sessions.length > 0) {
          expect(sessions[0].keyword_matches[metaToken]).toBe(0)
        }
      }
    })

    test("does not match against tool_use names or tool inputs", async () => {
      // The Claude fixture invokes Read and Edit tools. Those tool names should
      // not produce matches — they are tool-call internals, not user content.
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "Edit",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      // Either excluded entirely (zero match) or match_count: 0
      if (sessions.length > 0) {
        expect(sessions[0].keyword_matches.Edit).toBe(0)
      }
    })

    test("does not match Codex system_instruction wrapper text", async () => {
      // The Codex fixture's first user message is wrapped in
      // <system_instruction>You are working inside Conductor.</system_instruction>
      // which is Codex/Conductor boilerplate, not user-authored content.
      // "Conductor" only appears inside that wrapper, so it must not match.
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "Conductor",
        path.join(FIXTURES_DIR, "codex-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      // Either excluded entirely (zero match) or match_count: 0
      if (sessions.length > 0) {
        expect(sessions[0].keyword_matches.Conductor).toBe(0)
      }
    })

    test("--keyword matches a Codex user turn recorded as an item_completed UserMessage", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "invoice rounding",
        path.join(FIXTURES_DIR, "codex-items-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const sessions = parseJsonLines(stdout).filter((l) => !l._meta)
      expect(sessions[0].keyword_matches["invoice rounding"]).toBe(1)
    })

    test("--cwd-filter is applied before keyword scan (skips full-file scan for filtered sessions)", async () => {
      // Codex discovery returns sessions across all repos, so --cwd-filter
      // must be evaluated before the expensive full-file keyword scan to
      // avoid scanning sessions that are immediately discarded. Verify the
      // observable contract: a session that fails --cwd-filter is counted
      // in filtered_by_cwd and never reaches the keyword filter, so
      // files_matched stays 0 even though --keyword was supplied.
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--cwd-filter",
        "other-repo",
        "--keyword",
        "auth",
        path.join(FIXTURES_DIR, "codex-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(0)
      const meta = lines.find((l) => l._meta)
      expect(meta.filtered_by_cwd).toBe(1)
      expect(meta.files_matched).toBe(0)
    })

    test("empty input with --keyword still emits files_matched: 0", async () => {
      // The empty-stdin (xargs-empty) branch must include files_matched when
      // --keyword is supplied, so callers relying on its presence to short-
      // circuit in zero-match scans get a consistent shape.
      const { stdout, exitCode } = await runScript(
        "extract-metadata.py",
        ["--keyword", "anything"],
        ""
      )
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const meta = lines.find((l) => l._meta)
      expect(meta.files_processed).toBe(0)
      expect(meta.parse_errors).toBe(0)
      expect(meta.files_matched).toBe(0)
    })

    test("matches against actual user/assistant content", async () => {
      // The Claude fixture's first user message says "fix the auth bug" and
      // assistant text mentions "auth module" and "middleware". These ARE
      // user-visible content and must match.
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "auth",
        path.join(FIXTURES_DIR, "claude-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(1)
      expect(sessions[0].keyword_matches.auth).toBeGreaterThan(0)
    })

    test("matches Pi string-form user content", async () => {
      const { stdout, exitCode } = await runScript("extract-metadata.py", [
        "--keyword",
        "expiry",
        path.join(FIXTURES_DIR, "pi-session.jsonl"),
      ])
      expect(exitCode).toBe(0)
      const lines = parseJsonLines(stdout)
      const sessions = lines.filter((l) => !l._meta)
      expect(sessions.length).toBe(1)
      expect(sessions[0].keyword_matches.expiry).toBeGreaterThan(0)
    })
  })
})

// ---------------------------------------------------------------------------
// extract-skeleton.py
// ---------------------------------------------------------------------------
describe("extract-skeleton", () => {
  test("extracts Claude user and assistant messages", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[user] fix the auth bug")
    expect(stdout).toContain("[assistant] I'll investigate the auth module.")
    expect(stdout).toContain(
      "[assistant] The middleware fix is applied and working."
    )
  })

  test("extracts Claude tool calls with targets", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).toContain("[tool] Read")
    expect(stdout).toContain("auth.ts")
  })

  test("detects Claude sessions whose metadata preamble exceeds ten records", async () => {
    // Issue #923: current Claude Code session files front-load more than ten
    // non-message metadata records (last-prompt, custom-title, attachments,
    // ...) before the first user/assistant record. Detection must keep
    // scanning until a decisive record appears — a scan capped at the first
    // ten lines misroutes these sessions to the codex handler and returns an
    // empty skeleton with parse_errors: 0.
    const preamble = [
      "last-prompt",
      "custom-title",
      "agent-name",
      "mode",
      "permission-mode",
      "attachment",
      "attachment",
      "attachment",
      "attachment",
      "attachment",
      "attachment",
      "attachment",
    ]
      .map((t) => JSON.stringify({ type: t, value: "x" }))
      .join("\n")
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      preamble + "\n" + fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[user] fix the auth bug")
    expect(stdout).toContain("[assistant] I'll investigate the auth module.")
  })

  test("strips local-command-stdout from Claude output", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).not.toContain("local-command-stdout")
    expect(stdout).not.toContain("Server restarted")
  })

  test("strips task-notification from Claude output", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).not.toContain("task-notification")
    expect(stdout).not.toContain("abc123")
  })

  test("strips local-command-caveat from Claude output", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).not.toContain("local-command-caveat")
    expect(stdout).not.toContain("Caveat: The messages below")
  })

  test("extracts Codex user and assistant messages", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "codex-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).toContain("[user] Fix the auth bug in middleware")
    expect(stdout).not.toContain("system_instruction")
    expect(stdout).toContain(
      "[assistant] Reading the middleware file to understand the auth flow."
    )
  })

  test("deduplicates Codex function_call/exec_command_end", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "codex-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    // Should have exec results (from exec_command_end) but not function_call entries
    const toolLines = stdout
      .split("\n")
      .filter((l: string) => l.includes("[tool]"))
    // Each exec_command_end produces one tool line
    expect(toolLines.length).toBeGreaterThan(0)
    // function_call lines should NOT appear (they're skipped)
    expect(stdout).not.toContain("exec_command:")
  })

  test("keeps a Codex correction repeated in a later turn, but not one turn logged twice", async () => {
    const said = "No console.log in src, use the logger in src/log.js."
    const ev = (ts: string, payload: object) => JSON.stringify({ timestamp: ts, type: "event_msg", payload })
    const userItem = (turn: string, id: string) =>
      ({ type: "item_completed", turn_id: turn, item: { type: "UserMessage", id, content: [{ type: "text", text: said }] } })
    const lines = [
      JSON.stringify({ timestamp: "2026-11-06T17:00:00.000Z", type: "session_meta", payload: { id: "repeat", cwd: "/x" } }),
      ev("2026-11-06T17:00:01.000Z", { type: "task_started", turn_id: "t1" }),
      ev("2026-11-06T17:00:02.000Z", { type: "user_message", message: said }),
      ev("2026-11-06T17:00:02.100Z", userItem("t1", "u1")),
      ev("2026-11-06T17:05:00.000Z", { type: "task_started", turn_id: "t2" }),
      ev("2026-11-06T17:05:01.000Z", userItem("t2", "u2")),
    ]
    const { stdout } = await runScript("extract-skeleton.py", [], lines.join("\n"))
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.user).toBe(2)
  })

  test("extracts Codex item_completed user turns, commands, edits, and MCP calls", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "codex-items-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).toContain("[user] Fix the invoice rounding bug in the renderer")
    expect(stdout).not.toContain("AGENTS.md instructions")
    expect(stdout).toContain("exec cat src/render.js -> ok")
    expect(stdout).toContain("npm run test:unit -> error(exit 1)")
    expect(stdout).toContain("/Users/test/Code/my-repo/src/render.js")
    expect(stdout).toContain("mcp tracker.get_issue")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.user).toBe(1)
    expect(meta.tool).toBe(4)
    expect(meta.warning).toBeUndefined()
  })

  test("warns when a long session yields no tool calls", async () => {
    const lines = [
      JSON.stringify({ timestamp: "2026-11-06T17:00:00.000Z", type: "session_meta", payload: { id: "fmt", cwd: "/x" } }),
      ...Array.from({ length: 220 }, (_, i) =>
        JSON.stringify({ timestamp: "2026-11-06T17:00:01.000Z", type: "event_msg", payload: { type: "future_tool_event", n: i } })
      ),
    ]
    const { stdout } = await runScript("extract-skeleton.py", [], lines.join("\n"))
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.tool).toBe(0)
    expect(meta.warning).toContain("format may have changed")
  })

  test("extracts Cursor messages and strips user_query tags", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "cursor-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    expect(stdout).toContain("[user] Explain the auth middleware")
    expect(stdout).not.toContain("user_query")
    expect(stdout).toContain("[assistant] The auth middleware validates JWT")
  })

  test("skips Cursor [REDACTED] blocks", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "cursor-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    // [REDACTED] on its own should not appear as an assistant message
    const assistantLines = stdout
      .split("\n")
      .filter((l: string) => l.includes("[assistant]"))
    for (const line of assistantLines) {
      expect(line).not.toMatch(/\[assistant\]\s*\[REDACTED\]$/)
    }
  })

  test("extracts Pi user, assistant, and tool messages", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "pi-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[user] fix the auth bug in middleware")
    expect(stdout).toContain("[assistant] Let me look at the auth middleware.")
    expect(stdout).toContain("[assistant] Found the issue.")
    expect(stdout).toContain("[user] also add a regression test for the expiry check")
    expect(stdout).toContain("[tool] read /Users/test/Code/my-repo/src/auth.ts -> ok")
    expect(stdout).toContain("[tool] edit /Users/test/Code/my-repo/src/auth.ts -> error")
    expect(stdout).not.toContain("internal reasoning should not be extracted")
    expect(stdout).not.toContain("file contents here")
  })

  test("extracts omp user, assistant, and tool messages past the title slot", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "omp-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[user] fix the auth bug in middleware")
    expect(stdout).toContain("[assistant] Let me look at the auth middleware.")
    expect(stdout).toContain("[assistant] Found the issue.")
    expect(stdout).toContain("[user] also add a regression test for the expiry check")
    expect(stdout).toContain("[tool] read /Users/test/Code/my-repo/src/auth.ts -> ok")
    expect(stdout).toContain("[tool] edit /Users/test/Code/my-repo/src/auth.ts -> error")
    expect(stdout).not.toContain("internal reasoning should not be extracted")
    expect(stdout).not.toContain("file contents here")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.parse_errors).toBe(0)
  })

  test("extracts Pi bashExecution commands", async () => {
    const lines = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "test-pi-bash-session",
        timestamp: "2026-04-07T09:00:00.000Z",
        cwd: "/Users/test/Code/my-repo",
      }),
      JSON.stringify({
        type: "message",
        id: "bash1",
        parentId: null,
        timestamp: "2026-04-07T09:02:00.000Z",
        message: {
          role: "bashExecution",
          command: "bun test tests/session-history-scripts.test.ts",
          output: "56 pass\n0 fail",
          exitCode: 0,
          cancelled: false,
          truncated: false,
          timestamp: 1775542920000,
        },
      }),
      JSON.stringify({
        type: "message",
        id: "bash2",
        parentId: "bash1",
        timestamp: "2026-04-07T09:03:00.000Z",
        message: {
          role: "bashExecution",
          command: "bun test tests/missing.test.ts",
          output: "1 test failed",
          exitCode: 1,
          cancelled: false,
          truncated: false,
          timestamp: 1775542980000,
        },
      }),
    ]
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[tool] bash bun test tests/session-history-scripts.test.ts -> ok")
    expect(stdout).toContain("[tool] bash bun test tests/missing.test.ts -> error(exit 1)")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.tool).toBe(2)
    expect(meta.parse_errors).toBe(0)
  })

  test("filters Pi skeleton extraction to the active branch", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      createBranchedPiSession()
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("fix the shared auth flow")
    expect(stdout).toContain("active_branch_keyword")
    expect(stdout).toContain("active-branch.test.ts")
    expect(stdout).not.toContain("abandoned_branch_keyword")
    expect(stdout).not.toContain("abandoned-branch.test.ts")
  })

  test("mirrors Pi compaction context in skeleton extraction", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      createPiSummaryContextSession()
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("compaction_summary_keyword")
    expect(stdout).toContain("branch_summary_keyword")
    expect(stdout).toContain("custom_message_keyword")
    expect(stdout).toContain("kept_after_compaction_keyword")
    expect(stdout).not.toContain("old_compacted_keyword")
    expect(stdout).not.toContain("old-compacted.test.ts")
    expect(stdout.indexOf("compaction_summary_keyword")).toBeLessThan(
      stdout.indexOf("kept_after_compaction_keyword")
    )
  })

  test("extracts Pi custom-role messages in skeleton output", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      createPiToolCallAndCustomSession()
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("custom_role_keyword")
  })

  test("outputs _meta with stats", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-skeleton.py", [], fixture)
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta._meta).toBe(true)
    expect(meta.user).toBeGreaterThan(0)
    expect(meta.assistant).toBeGreaterThan(0)
    expect(meta.parse_errors).toBe(0)
  })

  test("collapses 3+ consecutive same-tool calls", async () => {
    // Create a fixture with 4 consecutive Read calls
    const lines = [
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            { type: "text", text: "Reading multiple files." },
            {
              type: "tool_use",
              name: "Read",
              input: { file_path: "/a/file1.ts" },
            },
            {
              type: "tool_use",
              name: "Read",
              input: { file_path: "/a/file2.ts" },
            },
            {
              type: "tool_use",
              name: "Read",
              input: { file_path: "/a/file3.ts" },
            },
            {
              type: "tool_use",
              name: "Read",
              input: { file_path: "/a/file4.ts" },
            },
          ],
        },
        timestamp: "2026-04-05T10:00:00.000Z",
      }),
      JSON.stringify({
        type: "user",
        message: {
          role: "user",
          content: [
            { type: "tool_result", tool_use_id: "t1", is_error: false },
            { type: "tool_result", tool_use_id: "t2", is_error: false },
            { type: "tool_result", tool_use_id: "t3", is_error: false },
            { type: "tool_result", tool_use_id: "t4", is_error: false },
            { type: "text", text: "looks good" },
          ],
        },
        timestamp: "2026-04-05T10:00:01.000Z",
      }),
    ]
    const { stdout } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(stdout).toContain("[tools] 4x Read")
    expect(stdout).toContain("all ok")
  })

  // Regression: issue #805 — some Claude Code / MCP tool inputs put a dict in
  // fields the summarizer slices (`command`, `query`, `prompt`, `pattern`).
  // `dict[:80]` raises TypeError: unhashable type: 'slice'. The fix guards
  // every slice with isinstance(value, str); dict-shaped fields fall through
  // to the next candidate or empty target without crashing the extraction.
  test("does not crash when Claude tool input has a dict-shaped query", async () => {
    const lines = [
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "t1",
              name: "WebSearch",
              input: { query: { foo: "bar" } },
            },
          ],
        },
        timestamp: "2026-05-08T10:00:00.000Z",
      }),
    ]
    const { stdout, exitCode, stderr } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stderr).not.toContain("TypeError")
    expect(stdout).toContain("[tool] WebSearch")
    const metaLine = stdout.trim().split("\n").at(-1)!
    expect(JSON.parse(metaLine).parse_errors).toBe(0)
  })

  test("dict-shaped command/prompt/pattern fields do not crash and fall back to empty target", async () => {
    const lines = [
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "c1",
              name: "Bash",
              input: { command: { cmd: "ls" } },
            },
            {
              type: "tool_use",
              id: "p1",
              name: "Task",
              input: { prompt: { description: "x" } },
            },
            {
              type: "tool_use",
              id: "g1",
              name: "Grep",
              input: { pattern: { regex: "foo" } },
            },
          ],
        },
        timestamp: "2026-05-08T10:00:01.000Z",
      }),
    ]
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[tool] Bash")
    expect(stdout).toContain("[tool] Task")
    expect(stdout).toContain("[tool] Grep")
  })

  test("falls through dict-shaped query to a later string field", async () => {
    // When `query` is a dict, the summarizer must skip it and try `prompt`.
    const lines = [
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [
            {
              type: "tool_use",
              id: "x1",
              name: "MCPTool",
              input: {
                query: { structured: true },
                prompt: "fallback prompt text",
              },
            },
          ],
        },
        timestamp: "2026-05-08T10:00:02.000Z",
      }),
    ]
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("fallback prompt text")
  })

  test("dict-shaped Cursor tool inputs do not crash", async () => {
    // Same exposure exists in handle_cursor's tool_use path.
    const lines = [
      JSON.stringify({
        role: "assistant",
        message: {
          content: [
            {
              type: "tool_use",
              name: "search",
              input: { pattern: { regex: "foo" }, glob_pattern: { type: "x" } },
            },
          ],
        },
      }),
    ]
    const { stdout, exitCode, stderr } = await runScript(
      "extract-skeleton.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stderr).not.toContain("TypeError")
    expect(stdout).toContain("[tool] search")
  })
})

// ---------------------------------------------------------------------------
// extract-errors.py
// ---------------------------------------------------------------------------
describe("extract-errors", () => {
  test("extracts Claude tool errors", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[error]")
    expect(stdout).toContain("String to replace not found")
  })

  test("Claude errors are summarized, not raw", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-errors.py", [], fixture)
    const errorLines = stdout
      .split("\n")
      .filter((l: string) => l.includes("[error]"))
    for (const line of errorLines) {
      // No line should exceed 250 chars (200 char summary + timestamp + prefix)
      expect(line.length).toBeLessThan(250)
    }
  })

  test("extracts Codex command errors", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "codex-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[error]")
    expect(stdout).toContain("exit=1")
  })

  test("extracts Codex item_completed command and MCP failures", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "codex-items-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript("extract-errors.py", [], fixture)
    expect(exitCode).toBe(0)
    expect(stdout).toContain("exit=1 cmd=npm run test:unit: npm error Missing script")
    expect(stdout).toContain("mcp tracker.get_issue: issue not found")
    expect(stdout).not.toContain("cat src/render.js")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.errors_found).toBe(2)
  })

  test("Cursor produces no errors (tool results not logged)", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "cursor-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta.errors_found).toBe(0)
  })

  test("extracts Pi tool result errors", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "pi-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[error] tool=edit: String to replace not found")
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta.errors_found).toBe(1)
    expect(meta.parse_errors).toBe(0)
  })

  test("extracts omp tool result errors past the title slot", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "omp-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("[error] tool=edit: String to replace not found")
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta.errors_found).toBe(1)
    expect(meta.parse_errors).toBe(0)
  })

  test("extracts Pi bashExecution errors", async () => {
    const lines = [
      JSON.stringify({
        type: "session",
        version: 3,
        id: "test-pi-bash-session",
        timestamp: "2026-04-07T09:00:00.000Z",
        cwd: "/Users/test/Code/my-repo",
      }),
      JSON.stringify({
        type: "message",
        id: "bash1",
        parentId: null,
        timestamp: "2026-04-07T09:02:00.000Z",
        message: {
          role: "bashExecution",
          command: "bun test tests/session-history-scripts.test.ts",
          output: "1 test failed\nerror: expected 0 failures",
          exitCode: 1,
          cancelled: false,
          truncated: false,
          timestamp: 1775542920000,
        },
      }),
    ]
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      lines.join("\n")
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain(
      "[error] exit=1 cmd=bun test tests/session-history-scripts.test.ts: 1 test failed"
    )
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.errors_found).toBe(1)
    expect(meta.parse_errors).toBe(0)
  })

  test("filters Pi error extraction to the active branch", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      createBranchedPiSession()
    )
    expect(exitCode).toBe(0)
    expect(stdout).toContain("active-branch.test.ts")
    expect(stdout).not.toContain("abandoned-branch.test.ts")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.errors_found).toBe(1)
  })

  test("filters Pi error extraction to post-compaction context", async () => {
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      [],
      createPiSummaryContextSession()
    )
    expect(exitCode).toBe(0)
    expect(stdout).not.toContain("old-compacted.test.ts")
    const meta = JSON.parse(stdout.trim().split("\n").at(-1)!)
    expect(meta.errors_found).toBe(0)
  })

  test("outputs _meta with error count", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout } = await runScript("extract-errors.py", [], fixture)
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta._meta).toBe(true)
    expect(meta.errors_found).toBeGreaterThan(0)
    expect(meta.parse_errors).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// UTF-8 session content under a non-UTF-8 locale (issue #1258)
//
// Session JSONL is UTF-8, but the scripts opened files and stdio in text mode
// without an explicit encoding, so they fell back to the platform default
// (cp1252 on Windows, ascii under a C locale) and crashed on emoji, smart
// quotes, or box-drawing characters. Forcing a C locale reproduces the Windows
// failure deterministically on Linux CI: file open() defaults to ascii/strict
// (read and write both raise), while stdio uses surrogateescape.
// ---------------------------------------------------------------------------
describe("UTF-8 session content under a non-UTF-8 locale (#1258)", () => {
  // PYTHONCOERCECLOCALE=0 stops Python promoting C -> C.UTF-8; PYTHONUTF8=0
  // keeps UTF-8 mode off, so the interpreter actually honors the C locale.
  const NON_UTF8_LOCALE = {
    LC_ALL: "C",
    LANG: "C",
    LC_CTYPE: "C",
    PYTHONUTF8: "0",
    PYTHONCOERCECLOCALE: "0",
  }
  const NON_ASCII = 'rocket 🚀 “smart” ─ box'

  test("extract-metadata.py reads a UTF-8 session file without crashing", async () => {
    const base = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-utf8-meta-"))
    const file = path.join(dir, "session.jsonl")
    fs.writeFileSync(file, base.replace("auth bug", `auth bug ${NON_ASCII}`))
    try {
      const { stdout, stderr, exitCode } = await runScript(
        "extract-metadata.py",
        [file],
        undefined,
        NON_UTF8_LOCALE
      )
      expect(stderr).not.toContain("UnicodeDecodeError")
      expect(exitCode).toBe(0)
      const meta = parseJsonLines(stdout).find((l) => l._meta)
      expect(meta.files_processed).toBe(1)
      expect(meta.parse_errors).toBe(0)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("extract-skeleton.py --output round-trips UTF-8 content without crashing", async () => {
    const base = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-utf8-skel-"))
    const out = path.join(dir, "out.txt")
    try {
      const { stderr, exitCode } = await runScript(
        "extract-skeleton.py",
        ["--output", out],
        base.replace("auth bug", `auth bug ${NON_ASCII}`),
        NON_UTF8_LOCALE
      )
      expect(stderr).not.toContain("UnicodeEncodeError")
      expect(exitCode).toBe(0)
      // Written as real UTF-8, not surrogate-escaped mojibake.
      expect(fs.readFileSync(out, "utf-8")).toContain(NON_ASCII)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test("extract-errors.py --output round-trips UTF-8 content without crashing", async () => {
    const session =
      JSON.stringify({
        type: "session",
        version: 3,
        id: "utf8-err",
        timestamp: "2026-04-07T09:00:00.000Z",
        cwd: "/Users/test/Code/my-repo",
      }) +
      "\n" +
      JSON.stringify({
        type: "message",
        id: "b1",
        parentId: null,
        timestamp: "2026-04-07T09:02:00.000Z",
        message: {
          role: "bashExecution",
          command: `bun test ${NON_ASCII}`,
          output: "1 test failed",
          exitCode: 1,
          cancelled: false,
          truncated: false,
          timestamp: 1775542920000,
        },
      }) +
      "\n"
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-utf8-err-"))
    const out = path.join(dir, "out.txt")
    try {
      const { stderr, exitCode } = await runScript(
        "extract-errors.py",
        ["--output", out],
        session,
        NON_UTF8_LOCALE
      )
      expect(stderr).not.toContain("UnicodeEncodeError")
      expect(exitCode).toBe(0)
      expect(fs.readFileSync(out, "utf-8")).toContain(NON_ASCII)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

// ---------------------------------------------------------------------------
// --output PATH mode: extract-skeleton.py and extract-errors.py
//
// When --output PATH is set, scripts write extracted bytes to PATH and emit
// only a one-line _meta status to stdout (with wrote/bytes fields).
// This lets ce-compound's internal session-history flow route bulk extraction content to a scratch file
// without round-tripping through orchestrator tool results. Without --output,
// stdout-mode behavior is preserved (covered by tests above).
// ---------------------------------------------------------------------------
describe("--output PATH mode", () => {
  function tmpFile(): string {
    return path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), "ce-session-history-test-")),
      "out.txt"
    )
  }

  test("extract-skeleton writes file and emits status to stdout", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const outPath = tmpFile()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      ["--output", outPath],
      fixture
    )
    expect(exitCode).toBe(0)

    // stdout receives only a one-line _meta status with wrote/bytes
    const stdoutLines = stdout.trim().split("\n").filter((l) => l.trim())
    expect(stdoutLines).toHaveLength(1)
    const status = JSON.parse(stdoutLines[0])
    expect(status._meta).toBe(true)
    expect(status.wrote).toBe(outPath)
    expect(status.bytes).toBeGreaterThan(0)
    expect(status.parse_errors).toBe(0)

    // The file contains the actual extracted body, ending with the inner _meta line
    const body = fs.readFileSync(outPath, "utf-8")
    expect(body.length).toBe(status.bytes)
    const bodyLines = body.trim().split("\n")
    const innerMeta = JSON.parse(bodyLines[bodyLines.length - 1])
    expect(innerMeta._meta).toBe(true)
    expect(body).not.toMatch(/"wrote":/) // status field is stdout-only
  })

  test("extract-errors writes file and emits status to stdout", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const outPath = tmpFile()
    const { stdout, exitCode } = await runScript(
      "extract-errors.py",
      ["--output", outPath],
      fixture
    )
    expect(exitCode).toBe(0)

    const stdoutLines = stdout.trim().split("\n").filter((l) => l.trim())
    expect(stdoutLines).toHaveLength(1)
    const status = JSON.parse(stdoutLines[0])
    expect(status._meta).toBe(true)
    expect(status.wrote).toBe(outPath)
    expect(status.bytes).toBeGreaterThan(0)
    expect(status.errors_found).toBeGreaterThan(0)

    const body = fs.readFileSync(outPath, "utf-8")
    expect(body).toContain("[error]")
    expect(body.length).toBe(status.bytes)
  })

  test("extract-skeleton stdout-mode still works when --output is omitted", async () => {
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const { stdout, exitCode } = await runScript(
      "extract-skeleton.py",
      [],
      fixture
    )
    expect(exitCode).toBe(0)
    // No status JSON with `wrote` field — stdout has the body and ends with inner _meta
    expect(stdout).not.toMatch(/"wrote":/)
    const lines = stdout.trim().split("\n")
    const meta = JSON.parse(lines[lines.length - 1])
    expect(meta._meta).toBe(true)
    expect(meta).not.toHaveProperty("wrote")
  })
})

// ---------------------------------------------------------------------------
// Cross-platform auto-detection
// ---------------------------------------------------------------------------
describe("auto-detection", () => {
  test("all supported platforms are auto-detected", async () => {
    const fixtures = ["claude-session", "codex-session", "cursor-session", "pi-session", "omp-session"]
    const expected = ["claude", "codex", "cursor", "pi", "omp"]

    for (let i = 0; i < fixtures.length; i++) {
      const fixturePath = path.join(FIXTURES_DIR, `${fixtures[i]}.jsonl`)

      // metadata script
      const meta = await runScript("extract-metadata.py", [fixturePath])
      const metaLines = parseJsonLines(meta.stdout)
      const session = metaLines.find((l) => !l._meta)
      expect(session?.platform).toBe(expected[i])

      // skeleton script - just verify it produces output without errors
      const content = await Bun.file(fixturePath).text()
      const skel = await runScript("extract-skeleton.py", [], content)
      expect(skel.exitCode).toBe(0)
      // The last line is the _meta JSON; other lines are plain text
      const skelLines = skel.stdout.trim().split("\n")
      const skelMeta = JSON.parse(skelLines[skelLines.length - 1])
      expect(skelMeta._meta).toBe(true)
      expect(skelMeta.parse_errors).toBe(0)
    }
  }, { timeout: 30_000 })
})

// ---------------------------------------------------------------------------
// discover-sessions.sh
// ---------------------------------------------------------------------------
describe("discover-sessions", () => {
  async function runDiscover(
    args: string[],
    env: Record<string, string> = {}
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const scriptPath = path.join(SCRIPTS_DIR, "discover-sessions.sh")
    const proc = Bun.spawn(["bash", scriptPath, ...args], {
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: "",
        CODEX_HOME: "",
        ...env,
      },
      stdout: "pipe",
      stderr: "pipe",
    })
    const stdout = await new Response(proc.stdout).text()
    const stderr = await new Response(proc.stderr).text()
    const exitCode = await proc.exited
    return { stdout, stderr, exitCode }
  }

  test("returns zero files for nonexistent repo without error", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    await fs.promises.mkdir(path.join(tempHome, ".claude/projects"), {
      recursive: true,
    })
    const { stdout, stderr, exitCode } = await runDiscover(
      ["nonexistent-repo-xyz", "7", "--platform", "claude"],
      { HOME: tempHome }
    )
    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files.length).toBe(0)
  })

  test("returns zero files for nonexistent repo on cursor", async () => {
    const { stdout, stderr, exitCode } = await runDiscover(
      ["nonexistent-repo-xyz", "7", "--platform", "cursor"]
    )
    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files.length).toBe(0)
  })

  test("all output lines are .jsonl files", async () => {
    const { stdout, exitCode } = await runDiscover(
      ["compound-engineering-plugin", "7"]
    )
    expect(exitCode).toBe(0)
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    if (files.length > 0) {
      for (const file of files) {
        expect(file).toMatch(/\.jsonl$/)
      }
    }
  })

  test("--platform claude restricts to claude dirs only", async () => {
    const { stdout } = await runDiscover(
      ["compound-engineering-plugin", "7", "--platform", "claude"]
    )
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    for (const file of files) {
      expect(file).toContain(".claude/projects")
    }
  })

  test("--platform codex restricts to codex dirs only", async () => {
    const { stdout } = await runDiscover(
      ["compound-engineering-plugin", "7", "--platform", "codex"]
    )
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    for (const file of files) {
      expect(file).toMatch(/\.codex\/sessions|\.agents\/sessions/)
    }
  })

  test("fails on unknown platform", async () => {
    const { exitCode, stderr } = await runDiscover(
      ["compound-engineering-plugin", "7", "--platform", "windsurf"]
    )
    expect(exitCode).toBe(1)
    expect(stderr).toContain("Unknown platform")
  })

  test("--platform pi discovers sessions under encoded CWD directories", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const sessionPath = path.join(
      tempHome,
      ".pi/agent/sessions/--Users-test-Code-my-repo--/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "pi-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "pi"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform pi with --cwd finds sessions started below the root, and the cwd filter drops a sibling repo", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const fixture = fs.readFileSync(path.join(FIXTURES_DIR, "pi-session.jsonl"), "utf8")
    const write = async (bucket: string, cwd: string) => {
      const p = path.join(tempHome, ".pi/agent/sessions", bucket, "2026-04-07T09-00-00-000Z_test.jsonl")
      await fs.promises.mkdir(path.dirname(p), { recursive: true })
      await fs.promises.writeFile(p, fixture.replaceAll("/Users/test/Code/my-repo", cwd))
      return p
    }
    const rootPath = await write("--Users-test-Code-my-repo--", "/Users/test/Code/my-repo")
    const srcPath = await write("--Users-test-Code-my-repo-src--", "/Users/test/Code/my-repo/src")
    const siblingPath = await write("--Users-test-Code-my-repo-old--", "/Users/test/Code/my-repo-old")
    await write("--Users-test-Code-other--", "/Users/test/Code/other")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--cwd", "/Users/test/Code/my-repo", "--platform", "pi"],
      { HOME: tempHome }
    )
    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect([...files].sort()).toEqual([rootPath, siblingPath, srcPath].sort())

    const extracted = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "/Users/test/Code/my-repo",
      ...files,
    ])
    const kept = parseJsonLines(extracted.stdout).filter((l) => !l._meta).map((l) => l.file)
    expect(kept.sort()).toEqual([rootPath, srcPath].sort())
  })

  test("--cwd works without an explicit --platform flag", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const sessionPath = path.join(
      tempHome,
      ".pi/agent/sessions/--Users-test-Code-my-repo--/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "pi-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--cwd", "/Users/test/Code/my-repo"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform pi with PI_CODING_AGENT_SESSION_DIR searches that directory directly", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const sessionBase = fs.mkdtempSync(path.join(os.tmpdir(), "pi-sessions-"))
    const sessionPath = path.join(
      sessionBase,
      "2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "pi-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--platform",
        "pi",
      ],
      {
        HOME: tempHome,
        PI_CODING_AGENT_SESSION_DIR: sessionBase,
      }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform pi honors PI_CODING_AGENT_SESSION_DIR", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const sessionBase = fs.mkdtempSync(path.join(os.tmpdir(), "pi-sessions-"))
    const sessionPath = path.join(
      sessionBase,
      "--Users-test-Code-my-repo--/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "pi-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "pi"],
      { HOME: tempHome, PI_CODING_AGENT_SESSION_DIR: sessionBase }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform pi honors PI_CODING_AGENT_DIR sessions subdirectory", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-agent-"))
    const sessionPath = path.join(
      agentDir,
      "sessions/--Users-test-Code-my-repo--/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "pi-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "pi"],
      { HOME: tempHome, PI_CODING_AGENT_DIR: agentDir }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp discovers raw legacy buckets via the raw basename glob", async () => {
    // Raw-scheme buckets ("--<abs>--" here) keep the basename verbatim. A repo
    // named "my repo" lands in "--Users-test-Code-my repo--", which the
    // sanitized-basename glob never matches; the nonexistent --cwd means the
    // exact raw probe cannot resolve, so only the raw glob can find it.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const sessionPath = path.join(
      tempHome,
      ".omp/agent/sessions/--Users-test-Code-my repo--/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my repo",
        "7",
        "--cwd",
        "/Users/test/Code/my repo",
        "--platform",
        "omp",
      ],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp probes the exact raw bucket for --cwd and deduplicates", async () => {
    // With a resolvable --cwd, the raw home-relative bucket "-Code-my repo" is
    // hit by both the exact probe and the raw basename glob; the file must be
    // emitted exactly once even under single-platform invocation.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const repoDir = path.join(tempHome, "Code", "my repo")
    await fs.promises.mkdir(repoDir, { recursive: true })
    const sessionPath = path.join(
      tempHome,
      ".omp/agent/sessions/-Code-my repo/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my repo", "7", "--cwd", repoDir, "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform cursor with two --cwd roots finds the project folder named for the second root", async () => {
    // The second root's basename shares nothing with the repo name, so only
    // the per-root basename match can find its project folder.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "cursor-home-"))
    const sessionPath = path.join(
      tempHome,
      ".cursor/projects/Users-test-Code-wt-side/agent-transcripts/test.jsonl"
    )
    await writeFixture(sessionPath, "cursor-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--cwd",
        "/Users/test/Code/wt-side",
        "--platform",
        "cursor",
      ],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files.map((f) => path.normalize(f))).toEqual([sessionPath])
  })

  test("--platform omp with two --cwd roots probes the second root's raw bucket", async () => {
    // "-Code-wt-side" does not contain the repo name, so the basename globs
    // miss it and only the exact raw probe for the second root can find it.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const mainDir = path.join(tempHome, "Code", "my-repo")
    const worktreeDir = path.join(tempHome, "Code", "wt-side")
    await fs.promises.mkdir(mainDir, { recursive: true })
    await fs.promises.mkdir(worktreeDir, { recursive: true })
    const sessionPath = path.join(
      tempHome,
      ".omp/agent/sessions/-Code-wt-side/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--cwd", mainDir, "--cwd", worktreeDir, "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp finds the second root's hashed bucket by that root's basename", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const sessionPath = path.join(
      tempHome,
      ".omp/agent/sessions/home-feature-x-abcdef/2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, exitCode } = await runDiscover(
      ["my-repo", "7", "--cwd", path.join(tempHome, "Code", "my-repo"), "--cwd", path.join(tempHome, "Code", "feature-x"), "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stdout.trim().split("\n").filter((l) => l.trim())).toEqual([sessionPath])
  })

  test("--platform omp discovers sessions under hashed bucket directories", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      tempHome,
      `.omp/agent/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp discovers sessions under named-profile roots", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      tempHome,
      `.omp/profiles/work/agent/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp honors PI_CODING_AGENT_SESSION_DIR flat override", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const sessionBase = fs.mkdtempSync(path.join(os.tmpdir(), "omp-sessions-"))
    const sessionPath = path.join(
      sessionBase,
      "2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--platform",
        "omp",
      ],
      {
        HOME: tempHome,
        PI_CODING_AGENT_SESSION_DIR: sessionBase,
      }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp honors PI_CODING_AGENT_DIR sessions subdirectory", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-agent-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      agentDir,
      `sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome, PI_CODING_AGENT_DIR: agentDir }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp restricts to omp dirs only", async () => {
    const { stdout } = await runDiscover(
      ["compound-engineering-plugin", "7", "--platform", "omp"]
    )
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    for (const file of files) {
      expect(file).toMatch(/\.omp\/|\/omp\/sessions\/|\/omp\/profiles\//)
    }
  })

  test("--platform omp matches buckets whose basename omp sanitized", async () => {
    // omp normalizes bucket basenames ([^a-zA-Z0-9._-]+ -> "-"), so a repo
    // named "my repo" lands in a "home-my-repo-<hash>" bucket. The raw
    // REPO_NAME glob would never match it.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      tempHome,
      `.omp/agent/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my repo", "7", "--platform", "omp"],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("all-platform discovery deduplicates the shared PI_CODING_AGENT_SESSION_DIR override", async () => {
    // Pi and omp both honor the flat session-dir override, so without
    // deduplication each file is emitted twice (once per discoverer).
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const sessionBase = fs.mkdtempSync(path.join(os.tmpdir(), "omp-sessions-"))
    const sessionPath = path.join(
      sessionBase,
      "2026-04-07T09-00-00-000Z_test.jsonl"
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--cwd", "/Users/test/Code/my-repo"],
      {
        HOME: tempHome,
        PI_CODING_AGENT_SESSION_DIR: sessionBase,
      }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp discovers flattened XDG data-home sessions", async () => {
    // omp getSessionsDir() redirects to $XDG_DATA_HOME/omp/sessions (no
    // agent/ prefix) when XDG_DATA_HOME is set and that omp app root exists.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const xdgHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-xdg-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      xdgHome,
      `omp/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome, XDG_DATA_HOME: xdgHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp discovers flattened XDG named-profile sessions", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const xdgHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-xdg-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      xdgHome,
      `omp/profiles/work/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome, XDG_DATA_HOME: xdgHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([sessionPath])
  })

  test("--platform omp does not treat ~/.local/share/omp as XDG without XDG_DATA_HOME", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const sessionPath = path.join(
      tempHome,
      `.local/share/omp/sessions/${bucket}/2026-04-07T09-00-00-000Z_test.jsonl`
    )
    await writeFixture(sessionPath, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      { HOME: tempHome, XDG_DATA_HOME: "" }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([])
  })

  test("--platform omp ignores XDG roots when PI_CODING_AGENT_DIR is set", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-home-"))
    const xdgHome = fs.mkdtempSync(path.join(os.tmpdir(), "omp-xdg-"))
    const agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "omp-agent-"))
    const bucket =
      "home-my-repo-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
    const xdgSession = path.join(
      xdgHome,
      `omp/sessions/${bucket}/2026-04-07T09-00-00-000Z_xdg.jsonl`
    )
    const agentSession = path.join(
      agentDir,
      `sessions/${bucket}/2026-04-07T09-00-00-000Z_agent.jsonl`
    )
    await writeFixture(xdgSession, "omp-session.jsonl")
    await writeFixture(agentSession, "omp-session.jsonl")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "omp"],
      {
        HOME: tempHome,
        XDG_DATA_HOME: xdgHome,
        PI_CODING_AGENT_DIR: agentDir,
      }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([agentSession])
  })

  async function writeClaudeSessionUnder(
    configRoot: string,
    projectDir: string,
    name = "2026-04-07T09-00-00-000Z_test.jsonl"
  ): Promise<string> {
    const sessionPath = path.join(configRoot, "projects", projectDir, name)
    await fs.promises.mkdir(path.dirname(sessionPath), { recursive: true })
    await fs.promises.writeFile(sessionPath, "{}\n")
    return sessionPath
  }

  async function writeClaudeSession(
    home: string,
    projectDir: string,
    name = "2026-04-07T09-00-00-000Z_test.jsonl"
  ): Promise<string> {
    return writeClaudeSessionUnder(path.join(home, ".claude"), projectDir, name)
  }

  async function writeCodexSession(
    sessionsRoot: string,
    name = "2026-04-07T09-00-00-000Z_test.jsonl"
  ): Promise<string> {
    const sessionPath = path.join(sessionsRoot, name)
    await fs.promises.mkdir(path.dirname(sessionPath), { recursive: true })
    await fs.promises.writeFile(sessionPath, "{}\n")
    return sessionPath
  }

  test("--platform claude honors CLAUDE_CONFIG_DIR over ~/.claude", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "claude-config-"))
    const relocated = await writeClaudeSessionUnder(configDir, "-relocated")
    const ignored = await writeClaudeSession(tempHome, "-default-home")

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "claude"],
      { HOME: tempHome, CLAUDE_CONFIG_DIR: configDir }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([relocated])
    expect(files).not.toContain(ignored)
  })

  test("--platform codex honors CODEX_HOME over ~/.codex and still scans ~/.agents/sessions", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-home-"))
    const profileHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-profile-"))
    const relocated = await writeCodexSession(
      path.join(profileHome, "sessions")
    )
    const ignored = await writeCodexSession(
      path.join(tempHome, ".codex/sessions")
    )
    const agents = await writeCodexSession(
      path.join(tempHome, ".agents/sessions")
    )

    const { stdout, stderr, exitCode } = await runDiscover(
      ["my-repo", "7", "--platform", "codex"],
      { HOME: tempHome, CODEX_HOME: profileHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim()).sort()
    expect(files).toEqual([agents, relocated].sort())
    expect(files).not.toContain(ignored)
  })

  test("--platform claude lists every recent jsonl under ~/.claude/projects", async () => {
    // Folder names are an undocumented encoder of session CWD. Discovery
    // lists them all; extract-metadata.py --cwd-filter attributes by the
    // recorded cwd, including parent-started sessions whose folder has no
    // repo basename.
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    const parentSession = await writeClaudeSession(tempHome, "-Users-test-Code")
    const rootSession = await writeClaudeSession(
      tempHome,
      "-Users-test-Code-my-repo"
    )
    const siblingSession = await writeClaudeSession(
      tempHome,
      "-Users-test-Other"
    )

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--platform",
        "claude",
      ],
      { HOME: tempHome }
    )

    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim()).sort()
    expect(files).toEqual(
      [parentSession, rootSession, siblingSession].sort()
    )
  })

  test("--platform claude listing does not depend on --cwd or repo name", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    const parentSession = await writeClaudeSession(tempHome, "-Users-test-Code")
    const namedSession = await writeClaudeSession(
      tempHome,
      "-somewhere-else-my-repo"
    )

    const withCwd = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--platform",
        "claude",
      ],
      { HOME: tempHome }
    )
    const withoutCwd = await runDiscover(
      ["unrelated-name", "7", "--platform", "claude"],
      { HOME: tempHome }
    )

    expect(withCwd.exitCode).toBe(0)
    expect(withoutCwd.exitCode).toBe(0)
    expect(withCwd.stderr).toBe("")
    expect(withoutCwd.stderr).toBe("")
    const expected = [parentSession, namedSession].sort()
    expect(
      withCwd.stdout.trim().split("\n").filter((l) => l.trim()).sort()
    ).toEqual(expected)
    expect(
      withoutCwd.stdout.trim().split("\n").filter((l) => l.trim()).sort()
    ).toEqual(expected)
  })

  test("discover then extract keeps parent-cwd Claude sessions and drops siblings", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    const fixture = await Bun.file(
      path.join(FIXTURES_DIR, "claude-session.jsonl")
    ).text()
    const writeSession = async (dir: string, cwd: string, name: string) => {
      const sessionPath = path.join(
        tempHome,
        ".claude/projects",
        dir,
        `${name}.jsonl`
      )
      await fs.promises.mkdir(path.dirname(sessionPath), { recursive: true })
      await fs.promises.writeFile(
        sessionPath,
        fixture
          .replace('"cwd":"/Users/test/Code/my-repo"', `"cwd":"${cwd}"`)
          .replace(
            '"sessionId":"test-claude-session-1"',
            `"sessionId":"${name}"`
          )
      )
      return sessionPath
    }
    const parentPath = await writeSession(
      "-Users-test-Code",
      "/Users/test/Code",
      "parent"
    )
    const rootPath = await writeSession(
      "-Users-test-Code-my-repo",
      "/Users/test/Code/my-repo",
      "root"
    )
    await writeSession(
      "-Users-test-Code-my-repo-old",
      "/Users/test/Code/my-repo-old",
      "sibling"
    )

    const discovered = await runDiscover(
      ["my-repo", "7", "--platform", "claude"],
      { HOME: tempHome }
    )
    expect(discovered.exitCode).toBe(0)
    const files = discovered.stdout.trim().split("\n").filter((l) => l.trim())
    expect(files.length).toBe(3)

    const extracted = await runScript("extract-metadata.py", [
      "--cwd-filter",
      "/Users/test/Code/my-repo",
      ...files,
    ])
    expect(extracted.exitCode).toBe(0)
    const lines = parseJsonLines(extracted.stdout)
    const sessions = lines.filter((l) => !l._meta)
    expect(sessions.map((s) => s.session).sort()).toEqual(["parent", "root"])
    expect(sessions.map((s) => s.file).sort()).toEqual(
      [parentPath, rootPath].sort()
    )
    expect(lines.find((l) => l._meta).filtered_by_cwd).toBe(1)
  })

  test("--include-subagents adds Claude subagent transcripts that name their parent", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "claude-home-"))
    const parentId = "11111111-2222-3333-4444-555555555555"
    const projectDir = path.join(tempHome, ".claude/projects/-Users-test-Code-my-repo")
    const parentPath = path.join(projectDir, `${parentId}.jsonl`)
    const subagentPaths = ["agent-a1b2c3.jsonl", "agent-d4e5f6.jsonl"].map(
      (name) => path.join(projectDir, parentId, "subagents", name)
    )
    await writeFixture(parentPath, "claude-session.jsonl")
    for (const p of subagentPaths) {
      await writeFixture(p, "claude-subagent-session.jsonl")
    }

    const plain = await runDiscover(["my-repo", "7", "--platform", "claude"], {
      HOME: tempHome,
    })
    expect(plain.exitCode).toBe(0)
    expect(plain.stdout.trim().split("\n").filter((l) => l.trim())).toEqual([
      parentPath,
    ])

    const withSubagents = await runDiscover(
      ["my-repo", "7", "--platform", "claude", "--include-subagents"],
      { HOME: tempHome }
    )
    expect(withSubagents.exitCode).toBe(0)
    expect(withSubagents.stderr).toBe("")
    const files = withSubagents.stdout.trim().split("\n").filter((l) => l.trim())
    expect([...files].sort()).toEqual([parentPath, ...subagentPaths].sort())

    const extracted = await runScript("extract-metadata.py", files)
    const sessions = parseJsonLines(extracted.stdout).filter((l) => !l._meta)
    const byFile = new Map(sessions.map((s) => [s.file, s]))
    expect(byFile.get(parentPath)).not.toHaveProperty("parent_session")
    for (const p of subagentPaths) {
      expect(byFile.get(p).parent_session).toBe(parentId)
    }
  })

  test("repeated --cwd finds a Pi session recorded under a linked worktree without the repo name", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-home-"))
    const mainPath = path.join(
      tempHome,
      ".pi/agent/sessions/--Users-test-Code-my-repo--/2026-04-07T09-00-00-000Z_main.jsonl"
    )
    const worktreePath = path.join(
      tempHome,
      ".pi/agent/sessions/--Users-test-.worktrees-feature-x--/2026-04-07T09-00-00-000Z_wt.jsonl"
    )
    await writeFixture(mainPath, "pi-session.jsonl")
    await writeFixture(worktreePath, "pi-session.jsonl")

    const single = await runDiscover(
      ["my-repo", "7", "--cwd", "/Users/test/Code/my-repo", "--platform", "pi"],
      { HOME: tempHome }
    )
    expect(single.stdout.trim().split("\n").filter((l) => l.trim())).toEqual([
      mainPath,
    ])

    const { stdout, stderr, exitCode } = await runDiscover(
      [
        "my-repo",
        "7",
        "--cwd",
        "/Users/test/Code/my-repo",
        "--cwd",
        "/Users/test/.worktrees/feature-x",
        "--platform",
        "pi",
      ],
      { HOME: tempHome }
    )
    expect(exitCode).toBe(0)
    expect(stderr).toBe("")
    const files = stdout.trim().split("\n").filter((l) => l.trim())
    expect(files).toEqual([mainPath, worktreePath])
  })

  test.skipIf(process.platform === "win32")("converts MSYS paths with cygpath -w -f - on Git Bash (MINGW/MSYS/CYGWIN)", async () => {
    const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "msys-home-"))
    const sessionPath = path.join(tempHome, ".claude/projects/C--work-repo/sess.jsonl")
    await writeFixture(sessionPath, "claude-session.jsonl")

    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "msys-bin-"))
    const logPath = path.join(binDir, "cygpath-args.txt")
    fs.writeFileSync(
      path.join(binDir, "uname"),
      "#!/usr/bin/env bash\necho MINGW64_NT-10.0-22631\n",
      { mode: 0o755 }
    )
    fs.writeFileSync(
      path.join(binDir, "cygpath"),
      [
        "#!/usr/bin/env bash",
        `printf '%s\\n' "$*" > ${JSON.stringify(logPath)}`,
        "while IFS= read -r line; do",
        "  printf 'C:%s\\n' \"${line//\\//\\\\}\"",
        "done",
      ].join("\n") + "\n",
      { mode: 0o755 }
    )

    try {
      const { stdout, stderr, exitCode } = await runDiscover(
        ["my-repo", "7", "--platform", "claude"],
        {
          HOME: tempHome,
          CLAUDE_CONFIG_DIR: "",
          PATH: `${binDir}:${process.env.PATH ?? ""}`,
        }
      )
      expect(exitCode).toBe(0)
      expect(stderr).toBe("")
      expect(fs.readFileSync(logPath, "utf8").trim()).toBe("-w -f -")
      const files = stdout.trim().split("\n").filter((l) => l.trim())
      expect(files).toEqual([`C:${sessionPath.replaceAll("/", "\\")}`])
    } finally {
      fs.rmSync(tempHome, { recursive: true, force: true })
      fs.rmSync(binDir, { recursive: true, force: true })
    }
  })

  test.skipIf(process.platform === "win32")("falls back to MSYS drive-letter conversion when cygpath is unavailable on MINGW", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "msys-fallback-"))
    const fakeDrive = path.join(tempRoot, "c/Users/alice/.claude/projects/proj")
    await writeFixture(path.join(fakeDrive, "s.jsonl"), "claude-session.jsonl")

    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), "msys-nocyg-bin-"))
    fs.writeFileSync(
      path.join(binDir, "uname"),
      "#!/usr/bin/env bash\necho MINGW64_NT-10.0-22631\n",
      { mode: 0o755 }
    )
    // Intercept find to emit an MSYS-style /c/Users/... path while keeping cygpath absent.
    fs.writeFileSync(
      path.join(binDir, "find"),
      "#!/usr/bin/env bash\necho '/c/Users/alice/.claude/projects/proj/s.jsonl'\n",
      { mode: 0o755 }
    )
    for (const tool of ["bash", "awk", "cat", "sed", "basename", "tail"]) {
      const which = Bun.which(tool)
      if (which) fs.symlinkSync(which, path.join(binDir, tool))
    }

    try {
      const { stdout, stderr, exitCode } = await runDiscover(
        ["my-repo", "7", "--platform", "claude"],
        {
          HOME: path.join(tempRoot, "c/Users/alice"),
          CLAUDE_CONFIG_DIR: "",
          PATH: binDir,
        }
      )
      expect(exitCode).toBe(0)
      expect(stderr).toBe("")
      expect(stdout.trim()).toBe("C:\\Users\\alice\\.claude\\projects\\proj\\s.jsonl")
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true })
      fs.rmSync(binDir, { recursive: true, force: true })
    }
  })
})
