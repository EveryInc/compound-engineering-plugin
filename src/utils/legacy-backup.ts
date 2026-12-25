import fs from "fs/promises"
import path from "path"
import { ensureDir, pathExists } from "./files"

export async function moveLegacyArtifactToBackup(
  managedDir: string,
  kind: string,
  artifactRoot: string,
  relativePath: string,
  label: string,
  options: { skipSymlinkGuard?: boolean } = {},
): Promise<void> {
  const artifactPath = path.join(artifactRoot, ...relativePath.split("/"))
  // Ownership fingerprinting reads THROUGH a symlink, so a user fork of a
  // legacy-named artifact still matches — never move the symlink node into
  // legacy-backup, or the user's override is silently deactivated.
  // `skipSymlinkGuard` is for callers (e.g. the shared `~/.agents/skills/`
  // sweep in `src/commands/cleanup.ts`) that have already independently
  // verified via a stronger signal (the symlink's resolved target lives
  // inside a CE-managed root) that this specific symlink node IS the
  // CE-owned artifact to relocate, not a user override to preserve.
  if (!options.skipSymlinkGuard && (await isPreservedSymlink(artifactPath))) return
  // Ancestor-symlink containment: `isPreservedSymlink` only catches a symlinked
  // leaf; block the rename when the artifact resolves outside the target root
  // via a symlinked ancestor (e.g. the whole store dir repointed at a fork).
  // Every caller passes a store dir that is a direct child of the target root,
  // so its parent is that root. `skipSymlinkGuard` callers are exempt for the
  // same reason as above.
  if (!options.skipSymlinkGuard && !(await isPathWithinRoot(path.dirname(artifactRoot), artifactPath))) return
  if (!(await pathExists(artifactPath))) return

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-")
  const backupPath = path.join(managedDir, "legacy-backup", timestamp, kind, ...relativePath.split("/"))
  await ensureDir(path.dirname(backupPath))
  await fs.rename(artifactPath, backupPath)
  console.warn(`Moved legacy ${label} artifact to ${backupPath}`)
}

async function isPreservedSymlink(targetPath: string): Promise<boolean> {
  let stat
  try {
    stat = await fs.lstat(targetPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false
    throw err
  }
  if (!stat.isSymbolicLink()) return false
  console.warn(`Skipping ${targetPath}: existing user-managed symlink (not overwritten)`)
  return true
}

/**
 * `targetPath` with symlinks resolved on its nearest existing ancestor (the
 * path itself when it exists) and the not-yet-created remainder re-attached.
 * A not-yet-created descendant cannot introduce a new symlink hop, so this is
 * enough to decide whether `targetPath` escapes a root -- and it lets the
 * containment check run before a fresh store directory has been created. The
 * remainder must be kept: dropping it would collapse a missing root and a
 * missing sibling of that root onto the same existing parent, and the sibling
 * would then read as contained.
 */
async function realpathNearestExisting(targetPath: string): Promise<string> {
  let current = path.resolve(targetPath)
  const missing: string[] = []
  for (;;) {
    try {
      return path.join(await fs.realpath(current), ...missing)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
      const parent = path.dirname(current)
      if (parent === current) return path.join(current, ...missing)
      missing.unshift(path.basename(current))
      current = parent
    }
  }
}

/**
 * Pure containment predicate over two already-resolved absolute paths: true
 * when `targetResolved` is `rootResolved` itself or a descendant of it.
 */
export function isContainedPath(rootResolved: string, targetResolved: string): boolean {
  const rel = path.relative(rootResolved, targetResolved)
  return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

/**
 * True when `targetPath`, after resolving symlinks on every existing ancestor,
 * still lives inside `rootDir`. The leaf-node guard (`isPreservedSymlink`)
 * only inspects the final path component, so a symlinked *ancestor* -- e.g. a
 * whole store directory (`~/.codex/skills/<plugin>`) repointed at a personal
 * fork -- slips past it, and the subsequent rename then operates THROUGH the
 * link into the fork. Both sides are realpath'd so a config root that was
 * legitimately relocated as a whole (its entire tree moved behind one symlink)
 * still reads as contained.
 */
export async function isPathWithinRoot(rootDir: string, targetPath: string): Promise<boolean> {
  return isContainedPath(await realpathNearestExisting(rootDir), await realpathNearestExisting(targetPath))
}
