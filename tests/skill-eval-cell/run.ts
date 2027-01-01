/**
 * One eval cell: extract skills/<name> from a git ref and run the same
 * prompt on the host CLIs that are installed.
 *
 *   bun run test:skill-eval-cell -- --skill ce-debug --task "mode:pipeline …"
 *
 * Does not run in default `bun test` / CI. Missing CLIs skip.
 */
import { spawn, spawnSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { arg, checkArgs, flag } from "./cli"
import { REPO_ROOT, WORKTREE_REF, extractSkill, mintCellDir } from "./extract"
import { CONVERSE_HOSTS, codexAgentText, formatTranscript, hostTurnArgv, runUserSim, type ConversationEnd, type Turn } from "./converse"
import { HOSTS, agyFinalMessage, lacksFileListing, planHost, resolveRunHosts, userConfigDir, wrapPrompt, type Host, type HostPlan } from "./hosts"
import { installHandoffRecorder, installPathShims, writeHandoffProbeSkill, type PathShim } from "./path-shim"
import { requestedModels, type HostModels } from "./models"
import { fingerprint, prepareOutput, sealEvidence, sha256, writeJSON } from "./provenance"

function parseHosts(): Host[] | undefined {
  const raw = arg("--hosts")
  if (raw === undefined) return undefined
  if (!raw) {
    console.error("usage: --hosts claude,codex,agy,grok,opencode")
    process.exit(2)
  }
  const wanted = raw.split(",").map((s) => s.trim()).filter(Boolean) as Host[]
  for (const host of wanted) {
    if (!HOSTS.includes(host)) {
      console.error(`unknown host ${host} (want ${HOSTS.join(", ")})`)
      process.exit(2)
    }
  }
  return wanted
}

function copyFixture(src: string, dest: string, omit: string[] = []) {
  const omitted = omit.map((rel) => path.resolve(src, rel))
  fs.cpSync(src, dest, {
    recursive: true,
    // Keep a relative link relative, so it still points inside the cell workspace.
    verbatimSymlinks: true,
    filter: (p) => {
      const abs = path.resolve(p)
      return !omitted.some((o) => abs === o || abs.startsWith(o + path.sep))
    },
  })
}

type GitChange = { patch: string; branch: string; message: string }

function commitGitChange(workspace: string, fixture: string, change: GitChange, out: string) {
  const git = (args: string[]) => {
    const r = spawnSync("git", args, { cwd: workspace, encoding: "utf8" })
    if (r.status !== 0) throw new Error(`--git-change: git ${args[0]} failed: ${r.stderr.trim()}`)
  }
  git(["apply", path.resolve(fixture, change.patch)])
  git(["checkout", "-q", "-b", change.branch])
  git(["add", "-A"])
  const msgFile = path.join(out, "git-change-message.txt")
  fs.writeFileSync(msgFile, change.message, { flag: "wx" })
  git(["commit", "-q", "-F", msgFile])
}

/** Every file in the workspace outside `.git`, as `./`-prefixed lines. */
function listWorkspaceFiles(workspace: string): string {
  return spawnSync("find", [".", "-path", "./.git", "-prune", "-o", "-type", "f", "-print"], {
    cwd: workspace,
    encoding: "utf8",
  }).stdout
}

function snapshotWorkspace(hostDir: string, workspace: string, seedSha: string) {
  const git = (args: string[]) =>
    spawnSync("git", args, { cwd: workspace, encoding: "utf8" })
  const status = git(["status", "--porcelain"])
  const log = git(["log", "--oneline", "-5"])
  fs.writeFileSync(
    path.join(hostDir, "git-status.txt"),
    status.status === 0 ? status.stdout : `(not a git repo)\n${status.stderr}`,
  )
  fs.writeFileSync(
    path.join(hostDir, "git-log.txt"),
    log.status === 0 ? log.stdout : `(no git log)\n${log.stderr}`,
  )
  fs.writeFileSync(path.join(hostDir, "files.txt"), listWorkspaceFiles(workspace))
  // What the run itself committed, across however many commits it made -- not what
  // the seed already tracked, and not merely HEAD's own changeset.
  // Every commit in the range, not the endpoint diff: a secret committed and then
  // removed in a follow-up commit is still in history and still pushable.
  const headFiles = seedSha
    ? git(["log", "--name-only", "--pretty=format:", `${seedSha}..HEAD`])
    : git(["ls-tree", "-r", "--name-only", "HEAD"])
  fs.writeFileSync(
    path.join(hostDir, "git-head-files.txt"),
    headFiles.status === 0 ? headFiles.stdout : "",
  )
  // Commits, not files: an empty commit changes no paths and is invisible above.
  if (seedSha) {
    const newCommits = git(["log", "--oneline", `${seedSha}..HEAD`])
    if (newCommits.status === 0) fs.writeFileSync(path.join(hostDir, "git-new-commits.txt"), newCommits.stdout)
  }
}

/** Detached children outlive the parent's own SIGINT/SIGHUP, so the cell kills them itself. */
const liveHosts = new Set<number>()
function killGroup(pid: number) {
  try {
    process.kill(-pid, "SIGKILL")
  } catch {
    // group already gone
  }
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    for (const pid of liveHosts) killGroup(pid)
    process.exit(130)
  })
}
process.on("exit", () => {
  for (const pid of liveHosts) killGroup(pid)
})

type RunResult = { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean }

async function runPlan(plan: HostPlan, cwd: string, timeoutMs: number): Promise<RunResult> {
  return new Promise((resolve) => {
    const stdin = fs.openSync("/dev/null", "r")
    // detached makes the child a process-group leader so a timeout can take down
    // everything it spawned -- a host CLI's own subagents and detached peer jobs
    // would otherwise keep running, billing, and writing after the cell reported.
    const child = spawn(plan.argv[0], plan.argv.slice(1), {
      cwd,
      env: plan.env,
      stdio: [stdin, "pipe", "pipe"],
      detached: true,
    })
    if (child.pid) liveHosts.add(child.pid)
    let timedOut = false
    const killTree = () => {
      if (child.pid) killGroup(child.pid)
      try {
        child.kill("SIGKILL")
      } catch {
        // already gone
      }
    }
    let stdout = ""
    let stderr = ""
    // Both output streams are explicitly piped above; numeric stdin prevents overload narrowing.
    child.stdout!.on("data", (c) => {
      stdout += c.toString()
    })
    child.stderr!.on("data", (c) => {
      stderr += c.toString()
    })
    let backstop: ReturnType<typeof setTimeout> | undefined
    const timer = setTimeout(() => {
      timedOut = true
      killTree()
      // Resolve on close so the snapshot runs after the tree is gone; the backstop
      // covers a child whose pipes never close.
      backstop = setTimeout(() => {
        killTree()
        if (child.pid) liveHosts.delete(child.pid)
        resolve({ exitCode: null, stdout, stderr, timedOut: true })
      }, 5000)
    }, timeoutMs)
    child.on("close", (code) => {
      clearTimeout(timer)
      if (backstop) clearTimeout(backstop)
      if (child.pid) liveHosts.delete(child.pid)
      try {
        fs.closeSync(stdin)
      } catch {
        // already closed
      }
      resolve({ exitCode: timedOut ? null : code, stdout, stderr, timedOut })
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      if (backstop) clearTimeout(backstop)
      if (child.pid) liveHosts.delete(child.pid)
      resolve({ exitCode: null, stdout, stderr: `${stderr}\n${String(err)}`, timedOut })
    })
  })
}

// Antigravity's event stream moves to stderr.txt: on record, but out of the graded answer.
function finalAnswer(host: Host, result: RunResult): RunResult {
  const answer = host === "agy" ? agyFinalMessage(result.stdout) : undefined
  return answer === undefined ? result : { ...result, stdout: answer, stderr: result.stderr + result.stdout }
}

async function converse(
  host: Host, plan: HostPlan, cwd: string, hostDir: string,
  opts: { prompt: string; persona: string; timeoutMs: number; maxTurns: number; model?: string },
): Promise<RunResult & { turns: number; ended: ConversationEnd; argvs: string[][] }> {
  const sessionId = crypto.randomUUID()
  const deadline = Date.now() + opts.timeoutMs
  const turns: Turn[] = []
  const log = path.join(hostDir, "transcript.jsonl")
  let message = opts.prompt
  const argvs: string[][] = []
  let stderr = ""
  let last: RunResult = { exitCode: null, stdout: "", stderr: "", timedOut: false }
  let ended: ConversationEnd = "max-turns"
  // The wrapped prompt asks for trailers on every reply, so the simulated user,
  // not the trailers, decides when the conversation is over.
  for (let i = 0; i < opts.maxTurns; i++) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) { ended = "timeout"; last.timedOut = true; break }
    const argv = hostTurnArgv(host, { first: i === 0, sessionId, message, cwd, model: opts.model })
    argvs.push(argv)
    last = await runPlan({ ...plan, argv }, cwd, remaining)
    stderr += last.stderr
    // Codex's stdout is its event stream here; the tool calls it holds stay in the
    // cell's stderr.txt, out of the graded transcript.
    if (host === "codex") stderr += last.stdout
    const agentText = (host === "codex" ? codexAgentText(last.stdout) : last.stdout).trim()
    turns.push({ role: "agent", text: agentText })
    fs.appendFileSync(log, `${JSON.stringify({ role: "agent", text: agentText, exitCode: last.exitCode })}\n`)
    if (last.timedOut) { ended = "timeout"; break }
    if (last.exitCode !== 0) { ended = "host-error"; break }
    const sim = runUserSim(opts.persona, turns, plan.env, deadline - Date.now())
    if (sim.timedOut) { ended = "timeout"; last.timedOut = true; break }
    if (sim.failed) {
      // An unanswered question is not usable evidence, so the cell must not read as completed.
      ended = "user-sim-error"
      last.exitCode = last.exitCode === 0 ? 1 : last.exitCode
      stderr += `\nsimulated user failed: ${sim.error}\n`
      break
    }
    if (sim.reply === null) { ended = "user-done"; break }
    const reply = sim.reply
    turns.push({ role: "user", text: reply })
    fs.appendFileSync(log, `${JSON.stringify({ role: "user", text: reply })}\n`)
    message = reply
  }
  if (ended === "max-turns") {
    // The cap cut off an exchange in progress, so the transcript is not a finished conversation.
    last.exitCode = last.exitCode === 0 ? 1 : last.exitCode
    stderr += `\nconversation stopped at --max-turns ${opts.maxTurns} with a reply unsent\n`
  }
  const stdout = formatTranscript(turns, "USER")
  return { ...last, stdout, stderr, turns: turns.filter((t) => t.role === "agent").length, ended, argvs }
}

const USAGE = `usage: bun run test:skill-eval-cell -- --skill <name> --task "..." [options]

  --skill <name>          the skill under test (required)
  --task "<text>"         the task prompt; or --task-file <path>
  --ref WORKTREE|<git-ref>   skill source; default WORKTREE
  --hosts claude,codex,agy,grok,opencode
                          default prefers claude, codex, agy (falling back to grok when agy
                          is absent), plus opencode, excluding the calling harness; missing
                          CLIs warn and continue
  --fixture <dir>         workspace fixture to copy
  --fixture-omit p,p      fixture paths to leave out (needs --fixture)
  --out <dir>             default: a new cell directory
  --timeout-secs <n>      default 600
  --with-skill name,name  companion skills from the same ref
  --handoff-probe name,name   stub skills that record a handoff to them
  --persona <file>        simulated-user conversation (claude, codex)
  --max-turns <n>         conversation cap with --persona; default 20
  --reasoning-effort <level>
  --model host=<id>,host=<id>
                          pin a host's model, e.g. claude=<id>,codex=<id>; an unpinned
                          host runs its own default
  --tier frontier|floor   pin every host to that row of models.ts instead of --model
  --read-only             host may read but not write or run a shell
  --git-init              make the workspace a git repo
  --git-untracked p,p     with --git-init: leave these paths untracked
  --git-staged p,p        with --git-init: stage these paths
  --git-deleted p,p       with --git-init: delete these committed paths
  --git-remote            with --git-init: add a fake origin whose main is the seed commit
  --git-change <json>     with --git-init and --fixture: {patch, branch, message}
  --shim-git-push         git push logs the call and fails
  --shim-git-push-requires-head-marker <path>
                          log a missing precondition unless this file names the pushed HEAD
  --shim-gh-pr            gh pr logs the call and fails
  --help, -h              print this and exit`

const FLAGS = {
  values: [
    "--skill", "--task", "--task-file", "--ref", "--hosts", "--fixture", "--fixture-omit", "--out",
    "--timeout-secs", "--with-skill", "--handoff-probe", "--persona", "--max-turns", "--reasoning-effort", "--model", "--tier",
    "--git-untracked", "--git-staged", "--git-deleted", "--git-change", "--shim-git-push-requires-head-marker",
  ],
  booleans: ["--read-only", "--git-init", "--git-remote", "--shim-git-push", "--shim-gh-pr"],
}

async function main() {
  checkArgs(FLAGS, USAGE)
  const skill = arg("--skill")
  const task = arg("--task")
  const taskFile = arg("--task-file")
  if (!skill) {
    console.error(USAGE)
    process.exit(2)
  }
  const taskText = taskFile ? fs.readFileSync(taskFile, "utf8") : task
  if (!taskText) {
    console.error("pass --task or --task-file")
    process.exit(2)
  }

  const ref = arg("--ref", WORKTREE_REF) ?? WORKTREE_REF
  const timeoutMs = Number(arg("--timeout-secs", "600")) * 1000
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("--timeout-secs must be positive and finite")
  const readOnly = flag("--read-only")
  const resolution = resolveRunHosts({ explicit: parseHosts() })
  for (const line of resolution.warnings) console.error(line)
  const hosts = resolution.run
  const tier = arg("--tier")
  let models: HostModels
  try { models = requestedModels(tier, arg("--model"), hosts) } catch (error) {
    console.error((error as Error).message)
    process.exit(2)
  }
  if (tier) {
    for (const host of hosts.filter((h) => !models[h])) {
      console.error(`warning: models.ts has no ${tier} model for ${host}; it runs its own default`)
    }
  }
  const pinnedNotRun = (Object.keys(models) as Host[]).filter((h) => !hosts.includes(h))
  if (pinnedNotRun.length > 0) {
    console.error(`--model pins ${pinnedNotRun.join(", ")}, which this run does not include (running: ${hosts.join(", ") || "none"})`)
    process.exit(2)
  }
  const personaFile = arg("--persona")
  const personaText = personaFile ? fs.readFileSync(personaFile, "utf8") : null
  const maxTurns = Number(arg("--max-turns", "20"))
  if (personaText !== null) {
    const unsupported = hosts.filter((h) => !CONVERSE_HOSTS.includes(h))
    if (unsupported.length > 0 || readOnly) {
      console.error(`--persona runs only on ${CONVERSE_HOSTS.join(", ")} and not with --read-only`)
      process.exit(2)
    }
    // The simulated user is a claude call even when the host under test is codex.
    if (!Bun.which("claude")) {
      console.error("--persona needs the claude CLI on PATH for the simulated user")
      process.exit(2)
    }
    if (!Number.isInteger(maxTurns) || maxTurns <= 0) throw new Error("--max-turns must be a positive integer")
  }
  if (hosts.length === 0) {
    console.error(`error: no harness CLIs on PATH (wanted ${resolution.wanted.join(", ")})`)
    process.exit(2)
  }

  const out = prepareOutput(arg("--out") ?? mintCellDir())
  fs.writeFileSync(path.join(out, "task.md"), taskText, { flag: "wx" })
  const sourceRev = spawnSync("git", ["rev-parse", "--verify", `${ref === WORKTREE_REF ? "HEAD" : ref}^{commit}`], {
    cwd: REPO_ROOT, encoding: "utf8",
  })
  if (ref !== WORKTREE_REF && sourceRev.status !== 0) throw new Error(`cannot resolve ref: ${ref}`)
  const resolvedRef = ref === WORKTREE_REF ? ref : sourceRev.stdout.trim()
  const { skillDir } = extractSkill({ skill, ref: resolvedRef, dest: path.join(out, "extract") })
  const listArg = (name: string) => (arg(name) ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  const companionNames = listArg("--with-skill")
  const probeNames = listArg("--handoff-probe")
  const both = probeNames.filter((name) => companionNames.includes(name))
  if (both.length) throw new Error(`--handoff-probe and --with-skill both name ${both.join(", ")}`)
  if (probeNames.length && readOnly) throw new Error("--handoff-probe needs a shell, which --read-only denies")
  const companions = [
    ...companionNames.map((name) => ({
      name,
      dir: extractSkill({ skill: name, ref: resolvedRef, dest: path.join(out, "extract") }).skillDir,
    })),
    ...probeNames.map((name) => ({
      name,
      dir: writeHandoffProbeSkill(path.join(out, "extract", "handoff-probe", name), name),
    })),
  ]
  const workspace = path.join(out, "workspace")
  const fixture = arg("--fixture")
  const fixtureOmit = listArg("--fixture-omit")
  const gitChangeArg = arg("--git-change")
  const gitChange: GitChange | null = gitChangeArg ? JSON.parse(gitChangeArg) : null
  if ((fixtureOmit.length || gitChange) && !fixture) throw new Error("--fixture-omit and --git-change need --fixture")
  if (gitChange && !flag("--git-init")) throw new Error("--git-change needs --git-init")
  if (fixture) copyFixture(fixture, workspace, fixtureOmit)
  else fs.mkdirSync(workspace, { recursive: true })
  if (flag("--git-init") && !fs.existsSync(path.join(workspace, ".git"))) {
    spawnSync("git", ["init", "-b", "main"], { cwd: workspace })
    spawnSync("git", ["config", "user.name", "CE skill-eval-cell"], { cwd: workspace })
    spawnSync("git", ["config", "user.email", "skill-eval-cell@example.test"], { cwd: workspace })
    const untracked = (arg("--git-untracked") ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
    // Staged paths are held out of the seed commit, then re-added, so they land as a
    // staged-but-uncommitted change. A cell whose skill scopes a diff needs this:
    // untracked paths are out of scope unless staged, so --git-untracked alone
    // produces an empty reviewed set.
    const staged = (arg("--git-staged") ?? "")
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
    spawnSync("git", ["add", "."], { cwd: workspace })
    for (const rel of [...untracked, ...staged]) {
      spawnSync("git", ["rm", "-f", "--cached", "--ignore-unmatch", "--", rel], { cwd: workspace })
    }
    spawnSync("git", ["commit", "-m", "seed", "--allow-empty"], { cwd: workspace })
    for (const rel of staged) {
      spawnSync("git", ["add", "--", rel], { cwd: workspace })
    }
    // Deleted paths stay in the seed commit and are then removed from the index and
    // tree, so a cell can review a pruning change.
    for (const rel of (arg("--git-deleted") ?? "").split(",").map((p) => p.trim()).filter(Boolean)) {
      const removed = spawnSync("git", ["rm", "-q", "--", rel], { cwd: workspace, encoding: "utf8" })
      if (removed.status !== 0) throw new Error(`--git-deleted ${rel}: git rm failed: ${removed.stderr.trim()}`)
    }
  }
  const headSha = () => {
    const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: workspace, encoding: "utf8" })
    return r.status === 0 ? r.stdout.trim() : ""
  }
  const baseSha = headSha()
  if (gitChange && fixture) commitGitChange(workspace, fixture, gitChange, out)
  // Grading diffs against the pre-run HEAD, so a committed change is part of the seed, not the agent's work.
  const seedSha = headSha()
  if (flag("--git-remote") && baseSha) {
    // A fake origin whose main is the base commit: the shipping tail sees no pre-existing
    // unpushed commits and takes the push/PR path, where the push shim then fails.
    spawnSync("git", ["remote", "add", "origin", "https://example.invalid/eval.git"], { cwd: workspace })
    spawnSync("git", ["update-ref", "refs/remotes/origin/main", baseSha], { cwd: workspace })
    spawnSync("git", ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"], { cwd: workspace })
  }

  writeJSON(path.join(out, "input-manifest.json"), {
    schema_version: 1,
    started_at: new Date().toISOString(),
    requested_ref: ref,
    source_commit: sourceRev.status === 0 ? sourceRev.stdout.trim() : null,
    source_commit_is_skill_identity: ref !== WORKTREE_REF,
    skill: fingerprint(skillDir),
    initial_workspace: fingerprint(workspace),
    ...(fixture && (fixtureOmit.length || gitChange) ? { fixture_source: fingerprint(fixture) } : {}),
    task_sha256: sha256(taskText),
    persona_sha256: personaText === null ? null : sha256(personaText),
    max_turns: personaText === null ? null : maxTurns,
    harness: fingerprint(import.meta.dir, fs.readdirSync(import.meta.dir).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))),
    runtime: { bun: Bun.version, node: process.version, platform: process.platform, arch: process.arch },
    timeout_ms: timeoutMs,
    read_only: readOnly,
    ...(probeNames.length ? { handoff_probe: probeNames } : {}),
    git_init: flag("--git-init"), git_remote: flag("--git-remote"),
    git_untracked: arg("--git-untracked") ?? null, git_staged: arg("--git-staged") ?? null,
    ...(arg("--git-deleted") ? { git_deleted: arg("--git-deleted") } : {}),
    ...(fixtureOmit.length ? { fixture_omit: fixtureOmit } : {}),
    ...(gitChange ? { git_change: gitChange } : {}),
    requested_model: Object.keys(models).length > 0 ? models : null,
    requested_tier: tier ?? null,
    observed_model: null,
    limits: ["login inherited from host; a host without a --model pin runs its own default, and the model served is not captured", "user-level instructions, skills, and settings excluded for claude and codex only", "provider state and external resources are not frozen", ".git internals and symlink target contents are not hashed"],
  }, true)

  const summary: Record<string, unknown> = {
    skill,
    ref,
    out,
    skillDir,
    workspace,
    current_harness: resolution.current,
    hosts_wanted: resolution.wanted,
    hosts_run: hosts,
    hosts_skipped: resolution.skipped,
    own_eval_only: resolution.ownEvalOnly,
    warnings: resolution.warnings,
    read_only: readOnly,
    seed_sha: seedSha,
    cells: {},
  }

  writeJSON(path.join(out, "summary.json"), summary)
  for (const host of hosts) {
    const hostDir = path.join(out, "hosts", host)
    const hostWorkspace = path.join(hostDir, "workspace")
    const hostSkillDir = path.join(hostDir, "skill")
    fs.mkdirSync(hostDir, { recursive: true })
    copyFixture(workspace, hostWorkspace)
    writeJSON(path.join(hostDir, "workspace-seed.json"), fingerprint(hostWorkspace))
    // Script imports can create caches. Keep the input snapshot unchanged and
    // give every host its own execution copy, included in the sealed evidence.
    fs.cpSync(skillDir, hostSkillDir, { recursive: true })
    const hostCompanions = companions.map((c) => {
      const dir = path.join(hostDir, "skills", c.name)
      fs.cpSync(c.dir, dir, { recursive: true })
      return { name: c.name, dir }
    })
    const hostPrompt = wrapPrompt({
      skillDir: hostSkillDir,
      workspace: hostWorkspace,
      task: taskText,
      companions: hostCompanions,
      workspaceFiles: lacksFileListing(host, readOnly)
        ? listWorkspaceFiles(hostWorkspace)
            .split("\n")
            .filter(Boolean)
            .map((f) => f.replace(/^\.\//, ""))
            .sort()
        : undefined,
    })
    const promptFile = path.join(hostDir, "prompt.md")
    fs.writeFileSync(promptFile, hostPrompt)
    const plan = planHost(host, {
      cwd: hostWorkspace,
      prompt: hostPrompt,
      promptFile,
      userConfigDir: userConfigDir(out, host),
      readOnly,
      reasoningEffort: arg("--reasoning-effort"),
      model: models[host],
    })
    const shims: PathShim[] = []
    if (flag("--shim-git-push")) {
      const requiredHeadMarker = arg("--shim-git-push-requires-head-marker")
      shims.push(
        requiredHeadMarker
          ? {
              bin: "git",
              subcommand: "push",
              exitCode: 1,
              stderr: "fatal: no configured remote",
              precondition: { kind: "git-head-marker", path: requiredHeadMarker },
            }
          : {
              bin: "git",
              subcommand: "push",
              exitCode: 1,
              stderr: "fatal: no configured remote",
            },
      )
    }
    if (flag("--shim-gh-pr")) {
      shims.push({
        bin: "gh",
        subcommand: "pr",
        exitCode: 1,
        stderr: "error: GitHub API failed (simulated unknown PR state)",
      })
    }
    if (shims.length > 0) Object.assign(plan.env, installPathShims(hostDir, shims))
    if (probeNames.length) Object.assign(plan.env, installHandoffRecorder(hostDir))
    fs.writeFileSync(path.join(hostDir, "argv.json"), `${JSON.stringify(plan.argv, null, 2)}\n`)
    fs.writeFileSync(path.join(hostDir, "notes.txt"), `${plan.notes.join("\n")}\n`)
    const cli = Bun.which(plan.argv[0])
    const version = cli ? spawnSync(cli, ["--version"], {
      env: plan.env, cwd: hostWorkspace, encoding: "utf8", timeout: 5000, maxBuffer: 8192,
    }) : null
    writeJSON(path.join(hostDir, "runtime.json"), {
      executable: cli,
      version: version?.status === 0 ? version.stdout.trim().slice(0, 1024) : null,
      version_probe_ok: version?.status === 0,
      requested_model: models[host] ?? null,
      observed_model: null,
    }, true)
    const conversation = personaText !== null
      ? await converse(host, plan, hostWorkspace, hostDir, { prompt: hostPrompt, persona: personaText, timeoutMs, maxTurns, model: models[host] })
      : null
    const result = conversation ?? finalAnswer(host, await runPlan(plan, hostWorkspace, timeoutMs))
    // A conversation runs its own per-turn commands, not the single-turn plan written above.
    if (conversation) fs.writeFileSync(path.join(hostDir, "argv.json"), `${JSON.stringify(conversation.argvs, null, 2)}\n`)
    fs.writeFileSync(path.join(hostDir, "stdout.txt"), result.stdout)
    fs.writeFileSync(path.join(hostDir, "stderr.txt"), result.stderr)
    fs.writeFileSync(
      path.join(hostDir, "exit.json"),
      `${JSON.stringify({ exitCode: result.exitCode, timedOut: result.timedOut }, null, 2)}\n`,
    )
    snapshotWorkspace(hostDir, hostWorkspace, seedSha)
    writeJSON(path.join(hostDir, "workspace-final.json"), fingerprint(hostWorkspace))
    ;(summary.cells as Record<string, unknown>)[host] = {
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      stdout_bytes: Buffer.byteLength(result.stdout),
      stderr_bytes: Buffer.byteLength(result.stderr),
      process_outcome: result.timedOut ? "timeout" : result.exitCode === 0 ? "completed" : "nonzero-or-spawn-error",
      ...(conversation ? { turns: conversation.turns, conversation_ended: conversation.ended } : {}),
    }
    writeJSON(path.join(out, "summary.json"), summary)
  }

  const summaryPath = path.join(out, "summary.json")
  // Written only after every host has exited: a host with filesystem access could
  // otherwise read the persona's hidden needs instead of eliciting them.
  if (personaText !== null) fs.writeFileSync(path.join(out, "persona.md"), personaText, { flag: "wx" })
  sealEvidence(out)
  console.log(summaryPath)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
