import { HOSTS, type Host } from "./hosts"

/**
 * The models Compound Engineering's skills are written for, as each host CLI names them.
 * `frontier` is the model skills are tuned on. `floor` is the least capable model people are
 * expected to run a session on, and a skill must still work on it. A cheaper model that only
 * takes delegated or fallback work is not a floor.
 * `docs/solutions/skill-design/portable-agent-skill-authoring.md` says how the two are used,
 * and `.agents/skills/ce-skill-work/references/model-turnover.md` says what to run when a row
 * changes. A host with no row runs its own default.
 */
export const SUPPORTED_MODELS: Partial<Record<Host, Record<Tier, string>>> = {
  claude: { frontier: "claude-fable-5-2", floor: "claude-opus-5-6" },
  codex: { frontier: "gpt-6.3-astra", floor: "gpt-6.2-sol" },
  // Antigravity ids carry the effort. Neon is both the strongest and the everyday Gemini model;
  // Helium is only the fallback for an account without it.
  agy: { frontier: "gemini-4-neon-high", floor: "gemini-4-neon-high" },
}

export const TIERS = ["frontier", "floor"] as const
export type Tier = (typeof TIERS)[number]

function isTier(value: string): value is Tier {
  return (TIERS as readonly string[]).includes(value)
}

export type HostModels = Partial<Record<Host, string>>

export function parseHostModels(raw: string | undefined): HostModels {
  const models: HostModels = {}
  if (raw === undefined) return models
  for (const pair of raw.split(",")) {
    const eq = pair.indexOf("=")
    const host = (eq === -1 ? pair : pair.slice(0, eq)).trim() as Host
    const model = eq === -1 ? "" : pair.slice(eq + 1).trim()
    if (!HOSTS.includes(host)) throw new Error(`--model: unknown host ${host || "(empty)"} (want ${HOSTS.join(", ")})`)
    if (!model) throw new Error(`--model: ${host} needs a model id, as ${host}=<id>`)
    if (models[host]) throw new Error(`--model: ${host} is pinned twice`)
    models[host] = model
  }
  return models
}

export function requestedModels(tier: string | undefined, model: string | undefined, hosts: readonly Host[]): HostModels {
  if (tier === undefined) return parseHostModels(model)
  if (model !== undefined) throw new Error("--tier and --model both choose the model; pass one")
  if (!isTier(tier)) throw new Error(`--tier: want ${TIERS.join(" or ")}, not ${tier}`)
  const models: HostModels = {}
  for (const host of hosts) {
    const row = SUPPORTED_MODELS[host]
    if (row) models[host] = row[tier]
  }
  return models
}
