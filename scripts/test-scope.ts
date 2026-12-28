import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

const testName = /(?:\.(?:test|spec)|_(?:test|spec))\.[cm]?[jt]sx?$/

export const TEST_GROUPS = {
  "cross-model": {
    inputs: ["skills/ce-work/", "skills/ce-code-review/", "skills/ce-doc-review/", "skills/ce-pov/"],
    tests: [
      "tests/skills/ce-work-cross-model-routes.test.ts",
      "tests/skills/ce-code-review-cross-model-routes.test.ts",
      "tests/skills/ce-doc-review-cross-model-routes.test.ts",
      "tests/skills/ce-pov-cross-model-routes.test.ts",
      "tests/skills/ce-work-cross-model-integration.test.ts",
      "tests/skills/peer-job-runner.test.ts",
    ],
  },
  workspace: {
    inputs: ["skills/ce-work/", "tests/skills/helpers/ce-work-workspace-harness.ts", "tests/skills/helpers/run-in-group.py"],
    tests: [
      "tests/skills/helpers/ce-work-workspace-harness.test.ts",
      "tests/skills/ce-work-unit-workspace-fallback.test.ts",
      "tests/skills/ce-work-unit-workspace-init.test.ts",
      "tests/skills/ce-work-unit-workspace-retries.test.ts",
      "tests/skills/ce-work-unit-workspace-transport.test.ts",
      "tests/skills/ce-work-unit-workspace-verification.test.ts",
      "tests/skills/ce-work-unit-workspace-warm-checkout.test.ts",
    ],
  },
  babysit: { inputs: ["skills/ce-babysit-pr/"], tests: ["tests/ce-babysit-pr-snapshot.test.ts"] },
  setup: {
    inputs: ["skills/ce-setup/", "skills/ce-polish/", "docs/guides/", "README.md", "AGENTS.md", ".compound-engineering/config.example.yaml", "tests/fixtures/ce-config-template-pin.json", "tests/fixtures/ce-config-refresh/"],
    tests: [
      "tests/skills/ce-setup-check-health.test.ts",
      "tests/skills/ce-setup-config-refresh.test.ts",
      "tests/skills/ce-setup-config-template.test.ts",
    ],
  },
  prototype: { inputs: ["skills/ce-prototype/"], tests: ["tests/skills/ce-prototype-server.test.ts"] },
  "polish-live": {
    inputs: ["skills/ce-polish/"],
    tests: [
      "tests/skills/ce-polish-live-endpoint.test.ts",
      "tests/skills/ce-polish-live-endpoint.smoke.test.ts",
      "tests/skills/ce-polish-live-loop.test.ts",
      "tests/skills/ce-polish-live-recovery.test.ts",
    ],
  },
  afg: {
    inputs: ["skills/afg/", "tests/helpers/afg-world.ts", "tests/helpers/afg-replay.ts", "tests/helpers/afg-fork.ts"],
    tests: [
      "tests/skills/afg-allocate.test.ts",
      "tests/skills/afg-board.test.ts",
      "tests/skills/afg-contract.test.ts",
      "tests/skills/afg-decision.test.ts",
      "tests/skills/afg-gate.test.ts",
      "tests/skills/afg-map.test.ts",
      "tests/skills/afg-policy.test.ts",
      "tests/skills/afg-target.test.ts",
      "tests/skills/afg-trail.test.ts",
      "tests/skills/afg-until.test.ts",
      "tests/skills/afg-upstream.test.ts",
      "tests/skills/afg-upstream-refusals.test.ts",
      "tests/skills/afg-upstream-work.test.ts",
      "tests/skills/afg-work.test.ts",
      "tests/skills/afg-work-landing.test.ts",
    ],
  },
  runner: { inputs: [] as string[], tests: ["tests/run-tests-script.test.ts"] },
}

/**
 * Inputs no grouped test reads, so they need only the baseline. tests/test-scope.test.ts checks that for
 * skills and eval files only: before a grouped test reads the repository's own src/, docs/, .agents/, or
 * plugin manifests, add that path to its group's inputs.
 */
const BASELINE_INPUTS = [
  "src/", "docs/", "skills/", ".agents/", "tests/skill-eval-cell/",
  ".claude-plugin/", ".codex-plugin/", ".cursor-plugin/", ".antigravity-plugin/",
]
const baselineOnly = (file: string) =>
  BASELINE_INPUTS.some((dir) => file.startsWith(dir)) || /^[^/]+\.md$/.test(file) || /^tests\/[^/]+\.md$/.test(file) ||
  (file.startsWith("tests/") && testName.test(file))

type Group = keyof typeof TEST_GROUPS
export type TestSelection = { mode: "full" | "selected"; reason: string; groups: Group[]; files: string[]; total: number }

export function discoverTests(cwd = process.cwd()): string[] {
  const configPath = path.join(cwd, "bunfig.toml")
  const config = existsSync(configPath) ? Bun.TOML.parse(readFileSync(configPath, "utf8")) as { test?: { root?: unknown; pathIgnorePatterns?: unknown } } : {}
  if (config.test?.root !== undefined) throw new Error("custom test root requires full discovery")
  const patterns = config.test?.pathIgnorePatterns ?? []
  if (!Array.isArray(patterns) || patterns.some((pattern) => typeof pattern !== "string")) throw new Error("invalid test exclusions")
  const ignored = patterns.map((pattern: string) => new Bun.Glob(pattern))
  return [...new Bun.Glob("**/*").scanSync({ cwd, dot: true, onlyFiles: true })]
    .filter((file) => !file.split("/").some((part) => part === "node_modules" || part === ".git") && testName.test(file) && !ignored.some((glob) => glob.match(file)))
    .sort()
}

export function selectTests(changed: readonly string[] | null, runnable: readonly string[]): TestSelection {
  const allGroups = Object.keys(TEST_GROUPS) as Group[]
  const full = (reason: string): TestSelection => ({ mode: "full", reason, groups: allGroups, files: [...runnable].sort(), total: runnable.length })
  if (!changed?.length) return full("missing or empty change evidence")
  const selected = new Set<Group>()
  for (const file of changed) {
    if (file.split("/").some((part) => part === ".." || part === "." || part === "") || file.includes("\\")) return full("invalid changed path")
    const owners = allGroups.filter((name) => {
      const { tests, inputs } = TEST_GROUPS[name]
      return tests.includes(file) || inputs.some((input) => input.endsWith("/") ? file.startsWith(input) : file === input)
    })
    if (owners.length) {
      owners.forEach((name) => selected.add(name))
    } else if (file.startsWith("tests/") && !file.startsWith("tests/skill-eval-cell/") && /(?:^|\/)(?:helpers|fixtures)\//.test(file)) {
      // Any other helper or fixture can feed any group, including those nested under skills.
      return full("shared test input")
    } else if (!baselineOnly(file)) {
      return full("unknown or shared input")
    }
  }
  const excluded = new Set(allGroups.filter((name) => !selected.has(name)).flatMap((name) => TEST_GROUPS[name].tests))
  return { mode: "selected", reason: "known inputs", groups: allGroups.filter((name) => selected.has(name)), files: runnable.filter((file) => !excluded.has(file)).sort(), total: runnable.length }
}
