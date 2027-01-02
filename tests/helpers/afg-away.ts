import { expect } from "bun:test"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Asked } from "./afg-preference"
import { ME, SCRIPT } from "./afg-world"

// o/r is the project, as in every world. maintainer/r is this account's fork, a second world of its own, so each keeps its own calls.
const TWO = `#!/usr/bin/env python3
import json, os, re, subprocess, sys
a, root = sys.argv[1:], os.path.dirname(os.environ["FAKE_GH_DIR"])
real, state = os.path.join(root, "bin", "gh-one"), os.path.join(root, "fork.json")
s = json.load(open(state))
def out(o): print(json.dumps(o)); sys.exit(0)
def log(d): open(os.path.join(d, "calls.jsonl"), "a").write(json.dumps(a) + "\\n")
NAME = re.compile(r"(^|repos/|github.com/)${ME}/r(?=$|[/?])")
if a[:3] == ["api", "-X", "POST"] and a[3] == "repos/o/r/forks":
    log(os.environ["FAKE_GH_DIR"])
    if s.get("refused"): print("gh: Forking is disabled (HTTP 403)", file=sys.stderr); sys.exit(1)
    subprocess.run(["git", "clone", "-q", "--bare", os.path.join(root, "origin.git"), os.path.join(root, "fork", "origin.git")], check=True)
    json.dump({**s, "exists": True}, open(state, "w"))
    out({"full_name": "${ME}/r"})
if not any(NAME.search(x) for x in a): os.execv(real, ["gh", *a])
d = os.path.join(root, "fork", "fake")
log(d)
if not s["exists"]: print("gh: Not Found (HTTP 404)", file=sys.stderr); sys.exit(1)
if a[:2] == ["repo", "view"]: out({"nameWithOwner": "${ME}/r", "defaultBranchRef": {"name": "main"}})
if a == ["api", "repos/${ME}/r"]:
    out({"full_name": "${ME}/r", "default_branch": "main", "fork": True, "parent": {"full_name": "o/r"}, "source": {"full_name": "o/r"}, "archived": False,
         "has_pull_requests": True, "pull_request_creation_policy": "all", "allow_squash_merge": True, "permissions": {"push": True}, **s.get("facts", {})})
if a[0] == "api" and a[1].startswith("repos/${ME}/r/compare/"):
    assert a[1] == "repos/${ME}/r/compare/o:r:main...main", a
    if s.get("ahead") is None: print("gh: Server Error (HTTP 500)", file=sys.stderr); sys.exit(1)
    out({"ahead_by": s["ahead"]})
if a[:2] == ["pr", "list"] and "merged" in a: out(s.get("merged", []))
os.environ["FAKE_GH_DIR"] = d
os.execv(real, ["gh", *(NAME.sub(r"\\1o/r", x) for x in a)])
`

/** A checkout of this account's fork of o/r, or of o/r itself by an account that cannot push to it. */
export class Away extends Asked {
  constructor(readonly of: "fork" | "project" = "fork", state: object = {}) {
    super()
    this.access(false)
    this.once("Away", [of, state], () => {
      const bin = path.join(this.root, "bin"), side = path.join(this.root, "fork", "fake")
      renameSync(path.join(bin, "gh"), path.join(bin, "gh-one"))
      writeFileSync(path.join(bin, "gh"), TWO)
      chmodSync(path.join(bin, "gh"), 0o755)
      mkdirSync(side, { recursive: true })
      this.forkWorld({})
      this.git(this.repo, "config", `url.${path.join(this.root, "fork", "origin.git")}.insteadOf`, `https://github.com/${ME}/r.git`)
      if (of === "fork") {
        this.git(this.root, "clone", "-q", "--bare", "origin.git", "fork/origin.git")
        this.git(this.repo, "remote", "set-url", "origin", `https://github.com/${ME}/r.git`)
      }
      this.fork({ exists: of === "fork", ahead: 0, ...state })
    })
  }
  private get state() { return path.join(this.root, "fork.json") }
  /** What GitHub says about the fork itself. */
  fork(over: object) {
    writeFileSync(this.state, JSON.stringify({ ...(existsSync(this.state) ? JSON.parse(readFileSync(this.state, "utf8")) : {}), ...over }))
    return this
  }
  /** The fork's own issues, pull requests and people. */
  forkWorld(over: object) {
    writeFileSync(path.join(this.root, "fork/fake/world.json"), JSON.stringify({ prs: {}, checks: {}, issues: {}, flows: {}, comments: {}, collaborators: [ME], ...over }))
    return this
  }
  override get file() { return path.join(this.root, `ce/afg/repos/github.com/${this.of === "fork" ? `${ME}/r` : "o/r"}.yaml`) }
  get aimed() { return existsSync(this.file) && readFileSync(this.file, "utf8").includes('target: "o/r"') && this.of === "fork" ? "refs/afg/target/main" : "origin/main" }
  override work(name: string, files?: Record<string, string>) { return super.work(name, files, this.aimed) }
  /** As GitHub shows a pull request in the project from a branch of the fork. */
  override open(n: number, sha: string, branch: string, extra: object = {}) {
    this.git(this.repo, "push", "-q", `https://github.com/${ME}/r.git`, `${sha}:refs/heads/${branch}`)
    this.git(this.repo, "push", "-q", path.join(this.root, "origin.git"), `${sha}:refs/pull/${n}/head`)
    this.shown(n, sha, branch, { isCrossRepository: true, headRepositoryOwner: { login: ME }, headRepository: { name: "r" }, ...extra })
  }
  /** Commits of the project's maintainers, which the fork does not have. */
  ahead(files: Record<string, string>) {
    this.git(this.root, "clone", "-q", "origin.git", "theirs")
    const at = path.join(this.root, "theirs")
    for (const [p, t] of Object.entries(files)) writeFileSync(path.join(at, p), t)
    this.git(at, "add", "-A")
    this.git(at, "commit", "-q", "-m", "theirs")
    this.git(at, "push", "-q", "origin", "main")
    return this.git(at, "rev-parse", "HEAD")
  }
  /** Everything a command changed in the project on GitHub, apart from what git pushed. */
  override writes() { return super.writes().filter((c) => c[3] !== "repos/o/r/forks") }
  heads(at = "origin.git") { return this.git(this.root, "-C", at, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads") }
}

/** What the board shows for this checkout. */
export const board = (w: Away) => {
  const r = spawnSync("python3", [path.join(path.dirname(SCRIPT), "board.py")], { cwd: w.repo, env: w.env, encoding: "utf8" })
  expect(r.status).toBe(0)
  return JSON.parse(readFileSync(path.join(w.root, "ce/afg/board.json"), "utf8")).repos[0]
}
