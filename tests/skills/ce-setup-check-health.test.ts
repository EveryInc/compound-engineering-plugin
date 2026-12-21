import { readFileSync } from "fs"
import { chmod, copyFile, cp, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "fs/promises"
import os from "os"
import path from "path"
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { ACPX_PIN, ACPX_RANGE } from "../helpers/acpx-pin"
import { isolatedGitEnv, knowledgeFile, writeKnowledgeFile, writeRuleFile } from "./helpers/packs-fixtures"

// check-health cases spawn bash + git + the packs resolver; under full-suite load
// they can cross the 5000ms default (AGENTS.md documents this flake mode).
setDefaultTimeout(30000)

const repoRoot = path.join(import.meta.dir, "..", "..")
const checkHealthScript = path.join(repoRoot, "skills", "ce-setup", "scripts", "check-health")
const configTemplate = path.join(repoRoot, "skills", "ce-setup", "references", "config-template.yaml")
const configExample = path.join(repoRoot, ".compound-engineering", "config.example.yaml")
const configDocs = path.join(repoRoot, "docs", "guides", "configuration.md")
const ceWorkDocs = path.join(repoRoot, "docs", "guides", "ce-work.md")
const lfgDocs = path.join(repoRoot, "docs", "guides", "lfg.md")
// A hand-written config.yaml reads as current only with the template version line.
const CURRENT_VERSION_LINE = readFileSync(configTemplate, "utf8").match(/^# ce-config-template-version: \d+\n/m)![0]

type RunResult = {
  exitCode: number
  stdout: string
  stderr: string
}

function hermeticEnv(overrides: Record<string, string> = {}): Record<string, string> {
  // Allowlist child env so inherited GIT_DIR/GIT_WORK_TREE, contributor Git
  // defaults, harness vars, and proxies cannot leak into fixture repos or check-health.
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    LANG: process.env.LANG ?? "C.UTF-8",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  }
  if (process.env.TMPDIR) env.TMPDIR = process.env.TMPDIR
  return { ...env, ...overrides }
}

async function runCheckHealth(
  cwd: string,
  pathValue: string,
  extraEnv: Record<string, string> = {},
  args: string[] = [],
): Promise<RunResult> {
  const proc = Bun.spawn(["bash", checkHealthScript, ...args], {
    cwd,
    env: hermeticEnv({
      HOME: cwd,
      PATH: pathValue,
      // A host CODEX_HOME would otherwise decide what the tool-map scan reads.
      CODEX_HOME: path.join(cwd, ".codex"),
      ...extraEnv,
    }),
    stderr: "pipe",
    stdout: "pipe",
  })

  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])

  return { exitCode, stdout, stderr }
}

async function initGitRepo(root: string): Promise<void> {
  await Bun.$`git init -q -b main`.cwd(root).env(hermeticEnv({ HOME: root })).quiet()
}

async function initConfiguredRepo(root: string, localConfig: string): Promise<void> {
  await initGitRepo(root)
  await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
  await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
  await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), localConfig)
  await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")
}

describe("ce-setup check-health", () => {
  test("a linked worktree reports the primary worktree's inherited local config", async () => {
    const primary = await mkdtemp(path.join(os.tmpdir(), "ce-health-primary-"))
    const linkedParent = await mkdtemp(path.join(os.tmpdir(), "ce-health-linked-"))
    try {
      const gitEnv = hermeticEnv({ HOME: primary })
      await initConfiguredRepo(primary, "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: claude\n")
      await Bun.$`git add -A`.cwd(primary).env(gitEnv).quiet()
      await Bun.$`git -c user.email=test@example.test -c user.name=test -c commit.gpgsign=false commit -qm seed`
        .cwd(primary)
        .env(gitEnv)
        .quiet()
      const linked = path.join(linkedParent, "wt")
      await Bun.$`git worktree add -q --detach ${linked}`.cwd(primary).env(gitEnv).quiet()

      const result = await runCheckHealth(linked, process.env.PATH ?? "")
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(".compound-engineering/config.local.yaml inherited from the primary worktree")
      expect(result.stdout).toContain("Inherited local config is gitignored")
      // The engine preference came from the inherited file; this checkout has none.
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> claude@default")
    } finally {
      await rm(primary, { recursive: true, force: true })
      await rm(linkedParent, { recursive: true, force: true })
    }
  })

  async function runWithCodexAgents(contents: string): Promise<RunResult> {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-codex-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".codex"), { recursive: true })
      await writeFile(path.join(root, ".codex", "AGENTS.md"), contents)
      return await runCheckHealth(root, "/usr/bin:/bin")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  test("reports the legacy Codex tool map and keeps the verdict from reading all-clear", async () => {
    const result = await runWithCodexAgents(
      [
        "my notes",
        "<!-- BEGIN COMPOUND CODEX TOOL MAP -->",
        "Task (subagent dispatch): run sequentially in main thread",
        "<!-- END COMPOUND CODEX TOOL MAP -->",
        "",
      ].join("\n"),
    )

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("Legacy Compound Codex tool map in")
    expect(result.stdout).toContain("references/legacy-codex-tool-map.md")
    expect(result.stdout).toContain("legacy Codex tool map above still needs attention")
  })

  test("reports no tool map without an ordered pair of standalone sentinel lines", async () => {
    const result = await runWithCodexAgents(
      [
        "The retired map used `<!-- BEGIN COMPOUND CODEX TOOL MAP -->` to `<!-- END COMPOUND CODEX TOOL MAP -->` inline.",
        "<!-- END COMPOUND CODEX TOOL MAP -->",
        "my notes",
        "<!-- BEGIN COMPOUND CODEX TOOL MAP -->",
        "",
      ].join("\n"),
    )

    expect(result.exitCode).toBe(0)
    expect(result.stdout).not.toContain("Legacy Compound Codex tool map")
  })

  test("does not require temporary-file-backed here-strings", async () => {
    const script = await readFile(checkHealthScript, "utf8")

    expect(script).not.toMatch(/<<<\s/)
  })

  test("advertises agent-browser only for its current consumers", async () => {
    const [script, setupDocs, polishSkill, polishRun, polishDocs] = await Promise.all([
      readFile(checkHealthScript, "utf8"),
      readFile(path.join(repoRoot, "docs", "guides", "ce-setup.md"), "utf8"),
      readFile(path.join(repoRoot, "skills", "ce-polish", "SKILL.md"), "utf8"),
      readFile(path.join(repoRoot, "skills", "ce-polish", "references", "run.md"), "utf8"),
      readFile(path.join(repoRoot, "docs", "guides", "ce-polish.md"), "utf8"),
    ])

    const capability = "browser testing and dogfood QA"
    expect(script).toContain(capability)
    expect(setupDocs).toContain(capability)
    expect(setupDocs).toContain("/ce-test-browser")
    expect(setupDocs).toContain("/ce-dogfood")
    expect(script).not.toMatch(/agent-browser[^\n]*polish/i)
    expect(setupDocs).not.toMatch(/agent-browser[^\n]*polish/i)
    for (const polishSurface of [polishSkill, polishRun, polishDocs]) {
      expect(polishSurface).not.toContain("agent-browser")
    }
  })

  test("keeps the committed example identical to the bundled template", async () => {
    const [template, example] = await Promise.all([
      readFile(configTemplate, "utf8"),
      readFile(configExample, "utf8"),
    ])

    expect(example).toBe(template)
    expect(template).not.toContain("this file is gitignored and per-checkout")
    expect(template).not.toContain("Standing, per-checkout preferences")
  })

  test("documents every setup-template option in the centralized config reference", async () => {
    const [template, docs, setupDocs, catalog, instructions] = await Promise.all([
      readFile(configTemplate, "utf8"),
      readFile(configDocs, "utf8"),
      readFile(path.join(repoRoot, "docs", "guides", "ce-setup.md"), "utf8"),
      readFile(path.join(repoRoot, "docs", "guides", "README.md"), "utf8"),
      readFile(path.join(repoRoot, "AGENTS.md"), "utf8"),
    ])

    const keys = [...template.matchAll(/^# ([A-Za-z][A-Za-z0-9_]*):(?:\s|$)/gm)].map((match) => match[1])
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(docs).toContain(`\`${key}\``)
    }
    expect(docs).toContain("AGENTS.md")
    expect(docs).toContain("CLAUDE.md")
    expect(setupDocs).toContain("./configuration.md")
    expect(catalog).toContain("./configuration.md")
    expect(instructions).toContain("docs/guides/configuration.md")

    for (const consumer of [
      "ce-brainstorm",
      "ce-code-review",
      "ce-commit-push-pr",
      "ce-doc-review",
      "ce-ideate",
      "ce-plan",
      "ce-product-pulse",
      "ce-promote",
      "ce-sweep",
      "ce-work",
      "lfg",
      "afg",
    ]) {
      const consumerDocs = await readFile(path.join(repoRoot, "docs", "guides", `${consumer}.md`), "utf8")
      expect(consumerDocs).toContain("./configuration.md")
    }
  })

  test("does not advertise retired Codex work-delegation settings", async () => {
    const [template, skill] = await Promise.all([
      readFile(configTemplate, "utf8"),
      readFile(path.join(repoRoot, "skills", "ce-setup", "SKILL.md"), "utf8"),
    ])

    expect(template).not.toContain("work_delegate_")
    expect(skill).not.toMatch(/Codex delegation defaults/i)
  })

  test("advertises model-elevation keys and not the retired fable keys", async () => {
    const template = await readFile(configTemplate, "utf8")

    expect(template).toContain("plan_model")
    expect(template).toContain("brainstorm_model")
    expect(template).not.toContain("plan_use_fable")
    expect(template).not.toContain("brainstorm_use_fable")
    expect(template).not.toContain("fable_nudge")
  })

  test("routes retired and malformed dormant engine settings into preference repair", async () => {
    // Split by load-time: Step 3 decides whether Phase 2 runs at all, so it stays in the
    // always-loaded body; Step 6a is the repair procedure and lives in the reference the
    // body requires before any repo-local write.
    const skill = await readFile(path.join(repoRoot, "skills", "ce-setup", "SKILL.md"), "utf8")
    const repoFixes = await readFile(
      path.join(repoRoot, "skills", "ce-setup", "references", "repo-fixes.md"),
      "utf8",
    )
    const step3 = skill.match(/### Step 3:[\s\S]*?(?=## Phase 2)/)?.[0] ?? ""
    const step5a = repoFixes.match(/### Step 5a:[\s\S]*?(?=### Step 6:)/)?.[0] ?? ""
    const step6a = repoFixes.match(/### Step 6a:[\s\S]*?(?=### Step 7:)/)?.[0] ?? ""

    for (const section of [step3, step6a]) {
      expect(section).toContain("malformed dormant `work_engine_preferences`")
    }
    expect(step6a).toContain("remove malformed dormant preferences")
    // Retired keys, routing ones included, are the registry-driven refresh's job.
    expect(step3).toContain("retired config keys")
    expect(step5a).toContain("names a retired config key")
    expect(step5a).toContain("`references/config-refresh.md`")
    expect(step6a).not.toContain("remove any retired scalar routing keys")
  })

  test("a non-interactive run applies the config.yaml refresh and only reports local changes", async () => {
    const nonInteractive = await readFile(
      path.join(repoRoot, "skills", "ce-setup", "references", "non-interactive.md"),
      "utf8",
    )
    const [apply, report] = nonInteractive.split("Report a write instead of making it")
    expect(apply).toContain("Step 5a's refresh of `config.yaml`")
    expect(report).toContain("every change to the gitignored `config.local.yaml`")
  })

  test("documents the cross-model configuration and lifecycle without overstating worktree isolation", async () => {
    const [ceWork, lfg, readme] = await Promise.all([
      readFile(ceWorkDocs, "utf8"),
      readFile(lfgDocs, "utf8"),
      readFile(path.join(repoRoot, "README.md"), "utf8"),
    ])

    for (const key of ["work_engine_mode", "work_engine_preferences", "harness", "model"]) {
      expect(ceWork).toContain(key)
    }
    expect(ceWork).not.toContain("work_engine_target")
    expect(ceWork).not.toContain("work_engine_model")
    expect(ceWork).toContain("not a security sandbox")
    expect(ceWork).toContain("does not create a temporary worktree for every unit")
    expect(ceWork).toContain("two-hour hard cap")
    expect(ceWork).toContain("resume exactly once")
    expect(ceWork).toContain("reap and ownership-checked cleanup")
    expect(ceWork).toContain("synthetic transport commit")
    expect(lfg).toContain("mode:return-to-caller implementation_engine:<compact-json> <plan-path>")
    expect(lfg).toContain("Neither carrier becomes plan content")
    expect(readme).toContain("qualified cross-model author")
    expect(ceWork).not.toMatch(/every (implementation )?unit (gets|uses|runs in) (a )?(detached )?worktree/i)
  })

  test("reports missing optional tools without treating them as setup failures", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("Optional capabilities")
      expect(result.stdout).toContain("Missing optional tools do not block setup")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("reports a healthy repo config when local config is gitignored and example is current", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.local.yaml"))
      await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("Project config")
      expect(result.stdout).toContain("Local config is gitignored")
      expect(result.stdout).toContain("Project config healthy")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("reports unignored local config as a project issue", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.local.yaml"))

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("Local config is not safely gitignored")
      expect(result.stdout).toContain("1 project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  // Uncovered scratch space is informational, not a project issue: a repository
  // that never runs a scratch-producing skill needs no entry, and reporting it
  // as a problem would make a healthy baseline read as broken.
  const LOCAL_CONFIG_ENTRY = ".compound-engineering/*.local.yaml\n"

  async function healthyRepoWithGitignore(gitignore: string): Promise<string> {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    await initConfiguredRepo(root, await readFile(configTemplate, "utf8"))
    await writeFile(path.join(root, ".gitignore"), gitignore)
    return root
  }

  const SCRATCH_CASES = [
    { label: "no scratch rule", gitignore: LOCAL_CONFIG_ENTRY, covered: false },
    {
      label: "exact scratch rule",
      gitignore: LOCAL_CONFIG_ENTRY + ".context/compound-engineering/\n",
      covered: true,
    },
    // A broader directory rule already makes the entry effective; re-offering it would dirty a
    // correctly configured repo. This is what the trailing slash on the probe buys.
    { label: "broader .context rule", gitignore: LOCAL_CONFIG_ENTRY + ".context/\n", covered: true },
  ]

  test.each(SCRATCH_CASES)(
    "reports CE scratch coverage without failing an otherwise healthy project: $label",
    async ({ gitignore, covered }) => {
      const root = await healthyRepoWithGitignore(gitignore)

      try {
        const result = await runCheckHealth(root, "/usr/bin:/bin")

        expect(result.exitCode).toBe(0)
        if (covered) {
          expect(result.stdout).toContain("CE scratch space is gitignored")
          expect(result.stdout).not.toContain("CE scratch space is not gitignored")
        } else {
          expect(result.stdout).toContain("CE scratch space is not gitignored")
          // Informational, not a project issue: a repo that never runs a scratch-producing
          // skill needs no entry and must still read healthy.
          expect(result.stdout).toContain("Project config healthy")
          expect(result.stdout).not.toContain("project issue(s) found")
        }
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  async function repoWithLocalConfig(body: string): Promise<string> {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    await initGitRepo(root)
    await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
    await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
    await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), body)
    await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")
    return root
  }

  test("warns on an active retired fable key and names its replacement", async () => {
    const root = await repoWithLocalConfig("plan_use_fable: true\n")
    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.stdout.split("Retired config key 'plan_use_fable' in config.local.yaml").length).toBe(2)
      expect(result.stdout).toContain("plan_model")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("commented or missing work-engine keys preserve native execution", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, await readFile(configTemplate, "utf8"))

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: native (setting is commented or missing)")
      expect(result.stdout).not.toContain("prefer ->")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("does not warn on a commented retired key", async () => {
    const root = await repoWithLocalConfig("# plan_use_fable: true\n")
    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.stdout).not.toContain("Retired config key")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("does not warn when only the new model keys are set", async () => {
    const root = await repoWithLocalConfig("plan_model: fable\nbrainstorm_model: opus\n")
    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.stdout).not.toContain("Retired config key")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("does not warn or error when no local config exists", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.exitCode).toBe(0)
      expect(result.stdout).not.toContain("Retired config key")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("missing local config preserves native execution", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: native (setting is commented or missing)")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each([
    ["off", "CE Work implementation engine: native (standing preference is off)"],
    ["prefer", "CE Work implementation engine: prefer -> cursor@composer, codex@gpt-5.6, claude@default"],
    ["require", "CE Work implementation engine: require -> cursor@composer, codex@gpt-5.6, claude@default"],
  ])("resolves active %s mode with ordered harness/model preferences", async (mode, expected) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(
        root,
        `work_engine_mode: ${mode}\nwork_engine_preferences:\n  - harness: cursor\n    model: composer\n  - harness: codex\n    model: "gpt-5.6"\n  - harness: claude\n`,
      )

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(expected)
      if (mode === "off") {
        expect(result.stdout).toContain("ordered preferences ignored while standing mode is off")
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("invalid local mode continues to tracked, then native when tracked is unset", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: sometimes\nwork_engine_preferences:\n  - harness: codex\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: native (setting is commented or missing")
      expect(result.stdout).not.toContain("invalid mode 'sometimes'")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("invalid local mode yields to a valid tracked mode", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, ".compound-engineering", "config.yaml"),
        "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: claude\n",
      )
      await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), "work_engine_mode: sometimes\n")
      await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> claude@default")
      expect(result.stdout).not.toContain("invalid mode")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("enabled mode without ordered preferences is unavailable", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: prefer\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine unavailable: prefer requires work_engine_preferences")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("diagnoses retired scalar routing keys instead of treating them as preferences", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: prefer\nwork_engine_target: codex\nwork_engine_model: gpt-5.4-mini\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine unavailable: prefer requires work_engine_preferences")
      expect(result.stdout).toContain(
        "Retired config key 'work_engine_target' in config.local.yaml — Never a supported setting; list the harness in a work_engine_preferences entry",
      )
      expect(result.stdout).toContain(
        "Retired config key 'work_engine_model' in config.local.yaml — Never a supported setting; name the model in a work_engine_preferences entry",
      )
      expect(result.stdout).not.toContain("prefer -> ")
      expect(result.stdout).toContain("3 project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("reports retired scalar keys even when ordered preferences are valid", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(
        root,
        "work_engine_mode: prefer\nwork_engine_target: claude\nwork_engine_preferences:\n  - harness: codex\n",
      )

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> codex@default")
      expect(result.stdout).toContain("Retired config key 'work_engine_target' in config.local.yaml")
      expect(result.stdout).toContain("1 project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a retired setting the old lists never knew is warned with its replacement", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(path.join(root, ".compound-engineering", "config.yaml"), `${CURRENT_VERSION_LINE}work_delegate: codex\n`)

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.stdout).toContain("Retired config key 'work_delegate' in config.yaml — ")
      expect(result.stdout).toContain("set work_engine_mode and work_engine_preferences")
      expect(result.stdout).toContain("1 project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a retired key on the first line of a file with a byte-order mark is still reported", async () => {
    const root = await repoWithLocalConfig("﻿plan_use_fable: true\n")
    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.stdout).toContain("Retired config key 'plan_use_fable' in config.local.yaml")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a retired key indented under another setting is not the setting", async () => {
    const root = await repoWithLocalConfig("work_engine_effort:\n  fable_nudge: false\n")
    try {
      const result = await runCheckHealth(root, "/usr/bin:/bin")
      expect(result.stdout).not.toContain("Retired config key")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each(["", "work_engine_mode: off\n"])(
    "surfaces malformed dormant preferences when mode is missing or off (%s)",
    async (modeConfig) => {
      const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

      try {
        await initConfiguredRepo(root, `${modeConfig}work_engine_preferences:\n  - model: composer\n`)

        const result = await runCheckHealth(root, "/usr/bin:/bin")

        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain(
          "invalid dormant work_engine_preferences: model 'composer' has no harness in work_engine_preferences",
        )
        expect(result.stdout).not.toContain("ordered preferences ignored while standing mode is off")
        expect(result.stdout).toContain("1 project issue(s) found")
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
  )

  test("enabled mode with an invalid harness is unavailable rather than guessed", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: require\nwork_engine_preferences:\n  - harness: mystery-harness\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("invalid harness 'mystery-harness' in work_engine_preferences")
      expect(result.stdout).not.toContain("require -> mystery-harness@default")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("rejects a model entry that is not attached to a harness", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: prefer\nwork_engine_preferences:\n  - model: composer\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("model 'composer' has no harness in work_engine_preferences")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each([
    ["zero-indented sequence", "work_engine_preferences:\n- harness: cursor\n  model: custom-1\n- harness: claude\n"],
    ["mapping keys in either order", "work_engine_preferences:\n  - model: custom-1\n    harness: cursor\n  - harness: claude\n"],
  ])("accepts %s", async (_name, preferences) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, `work_engine_mode: prefer\n${preferences}`)
      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> cursor@custom-1, claude@default")
      expect(result.stdout).not.toContain("project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each(["model@beta", "$(touch)", "-model-flag"])('rejects adapter-unsafe model token "%s"', async (model) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, `work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: cursor\n    model: '${model}'\n`)
      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(`invalid model '${model}' in work_engine_preferences`)
      expect(result.stdout).not.toContain(`prefer -> cursor@${model}`)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a pi preference with a provider/model pin is a supported harness", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: pi\n    model: anthropic/claude-opus-5-5\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> pi@anthropic/claude-opus-5-5")
      expect(result.stdout).not.toContain("unsupported harness")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("tracked-only work_engine_mode prefer is honored", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, ".compound-engineering", "config.yaml"),
        CURRENT_VERSION_LINE + "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: cursor\n    model: composer\n",
      )

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> cursor@composer")
      expect(result.stdout).toContain(".compound-engineering/config.yaml exists")
      expect(result.stdout).not.toContain("project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("resolves local mode and tracked preferences independently", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(path.join(root, ".compound-engineering", "config.yaml"), "work_engine_preferences:\n  - harness: claude\n")
      await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), "work_engine_mode: prefer\n")
      await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> claude@default")
      expect(result.stdout).not.toContain("implementation engine unavailable")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("empty local work_engine_preferences replaces the team list", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, ".compound-engineering", "config.yaml"),
        "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: claude\n",
      )
      await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), "work_engine_preferences: []\n")
      await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("prefer requires work_engine_preferences")
      expect(result.stdout).not.toContain("prefer -> claude@default")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  const enabledEngine = "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: codex\n"

  test("a valid work_engine_effort map adds no warning and leaves the engine status unchanged", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, `${enabledEngine}work_engine_effort:\n  codex: xhigh  # team default\n  claude: "max"\n  'grok': high\n`)

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> codex@default")
      expect(result.stdout).not.toContain("work_engine_effort")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test.each([
    ["a scalar value", "work_engine_effort: xhigh\n", "work_engine_effort in config.local.yaml is not a map of harness to effort"],
    ["a list value", "work_engine_effort:\n  - codex\n", "work_engine_effort in config.local.yaml is not a map of harness to effort"],
    ["an unknown harness", "work_engine_effort:\n  mystery: high\n", "work_engine_effort in config.local.yaml names unknown harness 'mystery'"],
    ["cursor", "work_engine_effort:\n  codex: high\n  cursor: high\n", "work_engine_effort in config.local.yaml names 'cursor', which takes no effort; ce-work treats Cursor entries as unavailable while it is set"],
    ["pi", "work_engine_effort:\n  codex: high\n  pi: high\n", "work_engine_effort in config.local.yaml names 'pi', which takes no effort; ce-work treats Pi entries as unavailable while it is set"],
    ["cursor in an inline map", 'work_engine_effort: {codex: high, "cursor": high}  # inline\n', "work_engine_effort in config.local.yaml names 'cursor', which takes no effort"],
    ["an unknown harness in an inline map", "work_engine_effort: {codex: high, mystery: low}\n", "work_engine_effort in config.local.yaml names unknown harness 'mystery'; ce-work ignores that entry"],
    ["an inline pair with no value", "work_engine_effort: {codex}\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["an inline map with a leading comma", "work_engine_effort: {,}\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["an inline map with a repeated comma", "work_engine_effort: {codex: xhigh,, claude: max}\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["an inline map missing a comma between pairs", "work_engine_effort: {codex: xhigh claude: max}\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a block entry whose value holds a second pair", "work_engine_effort:\n  codex: xhigh claude: max\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a block entry with no value", "work_engine_effort:\n  codex:\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a key whose quotes do not match", "work_engine_effort:\n  \"codex': xhigh\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a value whose quotes do not match", "work_engine_effort: {codex: 'xhigh\"}\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a key with only an opening quote", "work_engine_effort:\n  \"codex: xhigh\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a key with no entries", "work_engine_effort:\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
    ["a key whose entries are all commented out", "work_engine_effort:\n  # codex: xhigh\ndocs_root_unused: x\n", "work_engine_effort in config.local.yaml is not a map of harness to effort; ce-work ignores the value"],
  ])("work_engine_effort with %s warns and the engine stays available", async (_label, effort, warning) => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, `${enabledEngine}${effort}`)

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(warning)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> codex@default")
      expect(result.stdout).not.toContain("engine unavailable")
      expect(result.stdout).not.toContain("Project config healthy")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a populated inline work_engine_effort map with quoted keys and values adds no warning", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, `${enabledEngine}work_engine_effort: {"codex": "xhigh", claude: max,}  # inline, trailing comma\n`)

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> codex@default")
      expect(result.stdout).not.toContain("work_engine_effort")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a local work_engine_effort map replaces the team map", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_effort: {}\n")
      await writeFile(
        path.join(root, ".compound-engineering", "config.yaml"),
        `${enabledEngine}work_engine_effort:\n  mystery: high\n`,
      )

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("CE Work implementation engine: prefer -> codex@default")
      expect(result.stdout).not.toContain("work_engine_effort")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("an effort line inside a preferences entry is still an unsupported entry", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))

    try {
      await initConfiguredRepo(root, "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: codex\n    effort: xhigh\n")

      const result = await runCheckHealth(root, "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(
        "CE Work implementation engine unavailable: unsupported work_engine_preferences entry: effort: xhigh",
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("setup skill offers create config.yaml and never creates the override", async () => {
    // Corpus grep: these are Phase 2 mechanics, which the body requires the reference for
    // before any repo-local write, so they may live in either file.
    const skill = (
      await Promise.all([
        readFile(path.join(repoRoot, "skills", "ce-setup", "SKILL.md"), "utf8"),
        readFile(path.join(repoRoot, "skills", "ce-setup", "references", "repo-fixes.md"), "utf8"),
      ])
    ).join("\n")
    expect(skill).toContain("copy `references/config-template.yaml` to `<repo-root>/.compound-engineering/config.yaml`")
    expect(skill).toContain("Do not create `config.local.yaml`")
    expect(skill).toContain("only through Step 5a's verified refresh")
    expect(skill).not.toContain("Never overwrite an existing")
    expect(skill).toContain("offer to move it into `config.yaml`")
    expect(skill).not.toContain("Set up a local config file for this project?")
    expect(skill).not.toContain("copy `references/config-template.yaml` to `<repo-root>/.compound-engineering/config.local.yaml`")
  })

  test("setup routes or skips Phase 2 by writable-checkout availability", async () => {
    const skill = await readFile(path.join(repoRoot, "skills", "ce-setup", "SKILL.md"), "utf8")
    expect(skill).toContain("After the health report, decide Phase 2 from writable-checkout availability")
    expect(skill).toContain("If this session has a writable git checkout, run Phase 2 locally")
    expect(skill).toContain("If this session has no writable checkout, but the user named a repository and the harness exposes a remote repo-work surface with a writable checkout")
    expect(skill).toContain("Otherwise skip Phase 2 and go to Phase 3")
    expect(skill).not.toContain("If the health report says `Not inside a git repository`")
  })
})

describe("ce-setup check-health docs_root resolution", () => {
  async function repoWithConfigs(
    files: { local?: string; tracked?: string; extra?: (root: string) => Promise<void> },
  ): Promise<string> {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-docsroot-"))
    await initGitRepo(root)
    await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
    if (files.local !== undefined) {
      await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), files.local)
      await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")
    }
    if (files.tracked !== undefined) {
      await writeFile(path.join(root, ".compound-engineering", "config.yaml"), files.tracked)
    }
    if (files.extra) await files.extra(root)
    return root
  }

  async function run(files: Parameters<typeof repoWithConfigs>[0]): Promise<RunResult> {
    const root = await repoWithConfigs(files)
    try {
      return await runCheckHealth(root, "/usr/bin:/bin")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  test("reports the default root when docs_root is unset (AE1)", async () => {
    const result = await run({ local: "# nothing set\n" })
    expect(result.stdout).toContain("Artifact root: docs/ (default")
  })

  test("reads docs_root from the tracked config.yaml layer", async () => {
    const result = await run({ tracked: "docs_root: .ce-artifacts\n" })
    expect(result.stdout).toContain("Artifact root: .ce-artifacts/ (from config.yaml)")
  })

  test("local docs_root is ignored; tracked wins", async () => {
    const result = await run({ local: "docs_root: from-local\n", tracked: "docs_root: from-tracked\n" })
    expect(result.stdout).toContain("Artifact root: from-tracked/ (from config.yaml)")
    expect(result.stdout).not.toContain("from-local/")
    expect(result.stdout).toContain("Local docs_root 'from-local' is ignored")
  })

  test("rejects an absolute value without defaulting (fail-closed)", async () => {
    const result = await run({ tracked: "docs_root: /etc\n" })
    expect(result.stdout).toContain("Invalid docs_root '/etc'")
    expect(result.stdout).toContain("absolute paths are not allowed")
    expect(result.stdout).toContain("project issue(s) found")
  })

  test("rejects a value that escapes the repository (AE3)", async () => {
    // `../outside` is caught by the up-front `..` traversal reject (a stricter,
    // earlier gate than the containment check); either way it fails closed.
    const result = await run({ tracked: "docs_root: ../outside\n" })
    expect(result.stdout).toContain("Invalid docs_root '../outside'")
    expect(result.stdout).toContain("path traversal ('..') is not allowed")
    expect(result.stdout).not.toContain("Artifact root:")
  })

  test("rejects `..` traversal through a non-existing segment (escape / repo-root / .git bypass)", async () => {
    // A `..` that traverses a not-yet-created path segment is NOT collapsed by
    // the existing-prefix symlink resolution, so without an explicit reject it
    // would escape the repo, hit the repo root, or reach .git/ while still
    // string-prefix matching the containment check. All must fail closed.
    for (const value of ["notexist/../../etc", "notexist/..", "notexist/../.git", "a/b/../c"]) {
      const result = await run({ tracked: `docs_root: ${value}\n` })
      expect(result.stdout, `${value} must be rejected`).toContain("path traversal ('..') is not allowed")
      expect(result.stdout, `${value} must not resolve`).not.toContain("Artifact root:")
    }
  })

  test("accepts a legitimate multi-segment repo-relative root", async () => {
    const result = await run({ tracked: "docs_root: .compound-engineering/artifacts\n" })
    expect(result.stdout).toContain("Artifact root: .compound-engineering/artifacts/")
    expect(result.stdout).not.toContain("Invalid docs_root")
  })

  test("rejects the repository root itself", async () => {
    const result = await run({ tracked: "docs_root: .\n" })
    expect(result.stdout).toContain("resolves to the repository root itself")
  })

  test("rejects a path inside .git/", async () => {
    const result = await run({ tracked: "docs_root: .git/foo\n" })
    expect(result.stdout).toContain("resolves inside .git/")
  })

  test("rejects an existing non-directory", async () => {
    const result = await run({
      tracked: "docs_root: afile\n",
      extra: async (root) => writeFile(path.join(root, "afile"), "x"),
    })
    expect(result.stdout).toContain("names an existing non-directory")
  })

  test("rejects a symlink whose real path escapes the repository", async () => {
    const result = await run({
      tracked: "docs_root: esclink/x\n",
      extra: async (root) => {
        await Bun.$`ln -s /tmp esclink`.cwd(root).quiet()
      },
    })
    expect(result.stdout).toContain("Invalid docs_root")
    expect(result.stdout).toContain("outside the repository")
  })

  test("rejects a docs_root whose intermediate component is an existing file", async () => {
    // `afile/nested` where `afile` is a file: the leaf-only non-directory check
    // passes (nested doesn't exist), but mkdir -p would fail, so /ce-setup must
    // not report it healthy.
    const result = await run({
      tracked: "docs_root: afile/nested\n",
      extra: async (root) => writeFile(path.join(root, "afile"), "x"),
    })
    expect(result.stdout).toContain("an intermediate path component is not a directory")
    expect(result.stdout).not.toContain("Artifact root:")
  })

  test("accepts a valid repo-relative root that does not yet exist (AE4)", async () => {
    const result = await run({ tracked: "docs_root: .ce-artifacts/nested\n" })
    expect(result.stdout).toContain("Artifact root: .ce-artifacts/nested/ (from config.yaml)")
    expect(result.stdout).not.toContain("Invalid docs_root")
  })
})

describe("ce-setup check-health Compound Packs section", () => {
  test("reports resolved packs and flags config errors as project issues", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await mkdir(path.join(root, "packs", "house-rules"), { recursive: true })
      await writeFile(path.join(root, "packs", "house-rules", "rule.md"), knowledgeFile("House rule"))
      await writeFile(
        path.join(root, "compound.yaml"),
        "uses:\n  - source: packs/house-rules\n  - source: packs/missing\n",
      )

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("Compound Packs")
      expect(result.stdout).toContain("pack house-rules")
      expect(result.stdout).toContain("Pack config error:")
      expect(result.stdout).toContain("project issue(s) found")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a packs: list left in config.yaml is reported with where its entries go", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, ".compound-engineering", "config.yaml"),
        CURRENT_VERSION_LINE + "packs:\n  - source: packs/house-rules\n",
      )

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("Retired config key 'packs' in config.yaml — No longer read")
      expect(result.stdout).toContain("uses: in compound.yaml at the repository root")
      expect(result.stdout).toContain("Pack config error: .compound-engineering/config.yaml: `packs:` is no longer read")
      expect(result.stdout).not.toContain("pack house-rules")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("skips quietly when no packs are configured", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.yaml"))

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("No packs configured")
      expect(result.stdout).not.toContain("Pack config error:")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  // Subdirectories are storage. A pack with a top-level rule may keep rule-shaped
  // drafts and evidence below it; the report counts them on the OK line and never
  // counts them as a project issue.
  test("notes rule-shaped files kept in subfolders on the pack's OK line, not as a warning or issue", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      const pack = path.join(root, "packs", "house-rules")
      await mkdir(path.join(pack, "research", "observations"), { recursive: true })
      await writeFile(path.join(pack, "rule.md"), knowledgeFile("House rule"))
      await writeFile(path.join(pack, "README.md"), knowledgeFile("About this pack"))
      await writeFile(path.join(pack, "research", "obs-001.md"), knowledgeFile("Observation 1"))
      await writeFile(path.join(pack, "research", "obs-002.md"), knowledgeFile("Observation 2"))
      await writeFile(path.join(pack, "research", "observations", "obs-003.md"), knowledgeFile("Two levels down"))
      await writeFile(path.join(root, ".compound-engineering", "config.yaml"), CURRENT_VERSION_LINE)
      await writeFile(path.join(root, "compound.yaml"), "uses:\n  - source: packs/house-rules\n")

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("  🟢  pack house-rules -- 2 rule-shaped file(s) in subfolders kept as storage")
      expect(result.stdout).not.toContain("that discovery never reads")
      expect(result.stdout).not.toContain("skipped pack file")
      expect(result.stdout).not.toContain("Pack config error:")
      expect(result.stdout).toContain("Project config healthy")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  // Resolver warnings relay into the report, so a pack that registers but can
  // never be discovered is visible from /ce-setup, not only at planning time.
  test("relays the resolver's nested-rule warning when a pack directory has rules only in a subdirectory", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      const pack = path.join(root, "compound-packs", "house-rules")
      await mkdir(path.join(pack, "research"), { recursive: true })
      await writeFile(path.join(pack, "README.md"), "# House rules\n\nSee research/.\n")
      await writeFile(path.join(pack, "research", "adr-001.md"), knowledgeFile("Decision 1"))
      await writeFile(path.join(root, "compound.yaml"), "uses:\n  - source: compound-packs\n")

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("publishes no packs")
      expect(result.stdout).toContain(
        "  🟡  compound.yaml:2: pack `house-rules` has 1 rule-shaped file(s) under `research/` that discovery never reads",
      )
      expect(result.stdout).not.toContain("Pack config error:")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

describe("ce-setup check-health rule status", () => {
  // A rule file whose `status` is neither accepted value is not published as a
  // rule. The report names the file and says where an undecided question goes,
  // as a warning: the pack itself is healthy and still resolves.
  test("names a file withheld for an undecided status and points at the pack's README", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    try {
      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      const pack = path.join(root, "compound-packs", "house-rules")
      writeRuleFile(pack, "no-parallel-json-api.md", "Pages receive server data as props", "status: settled")
      writeRuleFile(pack, "retry-policy.md", "Retries back off exponentially", "status: contested")
      await writeFile(path.join(root, ".compound-engineering", "config.yaml"), CURRENT_VERSION_LINE)
      await writeFile(path.join(root, "compound.yaml"), "uses:\n  - source: compound-packs/house-rules\n")

      const result = await runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("  🟢  pack house-rules\n")
      const withheld = result.stdout.split("\n").filter((line) => line.includes("retry-policy.md"))
      expect(withheld).toEqual([
        "  🟡  compound.yaml:2: pack file `house-rules/retry-policy.md` is not published as a rule -- `status: contested` is not `settled` or `working-rule`; an undecided question belongs in the pack's `README.md`, not in a rule",
      ])
      expect(result.stdout).not.toContain("no-parallel-json-api.md")
      expect(result.stdout).not.toContain("Pack config error:")
      expect(result.stdout).toContain("Project config healthy")
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

// A pack that extends another brings a pack the repo never declared, so its line
// says which one, and a link that did not take is a config error like any other.
describe("ce-setup check-health extended packs", () => {
  let root: string
  const health = async (uses: string, cache?: string) => {
    await writeFile(path.join(root, ".compound-engineering", "config.yaml"), CURRENT_VERSION_LINE)
    await writeFile(path.join(root, "compound.yaml"), `uses:\n${uses}`)
    return runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin", cache ? { CE_PACKS_CACHE_ROOT: cache } : undefined)
  }
  const writeBrand = async (home: string) => {
    writeKnowledgeFile(path.join(home, "every-visual"), "type.md", "Headings use the brand face")
    writeKnowledgeFile(path.join(home, "every-frontier"), "ground.md", "Pages sit on white")
    await writeFile(path.join(home, "every-frontier", "README.md"), "---\nextends: every-visual\n---\n\n# Frontier\n")
  }
  const packLines = (stdout: string) => stdout.split("\n").filter((line) => line.includes("  pack "))
  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    await initGitRepo(root)
    await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
    await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
    await writeBrand(path.join(root, "packs"))
  })
  afterAll(() => rm(root, { recursive: true, force: true }))

  test("shows on the extending pack's line which pack it extends", async () => {
    const result = await health("  - source: packs/every-frontier\n")
    expect(packLines(result.stdout)).toEqual(["  🟢  pack every-frontier -- extends every-visual", "  🟢  pack every-visual"])
    expect(result.stdout).toContain("Project config healthy")
  })

  test("shows it for a git source, beside the ref both packs came from", async () => {
    const upstream = await mkdtemp(path.join(os.tmpdir(), "ce-packs-up-"))
    const cache = await mkdtemp(path.join(os.tmpdir(), "ce-packs-cache-"))
    const g = (...args: string[]) => Bun.$`git -C ${upstream} ${args}`.env(isolatedGitEnv).quiet()
    try {
      await Bun.$`git init -q ${upstream}`.env(isolatedGitEnv).quiet()
      await writeBrand(path.join(upstream, "packs"))
      await g("add", "-A")
      await g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "p")
      await g("tag", "v1")
      const result = await health(`  - source: file://${upstream}\n    ref: v1\n    path: packs\n    pack: every-frontier\n`, cache)
      expect(packLines(result.stdout)).toEqual([
        "  🟢  pack every-frontier (v1) -- extends every-visual",
        "  🟢  pack every-visual (v1)",
      ])
    } finally {
      await rm(upstream, { recursive: true, force: true })
      await rm(cache, { recursive: true, force: true })
    }
  })

  test("reports a pack it cannot find as one config error and shows no link", async () => {
    const alone = await mkdtemp(path.join(os.tmpdir(), "ce-packs-alone-"))
    try {
      await writeBrand(alone)
      const result = await health(`  - source: ${alone}/every-frontier\n`)
      expect(packLines(result.stdout)).toEqual(["  🟢  pack every-frontier"])
      expect(result.stdout.match(/Pack config error:/g)?.length).toBe(1)
      expect(result.stdout).toContain("pack `every-frontier` extends `every-visual`, which is neither beside it")
      expect(result.stdout).toContain("1 project issue(s) found")
    } finally {
      await rm(alone, { recursive: true, force: true })
    }
  })
})

describe("ce-setup check-health pack drift note", () => {
  test("notes when a cached branch ref is behind upstream", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    const cache = await mkdtemp(path.join(os.tmpdir(), "ce-packs-cache-"))
    const upstream = await mkdtemp(path.join(os.tmpdir(), "ce-packs-up-"))
    const g = (...args: string[]) => Bun.$`git -C ${upstream} ${args}`.env(isolatedGitEnv).quiet()
    const commit = (message: string) => g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", message)
    try {
      await Bun.$`git init -q ${upstream}`.env(isolatedGitEnv).quiet()
      await mkdir(path.join(upstream, "rails"), { recursive: true })
      await writeFile(path.join(upstream, "rails", "r.md"), knowledgeFile("Rule"))
      await g("add", "-A")
      await commit("p")
      const branch = (await g("branch", "--show-current").text()).trim()

      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, "compound.yaml"),
        `uses:\n  - source: file://${upstream}\n    ref: ${branch}\n`,
      )

      const run = () => runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin", { CE_PACKS_CACHE_ROOT: cache })

      // First run caches the branch at its current tip: no drift note.
      const first = await run()
      expect(first.stdout).toContain("pack rails")
      expect(first.stdout).not.toContain("behind upstream")

      // Advance upstream; the cached resolution is now stale.
      await writeFile(path.join(upstream, "rails", "r2.md"), knowledgeFile("Rule 2"))
      await g("add", "-A")
      await commit("later")

      const second = await run()
      expect(second.stdout).toContain("behind upstream")
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(cache, { recursive: true, force: true })
      await rm(upstream, { recursive: true, force: true })
    }
  })

  // A tag is not immutable: `git tag --force` moves it upstream while every
  // machine that already cached it keeps the old commit. Only a full commit id
  // is exempt from the remote comparison.
  test("notes when a cached tag was force-moved upstream", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-"))
    const cache = await mkdtemp(path.join(os.tmpdir(), "ce-packs-cache-"))
    const upstream = await mkdtemp(path.join(os.tmpdir(), "ce-packs-up-"))
    const g = (...args: string[]) => Bun.$`git -C ${upstream} ${args}`.env(isolatedGitEnv).quiet()
    const commit = (message: string) => g("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", message)
    try {
      await Bun.$`git init -q ${upstream}`.env(isolatedGitEnv).quiet()
      await mkdir(path.join(upstream, "rails"), { recursive: true })
      await writeFile(path.join(upstream, "rails", "r.md"), knowledgeFile("Rule"))
      await g("add", "-A")
      await commit("p")
      await g("-c", "user.email=t@t", "-c", "user.name=t", "tag", "-a", "v1", "-m", "v1")

      await initGitRepo(root)
      await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
      await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
      await writeFile(
        path.join(root, "compound.yaml"),
        `uses:\n  - source: file://${upstream}\n    ref: v1\n`,
      )

      const run = () => runCheckHealth(root, process.env.PATH ?? "/usr/bin:/bin", { CE_PACKS_CACHE_ROOT: cache })

      const first = await run()
      expect(first.stdout).toContain("pack rails (v1)")
      expect(first.stdout).not.toContain("behind upstream")

      // Move the tag to a new commit; the cached checkout still holds the old one.
      await writeFile(path.join(upstream, "rails", "r2.md"), knowledgeFile("Rule 2"))
      await g("add", "-A")
      await commit("later")
      await g("-c", "user.email=t@t", "-c", "user.name=t", "tag", "-f", "-a", "v1", "-m", "v1 moved")

      const second = await run()
      expect(second.stdout).toContain("pack rails (v1) -- cached resolution is behind upstream")
    } finally {
      await rm(root, { recursive: true, force: true })
      await rm(cache, { recursive: true, force: true })
      await rm(upstream, { recursive: true, force: true })
    }
  })
})

describe("ce-setup check-health cross-model peers prerequisite", () => {
  // A PATH with the system tools but no node, npx, or npm, so each test decides
  // which of them exist regardless of what the host has installed.
  let sandbox: string
  let systemBin: string

  beforeAll(async () => {
    sandbox = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-node-"))
    systemBin = path.join(sandbox, "system-bin")
    await mkdir(systemBin)
    for (const dir of ["/usr/bin", "/bin"]) {
      for (const name of await readdir(dir).catch(() => [] as string[])) {
        if (["node", "npx", "npm"].includes(name)) continue
        // A name in both directories keeps the /usr/bin entry, as it would on PATH.
        await symlink(path.join(dir, name), path.join(systemBin, name)).catch((error) => {
          if (error.code !== "EEXIST") throw error
        })
      }
    }
  })

  afterAll(async () => {
    await rm(sandbox, { recursive: true, force: true })
  })

  async function runWithNode(
    opts: { nodeVersion?: string; npx?: boolean; args?: string[] },
  ): Promise<RunResult & { npxCalls: string[]; npxDirs: string[]; root: string }> {
    const root = await mkdtemp(path.join(sandbox, "run-"))
    const stubBin = path.join(root, "stub-bin")
    const npxLog = path.join(root, "npx.log")
    const writeStub = async (name: string, body: string) => {
      await writeFile(path.join(stubBin, name), `#!/bin/sh\n${body}\n`)
      await chmod(path.join(stubBin, name), 0o755)
    }
    await mkdir(stubBin)
    if (opts.nodeVersion !== undefined) await writeStub("node", `echo '${opts.nodeVersion}'`)
    if (opts.npx) await writeStub("npx", `echo "$*" >> '${npxLog}'; pwd -P >> '${npxLog}.pwd'`)
    const result = await runCheckHealth(root, `${stubBin}:${systemBin}`, {}, opts.args)
    const npxCalls = (await readFile(npxLog, "utf8").catch(() => "")).split("\n").filter(Boolean)
    const npxDirs = (await readFile(`${npxLog}.pwd`, "utf8").catch(() => "")).split("\n").filter(Boolean)
    return { ...result, npxCalls, npxDirs, root }
  }

  test.each(["24.17.0", "v22.13.0"])("Node %s with npx is available", async (version) => {
    const result = await runWithNode({ nodeVersion: version, npx: true })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain(`🟢  node -- cross-model peers (Node ${version.replace(/^v/, "")}, npx)`)
  })

  test.each(["20.11.0", "v22.12.1"])("Node %s is unavailable with the upgrade remedy", async (version) => {
    const result = await runWithNode({ nodeVersion: version, npx: true })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("🟡  node -- unavailable: cross-model peers")
    expect(result.stdout).toContain(`Node ${version.replace(/^v/, "")} is too old; cross-model peers need Node 22.13 or newer`)
  })

  test("an unreadable Node version is unavailable", async () => {
    const result = await runWithNode({ nodeVersion: "garbage", npx: true })
    expect(result.stdout).toContain("🟡  node -- unavailable: cross-model peers")
    expect(result.stdout).toContain("cannot read the Node version")
  })

  test("Node without npx is unavailable", async () => {
    const result = await runWithNode({ nodeVersion: "24.17.0" })
    expect(result.stdout).toContain("🟡  node -- unavailable: cross-model peers")
    expect(result.stdout).toContain("npx not found")
  })

  test("a health run without the warm flag fetches nothing", async () => {
    const result = await runWithNode({ nodeVersion: "24.17.0", npx: true })
    expect(result.exitCode).toBe(0)
    expect(result.npxCalls).toEqual([])
  })

  test("the warm step caches exactly the pinned acpx and adapter specs", async () => {
    const script = await readFile(checkHealthScript, "utf8")
    const adapterSpecs = script.match(/^ACPX_ADAPTER_SPECS="([^"]+)"$/m)?.[1].split(" ") ?? []
    const result = await runWithNode({ nodeVersion: "24.17.0", npx: true, args: ["--warm-acpx"] })

    expect(result.exitCode).toBe(0)
    expect(adapterSpecs.length).toBeGreaterThan(0)
    expect(result.npxCalls).toEqual(
      [ACPX_RANGE, ...adapterSpecs].map((spec) => `--yes --package=${spec} -- node --version`),
    )
    expect(result.stdout).not.toContain("Optional capabilities")
    // npx resolves packages from its working directory first, so the warm must
    // not run from the user's project.
    expect(result.npxDirs.length).toBe(result.npxCalls.length)
    for (const dir of result.npxDirs) expect(dir.startsWith(await realpath(result.root))).toBe(false)
  })

  test("the warm step fetches nothing when the Node prerequisite is unmet", async () => {
    const result = await runWithNode({ nodeVersion: "20.11.0", npx: true, args: ["--warm-acpx"] })
    expect(result.exitCode).toBe(1)
    expect(result.stdout).toContain("Cannot warm the npm cache")
    expect(result.npxCalls).toEqual([])
  })

  test("pins the same acpx version as the peer workers, on one line each", async () => {
    const script = await readFile(checkHealthScript, "utf8")
    const versions = [...script.matchAll(/^ACPX_VERSION="([^"]+)"$/gm)].map((m) => m[1])
    expect(versions).toEqual([ACPX_PIN])
    expect(script.match(/^ACPX_ADAPTER_SPECS="[^"]+"$/gm)?.length).toBe(1)
  })

  test("setup offers the cache warm and runs it only on approval", async () => {
    const [skill, reference] = await Promise.all([
      readFile(path.join(repoRoot, "skills", "ce-setup", "SKILL.md"), "utf8"),
      readFile(path.join(repoRoot, "skills", "ce-setup", "references", "acpx-cache-warm.md"), "utf8"),
    ])
    expect(skill).toContain("references/acpx-cache-warm.md")
    expect(reference).toContain("--warm-acpx")
    expect(reference).toMatch(/only (after|if) the user approves/i)
  })
})

describe("ce-setup check-health Antigravity peer", () => {
  const registry = "https://github.com/agentclientprotocol/registry/blob/main/antigravity-acp/agent.json"
  const enabledAntigravity = "work_engine_mode: prefer\nwork_engine_preferences:\n  - harness: antigravity\n"

  async function runAntigravity(
    opts: { config?: string; agyCli?: boolean; runtime?: boolean; helperBeside?: boolean; explicitHelper?: boolean },
  ): Promise<RunResult & { root: string }> {
    const root = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-agy-"))
    const stubBin = path.join(root, "stub-bin")
    await mkdir(stubBin)
    const writeExecutable = async (file: string) => {
      await writeFile(file, "#!/bin/sh\nexit 0\n")
      await chmod(file, 0o755)
    }
    if (opts.agyCli) await writeExecutable(path.join(stubBin, "agy"))
    if (opts.runtime) await writeExecutable(path.join(stubBin, "agy_acp_server.par"))
    if (opts.helperBeside) await writeExecutable(path.join(stubBin, "localharness_external"))
    const extraEnv: Record<string, string> = {}
    if (opts.explicitHelper) {
      const helper = path.join(root, "elsewhere", "localharness_external")
      await mkdir(path.dirname(helper))
      await writeExecutable(helper)
      extraEnv.ANTIGRAVITY_HARNESS_PATH = helper
    }
    if (opts.config === undefined) {
      await initGitRepo(root)
    } else {
      await initConfiguredRepo(root, opts.config)
    }
    try {
      const result = await runCheckHealth(root, `${stubBin}:/usr/bin:/bin`, extraEnv)
      return { ...result, root }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }

  test("an antigravity work_engine_preferences entry validates clean", async () => {
    const result = await runAntigravity({ config: enabledAntigravity, runtime: true, helperBeside: true })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("CE Work implementation engine: prefer -> antigravity@default")
    expect(result.stdout).not.toContain("invalid harness")
    expect(result.stdout).toContain("Project config healthy")
  })

  test("an antigravity effort outside low|medium|high warns with the allowed levels", async () => {
    const result = await runAntigravity({ config: `${enabledAntigravity}work_engine_effort:\n  antigravity: xhigh\n` })

    expect(result.stdout).toContain(
      "work_engine_effort in config.local.yaml sets antigravity to 'xhigh'; Antigravity takes low, medium, or high",
    )
    expect(result.stdout).not.toContain("Project config healthy")
  })

  test("an antigravity effort within its levels adds no warning", async () => {
    const result = await runAntigravity({ config: `${enabledAntigravity}work_engine_effort: {antigravity: "medium"}\n` })

    expect(result.stdout).not.toContain("work_engine_effort")
  })

  test("a configured peer with no runtime on PATH reports the missing runtime and the download", async () => {
    const result = await runAntigravity({ config: "cross_model_peer: antigravity\n" })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("🟡  antigravity -- unavailable: Gemini cross-model peer")
    expect(result.stdout).toContain("agy_acp_server.par not found on PATH")
    expect(result.stdout).toContain(registry)
  })

  test("agy CLI on PATH satisfies antigravity without agy_acp_server.par or localharness_external", async () => {
    const result = await runAntigravity({ agyCli: true })

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain("🟢  antigravity -- Gemini cross-model peer (agy acp found)")
    expect(result.stdout).not.toContain(registry)
  })

  test("the runtime on PATH with no helper reports the missing helper", async () => {
    const result = await runAntigravity({ runtime: true })

    expect(result.stdout).toContain("🟡  antigravity -- unavailable: Gemini cross-model peer")
    expect(result.stdout).toContain(`localharness_external not found at ${path.join(result.root, "stub-bin", "localharness_external")}`)
    expect(result.stdout).toContain(registry)
  })

  test("an explicit ANTIGRAVITY_HARNESS_PATH to a working helper is usable", async () => {
    const result = await runAntigravity({ runtime: true, explicitHelper: true })

    expect(result.stdout).toContain("🟢  antigravity -- Gemini cross-model peer (runtime and helper found)")
    expect(result.stdout).not.toContain(registry)
  })

  test("says nothing about Antigravity when it is neither configured nor installed", async () => {
    const result = await runAntigravity({ config: enabledAntigravity.replace("antigravity", "codex") })

    expect(result.stdout).not.toMatch(/antigravity/i)
  })
})

describe("ce-setup check-health config template status", () => {
  let sandbox: string
  let noPythonBin: string

  beforeAll(async () => {
    sandbox = await mkdtemp(path.join(os.tmpdir(), "ce-setup-health-template-"))
    // The system tools without any Python interpreter, for the skip path.
    noPythonBin = path.join(sandbox, "no-python-bin")
    await mkdir(noPythonBin)
    for (const dir of ["/usr/bin", "/bin"]) {
      for (const name of await readdir(dir).catch(() => [] as string[])) {
        if (name.startsWith("python") || name === "py") continue
        await symlink(path.join(dir, name), path.join(noPythonBin, name)).catch((error) => {
          if (error.code !== "EEXIST") throw error
        })
      }
    }
  })

  afterAll(async () => {
    await rm(sandbox, { recursive: true, force: true })
  })

  async function run(
    files: { tracked?: string; local?: string; example?: string },
    pathValue = "/usr/bin:/bin",
  ): Promise<RunResult> {
    const root = await mkdtemp(path.join(sandbox, "run-"))
    await initGitRepo(root)
    await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
    await writeFile(
      path.join(root, ".compound-engineering", "config.example.yaml"),
      files.example ?? (await readFile(configTemplate, "utf8")),
    )
    await writeFile(path.join(root, ".gitignore"), ".compound-engineering/*.local.yaml\n")
    if (files.tracked !== undefined) await writeFile(path.join(root, ".compound-engineering", "config.yaml"), files.tracked)
    if (files.local !== undefined) await writeFile(path.join(root, ".compound-engineering", "config.local.yaml"), files.local)
    return runCheckHealth(root, pathValue)
  }

  test("a current config.yaml says so and stays healthy", async () => {
    const result = await run({ tracked: await readFile(configTemplate, "utf8") })
    expect(result.stdout).toContain("Repo config matches the current template")
    expect(result.stdout).toContain("Project config healthy")
  })

  test("a config.yaml with no version line is out of date and counts as an issue", async () => {
    const result = await run({ tracked: "cross_model_peer: codex\n" })
    expect(result.stdout).toContain("Repo config was written from an older template (template version missing")
    expect(result.stdout).toContain("1 project issue(s) found")
  })

  test("without Python the status row is skipped and retired settings are still reported", async () => {
    const result = await run({ tracked: "plan_use_fable: true\n" }, noPythonBin)
    expect(result.stdout).toContain("No Python interpreter found; config template status not checked")
    expect(result.stdout).not.toContain("Repo config was written")
    expect(result.stdout).toContain("Retired config key 'plan_use_fable' in config.yaml")
  })

  test("files written by a newer plugin are reported, not counted, and the example is not called outdated", async () => {
    const newer = (await readFile(configTemplate, "utf8")).replace(/template-version: \d+/, "template-version: 99")
    const result = await run({ tracked: newer, example: newer })
    expect(result.stdout).toContain("Repo config was written by a newer plugin")
    expect(result.stdout).toContain("Example config was written by a newer plugin; not refreshed")
    expect(result.stdout).not.toContain("Example config outdated")
    expect(result.stdout).toContain("Project config healthy")
  })

  test("a config.yaml with a malformed version line is reported, not refreshed, and counts as an issue", async () => {
    const malformed = (await readFile(configTemplate, "utf8")).replace(/template-version: \d+/, "template-version: one")
    const result = await run({ tracked: malformed })
    expect(result.stdout).toContain("Repo config cannot be refreshed automatically")
    expect(result.stdout).toContain("is not a whole number")
    expect(result.stdout).toContain("1 project issue(s) found")
  })

  test("a local config from a newer plugin, or one outside the supported YAML, is skipped and not counted", async () => {
    const newer = (await readFile(configTemplate, "utf8")).replace(/template-version: \d+/, "template-version: 99")
    const fromNewer = await run({ local: newer })
    expect(fromNewer.stdout).toContain("Local config was written by a newer plugin")
    expect(fromNewer.stdout).toContain("Project config healthy")

    const unrefreshable = await run({ local: "plan_model: fable\ncross_model_peer: codex\nplan_model: opus\n" })
    expect(unrefreshable.stdout).toContain("Local config cannot be changed automatically: config.local.yaml:3: duplicate setting `plan_model`")
    expect(unrefreshable.stdout).toContain("Project config healthy")
  })

  test("a refresh script that prints no status is reported and counted", async () => {
    const skillCopy = path.join(sandbox, "skill-copy")
    await cp(path.join(repoRoot, "skills", "ce-setup"), skillCopy, { recursive: true })
    await writeFile(path.join(skillCopy, "scripts", "config-refresh.py"), "import sys\nsys.exit(3)\n")
    const root = await mkdtemp(path.join(sandbox, "run-"))
    await initGitRepo(root)
    await mkdir(path.join(root, ".compound-engineering"), { recursive: true })
    await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.example.yaml"))
    await copyFile(configTemplate, path.join(root, ".compound-engineering", "config.yaml"))
    const proc = Bun.spawn(["bash", path.join(skillCopy, "scripts", "check-health")], {
      cwd: root,
      env: { ...process.env, HOME: root, PATH: "/usr/bin:/bin", CODEX_HOME: path.join(root, ".codex") },
      stdout: "pipe",
      stderr: "pipe",
    })
    const [, stdout] = await Promise.all([proc.exited, new Response(proc.stdout).text()])
    expect(stdout).toContain("config-refresh.py failed to run")
    expect(stdout).toContain("1 project issue(s) found")
  })

  test("an unrecognized local key is an informational line that leaves the count alone", async () => {
    const result = await run({ local: "work_engine_prefs: []\n" })
    expect(result.stdout).toContain(
      "Unrecognized config key 'work_engine_prefs' in config.local.yaml (close match: work_engine_preferences)",
    )
    expect(result.stdout).toContain("Project config healthy")
  })

  test("a legacy full-template local file is reported for cutting down", async () => {
    const legacy = await readFile(
      path.join(repoRoot, "tests", "fixtures", "ce-config-refresh", "config-local-template-2026-08-11.yaml"),
      "utf8",
    )
    const result = await run({ local: legacy })
    expect(result.stdout).toContain("Local config is a full copy of the old local template")
    expect(result.stdout).toContain("1 project issue(s) found")
  })
})
