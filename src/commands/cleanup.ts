import { defineCommand } from "citty"
import fs from "fs/promises"
import os from "os"
import path from "path"
import { fileURLToPath } from "url"
import {
  type CurrentPluginSkills,
  getLegacyCodexArtifacts,
  getLegacyCopilotArtifacts,
  getLegacyDroidArtifacts,
  getLegacyKiroArtifacts,
  getLegacyOpenCodeArtifacts,
  getLegacyPiArtifacts,
  getLegacyPluginArtifacts,
  getLegacyWindsurfArtifacts,
} from "../data/plugin-legacy-artifacts"
import { isManagedCodexAgentsSymlink, readCodexInstallManifest, resolveCodexManagedRoots } from "../utils/codex-legacy-install"
import { commandNameToRelativePath, isSafeManagedPath, pathExists, readJson, readText, sanitizePathName, walkFiles } from "../utils/files"
import { parseFrontmatter } from "../utils/frontmatter"
import { moveLegacyArtifactToBackup } from "../utils/legacy-backup"
import { classifyCodexLegacyPromptOwnership, isLegacyAgentArtifactOwned, isLegacySkillArtifactOwned } from "../utils/legacy-cleanup"
import { resolveOpenCodeGlobalRoot } from "../utils/opencode-config"
import { expandHome, resolveCodexHome, resolveTargetHome } from "../utils/resolve-home"

const cleanupTargets = ["codex", "opencode", "pi", "kiro", "copilot", "droid", "qwen", "windsurf"] as const
type CleanupTarget = typeof cleanupTargets[number]

type CleanupResult = {
  target: CleanupTarget
  root: string
  moved: number
}

export default defineCommand({
  meta: {
    name: "cleanup",
    description: "Back up stale compound-engineering artifacts from previous installs",
  },
  args: {
    plugin: {
      type: "positional",
      required: false,
      description: "Plugin name or local plugin path (default: compound-engineering)",
    },
    target: {
      type: "string",
      default: "all",
      description: "Target to clean: codex | opencode | pi | kiro | copilot | droid | qwen | windsurf | all",
    },
    output: {
      type: "string",
      alias: "o",
      description: "Workspace/project root for workspace-scoped legacy installs",
    },
    codexHome: {
      type: "string",
      alias: "codex-home",
      description: "Codex root to clean (default: $CODEX_HOME or ~/.codex)",
    },
    piHome: {
      type: "string",
      alias: "pi-home",
      description: "Pi root to clean (default: ~/.pi/agent)",
    },
    opencodeHome: {
      type: "string",
      alias: "opencode-home",
      description: "OpenCode root to clean (default: $OPENCODE_CONFIG_DIR or ~/.config/opencode)",
    },
    kiroHome: {
      type: "string",
      alias: "kiro-home",
      description: "Kiro root to clean (default: ./.kiro)",
    },
    copilotHome: {
      type: "string",
      alias: "copilot-home",
      description: "Copilot root to clean (default: ~/.copilot)",
    },
    droidHome: {
      type: "string",
      alias: "droid-home",
      description: "Droid root to clean (default: ~/.factory)",
    },
    qwenHome: {
      type: "string",
      alias: "qwen-home",
      description: "Qwen root to clean for legacy Bun installs (default: ~/.qwen)",
    },
    windsurfHome: {
      type: "string",
      alias: "windsurf-home",
      description: "Deprecated Windsurf root to clean (default: ~/.codeium/windsurf)",
    },
    agentsHome: {
      type: "string",
      alias: "agents-home",
      description: "Shared .agents root to clean for shadowing skills (default: ~/.agents)",
    },
  },
  async run({ args }) {
    const pluginPath = await resolveCleanupPluginPath(args.plugin ? String(args.plugin) : "compound-engineering")
    const plugin = await loadCurrentPluginSkills(pluginPath)
    const targetNames = resolveCleanupTargets(String(args.target))
    const outputRoot = resolveWorkspaceRoot(args.output)
    const hasExplicitOpenCodeHome = hasExplicitValue(args.opencodeHome)
    const roots = {
      codexHome: resolveCodexHome(args.codexHome),
      piHome: resolveTargetHome(args.piHome, path.join(os.homedir(), ".pi", "agent")),
      // Respect OPENCODE_CONFIG_DIR before falling back to the XDG default so
      // cleanup scans the same directory the retired installer wrote to.
      opencodeHome: resolveTargetHome(args.opencodeHome, resolveOpenCodeGlobalRoot()),
      kiroHome: resolveTargetHome(args.kiroHome, path.join(outputRoot, ".kiro")),
      copilotHome: resolveTargetHome(args.copilotHome, path.join(os.homedir(), ".copilot")),
      droidHome: resolveTargetHome(args.droidHome, path.join(os.homedir(), ".factory")),
      qwenHome: resolveTargetHome(args.qwenHome, path.join(os.homedir(), ".qwen")),
      windsurfHome: resolveTargetHome(args.windsurfHome, path.join(os.homedir(), ".codeium", "windsurf")),
      agentsHome: resolveTargetHome(args.agentsHome, path.join(os.homedir(), ".agents")),
      workspaceRoot: outputRoot,
      hasExplicitOutput: hasExplicitValue(args.output),
      hasExplicitOpenCodeHome,
    }

    const results: CleanupResult[] = []
    for (const target of targetNames) {
      results.push(...await cleanupTarget(target, plugin, roots))
    }

    const total = results.reduce((sum, result) => sum + result.moved, 0)
    for (const result of results) {
      console.log(`Cleaned ${result.target} at ${result.root}: backed up ${result.moved} artifact(s)`)
    }
    console.log(`Cleanup complete for ${plugin.pluginName}: backed up ${total} artifact(s).`)
  },
})

async function cleanupTarget(
  target: CleanupTarget,
  plugin: CurrentPluginSkills,
  roots: {
    codexHome: string
    piHome: string
    opencodeHome: string
    kiroHome: string
    copilotHome: string
    droidHome: string
    qwenHome: string
    windsurfHome: string
    agentsHome: string
    workspaceRoot: string
    hasExplicitOutput: boolean
    hasExplicitOpenCodeHome: boolean
  },
): Promise<CleanupResult[]> {
  switch (target) {
    case "codex":
      return [
        await cleanupCodex(plugin, roots.codexHome),
        await cleanupCodexSharedAgents(plugin, roots.agentsHome, roots.codexHome),
      ]
    case "opencode": {
      // When `--output <workspace>` is passed (without an explicit
      // `--opencode-home`), the retired installer wrote managed artifacts under
      // `<workspace>/.opencode/{agents,skills,commands,plugins}`. Cleanup must
      // scan the same directory or stale workspace artifacts get left behind.
      // An explicit `--opencode-home` remains authoritative so users can still
      // target a specific global-style root. When neither is set, fall back to
      // the OpenCode global root (OPENCODE_CONFIG_DIR / XDG default).
      if (roots.hasExplicitOpenCodeHome) {
        return [await cleanupOpenCode(plugin, roots.opencodeHome)]
      }
      if (roots.hasExplicitOutput) {
        return [await cleanupOpenCode(plugin, resolveOpenCodeWorkspaceRoot(roots.workspaceRoot))]
      }
      return [await cleanupOpenCode(plugin, roots.opencodeHome)]
    }
    case "pi":
      return [await cleanupPi(plugin, roots.piHome)]
    case "kiro":
      return [await cleanupKiro(plugin, roots.kiroHome)]
    case "copilot": {
      // Same race-prevention as Copilot below: if a user points `--copilot-home`,
      // `--output`, or `--agents-home` at the same directory these parallel
      // passes collide on renames. Default values are distinct so the dedup
      // is mostly defensive, but keep the shape consistent across targets
      // that fan out with `Promise.all`.
      const rootsToClean = roots.hasExplicitOutput
        ? [resolveCopilotWorkspaceRoot(roots.workspaceRoot)]
        : await dedupeRoots([roots.copilotHome, resolveCopilotWorkspaceRoot(roots.workspaceRoot), roots.agentsHome])
      return await Promise.all(rootsToClean.map((root) => cleanupCopilot(plugin, root)))
    }
    case "droid":
      return [await cleanupDroid(plugin, roots.hasExplicitOutput ? resolveDroidWorkspaceRoot(roots.workspaceRoot) : roots.droidHome)]
    case "qwen":
      return [await cleanupQwen(plugin, roots.qwenHome)]
    case "windsurf": {
      // Same race-prevention as Copilot: dedup after path resolution
      // so overlapping overrides can't produce concurrent renames on the
      // same directory.
      const rootsToClean = roots.hasExplicitOutput
        ? [resolveWindsurfWorkspaceRoot(roots.workspaceRoot)]
        : await dedupeRoots([roots.windsurfHome, resolveWindsurfWorkspaceRoot(roots.workspaceRoot)])
      return await Promise.all(rootsToClean.map((root) => cleanupWindsurf(plugin, root)))
    }
  }
}

async function cleanupCodex(plugin: CurrentPluginSkills, codexRoot: string): Promise<CleanupResult> {
  const artifacts = getLegacyCodexArtifacts(plugin.pluginName)
  // The retired installer kept its copy of each current skill under
  // `skills/<plugin>/<name>`. A name that still ships stays there; the plugin
  // ships no prompts or agents, so every namespaced prompt and agent is stale.
  const currentNamespacedSkills = new Set(plugin.skills.map(sanitizePathName))
  const managedDir = path.join(codexRoot, plugin.pluginName)
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(codexRoot, "skills"), skillName, "Codex")
    if (!currentNamespacedSkills.has(skillName)) {
      moved += await moveIfExists(
        managedDir,
        "skills",
        path.join(codexRoot, "skills", plugin.pluginName),
        skillName,
        "Codex",
      )
    }
  }
  for (const promptFile of artifacts.prompts) {
    // Ownership gate: `~/.codex/prompts/` is a shared directory across plugins
    // and user-authored prompts. A filename match against the historical CE
    // allow-list is not a strong enough signal — a user who creates
    // `~/.codex/prompts/ce-plan.md` for their own workflow would otherwise see
    // it swept into `compound-engineering/legacy-backup/` on every cleanup run.
    // Uses the same body + frontmatter check as `cleanupStalePrompts`.
    // "unknown" (no fingerprint on record) falls through so fully-retired
    // historical wrappers still get cleaned up. Manifest-driven migration
    // below is already safe because it only touches files CE recorded writing.
    const promptPath = path.join(codexRoot, "prompts", promptFile)
    const ownership = await classifyCodexLegacyPromptOwnership(promptPath)
    if (ownership === "foreign") continue
    moved += await moveIfExists(managedDir, "prompts", path.join(codexRoot, "prompts"), promptFile, "Codex")
  }
  for (const agentFile of artifacts.agents ?? []) {
    moved += await moveIfExists(
      managedDir,
      "agents",
      path.join(codexRoot, "agents", plugin.pluginName),
      agentFile,
      "Codex",
    )
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(codexRoot, "agents"), agentFile, "Codex", ".toml")
  }

  // Manifest-driven migration: read the previous install's manifest and
  // migrate any entries the plugin no longer ships. This catches artifacts
  // whose *type or emission format* changed between CE versions (e.g., agents
  // that were emitted as generated skills under `skills/<plugin>/<agent-name>/`
  // and later as TOML custom agents under `agents/<plugin>/<name>.toml`). The
  // historical allow-list only covers renamed/removed names — it does not
  // cover current-named artifacts that moved locations.
  const installedManifest = await readCodexInstallManifest(codexRoot, plugin.pluginName)
  if (installedManifest) {
    for (const skillName of installedManifest.skills) {
      if (currentNamespacedSkills.has(skillName)) continue
      moved += await moveIfExists(
        managedDir,
        "skills",
        path.join(codexRoot, "skills", plugin.pluginName),
        skillName,
        "Codex",
      )
    }
    for (const promptFile of installedManifest.prompts) {
      moved += await moveIfExists(managedDir, "prompts", path.join(codexRoot, "prompts"), promptFile, "Codex")
    }
    for (const agentFile of installedManifest.agents) {
      moved += await moveIfExists(
        managedDir,
        "agents",
        path.join(codexRoot, "agents", plugin.pluginName),
        agentFile,
        "Codex",
      )
    }
  }

  return { target: "codex", root: codexRoot, moved }
}

async function cleanupCodexSharedAgents(
  plugin: CurrentPluginSkills,
  agentsRoot: string,
  codexRoot: string,
): Promise<CleanupResult> {
  // Ownership check: `~/.agents/skills/` is a cross-plugin shared store, so a
  // name collision alone is not a strong enough signal to move an entry. CE
  // only ever emitted symlinks into this tree pointing at skill directories
  // inside its own Codex install root, so we restrict cleanup to symlinks
  // whose resolved target lives inside a CE-managed Codex root. Plain files
  // or directories at colliding names are user-authored by definition and
  // left alone; symlinks pointing elsewhere (another plugin, a user's own
  // skill checkout) are similarly skipped.
  const artifacts = getLegacyCodexArtifacts(plugin.pluginName)
  const managedDir = path.join(agentsRoot, "compound-engineering")
  const agentsSkillsDir = path.join(agentsRoot, "skills")
  const managedRoots = await resolveCodexManagedRoots(codexRoot, plugin.pluginName)
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveIfSymlinkManaged(
      managedDir,
      "skills",
      agentsSkillsDir,
      skillName,
      ".agents",
      managedRoots,
    )
  }
  return { target: "codex", root: agentsRoot, moved }
}

async function moveIfSymlinkManaged(
  managedDir: string,
  kind: string,
  artifactRoot: string,
  relativePath: string,
  label: string,
  managedRoots: string[],
): Promise<number> {
  // Defense in depth — same guard as `moveIfExists`: even though legacy
  // allow-list names are safe by construction, re-check the join so a future
  // caller can't issue an out-of-tree rename via `moveLegacyArtifactToBackup`.
  if (!isSafeManagedPath(artifactRoot, relativePath)) return 0
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  if (!(await isManagedCodexAgentsSymlink(artifactPath, managedRoots))) return 0
  // `isManagedCodexAgentsSymlink` already verified this symlink's resolved
  // target lives inside a CE-managed Codex root -- that is stronger proof of
  // CE ownership than the generic "is a symlink" preservation guard, and the
  // whole point of this sweep is to relocate the symlink node itself. Skip
  // the guard so it doesn't block moving a confirmed CE-owned symlink.
  await moveLegacyArtifactToBackup(managedDir, kind, artifactRoot, relativePath, label, { skipSymlinkGuard: true })
  return 1
}

async function cleanupOpenCode(plugin: CurrentPluginSkills, opencodeRoot: string): Promise<CleanupResult> {
  const artifacts = getLegacyOpenCodeArtifacts(plugin)
  const managedDir = path.join(opencodeRoot, "compound-engineering")
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(opencodeRoot, "skills"), skillName, "OpenCode")
  }
  for (const agentPath of artifacts.agents) {
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(opencodeRoot, "agents"), agentPath, "OpenCode", ".md")
  }
  for (const commandPath of artifacts.commands) {
    moved += await moveIfExists(managedDir, "commands", path.join(opencodeRoot, "commands"), commandPath, "OpenCode")
  }
  return { target: "opencode", root: opencodeRoot, moved }
}

async function cleanupPi(plugin: CurrentPluginSkills, piRoot: string): Promise<CleanupResult> {
  const artifacts = getLegacyPiArtifacts(plugin)
  const managedDir = path.join(piRoot, "compound-engineering")
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(piRoot, "skills"), skillName, "Pi")
  }
  for (const promptFile of artifacts.prompts) {
    moved += await moveIfExists(managedDir, "prompts", path.join(piRoot, "prompts"), promptFile, "Pi")
  }
  for (const agentPath of artifacts.agents ?? []) {
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(piRoot, "agents"), agentPath, "Pi", ".md")
  }
  return { target: "pi", root: piRoot, moved }
}

async function cleanupKiro(plugin: CurrentPluginSkills, kiroRoot: string): Promise<CleanupResult> {
  const artifacts = getLegacyKiroArtifacts(plugin)
  // Kiro has no native install to protect, so CE-owned copies of current
  // skills are stale here too. The ownership check still gates every move.
  const skillNames = new Set([
    ...artifacts.skills,
    ...plugin.skills.map(sanitizePathName),
  ])
  const agentNames = new Set(artifacts.agents)
  const managedDir = path.join(kiroRoot, "compound-engineering")
  let moved = 0
  for (const skillName of skillNames) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(kiroRoot, "skills"), skillName, "Kiro")
  }
  for (const agentName of agentNames) {
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(kiroRoot, "agents", "prompts"), `${agentName}.md`, "Kiro", ".md")
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(kiroRoot, "agents"), `${agentName}.json`, "Kiro", ".json")
  }
  return { target: "kiro", root: kiroRoot, moved }
}

async function cleanupCopilot(plugin: CurrentPluginSkills, copilotRoot: string): Promise<CleanupResult> {
  // IMPORTANT: legacy detection for Copilot roots must be driven exclusively
  // by the historical allow-list returned from `getLegacyCopilotArtifacts`
  // (see EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN). Mirrors the Codex/Droid/Windsurf
  // cleanup fixes: seeding candidates from the current plugin's skills would
  // sweep up user-authored files at workspace paths like
  // `.github/skills/ce-plan/SKILL.md` or `.github/agents/<name>.agent.md` that
  // happen to share a name with a current CE artifact but were never
  // installed by this plugin. The Copilot writer has been removed — users now
  // install via `copilot plugin install` — so this cleanup exists solely to
  // back up stale files from past manual installs, which means the current
  // plugin was never a valid candidate source.
  const artifacts = getLegacyCopilotArtifacts(plugin)
  const managedDir = path.join(copilotRoot, "compound-engineering")
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(copilotRoot, "skills"), skillName, "Copilot")
  }
  for (const agentPath of artifacts.agents) {
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(copilotRoot, "agents"), agentPath, "Copilot", ".agent.md")
  }
  return { target: "copilot", root: copilotRoot, moved }
}

async function cleanupDroid(plugin: CurrentPluginSkills, droidRoot: string): Promise<CleanupResult> {
  // IMPORTANT: legacy detection for `~/.factory/{skills,droids,commands}` must
  // be driven exclusively by the historical allow-list returned from
  // `getLegacyDroidArtifacts` (see EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN). Mirrors
  // the Codex cleanup fix: seeding candidates from the current plugin's skills
  // would sweep up user-authored files at `~/.factory/commands/<name>.md`
  // (or the skills/droids equivalents) that happen to share a name with a
  // current CE artifact but were never installed by this plugin.
  const artifacts = getLegacyDroidArtifacts(plugin)
  const managedDir = path.join(droidRoot, "compound-engineering")
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(droidRoot, "skills"), skillName, "Droid")
  }
  for (const droidPath of artifacts.droids) {
    moved += await moveLegacyAgentIfOwned(managedDir, "droids", path.join(droidRoot, "droids"), droidPath, "Droid", ".md")
  }
  for (const commandPath of artifacts.commands) {
    moved += await moveIfExists(managedDir, "commands", path.join(droidRoot, "commands"), commandPath, "Droid")
  }
  return { target: "droid", root: droidRoot, moved }
}

async function cleanupQwen(plugin: CurrentPluginSkills, qwenRoot: string): Promise<CleanupResult> {
  // IMPORTANT: legacy detection for `~/.qwen/{skills,agents,commands}` must be
  // driven exclusively by the historical allow-list in
  // `EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN`. Mirrors the Codex/Droid/Windsurf/
  // Copilot cleanup fixes: the Bun-based Qwen writer was replaced by native
  // `qwen extensions install`, so this cleanup exists solely to back up stale
  // files from legacy manual installs. Seeding from the current plugin's
  // skills (`plugin.skills`) would sweep up
  // user-authored files at paths like `~/.qwen/skills/ce-debug/SKILL.md` or
  // `~/.qwen/agents/ce-correctness-reviewer.md` that happen to share a name
  // with a current CE artifact but were never installed by this plugin.
  const managedDir = path.join(qwenRoot, plugin.pluginName)
  const extras = getLegacyPluginArtifacts(plugin.pluginName)
  const skillNames = new Set((extras.skills ?? []).map(sanitizePathName))
  const agentNames = new Set((extras.agents ?? []).map(sanitizePathName))
  // The old Bun-based Qwen writer split colon-namespaced command names into
  // nested directories (e.g.
  // `compound:plan` -> `commands/compound/plan.md`). We also probe the flat
  // sanitized form (`commands/compound-plan.md`) in case a historical install
  // landed commands there. Both shapes need cleanup so stale files can't
  // shadow native plugin commands after migration. Candidates come exclusively
  // from the historical allow-list, not from the current plugin.
  const commandPaths = new Set<string>()
  for (const name of extras.commands ?? []) {
    commandPaths.add(`${sanitizePathName(name)}.md`)
    if (name.includes(":")) {
      commandPaths.add(`${commandNameToRelativePath(name)}.md`)
    }
  }

  let moved = 0

  if (await isLegacyQwenExtensionInstall(qwenRoot, plugin.pluginName)) {
    moved += await moveIfExists(
      managedDir,
      "extensions",
      path.join(qwenRoot, "extensions"),
      plugin.pluginName,
      "Qwen",
    )
  }

  for (const skillName of skillNames) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(qwenRoot, "skills"), skillName, "Qwen")
  }
  for (const agentName of agentNames) {
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(qwenRoot, "agents"), `${agentName}.yaml`, "Qwen", ".yaml")
    moved += await moveLegacyAgentIfOwned(managedDir, "agents", path.join(qwenRoot, "agents"), `${agentName}.md`, "Qwen", ".md")
  }
  for (const commandPath of commandPaths) {
    moved += await moveIfExists(managedDir, "commands", path.join(qwenRoot, "commands"), commandPath, "Qwen")
  }

  return { target: "qwen", root: qwenRoot, moved }
}

async function isLegacyQwenExtensionInstall(qwenRoot: string, pluginName: string): Promise<boolean> {
  const configPath = path.join(qwenRoot, "extensions", pluginName, "qwen-extension.json")
  if (!(await pathExists(configPath))) return false
  try {
    const config = await readJson<Record<string, unknown>>(configPath)
    return "_compound_managed_mcp" in config || "_compound_managed_keys" in config
  } catch {
    return false
  }
}

async function cleanupWindsurf(plugin: CurrentPluginSkills, windsurfRoot: string): Promise<CleanupResult> {
  const artifacts = getLegacyWindsurfArtifacts(plugin.pluginName)
  const managedDir = path.join(windsurfRoot, "compound-engineering")
  let moved = 0
  for (const skillName of artifacts.skills) {
    moved += await moveLegacySkillIfOwned(managedDir, "skills", path.join(windsurfRoot, "skills"), skillName, "Windsurf")
  }
  for (const workflowPath of artifacts.workflows) {
    moved += await moveIfExists(managedDir, "global_workflows", path.join(windsurfRoot, "global_workflows"), workflowPath, "Windsurf")
    moved += await moveIfExists(managedDir, "workflows", path.join(windsurfRoot, "workflows"), workflowPath, "Windsurf")
  }
  return { target: "windsurf", root: windsurfRoot, moved }
}

async function moveIfExists(
  managedDir: string,
  kind: string,
  artifactRoot: string,
  relativePath: string,
  label: string,
): Promise<number> {
  // Defense in depth: relativePath comes from either the historical legacy
  // allow-list (safe by construction) or an install-manifest entry that
  // `readCodexInstallManifest` already filtered.
  // Re-check here so any future caller that skips the read layer cannot
  // issue an out-of-tree rename via `moveLegacyArtifactToBackup`.
  if (!isSafeManagedPath(artifactRoot, relativePath)) return 0
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  if (!(await pathExists(artifactPath))) return 0
  await moveLegacyArtifactToBackup(managedDir, kind, artifactRoot, relativePath, label)
  return 1
}

async function moveLegacySkillIfOwned(
  managedDir: string,
  kind: string,
  artifactRoot: string,
  relativePath: string,
  label: string,
): Promise<number> {
  if (!isSafeManagedPath(artifactRoot, relativePath)) return 0
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  if (!(await pathExists(artifactPath))) return 0
  if (!(await isLegacySkillArtifactOwned(artifactPath, path.basename(relativePath)))) return 0
  await moveLegacyArtifactToBackup(managedDir, kind, artifactRoot, relativePath, label)
  return 1
}

async function moveLegacyAgentIfOwned(
  managedDir: string,
  kind: string,
  artifactRoot: string,
  relativePath: string,
  label: string,
  extension: string | null,
): Promise<number> {
  if (!isSafeManagedPath(artifactRoot, relativePath)) return 0
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  if (!(await pathExists(artifactPath))) return 0
  const legacyName = legacyAgentNameFromPath(relativePath, extension)
  if (!(await isLegacyAgentArtifactOwned(artifactPath, legacyName, extension))) return 0
  await moveLegacyArtifactToBackup(managedDir, kind, artifactRoot, relativePath, label)
  return 1
}

function legacyAgentNameFromPath(relativePath: string, extension: string | null): string {
  const baseName = path.basename(relativePath)
  if (!extension) return baseName
  return baseName.endsWith(extension)
    ? baseName.slice(0, -extension.length)
    : path.basename(baseName, path.extname(baseName))
}

function resolveCleanupTargets(targetArg: string): CleanupTarget[] {
  if (targetArg === "all") return [...cleanupTargets]
  const targets = targetArg.split(",").map((entry) => entry.trim()).filter(Boolean)
  for (const target of targets) {
    if (!cleanupTargets.includes(target as CleanupTarget)) {
      throw new Error(`Unknown cleanup target: ${target}. Use one of: ${cleanupTargets.join(", ")}, all`)
    }
  }
  return targets as CleanupTarget[]
}

async function resolveCleanupPluginPath(input: string): Promise<string> {
  if (input.startsWith(".") || input.startsWith("/") || input.startsWith("~")) {
    const expanded = expandHome(input)
    const directPath = path.resolve(expanded)
    if (await pathExists(directPath)) return directPath
    throw new Error(`Local plugin path not found: ${directPath}`)
  }

  const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
  const rootManifestPath = path.join(repoRoot, ".claude-plugin", "plugin.json")
  if (await pathExists(rootManifestPath)) {
    try {
      const raw = await fs.readFile(rootManifestPath, "utf8")
      const manifest = JSON.parse(raw) as { name?: string }
      if (manifest.name === input) return repoRoot
    } catch {
      // Fall through to legacy multi-plugin layout.
    }
  }

  const legacyPluginPath = path.join(repoRoot, "plugins", input)
  const legacyManifestPath = path.join(legacyPluginPath, ".claude-plugin", "plugin.json")
  if (await pathExists(legacyManifestPath)) return legacyPluginPath

  throw new Error(`Unknown bundled plugin: ${input}`)
}

/**
 * Reads the two facts cleanup needs from the plugin: its name, and the names
 * of the skills it ships today. The plugin ships skills only. A checkout that
 * still carries agents or commands predates that layout, and treating their
 * names as stale would sweep more than cleanup did from that checkout before,
 * so it is refused.
 */
export async function loadCurrentPluginSkills(pluginRoot: string): Promise<CurrentPluginSkills> {
  const manifest = await readJson<{ name?: string; agents?: unknown; commands?: unknown }>(
    path.join(pluginRoot, ".claude-plugin", "plugin.json"),
  )
  if (manifest.name !== "compound-engineering") {
    throw new Error("Cleanup currently supports only the compound-engineering plugin.")
  }
  const hasAgentsOrCommands = manifest.agents !== undefined
    || manifest.commands !== undefined
    || await pathExists(path.join(pluginRoot, "agents"))
    || await pathExists(path.join(pluginRoot, "commands"))
  if (hasAgentsOrCommands) {
    throw new Error(`Cleanup needs the skills-only plugin layout, and ${pluginRoot} still ships agents or commands.`)
  }

  const skillsDir = path.join(pluginRoot, "skills")
  const skills: string[] = []
  const userInvocableSkills: string[] = []
  if (await pathExists(skillsDir)) {
    for (const file of await walkFiles(skillsDir)) {
      if (path.basename(file) !== "SKILL.md") continue
      const { data } = parseFrontmatter(await readText(file), file)
      const name = typeof data.name === "string" ? data.name : path.basename(path.dirname(file))
      skills.push(name)
      if (data["user-invocable"] !== false) userInvocableSkills.push(name)
    }
  }
  return { pluginName: manifest.name, skills, userInvocableSkills }
}

function resolveWorkspaceRoot(value: unknown): string {
  if (value && String(value).trim()) {
    return path.resolve(expandHome(String(value).trim()))
  }
  return process.cwd()
}

function resolveCopilotWorkspaceRoot(outputRoot: string): string {
  return path.basename(outputRoot) === ".github" ? outputRoot : path.join(outputRoot, ".github")
}

function resolveOpenCodeWorkspaceRoot(outputRoot: string): string {
  return path.basename(outputRoot) === ".opencode" ? outputRoot : path.join(outputRoot, ".opencode")
}

function hasExplicitValue(value: unknown): boolean {
  return Boolean(value && String(value).trim())
}

async function dedupeRoots(roots: string[]): Promise<string[]> {
  const seen = new Set<string>()
  const result: string[] = []
  for (const root of roots) {
    // Resolve symlinks before comparing. Plain string equality is not enough
    // on macOS where `$HOME` is typically `/Users/<name>` but `process.cwd()`
    // on a directory under `/var/folders` resolves to `/private/var/folders`,
    // and similar per-user tmpdir setups produce two strings that point at
    // the same inode. Falling back to `path.normalize` on the raw string when
    // the directory doesn't yet exist keeps
    // the pre-realpath behavior as a safety net.
    const key = await resolveCanonicalPath(root)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(root)
  }
  return result
}

async function resolveCanonicalPath(target: string): Promise<string> {
  const normalized = path.normalize(target)
  try {
    return await fs.realpath(normalized)
  } catch {
    // Directory does not exist yet — fall back to the normalized string. This
    // is fine because a non-existent path has no filesystem aliases to race
    // against.
    return normalized
  }
}

function resolveDroidWorkspaceRoot(outputRoot: string): string {
  return path.basename(outputRoot) === ".factory" ? outputRoot : path.join(outputRoot, ".factory")
}

function resolveWindsurfWorkspaceRoot(outputRoot: string): string {
  return path.basename(outputRoot) === ".windsurf" ? outputRoot : path.join(outputRoot, ".windsurf")
}
