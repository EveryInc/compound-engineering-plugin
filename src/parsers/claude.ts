import { promises as fs } from "fs"
import path from "path"
import { isContainedPath } from "../targets/managed-artifacts"
import { parseFrontmatter } from "../utils/frontmatter"
import { assertSafePathSegment, readJson, readText, pathExists, walkFiles } from "../utils/files"
import type {
  ClaudeAgent,
  ClaudeCommand,
  ClaudeHooks,
  ClaudeInlineHooks,
  ClaudeManifest,
  ClaudeMcpServer,
  ClaudePlugin,
  ClaudeSkill,
} from "../types/claude"

const PLUGIN_MANIFEST = path.join(".claude-plugin", "plugin.json")

export async function loadClaudePlugin(inputPath: string): Promise<ClaudePlugin> {
  const root = await resolveClaudeRoot(inputPath)
  const manifestPath = path.join(root, PLUGIN_MANIFEST)
  const manifest = await readJson<ClaudeManifest>(manifestPath)
  if (manifest.name !== undefined) assertSafeComponentName(manifest.name, "plugin", manifestPath)

  const agents = await loadAgents(await resolveMarkdownComponentPaths(root, "agents", manifest.agents))
  const commands = await loadCommands(await resolveMarkdownComponentPaths(root, "commands", manifest.commands))
  const skills = await loadSkills(await resolveComponentDirs(root, "skills", manifest.skills))
  const hooks = await loadHooks(root, manifest.hooks)

  const mcpServers = await loadMcpServers(root, manifest)

  return {
    root,
    manifest,
    agents,
    commands,
    skills,
    hooks,
    mcpServers,
  }
}

async function resolveClaudeRoot(inputPath: string): Promise<string> {
  const absolute = path.resolve(inputPath)
  const manifestAtPath = path.join(absolute, PLUGIN_MANIFEST)
  if (await pathExists(manifestAtPath)) {
    return absolute
  }

  if (absolute.endsWith(PLUGIN_MANIFEST)) {
    return path.dirname(path.dirname(absolute))
  }

  if (absolute.endsWith("plugin.json")) {
    return path.dirname(path.dirname(absolute))
  }

  throw new Error(`Could not find ${PLUGIN_MANIFEST} under ${inputPath}`)
}

/**
 * Plugin, agent, command, and skill names become directory and file names in
 * every target. A colon namespaces a name (`ce:plan`): targets either flatten
 * it to a hyphen or nest one directory per part, so each colon-separated part
 * must itself be a safe single path segment. Anything else (`../plugins`,
 * `a/b`, an empty part) is refused here, before any writer joins it onto a
 * target directory.
 */
function assertSafeComponentName(name: unknown, kind: string, sourceFile: string): asserts name is string {
  const label = `${kind} in ${sourceFile}`
  if (typeof name !== "string") {
    assertSafePathSegment(name, label)
    return
  }
  for (const part of name.split(":")) assertSafePathSegment(part, label)
}

async function loadAgents(agentPaths: string[]): Promise<ClaudeAgent[]> {
  const files = await collectMarkdownFiles(agentPaths)

  const agents: ClaudeAgent[] = []
  for (const file of files) {
    const raw = await readText(file)
    const { data, body } = parseFrontmatter(raw, file)
    const name = (data.name as string) ?? deriveMarkdownStem(file)
    assertSafeComponentName(name, "agent", file)
    agents.push({
      name,
      description: data.description as string | undefined,
      capabilities: data.capabilities as string[] | undefined,
      model: data.model as string | undefined,
      body: body.trim(),
      sourcePath: file,
    })
  }
  return agents
}

async function loadCommands(commandPaths: string[]): Promise<ClaudeCommand[]> {
  const files = await collectMarkdownFiles(commandPaths)

  const commands: ClaudeCommand[] = []
  for (const file of files) {
    const raw = await readText(file)
    const { data, body } = parseFrontmatter(raw, file)
    const name = (data.name as string) ?? path.basename(file, ".md")
    assertSafeComponentName(name, "command", file)
    const allowedTools = parseAllowedTools(data["allowed-tools"])
    const disableModelInvocation = data["disable-model-invocation"] === true ? true : undefined
    commands.push({
      name,
      description: data.description as string | undefined,
      argumentHint: data["argument-hint"] as string | undefined,
      model: data.model as string | undefined,
      allowedTools,
      disableModelInvocation,
      body: body.trim(),
      sourcePath: file,
    })
  }
  return commands
}

async function loadSkills(skillsDirs: string[]): Promise<ClaudeSkill[]> {
  const entries = await collectFiles(skillsDirs)
  const skillFiles = entries.filter((file) => path.basename(file) === "SKILL.md")
  const skills: ClaudeSkill[] = []
  for (const file of skillFiles) {
    const raw = await readText(file)
    const { data } = parseFrontmatter(raw, file)
    const name = (data.name as string) ?? path.basename(path.dirname(file))
    assertSafeComponentName(name, "skill", file)
    const disableModelInvocation = data["disable-model-invocation"] === true ? true : undefined
    const userInvocable = data["user-invocable"] === false ? false : undefined
    const ce_platforms = Array.isArray(data.ce_platforms) ? (data.ce_platforms as string[]) : undefined
    skills.push({
      name,
      description: data.description as string | undefined,
      argumentHint: data["argument-hint"] as string | undefined,
      disableModelInvocation,
      userInvocable,
      ce_platforms,
      sourceDir: path.dirname(file),
      skillPath: file,
    })
  }
  return skills
}

async function loadHooks(root: string, hooksField?: ClaudeManifest["hooks"]): Promise<ClaudeHooks | undefined> {
  const hookConfigs: ClaudeHooks[] = []

  const defaultPath = path.join(root, "hooks", "hooks.json")
  if (await pathExists(defaultPath)) {
    hookConfigs.push(await readJson<ClaudeHooks>(defaultPath))
  }

  for (const source of hooksField ? [hooksField].flat() : []) {
    if (typeof source !== "string") {
      hookConfigs.push(wrapInlineHooks(source))
      continue
    }
    const resolved = await resolveListedPath(root, source, "hooks path")
    hookConfigs.push(await readJson<ClaudeHooks>(resolved))
  }

  if (hookConfigs.length === 0) return undefined
  return mergeHooks(hookConfigs)
}

/** Claude Code loads `.mcp.json` first and merges what the manifest declares into it. */
async function loadMcpServers(
  root: string,
  manifest: ClaudeManifest,
): Promise<Record<string, ClaudeMcpServer> | undefined> {
  const configs: Record<string, ClaudeMcpServer>[] = []
  const mcpPath = path.join(root, ".mcp.json")
  if (await pathExists(mcpPath)) {
    configs.push(unwrapMcpServers(await readJson<Record<string, unknown>>(mcpPath)))
  }

  const field = manifest.mcpServers
  if (typeof field === "string" || Array.isArray(field)) {
    configs.push(...(await loadMcpPaths(root, field)))
  } else if (field) {
    configs.push(field)
  }

  return field || configs.length > 0 ? mergeMcpConfigs(configs) : undefined
}

function parseAllowedTools(value: unknown): string[] | undefined {
  if (!value) return undefined
  if (Array.isArray(value)) {
    return value.map((item) => String(item))
  }
  if (typeof value === "string") {
    return value
      .split(/,/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return undefined
}

async function resolveComponentDirs(
  root: string,
  defaultDir: string,
  custom?: string | string[],
): Promise<string[]> {
  const dirs = [path.join(root, defaultDir)]
  for (const entry of toPathList(custom)) {
    dirs.push(await resolveListedPath(root, entry, `${defaultDir} path`))
  }
  return dirs
}

/**
 * Claude Code scans the default `agents/` or `commands/` directory only when the manifest leaves the key unset:
 * listed paths replace it. A listed file must be Markdown.
 */
async function resolveMarkdownComponentPaths(
  root: string,
  defaultDir: string,
  custom?: string | string[],
): Promise<string[]> {
  if (custom === undefined) return [path.join(root, defaultDir)]
  const label = `${defaultDir} path`
  const paths: string[] = []
  for (const entry of toPathList(custom)) {
    const resolved = await resolveListedPath(root, entry, label)
    if (!resolved.endsWith(".md") && (await fs.stat(resolved)).isFile()) {
      throw new Error(`Invalid ${label}: ${entry}. Files must be Markdown (.md).`)
    }
    paths.push(resolved)
  }
  return paths
}

async function isRegularFile(filePath: string): Promise<boolean> {
  return (await pathExists(filePath)) && (await fs.stat(filePath)).isFile()
}

function toPathList(value?: string | string[]): string[] {
  if (!value) return []
  if (Array.isArray(value)) return value
  return [value]
}

async function collectMarkdownFiles(paths: string[]): Promise<string[]> {
  const files = new Set<string>()
  for (const entry of paths) {
    const entryFiles = (await isRegularFile(entry)) ? [entry] : await collectFiles([entry])
    for (const file of entryFiles) files.add(file)
  }
  return [...files].filter((file) => file.endsWith(".md"))
}

function deriveMarkdownStem(filePath: string): string {
  return path.basename(filePath, ".md").replace(/\.agent$/, "")
}

async function collectFiles(dirs: string[]): Promise<string[]> {
  const files = new Set<string>()
  for (const dir of dirs) {
    if (!(await pathExists(dir))) continue
    const entries = await walkFiles(dir)
    for (const file of entries) files.add(file)
  }
  return [...files]
}

/** Claude Code declares inline manifest hooks as the bare event map, without the `hooks` key a hooks file has. */
function wrapInlineHooks(inline: ClaudeInlineHooks): ClaudeHooks {
  return "hooks" in inline ? (inline as ClaudeHooks) : { hooks: inline }
}

function mergeHooks(hooksList: ClaudeHooks[]): ClaudeHooks {
  const merged: ClaudeHooks = { hooks: {} }
  for (const hooks of hooksList) {
    for (const [event, matchers] of Object.entries(hooks.hooks)) {
      if (!merged.hooks[event]) {
        merged.hooks[event] = []
      }
      merged.hooks[event].push(...matchers)
    }
  }
  return merged
}

async function loadMcpPaths(
  root: string,
  value: string | string[],
): Promise<Record<string, ClaudeMcpServer>[]> {
  const configs: Record<string, ClaudeMcpServer>[] = []
  for (const entry of toPathList(value)) {
    const resolved = await resolveListedPath(root, entry, "mcpServers path")
    configs.push(unwrapMcpServers(await readJson<Record<string, unknown>>(resolved)))
  }
  return configs
}

function unwrapMcpServers(raw: Record<string, unknown>): Record<string, ClaudeMcpServer> {
  if (raw.mcpServers && typeof raw.mcpServers === "object") {
    return raw.mcpServers as Record<string, ClaudeMcpServer>
  }
  return raw as Record<string, ClaudeMcpServer>
}

function mergeMcpConfigs(configs: Record<string, ClaudeMcpServer>[]): Record<string, ClaudeMcpServer> {
  return configs.reduce((acc, config) => ({ ...acc, ...config }), {})
}

function resolveWithinRoot(root: string, entry: string, label: string): string {
  const resolvedRoot = path.resolve(root)
  const resolvedPath = path.resolve(root, entry)
  if (resolvedPath === resolvedRoot || resolvedPath.startsWith(resolvedRoot + path.sep)) {
    return resolvedPath
  }
  throw outsideRootError(label, entry)
}

/** Claude Code rejects a manifest component path that doesn't exist or resolves outside the plugin root. */
async function resolveListedPath(
  root: string,
  entry: string,
  label: string,
): Promise<string> {
  const resolved = resolveWithinRoot(root, entry, label)
  const realPath = await fs.realpath(resolved).catch(() => {
    throw new Error(`Invalid ${label}: ${entry}. Path not found.`)
  })
  if (!isContainedPath(await fs.realpath(root), realPath)) throw outsideRootError(label, entry)
  return resolved
}

function outsideRootError(label: string, entry: string): Error {
  return new Error(`Invalid ${label}: ${entry}. Paths must stay within the plugin root.`)
}
