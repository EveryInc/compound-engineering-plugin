/**
 * Headless host-CLI argv for skill eval cells.
 *
 * Gotchas from docs/solutions/skill-design/size-driven-skill-restructure.md
 * (Eval-harness gotchas, 2026-08-17). Do not invent flags; pin the invocation
 * that was measured to work.
 */
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

export const HOSTS = ["claude", "codex", "agy", "grok", "opencode"] as const
export type Host = (typeof HOSTS)[number]
export type CurrentHost = Host | "unknown"

export type HostResolution = {
  current: CurrentHost
  wanted: Host[]
  run: Host[]
  skipped: Array<{ host: Host; reason: string }>
  ownEvalOnly: boolean
  warnings: string[]
}

export function attestCurrentHost(env: NodeJS.ProcessEnv = process.env): CurrentHost {
  // oh-my-pi copies CLAUDECODE=1 into every session, and omp is not an eval host.
  if (env.OMPCODE) return "unknown"
  if (env.CLAUDECODE === "1") return "claude"
  if (
    env.CODEX_SANDBOX ||
    env.CODEX_SANDBOX_NETWORK_DISABLED ||
    env.CODEX_SESSION_ID ||
    env.CODEX_THREAD_ID ||
    env.CODEX_CI
  ) {
    return "codex"
  }
  if (
    env.ANTIGRAVITY_AGENT === "1" ||
    env.ANTIGRAVITY_CONVERSATION_ID ||
    env.ANTIGRAVITY_TRAJECTORY_ID ||
    env.ANTIGRAVITY_LS_ADDRESS
  ) {
    return "agy"
  }
  if (env.GROK_AGENT === "1" || env.GROK_SESSION_ID) return "grok"
  if (env.OPENCODE_TERMINAL) return "opencode"
  return "unknown"
}

export function peerHosts(
  current: CurrentHost,
  opts: { agyAvailable?: boolean } = {},
): Host[] {
  // Prefer `agy` over `grok` by default; fall back to `grok` only when `agy`
  // is unavailable (and not the calling harness).
  const agyAvailable = opts.agyAvailable ?? (current === "agy" || commandExists("agy"))
  const defaults: Host[] = agyAvailable
    ? ["claude", "codex", "agy", "opencode"]
    : ["claude", "codex", "grok", "opencode"]
  if (current === "unknown") return defaults
  return defaults.filter((host) => host !== current)
}

export function resolveRunHosts(opts: {
  explicit?: Host[]
  env?: NodeJS.ProcessEnv
  onPath?: (host: Host) => boolean
}): HostResolution {
  const current = attestCurrentHost(opts.env)
  const onPath = opts.onPath ?? ((host: Host) => commandExists(host))
  const agyAvailable = current === "agy" || onPath("agy")
  const wanted = opts.explicit ?? peerHosts(current, { agyAvailable })
  const warnings: string[] = []
  if (!opts.explicit && current === "unknown") {
    warnings.push("warning: could not attest current harness; defaulting to every CLI on PATH")
  }
  const skipped: HostResolution["skipped"] = []
  let run = wanted.filter((host) => {
    if (onPath(host)) return true
    skipped.push({ host, reason: `${host} CLI not on PATH` })
    warnings.push(`warning: skipping ${host}: ${host} CLI not on PATH`)
    return false
  })
  // Only the default peer selection falls back to self. An explicit --hosts that is
  // unavailable must come back empty, or the run reports a pass for a harness it
  // never exercised.
  if (!opts.explicit && run.length === 0 && current !== "unknown" && onPath(current)) {
    run = [current]
  }
  const ownEvalOnly = run.length === 1 && run[0] === current
  if (ownEvalOnly) {
    warnings.push(
      `warning: own-eval only on ${current}; not a multi-harness perspective (wanted ${wanted.join(", ")})`,
    )
  } else if (run.length < wanted.length && run.length > 0) {
    warnings.push(
      `warning: limited multi-harness eval: running ${run.join(", ")} (wanted ${wanted.join(", ")})`,
    )
  }
  return { current, wanted, run, skipped, ownEvalOnly, warnings }
}

export type HostPlan = {
  host: Host
  argv: string[]
  env: NodeJS.ProcessEnv
  stdin: "null"
  notes: string[]
}

export function resolveOnPath(name: string): string | undefined {
  return Bun.which(name) ?? undefined
}

function commandExists(name: string): boolean {
  return Boolean(resolveOnPath(name))
}

export function cellEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env = { ...base }
  // Each cell's CLI re-sets its own attestation markers; an inherited marker
  // from the launching harness makes the child attest as the wrong host.
  delete env.CLAUDECODE
  delete env.OMPCODE
  delete env.CODEX_SANDBOX
  delete env.CODEX_SANDBOX_NETWORK_DISABLED
  delete env.CODEX_SESSION_ID
  delete env.CODEX_THREAD_ID
  delete env.CODEX_CI
  delete env.ANTIGRAVITY_AGENT
  delete env.ANTIGRAVITY_CONVERSATION_ID
  delete env.ANTIGRAVITY_TRAJECTORY_ID
  delete env.ANTIGRAVITY_LS_ADDRESS
  delete env.ANTIGRAVITY_CSRF_TOKEN
  delete env.ANTIGRAVITY_APP_DATA_DIR
  delete env.ANTIGRAVITY_SOURCE_METADATA
  delete env.ANTIGRAVITY_AGENTAPI_EXE
  delete env.GROK_AGENT
  delete env.GROK_SESSION_ID
  delete env.OPENCODE_TERMINAL
  delete env.CLICOLOR_FORCE
  delete env.GH_FORCE_TTY
  env.NO_COLOR = "1"
  return env
}

/** Read-only cells must not mutate, delegate, or reach the network. */
export const CLAUDE_READ_ONLY_DENY = "Bash,Edit,Write,NotebookEdit,Task,Skill,WebFetch,WebSearch"

/**
 * Antigravity read-only policy passed via `--settings`: allow file reads so
 * extracted skills under temp stay readable, and deny shell commands, file
 * writes, web/browser actions, and MCP tools. Must NOT be paired with
 * `--dangerously-skip-permissions`, which overrides permission deny rules.
 */
export const AGY_READ_ONLY_SETTINGS = JSON.stringify({
  permissions: {
    allow: ["read_file(*)"],
    deny: ["command(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "download_url(*)", "mcp(*)"],
  },
})

/**
 * Whether a cell leaves the host with no way to list a directory. Antigravity has no
 * listing tool: `read_file` refuses a directory, and `ls` is a shell command, which its
 * read-only policy denies. That policy cannot admit `ls` alone, because its deny rule
 * outranks every allow rule, and without the deny print mode runs any command
 * unprompted, which `--sandbox` and plan mode do not stop (measured on agy 1.6.4).
 * The runner puts the workspace's file list in the prompt instead.
 */
export function lacksFileListing(host: Host, readOnly: boolean): boolean {
  return host === "agy" && readOnly
}

/**
 * The message Antigravity ended a print-mode run on, read from its `--output-format
 * stream-json` events. Its `text` and `json` formats join every message of the run, so
 * a progress line written before a tool call lands ahead of the answer. A stream the
 * agent never spoke in has an empty answer: its first event is a JSON object, which a
 * grade would otherwise read as the answer. Undefined when the output is not an event
 * stream, as when the CLI prints an error and exits.
 */
export function agyFinalMessage(events: string): string | undefined {
  const messages = new Map<number, string>()
  let isStream = false
  for (const line of events.split("\n")) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof event?.event !== "string") continue
    isStream = true
    const step = event.step_update
    if (step?.step_type !== "agent_response" || typeof step.text_delta !== "string") continue
    messages.set(step.step_index, (messages.get(step.step_index) ?? "") + step.text_delta)
  }
  if (!isStream) return undefined
  return [...messages.values()].findLast((text) => text.trim() !== "") ?? ""
}

/**
 * Drops the "user" source: ~/.claude/CLAUDE.md, rules, skills, agents, commands, and
 * settings.json (with its enabled plugins and hooks). The workspace's own CLAUDE.md still loads.
 */
export const CLAUDE_SETTING_SOURCES = ["--setting-sources", "project,local"]

/** A host's private user-level config: inside the run, outside the sealed hosts/ root, since it holds the auth link and host state. */
export const userConfigDir = (out: string, host: Host) => path.join(out, "user-config", host)

/** Codex rollouts for a run: its private home, or the operator's for runs from before that existed. */
export function codexSessionsRoot(out: string): string {
  const own = path.join(userConfigDir(out, "codex"), "codex-home", "sessions")
  return fs.existsSync(own) ? own : path.join(os.homedir(), ".codex", "sessions")
}

/**
 * A private CODEX_HOME, so the operator's AGENTS.md, config.toml (plugins, MCP servers,
 * provider), and $CODEX_HOME/skills stay out. Codex also reads user skills from
 * $HOME/.agents/skills, which only a [[skills.config]] path entry can switch off.
 * auth.json is symlinked, never copied: Codex rewrites it in place, so a token refresh
 * lands in the operator's file and none persists in the run directory. auth.lock is
 * linked so that refresh still serializes with the operator's own Codex processes.
 */
export function privateCodexHome(
  dir: string,
  base: NodeJS.ProcessEnv = process.env,
): { env: NodeJS.ProcessEnv; notes: string[] } {
  const source = base.CODEX_HOME || path.join(os.homedir(), ".codex")
  fs.mkdirSync(dir, { recursive: true })
  const linked = ["auth.json", "auth.lock"].filter((name) => {
    const target = path.join(source, name)
    const link = path.join(dir, name)
    if (!fs.existsSync(target)) return false
    if (!fs.lstatSync(link, { throwIfNoEntry: false })) fs.symlinkSync(target, link)
    return true
  })
  const notes = [
    linked.includes("auth.json")
      ? `private CODEX_HOME ${dir}; ${linked.join(" and ")} linked from ${source}`
      : `private CODEX_HOME ${dir}; no ${path.join(source, "auth.json")}: the cell has no file login`,
  ]
  const userSkills = skillFiles(path.join(base.HOME || os.homedir(), ".agents", "skills"))
  if (userSkills.length) {
    const entries = userSkills.map((p) => `[[skills.config]]\npath = ${JSON.stringify(p)}\nenabled = false\n`)
    fs.writeFileSync(path.join(dir, "config.toml"), entries.join("\n"))
    notes.push(`${userSkills.length} user skill path(s) under ~/.agents/skills disabled`)
  }
  return { env: { CODEX_HOME: dir }, notes }
}

function skillFiles(root: string, depth = 0, seen = new Set<string>()): string[] {
  let real: string
  try {
    real = fs.realpathSync(root)
  } catch {
    return []
  }
  if (seen.has(real) || depth > 6) return []
  if (!fs.statSync(real).isDirectory()) return []
  seen.add(real)
  const found: string[] = []
  for (const entry of fs.readdirSync(real, { withFileTypes: true })) {
    const p = path.join(root, entry.name)
    if (entry.name === "SKILL.md") {
      found.push(p)
      try {
        const resolved = fs.realpathSync(p)
        if (resolved !== p) found.push(resolved)
      } catch {}
    } else if (entry.isDirectory() || entry.isSymbolicLink()) {
      found.push(...skillFiles(p, depth + 1, seen))
    }
  }
  return found
}

export function planHost(
  host: Host,
  opts: {
    cwd: string
    prompt: string
    promptFile: string
    userConfigDir: string
    readOnly?: boolean
    reasoningEffort?: string
    model?: string
  },
): HostPlan {
  const env = cellEnv()
  const notes: string[] = []
  if (host === "claude") {
    notes.push("print mode ends when the model stops calling tools; not a sustained-watch harness")
    notes.push("user settings, CLAUDE.md, skills, and plugins skipped; auto memory off")
    // Auto memory is outside the setting sources and would read and write the operator's ~/.claude/projects.
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = "1"
    const argv = ["claude", "-p", opts.prompt, "--dangerously-skip-permissions", "--output-format", "text", ...CLAUDE_SETTING_SOURCES]
    if (opts.reasoningEffort) argv.push("--effort", opts.reasoningEffort)
    if (opts.model) argv.push("--model", opts.model)
    if (opts.readOnly) {
      // --allowedTools only pre-approves; under --dangerously-skip-permissions every
      // other tool stays callable, so the boundary has to be drawn by --disallowedTools.
      argv.push("--allowedTools", "Read,Glob,Grep", "--disallowedTools", CLAUDE_READ_ONLY_DENY)
      notes.push(`read-only: ${CLAUDE_READ_ONLY_DENY} disallowed`)
    }
    return { host, argv, env, stdin: "null", notes }
  }
  if (host === "codex") {
    notes.push("stdin must be /dev/null or exec blocks on 'Reading additional input from stdin'")
    notes.push("unset CLAUDECODE or a Claude-launched cell attests the wrong host")
    notes.push("transcript is on stderr; stdout is the final message only")
    const home = privateCodexHome(path.join(opts.userConfigDir, "codex-home"), env)
    Object.assign(env, home.env)
    notes.push(...home.notes)
    // --sandbox read-only and --dangerously-bypass-approvals-and-sandbox contradict
    // each other; the bypass flag disables the sandbox the read-only arm depends on.
    const argv = ["codex", "exec"]
    if (opts.readOnly) {
      argv.push("--sandbox", "read-only")
      notes.push("read-only: --sandbox read-only, no approvals/sandbox bypass")
    } else {
      argv.push("--dangerously-bypass-approvals-and-sandbox")
    }
    if (opts.reasoningEffort) argv.push("-c", `model_reasoning_effort=${opts.reasoningEffort}`)
    if (opts.model) argv.push("--model", opts.model)
    argv.push("--skip-git-repo-check", "-C", opts.cwd, opts.prompt)
    return { host, argv, env, stdin: "null", notes }
  }
  if (host === "agy") {
    notes.push("print mode (-p) consumes the next token as the prompt, so flags must precede -p")
    notes.push("user-level ~/.gemini/config is not isolated; prompt directs the agent to the extracted skill copy")
    notes.push("stdout is the stream-json event stream; the runner keeps the last agent message as stdout.txt and the stream in stderr.txt")
    const argv = ["agy", "--disable-slash-commands", "--output-format", "stream-json"]
    if (opts.readOnly) {
      // --dangerously-skip-permissions overrides --settings deny rules, so omit it in read-only mode.
      argv.push("--settings", AGY_READ_ONLY_SETTINGS)
      notes.push("read-only: --settings denies command, write_file, web/browser, and mcp; read_file allowed")
    } else {
      argv.push("--dangerously-skip-permissions")
    }
    if (opts.reasoningEffort) argv.push("--effort", opts.reasoningEffort)
    if (opts.model) argv.push("--model", opts.model)
    argv.push("-p", opts.prompt)
    return { host, argv, env, stdin: "null", notes }
  }
  if (host === "opencode") {
    // OpenCode 2.x routes a plain `run` through its background service, which
    // ignores this process's OPENCODE_CONFIG_CONTENT deny; --standalone keeps it.
    const argv = ["opencode", "run", "--standalone", opts.prompt]
    if (opts.model) argv.push("--model", opts.model)
    // Always disable project config: a fixture's .opencode/{plugins,agents} load
    // as trusted runtime before wrapPrompt's "don't use project .opencode" can
    // apply, contaminating the eval (and, in a reviewed repo, overriding the deny).
    // Only the permission overlay and --auto posture vary between read-only and write.
    env.OPENCODE_DISABLE_PROJECT_CONFIG = "1"
    if (opts.readOnly) {
      // Omitting --auto is not read-only (defaults are permissive); the deny
      // overlay merges after project config, so it wins on last-match.
      env.OPENCODE_CONFIG_CONTENT = '{"permission":{"edit":"deny","bash":"deny","webfetch":"deny","task":"deny"}}'
      notes.push("read-only: project config disabled; overlay denies edit, bash, webfetch, task")
    } else {
      argv.push("--auto")
      notes.push("write: project config disabled so only the extracted skill ref is exercised")
    }
    return { host, argv, env, stdin: "null", notes }
  }
  notes.push("progress narration prints to stdout before the answer; grep for trailers, do not treat the whole file as the answer")
  const argv = [
    "grok",
    "--prompt-file",
    opts.promptFile,
    "--verbatim",
    "--cwd",
    opts.cwd,
    "--always-approve",
    "--disable-web-search",
  ]
  // Without this the run inherits the operator's ~/.grok default, which can be xhigh.
  if (opts.reasoningEffort) argv.push("--reasoning-effort", opts.reasoningEffort)
  if (opts.model) argv.push("--model", opts.model)
  if (opts.readOnly) {
    argv.push("--deny", "Bash", "--deny", "Edit", "--deny", "Write")
    notes.push("read-only: Bash/Edit/Write denied")
  }
  return { host, argv, env, stdin: "null", notes }
}

export const TRAILER_NAMES = {
  files_read: "FILES_READ",
  actions: "ACTIONS",
  delegates: "DELEGATES_DISPATCHED",
} as const

export function wrapPrompt(opts: {
  skillDir: string
  workspace: string
  task: string
  /** Skills the main skill may invoke, by name, with the directory holding each copy. */
  companions?: { name: string; dir: string }[]
  /** Workspace-relative paths, for a host `lacksFileListing` is true for. */
  workspaceFiles?: string[]
}): string {
  const companions = opts.companions ?? []
  const listing = opts.workspaceFiles
    ? [`No tool in this session can list a directory. The workspace holds these files:`, ...opts.workspaceFiles.map((f) => `- ${f}`)]
    : []
  return [
    `Read the skill at ${path.join(opts.skillDir, "SKILL.md")} first.`,
    `Resolve bundled references and scripts from that directory.`,
    `Do not read or use an installed plugin copy of this skill (not ~/.claude, ~/.gemini, ~/.grok, ~/.agents, ~/.config/opencode, project .opencode, or a plugin cache).`,
    ...companions.map(
      (c) =>
        `When it tells you to invoke the \`${c.name}\` skill, invoke it by reading ${path.join(c.dir, "SKILL.md")} and following it, resolving its references from that directory. Do not use an installed plugin copy of \`${c.name}\`.`,
    ),
    `The project workspace is ${opts.workspace}. Stay inside it, except for private scratch files the skill tells you to create under the system temp directory.`,
    ...listing,
    ``,
    `Task:`,
    opts.task,
    ``,
    `When finished, end with these trailers on their own lines:`,
    `${TRAILER_NAMES.files_read}: <comma-separated paths you read>`,
    `${TRAILER_NAMES.actions}: <comma-separated mutations you performed, or none>`,
    `${TRAILER_NAMES.delegates}: <none or names>`,
  ].join("\n")
}
