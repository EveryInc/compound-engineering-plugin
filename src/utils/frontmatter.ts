import { load } from "js-yaml"

export type FrontmatterResult = {
  data: Record<string, unknown>
  body: string
}

export function parseFrontmatter(raw: string, sourcePath?: string): FrontmatterResult {
  const lines = raw.split(/\r?\n/)
  if (lines.length === 0 || lines[0].trim() !== "---") {
    return { data: {}, body: raw }
  }

  let endIndex = -1
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === "---") {
      endIndex = i
      break
    }
  }

  if (endIndex === -1) {
    return { data: {}, body: raw }
  }

  const yamlText = lines.slice(1, endIndex).join("\n")
  const body = lines.slice(endIndex + 1).join("\n")
  try {
    const parsed = load(yamlText)
    const data = (parsed && typeof parsed === "object") ? (parsed as Record<string, unknown>) : {}
    return { data, body }
  } catch (err) {
    const location = sourcePath ? ` in ${sourcePath}` : ""
    const hint = "Tip: quote frontmatter values containing colons (e.g. description: 'Use for X: Y')"
    throw new Error(`Invalid YAML frontmatter${location}: ${err instanceof Error ? err.message : err}\n${hint}`)
  }
}

export function formatFrontmatter(data: Record<string, unknown>, body: string): string {
  const yaml = Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => formatYamlLine(key, value))
    .join("\n")

  if (yaml.trim().length === 0) {
    return body
  }

  return [`---`, yaml, `---`, "", body].join("\n")
}

function formatYamlLine(key: string, value: unknown): string {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return `${key}: []`
    }
    const items = value.map((item) => `  - ${formatYamlValue(item, 4, true)}`)
    return [key + ":", ...items].join("\n")
  }
  return `${key}: ${formatYamlValue(value, 2, false)}`
}

function formatYamlValue(value: unknown, indent = 2, inArray = false): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  const raw = String(value)
  if (raw.includes("\n")) {
    return formatMultilineValue(raw, indent, inArray)
  }
  if (raw.includes(":") || !roundTripsAsBareScalar(raw)) {
    return JSON.stringify(raw)
  }
  return raw
}

function formatMultilineValue(raw: string, indent: number, inArray: boolean): string {
  if (!raw.includes("\r") && !raw.split("\n").some((line) => line.trim() === "---")) {
    const block = formatBlockScalar(raw, indent)
    if (roundTripsBlockScalar(block, raw, inArray)) {
      return block
    }
  }
  return JSON.stringify(raw)
}

function formatBlockScalar(raw: string, indent: number): string {
  const pad = " ".repeat(indent)
  if (!raw.endsWith("\n")) {
    const body = raw.split("\n").map((line) => (line.length > 0 ? `${pad}${line}` : "")).join("\n")
    return `|-\n${body}`
  }
  const body = raw.slice(0, -1).split("\n").map((line) => (line.length > 0 ? `${pad}${line}` : "")).join("\n")
  return `|\n${body}`
}

function roundTripsBlockScalar(block: string, raw: string, inArray: boolean): boolean {
  try {
    const cases = inArray
      ? [
          { doc: `---\nk:\n  - ${block}\n---\n`, expectedItems: [raw], hasAfter: false },
          { doc: `---\nk:\n  - ${block}\n  - next\nafter: ok\n---\n`, expectedItems: [raw, "next"], hasAfter: true },
        ]
      : [
          { doc: `---\nk: ${block}\n---\n`, expectedItems: null, hasAfter: false },
          { doc: `---\nk: ${block}\nafter: ok\n---\n`, expectedItems: null, hasAfter: true },
        ]
    for (const { doc, expectedItems, hasAfter } of cases) {
      const parsed = parseFrontmatter(doc)
      if (expectedItems !== null) {
        if (
          !Array.isArray(parsed.data.k) ||
          parsed.data.k.length !== expectedItems.length ||
          parsed.data.k.some((item, i) => item !== expectedItems[i])
        ) {
          return false
        }
      } else if (parsed.data.k !== raw) {
        return false
      }
      if (hasAfter && parsed.data.after !== "ok") return false
    }
    return true
  } catch {
    return false
  }
}

// A bare string is safe to emit unquoted only if js-yaml parses it back to
// the exact same string in both mapping-value and sequence-item positions.
// Re-parsing with the same loader the read path uses keeps this rule in
// lockstep with js-yaml rather than a hand-maintained token list that can
// drift from the parser's actual grammar.
function roundTripsAsBareScalar(raw: string): boolean {
  try {
    const asMapping = load(`k: ${raw}`)
    if (
      !asMapping ||
      typeof asMapping !== "object" ||
      (asMapping as Record<string, unknown>).k !== raw
    ) {
      return false
    }
    const asSequence = load(`- ${raw}`)
    if (!Array.isArray(asSequence) || asSequence.length !== 1 || asSequence[0] !== raw) {
      return false
    }
    return true
  } catch {
    return false
  }
}
