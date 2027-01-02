import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { World } from "./afg-world"

/** A repository with no afg settings, or with the given ones, where a person answers the one question. */
export class Asked extends World {
  constructor(team: string | null = null, local?: string) {
    super(team, local)
    this.env.COMPOUND_ENGINEERING_HOME = path.join(this.root, "ce")
  }
  get file() { return path.join(this.root, "ce/afg/repos/github.com/o/r.yaml") }
  saved() { return existsSync(this.file) ? readFileSync(this.file, "utf8") : null }
  set(answer: string, ...more: string[]) { return this.run(["preference", "--set", answer, ...more]) }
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
  job(motion = "stack", ...more: string[]) { return this.t("job", "--motion", motion, "--what", "x", ...more).json }
}
