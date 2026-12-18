import path from "path"
import { assertSafeFlattenedNames, assertSafePathSegment, backupFile, commandNameToRelativePath, copySkillDir, ensureDir, pathExists, readJson, readText, sanitizePathName, writeJson, writeText } from "../utils/files"
import { transformSkillContentForOpenCode } from "../converters/claude-to-opencode"
import type { OpenCodeBundle, OpenCodeConfig } from "../types/opencode"
import { getLegacyOpenCodeArtifacts } from "../data/plugin-legacy-artifacts"
import { isLegacyAgentArtifactOwned, isLegacySkillArtifactOwned } from "../utils/legacy-cleanup"
import {
  archiveLegacyInstallManifestIfOwned,
  cleanupCurrentManagedDirectory,
  cleanupRemovedManagedDirectories,
  cleanupRemovedManagedFiles,
  entriesToClaim,
  isPathWithinRoot,
  lstatOrNull,
  type ManagedInstallManifest,
  moveLegacyArtifactToBackup,
  storeRootEscapesManagedRoot,
  readManagedInstallManifestWithLegacyFallback,
  resolveManagedSegment,
  sanitizeManagedPluginName,
  writeManagedInstallManifest,
} from "./managed-artifacts"

// Returns true when the existing path was preserved (skip cleanup AND the
// subsequent write -- writing through a preserved symlink would clobber the
// user's fork, which is worse than not overwriting at all). All four
// OpenCode artifact kinds (agents, commands, plugins, skills) are tracked in
// the install manifest's `groups` map, so the same ownership rule applies
// uniformly here rather than a symlink-only guard.
async function cleanupCurrentManagedFile(
  rootDir: string,
  targetPath: string,
  manifest: ManagedInstallManifest | null,
  group: string,
  entryName: string,
): Promise<boolean> {
  if (!(await isPathWithinRoot(rootDir, targetPath))) {
    console.warn(`Skipping ${targetPath}: resolves outside the managed store (not modified)`)
    return true
  }
  const stat = await lstatOrNull(targetPath)
  if (!stat) return false
  if (stat.isSymbolicLink()) {
    console.warn(`Skipping ${targetPath}: existing user-managed symlink (not overwritten)`)
    return true
  }
  if (!manifest?.groups[group]?.includes(entryName)) {
    console.warn(`Skipping ${targetPath}: existing unmanaged file (not overwritten)`)
    return true
  }
  return false
}

async function mergeOpenCodeConfig(
  configPath: string,
  incoming: OpenCodeConfig,
): Promise<OpenCodeConfig> {
  if (!(await pathExists(configPath))) return incoming

  let existing: OpenCodeConfig
  try {
    existing = await readJson<OpenCodeConfig>(configPath)
  } catch {
    console.warn(
      `Warning: existing ${configPath} is not valid JSON. Writing plugin config without merging.`
    )
    return incoming
  }

  const mergedMcp = {
    ...(incoming.mcp ?? {}),
    ...(existing.mcp ?? {}),
  }

  const mergedPermission = incoming.permission
    ? {
        ...(incoming.permission),
        ...(existing.permission ?? {}),
      }
    : existing.permission

  const mergedTools = incoming.tools
    ? {
        ...(incoming.tools),
        ...(existing.tools ?? {}),
      }
    : existing.tools

  return {
    ...existing,
    $schema: incoming.$schema ?? existing.$schema,
    mcp: Object.keys(mergedMcp).length > 0 ? mergedMcp : undefined,
    permission: mergedPermission,
    tools: mergedTools,
  }
}

export async function writeOpenCodeBundle(
  outputRoot: string,
  bundle: OpenCodeBundle,
  scope?: string,
): Promise<void> {
  assertSafeFlattenedNames("OpenCode skill", bundle.skillDirs.map((skill) => skill.name))
  assertSafeFlattenedNames("OpenCode agent", bundle.agents.map((agent) => agent.name))
  assertSafeFlattenedNames("OpenCode plugin", bundle.plugins.map((plugin) => plugin.name))
  for (const commandFile of bundle.commandFiles) {
    for (const part of commandFile.name.split(":")) assertSafePathSegment(part, "OpenCode command")
  }
  const pluginName = bundle.pluginName ? sanitizeManagedPluginName(bundle.pluginName) : undefined
  const openCodePaths = resolveOpenCodePaths(outputRoot, pluginName, scope)
  const manifest = pluginName
    ? await readManagedInstallManifestWithLegacyFallback(openCodePaths.managedDir, pluginName)
    : null
  const currentAgents = bundle.agents.map((agent) => `${sanitizePathName(agent.name)}.md`)
  const currentCommands = bundle.commandFiles.map((commandFile) => `${commandNameToRelativePath(commandFile.name)}.md`)
  const currentPlugins = bundle.plugins.map((plugin) => plugin.name)
  const currentSkills = bundle.skillDirs.map((skill) => sanitizePathName(skill.name))

  // Check stores against the config root before using them as per-entry roots.
  // Otherwise a repointed store would make its external contents look contained.
  // Escaped stores are skipped and recorded as owning nothing.
  const agentsEscaped = await storeRootEscapesManagedRoot(openCodePaths.root, openCodePaths.agentsDir)
  const commandsEscaped = await storeRootEscapesManagedRoot(openCodePaths.root, openCodePaths.commandDir)
  const pluginsEscaped = await storeRootEscapesManagedRoot(openCodePaths.root, openCodePaths.pluginsDir)
  const skillsEscaped = await storeRootEscapesManagedRoot(openCodePaths.root, openCodePaths.skillsDir)

  await ensureDir(openCodePaths.root)
  const hadExistingConfig = await pathExists(openCodePaths.configPath)
  const existingConfigText = hadExistingConfig ? await readText(openCodePaths.configPath) : null
  const merged = await mergeOpenCodeConfig(openCodePaths.configPath, bundle.config)
  const configChanged = existingConfigText !== `${JSON.stringify(merged, null, 2)}\n`
  if (hadExistingConfig && configChanged) {
    const backupPath = await backupFile(openCodePaths.configPath)
    if (!backupPath) {
      throw new Error(`Could not back up existing config at ${openCodePaths.configPath}; refusing to modify the install.`)
    }
    console.log(`Backed up existing config to ${backupPath}`)
  }

  if (!agentsEscaped) await cleanupRemovedManagedFiles(openCodePaths.agentsDir, manifest, "agents", currentAgents)
  if (!commandsEscaped) await cleanupRemovedManagedFiles(openCodePaths.commandDir, manifest, "commands", currentCommands)
  if (!pluginsEscaped) await cleanupRemovedManagedFiles(openCodePaths.pluginsDir, manifest, "plugins", currentPlugins)
  if (!skillsEscaped) await cleanupRemovedManagedDirectories(openCodePaths.skillsDir, manifest, "skills", currentSkills)

  if (configChanged) await writeJson(openCodePaths.configPath, merged)

  if (pluginName) {
    const owned = manifest?.groups ?? {}
    await writeManagedInstallManifest(openCodePaths.managedDir, {
      version: 1,
      pluginName,
      groups: {
        agents: await entriesToClaim(openCodePaths.agentsDir, owned.agents ?? [], currentAgents, agentsEscaped),
        commands: await entriesToClaim(openCodePaths.commandDir, owned.commands ?? [], currentCommands, commandsEscaped),
        plugins: await entriesToClaim(openCodePaths.pluginsDir, owned.plugins ?? [], currentPlugins, pluginsEscaped),
        skills: await entriesToClaim(openCodePaths.skillsDir, owned.skills ?? [], currentSkills, skillsEscaped),
      },
    })
  }

  const seenAgents = new Set<string>()
  const preservedAgentNames = new Set<string>()
  for (const agent of bundle.agents) {
    const safeName = sanitizePathName(agent.name)
    if (seenAgents.has(safeName)) {
      console.warn(`Skipping agent "${agent.name}": sanitized name "${safeName}" collides with another agent`)
      continue
    }
    seenAgents.add(safeName)
    const agentFileName = `${safeName}.md`
    if (agentsEscaped) {
      preservedAgentNames.add(agentFileName)
      continue
    }
    const targetPath = path.join(openCodePaths.agentsDir, agentFileName)
    const preserved = await cleanupCurrentManagedFile(openCodePaths.agentsDir, targetPath, manifest, "agents", agentFileName)
    if (preserved) {
      preservedAgentNames.add(agentFileName)
      continue
    }
    await writeText(targetPath, agent.content + "\n")
  }

  const preservedCommandNames = new Set<string>()
  for (const commandFile of bundle.commandFiles) {
    const commandName = `${commandNameToRelativePath(commandFile.name)}.md`
    if (commandsEscaped) {
      preservedCommandNames.add(commandName)
      continue
    }
    const dest = path.join(openCodePaths.commandDir, ...commandName.split("/"))
    const preserved = await cleanupCurrentManagedFile(openCodePaths.commandDir, dest, manifest, "commands", commandName)
    if (preserved) {
      preservedCommandNames.add(commandName)
      continue
    }
    const nextCommandText = commandFile.content + "\n"
    const existingCommandText = await readText(dest).catch(() => null)
    if (existingCommandText === nextCommandText) continue
    if (existingCommandText !== null) {
      const cmdBackupPath = await backupFile(dest)
      if (cmdBackupPath) {
        console.log(`Backed up existing command file to ${cmdBackupPath}`)
      }
    }
    await writeText(dest, nextCommandText)
  }

  const preservedPluginNames = new Set<string>()
  if (bundle.plugins.length > 0) {
    for (const plugin of bundle.plugins) {
      if (pluginsEscaped) {
        preservedPluginNames.add(plugin.name)
        continue
      }
      const targetPath = path.join(openCodePaths.pluginsDir, plugin.name)
      const preserved = await cleanupCurrentManagedFile(openCodePaths.pluginsDir, targetPath, manifest, "plugins", plugin.name)
      if (preserved) {
        preservedPluginNames.add(plugin.name)
        continue
      }
      await writeText(targetPath, plugin.content + "\n")
    }
  }

  const preservedSkillNames = new Set<string>()
  if (bundle.skillDirs.length > 0) {
    for (const skill of bundle.skillDirs) {
      const skillName = sanitizePathName(skill.name)
      if (skillsEscaped) {
        preservedSkillNames.add(skillName)
        continue
      }
      const targetDir = path.join(openCodePaths.skillsDir, skillName)
      const preserved = await cleanupCurrentManagedDirectory(openCodePaths.skillsDir, targetDir, manifest, "skills", skillName)
      if (preserved) {
        preservedSkillNames.add(skillName)
        continue
      }
      await copySkillDir(
        skill.sourceDir,
        targetDir,
        transformSkillContentForOpenCode,
        true,
      )
    }
  }

  if (pluginName) {
    // Preserved agents/commands/plugins/skills (user symlinks or unmanaged
    // dirs/files this install skipped) must not be recorded as owned -- the
    // plugin never claims a path it didn't write.
    await writeManagedInstallManifest(openCodePaths.managedDir, {
      version: 1,
      pluginName,
      groups: {
        agents: currentAgents.filter((name) => !preservedAgentNames.has(name)),
        commands: currentCommands.filter((name) => !preservedCommandNames.has(name)),
        plugins: currentPlugins.filter((name) => !preservedPluginNames.has(name)),
        skills: currentSkills.filter((name) => !preservedSkillNames.has(name)),
      },
    })
    await archiveLegacyInstallManifestIfOwned(openCodePaths.managedDir, pluginName)
    await cleanupKnownLegacyOpenCodeArtifacts(openCodePaths, bundle)
  }
}

function resolveOpenCodePaths(outputRoot: string, pluginName?: string, scope?: string) {
  // Namespace the managed install directory per plugin so multiple plugins
  // installed into the same OpenCode root do not share (and overwrite) each
  // other's install manifests. `resolveManagedSegment` falls back to the
  // legacy "compound-engineering" segment when no plugin name is supplied.
  const managedSegment = resolveManagedSegment(pluginName)
  const base = path.basename(outputRoot)
  // Global layout: explicit scope="global" (from OPENCODE_CONFIG_DIR or the XDG
  // default), or a basename that matches OpenCode's conventional roots.
  // Project layout: nested under ".opencode/".
  const isGlobal = scope === "global" || base === "opencode" || base === ".opencode"
  if (isGlobal) {
    return {
      root: outputRoot,
      managedDir: path.join(outputRoot, managedSegment),
      configPath: path.join(outputRoot, "opencode.json"),
      agentsDir: path.join(outputRoot, "agents"),
      pluginsDir: path.join(outputRoot, "plugins"),
      skillsDir: path.join(outputRoot, "skills"),
      commandDir: path.join(outputRoot, "commands"),
    }
  }

  return {
    root: outputRoot,
    managedDir: path.join(outputRoot, ".opencode", managedSegment),
    configPath: path.join(outputRoot, "opencode.json"),
    agentsDir: path.join(outputRoot, ".opencode", "agents"),
    pluginsDir: path.join(outputRoot, ".opencode", "plugins"),
    skillsDir: path.join(outputRoot, ".opencode", "skills"),
    commandDir: path.join(outputRoot, ".opencode", "commands"),
  }
}

async function cleanupKnownLegacyOpenCodeArtifacts(
  paths: ReturnType<typeof resolveOpenCodePaths>,
  bundle: OpenCodeBundle,
): Promise<void> {
  const legacyArtifacts = getLegacyOpenCodeArtifacts(bundle)
  for (const skillName of legacyArtifacts.skills) {
    const legacySkillPath = path.join(paths.skillsDir, skillName)
    if (!(await isLegacySkillArtifactOwned(legacySkillPath, skillName))) continue
    await moveLegacyArtifactToBackup(paths.managedDir, "skills", paths.skillsDir, skillName, "OpenCode skill")
  }
  for (const commandPath of legacyArtifacts.commands) {
    await moveLegacyArtifactToBackup(paths.managedDir, "commands", paths.commandDir, commandPath, "OpenCode command")
  }
  for (const agentPath of legacyArtifacts.agents) {
    const legacyAgentPath = path.join(paths.agentsDir, agentPath)
    if (!(await isLegacyAgentArtifactOwned(legacyAgentPath, path.basename(agentPath, ".md"), ".md"))) continue
    await moveLegacyArtifactToBackup(paths.managedDir, "agents", paths.agentsDir, agentPath, "OpenCode agent")
  }
}
