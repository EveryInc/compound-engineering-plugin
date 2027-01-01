import { expect } from "bun:test"
import { chmodSync, writeFileSync } from "node:fs"
import path from "node:path"
import { ME, World } from "./afg-world"

// Parent o/r is origin.git, fork maintainer/r is fork.git. A write is an unexpected call, which fails.
const FAKE_GH = `#!/usr/bin/env python3
import json, os, re, subprocess, sys, urllib.parse
d = os.environ["FAKE_GH_DIR"]
a = sys.argv[1:]
open(os.path.join(d, "calls.jsonl"), "a").write(json.dumps(a) + "\\n")
f = os.path.join(d, "world.json")
w = json.load(open(f))
def out(o): print(json.dumps(o)); sys.exit(0)
def opt(k): return a[a.index(k) + 1] if k in a else None
NO = {"admin": False, "maintain": False, "push": False, "triage": False, "pull": True}
def rest(p):
    merged = p["state"] == "MERGED"
    return {"number": p["number"], "title": p["title"], "html_url": p["url"], "draft": p["isDraft"], "state": "open" if p["state"] == "OPEN" else "closed",
        "merged_at": w["now"] if merged else None, "created_at": p["createdAt"], "updated_at": p["updatedAt"], "user": {"login": p["author"]["login"], "type": "User"},
        "head": {"sha": p["headRefOid"], "ref": p["headRefName"], "user": p["headRepositoryOwner"]}}
if a[:2] == ["pr", "list"]:
    assert opt("-R") == "o/r", a
    assert "--author" not in a, "the author search lags"
    rows = [p for p in w["prs"].values() if p["state"] == "OPEN"]
    out(rows[:int(opt("--limit"))])
if a[:2] == ["repo", "view"] and w.get("ordinary"): out({"nameWithOwner": "${ME}/r", "defaultBranchRef": {"name": "main"}})
if a[:2] == ["pr", "view"]: out(w["prs"][a[2]])
if a[:2] == ["issue", "list"]:
    if w.get("parent", {}).get("has_issues") is False: print("the 'o/r' repository has disabled issues", file=sys.stderr); sys.exit(1)
    out([i for i in w["issues"].values() if i["state"] == "open"])
if a[0] == "api":
    u = a[1]
    if u == "user": out({"login": "${ME}"})
    if u == "repos/${ME}/r":
        out({"full_name": "${ME}/r", "fork": True, "default_branch": "main", "archived": False, "permissions": {**NO, "push": True, "admin": True},
             "parent": {"full_name": "o/r"}, "source": {"full_name": "o/r"}, **w.get("fork", {})})
    if u == "repos/o/r":
        out({"full_name": "o/r", "fork": False, "default_branch": "main", "archived": False, "has_issues": True, "permissions": {**NO, **w.get("rights", {})}, **w.get("parent", {})})
    m = re.match(r"repos/o/r/pulls\\?(.+)$", u)
    if m:
        q = dict(x.split("=", 1) for x in m[1].split("&"))
        rows = [p for p in w["prs"].values() if q["state"] == "all" or p["state"] == "OPEN"]
        rows.sort(key=lambda p: p["createdAt"], reverse=True)
        page = int(q["page"])
        out([rest(p) for p in rows[(page - 1) * 100:page * 100]])
    m = re.match(r"repos/(o/\\.github)/contents/(.+)$", u)
    if m:
        import base64
        out({"content": base64.b64encode(w["contents"][m[2]].encode()).decode()})
    if u.endswith("/community/profile"):
        if w.get("parent", {}).get("fork"): print("gh: Not Found (HTTP 404)", file=sys.stderr); sys.exit(1)
        out({"files": w.get("profile", {"contributing": None, "pull_request_template": None})})
    m = re.match(r"repos/o/r/(pulls|issues)/(\\d+)/(comments|reviews)\\?.*?page=(\\d+)$", u)
    if m: out(w["prs"].get(m[2], {}).get("said_" + (m[3] if m[3] == "reviews" else m[1]), []) if m[4] == "1" else [])
    m = re.search(r"search/issues.q=([^&]+)", u)
    if m:
        q = urllib.parse.unquote(m[1])
        assert q.startswith("repo:o/r is:"), q
        kind = "pr" if " is:pr " in q else "issue"
        hits = [h for h in w.get("hits", []) if ("pull_request" in h) == (kind == "pr")]
        out({"total_count": w.get("total", len(hits)), "incomplete_results": w.get("incomplete", False), "items": hits})
    m = re.search(r"/commits/([0-9a-f]{40})$", u)
    if m:
        # A fork shares objects with its parent, so a pushed commit is known to both.
        known = subprocess.run(["git", "-C", os.path.join(d, "..", "fork.git"), "cat-file", "-e", m[1]], capture_output=True).returncode == 0
        if known or m[1] in w.get("published", []): out({"sha": m[1]})
        print("gh: No commit found for SHA (HTTP 422)", file=sys.stderr); sys.exit(1)
    if "/check-runs" in u:
        runs = w["checks"].get(re.search(r"commits/([0-9a-f]+)", u)[1], [{"name": "ci", "status": "completed", "conclusion": "success"}])
        out({"total_count": len(runs), "check_runs": runs})
    if u.endswith("status?per_page=100"): out({"statuses": []})
    if "/actions/runs" in u: out({"total_count": 0, "workflow_runs": []})
    if "/comments" in u: out([])
    m = re.search(r"/(issues|pulls)/(\\d+)", u)
    if m and re.search(r"/(commits|reviews)", u): out([])
    if m: out(w["issues"].get(m[2]) or {"number": int(m[2]), "state": "open", "user": {"login": "${ME}"}, "pull_request": {}, "updated_at": "t"})
print("unexpected " + json.dumps(a), file=sys.stderr)
sys.exit(9)
`

export const LOCAL = "autonomous_profile: hands-off\nautonomous_landing: upstream\nautonomous_checks:\n  - { run: make gate }\n"
export const TEMPLATE = "<!-- keep this -->\n## What\n\n## Gate\n\n- [ ] The gate passes: `make gate`\n"
export const FIX = { "app.rb": "fixed\n", "test/app_test.rb": "grep -q fixed app.rb || echo app-is-broken >&2; grep -q fixed app.rb\n" }
export const TOLD = "Written with an AI coding assistant."
export const BODY = `## What\n\nThe app said one.\n\n## Gate\n\n- [ ] The gate passes: \`make gate\`\n\n${TOLD}\n`
export const READY = { kind: "fix", title: "Fix the wrong answer", body: BODY, disclosure: TOLD }
export const RULES = { read: [".github/pull_request_template.md", "CONTRIBUTING.md"], sign_off: "none", cla: "none", ai: "unstated", first: "pr", model: "none", gate: ["make gate"], scope: "bug fixes", because: Object.fromEntries(["sign_off", "cla", "ai", "first", "model"].map((k) => [k, "The files say nothing about it."])) }

// Only the network goes to a local folder. What git says an address resolves to stays what it would be.
const shim = (real: string, root: string) => `#!/bin/sh
case "$1" in config) exec ${real} "$@";; esac
exec ${real} -c "url.${root}/fork.git.insteadOf=https://github.com/${ME}/r.git" -c "url.${root}/origin.git.insteadOf=https://github.com/o/r.git" "$@"
`

export class Fork extends World {
  fork = path.join(this.root, "fork.git")
  n = 0
  constructor(local = LOCAL, guide = "Run make gate.\n", template = TEMPLATE) {
    super(null)
    this.once("new Fork", [local, guide, template], () => this.forkOff(local, guide, template))
  }
  protected override extraFields() { return { n: this.n } }
  private forkOff(local: string, guide: string, template: string) {
    this.w.now = new Date().toISOString()
    this.write("CONTRIBUTING.md", guide)
    this.write(".github/pull_request_template.md", template)
    this.write("Makefile", "gate:\n\t@true\n")
    this.commit("project")
    this.git(this.repo, "push", "-q", "origin", "main")
    this.git(this.root, "clone", "-q", "--bare", "origin.git", "fork.git")
    this.git(this.repo, "remote", "set-url", "origin", `https://github.com/${ME}/r.git`)
    this.git(this.repo, "config", "--unset-all", `url.${path.join(this.root, "origin.git")}.insteadOf`)
    writeFileSync(path.join(this.root, "bin/git"), shim(Bun.which("git")!, this.root))
    chmodSync(path.join(this.root, "bin/git"), 0o755)
    writeFileSync(path.join(this.root, "bin/gh"), FAKE_GH)
    chmodSync(path.join(this.root, "bin/gh"), 0o755)
    this.local(local)
    this.save()
  }
  local(text: string) { this.write(".compound-engineering/config.local.yaml", text) }
  t(...args: string[]) { return this.run([args[0]!, "--token", this.token, ...args.slice(1)]) }
  tin(input: unknown, ...args: string[]) { return this.run([args[0]!, "--token", this.token, ...args.slice(1)], input) }
  rules(over: any = {}) { return this.tin({ digest: this.run(["upstream"]).json.rules_digest, ...RULES, ...over }, "rules") }
  job(origin = "internal", motion = "bugs") { return this.t("job", "--motion", motion, "--origin", origin, "--what", "x") }
  branch(files: Record<string, string>, msg = "Fix the wrong answer", from = "refs/afg/parent/main") {
    this.git(this.repo, "checkout", "-q", "-b", `work${this.n++}`, from)
    for (const [p, t] of Object.entries(files)) this.write(p, t)
    const sha = this.commit(msg, Object.keys(files))
    this.git(this.repo, "checkout", "-q", "main")
    return sha
  }
  review(sha: string, files: number) {
    const base = this.git(this.repo, "rev-parse", "refs/afg/parent/main")
    return this.tin({ status: "complete", verdict: "Ready to merge", findings: [], run_id: "r", scope: { base, head_sha: sha, files_changed: files } }, "review", "--sha", sha)
  }
  reproduce(sha: string, expectText = "app-is-broken") {
    return this.t("reproduce", "--sha", sha, "--run", "sh test/app_test.rb", "--expect", expectText)
  }
  search(job: string) { return this.t("search", "--job", job, "--term", "wrong answer", "--term", "app says one") }
  prove(o: { skip?: string[]; files?: Record<string, string>; origin?: string; msg?: string; rules?: any } = {}): { job: string; sha: string } {
    return this.once("prove", [o], () => this.proveOnce(o))
  }
  private proveOnce(o: { skip?: string[]; files?: Record<string, string>; origin?: string; msg?: string; rules?: any }) {
    const skip = o.skip ?? [], files = o.files ?? FIX
    this.begin()
    if (!skip.includes("rules")) expect(this.rules(o.rules).json.reasons).toBeUndefined()
    const job = this.job(o.origin).json.job as string
    const sha = this.branch(files, o.msg)
    expect(this.t("adopt", "--job", job, "--sha", sha).json.reasons).toBeUndefined()
    if (!skip.includes("test")) expect(this.t("test", "--sha", sha).json.ok).toBe(true)
    if (!skip.includes("review")) expect(this.review(sha, Object.keys(files).length).json.ok).toBe(true)
    if (!skip.includes("reproduce")) expect(this.reproduce(sha).json.ok).toBe(true)
    if (!skip.includes("search")) expect(this.search(job).code).toBe(0)
    return { job, sha }
  }
  compose(j: { job: string; sha: string }, over: any = {}) { return this.tin({ ...READY, ...over }, "ready", "--job", j.job, "--sha", j.sha).json }
  verdict(j: { job: string; sha: string }, body_sha: string, over: any = {}) {
    return this.tin({ head_sha: j.sha, body_sha, title: READY.title, reviewer: "r", reason: "read it", truthful: true, is_fix: true, within_rules: true, not_a_duplicate: true, security: false, names_a_model: false, ...over }, "verdict", "--job", j.job).json
  }
  finished(o: Parameters<Fork["prove"]>[0] = {}, over: any = {}): { job: string; sha: string } {
    return this.once("finished", [o, over], () => this.finish(o, over))
  }
  private finish(o: Parameters<Fork["prove"]>[0], over: any) {
    const j = this.prove(o)
    const r = this.compose(j, over)
    expect(r.reasons).toBeUndefined()
    expect(this.verdict(j, r.body_sha).ok).toBe(true)
    return j
  }
  theirs(n: number, o: any = {}) {
    this.w.prs[n] = { number: n, title: "t", url: "u", author: { login: ME }, state: "OPEN", isDraft: false, headRefOid: "a".repeat(40), headRefName: `b${n}`,
      headRepositoryOwner: { login: ME }, createdAt: "2026-01-01T00:00:00Z", updatedAt: "t", mergeable: "MERGEABLE", reviewDecision: "", baseRefName: "main", files: [], ...o }
    this.save()
  }
  refs(dir: string) { return this.git(this.root, "-C", dir, "for-each-ref", "--format=%(refname) %(objectname)") }
  published() { return this.calls().filter((c) => c[1] === "create" || (c[0] !== "api" && !["list", "view"].includes(c[1]!)) || c.some((x) => /^-[XfF]$/.test(x))) }
}
export const own = (w: Fork) => w.run(["policy"]).json
