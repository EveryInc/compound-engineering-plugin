import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { discoverTests, selectTests, TEST_GROUPS } from "../scripts/test-scope"

const roots: string[] = []
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })))
const grouped = Object.values(TEST_GROUPS).flatMap((group) => group.tests)
const baseline = "tests/new.test.ts"
const runnable = [baseline, ...grouped]

test.each([
  ["src/commands/cleanup.ts", []], ["docs/plans/example.md", []], ["skills/ce-debug/SKILL.md", []],
  ["skills/ce-retro/scripts/retro-state.py", []], [".agents/skills/ce-skill-work/SKILL.md", []],
  ["tests/skill-eval-cell/catalog.ts", []], ["tests/skill-eval-cell/fixtures/example.test.ts", []],
  ["CODING_STANDARDS.md", []], ["tests/CODING_STANDARDS.md", []], [".claude-plugin/plugin.json", []],
  ["AGENTS.md", ["setup"]], ["tests/fixtures/ce-config-template-pin.json", ["setup"]],
  ["tests/helpers/afg-world.ts", ["afg"]], ["tests/skills/helpers/ce-work-workspace-harness.ts", ["workspace"]],
  ["skills/ce-work/SKILL.md", ["cross-model", "workspace"]],
  ["skills/ce-code-review/references/schema.json", ["cross-model"]],
  ["skills/ce-babysit-pr/scripts/pr-snapshot", ["babysit"]],
  ["skills/ce-prototype/SKILL.md", ["prototype"]],
  ["docs/guides/ce-plan.md", ["setup"]], ["README.md", ["setup"]],
  [".compound-engineering/config.example.yaml", ["setup"]],
  ["skills/ce-polish/references/health.md", ["setup", "polish-live"]],
  ["skills/afg/SKILL.md", ["afg"]],
  ["tests/skills/peer-job-runner.test.ts", ["cross-model"]], [baseline, []],
] as [string, (keyof typeof TEST_GROUPS)[]][])("%s selects owned groups plus baseline", (file, groups) => {
  const result = selectTests([file], runnable)
  expect(result.mode).toBe("selected")
  expect(result.groups).toEqual(groups)
  expect(result.files).toContain(baseline)
  expect(result.files).toHaveLength(1 + groups.flatMap((name) => TEST_GROUPS[name as keyof typeof TEST_GROUPS].tests).length)
})

test.each(["tests/helpers/process.ts", "tests/helpers/fakeLiveAgent.ts", "tests/fixtures/ce-polish-live/wake-batch.json", "tests/fixtures/example.test.ts", "compound.yaml", "scripts/run-tests.ts", "package.json", "bunfig.toml", ".github/workflows/ci.yml", "docs/../script.ts", "/docs/a.md", "unknown"])("%s retains full coverage", (file) => {
  expect(selectTests([file], runnable).mode).toBe("full")
})

test.each(["tests/skills/ce-polish-live-endpoint.test.ts"])("%s selects every live-session contract", (file) => {
  const result = selectTests([file], runnable)
  expect(result.mode).toBe("selected")
  expect(result.files).toEqual([baseline, ...TEST_GROUPS["polish-live"].tests].sort())
})

test.each(["tests/skills/afg-allocate.test.ts"])("%s selects every afg suite", (file) => {
  const result = selectTests([file], runnable)
  expect(result.mode).toBe("selected")
  expect(result.files).toEqual([baseline, ...TEST_GROUPS.afg.tests].sort())
})

test("unavailable and empty evidence is full", () => {
  expect(selectTests(null, runnable).mode).toBe("full")
  expect(selectTests([], runnable).mode).toBe("full")
})

test("both sides of an owner move select groups and deleted tests are not executed", () => {
  const result = selectTests(["skills/ce-babysit-pr/old.md", "skills/ce-prototype/new.md", "tests/skills/ce-prototype-server.test.ts"], [baseline, "tests/ce-babysit-pr-snapshot.test.ts"])
  expect(result.groups).toEqual(["babysit", "prototype"])
  expect(result.files).toEqual(["tests/ce-babysit-pr-snapshot.test.ts", baseline])
})

test("discovery includes new Bun test names and honors fixture exclusions", () => {
  const root = mkdtempSync(path.join(tmpdir(), "test-scope-"))
  roots.push(root)
  const files = [baseline, ...grouped, "tests/new_spec.ts", "tests/new_test.js", "tests/skill-eval-cell/fixtures/hidden.test.ts", "node_modules/vendor.test.ts"]
  for (const file of files) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), "")
  }
  writeFileSync(path.join(root, "bunfig.toml"), '[test]\npathIgnorePatterns = ["tests/skill-eval-cell/fixtures/**"]\n')
  const discovered = discoverTests(root)
  expect(discovered).toEqual([...runnable, "tests/new_spec.ts", "tests/new_test.js"].sort())
  const selected = selectTests(["src/index.ts"], discovered)
  expect(selected.files).toEqual([baseline, "tests/new_spec.ts", "tests/new_test.js"].sort())
  expect(new Set([...selected.files, ...grouped]).size).toBe(discovered.length)
})

// Selection is safe only while each grouped test reads nothing outside its group's inputs.
test("a grouped test reads no skill or eval file its group does not own", () => {
  const repo = path.join(import.meta.dir, "..")
  const skills = readdirSync(path.join(repo, "skills"))
  // Files that name another skill without reading it, and the names they use.
  const mentioned: Record<string, string[]> = {
    "tests/helpers/fakeLiveAgent.ts": ["ce-polish"], // the babysit suite imports only its waitUntil
    "tests/run-tests-script.test.ts": ["ce-babysit-pr"], // a path in a throwaway repository
  }
  const bad: string[] = []
  for (const [name, { inputs, tests }] of Object.entries(TEST_GROUPS) as [string, { inputs: string[]; tests: string[] }][]) {
    const seen = new Set<string>()
    const queue = [...tests]
    for (let file = queue.pop(); file; file = queue.pop()) {
      if (seen.has(file)) continue
      seen.add(file)
      const text = readFileSync(path.join(repo, file), "utf8")
      for (const [, spec] of text.matchAll(/(?:from|import\()\s*"(\.[^"]+)"/g)) {
        const target = path.join(path.dirname(file), spec!)
        const found = [target, `${target}.ts`].find((f) => f.startsWith("tests/") && statSync(path.join(repo, f), { throwIfNoEntry: false })?.isFile())
        if (found) queue.push(found)
      }
      if (/skill-eval-cell/.test(text)) bad.push(`${name}: ${file} reads tests/skill-eval-cell/`)
      for (const [, skill] of text.matchAll(/(?<![\w.-])skills(?:\/|",\s*")([a-z][a-z-]*)/g)) {
        if (skills.includes(skill!) && !inputs.includes(`skills/${skill}/`) && !mentioned[file]?.includes(skill!)) bad.push(`${name}: ${file} reads skills/${skill}/`)
      }
    }
  }
  expect([...new Set(bad)]).toEqual([])
})
