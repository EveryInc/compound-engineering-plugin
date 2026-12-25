import os from "os"
import path from "path"
import { expandHome } from "./resolve-home"

/**
 * Resolve the OpenCode global-config root.
 *
 * Order of precedence:
 *   1. `OPENCODE_CONFIG_DIR` environment variable (NixOS, Docker, non-default
 *      `XDG_CONFIG_HOME` setups).
 *   2. `~/.config/opencode` (XDG default).
 *
 * See: https://opencode.ai/docs/config/
 *
 * `cleanup` resolves the root the way the retired installer did, so an
 * install made under `OPENCODE_CONFIG_DIR=/custom/path` is cleaned at that
 * location.
 */
export function resolveOpenCodeGlobalRoot(): string {
  const envDir = process.env.OPENCODE_CONFIG_DIR?.trim()
  if (envDir) {
    return path.resolve(expandHome(envDir))
  }
  return path.join(os.homedir(), ".config", "opencode")
}
