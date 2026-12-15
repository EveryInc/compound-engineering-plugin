import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, setDefaultTimeout, test } from "bun:test"

setDefaultTimeout(10_000)

const WORKERS = [
  "skills/ce-pov/scripts/cross-model-pov.sh",
  "skills/ce-doc-review/scripts/cross-model-doc-review.sh",
  "skills/ce-code-review/scripts/cross-model-adversarial-review.sh",
  "skills/ce-work/scripts/cross-model-work.sh",
]
const ROOT = path.resolve(import.meta.dir, "..")
const BASE = "gemini-4-neon"
const PRESET = `${BASE}[context=300k,reasoning_effort=high]`

function block(worker: string, name: string): string {
  const lines = readFileSync(path.join(ROOT, worker), "utf8").split("\n")
  const begin = lines.findIndex(line => line.startsWith(`# --- ${name} `))
  const end = lines.findIndex(line => line.startsWith(`# --- end ${name} `))
  if (begin < 0 || end <= begin) throw new Error(`${worker}: missing or out-of-order ${name} markers`)
  return lines.slice(begin, end + 1).join("\n")
}

function bash(args: string[], overrides: Record<string, string> = {}, input?: string) {
  return spawnSync("bash", args, {
    cwd: ROOT,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...overrides },
    input,
  })
}

function fixture(name: string) {
  return readFileSync(path.join(ROOT, "tests/fixtures/acpx-streams", `${name}.stdout`), "utf8")
}

describe("pinned Cursor route parity", () => {
  test.each([
    { name: "pinned Cursor route", workers: WORKERS },
    { name: "Cursor receipt family", workers: WORKERS.slice(0, 3) },
    { name: "pinned Cursor allowlist", workers: WORKERS.slice(0, 3) },
  ])("$name block is byte-identical across its workers", ({ name, workers }) => {
    const [canonical, ...copies] = workers
    const expected = block(canonical, name)
    for (const copy of copies) expect(block(copy, name), copy).toBe(expected)
  })

  test.each(WORKERS.flatMap(worker =>
    [BASE, PRESET, BASE.toUpperCase()].map(id => ({ worker, id })),
  ))("$worker derives the shared target from $id", ({ worker, id }) => {
    const run = bash([worker, "--emit-target", "cursor-model", id])
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout.trim()).toBe(`cursor-${BASE}`)
  })

  test.each([
    ["Bad/Id", "cannot map to a safe target"],
    ["gemini-4-neon\n", "cannot map to a safe target"],
    ["", "requires a model id"],
    ["composer-2.5", "use the 'composer' route"],
    ["grok-4.7", "use the 'grok-cursor' route"],
    ["cursor-grok-x", "use the 'grok-cursor' route"],
    ["auto", "use the 'cursor' route"],
    ["AUTO", "use the 'cursor' route"],
    ["auto-smart[optimize_for=balanced]", "use the 'cursor' route"],
  ])("refuses %j with a named reason", (id, reason) => {
    const run = bash([WORKERS[0], "--emit-target", "cursor-model", id])
    expect(run.status).toBe(2)
    expect(run.stderr).toContain(reason)
  })

  test.each(WORKERS)("%s passes the base id to the acpx cursor agent", worker => {
    const run = bash([worker, "--emit-adapter", "cursor-model"], {
      CROSS_MODEL_MODEL_OVERRIDE: PRESET,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "cursor-model",
    })
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toContain(`--model ${BASE} cursor exec`)
  })

  test.each(WORKERS)("%s leaves Auto to the acpx cursor agent", worker => {
    const run = bash([worker, "--emit-adapter", "cursor"])
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toContain("cursor exec")
    expect(run.stdout).not.toContain("--model")
  })

  test.each(WORKERS)("%s refuses a pin bound to the plain cursor target", worker => {
    const run = bash([worker, "--emit-adapter", "cursor-model"], {
      CROSS_MODEL_MODEL_OVERRIDE: BASE,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "cursor",
    })
    expect(run.status).toBe(2)
    expect(run.stdout).toBe("")
    expect(run.stderr).toContain("requires the override target 'cursor-model'")
  })

  test.each([
    ["gemini-4-neon", "gemini"],
    ["claude-opus-5-5", "claude"],
    ["grok-4.7", "grok"],
    ["cursor-grok-next", "grok"],
    ["gpt-5.6-sol", "codex"],
    ["composer-2.5", "composer"],
    ["muse-spark-1.3", "unknown"],
  ])("maps served id %s to family %s", (id, family) => {
    const worker = WORKERS[0]
    const run = bash(["-c", [
      block(worker, "pinned Cursor route"),
      block(worker, "Cursor receipt family"),
      'cursor_model_serving_family "$1" "$2"',
    ].join("\n"), "bash", id, `${id}[option=value]`])
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toBe(family)
  })
})

describe("Cursor ACP stream evidence", () => {
  const success = fixture("cursor-model-end-turn").trimEnd().split("\n").map(line => JSON.parse(line))
  const advertised = success.flatMap(line => line.result?.models?.availableModels ?? [])
    .map((model: { modelId: string }) => model.modelId.split("[", 1)[0])
  const unique = [...new Set(advertised)]

  test.each(["unadvertised", "set_model rejected"])("lists every advertised base id after %s", scenario => {
    const setModelIndex = success.findIndex(line => line.method === "session/set_config_option" && line.params?.configId === "model")
    expect(setModelIndex).toBeGreaterThan(0)
    const rejection = { jsonrpc: "2.0", id: success[setModelIndex].id, error: { code: -32603, message: "Model setting rejected" } }
    const stream = scenario === "unadvertised" ? fixture("cursor-model-advertised")
      : [...success.slice(0, setModelIndex + 1), rejection].map(line => JSON.stringify(line)).join("\n")
    const run = bash(["-c", [
      block(WORKERS[0], "acpx transport"),
      "acpx_advertised_models - cursor-model",
    ].join("\n")], {}, stream)
    expect(run.status, run.stderr).toBe(0)
    expect(unique.length).toBeGreaterThan(6)
    expect(unique.join(", ").length).toBeGreaterThan(300)
    expect(run.stdout.trim()).toBe(unique.join(", "))
  })

  test.each([
    ["cursor-model-end-turn", BASE, "unverified", "unknown", false],
    ["cursor-model-receipt-synthetic", BASE, PRESET, "gemini", false],
    ["cursor-model-receipt-synthetic", "gemini-4", PRESET, "unknown", true],
    ["cursor-model-receipt-synthetic", "opus", "claude-opus", "unknown", true],
  ])("resolves the receipt from %s when requesting %s", (name, requested, actual, family, mismatch) => {
    const worker = WORKERS[0]
    const stream = fixture(name).replace(`"_meta":{"modelId":"${PRESET}"}`, `"_meta":{"modelId":"${actual}"}`)
    const dir = mkdtempSync(path.join(tmpdir(), "cursor-receipt-"))
    try {
      const peerlog = path.join(dir, "stream.stdout")
      writeFileSync(peerlog, stream)
      const run = bash(["-c", [
        block(worker, "pinned Cursor route"),
        block(worker, "acpx transport"),
        block(worker, "model-identity receipt"),
        block(worker, "Cursor receipt family"),
        'log() { printf "%s\\n" "$*" >&2; }',
        'route_model() { printf "%s" "$REQUESTED"; }',
        "extract_model_receipt cursor-model",
        'printf "%s\\n" "$MODEL_ACTUAL"',
        'cursor_model_serving_family "$REQUESTED" "$MODEL_ACTUAL"',
      ].join("\n")], { REQUESTED: requested, PEERLOG: peerlog })
      expect(run.status, run.stderr).toBe(0)
      expect(run.stdout).toBe(`${actual}\n${family}`)
      expect(run.stderr.includes("WARNING: model mismatch")).toBe(mismatch)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
