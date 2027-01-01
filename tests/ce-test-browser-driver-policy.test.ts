import { mkdtempSync, writeFileSync } from "fs"
import { readFile } from "fs/promises"
import { tmpdir } from "os"
import path from "path"
import { describe, expect, test } from "bun:test"

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(path.join(process.cwd(), relativePath), "utf8")
}

describe("ce-test-browser browser-driver policy", () => {
  test("prefers a capable host-native browser and falls back to agent-browser", async () => {
    const content = await readRepoFile("skills/ce-test-browser/SKILL.md")

    expect(content).toMatch(/prefer.+host-native.+integrated browser/is)
    expect(content).toMatch(/embedded in or directly owned by the active harness/i)
    expect(content).toMatch(/fall back to `agent-browser`/i)
    expect(content).toMatch(/one driver.+entire run/is)
    expect(content).toContain("references/agent-browser-driver.md")
  })

  test("distinguishes host-native APIs from prohibited standalone substitutes", async () => {
    const content = await readRepoFile("skills/ce-test-browser/SKILL.md")

    expect(content).toMatch(/Playwright API.+host-native/is)
    expect(content).toMatch(/standalone Playwright.+Puppeteer/is)
    expect(content).toMatch(/separately configured browser extension/i)
    expect(content).toMatch(/ad hoc browser automation/i)
  })

  test("keeps the agent-browser fallback operational and version-matched", async () => {
    const fallback = await readRepoFile(
      "skills/ce-test-browser/references/agent-browser-driver.md",
    )

    expect(fallback).toContain("command -v agent-browser")
    expect(fallback).toContain("agent-browser skills get core")
    expect(fallback).toMatch(/CLI exists but cannot launch its browser/i)
    // The reference carries no command list: the core guide it loads is the command
    // reference for the installed version, and a copy here can only go stale.
    expect(fallback).not.toContain("agent-browser open <url>")
    expect(fallback).toContain("`--headed`")
    expect(fallback).toMatch(/use the `ce-setup` skill/i)
    expect(fallback).not.toContain("/ce-setup")
  })

  test("pipeline mode changes orchestration without forcing a driver or hiding it", async () => {
    const content = await readRepoFile(
      "skills/ce-test-browser/references/pipeline-orchestration.md",
    )

    expect(content).toMatch(/does not change browser-driver selection/i)
    expect(content).toMatch(/unattended.+does not mean hidden/is)
    expect(content).toMatch(/visible.+non-blocking/is)
  })

  // Port seeding used to cross files as a prose-emitted line ("Preferred dev server
  // port: N") that step 4's block echoed and pipeline-orchestration.md told the agent
  // to retype. Claude Code routinely skipped emitting it, so pipeline runs silently
  // seeded 3000. The port now comes from a bundled script each mode runs itself.
  describe("port resolution is a script, not a printed line", () => {
    const script = "skills/ce-test-browser/scripts/resolve-port.sh"

    test("no file re-implements the port ladder or carries a port across shell calls", async () => {
      const body = await readRepoFile("skills/ce-test-browser/SKILL.md")
      const pipeline = await readRepoFile(
        "skills/ce-test-browser/references/pipeline-orchestration.md",
      )
      const routeAndReport = await readRepoFile(
        "skills/ce-test-browser/references/route-and-report.md",
      )

      for (const content of [body, pipeline, routeAndReport]) {
        expect(content).toContain("scripts/resolve-port.sh")
        expect(content).not.toContain("Preferred dev server port")
      }
      expect(pipeline).toContain('PORT=$(bash "$SKILL_DIR/scripts/resolve-port.sh" --free')
      expect(pipeline).not.toContain("find_free_port")
    })

    test("the script prints only the port, honoring the documented order", () => {
      const dir = mkdtempSync(path.join(tmpdir(), "ce-test-browser-port-"))
      const run = (...args: string[]) => {
        const proc = Bun.spawnSync({
          cmd: ["bash", path.join(process.cwd(), script), ...args],
          cwd: dir,
        })
        expect(proc.exitCode).toBe(0)
        return proc.stdout.toString().trim()
      }

      expect(run()).toBe("3000")

      writeFileSync(path.join(dir, ".env"), "PORT=4100 # dev server\n")
      expect(run()).toBe("4100")

      writeFileSync(
        path.join(dir, "package.json"),
        JSON.stringify({ scripts: { dev: "serve --port 4200" } }),
      )
      expect(run()).toBe("4200")

      expect(run("4300")).toBe("4300")
    })

    test.each([
      ["no port on dev", { dev: "next dev", preview: "vite preview --port 4173" }, "3000"],
      ["preview listed first", { preview: "vite preview --port 4173", dev: "vite --port 4200" }, "4200"],
      ["start listed first", { start: "next start --port 8080", dev: "next dev --port 4200" }, "4200"],
      ["only start has a port", { preview: "vite preview --port 4173", start: "serve --port 4200" }, "4200"],
      ["quotes inside dev", { dev: 'NODE_OPTIONS="--inspect" next dev --port 4200' }, "4200"],
    ])("the package.json port comes from dev/start, not other scripts: %s", (_name, scripts, port) => {
      const dir = mkdtempSync(path.join(tmpdir(), "ce-test-browser-port-"))
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ scripts }))
      const proc = Bun.spawnSync({ cmd: ["bash", path.join(process.cwd(), script)], cwd: dir })
      expect(proc.exitCode).toBe(0)
      expect(proc.stdout.toString().trim()).toBe(port)
    })

    test("a dev value on the line after its key still gives its port", () => {
      const dir = mkdtempSync(path.join(tmpdir(), "ce-test-browser-port-"))
      writeFileSync(
        path.join(dir, "package.json"),
        '{\n  "scripts": {\n    "preview": "vite preview --port 4173",\n    "dev":\n      "next dev --port 4200"\n  }\n}\n',
      )
      const proc = Bun.spawnSync({ cmd: ["bash", path.join(process.cwd(), script)], cwd: dir })
      expect(proc.exitCode).toBe(0)
      expect(proc.stdout.toString().trim()).toBe("4200")
    })
  })
})
