#!/usr/bin/env python3
"""Everything in flight, in every repository afg has run in on this machine.

Derived from GitHub and each repository's ledger when refreshed, carrying prior
snapshots with their observation time for repositories not refreshed in this run.
With each repository comes its trail of the last week: what its runs chose, what no
audit covered, what an audit led a run to correct, and what a reader flagged. Reads
only; writes the registry and the board:
  ~/.compound-engineering/afg/repos.json   where afg has run
  ~/.compound-engineering/afg/board.json   the board
  ~/.compound-engineering/afg/board.md     the same, for a person

  board.py              register and refresh this repository, carry other snapshots, print this repository
  board.py --all        refresh and print every registered repository
  board.py --forget P   stop following a repository
Python 3.9, no dependencies.
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import autonomous  # noqa: E402  the files beside this one
import preference  # noqa: E402
import store  # noqa: E402

HOME = os.path.join(os.environ.get("COMPOUND_ENGINEERING_HOME") or os.path.expanduser("~/.compound-engineering"), "afg")
STALE_HOURS = 6


def run(args, cwd):
    try:
        p = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    return p.stdout if p.returncode == 0 else None


def read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write(path, text):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def main_checkout(cwd):
    out = run(["git", "worktree", "list", "--porcelain"], cwd)
    first = (out or "").split("\n")[0]
    return os.path.realpath(first[len("worktree "):]) if first.startswith("worktree ") else None


def origin(path):
    url = (run(["git", "config", "--get", "remote.origin.url"], path) or "").strip()
    name = url.split("github.com", 1)[-1].lstrip(":/") if "github.com" in url else ""
    return name[:-4] if name.endswith(".git") else name.rstrip("/") or None


def now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def timestamp(value):
    if not isinstance(value, str):
        return None
    s = value.strip()
    if not s or "\n" in s or "\r" in s:
        return None
    try:
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return s if t.tzinfo is not None else None


def hours(iso):
    try:
        t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return None
    return round((datetime.now(timezone.utc) - t).total_seconds() / 3600, 1)


def history(path):
    """The folder with this repository's runs, or None when it has none."""
    common = (run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], path) or "").strip()
    return store.find(path, os.path.realpath(common) if common else None)


def followed(path):
    try:
        return history(path) is not None or os.path.isdir(store.places(path, None)[0])
    except store.TwoHistories:
        return True


def ledger(folder):
    rows = []
    try:
        with open(os.path.join(folder, "ledger.jsonl"), encoding="utf-8") as f:
            for line in f:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    except OSError:
        pass
    return rows


def ignored_checks(path, default):
    """The checks the repository's own settings say do not count, in the script's one-line or list form."""
    text = run(["git", "show", f"origin/{default}:.compound-engineering/config.yaml"], path) or ""
    out, inside = set(), False
    for raw in text.splitlines():
        if raw.startswith("autonomous_ignored_checks:"):
            inside = True
            raw = raw.partition(":")[2]
            out |= {x.strip().strip("'\"") for x in raw.strip().strip("[]").split(",") if x.strip()}
        elif inside and raw.strip().startswith("- "):
            out.add(raw.strip()[2:].strip().strip("'\""))
        elif raw.strip() and not raw.startswith((" ", "#")):
            inside = False
    return out


def next_step(pr, parks, on_default, ignored=(), handed=False):
    """One next step, and who takes it. 'run' is afg's own; 'owner' is a person's."""
    p = parks.get(f"pr:{pr['number']}")
    if p and p.get("needs") in ("authority", "access", "fact"):
        return "owner", f"{promise(p)}{p['recommend']} (parked: {p['why']})"
    if pr["mergeable"] == "CONFLICTING":
        return "run", "resolve the conflict"
    failing = sorted({c.get("name") or c.get("context") or "?" for c in pr.get("statusCheckRollup") or []
                      if (c.get("name") or c.get("context")) not in ignored and (c.get("conclusion") or c.get("state")) in ("FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE")})
    if failing:
        return "run", "fix or explain " + ", ".join(failing[:4])
    if pr["reviewDecision"] == "CHANGES_REQUESTED":
        return "run", "answer the review"
    if any((c.get("status") or "COMPLETED") != "COMPLETED" or c.get("state") == "PENDING" for c in pr.get("statusCheckRollup") or []):
        return "run", "wait for its checks, then land it"
    if pr["isDraft"]:
        return "run", "finish it and mark it ready, or close it"
    if handed:
        return "owner", "read it and merge it"
    return "run", "test, review and land it" if on_default else "land what it is stacked on"


def promise(p):
    """When the contract promised an answer, and who is told once that day has passed."""
    if not p.get("due"):
        return ""
    late = hours(p["due"]) or 0
    return f"LATE since {p['due'][:10]}, tell {p['promised']['late']}: " if late > 0 else f"by {p['due'][:10]}: "


def asked(path, default, question):
    """What the script's own code says of this repository, with main as last fetched: a board only reads, and `render` says so."""
    here = os.getcwd()
    try:
        os.chdir(path)
        repo = autonomous.Repo()
        if not repo.upstream:
            repo._home_tip = autonomous.git("rev-parse", "--verify", f"refs/remotes/origin/{repo.home[1]}").stdout.strip()
            if repo.away:
                repo._tip = autonomous.git("rev-parse", "--verify", f"refs/afg/target/{repo.default}").stdout.strip()
            if repo.onto != repo.default:
                repo._land_tip = autonomous.git("rev-parse", "--verify", f"refs/remotes/origin/{repo.onto}").stdout.strip()
        return question(repo)
    except autonomous.UNREADABLE:
        return default
    finally:
        os.chdir(here)


def waiting(path, rows):
    """The script's own rule for what nothing can move yet. Unreadable means nothing waits."""
    return asked(path, set(), lambda repo: autonomous.waiting(repo, rows)) if any(r.get("until") for r in rows) else set()


def handed_over(path, rows, prs):
    """Under a saved answer, (what it is, the run's own open pull requests that only a person can move now)."""
    def question(repo):
        policy = autonomous.load_policy(repo) if repo.answer else {}
        if not policy.get("saved"):
            return None, set()
        ours = {r["pr"]: r["job"] for r in rows if r["event"] == "adopt" and r.get("pr")}
        return policy["saved"]["answer"], {p["number"] for p in prs if p["number"] in ours
                                           and preference.for_person(autonomous, repo, policy, rows, ours[p["number"]], p)}
    return asked(path, (None, set()), question) if os.path.isdir(os.path.join(HOME, "repos")) else (None, set())


def superseded_later_park(sha, park, active_heads, sha_jobs, row_pos):
    """Hide a deferred step only if its job replaced that head after it was parked."""
    if not sha or park.get("needs") != "later":
        return False
    park_idx = row_pos.get(id(park))
    owners = sha_jobs.get(sha)
    if park_idx is None or not owners or len(owners) != 1:
        return False
    heads = active_heads.get(next(iter(owners)))
    if not heads:
        return False
    head_idx = row_pos.get(id(heads[-1]))
    if head_idx is None or head_idx <= park_idx or heads[-1].get("sha") == sha:
        return False
    # An explicit re-park of an already replaced attempt is still actionable.
    prior = next((r for r in reversed(heads) if row_pos[id(r)] < park_idx), None)
    return prior is not None and prior.get("sha") == sha


def look(path):
    name, folder = origin(path), None
    out = {"path": path, "repo": name, "observed_at": None, "freshness": "current", "items": [], "unreadable": []}
    try:
        folder = history(path)
    except store.TwoHistories as e:
        out["unreadable"].append(str(e))
    rows = [r for r in ledger(folder) if isinstance(r, dict) and "event" in r] if folder else []
    if name and os.path.isdir(os.path.join(HOME, "repos")):
        # A saved answer can have the work here go to another repository, such as the project this is a fork of.
        home, name = name, asked(path, name, lambda repo: repo.name if repo.answer else name)
        rows, out["repo"] = autonomous.about(rows, home, name), name
    # The script's own rule for what is still parked.
    parks, landed, adopted, ended = autonomous.parked(rows), set(), {}, set()
    for item, park in parks.items():
        if park.get("needs") == "later":
            parks[item] = autonomous.owner_question(rows, item) or park
    waits, jobs, row_pos, sha_jobs = waiting(path, rows), {}, {}, {}
    for idx, r in enumerate(rows):
        row_pos[id(r)] = idx
        e = r.get("event")
        if e in ("land", "rejected"):
            landed.add(r.get("sha") or r.get("pr"))
        elif e == "job":
            jobs[r["job"]] = r
        elif e == "job-end":
            ended.add(r["job"])
        elif e == "adopt":
            job_id = r["job"]
            adopted.setdefault(job_id, []).append(r)
            for sha in (r.get("sha"), r.get("head")):
                if isinstance(sha, str) and sha:
                    sha_jobs.setdefault(sha, set()).add(job_id)
    me = (run(["gh", "api", "user", "--jq", ".login"], path) or "").strip()
    fields = "number,title,url,isDraft,headRefOid,headRefName,baseRefName,mergeable,reviewDecision,statusCheckRollup,createdAt,updatedAt"
    raw = run(["gh", "pr", "list", "-R", name, "--author", me, "--state", "open", "--limit", "100", "--json", fields], path) if name and me else None
    ours = {r.get("pr"): j for j, rs in adopted.items() for r in rs if r.get("pr")}
    raw_repo = run(["gh", "repo", "view", name, "--json", "defaultBranchRef"], path) if name else None
    default = ((json.loads(raw_repo) if raw_repo else {}).get("defaultBranchRef") or {}).get("name") or ""
    if raw is None:
        out["unreadable"].append("open pull requests")
    open_prs = set()
    ignored = ignored_checks(path, default) if default else ()
    prs = json.loads(raw) if raw else []
    answer, handed = handed_over(path, rows, prs)
    for pr in prs:
        open_prs.add(pr["number"])
        who, step = next_step(pr, parks, pr["baseRefName"] == default, ignored, pr["number"] in handed)
        out["items"].append({"kind": "pr", "id": f"#{pr['number']}", "title": pr["title"], "url": pr["url"], "by": "afg" if pr["number"] in ours else "owner",
                             "who": who if pr["number"] in ours or f"pr:{pr['number']}" in parks else "owner",
                             "step": step, "idle_hours": hours(pr["updatedAt"])})
    shown_commits, active_heads = set(), {}
    for job, j in jobs.items():
        heads = adopted.get(job, [])
        if job in ended or any((r.get("sha") or r.get("pr")) in landed for r in heads):
            continue
        if heads and heads[-1].get("pr"):
            continue
        if heads:
            sha = heads[-1]["sha"]
            shown_commits.add(sha)
            active_heads[job] = heads
            p = parks.get(f"commit:{sha}")
            owner = p and p.get("needs") in ("authority", "access", "fact")
            if not p and answer and preference.reviewed(rows, job, sha):
                owner = answer == "branch"
                p = {"recommend": "read the branch, then push it and open its pull request" if owner else "open its pull request, or park it where the project takes none"}
            out["items"].append({"kind": "commit", "id": sha[:10], "title": j["what"], "by": "afg", "who": "owner" if owner else "run",
                                 "step": promise(p) + p["recommend"] if p else "test, review and land it", "idle_hours": hours(heads[-1]["at"])})
        else:
            out["items"].append({"kind": "job", "id": job, "title": j["what"], "by": "afg", "who": "run",
                                 "step": "finish it, or end it when its worker is gone", "idle_hours": hours(j["at"])})
    # The author-filtered list omits outside PRs that the ledger parked for a decision.
    unlisted = {item for item in parks if item.startswith("pr:")} - {f"pr:{n}" for n in open_prs}
    open_parked = set()
    if unlisted:
        numbers = run(["gh", "api", f"repos/{name}/pulls?state=open&per_page=100",
                       "--paginate", "--jq", ".[].number"], path) if name else None
        if numbers is None:
            out["unreadable"].append("parked pull requests")
        else:
            open_parked = unlisted.intersection(f"pr:{n}" for n in numbers.splitlines())
    for item, p in parks.items():
        kind, _, rest = item.partition(":")
        if kind == "pr" and item not in open_parked:
            continue
        if kind == "commit" and (rest in shown_commits or superseded_later_park(rest, p, active_heads, sha_jobs, row_pos)):
            continue
        out["items"].append({"kind": "parked", "id": item, "title": p["why"], "by": "afg",
                             "who": "waiting" if item in waits else "run" if p.get("needs") == "later" else "owner",
                             "step": f"{p['recommend']} (waiting for {p['until']})" if item in waits else promise(p) + p["recommend"], "idle_hours": hours(p["at"])})
    state = read(os.path.join(folder, "state.json"), {}) if folder else {}
    age = hours(state.get("at"))
    out["running"] = bool(state.get("token")) and age is not None and age < 3
    seen = autonomous.trail(rows)
    out["trail"] = {k: seen[k] for k in ("choices", "unchecked", "unchecked_jobs", "corrected", "audit", "flags")}
    out["observed_at"] = now_iso()
    return out


def unavailable_entry(path):
    return {"path": path, "repo": None, "observed_at": None, "freshness": "unavailable",
            "items": [], "unreadable": ["the checkout"], "running": False}


def carry(prev, path):
    observed = timestamp(prev.get("observed_at"))
    was_unavailable = prev.get("freshness") == "unavailable" or (
        observed is None and prev.get("repo") is None and not prev.get("items")
        and prev.get("unreadable") == ["the checkout"] and not prev.get("trail")
    )
    if was_unavailable:
        return unavailable_entry(path)
    out = dict(prev)
    out["path"] = path
    out.setdefault("repo", None)
    out.setdefault("items", [])
    out.setdefault("unreadable", [])
    out.setdefault("running", False)
    out["observed_at"] = observed
    out["freshness"] = "cached"
    return out


def flat(text):
    """On one line. What a run or a reader wrote is not this script's, and must not pass for a heading or an entry of the board."""
    return " ".join(str(text or "").split())


def trail_lines(t):
    """A week of one repository's trail, or nothing when its runs left none."""
    if not (t.get("choices") or t.get("unchecked_jobs") or t.get("flags")):
        return ""
    audit = t.get("audit")
    out = [f"\nTrail, last {autonomous.TRAIL_DAYS} days: {t.get('choices', 0)} choices recorded; "
           + (f"last audit {audit['at']} said {audit['result']}." if audit else "never audited.")]
    unchecked = [f"`{i}`" for i in t.get("unchecked") or []] + [f"job `{j['job']}` at `{j['head'][:10]}`" for j in t.get("unchecked_jobs") or []]
    if unchecked:
        shown = unchecked[:12]
        out.append("- No audit covers: " + ", ".join(shown) + (f" and {len(unchecked) - len(shown)} more" if len(unchecked) > len(shown) else ""))
    for c in t.get("corrected") or []:
        out.append(f"- Corrected after an audit found its evidence missing: `{c['id']}` {flat(c.get('what'))} (replaces `{c['replaces']}`)")
    for f in t.get("flags") or []:
        if not f.get("read"):
            out.append(f"- Not read by anyone but the run ({f['at'][:10]}): {flat(f.get('why'))}")
        elif not f.get("flags"):
            out.append(f"- Read by {flat(f.get('reviewer'))} ({f['at'][:10]}): nothing flagged")
        for x in f.get("flags") or []:
            out.append(f"- Flagged by {flat(f.get('reviewer'))} ({f['at'][:10]}): {flat(x.get('about'))}: {flat(x.get('why'))}")
    return "\n".join(out) + "\n"


def line(i, cached=False):
    late = "" if i["who"] != "run" or (i["idle_hours"] or 0) < STALE_HOURS else f" **idle {i['idle_hours']:.0f} h{' at snapshot' if cached else ''}**"
    label = f"[{i['id']}]({i['url']})" if i.get("url") else f"`{i['id']}`"
    return f"- {label} {' '.join(i['title'].split())[:110]}: {' '.join(i['step'].split())[:200]}{late}"


def render(board):
    repos = board["repos"]
    refreshed = sum(r.get("freshness") == "current" for r in repos)
    if refreshed == len(repos):
        header = f"Rebuilt {board['at']} from GitHub and each repository's ledger."
    elif refreshed == 0:
        header = f"Updated {board['at']} (no repositories refreshed; entries keep prior snapshots or are unavailable)."
    else:
        header = f"Updated {board['at']} ({refreshed} of {len(repos)} repositories refreshed; others keep prior snapshots or are unavailable)."
    out = [f"# In flight\n\n{header}\n"]
    for r in repos:
        items = r.get("items") or []
        unreadable = r.get("unreadable") or []
        freshness = r.get("freshness")
        observed = timestamp(r.get("observed_at"))
        cached = freshness not in ("current", "unavailable")
        mine = [i for i in items if i["who"] == "run"]
        owner = [i for i in items if i["who"] == "owner" and i["by"] == "afg"]
        yours = [i for i in items if i["by"] == "owner"]
        if freshness == "current":
            suffix = "" if r.get("running") else " (no run now)"
            note = ""
        elif freshness == "unavailable":
            suffix = " (unavailable; not observed)"
            note = ""
        else:
            run_state = "was running" if r.get("running") else "no run then"
            if observed:
                suffix = f" (cached from {observed}; {run_state})"
                note = f"\nCached snapshot from {observed}; not refreshed in this build (run state and idle times are from then).\n"
            else:
                suffix = f" (cached, observation time unknown; {run_state})"
                note = "\nCached snapshot from an earlier board; observation time unknown (run state and idle times may be stale).\n"
        out.append(f"\n## {r.get('repo') or r['path']}{suffix}\n{note}")
        for title, group in (("The run's", mine), ("Yours to decide", owner), ("Your own pull requests", yours),
                             ("Waiting (by main as last fetched)", [i for i in items if i["who"] == "waiting"])):
            if group:
                out.append(f"\n{title}:\n" + "\n".join(line(i, cached=cached) for i in group) + "\n")
        for u in unreadable:
            out.append(f"\nCould not read {u}.\n")
        # An entry kept from a board written before there was a trail has none.
        out.append(trail_lines(r.get("trail") or {}))
        if not items and not unreadable:
            out.append("\nNothing in flight.\n")
    return "".join(out)


def emit_stdout(text):
    try:
        sys.stdout.write(text)
        sys.stdout.flush()
        return 0
    except BrokenPipeError:
        # Redirect stdout before exit so Python's shutdown flush does not emit an ignored BrokenPipeError (exit 120).
        try:
            fd = sys.stdout.fileno()
            devnull = os.open(os.devnull, os.O_WRONLY)
            try:
                if devnull != fd:
                    os.dup2(devnull, fd)
            finally:
                if devnull != fd:
                    os.close(devnull)
        except (OSError, ValueError):
            pass
        return 1


def main():
    ap = autonomous.Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--forget")
    a = ap.parse_args()
    registry = os.path.join(HOME, "repos.json")
    repos = [p for p in read(registry, []) if isinstance(p, str)]
    here = main_checkout(os.getcwd())
    if a.forget:
        repos = [p for p in repos if p != os.path.realpath(a.forget)]
    elif here and here not in repos and followed(here):
        repos.append(here)
    write(registry, json.dumps(repos, indent=1) + "\n")
    prev_board = read(os.path.join(HOME, "board.json"), {})
    prev_repos = prev_board.get("repos") if isinstance(prev_board, dict) else []
    old = {r["path"]: r for r in (prev_repos or []) if isinstance(r, dict) and isinstance(r.get("path"), str)}
    wanted = [p for p in repos if a.all or p == here]
    seen = {p: look(p) for p in wanted if os.path.isdir(p)}
    board = {"at": now_iso(),
             "repos": [seen[p] if p in seen else carry(old[p], p) if p in old else unavailable_entry(p) for p in repos]}
    write(os.path.join(HOME, "board.json"), json.dumps(board, indent=1) + "\n")
    write(os.path.join(HOME, "board.md"), render(board))
    shown = board["repos"] if a.all else [r for r in board["repos"] if r["path"] == here]
    payload = json.dumps({"board": os.path.join(HOME, "board.md"), "repos": [
        {"repo": r["repo"], "freshness": r["freshness"], "observed_at": r["observed_at"], "running": r["running"],
         "unreadable": r["unreadable"], "run": [i for i in r["items"] if i["who"] == "run"],
         "owner": sum(i["who"] == "owner" for i in r["items"]), "trail": r.get("trail")} for r in shown]}) + "\n"
    return emit_stdout(payload)


if __name__ == "__main__":
    sys.exit(main())
