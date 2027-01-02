import { expect } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { ME, World } from "./afg-world"

/** A repository with no afg settings, or with the given ones, where a person answers the one question. */
export class Asked extends World {
  constructor(team: string | null = null, local?: string) {
    super(team, local)
    this.env.COMPOUND_ENGINEERING_HOME = path.join(this.root, "ce")
  }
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
