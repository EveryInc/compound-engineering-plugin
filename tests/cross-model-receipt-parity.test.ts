import { readFile } from "fs/promises"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "path"
import { describe, expect, test } from "bun:test"

const PLUGIN_ROOT = path.join(process.cwd(), "skills")

// The model-identity receipt kernel (extract_model_receipt, which reads the
// served model from the acpx adapter's _meta) is byte-duplicated across the
// cross-model review workers (the plugin has no cross-skill import mechanism —
// see AGENTS.md "File References in Skills"), so the copies must stay identical.
const SCRIPTS = [
  "ce-pov/scripts/cross-model-pov.sh",
  "ce-doc-review/scripts/cross-model-doc-review.sh",
  "ce-code-review/scripts/cross-model-adversarial-review.sh",
]

const BEGIN_MARKER = "# --- model-identity receipt"
const END_MARKER = "# --- adapter argv"

/** Lines from the receipt marker through the line immediately before the
 * adapter-argv marker. */
function receiptKernel(content: string, file: string): string {
  const lines = content.split("\n")
  const begin = lines.findIndex((l) => l.startsWith(BEGIN_MARKER))
  const end = lines.findIndex((l) => l.startsWith(END_MARKER))
  if (begin < 0 || end <= begin) {
    throw new Error(`${file}: receipt-kernel markers missing or out of order`)
  }
  return lines.slice(begin, end).join("\n")
}

describe("cross-model receipt-kernel parity", () => {
  test("the model-identity receipt block is byte-identical in every worker", async () => {
    const kernels = await Promise.all(
      SCRIPTS.map(async (rel) => {
        const p = path.join(PLUGIN_ROOT, rel)
        return receiptKernel(await readFile(p, "utf8"), rel)
      }),
    )
    for (let i = 1; i < kernels.length; i++) {
      expect(kernels[i]).toBe(kernels[0])
    }
  })

  test("acpx_served_models extracts native agy acp configOptions model only for antigravity", async () => {
    const src = await readFile(path.join(PLUGIN_ROOT, SCRIPTS[2]), "utf8")
    const transportStart = src.indexOf("# --- acpx transport")
    const receiptEnd = src.indexOf(END_MARKER)
    const kernel = src.slice(transportStart, receiptEnd)
    const fixture = path.join(process.cwd(), "tests/fixtures/acpx-streams/agy-acp.stdout")

    const dir = mkdtempSync(path.join(tmpdir(), "receipt-agy-"))
    try {
      const harness = path.join(dir, "check.sh")
      writeFileSync(
        harness,
        [
          "set -euo pipefail",
          'log() { :; }',
          'route_model() { printf "%s" "${TEST_REQUESTED:-gemini-4-neon}"; }',
          kernel,
          `PEERLOG='${fixture}'`,
          'echo "served_agy=$(acpx_served_models "$PEERLOG" antigravity)"',
          'echo "served_auto=$(acpx_served_models "$PEERLOG" "")"',
          'echo "served_cursor=$(acpx_served_models "$PEERLOG" cursor)"',
          'extract_model_receipt antigravity',
          'echo "actual_agy=$MODEL_ACTUAL"',
          'TEST_REQUESTED=auto extract_model_receipt cursor',
          'echo "actual_cursor=$MODEL_ACTUAL"',
        ].join("\n"),
      )
      const res = spawnSync("bash", [harness], { encoding: "utf8" })
      expect(res.status).toBe(0)
      expect(res.stdout).toContain("served_agy=gemini-4-neon 9556")
      expect(res.stdout).toContain("served_auto=gemini-4-neon 9556")
      expect(res.stdout).toContain("served_cursor=\n")
      expect(res.stdout).toContain("actual_agy=gemini-4-neon")
      expect(res.stdout).toContain("actual_cursor=unverified")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test.each([...SCRIPTS, "ce-work/scripts/cross-model-work.sh"])("%s lists the model ids --model accepts, not the effort-suffixed ones", async (rel) => {
    const src = await readFile(path.join(PLUGIN_ROOT, rel), "utf8")
    const fn = src.match(/^acpx_advertised_models\(\) \{[\s\S]*?^\}/m)?.[0]
    expect(fn).toBeDefined()
    const session = {
      models: { availableModels: [{ modelId: "gemini-4-neon-high" }, { modelId: "gemini-4-neon-low" }] },
      configOptions: [
        { id: "mode", options: [{ value: "default" }] },
        { id: "model", options: [{ value: "gemini-4-neon" }, { value: "gemini-helium" }] },
      ],
    }
    const dir = mkdtempSync(path.join(tmpdir(), "advertised-"))
    try {
      const log = path.join(dir, "stream.log")
      writeFileSync(log, JSON.stringify({ jsonrpc: "2.0", id: 1, result: session }) + "\n")
      const res = spawnSync("bash", ["-c", `${fn}\nacpx_advertised_models "$1"`, "_", log], { encoding: "utf8" })
      expect(res.stdout.trim()).toBe("gemini-4-neon, gemini-helium")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
