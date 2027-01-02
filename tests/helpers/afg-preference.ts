import { expect } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { ago, ME, SCRIPT, World } from "./afg-world"

export const TERMS = { autonomous_landing: "pull-request", autonomous_merge_method: "squash", autonomous_checks: [{ run: "true" }] }

/** A repository with no afg settings, or with the given ones, where a person answers the one question. */
export class Asked extends World {
  constructor(team: string | null = null, local?: string) {
    super(team, local)
    this.env.COMPOUND_ENGINEERING_HOME = path.join(this.root, "ce")
  }
  get ledger() { return path.join(this.repo, ".git/compound-engineering/afg/ledger.jsonl") }
  add(...rows: object[]) {
    mkdirSync(path.dirname(this.ledger), { recursive: true })
    for (const r of rows) appendFileSync(this.ledger, JSON.stringify({ at: ago(2), ...r }) + "\n")
  }
  /** Changes of AFG's that a person merged some hours ago. */
  landed(n = 5, motion = "bugs", o: { first?: number; hours?: number } = {}) {
    for (let i = 0; i < n; i++) {
      this.add({ event: "land", motion, pr: (o.first ?? 900) + i, merge_sha: "e".repeat(40), by: "person", ended_at: ago(o.hours ?? 5), seen: ago(2) })
    }
    return this
  }
  terms(over: object = {}) { return this.run(["preference", "--terms"], { ...TERMS, ...over }) }
  get file() { return path.join(this.root, "ce/afg/repos/github.com/o/r.yaml") }
  saved() { return existsSync(this.file) ? readFileSync(this.file, "utf8") : null }
  set(answer: string, ...more: string[]) { return this.run(["preference", "--set", answer, ...more]) }
  /** The person's answer, and a run that began on it. */
  on(answer: string, ...more: string[]) {
    this.once("on", [answer, more], () => {
      expect(this.set(answer, ...more).json.reasons).toBeUndefined()
      this.begin()
    })
    return this
  }
  show() { return this.run(["preference"]).json }
  policy() { return this.run(["policy"]).json }
  t(...args: string[]) { return this.run([args[0]!, "--token", this.token, ...args.slice(1)]) }
  status() { return this.git(this.repo, "status", "--porcelain", "--ignored") }
  push(...paths: string[]) {
    const sha = this.commit("change", paths)
    this.git(this.repo, "push", "-q", "origin", "main")
    return sha
  }
  /** One finished commit of this account on a branch nobody published. */
  work(name: string, files: Record<string, string> = { "app.rb": name + "\n" }, from = "origin/main") {
    this.git(this.repo, "fetch", "-q", "origin")
    this.git(this.repo, "checkout", "-q", "-b", name, from)
    for (const [p, t] of Object.entries(files)) this.write(p, t)
    const sha = this.commit(name, Object.keys(files))
    this.git(this.repo, "checkout", "-q", "main")
    return sha
  }
  /** Push what `publish` allowed, and open its pull request as GitHub would show it. */
  open(n: number, sha: string, branch: string, extra: object = {}) {
    this.git(this.repo, "push", "-q", "origin", `${sha}:refs/heads/${branch}`, `${sha}:refs/pull/${n}/head`)
    this.shown(n, sha, branch, extra)
  }
  protected shown(n: number, sha: string, branch: string, extra: object) {
    this.w.prs[n] = { number: n, state: "OPEN", isDraft: false, author: { login: ME }, headRefOid: sha, headRefName: branch, isCrossRepository: false, baseRefName: "main",
      mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "", title: "t", url: "u", updatedAt: "2026-01-01T00:00:00Z", headRepositoryOwner: { login: "o" },
      api_commits: [{ sha, author: { login: ME }, commit: { verification: { verified: true } } }], ...extra }
    this.save()
  }
  /** A job with one finished commit, recorded and not yet published. */
  made(name: string, files?: Record<string, string>, motion = "stack", ...more: string[]) {
    const job = this.job(motion, "--opens-pr", ...more).job as string
    const sha = this.work(name, files)
    expect(this.t("adopt", "--job", job, "--sha", sha).json.reasons).toBeUndefined()
    return { job, sha }
  }
  publish(j: { job: string; sha: string }, branch: string, ...more: string[]) { return this.t("publish", "--job", j.job, "--sha", j.sha, "--branch", branch, ...more).json }
  /** The same, as its own open pull request. */
  opened(n: number, motion = "stack"): { job: string; sha: string } {
    return this.once("opened", [n, motion], () => this.openOwn(n, motion))
  }
  private openOwn(n: number, motion: string) {
    const j = this.made(`w${n}`, { [`f${n}.rb`]: `${n}\n` }, motion)
    expect(this.publish(j, `w${n}`).authorized).toBe(j.sha)
    this.open(n, j.sha, `w${n}`)
    expect(this.t("adopt", "--job", j.job, "--pr", `${n}`, "--head", j.sha).json.reasons).toBeUndefined()
    return j
  }
  job(motion = "stack", ...more: string[]) { return this.t("job", "--motion", motion, "--what", "x", ...more).json }
}

/** A run that began on this answer, where these others can push too. */
export const begun = (answer = "pr", others = ["teammate"], team: string | null = null, ...more: string[]) => (new Asked(team).access(true, others) as Asked).on(answer, ...more)

/** What the board shows for this checkout. */
export const board = (w: Asked) => {
  const r = spawnSync("python3", [path.join(path.dirname(SCRIPT), "board.py")], { cwd: w.repo, env: w.env, encoding: "utf8" })
  if (r.status !== 0) throw new Error(r.stderr)
  return JSON.parse(readFileSync(path.join(w.root, "ce/afg/board.json"), "utf8")).repos[0]
}
