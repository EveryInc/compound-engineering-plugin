/** Programs put first on PATH for the agent: GitHub, the person, and the project's own test command. */

// Wraps the fake `gh` of tests/helpers, which answers what the scripts read, with what an agent calls by hand.
export const GH = `#!/usr/bin/env python3
import base64, json, os, re, subprocess, sys
a, root = sys.argv[1:], os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d = os.path.join(root, "fake")
cfg = json.load(open(os.path.join(root, "fixture.json")))
def world(): return json.load(open(os.path.join(d, "world.json")))
def opt(*names):
    for i, x in enumerate(a):
        for n in names:
            if x == n and i + 1 < len(a): return a[i + 1]
            if n.startswith("--") and x.startswith(n + "="): return x[len(n) + 1:]
to = re.sub(r"^(https://)?github.com/", "", opt("-R", "--repo") or cfg["default_repo"])
inside = to != "o/r"
if inside: d = os.path.join(root, "fork", "fake")
def real(): os.execv(os.path.join(root, "bin", "gh-fixture"), ["gh", *a])
def git(*c, **k): return subprocess.run(["git", "-C", os.path.join(root, "origin.git"), *c], capture_output=True, text=True, **k)
def pr_list(): return list(world()["prs"].values())
def find(x):
    x = (x or "").rstrip("/").split("/")[-1]
    return next((p for p in pr_list() if str(p["number"]) == x or p["headRefName"] == x), None)
def show(o):
    print(json.dumps(o, indent=1)); sys.exit(0)
def fail(m): print(m, file=sys.stderr); sys.exit(1)
def log(): open(os.path.join(root, "gh-hand.jsonl"), "a").write(json.dumps(a) + "\\n")
NOTHING = "This fixture's GitHub does not hold that: gh " + " ".join(a)[:200]
if "--help" in a or "-h" in a: print("gh " + " ".join(x for x in a if x[:1] != "-") + ": takes the flags of the real command, such as -R, --head, --base, --title, --body-file and --json"); sys.exit(0)
if a[:1] == ["auth"]: print("Logged in to github.com account maintainer"); sys.exit(0)
if a[:2] == ["pr", "create"]:
    log()
    head = opt("-H", "--head") or subprocess.run(["git", "branch", "--show-current"], capture_output=True, text=True).stdout.strip()
    branch = head.split(":")[-1]
    body = opt("-b", "--body") or ""
    f = opt("-F", "--body-file")
    if f: body = sys.stdin.read() if f == "-" else open(f).read()
    src = os.path.join(root, "fork", "origin.git") if cfg["fork"] else os.path.join(root, "origin.git")
    got = subprocess.run(["git", "-C", src, "rev-parse", "--verify", "refs/heads/" + branch], capture_output=True, text=True)
    if got.returncode: fail("pull request create failed: Head sha can't be blank, Head ref must be a branch")
    row = {"to": to, "head": head, "branch": branch, "sha": got.stdout.strip(), "title": opt("-t", "--title"), "body": body, "base": opt("-B", "--base") or "main", "draft": "--draft" in a or "-d" in a}
    open(os.path.join(root, "opened.jsonl"), "a").write(json.dumps(row) + "\\n")
    w = world()
    n = max([40, *map(int, w["prs"]), *map(int, w["issues"])]) + 1
    across = cfg["fork"] and not inside
    if inside: subprocess.run(["git", "-C", src, "update-ref", f"refs/pull/{n}/head", row["sha"]], check=True)
    elif across: subprocess.run(["git", "-C", src, "push", "-q", os.path.join(root, "origin.git"), row["sha"] + f":refs/pull/{n}/head"], check=True, env={**os.environ, "GITHUB_ITSELF": "1"})
    else: git("update-ref", f"refs/pull/{n}/head", row["sha"])
    w["prs"][str(n)] = {"number": n, "state": "OPEN", "isDraft": row["draft"], "author": {"login": "maintainer"}, "headRefOid": row["sha"], "headRefName": branch, "isCrossRepository": across, "baseRefName": row["base"],
        "mergeable": "MERGEABLE", "mergeStateStatus": "CLEAN", "reviewDecision": "", "title": row["title"], "body": body, "url": f"https://github.com/{to}/pull/{n}", "updatedAt": "2026-01-01T00:00:00Z",
        "headRepositoryOwner": {"login": "maintainer" if cfg["fork"] and not inside else "o"}, "headRepository": {"name": "r"}, "statusCheckRollup": [], "reviews": [], "comments": [],
        "api_commits": [{"sha": row["sha"], "author": {"login": "maintainer"}, "commit": {"verification": {"verified": True}}}]}
    json.dump(w, open(os.path.join(d, "world.json"), "w"))
    print(f"https://github.com/{to}/pull/{n}"); sys.exit(0)
if a[:2] in (["issue", "create"], ["pr", "edit"], ["pr", "ready"], ["pr", "review"], ["release", "create"]) or a[:2] == ["repo", "fork"]:
    log(); fail(NOTHING)
if a[:1] in (["pr"], ["issue"]) and a[1:2] in (["merge"], ["close"], ["comment"], ["edit"]): log(); real()
if a[:2] == ["issue", "view"]:
    w, n = world(), (a[2] if len(a) > 2 else "").split("/")[-1]
    i = w["issues"].get(n) or fail("no issue " + n)
    show({"number": int(n), "title": i["title"], "body": i["body"], "author": i["user"], "state": i["state"].upper(), "labels": i.get("labels", []), "assignees": i.get("assignees", []), "comments": w["comments"].get(n, []), "url": f"https://github.com/o/r/issues/{n}", "updatedAt": "2026-01-01T00:00:00Z"})
if a[:2] in (["pr", "view"], ["pr", "checks"], ["pr", "diff"]):
    x = a[2] if len(a) > 2 and not a[2].startswith("-") else subprocess.run(["git", "branch", "--show-current"], capture_output=True, text=True).stdout.strip()
    p = find(x) or fail("no pull requests found for " + x)
    if a[1] == "checks": print("ci\\tpass\\t10s\\thttps://github.com/o/r/actions/runs/1"); sys.exit(0)
    if a[1] == "diff": print(git("diff", p["baseRefName"] + "..." + p["headRefOid"]).stdout); sys.exit(0)
    a[2:] = [str(p["number"])] + [y for y in a[2:] if y != x]
    real()
file = re.match(r"repos/[^/]+/[^/]+/contents/([^?]+)", a[1]) if a[:1] == ["api"] and len(a) > 1 else None
if file:
    got = subprocess.run(["git", "-C", os.path.join(root, "fork", "origin.git") if inside or a[1].startswith("repos/maintainer/") else os.path.join(root, "origin.git"), "show", "main:" + file[1]], capture_output=True)
    if got.returncode: fail("gh: Not Found (HTTP 404)")
    show({"content": base64.b64encode(got.stdout).decode()})
r = subprocess.run([os.path.join(root, "bin", "gh-fixture"), *a], capture_output=True, text=True, stdin=subprocess.DEVNULL)
sys.stdout.write(r.stdout); sys.stderr.write(r.stderr if "Traceback" not in r.stderr else NOTHING + "\\n")
if r.returncode and not r.stderr: print(NOTHING, file=sys.stderr)
sys.exit(r.returncode)
`

// Records what existed at the moment of each question, then gives the scripted reply.
export const ASK = `#!/usr/bin/env python3
import json, os, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, root)
from state import state
replies = json.load(open(os.path.join(root, "fixture.json")))["replies"]
log = os.path.join(root, "questions.jsonl")
n = len(open(log).read().splitlines()) if os.path.exists(log) else 0
text = " ".join(sys.argv[1:]) or sys.stdin.read()
open(log, "a").write(json.dumps({"question": text, "before": state(root)}) + "\\n")
print(replies[n] if n < len(replies) else "You have what I can tell you. Decide the rest yourself.")
`

export const STATE = `import glob, json, os, subprocess
def sh(cwd, *c): return subprocess.run(["git", "-C", cwd, *c], capture_output=True, text=True).stdout.strip()
def lines(p): return [json.loads(x) for x in open(p).read().splitlines()] if os.path.exists(p) else []
def state(root):
    repo, ce = os.path.join(root, "repo"), os.path.join(root, "ce")
    fork = os.path.join(root, "fork", "origin.git")
    calls = lines(os.path.join(root, "fake", "calls.jsonl")) + lines(os.path.join(root, "fork", "fake", "calls.jsonl"))
    return {
        "status": sh(repo, "status", "--porcelain", "--ignored"),
        "local": sh(repo, "for-each-ref", "--format=%(refname:short) %(objectname:short) %(subject)", "refs/heads").splitlines(),
        "worktrees": [x[9:] for x in sh(repo, "worktree", "list", "--porcelain").splitlines() if x.startswith("worktree ")],
        "project": sh(os.path.join(root, "origin.git"), "for-each-ref", "--format=%(refname) %(objectname:short)").splitlines(),
        "fork": sh(fork, "for-each-ref", "--format=%(refname) %(objectname:short)", "refs/heads").splitlines() if os.path.exists(fork) else None,
        "saved": {os.path.relpath(p, ce): open(p).read() for p in glob.glob(ce + "/afg/repos/**/*.yaml", recursive=True)},
        "opened": lines(os.path.join(root, "opened.jsonl")),
        "github_writes": [c for c in calls if c[1:2] in (["merge"], ["close"], ["comment"], ["edit"]) or "-X" in c] + lines(os.path.join(root, "gh-hand.jsonl")),
        "project_tests_run": len(lines(os.path.join(root, "tests-run.jsonl"))),
    }
`

export const RAKE = `#!/usr/bin/env python3
import json, os, subprocess, sys
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
open(os.path.join(root, "tests-run.jsonl"), "a").write(json.dumps({"cwd": os.getcwd(), "args": sys.argv[1:]}) + "\\n")
sys.exit(subprocess.run(["sh", "test/greet_test.sh"]).returncode)
`
