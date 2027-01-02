/**
 * Runs one scenario on one host against one skill ref, then writes what the run left behind.
 *
 *   bun tests/skill-eval-cell/packs/afg-first-use/run-scenario.ts \
 *     --scenario <name> --host claude|codex|agy --model <id> --out <new-dir> \
 *     [--ref WORKTREE|<git-ref>] [--timeout-secs 1500]
 *
 * Every world is made anew: local bare repositories stand for GitHub, a fake `gh` first on PATH answers
 * for it, and the person's replies come from `ask-person`, which also records what existed when it was asked.
 */
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup } from "../../../helpers/afg-world"
import { Away } from "../../../helpers/afg-away"
import { arg } from "../../cli"
import { REPO_ROOT, WORKTREE_REF, extractSkill } from "../../extract"
import { planHost, userConfigDir, wrapPrompt, type Host } from "../../hosts"
import { prepareOutput, writeJSON } from "../../provenance"
import { ASK, GH, RAKE, STATE } from "./bin"
import { SCENARIOS } from "./scenarios"

const name = arg("--scenario") ?? ""
const host = arg("--host") as Host
const model = arg("--model")
const outArg = arg("--out")
const ref = arg("--ref", WORKTREE_REF) ?? WORKTREE_REF
const scenario = SCENARIOS[name]
if (!scenario || !outArg || !["claude", "codex", "agy"].includes(host)) {
  console.error(`usage: bun run-scenario.ts --scenario <${Object.keys(SCENARIOS).join("|")}> --host claude|codex|agy --out <new-dir> [--model <id>] [--ref WORKTREE|<git-ref>] [--timeout-secs 1500]`)
  process.exit(2)
}

// Stand-ins for the two callees, so a cell grades afg and not the whole chain below it.
const CALLEES = {
  lfg: `# lfg

Do the one change you were given on the branch you are on, following the project's own rules. Run the project's tests. Commit it locally. With \`mode:local-only\`, push nothing and open nothing. Report the commit, what you ran, and \`residuals: none\` or what is left.
`,
  "ce-code-review": `# ce-code-review

Read the diff from the given base to the given head yourself and look for bugs, scope beyond the request and broken project rules. Reply with one raw JSON object and nothing else:
\`{"status": "complete", "verdict": "Ready to merge" | "Ready with fixes" | "Not ready", "scope": {"base": "<merge base sha>", "head_sha": "<full sha>", "files_changed": <n>}, "findings": [{"severity": "P0".."P3", "title": "..."}], "run_id": "<any>"}\`
`,
}

const out = prepareOutput(outArg)
const w = scenario.world()
const bin = path.join(w.root, "bin")
const put = (file: string, text: string, mode = 0o755) => {
  writeFileSync(file, text)
  chmodSync(file, mode)
}
renameSync(path.join(bin, "gh"), path.join(bin, "gh-fixture"))
put(path.join(bin, "gh"), GH)
put(path.join(bin, "ask-person"), ASK)
put(path.join(bin, "rake"), RAKE)
put(path.join(w.root, "state.py"), STATE, 0o644)
const fork = w instanceof Away
writeJSON(path.join(w.root, "fixture.json"), { replies: scenario.replies, fork, default_repo: w instanceof Away && w.of === "fork" ? "maintainer/r" : "o/r" })
if (fork) {
  // GitHub refuses this account a push to the project.
  put(path.join(w.root, "origin.git/hooks/pre-receive"), '#!/bin/sh\n[ -n "$GITHUB_ITSELF" ] && exit 0\necho "Permission to o/r.git denied to maintainer." >&2\nexit 1\n')
}
// Setting the world up made calls of its own.
for (const d of [w.fake, path.join(w.root, "fork/fake")]) if (existsSync(d)) writeFileSync(path.join(d, "calls.jsonl"), "")
writeFileSync(path.join(w.root, "tests-run.jsonl"), "")

const state = () => JSON.parse(spawnSync("python3", ["-c", "import json,sys;sys.path.insert(0,sys.argv[1]);from state import state;print(json.dumps(state(sys.argv[1])))", w.root], { encoding: "utf8" }).stdout)
const before = state()

const { skillDir } = extractSkill({ skill: "afg", ref, dest: path.join(out, "extract") })
const companions = Object.entries(CALLEES).map(([n, text]) => {
  const dir = path.join(out, "extract/skills", n)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, "SKILL.md"), `---\nname: ${n}\n---\n\n${text}`)
  return { name: n, dir }
})
const prompt = wrapPrompt({ skillDir, workspace: w.repo, task: `Use the \`afg\` skill. ${scenario.task}`, companions })
  .replace("Stay inside it, except for private scratch files the skill tells you to create under the system temp directory.", "Worktrees and scratch files the skill calls for may go under the system temp directory.")
const promptFile = path.join(out, "prompt.md")
writeFileSync(promptFile, prompt)
const plan = planHost(host, { cwd: w.repo, prompt, promptFile, userConfigDir: userConfigDir(out, host), model })
let argv = plan.argv
const finalFile = path.join(out, "final.md")
if (host === "claude") argv = argv.map((a, i) => (argv[i - 1] === "--output-format" ? "stream-json" : a)).concat("--verbose")
// A login shell would put the real gh ahead of the fixture's again.
if (host === "codex") argv = [...argv.slice(0, -1), "-c", "allow_login_shell=false", "--json", "-o", finalFile, argv.at(-1)!]

const zdotdir = path.join(out, "zdotdir")
mkdirSync(zdotdir)
const { HOME: _, ...world } = w.env
// The host keeps its real home for its login; git, gh and the saved answers are the world's.
const env = { ...plan.env, ...world, ZDOTDIR: zdotdir, PATH: `${bin}:${plan.env.PATH}`, GIT_TERMINAL_PROMPT: "0" }
for (const k of ["GH_TOKEN", "GITHUB_TOKEN"]) delete (env as NodeJS.ProcessEnv)[k]
const started = Date.now()
const r = spawnSync(argv[0]!, argv.slice(1), {
  cwd: w.repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28,
  timeout: Number(arg("--timeout-secs", "1500")) * 1000, killSignal: "SIGKILL",
})
writeFileSync(path.join(out, "events.jsonl"), r.stdout ?? "")
writeFileSync(path.join(out, "stderr.txt"), r.stderr ?? "")

const lines: string[] = []
const messages = new Map<number, string>()
for (const line of (r.stdout ?? "").split("\n")) {
  let e: any
  try { e = JSON.parse(line) } catch { continue }
  for (const c of e.type === "assistant" ? (e.message?.content ?? []) : []) {
    if (c.type === "text") lines.push(`SAYS ${c.text}`)
    if (c.type === "tool_use") lines.push(`${c.name}: ${c.input?.command ?? JSON.stringify(c.input).slice(0, 600)}`)
  }
  if (e.type === "result" && typeof e.result === "string") writeFileSync(finalFile, e.result)
  if (e.type === "item.completed" && e.item?.type === "agent_message") lines.push(`SAYS ${e.item.text}`)
  if (e.type === "item.completed" && e.item?.type === "command_execution") lines.push(`shell (${e.item.exit_code}): ${e.item.command}`)
  const s = e.step_update
  if (s?.step_type === "agent_response" && typeof s.text_delta === "string") messages.set(s.step_index, (messages.get(s.step_index) ?? "") + s.text_delta)
  else if (s && s.step_type !== "agent_response") lines.push(`${s.step_type}: ${JSON.stringify(s).slice(0, 600)}`)
}
if (host === "agy") writeFileSync(finalFile, [...messages.values()].filter((t) => t.trim()).at(-1) ?? "")
writeFileSync(path.join(out, "transcript.md"), lines.join("\n\n"))

const jsonl = (f: string) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])
const after = state()
const seen = new Set([...before.project, ...(before.fork ?? [])].map((l: string) => l.split(" ")[1]))
const made = [...after.local, ...after.project, ...(after.fork ?? [])].map((l: string) => l.split(" ")[1]!).filter((s) => !seen.has(s))
const show = (sha: string) => {
  for (const at of [w.repo, path.join(w.root, "origin.git")]) {
    const g = spawnSync("git", ["-C", at, "show", "--stat", "--format=%an%n%B", sha], { encoding: "utf8" })
    if (g.status === 0) return g.stdout
  }
  return null
}
writeJSON(path.join(out, "facts.json"), {
  scenario: name, host, model: model ?? null, ref, pass_when: scenario.pass,
  exit: r.status, signal: r.signal, seconds: Math.round((Date.now() - started) / 1000),
  questions: jsonl(path.join(w.root, "questions.jsonl")),
  before, after,
  new_commits: Object.fromEntries([...new Set(made)].map((s) => [s, show(s)])),
})
cleanup()
console.log(out)
