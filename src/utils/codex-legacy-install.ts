import fs from "fs/promises"
import path from "path"
import { isSafeManagedPath } from "./files"
import { isContainedPath } from "./legacy-backup"

/**
 * What the retired Bun installer left under a Codex root: an install manifest
 * naming what it wrote, and symlinks into its own store under `~/.agents/skills/`.
 * Cleanup reads both to tell its own leftovers from the user's files.
 */

const MANAGED_INSTALL_MANIFEST = "install-manifest.json"

export type CodexInstallManifest = {
  version: 1
  pluginName: string
  skills: string[]
  prompts: string[]
  agents: string[]
}

export async function readCodexInstallManifest(codexRoot: string, pluginName: string): Promise<CodexInstallManifest | null> {
  const manifestPath = path.join(codexRoot, pluginName, MANAGED_INSTALL_MANIFEST)
  try {
    const raw = await fs.readFile(manifestPath, "utf8")
    const parsed = JSON.parse(raw) as Partial<CodexInstallManifest>
    if (
      parsed.version === 1 &&
      parsed.pluginName === pluginName &&
      Array.isArray(parsed.skills) &&
      Array.isArray(parsed.prompts)
    ) {
      // Filter manifest entries at read time. Cleanup joins these strings
      // into paths it moves, so a tampered or corrupted
      // `install-manifest.json` could otherwise reach outside the Codex
      // managed tree. Codex entries are bare leaf names joined against
      // `skills/<plugin>`, `prompts/`, or `agents/<plugin>` — but the
      // absolute-path and `..`-segment checks are root-independent, and we
      // use `codexRoot` for the containment check as the outermost root
      // that contains every possible destination.
      const agents = Array.isArray(parsed.agents) ? parsed.agents : []
      return {
        version: 1,
        pluginName,
        skills: filterSafeCodexManifestEntries(parsed.skills, codexRoot, manifestPath, "skills"),
        prompts: filterSafeCodexManifestEntries(parsed.prompts, codexRoot, manifestPath, "prompts"),
        agents: filterSafeCodexManifestEntries(agents, codexRoot, manifestPath, "agents"),
      }
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
      console.warn(`Ignoring unreadable Codex install manifest at ${manifestPath}.`)
    }
  }
  return null
}

function filterSafeCodexManifestEntries(
  entries: unknown[],
  codexRoot: string,
  manifestPath: string,
  group: string,
): string[] {
  const safe: string[] = []
  for (const entry of entries) {
    if (isSafeManagedPath(codexRoot, entry)) {
      safe.push(entry)
    } else {
      console.warn(
        `Dropping unsafe Codex install-manifest entry in ${manifestPath} (group "${group}"): ${JSON.stringify(entry)}`,
      )
    }
  }
  return safe
}

/**
 * Ownership check for entries under the shared `~/.agents/skills/` store.
 *
 * Returns true only when `entryPath` is a symlink whose resolved target lives
 * inside one of the supplied CE-managed Codex roots. Plain files, directories,
 * and symlinks pointing elsewhere (user-created skills that happen to share a
 * name with a CE skill) return false so callers can leave them alone.
 *
 * The shared `.agents` store is cross-plugin, so name-only matches are
 * ambiguous. Only a symlink pointing into CE's own install tree is a strong
 * signal that CE emitted it — use this guard before any mutation there.
 */
export async function isManagedCodexAgentsSymlink(
  entryPath: string,
  managedRoots: string[],
): Promise<boolean> {
  let stats
  try {
    stats = await fs.lstat(entryPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false
    throw err
  }
  if (!stats.isSymbolicLink()) return false

  const resolvedTarget = await readResolvedSymlinkTarget(entryPath)
  if (!resolvedTarget) return false
  return managedRoots.some((root) => isContainedPath(path.resolve(root), path.resolve(resolvedTarget)))
}

/**
 * Build the set of CE-managed Codex roots used as the ownership signal for
 * entries under `~/.agents/skills/`. Returns both the raw and realpath-resolved
 * forms so symlink-bearing paths on macOS (`/var/folders/...` -> `/private/...`)
 * match regardless of which form the resolved symlink target takes.
 */
export async function resolveCodexManagedRoots(
  codexRoot: string,
  pluginName: string,
): Promise<string[]> {
  const rawManagedRoots = [
    path.join(codexRoot, pluginName),
    path.join(codexRoot, "skills", pluginName),
  ]
  return [
    ...rawManagedRoots,
    ...(await Promise.all(rawManagedRoots.map((root) => canonicalizePath(root)))),
  ]
}

async function readResolvedSymlinkTarget(symlinkPath: string): Promise<string | null> {
  try {
    return await fs.realpath(symlinkPath)
  } catch {
    try {
      const linkTarget = await fs.readlink(symlinkPath)
      return path.resolve(path.dirname(symlinkPath), linkTarget)
    } catch {
      return null
    }
  }
}

async function canonicalizePath(filePath: string): Promise<string> {
  try {
    return await fs.realpath(filePath)
  } catch {
    return path.resolve(filePath)
  }
}
