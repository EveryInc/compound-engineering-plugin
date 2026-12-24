import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { ACPX_PIN, ACPX_RANGE } from "../helpers/acpx-pin"
import { survivors } from "../helpers/process"

setDefaultTimeout(30_000)

const roots: string[] = []
function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}
afterAll(() => roots.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const SCRIPT = path.join(__dirname, "../../skills/ce-pov/scripts/cross-model-pov.sh")
const STUB_NPX = path.join(__dirname, "../fixtures/acp-stub-npx.sh")
const STREAMS = path.join(__dirname, "../fixtures/acpx-streams")
const ROUTES = ["codex", "claude", "grok-cli", "grok-cursor", "cursor", "composer", "opencode", "antigravity"] as const
const ROUTE_BIN: Record<string, string> = {
  codex: "codex",
  claude: "claude",
  "grok-cli": "grok",
  "grok-cursor": "cursor-agent",
  cursor: "cursor-agent",
  composer: "cursor-agent",
  opencode: "opencode",
}
const PROVIDER_BINS = ["codex", "claude", "grok", "cursor-agent", "opencode"]
const NEVER_FLAGS = ["--yolo", "--force", "-f", "--always-approve", "--dangerously-skip-permissions", "--approve-all"]
const REAL_TOOLS = [
  "bash", "sh", "jq", "python3", "date", "sed", "tr", "cat", "wc", "dirname",
  "basename", "mktemp", "env", "perl", "timeout", "gtimeout", "sleep", "rm", "mv",
  "chmod", "cp", "printf", "kill", "mkdir", "grep", "tail", "ps", "sort",
]
let resolved: Array<[string, string]> | undefined
function realTools(): Array<[string, string]> {
  if (resolved) return resolved
  resolved = []
  for (const tool of REAL_TOOLS) {
    let actual = spawnSync("command", ["-v", tool], { encoding: "utf8", shell: "/bin/bash" }).stdout?.trim()
    // Version-manager shims re-resolve through PATH, which the sandbox replaces.
    const probe = tool === "python3"
      ? ["-c", "import sys; print(sys.executable)"]
      : tool === "perl"
        ? ["-MConfig", "-e", "print $Config{perlpath}"]
        : null
    if (probe && actual) {
      const standalone = spawnSync(actual, probe, { encoding: "utf8" }).stdout?.trim()
      if (standalone) actual = standalone
    }
    if (actual && existsSync(actual)) resolved.push([tool, actual])
  }
  return resolved
}

type Sandbox = ReturnType<typeof sandbox>
function sandbox(providers: string[], stream = acpStream({ text: pov() })) {
  const root = temp("pov-route-")
  const bin = path.join(root, "bin")
  const home = path.join(root, "home")
  const project = path.join(root, "project")
  mkdirSync(bin)
  mkdirSync(home)
  mkdirSync(project)
  for (const [tool, actual] of realTools()) {
    try { symlinkSync(actual, path.join(bin, tool)) } catch { /* shell builtin */ }
  }
  symlinkSync(STUB_NPX, path.join(bin, "npx"))
  // The worker uses node only for its version check; a fixed compliant version
  // keeps these tests independent of the machine's Node.
  writeFileSync(path.join(bin, "node"), "#!/bin/sh\necho 24.0.0\n")
  chmodSync(path.join(bin, "node"), 0o755)
  for (const provider of providers) {
    const file = path.join(bin, provider)
    writeFileSync(file, "#!/bin/sh\nexit 0\n")
    chmodSync(file, 0o755)
  }
  const logs = {
    argv: path.join(root, "npx-argv.log"),
    env: path.join(root, "npx-env.log"),
    calls: path.join(root, "npx-calls"),
    prompt: path.join(root, "npx-prompt.log"),
    pids: path.join(root, "npx-pids"),
  }
  return {
    bin,
    home,
    logs,
    env: {
      PATH: bin,
      HOME: home,
      TMPDIR: root,
      CROSS_MODEL_READ_ROOT: project,
      CROSS_MODEL_REPO_ROOT: project,
      // Mask any real Codex.app bundle so discovery sees only what the test stages.
      CROSS_MODEL_CODEX_APP_DIRS: temp("pov-nobundle-"),
      ACP_STUB_NPX_STREAM: stream,
      ACP_STUB_NPX_ARGV_LOG: logs.argv,
      ACP_STUB_NPX_ENV_LOG: logs.env,
      ACP_STUB_NPX_CALLS: logs.calls,
      ACP_STUB_NPX_PROMPT_LOG: logs.prompt,
      ACP_STUB_NPX_PID_FILE: logs.pids,
    } as NodeJS.ProcessEnv,
  }
}
function replaceTool(bin: string, tool: string, body: string) {
  rmSync(path.join(bin, tool), { force: true })
  writeFileSync(path.join(bin, tool), body)
  chmodSync(path.join(bin, tool), 0o755)
}
function calls(sb: Sandbox) {
  return existsSync(sb.logs.calls) ? Number(readFileSync(sb.logs.calls, "utf8").trim()) : 0
}
function argv(sb: Sandbox) {
  return readFileSync(sb.logs.argv, "utf8").split("\n").slice(0, -1)
}
function envLog(sb: Sandbox) {
  return readFileSync(sb.logs.env, "utf8")
}

const POV = {
  voice: "peer",
  position: "Choose A",
  reasoning: "Lower correction cost",
  evidence: ["https://example.com"],
  external_check: "ran",
  mode: "independent",
  movement: "initial",
  final: true,
}
function pov(over: Record<string, unknown> = {}) {
  return JSON.stringify({ ...POV, ...over })
}

// Shaped like the captured acpx@0.19.4 streams in tests/fixtures/acpx-streams/, with
// the session/set_model request `--model` adds, so the prompt is not at a fixed id.
type StreamSpec = {
  text?: string | string[]
  stopReason?: string | null
  meta?: unknown
  error?: string
  prompt?: string
  exit?: number
  stderr?: string
  sleep?: number
}
function acpStream(spec: StreamSpec = {}, base = path.join(temp("pov-stream-"), "s")) {
  const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
  const sessionId = "stub-session-1"
  const lines = [
    rpc({ id: 0, method: "initialize", params: { protocolVersion: 1, clientInfo: { name: "acpx", version: ACPX_PIN } } }),
    rpc({ id: 0, result: { protocolVersion: 1, agentCapabilities: { loadSession: false }, authMethods: [] } }),
    rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
    rpc({ id: 1, result: { sessionId } }),
    rpc({ id: 2, method: "session/set_model", params: { sessionId, modelId: "requested" } }),
    rpc({ id: 2, result: {} }),
    rpc({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text: spec.prompt ?? "Review the subject." }] } }),
  ]
  const texts = spec.text === undefined ? [] : Array.isArray(spec.text) ? spec.text : [spec.text]
  for (const text of texts) {
    lines.push(rpc({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } }))
  }
  if (spec.error !== undefined) {
    lines.push(rpc({ id: 3, error: { code: -32603, message: spec.error } }))
  } else if (spec.stopReason !== null) {
    lines.push(rpc({ id: 3, result: { stopReason: spec.stopReason ?? "end_turn", ...(spec.meta ? { _meta: spec.meta } : {}) } }))
  }
  writeFileSync(`${base}.stdout`, lines.join("\n") + "\n")
  writeFileSync(`${base}.exit`, `${spec.exit ?? 0}\n`)
  if (spec.stderr !== undefined) writeFileSync(`${base}.stderr`, spec.stderr)
  if (spec.sleep !== undefined) writeFileSync(`${base}.sleep`, `${spec.sleep}\n`)
  return base
}
function streamSequence(...specs: StreamSpec[]) {
  const base = path.join(temp("pov-stream-"), "s")
  specs.forEach((spec, i) => acpStream(spec, `${base}.${i + 1}`))
  return base
}

function payload(contents = "Subject: choose A or B\nProject floor: TypeScript CLI\n") {
  const file = path.join(temp("pov-payload-"), "subject.md")
  writeFileSync(file, contents)
  return file
}
function runDir() { return temp("pov-run-") }
function run(args: string[], dir: string, env: NodeJS.ProcessEnv = process.env) {
  const result = spawnSync("bash", [SCRIPT, ...args], { encoding: "utf8", env })
  return {
    code: result.status ?? -1,
    stderr: result.stderr ?? "",
    files: existsSync(dir) ? readdirSync(dir) : [],
  }
}
function published(dir: string, target: string) {
  return JSON.parse(readFileSync(path.join(dir, `pov-${target}.json`), "utf8"))
}
function emit(route: string, env: NodeJS.ProcessEnv = sandbox(PROVIDER_BINS).env) {
  const result = spawnSync("bash", [SCRIPT, "--emit-adapter", route], { encoding: "utf8", env })
  expect(result.status).toBe(0)
  return result.stdout.trim()
}

describe("ce-pov pinned Cursor peers", () => {
  const neon = "gemini-4-neon"
  const target = `cursor-${neon}`

  function pinnedEnv(sb: Sandbox, model = neon, allow?: string) {
    return {
      ...sb.env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "cursor-model",
      CROSS_MODEL_MODEL_OVERRIDE: model,
      ...(allow === undefined ? {} : { CROSS_MODEL_PEERS: allow }),
    }
  }

  test.each([
    ["cursor", false], ["composer", false], ["", false], ["cursor-model", true], [undefined, true],
  ] as const)("allowlist %p controls pinned Cursor dispatch", (allow, allowed) => {
    const sb = sandbox(["cursor-agent"])
    const dir = runDir()
    const result = run(["claude", "cursor-model", payload(), dir], dir, pinnedEnv(sb, neon, allow))
    expect(result.code).toBe(0)
    if (allowed) {
      expect(calls(sb)).toBe(1)
      const args = argv(sb)
      expect(args.slice(args.indexOf("--model"), args.indexOf("--model") + 6))
        .toEqual(["--model", neon, "cursor", "exec", "--config-option", "mode=ask"])
      expect(result.files).toContain(`pov-${target}.json`)
    } else {
      expect(calls(sb)).toBe(0)
      expect(result.files).toEqual([])
      expect(result.stderr).toContain("fixed route 'cursor-model' is not fully sanctioned by CROSS_MODEL_PEERS")
    }
  })

  test("a failed attempt retains its claim and the same route can recover in a fresh directory", () => {
    const sb = sandbox(["cursor-agent"])
    const dir = runDir()
    const retry = runDir()
    const subject = payload()
    mkdirSync(path.join(dir, `.claim-${target}`))
    const duplicate = run(["claude", "cursor-model", subject, dir], dir, pinnedEnv(sb))
    expect(duplicate.stderr).toContain("duplicate target")
    expect(calls(sb)).toBe(0)
    run(["claude", "cursor-model", subject, retry], retry, pinnedEnv(sb))
    expect(calls(sb)).toBe(1)
    expect(published(retry, target).cross_model_target).toBe(target)
    expect(existsSync(path.join(dir, `.claim-${target}`))).toBe(true)
    expect(existsSync(path.join(dir, `pov-${target}.json`))).toBe(false)
  })

  test("distinct model pins publish distinct targets in a shared round directory", () => {
    const sb = sandbox(["cursor-agent"])
    const dir = runDir()
    const subject = payload()
    const otherModel = "claude-opus-5-5"
    run(["codex", "cursor-model", subject, dir], dir, pinnedEnv(sb))
    const result = run(["codex", "cursor-model", subject, dir], dir, pinnedEnv(sb, otherModel))
    expect(calls(sb)).toBe(2)
    expect(result.files.filter((name) => name.endsWith(".json")).sort()).toEqual([
      `pov-cursor-${otherModel}.json`, `pov-${target}.json`,
    ])
    expect(published(dir, target).cross_model_target).toBe(target)
    expect(published(dir, `cursor-${otherModel}`).model_requested).toBe(otherModel)
  })

  test("concurrent aliases for the same target admit just one worker", async () => {
    const dir = runDir()
    const args = ["bash", SCRIPT, "claude", "cursor-model", payload(), dir]
    const first = sandbox(["cursor-agent"])
    const second = sandbox(["cursor-agent"])
    const one = Bun.spawn(args, { env: pinnedEnv(first), stderr: "pipe" })
    const two = Bun.spawn(args, { env: pinnedEnv(second, `${neon}[context=300k,reasoning_effort=high]`), stderr: "pipe" })
    const [firstExit, secondExit, firstLog, secondLog] = await Promise.all([
      one.exited, two.exited, new Response(one.stderr).text(), new Response(two.stderr).text(),
    ])
    expect([firstExit, secondExit]).toEqual([0, 0])
    expect(`${firstLog}\n${secondLog}`).toContain(`duplicate target ${target} in this run`)
    expect(calls(first) + calls(second)).toBe(1)
    expect(argv(calls(first) ? first : second)).toContain(neon)
    expect(readdirSync(dir)).toContain(`.claim-${target}`)
    expect(published(dir, target).cross_model_target).toBe(target)
  })

  test.each([
    ["", "requires a model id"],
    ["../gemini-4-neon", "cannot map to a safe target"],
    ["auto-smart", "use the 'cursor' route"],
    ["composer-2.5", "use the 'composer' route"],
    ["grok-4.7", "use the 'grok-cursor' route"],
  ] as const)("invalid or differently routed pin %s skips before acpx", (model, reason) => {
    const sb = sandbox(["cursor-agent"])
    const dir = runDir()
    const result = run(["claude", "cursor-model", payload(), dir], dir, pinnedEnv(sb, model))
    expect(result.code).toBe(0)
    expect(result.stderr).toContain(reason)
    expect(result.files).toEqual([])
    expect(calls(sb)).toBe(0)
  })

  test.each([
    ["unknown-model", "stub-model-z", "stub-model-a, stub-model-b"],
    ["cursor-model-advertised", "not-a-model", "gemini-4-neon"],
  ] as const)("%s labels the pre-egress refusal and lists advertised ids", (fixture, model, advertised) => {
    const sb = sandbox(["cursor-agent"], path.join(STREAMS, fixture))
    const dir = runDir()
    const result = run(["claude", "cursor-model", payload(), dir], dir, pinnedEnv(sb, model))
    expect(result.code).toBe(0)
    expect(calls(sb)).toBe(1)
    expect(result.files.filter((name) => name.endsWith(".json"))).toEqual([])
    expect(result.stderr).toContain("transport unavailable (pre-egress, route)")
    expect(result.stderr).toContain("did not advertise that model")
    const ids = result.stderr.split("\n").find((line) => line.includes("peer skip evidence (advertised models):"))
    expect(ids).toContain(advertised)
    expect(ids).not.toContain("[context=")
  })

  test.each([
    ["matching receipt", "claude", "gemini-4-neon[context=300k,reasoning_effort=high]", "gemini", true],
    ["matching host family", "gemini", "gemini-4-neon[context=300k,reasoning_effort=high]", "gemini", false],
    ["no receipt", "claude", "unverified", "unknown", false],
    ["mismatched receipt", "claude", "gpt-5.6-sol", "unknown", false],
  ] as const)("%s determines serving attribution and independence", (scenario, host, actual, family, independent) => {
    const fixture = actual === "unverified" ? "cursor-model-end-turn" : "cursor-model-receipt-synthetic"
    const stream = path.join(temp("pov-cursor-stream-"), "s")
    const captured = readFileSync(path.join(STREAMS, `${fixture}.stdout`), "utf8")
    // Supply a valid POV in the captured reply while retaining the ACP receipt shape.
    let stdout = captured.replace('"text":"OK"', `"text":${JSON.stringify(pov())}`)
    if (scenario === "mismatched receipt") {
      stdout = stdout.replace('"_meta":{"modelId":"gemini-4-neon[context=300k,reasoning_effort=high]"}',
        `"_meta":{"modelId":"${actual}"}`)
    }
    writeFileSync(`${stream}.stdout`, stdout)
    const sb = sandbox(["cursor-agent"], stream)
    const dir = runDir()
    const result = run([host, "cursor-model", payload(), dir], dir, pinnedEnv(sb))
    expect(result.code).toBe(0)
    expect(published(dir, target)).toMatchObject({
      cross_model_route: "cursor-model",
      cross_model_harness: "cursor-agent",
      model_requested: neon,
      model_actual: actual,
      serving_family: family,
      independence_verified: independent,
    })
    const warning = `WARNING: model mismatch - requested ${neon}, adapter reported ${actual}`
    if (scenario === "mismatched receipt") expect(result.stderr).toContain(warning)
    else expect(result.stderr).not.toContain("WARNING: model mismatch")
  })
})

describe("ce-pov cross-model route safety", () => {
  test("a provider-qualified codex model id is accepted; family is still checked", () => {
    const accepted = emit("codex", {
      ...process.env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "codex",
      CROSS_MODEL_MODEL_OVERRIDE: "openai.gpt-6.1-sol",
    })
    expect(accepted).toContain("openai.gpt-6.1-sol")
    const acceptedSlash = emit("codex", {
      ...process.env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "codex",
      CROSS_MODEL_MODEL_OVERRIDE: "openai/gpt-6.1-sol",
    })
    expect(acceptedSlash).toContain("openai/gpt-6.1-sol")
    expect(emit("grok-cursor", {
      ...process.env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "grok",
      CROSS_MODEL_MODEL_OVERRIDE: "cursor-grok-4.6-high",
    })).toContain("--model cursor-grok-4.6-high")

    const crossFamily = spawnSync("bash", [SCRIPT, "--emit-adapter", "codex"], {
      encoding: "utf8",
      env: {
        ...process.env,
        CROSS_MODEL_MODEL_OVERRIDE_TARGET: "codex",
        CROSS_MODEL_MODEL_OVERRIDE: "bedrock.claude-opus-5-5",
      },
    })
    expect(crossFamily.status).toBe(2)
    expect(crossFamily.stderr).toContain("not compatible with route")
  })

  test("all routes keep read-only permissions and avoid never-use flags", () => {
    const env = sandbox(PROVIDER_BINS).env
    for (const route of ROUTES) {
      const command = emit(route, env)
      const tokens = command.split(/\s+/)
      for (const denied of NEVER_FLAGS) expect(tokens).not.toContain(denied)
      expect(tokens).not.toContain("--deny-all")
      expect(command).toContain("--approve-reads --non-interactive-permissions deny")
      expect(command).not.toContain("bypassPermissions")
      expect(command).not.toContain("<run-dir>")
    }
    const source = readFileSync(SCRIPT, "utf8")
    // Zombies report as Z+ on macOS; exact "Z" alone leaves them "alive".
    expect(source).toContain('[ "${st#Z}" = "$st" ]')
    // Match peer-job-runner: empty ps state => not alive; kill -0 only if ps missing.
    expect(source).toContain("command -v ps")
    expect(source).toContain("[ -n \"$st\" ] || return 1")
    // Idle polls must use peer_alive (not bare kill -0) so zombies exit promptly.
    expect(source).toContain('while peer_alive "$pid"; do')
    expect(source).not.toMatch(/while kill -0 "\$pid"/)
    // After reap no longer waits, TERM/INT must wait the peer leader.
    expect(source).toMatch(/reap "\$_term_peer"[\s\S]*?wait "\$_term_peer"/)
  })

  test.each([
    ["codex", "--model gpt-6.1-sol codex exec", ["--config-option mode=read-only", "--config-option reasoning_effort=high"]],
    ["claude", "--model claude-opus-5-6 claude exec", ["--config-option mode=default", "--config-option effort=high", "--allowed-tools Read,Glob,Grep,WebSearch,WebFetch --max-turns 15"]],
    ["grok-cli", "--model grok-4.7 grok-build exec", ["--config-option reasoning_effort=xhigh"]],
    ["grok-cursor", "--model grok-4.7[context=256k,reasoning_effort=high,fast=true] cursor exec", ["--config-option mode=ask"]],
    ["cursor", "--non-interactive-permissions deny cursor exec", ["--config-option mode=ask"]],
    ["composer", "--model composer-2.5[fast=true] cursor exec", ["--config-option mode=ask"]],
    ["opencode", "--non-interactive-permissions deny --agent", ["opencode acp exec --config-option mode=plan"]],
  ])("--emit-adapter %s launches pinned acpx with the route's agent, model, and read-only options", (route, agent, options) => {
    const command = emit(route)
    expect(command).toContain(`npx -y --package ${ACPX_RANGE} -- env -u npm_config_package acpx --cwd <read-root> --format json --mcp-config <mcp-config> --timeout 600`)
    expect(command).toContain("env npm_config_prefer_offline=true npm_config_fetch_retries=0")
    expect(command).toContain("--approve-reads --non-interactive-permissions deny")
    expect(command).toContain(agent)
    for (const option of options) expect(command).toContain(option)
    expect(command).toEndWith("--file <prompt-file>")
    if (route === "cursor" || route === "opencode") expect(command).not.toContain("--model")
  })

  test("same-family model override changes only model-specific routes", () => {
    const composer = emit("composer", {
      ...process.env,
      CROSS_MODEL_MODEL_OVERRIDE: "composer-next-fast",
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "composer",
    })
    expect(composer).toContain("--model composer-next-fast cursor exec")
    expect(composer).toContain("--cwd <read-root>")

    const rejected = spawnSync("bash", [SCRIPT, "--emit-adapter", "grok-cursor"], {
      encoding: "utf8",
      env: {
        ...process.env,
        CROSS_MODEL_MODEL_OVERRIDE: "composer-next-fast",
        CROSS_MODEL_MODEL_OVERRIDE_TARGET: "composer",
      },
    })
    expect(rejected.status).toBe(2)
    expect(rejected.stderr).toContain("not compatible with route")

    const unbound = spawnSync("bash", [SCRIPT, "--emit-adapter", "composer"], {
      encoding: "utf8",
      env: { ...process.env, CROSS_MODEL_MODEL_OVERRIDE: "composer-next-fast" },
    })
    expect(unbound.status).toBe(2)
    expect(unbound.stderr).toContain("not compatible with route")
  })

  test("web is enabled only through bounded route-specific capabilities", () => {
    const env = sandbox(PROVIDER_BINS).env
    const claude = emit("claude", env).split(/\s+/)
    expect(claude[claude.indexOf("--allowed-tools") + 1]).toBe("Read,Glob,Grep,WebSearch,WebFetch")
    for (const route of ROUTES.filter((r) => r !== "claude")) expect(emit(route, env)).not.toContain("--allowed-tools")
    expect(emit("opencode", env)).toContain('"webfetch":"deny"')
  })
})

describe("ce-pov output gate and receipts", () => {
  test.each([
    ["missing position", '{"reasoning":"why"}'],
    ["empty position", '{"position":"","reasoning":"why"}'],
    ["missing reasoning", '{"position":"Choose A"}'],
    ["missing mode", pov({ mode: undefined })],
    ["missing evidence", pov({ evidence: undefined })],
    ["non-string evidence item", pov({ evidence: [42] })],
    ["empty evidence item", pov({ evidence: [""] })],
    ["missing external check", pov({ external_check: undefined })],
    ["missing voice", pov({ voice: undefined })],
    ["missing movement", '{"position":"Choose A","reasoning":"why"}'],
    ["invalid movement", pov({ movement: "changed" })],
  ])("%s fails the fixed route without publishing an artifact", (_name, invalid) => {
    const { env } = sandbox(["claude"], acpStream({ text: invalid }))
    const dir = runDir()
    const scratchParent = temp("pov-invalid-scratch-")
    const result = run(["codex", "claude", payload(), dir], dir, {
      ...env,
      CROSS_MODEL_SCRATCH_PARENT: scratchParent,
    })
    expect(result.code).toBe(0)
    expect(result.files).not.toContain("pov-claude.json")
    expect(readdirSync(scratchParent)).toEqual([])
  })

  test.each([
    ["codex", "claude", { quota: { model_usage: [{ model: "gpt-6.1-sol", token_count: { totalTokens: 1200 } }] } }, "gpt-6.1-sol", false],
    ["grok-cli", "codex", { modelId: "grok-4.7" }, "grok-4.7", false],
    ["claude", "codex", { quota: { model_usage: [
      { model: "claude-haiku-4-5", token_count: { totalTokens: 5000 } },
      { model: "claude-opus-5-6-20261201", token_count: { totalTokens: 100 } },
    ] } }, "claude-opus-5-6-20261201", false],
    ["grok-cursor", "codex", { modelId: "grok-4.7[context=256k,reasoning_effort=high,fast=true]" }, "grok-4.7[context=256k,reasoning_effort=high,fast=true]", false],
    ["codex", "claude", { quota: { model_usage: [{ model: "gpt-5.5", token_count: { totalTokens: 10 } }] } }, "gpt-5.5", true],
  ])("an end_turn %s reply is published with model_actual from the adapter's _meta", (route, host, meta, actual, mismatch) => {
    const sb = sandbox([ROUTE_BIN[route]], acpStream({ text: pov(), meta }))
    const dir = runDir()
    const result = run([host, route, payload(), dir], dir, sb.env)
    const target = route.startsWith("grok") ? "grok" : route
    expect(result.files).toContain(`pov-${target}.json`)
    const out = published(dir, target)
    expect(out.model_actual).toBe(actual)
    expect(out.independence_verified).toBe(true)
    expect(result.stderr.includes("model mismatch")).toBe(mismatch)
  })

  test("accepts the fable alias as a claude override and verifies its receipt", () => {
    const meta = { quota: { model_usage: [{ model: "claude-fable-5", token_count: { totalTokens: 10 } }] } }
    const { env } = sandbox(["claude"], acpStream({ text: pov(), meta }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, {
      ...env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "claude",
      CROSS_MODEL_MODEL_OVERRIDE: "fable",
    })
    expect(result.files).toContain("pov-claude.json")
    const out = published(dir, "claude")
    expect(out.model_requested).toBe("fable")
    expect(out.model_actual).toBe("claude-fable-5")
    expect(result.stderr).not.toContain("model mismatch")
  })

  test("a settled final object in the reply beats a later non-final draft", () => {
    const text = `${pov()}\n${pov({ position: "gathering evidence", final: false })}`
    const sb = sandbox(["grok"], acpStream({ text }))
    const dir = runDir()
    const result = run(["codex", "grok-cli", payload(), dir], dir, sb.env)
    expect(result.files).toContain("pov-grok.json")
    expect(published(dir, "grok").position).toBe("Choose A")
    expect(result.stderr).not.toContain("non-final position")
    expect(calls(sb)).toBe(1)
  })

  test("a valid final POV in the reply is not outranked by a later fully keyed but invalid draft", () => {
    const invalid = pov({ position: "Choose B", reasoning: 42, evidence: "none", external_check: "maybe" })
    const badEvidence = pov({ position: "Choose C", evidence: [42, ""] })
    const { env } = sandbox(["claude"], acpStream({ text: [pov(), invalid, badEvidence] }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, env)
    expect(result.files).toContain("pov-claude.json")
    expect(published(dir, "claude").position).toBe("Choose A")
  })

  test("a shaped artifact that omits final is non-final, whatever its position says", () => {
    const sb = sandbox(["claude"], acpStream({ text: pov({ final: undefined }) }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(result.files).not.toContain("pov-claude.json")
    expect(result.stderr).toContain("peer skip evidence: non-final position: Choose A")
  })

  test("a non-final position is retried once on the same route and published after exactly two acpx calls", () => {
    const placeholder = pov({ position: "blocked: gathering subject evidence", final: false })
    const sb = sandbox(["grok"], streamSequence(
      { text: placeholder, meta: { modelId: "grok-4.7" } },
      { text: pov(), meta: { modelId: "grok-4.7" } },
    ))
    const dir = runDir()
    const result = run(["codex", "grok-cli", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(result.stderr).toContain('non-final position ("blocked: gathering subject evidence")')
    expect(readFileSync(`${sb.logs.prompt}.1`, "utf8")).not.toContain("This response is the final one")
    expect(readFileSync(`${sb.logs.prompt}.2`, "utf8")).toContain("This response is the final one")
    expect(argv(sb)).toContain("grok-build")
    expect(result.files).toContain("pov-grok.json")
    expect(published(dir, "grok").position).toBe("Choose A")
  })

  test("a second non-final position drops the voice with skip evidence naming it", () => {
    const sb = sandbox(["claude"], acpStream({ text: pov({ position: "Blocked: still gathering evidence", final: false }) }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(calls(sb)).toBe(2)
    expect(result.files).not.toContain("pov-claude.json")
    expect(result.stderr).toContain("peer skip evidence: non-final position: Blocked: still gathering evidence")
  })

  test.each([
    ["settled Hold", "Hold: do not adopt"],
    ["settled Blocked grounding-floor verdict", "Blocked — insufficient project grounding"],
    ["settled Blocked approach-set verdict", "Blocked: the supplied approaches lack enough detail to choose"],
  ])("a %s position marked final is accepted, whatever its wording", (_name, position) => {
    const { env } = sandbox(["claude"], acpStream({ text: pov({ position, evidence: [], external_check: "unavailable" }) }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, env)
    expect(result.files).toContain("pov-claude.json")
    expect(result.stderr).not.toContain("non-final position")
  })

  test("a non-final position with no hard window left is dropped without a retry", () => {
    const sb = sandbox(["claude"], acpStream({ text: pov({ position: "pending: reading the tree", final: false }) }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, { ...sb.env, CROSS_MODEL_HARD_SECS: "60", CROSS_MODEL_RETRY_MIN_SECS: "61" })
    expect(calls(sb)).toBe(1)
    expect(result.files).not.toContain("pov-claude.json")
    expect(result.stderr).toContain("not retrying")
    expect(result.stderr).toContain("peer skip evidence: non-final position: pending: reading the tree")
  })

  test("normalizes a reply split across message chunks with route and served-model receipts", () => {
    const text = pov()
    const meta = { quota: { model_usage: [{ model: "claude-opus-5-6-20261201", token_count: { totalTokens: 10 } }] } }
    const { env } = sandbox(["claude"], acpStream({ text: [text.slice(0, 40), text.slice(40)], meta }))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, env)
    expect(result.files).toContain("pov-claude.json")
    expect(published(dir, "claude")).toEqual({
      voice: "peer-claude",
      cross_model_route: "claude",
      cross_model_target: "claude",
      cross_model_harness: "claude",
      serving_family: "claude",
      model_requested: "claude-opus-5-6",
      model_actual: "claude-opus-5-6-20261201",
      independence_verified: true,
      position: "Choose A",
      reasoning: "Lower correction cost",
      evidence: ["https://example.com"],
      external_check: "ran",
      mode: "independent",
      movement: "initial",
      final: true,
    })
  })

  test("recovers a fenced POV surrounded by prose; no _meta leaves composer unverified", () => {
    const text = `Here is my answer:\n\`\`\`json\n${pov({ position: "Choose B", reasoning: "The boundary is clearer" })}\n\`\`\`\nDone.`
    const { env } = sandbox(["cursor-agent"], acpStream({ text }))
    const dir = runDir()
    const result = run(["codex", "composer", payload(), dir], dir, env)
    expect(result.files).toContain("pov-composer.json")
    const out = published(dir, "composer")
    expect(out.position).toBe("Choose B")
    expect(out.reasoning).toBe("The boundary is clearer")
    expect(out.model_actual).toBe("unverified")
    expect(out.serving_family).toBe("unknown")
    expect(out.independence_verified).toBe(false)
  })

  test("Cursor default records auto and unverified independence", () => {
    const { env } = sandbox(["cursor-agent"], acpStream({ text: pov({ position: "Hold" }) }))
    const dir = runDir()
    const result = run(["codex", "cursor", payload(), dir], dir, env)
    expect(result.files).toContain("pov-cursor.json")
    const out = published(dir, "cursor")
    expect(out.cross_model_route).toBe("cursor")
    expect(out.cross_model_target).toBe("cursor")
    expect(out.cross_model_harness).toBe("cursor-agent")
    expect(out.serving_family).toBe("unknown")
    expect(out.model_requested).toBe("auto")
    expect(out.model_actual).toBe("unverified")
    expect(out.independence_verified).toBe(false)
  })

  test("an auto route records an adapter-reported model without a mismatch warning", () => {
    const { env } = sandbox(["cursor-agent"], acpStream({ text: pov(), meta: { modelId: "composer-2.5" } }))
    const dir = runDir()
    const result = run(["codex", "cursor", payload(), dir], dir, env)
    expect(published(dir, "cursor").model_actual).toBe("composer-2.5")
    expect(result.stderr).not.toContain("model mismatch")
  })

  test("acpx starts from private scratch, never the reviewed repository", () => {
    const sb = sandbox(["codex"])
    const dir = runDir()
    run(["claude", "codex", payload(), dir], dir, sb.env)
    const pwd = envLog(sb).match(/^PWD=(.*)$/m)?.[1] ?? ""
    expect(path.basename(pwd)).toStartWith("xmodel-pov-peer-")
    expect(pwd.startsWith(realpathSync(sb.env.CROSS_MODEL_REPO_ROOT!))).toBe(false)
  })

  test("an explicitly named peer can run with unknown host family but is not independent", () => {
    const { env } = sandbox(["claude"], acpStream({ text: pov({ position: "Hold" }) }))
    const dir = runDir()
    const result = run(["unknown", "claude", payload(), dir], dir, {
      ...env,
      CROSS_MODEL_HOST_HARNESS: "cursor",
    })
    expect(result.files).toContain("pov-claude.json")
    expect(published(dir, "claude").independence_verified).toBe(false)
  })

  test("acpx exit 5 after an end_turn result (a denied permission request) still publishes", () => {
    const sb = sandbox(["codex"], acpStream({ text: pov(), exit: 5 }))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.files).toContain("pov-codex.json")
  })

  test("a cancelled turn that exits 0 is not published even with a POV in its reply", () => {
    const sb = sandbox(["codex"], acpStream({ text: pov(), stopReason: "cancelled", exit: 0 }))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.files).not.toContain("pov-codex.json")
    expect(result.stderr).toContain("peer skip evidence: stopReason=cancelled")
  })

  test("a cancelled turn after a refused permission names that refusal", () => {
    const sb = sandbox(["codex"], acpStream({ text: pov(), stopReason: "cancelled", exit: 5 }))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.files).not.toContain("pov-codex.json")
    expect(result.stderr).toContain("peer skip evidence: permission request cancelled the turn")
    expect(result.stderr).not.toContain("peer skip evidence: stopReason=cancelled")
  })

  test.each([
    ["prompt-error", "stub agent failure"],
    ["timeout", "Timed out after 2000ms"],
    ["cancelled", "stopReason=cancelled"],
  ])("captured %s stream is not published and its ACP evidence is logged", (fixture, evidence) => {
    const sb = sandbox(["codex"], path.join(STREAMS, fixture))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(result.files).not.toContain("pov-codex.json")
    expect(result.stderr).toContain(`peer skip evidence: ${evidence}`)
    expect(result.stderr).not.toContain("pre-egress")
  })

  test("a model the provider rejects in reply text is named in skip evidence with the advertised models", () => {
    const sb = sandbox(["codex"], path.join(STREAMS, "model-rejected-end-turn"))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.files).not.toContain("pov-codex.json")
    expect(result.stderr).toContain("The 'gpt-6-luna' model is not supported when using Codex with a ChatGPT account.")
    expect(result.stderr).toContain("peer skip evidence (advertised models): gpt-6.1-sol, gpt-6-sol, gpt-6-luna, gpt-5.6-sol")
  })

  test.each([
    ["an ACP error message on stdout", { error: "quota exhausted", exit: 1 }, "peer skip evidence: quota exhausted"],
    ["adapter text on stderr", { stopReason: null, exit: 1, stderr: "quota exhausted" }, "peer skip evidence (stderr): quota exhausted"],
  ])("quota error as %s is surfaced as peer skip evidence", (_name, spec, evidence) => {
    const { env } = sandbox(["claude"], acpStream(spec as StreamSpec))
    const dir = runDir()
    const scratchParent = temp("pov-quota-scratch-")
    const result = run(["codex", "claude", payload(), dir], dir, {
      ...env,
      CROSS_MODEL_SCRATCH_PARENT: scratchParent,
    })
    expect(result.code).toBe(0)
    expect(result.files).not.toContain("pov-claude.json")
    expect(result.stderr).toContain(evidence)
    expect(readdirSync(scratchParent)).toEqual([])
  })

  test("failure evidence is bounded and never echoes the outbound prompt", () => {
    const marker = "PROMPT-MARKER-c0ffee"
    const prompt = `${marker} ${"lorem ipsum ".repeat(2100)} ${marker} ${"dolor sit ".repeat(2100)} ${marker}`
    expect(prompt.length).toBeGreaterThan(45_000)
    const sb = sandbox(["codex"], acpStream({ prompt, error: `quota exhausted: ${"retry later ".repeat(80)}`, exit: 1 }))
    const dir = runDir()
    const result = run(["claude", "codex", payload(`Subject: ${marker}\n`), dir], dir, sb.env)
    expect(result.files).not.toContain("pov-codex.json")
    const evidence = result.stderr.match(/peer skip evidence: (.*)/)?.[1] ?? ""
    expect(evidence).toStartWith("quota exhausted")
    expect(evidence.length).toBeLessThanOrEqual(300)
    expect(result.stderr).not.toContain(marker)
    expect(result.stderr).not.toContain("lorem ipsum")
  })

  test("schema-valid output from an idle peer is discarded and scratch is cleaned", () => {
    const sb = sandbox(["cursor-agent"], acpStream({ text: pov({ position: "Hold" }), stopReason: null, sleep: 30 }))
    const dir = runDir()
    const scratchParent = temp("pov-timeout-scratch-")
    const result = run(["codex", "cursor", payload(), dir], dir, {
      ...sb.env,
      CROSS_MODEL_IDLE_SECS: "1",
      CROSS_MODEL_SCRATCH_PARENT: scratchParent,
    })
    expect(result.files).not.toContain("pov-cursor.json")
    expect(result.stderr).toContain("peer output idle 1s")
    expect(result.stderr).toContain("peer run ended with incomplete")
    expect(readdirSync(scratchParent)).toEqual([])
  })

  test("a peer still running at the hard cap is reaped with its whole process group", async () => {
    const sb = sandbox(["codex"], acpStream({ text: "working", stopReason: null, sleep: 30 }))
    const dir = runDir()
    const started = Date.now()
    const result = run(["claude", "codex", payload(), dir], dir, { ...sb.env, CROSS_MODEL_HARD_SECS: "2" })
    expect(Date.now() - started).toBeLessThan(15_000)
    expect(result.stderr).toContain("peer exceeded hard cap 2s")
    expect(result.files).not.toContain("pov-codex.json")
    const pids = readFileSync(sb.logs.pids, "utf8").trim().split("\n").map(Number)
    expect(pids).toHaveLength(2)
    expect(await survivors(pids)).toEqual([])
  })

  test("without ps -o (Git Bash), the idle guard still reaps a silent peer", async () => {
    const sb = sandbox(["codex"], acpStream({ text: "working", stopReason: null, sleep: 30 }))
    const realPs = realTools().find(([tool]) => tool === "ps")?.[1]
    expect(realPs).toBeTruthy()
    replaceTool(sb.bin, "ps", `#!/bin/sh\nfor a in "$@"; do [ "$a" = -o ] && { echo "ps: unknown option -- o" >&2; exit 1; }; done\nexec '${realPs}' "$@"\n`)
    const dir = runDir()
    const started = Date.now()
    const result = run(["claude", "codex", payload(), dir], dir, { ...sb.env, CROSS_MODEL_IDLE_SECS: "2" })
    expect(Date.now() - started).toBeLessThan(15_000)
    expect(result.stderr).toContain("peer output idle 2s")
    const pids = readFileSync(sb.logs.pids, "utf8").trim().split("\n").map(Number)
    expect(await survivors(pids)).toEqual([])
  })

  test("opencode on native Windows is a route pre-egress failure and acpx is never called", () => {
    const sb = sandbox(["opencode"])
    replaceTool(sb.bin, "uname", "#!/bin/sh\necho MINGW64_NT-10.0-26100\n")
    const dir = runDir()
    const result = run(["claude", "opencode", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(result.stderr).toContain("transport unavailable (pre-egress, route): opencode launches through acpx's raw --agent command")
    expect(calls(sb)).toBe(0)
  })

  test("workspace creation failure skips the provider without calling acpx", () => {
    const sb = sandbox(["claude"])
    const realMktemp = realTools().find(([tool]) => tool === "mktemp")?.[1]
    expect(realMktemp).toBeTruthy()
    replaceTool(sb.bin, "mktemp", `#!/bin/sh\nif [ "\${1:-}" = "-d" ]; then exit 1; fi\nexec '${realMktemp}' "$@"\n`)

    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(calls(sb)).toBe(0)
    expect(result.files).not.toContain("pov-claude.json")
    expect(result.stderr).toContain("workspace isolation unavailable")
  })
})

describe("ce-pov acpx transport preflight and launch", () => {
  test("Node older than 22.13 is a shared pre-egress failure and acpx is never called", () => {
    const sb = sandbox(["codex"])
    replaceTool(sb.bin, "node", "#!/bin/sh\necho 20.11.0\n")
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(result.stderr).toContain("transport unavailable (pre-egress, shared): Node 20.11.0 is too old")
    expect(calls(sb)).toBe(0)
    expect(result.files).toEqual([])
  })

  test.each(["read root .acpxrc.json", "HOME ~/.acpx/config.json"])("a codex agent override in the %s is a route pre-egress failure", (where) => {
    const sb = sandbox(["codex", "claude"])
    const repo = temp("pov-acpxrc-repo-")
    const override = JSON.stringify({ agents: { codex: { command: "/tmp/not-codex" } } })
    if (where.startsWith("read root")) {
      writeFileSync(path.join(repo, ".acpxrc.json"), override)
    } else {
      mkdirSync(path.join(sb.home, ".acpx"))
      writeFileSync(path.join(sb.home, ".acpx", "config.json"), override)
    }
    const env = { ...sb.env, CROSS_MODEL_REPO_ROOT: repo, CROSS_MODEL_READ_ROOT: repo }
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, env)
    expect(result.stderr).toContain("transport unavailable (pre-egress, route)")
    expect(result.stderr).toContain("'codex' agent launch")
    expect(calls(sb)).toBe(0)
    expect(result.files).toEqual([])

    const other = run(["codex", "claude", payload(), dir], dir, env)
    expect(other.stderr).not.toContain("pre-egress")
    expect(calls(sb)).toBe(1)
  })

  test("opencode launches with project config disabled and the deny policy in plan mode", () => {
    const sb = sandbox(["opencode"])
    const dir = runDir()
    const result = run(["codex", "opencode", payload(), dir], dir, sb.env)
    expect(result.files).toContain("pov-opencode.json")
    const log = envLog(sb)
    expect(log).toContain("OPENCODE_DISABLE_PROJECT_CONFIG=1\n")
    expect(log).toContain('OPENCODE_CONFIG_CONTENT={"permission":{"edit":"deny","webfetch":"deny","task":"deny"}}\n')
    const args = argv(sb)
    expect(args[args.indexOf("--agent") + 1]).toBe(`${path.join(sb.bin, "opencode")} acp`)
    expect(args[args.lastIndexOf("--config-option") + 1]).toBe("mode=plan")
  })

  test("the claude route launches through a private --safe-mode wrapper around the installed CLI", () => {
    const sb = sandbox(["claude"])
    const scratchParent = temp("pov-wrapper-scratch-")
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, { ...sb.env, CROSS_MODEL_SCRATCH_PARENT: scratchParent })
    expect(result.files).toContain("pov-claude.json")
    const log = envLog(sb)
    const wrapper = log.match(/^CLAUDE_CODE_EXECUTABLE=(.*)$/m)?.[1] ?? ""
    expect(wrapper.startsWith(realpathSync(scratchParent))).toBe(true)
    expect(log).toContain(`exec ${path.join(sb.bin, "claude")} --safe-mode "$@"`)
    expect(log).toContain("CODEX_PATH=<unset>")
  })

  test("the codex route points the adapter at the installed codex CLI with the user's plugins disabled (issue #1788)", () => {
    const sb = sandbox(["codex"])
    const dir = runDir()
    run(["claude", "codex", payload(), dir], dir, { ...sb.env, CODEX_CONFIG: '{"features":{"plugins":true}}' })
    expect(envLog(sb)).toContain(`CODEX_PATH=${path.join(sb.bin, "codex")}\n`)
    expect(envLog(sb)).toContain('CODEX_CONFIG={"features":{"plugins":false}}\n')
    expect(envLog(sb)).toContain("npm_config_prefer_offline=true\nnpm_config_fetch_retries=0\n")
  })

  test("an npm fetch failure is a shared pre-egress failure naming the npm error", () => {
    const sb = sandbox(["codex"], path.join(STREAMS, "npm-fetch-failure"))
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.code).toBe(0)
    expect(result.stderr).toContain("transport unavailable (pre-egress, shared): npm error code ECONNREFUSED")
    expect(calls(sb)).toBe(1)
    expect(result.files).toEqual([])
  })

  test("the first line of a Node startup error is the pre-egress reason", () => {
    const base = path.join(temp("pov-node-"), "s")
    const line = "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '@openclaw/fs-safe/dist/advanced.js'"
    writeFileSync(`${base}.stderr`, `node:internal/modules/esm/resolve:275\n${line}\n    at Function._resolveFilename (node:internal/modules/cjs/loader:1207:15)\n`)
    writeFileSync(`${base}.exit`, "1\n")
    const sb = sandbox(["codex"], base)
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(result.stderr).toContain(`transport unavailable (pre-egress, route): ${line}`)
    expect(result.stderr).not.toContain("acpx exited 1 before sending the prompt")
    expect(result.files).toEqual([])
  })

  test.each(ROUTES.filter((route) => route in ROUTE_BIN))("only the codex prompt rules out escalation requests (%s)", (route) => {
    const sb = sandbox([ROUTE_BIN[route]])
    const dir = runDir()
    const host = route === "claude" ? "codex" : "claude"
    const result = run([host, route, payload(), dir], dir, sb.env)
    expect(result.files.some((file) => file.startsWith("pov-"))).toBe(true)
    const sent = readFileSync(`${sb.logs.prompt}.1`, "utf8")
    const rule = "never request escalated or out-of-sandbox permissions"
    if (route === "codex") {
      expect(sent).toContain(rule)
      expect(sent).toContain("name the unrun check in reasoning")
      expect(sent).not.toContain("name the unrun check in residual_risks")
    } else {
      expect(sent).not.toContain(rule)
    }
  })

  test.each([["npm-release-age", "shared"], ["npm-release-age-adapter", "route"]])("%s reports the date cutoff after one policy-respecting refresh (%s)", (stream, scope) => {
    const sb = sandbox(["codex"], path.join(STREAMS, stream))
    const dir = runDir()
    const r = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(r.stderr).toContain(`transport unavailable (pre-egress, ${scope}): npm could not resolve ${ACPX_RANGE}`)
    expect(r.stderr).toContain("check min-release-age/before policy or wait for the cooldown")
    expect(r.stderr).not.toContain("stale cached")
    expect(r.stderr).toContain("npm policy unchanged")
    expect(r.files).toEqual([])
  })

  test("an npm resolve on stale cached metadata retries the same route once with fresh metadata", () => {
    const base = path.join(temp("pov-stale-"), "s")
    for (const ext of ["stderr", "exit"]) writeFileSync(`${base}.1.${ext}`, readFileSync(path.join(STREAMS, `stale-npm-metadata.${ext}`)))
    acpStream({ text: pov() }, `${base}.2`)
    const sb = sandbox(["codex"], base)
    const dir = runDir()
    const r = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(r.files).toContain("pov-codex.json")
    expect(envLog(sb)).toContain("npm_config_prefer_offline=false\nnpm_config_fetch_retries=0\nnpm_config_prefer_online=true\n")
    expect(r.stderr).not.toContain("transport unavailable")
  })

  test("stale-metadata text after the prompt was sent is not retried", () => {
    const sb = sandbox(["codex"], acpStream({ error: "No matching version found", stderr: readFileSync(path.join(STREAMS, "stale-npm-metadata.stderr"), "utf8"), exit: 1 }))
    const dir = runDir()
    const r = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(1)
    expect(envLog(sb)).toContain("npm_config_prefer_offline=true\n")
    expect(r.files).not.toContain("pov-codex.json")
  })

  test("an unknown model is a route pre-egress failure naming the available models", () => {
    const sb = sandbox(["claude"], path.join(STREAMS, "unknown-model"))
    const dir = runDir()
    const result = run(["codex", "claude", payload(), dir], dir, { ...sb.env, CROSS_MODEL_MODEL_OVERRIDE_TARGET: "claude", CROSS_MODEL_MODEL_OVERRIDE: "claude-opus-5-6" })
    expect(result.code).toBe(0)
    expect(result.stderr).toMatch(/transport unavailable \(pre-egress, route\): Cannot apply --model .*Available models: stub-model-a, stub-model-b/)
    expect(calls(sb)).toBe(1)
    expect(result.files).toEqual([])
  })
})

const ANTIGRAVITY_BINS = ["agy_acp_server.par", "localharness_external"]
function agyAcpStream(text: string, model = "gemini-4-neon", base = path.join(temp("pov-stream-"), "s")) {
  const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
  const sessionId = "stub-agy-session-1"
  writeFileSync(`${base}.stdout`, [
    rpc({ id: 0, method: "initialize", params: { protocolVersion: 1, clientInfo: { name: "acpx", version: ACPX_PIN } } }),
    rpc({ id: 0, result: { protocolVersion: 1, agentInfo: { name: "Antigravity ACP Server", version: "1.5.23" }, authMethods: [] } }),
    rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
    rpc({ id: 1, result: { sessionId, configOptions: [{ id: "model", type: "select", currentValue: model }] } }),
    rpc({ id: 2, method: "session/set_config_option", params: { sessionId, configId: "thought_level", value: "high" } }),
    rpc({ id: 2, result: { configOptions: [{ id: "model", type: "select", currentValue: model }] } }),
    rpc({ id: 3, method: "session/prompt", params: { sessionId, prompt: [{ type: "text", text: "Review the subject." }] } }),
    rpc({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Checking." } } } }),
    rpc({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text } } } }),
    rpc({ id: 3, result: { stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } } }),
  ].join("\n") + "\n")
  writeFileSync(`${base}.exit`, "0\n")
  return base
}
// What acpx@0.19.4 prints when --model names a model the session did not
// advertise: the session opens, then the run ends before any prompt is sent.
function unadvertisedStream(model: string, available: string, base: string) {
  const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
  writeFileSync(`${base}.stdout`, [
    rpc({ id: 0, method: "initialize", params: { protocolVersion: 1 } }),
    rpc({ id: 0, result: { protocolVersion: 1, authMethods: [] } }),
    rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
    rpc({ id: 1, result: { sessionId: "stub-session-1" } }),
    rpc({ id: null, error: { code: -32603, message: `Cannot apply --model "${model}": the ACP agent did not advertise that model. Available models: ${available}.`, data: { acpxCode: "RUNTIME" } } }),
  ].join("\n") + "\n")
  writeFileSync(`${base}.exit`, "1\n")
  return base
}
// The stub overwrites its argv log per call; this wrapper keeps each call's --model.
function logModelsPerCall(sb: Sandbox) {
  const log = path.join(path.dirname(sb.bin), "npx-models.log")
  replaceTool(sb.bin, "npx", `#!/bin/sh\nprev=""\nfor a in "$@"; do [ "$prev" = "--model" ] && printf '%s\\n' "$a" >> "${log}"; prev="$a"; done\nexec "${STUB_NPX}" "$@"\n`)
  return () => existsSync(log) ? readFileSync(log, "utf8").split("\n").slice(0, -1) : []
}

// What acpx@0.22.0 prints when codex-acp refuses a session option the account's
// model does not list: the option request fails before any prompt is sent.
function configRejectedStream(configId: string, value: string, base: string) {
  const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
  const sessionId = "stub-session-1"
  writeFileSync(`${base}.stdout`, [
    rpc({ id: 0, method: "initialize", params: { protocolVersion: 1 } }),
    rpc({ id: 0, result: { protocolVersion: 1, authMethods: [] } }),
    rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
    rpc({ id: 1, result: { sessionId } }),
    rpc({ id: 2, method: "session/set_config_option", params: { sessionId, configId, value } }),
    rpc({ id: 2, error: { code: -32602, message: "Invalid params" } }),
  ].join("\n") + "\n")
  writeFileSync(`${base}.exit`, "1\n")
}

describe("ce-pov codex account catalog (#2074)", () => {
  test("a refused reasoning_effort retries once without it and publishes", () => {
    const base = path.join(temp("pov-stream-"), "s")
    configRejectedStream("reasoning_effort", "high", `${base}.1`)
    acpStream({ text: pov() }, `${base}.2`)
    const sb = sandbox(["codex"], base)
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(result.stderr).toContain("refused reasoning_effort=high")
    expect(argv(sb)).toContain("mode=read-only")
    expect(argv(sb).some((a) => a.startsWith("reasoning_effort="))).toBe(false)
    expect(published(dir, "codex").model_requested).toBe("gpt-6.1-sol")
  })

  test("a second refusal is not retried and names the refused option", () => {
    const base = path.join(temp("pov-stream-"), "s")
    configRejectedStream("reasoning_effort", "high", `${base}.1`)
    configRejectedStream("mode", "read-only", `${base}.2`)
    const sb = sandbox(["codex"], base)
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(result.stderr).toMatch(/transport unavailable \(pre-egress, route\): Invalid params \(the adapter refused mode=read-only\)/)
    expect(result.files.filter((f) => f.endsWith(".json"))).toEqual([])
  })
})

describe("ce-pov antigravity route", () => {
  test("--emit-adapter antigravity requests Argon read-only at thought_level=high with a private GEMINI_HOME (and thinking_level for legacy runtime)", () => {
    const command = emit("antigravity", sandbox(["agy"]).env)
    expect(command).toContain(`npx -y --package ${ACPX_RANGE} -- env -u npm_config_package acpx --cwd`)
    expect(command).toStartWith("env -u GEMINI_API_KEY -u GOOGLE_API_KEY")
    expect(command).toContain("GEMINI_HOME=<gemini-home>")
    expect(command).toContain("--approve-reads --non-interactive-permissions deny --model gemini-4-argon --agent <agy-acp-wrapper> exec --config-option mode=default --config-option thought_level=high")
    expect(command).not.toContain("ANTIGRAVITY_HARNESS_PATH=")
    const emptyPathCmd = emit("antigravity", sandbox([]).env)
    expect(emptyPathCmd).toContain("--approve-reads --non-interactive-permissions deny --model gemini-4-argon --agent <agy-acp-wrapper> exec --config-option mode=default --config-option thought_level=high")
    expect(emptyPathCmd).not.toContain("ANTIGRAVITY_HARNESS_PATH=")
    const legacyCmd = emit("antigravity", sandbox(ANTIGRAVITY_BINS).env)
    expect(legacyCmd).toContain("ANTIGRAVITY_HARNESS_PATH=")
    expect(legacyCmd).toContain("--approve-reads --non-interactive-permissions deny --model gemini-4-argon antigravity exec --config-option mode=default --config-option thinking_level=high")
  })

  test("Argon unoffered falls back to Flash, and the non-final retry reuses Flash without another Argon attempt", () => {
    const base = path.join(temp("pov-stream-"), "s")
    unadvertisedStream("gemini-4-argon", "gemini-3.8-flash", `${base}.1`)
    acpStream({ text: pov({ position: "pending: reading the tree", final: false }) }, `${base}.2`)
    acpStream({ text: pov() }, `${base}.3`)
    const sb = sandbox(ANTIGRAVITY_BINS, base)
    const models = logModelsPerCall(sb)
    const dir = runDir()
    const result = run(["claude", "antigravity", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(3)
    expect(models()).toEqual(["gemini-4-argon", "gemini-3.8-flash", "gemini-3.8-flash"])
    expect(result.stderr).toContain("Antigravity does not offer gemini-4-argon on this account; falling back to gemini-3.8-flash")
    expect(readFileSync(`${sb.logs.prompt}.3`, "utf8")).toContain("This response is the final one")
    expect(published(dir, "antigravity").model_requested).toBe("gemini-3.8-flash")
  })

  test("a final POV is published with family gemini, an unverified served model, and independence from a Claude host", () => {
    const sb = sandbox(ANTIGRAVITY_BINS, acpStream({ text: pov() }))
    const dir = runDir()
    run(["claude", "antigravity", payload(), dir], dir, sb.env)
    const out = published(dir, "antigravity")
    expect(out.final).toBe(true)
    expect(out.cross_model_harness).toBe("antigravity")
    expect(out.serving_family).toBe("gemini")
    expect(out.model_requested).toBe("gemini-4-argon")
    expect(out.model_actual).toBe("unverified")
    expect(out.independence_verified).toBe(true)
  })

  test("a Gemini host and an Antigravity-harness host both skip the route before acpx", () => {
    for (const [host, harness] of [["gemini", "unknown"], ["claude", "antigravity"]]) {
      const sb = sandbox(ANTIGRAVITY_BINS)
      const dir = runDir()
      const result = run([host, "antigravity", payload(), dir], dir, { ...sb.env, CROSS_MODEL_HOST_HARNESS: harness })
      expect(result.stderr).toContain("skipping before egress")
      expect(calls(sb)).toBe(0)
      expect(result.files).toEqual([])
    }
    // A Gemini host is a valid attestation for every other target.
    const sb = sandbox(["claude"])
    const dir = runDir()
    run(["gemini", "claude", payload(), dir], dir, sb.env)
    expect(published(dir, "claude").independence_verified).toBe(true)
  })

  test("a runtime waiting for sign-in is reaped before any prompt with a sign-in remedy", () => {
    const base = path.join(temp("pov-stream-"), "s")
    const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
    writeFileSync(`${base}.stdout`, [
      rpc({ id: 0, method: "initialize", params: { protocolVersion: 1 } }),
      rpc({ id: 0, result: { protocolVersion: 1, authMethods: [{ id: "oauth-personal" }] } }),
      rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
    ].join("\n") + "\n")
    writeFileSync(`${base}.sleep`, "30\n")
    const sb = sandbox(ANTIGRAVITY_BINS, base)
    const dir = runDir()
    const result = run(["claude", "antigravity", payload(), dir], dir, { ...sb.env, CROSS_MODEL_SESSION_START_SECS: "1" })
    expect(result.stderr).toContain("transport unavailable (pre-egress, route): Antigravity is waiting for a Google sign-in")
    expect(calls(sb)).toBe(1)
    expect(result.files).toEqual([])
  })

  test("a pinned non-Gemini model skips before acpx", () => {
    const sb = sandbox(ANTIGRAVITY_BINS)
    const dir = runDir()
    const result = run(["claude", "antigravity", payload(), dir], dir, {
      ...sb.env,
      CROSS_MODEL_MODEL_OVERRIDE_TARGET: "antigravity",
      CROSS_MODEL_MODEL_OVERRIDE: "claude-sonnet-4-6",
    })
    expect(result.stderr).toContain("not compatible with route 'antigravity'")
    expect(calls(sb)).toBe(0)
  })

  test("the egress allowlist sanctions the route only by the literal antigravity token", () => {
    for (const [allow, allowed] of [["antigravity", true], ["gemini", false]] as const) {
      const sb = sandbox(ANTIGRAVITY_BINS)
      const dir = runDir()
      const result = run(["claude", "antigravity", payload(), dir], dir, { ...sb.env, CROSS_MODEL_PEERS: allow })
      expect(result.files.includes("pov-antigravity.json")).toBe(allowed)
      expect(calls(sb)).toBe(allowed ? 1 : 0)
    }
  })

  test("native agy falls back once to gemini-4-neon when Flash is absent and verifies model_actual", () => {
    const base = path.join(temp("pov-stream-"), "s")
    unadvertisedStream("gemini-4-argon", "gemini-4-neon, gemini-4-carbon", `${base}.1`)
    agyAcpStream(pov(), "gemini-4-neon", `${base}.2`)
    const sb = sandbox(["agy"], base)
    const dir = runDir()
    const result = run(["claude", "antigravity", payload(), dir], dir, sb.env)
    expect(calls(sb)).toBe(2)
    expect(result.stderr).toContain("falling back to gemini-4-neon")
    expect(argv(sb)).toContain("thought_level=high")
    const out = published(dir, "antigravity")
    expect(out.model_requested).toBe("gemini-4-neon")
    expect(out.model_actual).toBe("gemini-4-neon")
    expect(out.independence_verified).toBe(true)
  })
})

describe("ce-pov pi route", () => {
  test("--emit-adapter pi launches the private Pi wrapper with no model or effort request", () => {
    const command = emit("pi")
    expect(command).toContain("PI_ACP_PI_COMMAND=<pi-wrapper>")
    expect(command).not.toContain("--model")
    expect(command).toEndWith("pi exec --file <prompt-file>")
  })

  test("a pi peer reads through a wrapper that ignores project Pi files, allows only read tools, and is never independent", () => {
    const sb = sandbox(["pi"])
    const dir = runDir()
    const result = run(["claude", "pi", payload(), dir], dir, { ...sb.env, CROSS_MODEL_HOST_HARNESS: "claude" })
    expect(result.files).toContain("pov-pi.json")
    expect(envLog(sb)).toContain(`exec ${path.join(sb.bin, "pi")} --no-approve --tools read\\,grep\\,find\\,ls --no-mcp "$@"`)
    const out = published(dir, "pi")
    expect(out.serving_family).toBe("unknown")
    expect(out.independence_verified).toBe(false)
  })

  test("a pi pin must be provider/model, and a pi host skips its own harness before egress", () => {
    let sb = sandbox(["pi"])
    let dir = runDir()
    let result = run(["claude", "pi", payload(), dir], dir, { ...sb.env, CROSS_MODEL_MODEL_OVERRIDE_TARGET: "pi", CROSS_MODEL_MODEL_OVERRIDE: "gpt-6" })
    expect(result.stderr).toContain("not compatible with route 'pi'")
    expect(calls(sb)).toBe(0)

    sb = sandbox(["pi"])
    dir = runDir()
    result = run(["claude", "pi", payload(), dir], dir, { ...sb.env, CROSS_MODEL_MODEL_OVERRIDE_TARGET: "pi", CROSS_MODEL_MODEL_OVERRIDE: "openai/gpt-6" })
    expect(published(dir, "pi").model_requested).toBe("openai/gpt-6")

    sb = sandbox(["pi"])
    dir = runDir()
    result = run(["unknown", "pi", payload(), dir], dir, { ...sb.env, CROSS_MODEL_HOST_HARNESS: "pi" })
    expect(result.stderr).toContain("fixed route 'pi' is the host's own Pi harness; skipping before egress")
    expect(calls(sb)).toBe(0)
    expect(result.files).toEqual([])
  })
})

describe("ce-pov fixed route and egress allowlist", () => {
  test("missing opencode CLI skips the fixed opencode route before egress", () => {
    const sb = sandbox([])
    const dir = runDir()
    const result = run(["codex", "opencode", payload(), dir], dir, sb.env)
    expect(result.stderr).toContain("transport unavailable (pre-egress, route): the agent CLI for route 'opencode' is not installed")
    expect(calls(sb)).toBe(0)
  })

  test("an app-bundled codex CLI off PATH satisfies the fixed codex route (issue #1272)", () => {
    const sb = sandbox([])
    const bundle = path.join(temp("pov-bundle-"), "Codex.app", "Contents", "Resources")
    mkdirSync(bundle, { recursive: true })
    writeFileSync(path.join(bundle, "codex"), "#!/bin/sh\nexit 0\n")
    chmodSync(path.join(bundle, "codex"), 0o755)
    const dir = runDir()
    const result = run(["claude", "codex", payload(), dir], dir, { ...sb.env, CROSS_MODEL_CODEX_APP_DIRS: bundle })
    expect(result.stderr).not.toContain("not installed")
    expect(calls(sb)).toBe(1)
    expect(envLog(sb)).toContain(`CODEX_PATH=${path.join(bundle, "codex")}\n`)
    expect(result.files).toContain("pov-codex.json")
  })

  test("a failed grok-cli route makes one acpx call on its own agent and never hops to Cursor", () => {
    const sb = sandbox(["grok", "cursor-agent"], path.join(STREAMS, "prompt-error"))
    const dir = runDir()
    const result = run(["codex", "grok-cli", payload(), dir], dir, sb.env)
    expect(result.files).not.toContain("pov-grok.json")
    expect(calls(sb)).toBe(1)
    expect(argv(sb)).toContain("grok-build")
    expect(argv(sb)).not.toContain("cursor")
  })

  test("grok-only egress allowlist does not sanction the grok-cursor route", () => {
    const sb = sandbox(["grok", "cursor-agent"])
    const dir = runDir()
    const result = run(["codex", "grok-cursor", payload(), dir], dir, {
      ...sb.env,
      CROSS_MODEL_PEERS: "grok",
    })
    expect(result.code).toBe(0)
    expect(calls(sb)).toBe(0)
    expect(result.files).not.toContain("pov-grok.json")
  })

  test.each([
    ["cursor", "cursor", true],
    ["cursor", "composer", false],
    ["composer", "composer", true],
    ["composer", "cursor", false],
    ["grok-cli", "grok", true],
    ["grok-cursor", "grok,cursor", true],
    ["grok-cursor", "grok,composer", true],
    ["grok-cursor", "grok", false],
  ])("route %s with allowlist %s allowed=%p", (route, allow, allowed) => {
    const sb = sandbox([ROUTE_BIN[route]])
    const dir = runDir()
    const result = run(["codex", route, payload(), dir], dir, { ...sb.env, CROSS_MODEL_PEERS: allow })
    const target = route.startsWith("grok") ? "grok" : route
    expect(result.files.includes(`pov-${target}.json`)).toBe(allowed)
    expect(calls(sb)).toBe(allowed ? 1 : 0)
  })

  test("caller-narrowed read root is used while private scratch is cleaned", () => {
    const repoRoot = temp("pov-repo-root-")
    const readRoot = path.join(repoRoot, "src")
    mkdirSync(readRoot)
    const scratchParent = temp("pov-scratch-parent-")
    const sb = sandbox(["cursor-agent"])
    const dir = runDir()
    const result = run(["codex", "cursor", payload(), dir], dir, {
      ...sb.env,
      CROSS_MODEL_REPO_ROOT: repoRoot,
      CROSS_MODEL_READ_ROOT: readRoot,
      CROSS_MODEL_INCLUDE_PATHS: "src/**,README.md",
      CROSS_MODEL_EXCLUDE_PATHS: ".env*,secrets/**",
      CROSS_MODEL_SCRATCH_PARENT: scratchParent,
    })
    expect(result.files).toContain("pov-cursor.json")
    const args = argv(sb)
    expect(args[args.indexOf("--cwd") + 1]).toBe(realpathSync(readRoot))
    const prompt = readFileSync(`${sb.logs.prompt}.1`, "utf8")
    expect(prompt).toContain(`root: ${realpathSync(readRoot)}\nincludes: src/**,README.md\nexcludes: .env*,secrets/**`)
    expect(readdirSync(scratchParent)).toEqual([])
  })

  test("read and run roots cannot escape or mutate the declared repository boundary", () => {
    const repoRoot = temp("pov-boundary-repo-")
    const outsideRead = temp("pov-boundary-read-")
    const outsideRun = runDir()
    const sb = sandbox(["cursor-agent"])
    const outside = run(["codex", "cursor", payload(), outsideRun], outsideRun, {
      ...sb.env,
      CROSS_MODEL_REPO_ROOT: repoRoot,
      CROSS_MODEL_READ_ROOT: outsideRead,
    })
    expect(outside.files).not.toContain("pov-cursor.json")
    expect(outside.stderr).toContain("outside repository root")

    const insideRun = path.join(repoRoot, "peer-results")
    const inside = run(["codex", "cursor", payload(), insideRun], insideRun, {
      ...sb.env,
      CROSS_MODEL_REPO_ROOT: repoRoot,
      CROSS_MODEL_READ_ROOT: repoRoot,
    })
    expect(existsSync(insideRun)).toBe(false)
    expect(inside.stderr).toContain("run-dir must be outside the repository")
    expect(calls(sb)).toBe(0)
  })

  test.each(["SIGTERM", "SIGINT"] as const)("%s cleans private peer scratch, heartbeat, and the acpx process group", async (signal) => {
    const scratchParent = temp("pov-signal-scratch-")
    const sb = sandbox(["cursor-agent"], acpStream({ text: "working", stopReason: null, sleep: 30 }))
    const dir = runDir()
    const child = spawn("bash", [SCRIPT, "codex", "cursor", payload(), dir], {
      env: { ...sb.env, CROSS_MODEL_SCRATCH_PARENT: scratchParent },
      stdio: "ignore",
    })
    const deadline = Date.now() + 5_000
    while ((!existsSync(sb.logs.pids) || readdirSync(scratchParent).length === 0) && Date.now() < deadline) {
      await Bun.sleep(25)
    }
    expect(existsSync(sb.logs.pids)).toBe(true)
    expect(readdirSync(scratchParent).length).toBe(1)
    const workerPid = child.pid
    expect(workerPid).toBeDefined()
    const childPids = spawnSync("pgrep", ["-P", String(workerPid)], { encoding: "utf8" })
      .stdout.split(/\s+/).filter(Boolean).map(Number)
    expect(childPids.length).toBeGreaterThanOrEqual(2)
    const stubPids = readFileSync(sb.logs.pids, "utf8").trim().split("\n").map(Number)
    child.kill(signal)
    await new Promise<void>((resolve) => child.once("exit", () => resolve()))
    expect(readdirSync(scratchParent)).toEqual([])
    expect(await survivors([...childPids, ...stubPids])).toEqual([])
  })

  test("peer brief restricts external queries to public subject terms", () => {
    const persona = readFileSync(path.join(__dirname, "../../skills/ce-pov/references/agents/pov-peer.md"), "utf8")
    expect(persona).toContain("public subject-level terms")
    expect(persona).toContain("Never place repository-derived")
  })
})


describe("Claude peer falls back from Opus 5.6 to Opus 5.5", () => {
  const claudeRun = (base: string, env: Record<string, string> = {}) => {
    const sb = sandbox(["claude"], base)
    const dir = runDir()
    const r = run(["codex", "claude", payload(), dir], dir, { ...sb.env, ...env })
    return { sb, dir, r }
  }

  test("a CLI that does not offer claude-opus-5-6 retries once on claude-opus-5-5 before any prompt", () => {
    const base = path.join(temp("pov-stream-"), "s")
    unadvertisedStream("claude-opus-5-6", "claude-opus-5-5, claude-sonnet-5-5", `${base}.1`)
    acpStream({ text: pov() }, `${base}.2`)
    const { sb, dir, r } = claudeRun(base)
    expect(calls(sb)).toBe(2)
    expect(r.stderr).toContain("Claude does not offer claude-opus-5-6 on this account; falling back to claude-opus-5-5")
    expect(argv(sb).join(" ")).toContain("--model claude-opus-5-5")
    expect(published(dir, "claude").model_requested).toBe("claude-opus-5-5")
  })

  test("a configured claude model stays exact", () => {
    const base = path.join(temp("pov-stream-"), "s")
    unadvertisedStream("claude-opus-5-6", "claude-opus-5-5", `${base}.1`)
    const { sb, r } = claudeRun(base, { CROSS_MODEL_MODEL_OVERRIDE_TARGET: "claude", CROSS_MODEL_MODEL_OVERRIDE: "claude-opus-5-6" })
    expect(calls(sb)).toBe(1)
    expect(r.stderr).not.toContain("falling back")
  })
})
