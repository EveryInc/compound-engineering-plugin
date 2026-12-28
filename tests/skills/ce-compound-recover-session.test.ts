import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"

setDefaultTimeout(30_000)

// Compaction can keep that an attempt failed and drop why. Without this recovery, captures
// filled the gap with a plausible reason and recorded it as fact (#186).
const skillDir = path.join(import.meta.dir, "..", "..", "skills", "ce-compound")
const read = (name: string) => fs.readFileSync(path.join(skillDir, "references", name), "utf8")
const recover = read("recover-session.md")

describe("ce-compound recovers what compaction removed", () => {
  test.each(["lightweight.md", "research.md"])("%s sends a compacted session to the recovery reference before judging the lesson", (name) => {
    expect(read(name)).toMatch(/compacted[^\n]+`references\/recover-session\.md`[^\n]+before you decide whether the lesson qualifies/)
  })

  test("a reason that was not found is recorded as not recovered", () => {
    expect(recover).toContain('write "reason not recovered"')
  })

  describe("the documented command", () => {
    let tmp: string
    let repo: string

    beforeAll(() => {
      tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "recover-session-")))
      repo = path.join(tmp, "my-repo")
      fs.mkdirSync(repo)
      const place = (fixture: string, target: string) => {
        fs.mkdirSync(path.dirname(target), { recursive: true })
        fs.copyFileSync(path.join(import.meta.dir, "..", "fixtures", "session-history", fixture), target)
      }
      place("codex-session.jsonl", path.join(tmp, ".codex/sessions/2026/04/06/rollout-codex-current.jsonl"))
      place("codex-child-session.jsonl", path.join(tmp, ".codex/sessions/2026/04/06/rollout-codex-other.jsonl"))
      place("claude-session.jsonl", path.join(tmp, ".claude/projects/-my-repo/claude-current.jsonl"))
      // A session started in a scratch directory carries its parent's ID in the folder name.
      place("claude-session.jsonl", path.join(tmp, ".claude/projects/-scratch-claude-parent-work/claude-nested.jsonl"))
    })
    afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

    function run(sessionId: string) {
      const block = recover.match(/```bash\n([\s\S]*?)```/)![1]
      const script = block
        .replace(/SKILL_DIR="<[^>]*>"/, () => `SKILL_DIR="${skillDir}"`)
        .replace(/SESSION_ID="<[^>]*>"/, () => `SESSION_ID="${sessionId}"`)
      expect(script).not.toContain('="<')
      const proc = Bun.spawnSync(["bash", "-c", script], {
        cwd: repo,
        env: { PATH: process.env.PATH ?? "", HOME: tmp, TMPDIR: tmp },
      })
      return { exitCode: proc.exitCode, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() }
    }

    test.each([
      ["codex-current", "Reading the middleware file to understand the auth flow."],
      ["claude-current", "auth"],
    ])("extracts the messages of session %s and no other", (sessionId, message) => {
      const { exitCode, stdout } = run(sessionId)
      expect(exitCode).toBe(0)
      expect(stdout.match(/^session: (.*)$/m)![1]).toEndWith(`${sessionId}.jsonl`)
      expect(fs.readFileSync(stdout.match(/^extract: (.*)$/m)![1], "utf8")).toContain(message)
    })

    test.each([
      ["an ID no file carries", "no-such-session", "no session file for no-such-session"],
      ["an ID found only in a folder name", "claude-parent", "no session file for claude-parent"],
      ["an empty ID", "", "SESSION_ID is empty"],
    ])("fails on %s, rather than extracting another session", (_case, sessionId, message) => {
      const { exitCode, stdout, stderr } = run(sessionId)
      expect(exitCode).toBe(1)
      expect(stderr).toContain(message)
      expect(stdout).not.toContain("extract:")
    })
  })
})
