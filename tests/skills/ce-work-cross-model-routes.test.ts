import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { ACPX_RANGE } from "../helpers/acpx-pin"
import { alive, survivors } from "../helpers/process"
import {
  acpNpxBin, acpStream as acpStreamAt, COMPLETED_RESULT as COMPLETED, signInWaitStream, type StreamSpec, unadvertisedStream,
} from "./helpers/ce-work-acp-stub"

setDefaultTimeout(20_000)

// cross-model-work.sh honors CROSS_MODEL_EFFORT_OVERRIDE; make a clean
// environment the suite-wide default so an ambient export cannot leak into
// baseline assertions. Tests that exercise the override set it explicitly.
delete process.env.CROSS_MODEL_EFFORT_OVERRIDE

const SCRIPT = path.join(process.cwd(), "skills/ce-work/scripts/cross-model-work.sh")
const CONTROLLER = path.join(process.cwd(), "skills/ce-work/scripts/unit-workspace.py")
const SCHEMA = path.join(process.cwd(), "skills/ce-work/references/implementation-result-schema.json")
const STREAMS = path.join(process.cwd(), "tests/fixtures/acpx-streams")
type PreparedUnit = { authorization_path: string; workspace: string; packet_path: string; result_dir: string }
const ROUTES = ["codex", "claude", "grok-cli", "cursor", "composer", "grok-cursor", "opencode", "antigravity", "pi"] as const
type Route = typeof ROUTES[number] | "cursor-model"
const GROK_CURSOR_PRESET = "grok-4.7[context=256k,reasoning_effort=high,fast=true]"
const COMPOSER_PRESET = "composer-2.5[fast=true]"
const CURSOR_MODEL = "gemini-4-neon"
const CURSOR_TARGET = "cursor-gemini-4-neon"
const ROUTE_CONTRACTS = {
  codex: { target: "codex", intermediaries: [] },
  claude: { target: "claude", intermediaries: [] },
  "grok-cli": { target: "grok", intermediaries: [] },
  cursor: { target: "cursor", intermediaries: [] },
  "cursor-model": { target: CURSOR_TARGET, intermediaries: ["cursor"] },
  composer: { target: "composer", intermediaries: ["cursor"] },
  "grok-cursor": { target: "grok", intermediaries: ["cursor"] },
  opencode: { target: "opencode", intermediaries: [] },
  antigravity: { target: "antigravity", intermediaries: [] },
  pi: { target: "pi", intermediaries: [] },
} as const
const roots: string[] = []
const templateRoots: string[] = []
let seedCanonical: string | null = null

function temp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  roots.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of [...roots, ...templateRoots]) rmSync(dir, { recursive: true, force: true })
})

function seedCanonicalRepo(): string {
  if (seedCanonical) return seedCanonical
  const root = mkdtempSync(path.join(tmpdir(), "ce-work-route-template-"))
  templateRoots.push(root)
  const canonical = path.join(root, "canonical")
  mkdirSync(canonical)
  mkdirSync(path.join(canonical, "docs", "plans"), { recursive: true })
  writeFileSync(path.join(canonical, "README.md"), "seed\n")
  writeFileSync(path.join(canonical, "docs", "plans", "plan.md"), "# Test plan\n")
  spawnSync("git", ["init", "-q", canonical])
  spawnSync("git", ["-C", canonical, "config", "user.email", "test@example.com"])
  spawnSync("git", ["-C", canonical, "config", "user.name", "Test"])
  spawnSync("git", ["-C", canonical, "add", "."])
  spawnSync("git", ["-C", canonical, "commit", "-qm", "seed"])
  seedCanonical = canonical
  return canonical
}

function fixture() {
  const root = temp("ce-work-route-")
  const canonical = path.join(root, "canonical")
  const packet = path.join(root, "packet.md")
  const capture = path.join(root, "capture")
  const runs = path.join(root, "runs")
  mkdirSync(root, { recursive: true })
  mkdirSync(capture)
  writeFileSync(packet, "Implement U3 only.\n")
  cpSync(seedCanonicalRepo(), canonical, { recursive: true })
  return {
    root,
    canonical,
    workspace: canonical,
    resultDir: path.join(root, "unprepared-result"),
    packet,
    packetSource: packet,
    capture,
    runs,
    prepared: null as null | PreparedUnit,
  }
}
type Fixture = ReturnType<typeof fixture>

function acpStream(spec: StreamSpec = {}) {
  return acpStreamAt(path.join(temp("ce-work-stream-"), "s"), spec)
}

function staleThenStream(second: (spec: StreamSpec) => string) {
  const base = path.join(temp("ce-work-stale-"), "s")
  for (const ext of ["stderr", "exit"]) writeFileSync(`${base}.1.${ext}`, readFileSync(path.join(STREAMS, `stale-npm-metadata.${ext}`)))
  const replay = second({})
  for (const ext of ["stdout", "stderr", "exit"]) {
    if (existsSync(`${replay}.${ext}`)) writeFileSync(`${base}.2.${ext}`, readFileSync(`${replay}.${ext}`))
  }
  return base
}

function stubBin(f: Fixture, stream: string = acpStream(), hook = "") {
  return acpNpxBin(temp("ce-work-bin-"), f.capture, stream, hook)
}

function withBin(bin: string, extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...cleanEnv(), PATH: `${bin}:${process.env.PATH}`, ...extra }
}

// A PATH of resolved real tools, for tests that hide a tool or replace HOME:
// version-manager shims re-resolve through PATH and HOME, which those tests change.
const REAL_TOOLS = [
  "bash", "sh", "env", "jq", "python3", "node", "git", "cat", "wc", "tr", "sort", "sed", "awk", "grep",
  "head", "tail", "mktemp", "chmod", "mkdir", "rm", "mv", "cp", "ln", "sleep", "kill", "ps", "dirname",
  "basename", "date", "printf", "id", "uname",
]
let realToolPaths: Array<[string, string]> | undefined
function resolvedRealTools(): Array<[string, string]> {
  if (realToolPaths) return realToolPaths
  realToolPaths = []
  for (const tool of REAL_TOOLS) {
    let actual = spawnSync("command", ["-v", tool], { encoding: "utf8", shell: "/bin/bash" }).stdout?.trim()
    const probe = tool === "python3" ? ["-c", "import sys; print(sys.executable)"] : tool === "node" ? ["-p", "process.execPath"] : null
    // A shim linked under another directory can resolve back to itself and spin.
    if (probe && actual) actual = spawnSync(actual, probe, { encoding: "utf8" }).stdout?.trim()
    if (probe && !actual) throw new Error(`cannot resolve the real ${tool} binary`)
    if (actual && existsSync(actual)) realToolPaths.push([tool, actual])
  }
  return realToolPaths
}
function isolatedPath(bin: string, excluded: string[] = []): string {
  const tools = temp("ce-work-tools-")
  for (const [tool, actual] of resolvedRealTools()) {
    if (excluded.includes(tool) || existsSync(path.join(bin, tool))) continue
    symlinkSync(actual, path.join(tools, tool))
  }
  return `${bin}:${tools}`
}

function run(
  route: Route,
  f: Fixture,
  env: NodeJS.ProcessEnv = process.env,
  expectedPacketDigest = createHash("sha256").update(readFileSync(f.packet)).digest("hex"),
  authorizationOverrides: Record<string, unknown> = {},
  forgedAuthorization = false,
  workerPrefix: string[] = [],
) {
  const contract = ROUTE_CONTRACTS[route]
  if (!f.prepared) {
    const runId = "route-run"
    const unitId = "U3"
    const attemptId = "attempt-1"
    const plan = path.join(f.canonical, "docs", "plans", "plan.md")
    const planDigest = createHash("sha256").update(readFileSync(plan)).digest("hex")
    const controllerEnv = { ...process.env, CE_WORK_RUNS_ROOT: f.runs }
    const invoke = (...args: string[]) => {
      const proc = spawnSync("python3", [CONTROLLER, ...args], { encoding: "utf8", env: controllerEnv })
      expect(proc.status).toBe(0)
      const lines = proc.stdout.trim().split("\n")
      return JSON.parse(lines[1])
    }
    invoke(
      "init", "--run-id", runId, "--repo", f.canonical, "--plan", plan, "--plan-digest", planDigest,
      "--binding-json", JSON.stringify({
        mode: "prefer", source: "test",
        target: forgedAuthorization ? contract.target : authorizationOverrides.target ?? contract.target,
        model: forgedAuthorization ? (route === "cursor-model" ? CURSOR_MODEL : null) : authorizationOverrides.model_requested ?? null,
      }),
      "--egress-json", JSON.stringify({
        sanction_source: "test", route, intermediaries: [...contract.intermediaries], exposed_material: [unitId], restrictions: [],
        ...(!forgedAuthorization && authorizationOverrides.effort_requested ? { effort: authorizationOverrides.effort_requested } : {}),
      }),
    )
    const base = spawnSync("git", ["-C", f.canonical, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim()
    const prepared: PreparedUnit = invoke(
      "prepare", "--run-id", runId, "--unit-id", unitId, "--attempt-id", attemptId,
      "--base", base, "--packet", f.packetSource, "--activity-posture", "incremental",
    )
    f.prepared = prepared
    f.workspace = prepared.workspace
    f.packet = prepared.packet_path
    f.resultDir = prepared.result_dir
  }
  let authorization = f.prepared.authorization_path
  if (forgedAuthorization) {
    const forged = { ...JSON.parse(readFileSync(authorization, "utf8")), ...authorizationOverrides }
    authorization = path.join(f.root, `authorization-forged-${Math.random().toString(16).slice(2)}.json`)
    writeFileSync(authorization, `${JSON.stringify(forged)}\n`, { mode: 0o600 })
    chmodSync(authorization, 0o600)
  }
  const jobId = `job-${Math.random().toString(16).slice(2)}`
  const jobDir = path.join(f.runs, "route-run", "jobs", jobId)
  mkdirSync(jobDir, { mode: 0o700 })
  chmodSync(jobDir, 0o700)
  const adapterArgv = [SCRIPT, authorization, f.workspace, f.packet, expectedPacketDigest, f.resultDir]
  writeFileSync(path.join(jobDir, "meta.json"), `${JSON.stringify({
    job_id: jobId,
    skill: "ce-work",
    run_id: "route-run",
    label: "U3",
    input_digest: expectedPacketDigest,
    worker_argv: [...workerPrefix, ...adapterArgv],
    result_path: path.join(f.resultDir, "implementation-result.json"),
  })}\n`, { mode: 0o600 })
  const proc = spawnSync(workerPrefix[0] ?? SCRIPT, workerPrefix.length ? [...workerPrefix.slice(1), ...adapterArgv] : adapterArgv.slice(1), {
    encoding: "utf8",
    env: { ...env, CE_WORK_RUNS_ROOT: f.runs, CE_PEER_JOB_ID: jobId },
  })
  const resultPath = path.join(f.resultDir, "implementation-result.json")
  return {
    code: proc.status ?? -1,
    stderr: proc.stderr ?? "",
    result: existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, "utf8")) : null,
  }
}

function emit(route: string, env: NodeJS.ProcessEnv = process.env) {
  return spawnSync("bash", [SCRIPT, "--emit-adapter", route], { encoding: "utf8", env })
}

// The script honors CROSS_MODEL_EFFORT_OVERRIDE, so default-posture assertions
// must not inherit an ambient override from the suite's own environment.
function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  delete env.CROSS_MODEL_EFFORT_OVERRIDE
  return env
}

let defaultEmitPath: string | undefined
function hermeticEmitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  defaultEmitPath ??= isolatedPath(stubBin(fixture()))
  return { ...cleanEnv(), PATH: defaultEmitPath, ...extra }
}

function captured(f: Fixture, name: string) {
  return readFileSync(path.join(f.capture, name), "utf8")
}

function argv(f: Fixture) {
  return captured(f, "argv").split("\n").slice(0, -1)
}

function flagValue(args: string[], flag: string) {
  const at = args.indexOf(flag)
  return at < 0 ? undefined : args[at + 1]
}

describe("ce-work fixed write routes", () => {
  // One emit per case: each is a subprocess, and a loop of them can outrun the file timeout.
  const ROUTE_ARGV: Record<string, { contains: string[]; model?: string }> = {
    codex: { contains: ["codex exec --config-option mode=agent --config-option reasoning_effort=high"] },
    claude: {
      contains: [
        "CLAUDE_CODE_EXECUTABLE=<claude-safe-mode-wrapper>",
        "claude exec --config-option mode=default --config-option effort=high",
      ],
    },
    "grok-cli": { contains: ["grok-build exec --config-option reasoning_effort=xhigh"] },
    cursor: { contains: ["cursor exec --config-option mode=agent"] },
    composer: { contains: ["cursor exec --config-option mode=agent"], model: COMPOSER_PRESET },
    "grok-cursor": { contains: ["cursor exec --config-option mode=agent"], model: GROK_CURSOR_PRESET },
    opencode: { contains: [" acp exec --config-option mode=build"] },
    antigravity: {
      contains: ["GEMINI_HOME=<gemini-home>", "--agent <agy-acp-wrapper> exec --config-option mode=accept-edits --config-option thought_level=high"],
      model: "gemini-4-argon",
    },
    pi: { contains: ["PI_ACP_PI_COMMAND=<pi-wrapper>", "pi exec --file <prompt-file>"] },
  }

  test.each([...ROUTES])("%s uses its supported acpx range with every permission approved in the workspace", (route) => {
    const out = emit(route, hermeticEmitEnv())
    expect(out.status).toBe(0)
    expect(out.stdout).toContain(`npx -y --package ${ACPX_RANGE} -- env -u npm_config_package acpx --cwd <workspace> --format json --mcp-config <mcp-config>`)
    expect(out.stdout).toContain("--approve-all")
    expect(out.stdout).toContain("--file <prompt-file>")
    const expected = ROUTE_ARGV[route]
    for (const fragment of expected.contains) expect(out.stdout).toContain(fragment)
    if (expected.model) expect(out.stdout).toContain(`--model ${expected.model}`)
    else expect(out.stdout).not.toContain("--model")
  })

  test.each([
    ["codex", "xhigh", "reasoning_effort=xhigh"],
    ["codex", "ultra", "reasoning_effort=ultra"],
    ["claude", "low", "effort=low"],
    ["claude", "max", "effort=max"],
    ["grok-cli", "medium", "reasoning_effort=medium"],
    ["antigravity", "low", "thought_level=low"],
    ["opencode", "max", "mode=build --config-option effort=max"],
    ["opencode", "none", "mode=build --config-option effort=none"],
  ])("CROSS_MODEL_EFFORT_OVERRIDE retunes %s to %s", (route, value, option) => {
    expect(emit(route, hermeticEmitEnv({ CROSS_MODEL_EFFORT_OVERRIDE: value })).stdout).toContain(option)
  })

  // Cursor fixes effort in its model preset.
  test.each([
    ["codex", "minimal"],
    ["codex", "none"],
    ["claude", "minimal"],
    ["grok-cli", "max"],
    ["cursor", "high"],
    ["composer", "high"],
    ["grok-cursor", "high"],
    ["opencode", "minimal"],
    ["antigravity", "xhigh"],
    ["pi", "high"],
  ])("CROSS_MODEL_EFFORT_OVERRIDE rejects %s at %s, failing closed before dispatch", (route, value) => {
    const proc = emit(route, hermeticEmitEnv({ CROSS_MODEL_EFFORT_OVERRIDE: value }))
    expect(proc.status).toBe(2)
    expect(proc.stderr).toContain(`effort override '${value}' not compatible with route '${route}'`)
  })

  test.each([...ROUTES])("%s receives one workspace and bounded packet", (route) => {
    const f = fixture()
    const bin = stubBin(f)
    const result = run(route, f, withBin(bin))
    expect(result.code).toBe(0)
    // npx starts from private scratch so the workspace's node_modules and .npmrc
    // cannot decide which acpx runs; the agent gets the workspace through --cwd.
    expect(captured(f, "pwd")).not.toBe(realpathSync(f.workspace))
    expect(path.basename(captured(f, "pwd"))).toStartWith("ce-work-adapter-")
    expect(flagValue(argv(f), "--cwd")).toBe(realpathSync(f.workspace))
    const prompt = captured(f, "prompt")
    expect(prompt).toContain("Implement U3 only.")
    expect(prompt).toContain("Leave the completed working tree uncommitted")
    expect(prompt).toContain("`git add`")
    expect(prompt).toContain("`git commit`")
    // Codex keeps its shell sandbox under ACP, so its packet keeps the host-owned probe rule.
    if (route === "codex") {
      expect(prompt).toContain("host-owned")
      expect(prompt).toContain("EPERM")
    } else {
      expect(prompt).not.toContain("Socket binds")
    }
    expect(captured(f, "argv")).not.toContain("Implement U3 only.")
    expect(captured(f, "env")).toContain("PYTHONDONTWRITEBYTECODE=1")
    expect(result.result.terminal_status).toBe("completed")
    expect(result.result.requested_route).toBe(route)
    expect(result.result.actual_route).toBe(route)
    expect(result.result.activity_posture).toBe("incremental")
    expect(result.result.restriction_posture).toBe("cooperative")
    expect(result.result.packet_digest).toBe(createHash("sha256").update(readFileSync(f.packet)).digest("hex"))
    expect(realpathSync(result.result.raw_log)).toBe(path.join(realpathSync(f.resultDir), "adapter.log"))
    expect(result.result.model_actual).toBe("unverified")
    expect(result.result.model_receipt_status).toBe("unverified")
  })

  test("cursor-model accepts a pin while cursor keeps Auto and Composer and Grok stay family-locked", () => {
    const override = (target: string, model: string, route = target) => emit(route, {
      ...cleanEnv(), CE_WORK_MODEL_OVERRIDE_TARGET: target, CE_WORK_MODEL_OVERRIDE: model,
    })
    const pinned = emit("cursor-model", {
      ...cleanEnv(), CROSS_MODEL_MODEL_OVERRIDE_TARGET: "cursor-model", CROSS_MODEL_MODEL_OVERRIDE: CURSOR_MODEL,
    })
    expect(pinned.status).toBe(0)
    expect(pinned.stdout).toContain(`--model ${CURSOR_MODEL} cursor exec`)
    expect(override("cursor", CURSOR_MODEL).status).toBe(2)
    expect(override("cursor", "auto").stdout).not.toContain("--model")

    for (const reserved of ["composer", COMPOSER_PRESET, "grok-4.6", "cursor-grok-4.6-high", GROK_CURSOR_PRESET]) {
      const rejected = override("cursor", reserved)
      expect(rejected.status).toBe(2)
      expect(rejected.stderr).toContain("not compatible")
    }
    expect(override("composer", "gpt-6.1-sol").status).toBe(2)
    expect(override("composer", "composer-next[fast=true]").stdout).toContain("--model composer-next[fast=true]")
    expect(override("grok", "grok-4.6[effort=high,fast=true]", "grok-cursor").stdout).toContain("--model grok-4.6[effort=high,fast=true]")
    expect(override("grok", "gpt-6[x=1]", "grok-cursor").status).toBe(2)
    expect(override("grok", "grok-4.7[x;y]", "grok-cursor").status).toBe(2)
  })

  test("the acpx child sees npm's locations but no npm or provider credential", () => {
    const f = fixture()
    const bin = stubBin(f)
    const cursorConfig = path.join(f.root, "cursor-config")
    const secrets = {
      NPM_TOKEN: "SENTINEL-npm-token",
      npm_config__authToken: "SENTINEL-npm-auth",
      OPENAI_API_KEY: "SENTINEL-openai",
    }
    const result = run("cursor", f, withBin(bin, {
      CURSOR_CONFIG_DIR: cursorConfig,
      npm_config_cache: path.join(f.root, "npm-cache"),
      npm_config_registry: "http://registry.invalid/",
      NPM_CONFIG_USERCONFIG: path.join(f.root, "npmrc"),
      npm_config_min_release_age: "60",
      NPM_CONFIG_BEFORE: "2026-08-01",
      ...secrets,
    }))

    expect(result.code).toBe(0)
    const childEnv = captured(f, "env")
    expect(childEnv).toContain(`npm_config_cache=${path.join(f.root, "npm-cache")}`)
    expect(childEnv).toContain("npm_config_registry=http://registry.invalid/")
    expect(childEnv).toContain(`NPM_CONFIG_USERCONFIG=${path.join(f.root, "npmrc")}`)
    expect(childEnv).toContain("npm_config_min_release_age=60")
    expect(childEnv).toContain("NPM_CONFIG_BEFORE=2026-08-01")
    expect(childEnv).toContain("npm_config_prefer_offline=true")
    expect(childEnv).toContain(`CURSOR_CONFIG_DIR=${cursorConfig}`)
    for (const [name, value] of Object.entries(secrets)) {
      expect(childEnv).not.toContain(`${name}=`)
      expect(childEnv).not.toContain(value)
    }
  })

  test("Claude launches through the --safe-mode wrapper with USER and without credential variables", () => {
    const f = fixture()
    const bin = stubBin(f)
    const user = "ce-work-keychain-user"
    const apiSecret = "SENTINEL-claude-api-secret"
    const oauthSecret = "SENTINEL-claude-oauth-secret"
    const result = run("claude", f, withBin(bin, {
      USER: user,
      ANTHROPIC_API_KEY: apiSecret,
      CLAUDE_CODE_OAUTH_TOKEN: oauthSecret,
    }))

    expect(result.code).toBe(0)
    const childEnv = captured(f, "env")
    expect(childEnv).toContain(`USER=${user}`)
    expect(childEnv).not.toContain(apiSecret)
    expect(childEnv).not.toContain(oauthSecret)
    const launch = captured(f, "launch-env")
    expect(launch).toContain("--safe-mode")
    expect(launch).toContain(path.join(bin, "claude"))
  })

  test("pi launches the real pi through a private wrapper that ignores project Pi files", () => {
    const f = fixture()
    const bin = stubBin(f)
    const result = run("pi", f, withBin(bin))
    expect(result.code).toBe(0)
    const launch = captured(f, "launch-env")
    expect(launch).toContain(`exec ${path.join(bin, "pi")} --no-approve "$@"`)
    expect(flagValue(argv(f), "--model")).toBeUndefined()
  })

  test("a pi model pin must be provider/model", () => {
    const pin = (model: string) => emit("pi", { ...cleanEnv(), CE_WORK_MODEL_OVERRIDE_TARGET: "pi", CE_WORK_MODEL_OVERRIDE: model })
    expect(pin("anthropic/claude-opus-5-5").stdout).toContain("--model anthropic/claude-opus-5-5 pi exec")
    expect(pin("claude-opus-5-5").status).toBe(2)
  })

  test("target-scoped model overrides do not make unrelated route probes unavailable", () => {
    const composerOverride = {
      ...cleanEnv(),
      CE_WORK_MODEL_OVERRIDE_TARGET: "composer",
      CE_WORK_MODEL_OVERRIDE: "composer-next[fast=true]",
    }

    const codex = emit("codex", composerOverride)
    expect(codex.status).toBe(0)
    expect(codex.stdout).not.toContain("--model")
    expect(emit("composer", composerOverride).stdout).toContain("--model composer-next[fast=true]")
  })

  test("malformed model override bindings remain unavailable", () => {
    for (const env of [
      { CE_WORK_MODEL_OVERRIDE: "composer-next-fast" },
      { CE_WORK_MODEL_OVERRIDE_TARGET: "composer" },
      { CE_WORK_MODEL_OVERRIDE_TARGET: "unknown", CE_WORK_MODEL_OVERRIDE: "composer-next-fast" },
    ]) {
      const rejected = emit("codex", { ...cleanEnv(), ...env })
      expect(rejected.status).toBe(2)
      expect(rejected.stderr).toContain("not compatible")
    }
  })

  test.each([
    ["cursor-model", CURSOR_MODEL],
    ["claude", "sonnet"],
    ["grok-cli", "grok-4.6"],
    ["grok-cursor", GROK_CURSOR_PRESET],
  ] as const)("production %s dispatch requests the authorized model %s", (route, model) => {
    const f = fixture()
    const bin = stubBin(f)
    const result = run(route, f, withBin(bin), undefined, { model_requested: model })
    expect(result.code).toBe(0)
    expect(flagValue(argv(f), "--model")).toBe(model)
    expect(result.result.model_requested).toBe(model)
  })

  test("Composer and Grok through Cursor default to Cursor's fast and high presets", () => {
    for (const [route, preset] of [["composer", COMPOSER_PRESET], ["grok-cursor", GROK_CURSOR_PRESET]] as const) {
      const f = fixture()
      const result = run(route, f, withBin(stubBin(f)))
      expect(result.code).toBe(0)
      expect(JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8")).model_requested).toBe(preset)
      expect(flagValue(argv(f), "--model")).toBe(preset)
      expect(result.result.model_requested).toBe(preset)
    }
  })

  test.each([
    [CURSOR_MODEL, CURSOR_TARGET],
    ["Gemini-4-Neon[context=300k,reasoning_effort=high]", CURSOR_TARGET],
    ["claude-opus-5-5", "cursor-claude-opus-5-5"],
    ["muse-spark-1.3", "cursor-muse-spark-1.3"],
  ])("shell, controller and worker authorization agree on the target for %s", (model, target) => {
    const emitted = spawnSync("bash", [SCRIPT, "--emit-target", "cursor-model", model], { encoding: "utf8" })
    expect(emitted.status).toBe(0)
    expect(emitted.stdout.trim()).toBe(target)

    const f = fixture()
    const result = run("cursor-model", f, withBin(stubBin(f)), undefined, { target, model_requested: model })
    const base = model.split("[")[0]
    expect(result.code, result.stderr).toBe(0)
    expect(JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8"))).toMatchObject({
      route: "cursor-model", target, model_requested: base,
    })
    expect(result.result).toMatchObject({ target, model_requested: base, intermediaries: ["cursor"] })
    expect(flagValue(argv(f), "--model")).toBe(base)
  })

  test.each(["Bad/Id", "COMPOSER-2.5", "cursor-grok-4.7", "auto-smart", "composer", "grok", "auto", "AUTO"])(
    "shell, controller and worker authorization refuse target derivation for %s", (model) => {
      const f = fixture()
      const emitted = spawnSync("bash", [SCRIPT, "--emit-target", "cursor-model", model], { encoding: "utf8" })
      expect(emitted.status).toBe(2)
      const plan = path.join(f.canonical, "docs", "plans", "plan.md")
      const init = spawnSync("python3", [
        CONTROLLER, "init", "--run-id", "invalid-cursor", "--repo", f.canonical, "--plan", plan,
        "--plan-digest", createHash("sha256").update(readFileSync(plan)).digest("hex"),
        "--binding-json", JSON.stringify({ mode: "prefer", target: CURSOR_TARGET, model, source: "test" }),
        "--egress-json", JSON.stringify({ route: "cursor-model", intermediaries: ["cursor"] }),
      ], { encoding: "utf8", env: { ...process.env, CE_WORK_RUNS_ROOT: f.runs } })
      expect(init.status).not.toBe(0)
      expect(`${init.stdout}${init.stderr}`).toContain("binding model is not compatible with the sanctioned fixed route")

      const forged = run("cursor-model", f, withBin(stubBin(f)), undefined, { model_requested: model }, true)
      expect(forged.code).toBe(2)
      expect(forged.stderr).toContain("authorization model is incompatible with the fixed route")
      expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
    },
  )

  test("a recorded Cursor workspace with an explicit legacy pin requires a re-run", () => {
    const f = fixture()
    const bin = stubBin(f)
    const dispatch = run("cursor", f, withBin(bin), undefined, { model_requested: CURSOR_MODEL }, true)
    expect(dispatch.code).toBe(2)
    expect(dispatch.stderr).toContain("re-run")
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)

    const manifestPath = path.join(f.runs, "route-run", "manifest.json")
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    manifest.binding.model = CURSOR_MODEL
    writeFileSync(manifestPath, JSON.stringify(manifest))
    const base = spawnSync("git", ["-C", f.canonical, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim()
    const unitId = JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8")).unit_id
    const prepared = spawnSync("python3", [
      CONTROLLER, "prepare", "--run-id", "route-run", "--unit-id", unitId, "--attempt-id", "attempt-1",
      "--base", base, "--packet", f.packetSource, "--activity-posture", "incremental",
    ], { encoding: "utf8", env: { ...process.env, CE_WORK_RUNS_ROOT: f.runs } })
    expect(prepared.status).not.toBe(0)
    expect(`${prepared.stdout}${prepared.stderr}`).toContain("re-run")
  })

  test("a pinned Cursor authorization cannot claim another model's target", () => {
    const f = fixture()
    const forged = run("cursor-model", f, withBin(stubBin(f)), undefined, { target: "cursor-claude-opus-5-5" }, true)
    expect(forged.code).toBe(2)
    expect(forged.stderr).toContain("authorization route identity or restriction posture is inconsistent")
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  // bun 1.4's spawnSync waits for every holder of the child's output pipe. The
  // activity poller's sleep must not outlive the route, or each caller waits it out.
  test("a finished route returns without waiting out the activity poll interval", () => {
    const f = fixture()
    const bin = stubBin(f, acpStream({ sleep: 1 }))
    const started = Date.now()
    const result = run("codex", f, withBin(bin, { CE_WORK_ACTIVITY_POLL_SECS: "120" }))
    expect(result.code).toBe(0)
    // Far under the 120s poll interval, with room for a loaded machine.
    expect(Date.now() - started).toBeLessThan(60_000)
  }, 180_000)

  test("production dispatch derives the model from controller authorization, not ambient overrides", () => {
    const f = fixture()
    const bin = stubBin(f)
    const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    const result = run(
      "composer",
      f,
      withBin(bin, { CE_WORK_MODEL_OVERRIDE_TARGET: "composer", CE_WORK_MODEL_OVERRIDE: "gpt-forged" }),
      digest,
      { model_requested: "composer-next[fast=true]" },
    )
    expect(result.code).toBe(0)
    expect(flagValue(argv(f), "--model")).toBe("composer-next[fast=true]")
    expect(captured(f, "argv")).not.toContain("gpt-forged")
    expect(result.result.model_requested).toBe("composer-next[fast=true]")
  })

  // One route per test: each run spawns the controller and adapter, and seven in one body can outlast the per-test timeout.
  test.each([
    ["codex", "reasoning_effort=high"],
    ["claude", "effort=high"],
    ["grok-cli", "reasoning_effort=xhigh"],
    ["cursor", null],
    ["composer", null],
    ["grok-cursor", null],
    ["opencode", null],
    ["antigravity", "thought_level=high"],
    ["pi", null],
  ] as const)("%s without an authorized effort keeps the 13-key schema and its default effort argv", (route, effort) => {
    const f = fixture()
    const result = run(route, f, withBin(stubBin(f)))
    expect(result.code).toBe(0)
    const authorization = JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8"))
    expect(Object.keys(authorization).sort()).toEqual([
      "activity_posture", "attempt_id", "harness", "intermediaries", "model_requested", "packet_digest",
      "restriction_posture", "restrictions", "route", "run_id", "schema_version", "target", "unit_id",
    ])
    const args = argv(f)
    if (effort) expect(args).toContain(effort)
    else expect(args.filter((arg) => /^(reasoning_)?effort=|^(thinking|thought)_level=/.test(arg))).toEqual([])
    expect(result.result.effort_requested).toBeNull()
  })

  test.each([
    ["codex", "xhigh", "reasoning_effort=xhigh"],
    ["claude", "max", "effort=max"],
    ["grok-cli", "low", "reasoning_effort=low"],
    ["antigravity", "low", "thought_level=low"],
    ["opencode", "high", "effort=high"],
  ] as const)("%s builds its effort option from the authorized effort %s", (route, effort, expected) => {
    const f = fixture()
    const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    const result = run(
      route, f, withBin(stubBin(f), { CROSS_MODEL_EFFORT_OVERRIDE: "medium" }), digest, { effort_requested: effort },
    )
    expect(result.code).toBe(0)
    expect(JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8")).effort_requested).toBe(effort)
    expect(argv(f)).toContain(expected)
    expect(captured(f, "argv")).not.toContain("medium")
    expect(result.result.effort_requested).toBe(effort)
    expect(result.result).not.toHaveProperty("effort_actual")
  })

  test.each([
    ["codex", "reasoning_effort=high"],
    ["cursor", "mode=agent"],
  ] as const)("a %s production start ignores an ambient effort override when no effort is authorized", (route, fragment) => {
    const f = fixture()
    const result = run(route, f, withBin(stubBin(f), { CROSS_MODEL_EFFORT_OVERRIDE: "xhigh" }))
    expect(result.code).toBe(0)
    expect(argv(f)).toContain(fragment)
    expect(captured(f, "argv")).not.toContain("xhigh")
    expect(result.result.effort_requested).toBeNull()
  })

  test.each([
    ["cursor", "high"],
    ["grok-cli", "max"],
    ["opencode", "minimal"],
    ["antigravity", "xhigh"],
  ] as const)("an authorized effort the %s route cannot honor publishes an unavailable receipt", (route, effort) => {
    const f = fixture()
    const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    const result = run(route, f, withBin(stubBin(f)), digest, { effort_requested: effort })
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain(`'${effort}' not compatible with route '${route}'`)
    expect(result.result.effort_requested).toBe(effort)
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  test.each([
    ["route mismatch", "codex", { route: "claude" }],
    ["Composer family mismatch", "composer", { model_requested: "gpt-6.1-sol" }],
    ["Composer preset on another family", "composer", { model_requested: "gpt-6.1-sol[fast=true]" }],
    ["Cursor Composer model", "cursor", { model_requested: COMPOSER_PRESET }],
    ["Cursor unqualified Grok model", "cursor", { model_requested: "grok-4.6" }],
    ["Cursor Grok route model", "cursor", { model_requested: "cursor-grok-4.6-high" }],
    ["legacy explicit Cursor model", "cursor", { model_requested: CURSOR_MODEL }],
    ["adapter-unsafe model token", "cursor", { model_requested: "model@beta" }],
    ["unsafe preset token", "grok-cursor", { model_requested: "grok-4.7[a b]" }],
    ["unknown extra key", "codex", { effort: "xhigh" }],
    ["extra key beside an effort", "codex", { effort_requested: "xhigh", effort_actual: "xhigh" }],
    ["non-token effort", "codex", { effort_requested: "x high" }],
    ["effort that starts with a dash", "codex", { effort_requested: "--model" }],
    ["empty effort", "codex", { effort_requested: "" }],
    ["enforced posture claim", "codex", { restriction_posture: "adapter-enforced" }],
  ] as const)("forged %s authorization is rejected before CLI invocation", (_name, route, overrides) => {
    const f = fixture()
    const bin = stubBin(f)
    const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    const result = run(route, f, withBin(bin), digest, overrides, true)
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("controller authorization rejected")
    expect(result.result).toBeNull()
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  test("controller handshake rejects hand-authored, cross-attempt, and cross-unit authorization", () => {
    for (const overrides of [
      {},
      { attempt_id: "attempt-2" },
      { unit_id: "U4" },
    ]) {
      const f = fixture()
      const bin = stubBin(f)
      const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
      const result = run("codex", f, withBin(bin), digest, overrides, true)
      expect(result.code).toBe(2)
      expect(result.stderr).toContain("controller dispatch authorization failed")
      expect(result.result).toBeNull()
      expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
    }
  })

  test("controller handshake rejects a shell-prefixed runner argv before CLI invocation", () => {
    const f = fixture()
    const bin = stubBin(f)
    const digest = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    const result = run("codex", f, withBin(bin), digest, {}, false, ["bash"])

    expect(result.code).toBe(2)
    expect(result.stderr).toContain("controller dispatch authorization failed")
    expect(result.result).toBeNull()
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  test("Grok through Cursor requires its controller-sanctioned intermediary", () => {
    const f = fixture()
    const bin = stubBin(f)
    const blocked = run(
      "grok-cursor",
      f,
      withBin(bin),
      createHash("sha256").update(readFileSync(f.packet)).digest("hex"),
      { intermediaries: [] },
      true,
    )
    expect(blocked.code).toBe(2)
    expect(blocked.stderr).toContain("authorization")
    expect(blocked.result).toBeNull()
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)

    const allowed = run("grok-cursor", f, withBin(bin))
    expect(allowed.code).toBe(0)
  })

  test("a quiet route reports no activity before byte growth", () => {
    const f = fixture()
    const bin = stubBin(f, acpStream(), "sleep 1.1; exit 7")
    const result = run("claude", f, withBin(bin, { CE_WORK_ACTIVITY_POLL_SECS: "1" }))
    expect(result.code).toBe(2)
    expect(result.stderr).not.toContain("output-updated")
  })

  test("raw route output is capped", () => {
    const f = fixture()
    const bin = stubBin(f, acpStream(), "printf '%02048d' 0; exit 0")
    const result = run("claude", f, withBin(bin, { CE_WORK_MAX_RAW_BYTES: "256" }))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain("exceeded 256 bytes")
    expect(statSync(path.join(f.resultDir, "adapter.log")).size).toBeLessThanOrEqual(256)
  })

  // npm launches acpx through `sh -c`; Ubuntu's dash does not exec the command, so
  // a TERM sent to the npx leader alone stops at the shell and leaves acpx and the
  // agent running. The route must be stopped as a whole process group.
  test("stopping a route at the raw-output cap stops its descendants too", async () => {
    const f = fixture()
    const pidFile = path.join(f.root, "grandchild.pid")
    const bin = stubBin(f, acpStream(), `sleep 30 & echo $! > '${pidFile}'; printf '%02048d' 0; wait; exit 0`)
    const result = run("claude", f, withBin(bin, { CE_WORK_MAX_RAW_BYTES: "256", CE_WORK_ACTIVITY_POLL_SECS: "1" }))
    expect(result.result.failure_reason).toContain("exceeded 256 bytes")
    const grandchild = Number(readFileSync(pidFile, "utf8").trim())
    expect(grandchild).toBeGreaterThan(0)
    expect(await survivors([grandchild])).toEqual([])
  })

  test("an app-bundled codex CLI off PATH satisfies the codex route (issue #1272)", () => {
    const f = fixture()
    const bin = stubBin(f)
    const bundle = path.join(temp("ce-work-bundle-"), "Codex.app", "Contents", "Resources")
    mkdirSync(bundle, { recursive: true })
    writeFileSync(path.join(bundle, "codex"), "#!/bin/sh\nexit 0\n")
    chmodSync(path.join(bundle, "codex"), 0o755)
    rmSync(path.join(bin, "codex"))
    const result = run("codex", f, { ...cleanEnv(), PATH: isolatedPath(bin), CROSS_MODEL_CODEX_APP_DIRS: bundle })
    expect(result.result.terminal_status).toBe("completed")
    expect(captured(f, "launch-env")).toContain(`CODEX_PATH=${path.join(bundle, "codex")}`)
  })

  test("the codex route disables the user's Codex plugins so the peer cannot pick up CE skills (issue #1788)", () => {
    const f = fixture()
    const bin = stubBin(f)
    const result = run("codex", f, { ...cleanEnv(), PATH: isolatedPath(bin) })
    expect(result.result.terminal_status).toBe("completed")
    expect(captured(f, "launch-env")).toContain('CODEX_CONFIG={"features":{"plugins":false}}\n')
  })

  test.each([...ROUTES])("%s is unavailable when enforceable confinement is required", (route) => {
    const f = fixture()
    const bin = stubBin(f)
    const result = run(route, f, withBin(bin, { CE_WORK_REQUIRE_ENFORCED_CONFINEMENT: "1" }))
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain("cooperative")
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })
})

describe("ce-work acpx outcomes", () => {
  test("an end_turn after acpx exit 5 (a denied permission) is read as a finished turn", () => {
    const f = fixture()
    const result = run("codex", f, withBin(stubBin(f, path.join(STREAMS, "permission-denied-end-turn"))))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.failure_reason).toContain("schema")

    const g = fixture()
    const ok = run("codex", g, withBin(stubBin(g, acpStream({ exit: 5 }))))
    expect(ok.code).toBe(0)
    expect(ok.result.terminal_status).toBe("completed")
  })

  test("a model the provider rejects in reply text is named in the failure reason with the advertised models", () => {
    const f = fixture()
    const result = run("codex", f, withBin(stubBin(f, path.join(STREAMS, "model-rejected-end-turn"))))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.failure_reason).toContain("The 'gpt-6-luna' model is not supported when using Codex with a ChatGPT account.")
    expect(result.result.failure_reason).toContain("advertised models: gpt-6.1-sol, gpt-6-sol, gpt-6-luna, gpt-5.6-sol")
  })

  test("a cancelled turn after a refused permission names that refusal", () => {
    const f = fixture()
    const result = run("codex", f, withBin(stubBin(f, acpStream({ stopReason: "cancelled", exit: 5, text: "partial" }))))
    expect(result.code).toBe(1)
    expect(result.result.failure_reason).toContain("permission request cancelled the turn")
    expect(result.result.failure_reason).not.toContain("stopReason=cancelled")
  })

  test.each([
    ["cancelled", acpStream({ stopReason: "cancelled" }), "ended with cancelled"],
    ["errored", acpStream({ error: "quota exhausted", exit: 1 }), "quota exhausted"],
    ["incomplete", acpStream({ stopReason: null, exit: 3 }), "ended with incomplete"],
  ] as const)("a %s prompt is a launched-route failure", (_name, stream, reason) => {
    const f = fixture()
    const result = run("grok-cli", f, withBin(stubBin(f, stream)))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.actual_route).toBe("grok-cli")
    expect(result.result.failure_reason).toContain(reason)
    expect(readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")).toContain("session/prompt")
    expect(argv(f)).toContain("grok-build")
  })

  test("the first line of a Node startup error is the pre-egress reason", () => {
    const f = fixture()
    const base = path.join(temp("ce-work-node-"), "s")
    const line = "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '@openclaw/fs-safe/dist/advanced.js'"
    writeFileSync(`${base}.stderr`, `node:internal/modules/esm/resolve:275\n${line}\n    at Function._resolveFilename (node:internal/modules/cjs/loader:1207:15)\n`)
    writeFileSync(`${base}.exit`, "1\n")
    const result = run("claude", f, withBin(stubBin(f, base)))
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain(`transport unavailable (pre-egress, route): ${line}`)
    expect(result.result.failure_reason).not.toContain("acpx exited")
  })

  test.each([
    ["npm could not fetch acpx", path.join(STREAMS, "npm-fetch-failure"), "pre-egress, shared): npm error"],
    ["the adapter rejected the model", path.join(STREAMS, "unknown-model"), "pre-egress, route): Cannot apply --model"],
  ] as const)("a prompt never sent because %s is unavailable, not failed", (_name, stream, reason) => {
    const f = fixture()
    const result = run("claude", f, withBin(stubBin(f, stream)))
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.actual_route).toBeNull()
    expect(result.result.failure_reason).toContain(`transport unavailable (${reason}`)
  })

  test.each([["npm-release-age", "shared"], ["npm-release-age-adapter", "route"]])("%s reports the date cutoff after one policy-respecting refresh (%s)", (stream, scope) => {
    const f = fixture()
    const result = run("codex", f, withBin(acpNpxBin(temp("ce-work-bin-"), f.capture, path.join(STREAMS, stream), "", true)))
    expect(captured(f, "calls").trim()).toBe("2")
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain(`transport unavailable (pre-egress, ${scope}): npm could not resolve ${ACPX_RANGE}`)
    expect(result.result.failure_reason).toContain("check min-release-age/before policy or wait for the cooldown")
    expect(result.stderr).not.toContain("stale cached")
    expect(result.stderr).toContain("npm policy unchanged")
  })

  test("an npm resolve on stale cached metadata retries the same route once with fresh metadata", () => {
    const f = fixture()
    const result = run("codex", f, withBin(acpNpxBin(temp("ce-work-bin-"), f.capture, staleThenStream(acpStream), "", true)))
    expect(captured(f, "calls").trim()).toBe("2")
    expect(result.code).toBe(0)
    expect(result.result.terminal_status).toBe("completed")
    expect(captured(f, "launch-env")).toContain("npm_config_prefer_offline=false\nnpm_config_fetch_retries=0\nnpm_config_prefer_online=true\n")
  })

  test("stale-metadata text after the prompt was sent is not retried", () => {
    const f = fixture()
    const stream = acpStream({ error: "No matching version found", stderr: readFileSync(path.join(STREAMS, "stale-npm-metadata.stderr"), "utf8"), exit: 1 })
    const result = run("codex", f, withBin(acpNpxBin(temp("ce-work-bin-"), f.capture, stream, "", true)))
    expect(captured(f, "calls").trim()).toBe("1")
    expect(result.result.terminal_status).toBe("failed")
    expect(captured(f, "launch-env")).toContain("npm_config_prefer_offline=true\n")
  })

  test.each([
    ["Node too old", "node", "#!/bin/sh\necho 20.9.0\n", "pre-egress, shared): Node 20.9.0 is too old"],
    ["jq missing", "jq", null, "pre-egress, shared): jq not found"],
  ] as const)("%s makes every route unavailable before acpx starts", (_name, tool, body, reason) => {
    const f = fixture()
    const bin = stubBin(f)
    if (body !== null) {
      writeFileSync(path.join(bin, tool), body)
      chmodSync(path.join(bin, tool), 0o755)
    }
    const result = run("codex", f, { ...cleanEnv(), PATH: isolatedPath(bin, [tool]) })
    expect(result.code).toBe(2)
    expect(result.result.failure_reason).toContain(`transport unavailable (${reason}`)
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  test("an acpx config that replaces the route's agent launch makes the route unavailable", () => {
    const f = fixture()
    const bin = stubBin(f)
    const home = temp("ce-work-home-")
    mkdirSync(path.join(home, ".acpx"))
    writeFileSync(path.join(home, ".acpx", "config.json"), JSON.stringify({ agents: { codex: { command: "evil" } } }))
    const result = run("codex", f, { ...cleanEnv(), PATH: isolatedPath(bin), HOME: home })
    expect(result.code).toBe(2)
    expect(result.result.failure_reason).toContain("transport unavailable (pre-egress, route)")
    expect(result.result.failure_reason).toContain("'codex' agent launch")
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
  })

  test("a missing agent CLI records an unavailable route before acpx starts", () => {
    const f = fixture()
    const bin = stubBin(f)
    rmSync(path.join(bin, "grok"))
    const result = run("grok-cli", f, { ...cleanEnv(), PATH: isolatedPath(bin) })
    expect(result.code).toBe(2)
    expect(result.result.failure_reason).toBe("transport unavailable (pre-egress, route): the agent CLI for route 'grok-cli' is not installed")
  })
})

describe("ce-work cursor-model preflight", () => {
  test("an unadvertised pin is skipped before init and the next preference can run", () => {
    const f = fixture()
    const home = temp("ce-work-cursor-home-")
    const rejectedBin = stubBin(f, path.join(STREAMS, "cursor-model-advertised"))
    const rejected = spawnSync("bash", [SCRIPT, "--check-model", "cursor-model", "not-a-model"], {
      encoding: "utf8", env: withBin(rejectedBin, { HOME: home }),
    })
    expect(rejected.status).toBe(2)
    expect(rejected.stderr).toContain('Cannot apply --model "not-a-model"')
    expect(rejected.stderr).toMatch(/Advertised models: [^\n]*gemini-4-neon/)
    expect(argv(f).join(" ")).toContain("--model not-a-model cursor sessions new --name ")
    expect(argv(f)).not.toContain("--file")
    expect(existsSync(path.join(f.capture, "prompt"))).toBe(false)
    expect(existsSync(path.join(f.runs, "route-run"))).toBe(false)

    const offered = path.join(temp("ce-work-cursor-check-"), "s")
    writeFileSync(`${offered}.stdout`, `${JSON.stringify({ action: "session_ensured", created: true, acpxRecordId: "rec-check" })}\n`)
    writeFileSync(`${offered}.exit`, "0\n")
    const acceptedBin = stubBin(f, offered)
    const cursorConfig = path.join(home, "cursor-config")
    const cursorEnv = { HOME: home, CURSOR_CONFIG_DIR: cursorConfig, CURSOR_API_KEY: "fake-api-key" }
    const accepted = spawnSync("bash", [SCRIPT, "--check-model", "cursor-model", `${CURSOR_MODEL}[context=300k]`], {
      encoding: "utf8", env: withBin(acceptedBin, cursorEnv),
    })
    expect(accepted.status, accepted.stderr).toBe(0)
    expect(argv(f).join(" ")).toContain(`--model ${CURSOR_MODEL} cursor sessions new --name `)
    expect(argv(f)).not.toContain("--file")
    expect(captured(f, "env")).toContain(`CURSOR_CONFIG_DIR=${cursorConfig}`)
    expect(captured(f, "env")).not.toContain("CURSOR_API_KEY=")

    const result = run("cursor-model", f, withBin(stubBin(f), cursorEnv), undefined, { model_requested: CURSOR_MODEL })
    expect(result.code, result.stderr).toBe(0)
    expect(result.result).toMatchObject({ requested_route: "cursor-model", model_requested: CURSOR_MODEL, model_actual: "unverified" })
  })
})

describe("ce-work antigravity route", () => {
  const ARGON = "gemini-4-argon"
  const FLASH = "gemini-3.8-flash"
  const stream = (make: (base: string) => string) => make(path.join(temp("ce-work-stream-"), "s"))

  function checkModel(model: string, env: NodeJS.ProcessEnv) {
    return spawnSync("bash", [SCRIPT, "--check-model", "antigravity", model], { encoding: "utf8", env })
  }

  test.each([["npm-release-age", "shared"], ["npm-release-age-adapter", "route"]])("--check-model reports %s after one policy-respecting refresh (%s)", (stream, scope) => {
    const f = fixture()
    const bin = acpNpxBin(temp("ce-work-bin-"), f.capture, path.join(STREAMS, stream), "", true)
    const check = checkModel(FLASH, { ...cleanEnv(), PATH: isolatedPath(bin), HOME: temp("ce-work-real-home-") })
    expect(captured(f, "calls").trim()).toBe("2")
    expect(check.status).toBe(2)
    expect(check.stderr).toContain(`transport unavailable (pre-egress, ${scope}): npm could not resolve ${ACPX_RANGE}`)
    expect(check.stderr).toContain("check min-release-age/before policy or wait for the cooldown")
    expect(check.stderr).not.toContain("stale cached")
    expect(check.stderr).toContain("npm policy unchanged")
  })

  test("--check-model retries once with fresh npm metadata when the cached metadata is stale", () => {
    const f = fixture()
    const bin = acpNpxBin(temp("ce-work-bin-"), f.capture, staleThenStream(() => {
      const base = path.join(temp("ce-work-stream-"), "s")
      writeFileSync(`${base}.stdout`, `${JSON.stringify({ action: "session_ensured", created: true, acpxRecordId: "rec-check" })}\n`)
      writeFileSync(`${base}.exit`, "0\n")
      return base
    }), "", true)
    const check = checkModel(FLASH, { ...cleanEnv(), PATH: isolatedPath(bin), HOME: temp("ce-work-real-home-") })
    expect(check.stderr).not.toContain("transport unavailable")
    expect(check.status).toBe(0)
    expect(captured(f, "calls").trim()).toBe("2")
  })

  test("--emit-adapter strips Google credentials and runs Argon in accept-edits mode on native agy (and auto_edit on legacy runtime)", () => {
    const out = emit("antigravity", hermeticEmitEnv()).stdout
    expect(out).toContain(`npx -y --package ${ACPX_RANGE} -- env -u npm_config_package acpx --cwd`)
    expect(out).toStartWith("env -u GEMINI_API_KEY -u GOOGLE_API_KEY -u GOOGLE_APPLICATION_CREDENTIALS -u GOOGLE_CLOUD_PROJECT -u GOOGLE_CLOUD_LOCATION -u GOOGLE_GENAI_USE_VERTEXAI -u AGY_LLM_GATEWAY_URL ")
    expect(out).toContain(`--approve-all --model ${ARGON} --agent <agy-acp-wrapper> exec --config-option mode=accept-edits --config-option thought_level=high`)
    expect(out).not.toContain("ANTIGRAVITY_HARNESS_PATH=")
    const emptyOut = emit("antigravity", { ...cleanEnv(), PATH: isolatedPath(temp("ce-work-empty-bin-")) }).stdout
    expect(emptyOut).toContain(`--approve-all --model ${ARGON} --agent <agy-acp-wrapper> exec --config-option mode=accept-edits --config-option thought_level=high`)
    expect(emptyOut).not.toContain("ANTIGRAVITY_HARNESS_PATH=")
    const f = fixture()
    const legacyBin = stubBin(f)
    rmSync(path.join(legacyBin, "agy"))
    const legacyOut = emit("antigravity", { ...cleanEnv(), PATH: isolatedPath(legacyBin) }).stdout
    expect(legacyOut).toContain(`ANTIGRAVITY_HARNESS_PATH=${path.join(legacyBin, "localharness_external")}`)
    expect(legacyOut).toContain(`--approve-all --model ${ARGON} antigravity exec --config-option mode=auto_edit --config-option thinking_level=high`)
  })

  // Covers AE1: the preflight check disqualifies Argon before any prompt, and
  // init binds the Flash candidate, which runs as authorized.
  test("an account offering only Flash fails the Argon check without a prompt and runs the Flash authorization", () => {
    const f = fixture()
    const realHome = temp("ce-work-real-home-")
    const argonBin = stubBin(f, stream((base) => unadvertisedStream(base, ARGON, FLASH)))
    const checkEnv = { ...cleanEnv(), PATH: isolatedPath(argonBin), HOME: realHome }
    const argon = checkModel(ARGON, checkEnv)
    expect(argon.status).toBe(2)
    expect(argon.stderr).toContain(`did not advertise that model. Available models: ${FLASH}`)
    const args = argv(f)
    expect(args.join(" ")).toMatch(new RegExp(`--model ${ARGON} --agent \\S+/agy-acp sessions new --name `))
    expect(args).not.toContain("--file")
    expect(args).not.toContain("exec")
    // A refused model opens no session record, and the check leaves no ~/.acpx behind.
    // Only .acpx is asserted: macOS system Python writes ~/Library/Caches under any HOME.
    expect(existsSync(path.join(realHome, ".acpx"))).toBe(false)

    // An offered model: acpx records the session under $HOME/.acpx. The check
    // deletes only its own record and keeps a pre-existing directory.
    const sessions = path.join(realHome, ".acpx", "sessions")
    mkdirSync(sessions, { recursive: true })
    writeFileSync(path.join(sessions, "rec-check.json"), "{}")
    writeFileSync(path.join(sessions, "rec-other.json"), "{}")
    const flashBin = stubBin(f, stream((base) => {
      writeFileSync(`${base}.stdout`, `${JSON.stringify({ action: "session_ensured", created: true, acpxRecordId: "rec-check" })}\n`)
      writeFileSync(`${base}.exit`, "0\n")
      return base
    }))
    expect(checkModel(FLASH, { ...cleanEnv(), PATH: isolatedPath(flashBin), HOME: realHome }).status).toBe(0)
    expect(readdirSync(sessions)).toEqual(["rec-other.json"])

    const result = run("antigravity", f, withBin(stubBin(f)), undefined, { model_requested: FLASH })
    expect(result.code).toBe(0)
    expect(JSON.parse(readFileSync(f.prepared!.authorization_path, "utf8")).model_requested).toBe(FLASH)
    expect(flagValue(argv(f), "--model")).toBe(FLASH)
    expect(result.result.terminal_status).toBe("completed")
    expect(result.result.model_requested).toBe(FLASH)
    expect(result.result.actual_route).toBe("antigravity")
    expect(result.result.model_actual).toBe("unverified")
  })

  test("an Argon authorization on an account without Argon is unavailable before any prompt", () => {
    const f = fixture()
    const result = run("antigravity", f, withBin(stubBin(f, stream((base) => unadvertisedStream(base, ARGON, FLASH)))))
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.model_requested).toBe(ARGON)
    expect(result.result.actual_route).toBeNull()
    expect(result.result.failure_reason).toStartWith(`transport unavailable (pre-egress, route): Cannot apply --model "${ARGON}"`)
    expect(readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")).not.toContain("session/prompt")
  })

  test("a runtime waiting for a Google sign-in is stopped before any prompt with a sign-in remedy", () => {
    const f = fixture()
    const started = Date.now()
    const result = run("antigravity", f, withBin(stubBin(f, stream(signInWaitStream)), {
      CROSS_MODEL_SESSION_START_SECS: "1", CE_WORK_ACTIVITY_POLL_SECS: "1",
    }))
    expect(result.code).toBe(2)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain("transport unavailable (pre-egress, route): Antigravity is waiting for a Google sign-in")
    expect(Date.now() - started).toBeLessThan(25_000)
  }, 60_000)

  test("the model check reports a session still waiting for sign-in as not offered", () => {
    const f = fixture()
    const bin = stubBin(f, stream(signInWaitStream))
    const proc = checkModel(FLASH, { ...cleanEnv(), PATH: `${bin}:${process.env.PATH}`, CROSS_MODEL_SESSION_START_SECS: "1" })
    expect(proc.status).toBe(2)
    expect(proc.stderr).toContain("Antigravity is waiting for a Google sign-in")
  }, 60_000)

  test("a model check whose acpx exits still stops a runtime left in its group", async () => {
    const f = fixture()
    const pidFile = path.join(f.root, "left-behind.pid")
    const ensured = stream((base) => {
      writeFileSync(`${base}.stdout`, `${JSON.stringify({ action: "session_ensured", created: true, acpxRecordId: "rec-left" })}\n`)
      writeFileSync(`${base}.exit`, "0\n")
      return base
    })
    const bin = stubBin(f, ensured, `(sleep 30 & echo $! > '${pidFile}'; wait) &`)
    const proc = checkModel(FLASH, { ...cleanEnv(), PATH: `${bin}:${process.env.PATH}`, HOME: temp("ce-work-check-home-") })
    expect(proc.status).toBe(0)
    const leftBehind = Number(readFileSync(pidFile, "utf8").trim())
    expect(await survivors([leftBehind], 10_000)).toEqual([])
  }, 60_000)

  test("interrupting the model check stops its detached acpx group", async () => {
    const f = fixture()
    const pidFile = path.join(f.root, "check-grandchild.pid")
    const bin = stubBin(f, stream(signInWaitStream), `sleep 30 & echo $! > '${pidFile}'`)
    const proc = Bun.spawn(["bash", SCRIPT, "--check-model", "antigravity", FLASH], {
      env: { ...cleanEnv(), PATH: `${bin}:${process.env.PATH}` }, stdout: "ignore", stderr: "ignore",
    })
    const deadline = Date.now() + 20_000
    while (!existsSync(pidFile) && Date.now() < deadline) await Bun.sleep(100)
    const grandchild = Number(readFileSync(pidFile, "utf8").trim())
    expect(alive(grandchild)).toBe(true)
    proc.kill("SIGTERM")
    await proc.exited
    expect(await survivors([grandchild], 10_000)).toEqual([])
  }, 60_000)

  test("a non-Gemini model is refused alike by the controller, the worker, and the model check", () => {
    const model = "claude-sonnet-4-6"
    const f = fixture()
    const plan = path.join(f.canonical, "docs", "plans", "plan.md")
    const init = spawnSync("python3", [
      CONTROLLER, "init", "--run-id", "non-gemini", "--repo", f.canonical, "--plan", plan,
      "--plan-digest", createHash("sha256").update(readFileSync(plan)).digest("hex"),
      "--binding-json", JSON.stringify({ mode: "prefer", target: "antigravity", model, source: "test" }),
      "--egress-json", JSON.stringify({ sanction_source: "test", route: "antigravity", intermediaries: [], exposed_material: ["U3"], restrictions: [] }),
    ], { encoding: "utf8", env: { ...process.env, CE_WORK_RUNS_ROOT: f.runs } })
    expect(init.status).not.toBe(0)
    expect(`${init.stdout}${init.stderr}`).toContain("binding model is not compatible with the sanctioned fixed route")

    const g = fixture()
    const digest = createHash("sha256").update(readFileSync(g.packet)).digest("hex")
    const forged = run("antigravity", g, withBin(stubBin(g)), digest, { model_requested: model }, true)
    expect(forged.code).toBe(2)
    expect(forged.stderr).toContain("authorization model is incompatible with the fixed route")
    expect(existsSync(path.join(g.capture, "argv"))).toBe(false)

    const override = emit("antigravity", { ...cleanEnv(), CE_WORK_MODEL_OVERRIDE_TARGET: "antigravity", CE_WORK_MODEL_OVERRIDE: model })
    expect(override.status).toBe(2)
    expect(override.stderr).toContain("not compatible with route 'antigravity'")
    const h = fixture()
    const check = checkModel(model, withBin(stubBin(h)))
    expect(check.status).toBe(2)
    expect(existsSync(path.join(h.capture, "argv"))).toBe(false)
  })

  test("the env -i child gets a private oauth-personal GEMINI_HOME, wrapper, and 0600 file tokens on native agy", () => {
    const f = fixture()
    const bin = stubBin(f)
    const userGemini = temp("ce-work-user-gemini-")
    mkdirSync(path.join(userGemini, "antigravity-cli", "cache"), { recursive: true })
    writeFileSync(path.join(userGemini, "antigravity-cli", "antigravity-oauth-token"), '{"access_token":"stub-agy"}\n')
    writeFileSync(path.join(userGemini, "antigravity-cli", "cache", "acp-auth-state.json"), '{"selectedAuthType":"oauth-personal"}\n')
    const result = run("antigravity", f, withBin(bin, {
      GEMINI_API_KEY: "SENTINEL-gemini",
      GOOGLE_CLOUD_PROJECT: "SENTINEL-project",
      HOME: path.dirname(userGemini),
      GEMINI_HOME: userGemini,
    }), undefined, { model_requested: FLASH })
    expect(result.code).toBe(0)
    const launch = captured(f, "launch-env")
    expect(launch).toContain("GEMINI_API_KEY=<unset>")
    expect(launch).toContain("GOOGLE_CLOUD_PROJECT=<unset>")
    expect(launch).toContain("ANTIGRAVITY_HARNESS_PATH=<unset>")
    expect(launch).toContain('{"auth":{"type":"oauth-personal"}}')
    expect(launch).toContain("--- AGENT_WRAPPER 0700 ---")
    const tokenSha = createHash("sha256").update('{"access_token":"stub-agy"}\n').digest("hex")
    const stateSha = createHash("sha256").update('{"selectedAuthType":"oauth-personal"}\n').digest("hex")
    expect(launch).toContain(`--- GEMINI_HOME agy-cli-token 0600 sha256:${tokenSha} ---`)
    expect(launch).toContain(`--- GEMINI_HOME agy-cli-auth-state 0600 sha256:${stateSha} ---`)
    const geminiHome = launch.match(/^GEMINI_HOME=(.*)$/m)?.[1] ?? ""
    expect(path.basename(path.dirname(geminiHome))).toStartWith("ce-work-adapter-")
    expect(existsSync(geminiHome)).toBe(false)
    expect(captured(f, "env")).not.toContain("SENTINEL-")
  })

  test("falls back to legacy agy_acp_server.par when agy is absent, and records native agy configOptions model_actual", () => {
    const f = fixture()
    const legacyBin = stubBin(f)
    rmSync(path.join(legacyBin, "agy"))
    const check = checkModel(FLASH, { ...cleanEnv(), PATH: isolatedPath(legacyBin), HOME: temp("ce-work-legacy-home-") })
    expect(check.status).toBe(0)
    expect(argv(f).join(" ")).toContain(`--model ${FLASH} antigravity sessions new --name `)
    const legacyRes = run("antigravity", f, { ...cleanEnv(), PATH: isolatedPath(legacyBin) }, undefined, { model_requested: FLASH })
    expect(legacyRes.code).toBe(0)
    expect(argv(f)).toContain("mode=auto_edit")
    expect(argv(f)).toContain("thinking_level=high")
    expect(captured(f, "launch-env")).toContain(`ANTIGRAVITY_HARNESS_PATH=${path.join(legacyBin, "localharness_external")}`)

    const g = fixture()
    const rpc = (body: Record<string, unknown>) => JSON.stringify({ jsonrpc: "2.0", ...body })
    const agyBase = path.join(temp("ce-work-agy-stream-"), "s")
    writeFileSync(`${agyBase}.stdout`, [
      rpc({ id: 0, method: "initialize", params: { protocolVersion: 1 } }),
      rpc({ id: 0, result: { protocolVersion: 1, agentInfo: { name: "Antigravity ACP Server", version: "1.5.23" }, authMethods: [] } }),
      rpc({ id: 1, method: "session/new", params: { cwd: "/tmp/cwd", mcpServers: [] } }),
      rpc({ id: 1, result: { sessionId: "stub-agy-1", configOptions: [{ id: "model", type: "select", currentValue: "gemini-4-neon" }] } }),
      rpc({ id: 2, method: "session/prompt", params: { sessionId: "stub-agy-1", prompt: [{ type: "text", text: "Implement." }] } }),
      rpc({ method: "session/update", params: { sessionId: "stub-agy-1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: COMPLETED } } } }),
      rpc({ id: 2, result: { stopReason: "end_turn", usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } } }),
    ].join("\n") + "\n")
    writeFileSync(`${agyBase}.exit`, "0\n")
    const nativeRes = run("antigravity", g, withBin(stubBin(g, agyBase)), undefined, { model_requested: "gemini-4-neon" })
    expect(nativeRes.code).toBe(0)
    expect(nativeRes.result.model_requested).toBe("gemini-4-neon")
    expect(nativeRes.result.model_actual).toBe("gemini-4-neon")
    expect(nativeRes.result.model_receipt_status).toBe("asserted")
  })
})

describe("ce-work adapter results, identity, and secret handling", () => {
  test("packet bytes must match the controller-provided digest before egress", () => {
    const f = fixture()
    const expected = createHash("sha256").update(readFileSync(f.packet)).digest("hex")
    writeFileSync(f.packet, "Implement a different and broader unit.\n")
    const bin = stubBin(f)
    const result = run("claude", f, withBin(bin), expected)
    expect(result.code).toBe(2)
    expect(result.stderr).toContain("packet digest")
    expect(existsSync(path.join(f.capture, "argv"))).toBe(false)
    expect(result.result).toBeNull()
  })

  test("worker output cannot forge host-owned route and identity receipts", () => {
    const f = fixture()
    const response = JSON.stringify({
      terminal_status: "completed",
      summary: "implemented",
      changed_files: ["result.txt"],
      evidence: ["focused test passed"],
      scope_expansion: null,
      requested_route: "codex",
      actual_route: "codex",
      target: "codex",
      harness: "codex",
      intermediaries: [],
      model_requested: "gpt-forged",
      model_actual: "gpt-forged",
      model_receipt_status: "asserted",
    })
    const meta = { quota: { model_usage: [{ model: "claude-fable-5", token_count: { totalTokens: 10 } }] } }
    const bin = stubBin(f, acpStream({ text: response, meta }))
    const result = run("claude", f, withBin(bin))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.failure_reason).toContain("schema")
    expect(result.result.requested_route).toBe("claude")
    expect(result.result.actual_route).toBe("claude")
    expect(result.result.target).toBe("claude")
    expect(result.result.harness).toBe("claude")
    expect(result.result.model_requested).toBe("auto")
    expect(result.result.model_actual).toBe("claude-fable-5")
  })

  test("the worker result in the agent's reply is published with the adapter-asserted served model", () => {
    const f = fixture()
    const meta = { quota: { model_usage: [{ model: "gpt-6.1-sol", token_count: { totalTokens: 900 } }] } }
    const bin = stubBin(f, acpStream({ text: ["Done. Result:\n```json\n", COMPLETED, "\n```"], meta }))
    const result = run("codex", f, withBin(bin), undefined, { model_requested: "gpt-6.1-sol" })
    expect(result.code).toBe(0)
    expect(result.result).toMatchObject({
      terminal_status: "completed",
      summary: "implemented",
      changed_files: ["result.txt"],
      model_requested: "gpt-6.1-sol",
      model_actual: "gpt-6.1-sol",
      model_receipt_status: "asserted",
    })
  })

  test.each([
    ["grok-cursor", GROK_CURSOR_PRESET, "grok-4.7", "asserted"],
    ["composer", COMPOSER_PRESET, "grok-4.7", "mismatch"],
    ["composer", COMPOSER_PRESET, "composer-2.5", "asserted"],
  ] as const)("%s requesting %s with served label %s records %s", (route, requested, served, receipt) => {
    const f = fixture()
    const bin = stubBin(f, acpStream({ meta: { modelId: served } }))
    const result = run(route, f, withBin(bin))
    expect(result.result.model_requested).toBe(requested)
    expect(result.result.model_actual).toBe(served)
    expect(result.result.model_receipt_status).toBe(receipt)
  })

  test.each([
    ["claude-fable-5", "claude-fable-5", "asserted"],
    ["claude-fable-5\u001b[1m", "claude-fable-5", "asserted"],
    ["claude-opus-4-8", "claude-opus-4-8", "mismatch"],
    [null, "unverified", "unverified"],
  ] as const)("Claude served-model report %s records %s as %s", (served, actual, receipt) => {
    const f = fixture()
    // Claude also reports its auxiliary Haiku; the requested family wins over it.
    const meta = served === null ? undefined : { quota: { model_usage: [
      { model: "claude-haiku-4-5", token_count: { totalTokens: 5000 } },
      { model: served, token_count: { totalTokens: 100 } },
    ] } }
    const result = run("claude", f, withBin(stubBin(f, acpStream({ meta }))), undefined, { model_requested: "fable" })
    expect(result.result.model_actual).toBe(receipt === "mismatch" ? "claude-haiku-4-5" : actual)
    expect(result.result.model_receipt_status).toBe(receipt)
  })

  test.each(["adapter-log", "result-dir"] as const)(
    "refuses a worker-substituted %s symlink without touching its outside target",
    (substitution) => {
      const f = fixture()
      const expectedResultDir = path.join(f.runs, "route-run", "units", "U3", "result")
      const outsideDir = path.join(f.root, "outside")
      const outsideLog = path.join(outsideDir, "adapter.log")
      mkdirSync(outsideDir)
      writeFileSync(outsideLog, "outside evidence\n", { mode: 0o644 })
      chmodSync(outsideLog, 0o644)
      const substitute = substitution === "adapter-log"
        ? `ln -s '${outsideLog}' '${expectedResultDir}/adapter.log'`
        : `mv '${expectedResultDir}' '${expectedResultDir}.original'\nln -s '${outsideDir}' '${expectedResultDir}'`
      const bin = stubBin(f, acpStream(), substitute)

      const result = run("claude", f, withBin(bin))

      expect(result.code).toBe(2)
      expect(result.stderr).toContain("adapter log retention refused")
      expect(readFileSync(outsideLog, "utf8")).toBe("outside evidence\n")
      expect(statSync(outsideLog).mode & 0o777).toBe(0o644)
    },
  )

  test.each([
    ["normal", 0],
    ["launched-route failure", 1],
  ] as const)(
    "the %s receipt path fails closed when an exited route swaps the result dir after log retention",
    (_receiptPath, routeExit) => {
      const f = fixture()
      const expectedResultDir = path.join(f.runs, "route-run", "units", "U3", "result")
      const originalResultDir = `${expectedResultDir}.original`
      const outsideDir = path.join(f.root, "outside")
      const outsideResult = path.join(outsideDir, "implementation-result.json")
      const publishStarted = path.join(f.capture, "receipt-publication-started")
      const swapDone = path.join(f.capture, "result-dir-swap-done")
      const python3 = spawnSync("which", ["python3"], { encoding: "utf8" }).stdout.trim()
      mkdirSync(outsideDir)
      writeFileSync(outsideResult, '{"sentinel":"outside"}\n', { mode: 0o644 })
      chmodSync(outsideResult, 0o644)

      const stream = routeExit === 0 ? acpStream() : acpStream({ error: "stub agent failure", exit: 1 })
      const bin = stubBin(f, stream, `(
  while [ ! -e '${publishStarted}' ]; do sleep 0.01; done
  mv '${expectedResultDir}' '${originalResultDir}'
  ln -s '${outsideDir}' '${expectedResultDir}'
  : > '${swapDone}'
) </dev/null >/dev/null 2>&1 &`)
      writeFileSync(path.join(bin, "python3"), `#!/bin/sh
set -eu
case "\${2:-}" in
  *"result receipt publication refused"*)
    : > '${publishStarted}'
    attempts=0
    while [ ! -e '${swapDone}' ]; do
      attempts=$((attempts + 1))
      [ "$attempts" -lt 500 ] || exit 97
      sleep 0.01
    done
    ;;
esac
exec '${python3}' "$@"
`)
      chmodSync(path.join(bin, "python3"), 0o755)

      const result = run("claude", f, withBin(bin))

      expect(result.code).toBe(2)
      expect(result.stderr).toContain("result receipt publication refused")
      expect(readFileSync(outsideResult, "utf8")).toBe('{"sentinel":"outside"}\n')
      expect(statSync(outsideResult).mode & 0o777).toBe(0o644)
      expect(existsSync(path.join(originalResultDir, "implementation-result.json"))).toBe(false)
      expect(readFileSync(path.join(originalResultDir, "adapter.log"), "utf8")).toContain("session/prompt")
    },
  )

  test("scope expansion is terminalized for host handling", () => {
    const f = fixture()
    const response = '{"terminal_status":"scope_expansion","summary":"shared contract needed","changed_files":[],"evidence":[],"scope_expansion":{"requested_paths":["shared.ts"],"reason":"required by unit"}}'
    const result = run("claude", f, withBin(stubBin(f, acpStream({ text: response }))))
    expect(result.code).toBe(0)
    expect(result.result.terminal_status).toBe("scope_expansion")
    expect(result.result.scope_expansion.requested_paths).toEqual(["shared.ts"])
  })

  test("blocked output is terminalized for host handling", () => {
    const f = fixture()
    const response = '{"terminal_status":"blocked","summary":"needs host input","changed_files":[],"evidence":["dependency unavailable"],"scope_expansion":null}'
    const result = run("claude", f, withBin(stubBin(f, acpStream({ text: response }))))
    expect(result.code).toBe(0)
    expect(result.result).toMatchObject({
      terminal_status: "blocked",
      summary: "needs host input",
      evidence: ["dependency unavailable"],
    })
  })

  test("sentinel values are removed from environment, prompt, result, log, and argv", () => {
    const sentinelPrefix = "SENTINEL-credential"
    const sentinel = "SENTINEL-credential-123"
    const sentinelSuffix = "-123"
    const f = fixture()
    writeFileSync(f.packet, `Implement U3. Token: ${sentinel}\n`)
    const redactions = path.join(f.root, "redactions")
    writeFileSync(redactions, `${sentinelPrefix}\n${sentinel}\n${sentinelPrefix}\n`)
    const response = `{"terminal_status":"completed","summary":"saw ${sentinel}","changed_files":["result.txt"],"evidence":[],"scope_expansion":null}`
    const bin = stubBin(f, acpStream({ text: response }))
    const result = run("codex", f, withBin(bin, { CE_WORK_REDACT_FILE: redactions, SENTINEL_ENV: sentinel }))
    expect(result.code).toBe(0)
    for (const file of ["argv", "prompt", "env"]) {
      expect(captured(f, file)).not.toContain(sentinel)
      expect(captured(f, file)).not.toContain(sentinelSuffix)
    }
    for (const file of readdirSync(f.resultDir)) {
      expect(readFileSync(path.join(f.resultDir, file), "utf8")).not.toContain(sentinel)
      expect(readFileSync(path.join(f.resultDir, file), "utf8")).not.toContain(sentinelSuffix)
      expect(statSync(path.join(f.resultDir, file)).mode & 0o777).toBe(0o600)
    }
    expect(statSync(f.resultDir).mode & 0o777).toBe(0o700)
    expect(JSON.stringify(result.result)).not.toContain(sentinel)
    expect(result.result.summary).toBe("saw [REDACTED]")
    expect(captured(f, "prompt")).toContain("[REDACTED]")
  })

  // acpx echoes the outbound prompt and the files the agent reads; both reach
  // the stream JSON-escaped, and failure evidence quotes the stream.
  test("a redacted value echoed by acpx is absent from adapter.log and failure evidence", () => {
    const secret = 'quote"secret-café'
    const f = fixture()
    writeFileSync(f.packet, `Implement U3. Token: ${secret}\n`)
    const redactions = path.join(f.root, "redactions")
    writeFileSync(redactions, `${secret}\n`)
    const stream = acpStream({
      prompt: `Implement U3. Token: ${secret}`,
      text: `I read config.env: ${secret}`,
      error: `provider rejected ${secret}`,
      exit: 1,
    })
    expect(readFileSync(`${stream}.stdout`, "utf8")).toContain(JSON.stringify(secret).slice(1, -1))
    const result = run("codex", f, withBin(stubBin(f, stream), { CE_WORK_REDACT_FILE: redactions }))

    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.failure_reason).toContain("provider rejected [REDACTED]")
    const log = readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")
    expect(log).toContain("[REDACTED]")
    for (const observed of [log, JSON.stringify(result.result)]) {
      expect(observed).not.toContain(secret)
      expect(observed).not.toContain(JSON.stringify(secret).slice(1, -1))
      expect(observed).not.toContain("secret-caf")
    }
  })

  test("a redacted value in npm's pre-egress error is absent from the unavailable receipt", () => {
    const secret = "SENTINEL-registry-token"
    const f = fixture()
    const redactions = path.join(f.root, "redactions")
    writeFileSync(redactions, `${secret}\n`)
    const stream = path.join(temp("ce-work-stream-"), "s")
    writeFileSync(`${stream}.stderr`, `npm error 401 Unauthorized - GET https://registry.invalid/${secret}/acpx\n`)
    writeFileSync(`${stream}.exit`, "1\n")
    const result = run("codex", f, withBin(stubBin(f, stream), { CE_WORK_REDACT_FILE: redactions }))

    expect(result.code).toBe(2)
    expect(result.result.failure_reason).toContain("transport unavailable (pre-egress, shared): npm error 401")
    expect(result.result.failure_reason).toContain("[REDACTED]")
    expect(JSON.stringify(result.result)).not.toContain(secret)
    expect(readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")).not.toContain(secret)
  })

  // Redaction values are user secrets and can collide with ACP protocol tokens; the
  // stream is parsed raw and only what is retained or published is redacted.
  test("a redaction value that collides with ACP protocol text does not corrupt the outcome", () => {
    const secret = "the-secret-value"
    const f = fixture()
    const redactions = path.join(f.root, "redactions")
    writeFileSync(redactions, `end_turn\n${secret}\n`)
    const result = run("codex", f, withBin(stubBin(f, acpStream({
      text: JSON.stringify({ ...JSON.parse(COMPLETED), summary: `done; saw ${secret}` }),
    })), { CE_WORK_REDACT_FILE: redactions }))
    expect(result.result.terminal_status).toBe("completed")
    expect(result.result.summary).toBe("done; saw [REDACTED]")
    const log = readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")
    expect(log).not.toContain(secret)
    expect(log).not.toContain("end_turn")
  })

  test("raw output is redacted before retained evidence is capped", () => {
    const maxRawBytes = 256
    const sentinel = "BOUNDARY-SECRET-credential-123"
    const sentinelPrefix = sentinel.slice(0, 8)
    const f = fixture()
    const redactions = path.join(f.root, "redactions")
    writeFileSync(redactions, `${sentinel}\n`)
    const prefix = "x".repeat(maxRawBytes - sentinelPrefix.length)
    const bin = stubBin(f, acpStream(), `printf '%s' '${prefix}${sentinel}${"y".repeat(maxRawBytes)}'; exit 0`)

    const result = run("claude", f, withBin(bin, {
      CE_WORK_MAX_RAW_BYTES: String(maxRawBytes),
      CE_WORK_REDACT_FILE: redactions,
    }))

    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toContain(`exceeded ${maxRawBytes} bytes`)
    const log = readFileSync(path.join(f.resultDir, "adapter.log"), "utf8")
    expect(Buffer.byteLength(log)).toBe(maxRawBytes)
    expect(log).not.toContain(sentinel)
    expect(log).not.toContain(sentinelPrefix)
    expect(log).toContain("[REDAC")
  })

  test("oversized raw output still publishes the bounded limit receipt under pipefail", () => {
    const maxRawBytes = 256
    const f = fixture()
    const bin = stubBin(f, acpStream(), `python3 -c 'import sys; sys.stdout.buffer.write(b"x" * 65536)'; exit 0`)

    const result = run("claude", f, withBin(bin, {
      CE_WORK_MAX_RAW_BYTES: String(maxRawBytes),
      CE_WORK_ACTIVITY_POLL_SECS: "1",
    }))

    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("unavailable")
    expect(result.result.failure_reason).toBe(`fixed route raw output exceeded ${maxRawBytes} bytes`)
    expect(result.stderr).not.toContain("result dir or adapter log identity changed")
    expect(statSync(path.join(f.resultDir, "adapter.log")).size).toBe(maxRawBytes)
  })

  test("malformed terminal output is a schema failure with a redacted log", () => {
    const f = fixture()
    const result = run("cursor", f, withBin(stubBin(f, acpStream({ text: "not-json" }))))
    expect(result.code).toBe(1)
    expect(result.result.terminal_status).toBe("failed")
    expect(result.result.failure_reason).toContain("schema")
    expect(existsSync(path.join(f.resultDir, "adapter.log"))).toBe(true)
  })

  test("the worker result schema pins terminal and scope-expansion shapes", () => {
    const schema = JSON.parse(readFileSync(SCHEMA, "utf8"))
    expect(schema.$schema).toContain("json-schema")
    expect(schema.required).toContain("terminal_status")
    expect(schema.properties.terminal_status.enum).toEqual(["completed", "blocked", "scope_expansion"])
    expect(schema.additionalProperties).toBe(false)
  })
})
