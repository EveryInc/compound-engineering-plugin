#!/usr/bin/env python3
"""Which repository gets the next tokens, and how many. One budget, one schedule, for the person who pays.

  allocate.py check               is budget.yaml sound
  allocate.py jira-preview        read the Jira queue and local budget snapshot
  allocate.py jira-verify         verify the Jira source under the current host identity
  allocate.py next [--dry-run]    pick a repository and give it a grant, or say why not
  allocate.py finish --claim C --why nothing-left|limit|done|error
  allocate.py status              spent, landed and waiting
  allocate.py pause | resume
  allocate.py clear --path P      remove an allowance that a crash left behind

Reads ~/.compound-engineering/afg/budget.yaml and writes only allocator.json beside it
and the allowance of the repository it picks. It never merges, and a repository's own
settings and contract still decide everything that happens there.
Prints one JSON object. Exit 1: nothing to run now.
"""
import argparse
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

try:
    import fcntl
except ImportError:
    fcntl = None

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from autonomous import Failure, counted_landings  # noqa: E402
import contract  # noqa: E402
import jira  # noqa: E402
from host_settings import budget_document, create, home, jira_route, jira_settings  # noqa: E402
import usage  # noqa: E402

SCRIPT = os.path.join(os.path.dirname(os.path.realpath(__file__)), "autonomous.py")
REST = timedelta(hours=6)
KEYS = {"budget", "tokens_per_month", "keep_for_me", "my_hours", "jobs_at_once", "grant_hours", "grant_tokens", "waiting_limit", "repos"}


def now():
    return datetime.now(timezone.utc)


def iso(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def parsed(t):
    return datetime.fromisoformat(t.replace("Z", "+00:00"))


def emit(o, code=0):
    print(json.dumps(o, indent=2, sort_keys=True))
    return code


def number(c, key, default, low, high):
    v = c.get(key, default)
    if v is None:
        return None
    m = re.fullmatch(r"(\d{1,6})( million| thousand)?", str(v).replace("_", "")) or re.fullmatch(r"(\d{1,12})()", str(v).replace("_", ""))
    if not m or not low <= int(m[1]) * {" million": 10 ** 6, " thousand": 1000}.get(m[2], 1) <= high:
        raise contract.Unsound(f"{key} is a whole number from {low} to {high}")
    return int(m[1]) * {" million": 10 ** 6, " thousand": 1000}.get(m[2], 1)


def percent(v, where):
    m = re.fullmatch(r"(\d{1,3})%", str(v))
    if not m or int(m[1]) > 100:
        raise contract.Unsound(f"{where} is a percentage")
    return int(m[1])


def budget(document=None):
    c = budget_document() if document is None else document
    if not isinstance(c, dict) or c.get("budget") != "1":
        raise contract.Unsound("budget: 1 is the only version this reads")
    unknown = set(c) - KEYS - {"jira"}
    if unknown:
        raise contract.Unsound("budget.yaml has an unknown top-level key")
    hours = c.get("my_hours")
    if hours is not None and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d", str(hours)):
        raise contract.Unsound("my_hours is like 09:00-12:00")
    if "tokens_per_month" not in c:
        raise contract.Unsound("tokens_per_month is the limit, and has no default")
    out = {"tokens": number(c, "tokens_per_month", None, 1, 10 ** 12), "keep": percent(c.get("keep_for_me", "20%"), "keep_for_me"), "hours": hours,
           "jobs": number(c, "jobs_at_once", 1, 1, 8), "grant_hours": number(c, "grant_hours", 2, 1, 12),
           "grant_tokens": number(c, "grant_tokens", None, 1, 10 ** 12), "waiting": number(c, "waiting_limit", 5, 0, 1000), "repos": []}
    if not isinstance(c.get("repos"), list) or not c["repos"]:
        raise contract.Unsound("repos lists at least one repository")
    for r in c["repos"]:
        if not isinstance(r, dict) or set(r) - {"path", "share", "work"} or not isinstance(r.get("path"), str):
            raise contract.Unsound("a repository is { path: ..., share: ..%, work: everything or [kinds] }")
        work = r.get("work", "everything")
        if work != "everything" and not (isinstance(work, list) and work and all(isinstance(k, str) for k in work)):
            raise contract.Unsound(f"{r['path']}: work is everything, or a list of kinds")
        out["repos"].append({"path": os.path.realpath(os.path.expanduser(r["path"])), "share": percent(r.get("share", "100%"), f"{r['path']}: share"),
                             "work": None if work == "everything" else work})
    if len({r["path"] for r in out["repos"]}) != len(out["repos"]):
        raise contract.Unsound("a repository is listed twice")
    return out


def cmd_check(a):
    document = budget_document()
    settings = budget(document)
    jira_settings(document)
    return emit({"sound": True, **settings})


def read_state():
    try:
        with open(os.path.join(home(), "allocator.json"), encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {"claims": [], "paused": False}


@contextmanager
def state():
    """The allocator's own record, held while it is read and changed."""
    if fcntl is None:
        raise OSError("file locking is unavailable")
    os.makedirs(home(), mode=0o700, exist_ok=True)
    path = os.path.join(home(), "allocator.json")
    with open(path + ".lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        s = read_state()
        before = json.dumps(s, sort_keys=True)
        yield s
        if json.dumps(s, sort_keys=True) != before:
            store(path, s)


def store(path, value):
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(value, f, indent=1)
    os.replace(tmp, path)


def asked(path, *args):
    p = subprocess.run([sys.executable, SCRIPT, *args], cwd=path, capture_output=True, text=True, timeout=180)
    return json.loads(p.stdout)


def git(path, *args):
    p = subprocess.run(["git", *args], cwd=path, capture_output=True, text=True, timeout=60)
    if p.returncode != 0:
        raise OSError(p.stderr.strip()[:200])
    return p.stdout.strip()


def folders(path):
    return [x[len("worktree "):] for x in git(path, "worktree", "list", "--porcelain").splitlines() if x.startswith("worktree ")]


def main_checkout(path):
    if git(path, "rev-parse", "--is-bare-repository") == "true" or "\nbare" in git(path, "worktree", "list", "--porcelain").split("\n\n")[0]:
        raise OSError("a bare repository keeps its allowance elsewhere")
    return os.path.realpath(folders(path)[0])


def worked_in(path):
    """This repository's folders, those that are gone included."""
    out = set(folders(path))
    try:
        with open(os.path.join(os.path.dirname(allowance(path)), "worktrees.txt"), encoding="utf-8") as f:
            out |= set(f.read().splitlines())
    except FileNotFoundError:
        pass
    return sorted(out)


def allowance(path, make=False):
    d = main_checkout(path)
    for part in (".context", "compound-engineering", "afg"):
        d = os.path.join(d, part)
        if os.path.islink(d):
            raise OSError(f"{d} is a link")
        if make:
            os.makedirs(d, exist_ok=True)
    return os.path.join(d, "allowance.json")


def given(path):
    f = allowance(path)
    if os.path.islink(f):
        raise OSError(f"{f} is a link")
    if not os.path.exists(f):
        return None
    with open(f, encoding="utf-8") as h:
        held = json.load(h)
    if not isinstance(held, dict):
        raise OSError(f"{f} is not an allowance")
    return held


def rows(path):
    try:
        with open(os.path.join(os.path.dirname(allowance(path)), "ledger.jsonl"), encoding="utf-8") as f:
            return list(map(json.loads, f))
    except FileNotFoundError:
        return []


def open_claims(s):
    return [c for c in s["claims"] if not c.get("finished_at") and parsed(c["expires_at"]) > now()]


def this_month(s):
    start = now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return [c for c in s["claims"] if parsed(c["granted_at"]) >= start]


def cost(c):
    """What a claim is charged: what was measured, else all it was given, so an unknown never looks free."""
    return c["spent"] if c.get("spent") is not None else c.get("tokens") or 0


def mine(hours):
    if not hours:
        return False
    a, b = hours.split("-")
    t = datetime.now().strftime("%H:%M")
    return a <= t < b if a <= b else t >= a or t < b


def waiting(b):
    """Questions that runs left for the owner in these repositories, or None when that cannot be known."""
    paths, seen = {r["path"] for r in b["repos"]}, set()
    try:
        with open(os.path.join(home(), "board.json"), encoding="utf-8") as f:
            board = json.load(f)
        repos = [r for r in board["repos"] if r["path"] in paths]
        if any(r.get("unreadable") for r in repos):
            return None
        seen = {r["path"] for r in repos}
        count = sum(i["who"] == "owner" and i["by"] == "afg" for r in repos for i in r["items"])
    except FileNotFoundError:
        count = 0
    except (OSError, ValueError, KeyError, TypeError):
        return None
    # A repository that has been worked in and is not on the board could hold any number.
    return None if any(p not in seen and has_ledger(p) for p in paths) else count


def has_ledger(path):
    return os.path.exists(os.path.join(path, ".context", "compound-engineering", "afg", "ledger.jsonl"))


def budget_left(b, s):
    used = sum(cost(c) for c in this_month(s))
    return (None if b["tokens"] is None else b["tokens"] * (100 - b["keep"]) // 100 - used), used


def cmd_jira_preview(a):
    document = budget_document()
    b = budget(document)
    backlog = jira.observe(document)
    if backlog is None:
        return emit({"tracker": "github"})
    allocator = read_state()
    remaining, _ = budget_left(b, allocator)
    holds = []
    if allocator.get("paused"):
        holds.append("paused")
    if open_claims(allocator):
        holds.append("still-running")
    if mine(b["hours"]):
        holds.append("my-hours")
    if remaining is not None and remaining <= 0:
        holds.append("budget-spent")

    if backlog["status"] == "read-only" and document["jira"].get("projects"):
        route = {"status": "by-project"}
    elif len(b["repos"]) == 1:
        try:
            route = {"status": "candidate", "path": main_checkout(b["repos"][0]["path"])}
        except (OSError, IndexError, subprocess.SubprocessError):
            route = {"status": "held", "reason": "checkout-unavailable"}
    else:
        route = {"status": "held", "reason": "multiple-configured-repositories"}
    return emit({"tracker": "jira", "jira_backlog": backlog, "route": route, "duplicate_check": "unchecked",
                 "budget": {"holds": holds, "remaining": remaining, "repo_policy": "unchecked"}})


def cmd_jira_verify(a):
    document = budget_document()
    budget(document)
    settings = jira_settings(document)
    if settings is None:
        return emit({"verified": False, "why": "jira-not-configured"}, 1)
    try:
        jira.candidates(settings)
    except jira.Unavailable as error:
        return emit({"verified": False, "why": str(error)}, 1)
    store(os.path.join(home(), "jira-verified.json"), jira.verification_stamp(settings))
    return emit({"verified": True})


def cmd_next(a):
    b = budget()
    with state() as s:
        if s.get("paused"):
            return emit({"run": False, "why": "paused"}, 1)
        going = open_claims(s)
        if going:
            return emit({"run": False, "why": "still-running", "claim": {k: going[0][k] for k in ("id", "path", "expires_at")}}, 1)
        for c in s["claims"]:
            if not c.get("finished_at"):
                close(c, "expired")
            elif parsed(c["finished_at"]) > now() - timedelta(hours=26) and c.get("measured"):
                measure(c, s)
        if mine(b["hours"]):
            return emit({"run": False, "why": "my-hours"}, 1)
        left, used = budget_left(b, s)
        if left is not None and left <= 0:
            return emit({"run": False, "why": "budget-spent", "spent": used}, 1)
        queue = waiting(b)
        only_auto = queue is None or queue >= b["waiting"]
        skipped, able = {}, []
        for r in b["repos"]:
            try:
                reason, work = fits(r, s, only_auto)
            except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as e:
                reason, work = f"unreadable: {e}", None
            if reason:
                skipped[r["path"]] = reason
            else:
                able.append((sum(cost(c) or 1 for c in this_month(s) if c["path"] == r["path"]) / max(1, r["share"]), len(able), r, work))
        if not able:
            return emit({"run": False, "why": "nothing-fits", "repositories": skipped, "waiting_for_me": queue}, 1)
        _, _, r, work = min(able, key=lambda x: x[:2])
        tokens = min((x for x in (b["grant_tokens"], left) if x is not None), default=None)
        t = now()
        claim = {"id": secrets.token_hex(6), "path": r["path"], "work": work, "tokens": tokens, "jobs": b["jobs"], "granted_at": iso(t),
                 "expires_at": iso(t + timedelta(hours=b["grant_hours"]))}
        if a.dry_run:
            return emit({"run": True, "dry_run": True, "grant": {**claim, "id": None}, "skipped": skipped, "only_auto_merge": only_auto})
        s["claims"].append(claim)
        # A year is enough to see where tokens went.
        s["claims"] = [c for c in s["claims"] if parsed(c["granted_at"]) > t - timedelta(days=366)]
        # Recorded first: after a crash here the claim is known and nothing was given.
        store(os.path.join(home(), "allocator.json"), s)
        held = given(r["path"])
        if held and any(c["id"] == held.get("claim") for c in s["claims"] if c.get("finished_at")):
            # Closed, and its file could not be removed then.
            os.unlink(allowance(r["path"]))
        if not create(allowance(r["path"], make=True), {"version": 1, "jobs": claim["jobs"], "expires_at": claim["expires_at"], "granted_at": claim["granted_at"],
                      "claim": claim["id"], **({"work": work} if work is not None else {}), **({"tokens": tokens} if tokens is not None else {})}):
            claim.update(finished_at=iso(now()), why="another-allocator", spent=0)
            skipped[r["path"]] = "another-allocator"
            return emit({"run": False, "why": "nothing-fits", "repositories": skipped}, 1)
        claim["given"] = True
        store(os.path.join(home(), "allocator.json"), s)
        return emit({"run": True, "grant": claim, "skipped": skipped, "only_auto_merge": only_auto, "waiting_for_me": queue})


def fits(r, s, only_auto):
    """(why not, the kinds it may work on)."""
    path = r["path"]
    if not os.path.isdir(path):
        return "missing", None
    held = given(path)
    if held is not None:
        ours = any(c["id"] == held.get("claim") for c in s["claims"])
        if not ours:
            return "another-allocator", None
    last = next((c for c in reversed(s["claims"]) if c["path"] == path and c.get("finished_at")), None)
    if last and last.get("why") == "nothing-left" and parsed(last["finished_at"]) > now() - REST:
        return "nothing-left", None
    p = asked(path, "policy")
    if not p.get("active"):
        return p.get("reason", "inactive"), None
    lease = os.path.join(os.path.dirname(allowance(path)), "state.json")
    if os.path.exists(lease):
        with open(lease, encoding="utf-8") as f:
            held = json.load(f)
        if held.get("token") and parsed(held["at"]) > now() - timedelta(hours=3):
            return "run-active", None
    kinds = p.get("kinds")
    if kinds is None:
        if r["work"] is not None or only_auto:
            # Without a contract there are no kinds to choose between.
            return "no-contract", None
        return None, None
    work = [k for k, v in kinds.items() if v.get("team") and (r["work"] is None or k in r["work"])]
    if only_auto:
        work = [k for k in work if kinds[k]["team"]["then"] == "auto"]
    return (None, work) if work else ("no-work-listed", None)


def close(c, why):
    c["finished_at"], c["why"] = iso(now()), why
    if not c.get("given"):
        # It was recorded, and the repository never got it.
        c["spent"] = 0
        return
    try:
        c.setdefault("spent", None)
        measure(c)
        history = rows(c["path"])
        start = parsed(c["granted_at"])
        since = [r for r in history if parsed(r["at"]) >= start]
        c["landed"] = len({r.get("merge_sha") for r in counted_landings(history, since, c["path"])})
        c["parked"] = len({r["item"] for r in since if r["event"] == "park"})
    except (Failure, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as e:
        c["unread"] = str(e)[:200]
    try:
        held = given(c["path"])
        if held and held.get("claim") == c["id"]:
            # A run by hand is not held to a schedule's grant.
            os.unlink(allowance(c["path"]))
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as e:
        c["unread"] = str(e)[:200]


def measure(c, s=None):
    """Work that was going when a grant ended still counts as its own, for an hour."""
    try:
        until = iso(min(now(), parsed(c["finished_at"]) + timedelta(hours=1)) + timedelta(seconds=5))
        later = [x["granted_at"] for x in (s or {}).get("claims", []) if x["path"] == c["path"] and x["granted_at"] > c["granted_at"]]
        until = min([until, *later], key=parsed)
        n = usage.spent(worked_in(c["path"]), c["granted_at"], until)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        return
    if n is not None:
        c["spent"], c["measured"] = max(n, c.get("spent") or 0), True


def cmd_finish(a):
    with state() as s:
        c = next((c for c in s["claims"] if c["id"] == a.claim), None)
        if not c or c.get("finished_at"):
            return emit({"finished": False, "why": "no-such-claim"}, 1)
        close(c, a.why)
        return emit({"finished": True, "report": c})


def cmd_status(a):
    b = budget()
    with state() as s:
        month = this_month(s)
        per = {}
        for c in month:
            r = per.setdefault(c["path"], {"grants": 0, "spent": 0, "unmeasured": 0, "landed": 0})
            r["grants"] += 1
            r["landed"] += c.get("landed") or 0
            r["spent"] += c.get("spent") or 0
            r["unmeasured"] += bool(c.get("finished_at")) and c.get("spent") is None
        return emit({"paused": s.get("paused", False), "going": open_claims(s), "month": per, "charged": sum(cost(c) for c in month), "tokens_per_month": b["tokens"],
                     "keep_for_me": f"{b['keep']}%", "waiting_for_me": waiting(b), "last": s["claims"][-1] if s["claims"] else None})


def cmd_pause(a):
    with state() as s:
        s["paused"] = a.cmd == "pause"
    return emit({"paused": a.cmd == "pause"})


def cmd_clear(a):
    path = os.path.realpath(os.path.expanduser(a.path))
    with state() as s:
        held = given(path)
        if held is None:
            return emit({"cleared": False, "why": "none"}, 1)
        if any(c["id"] == held.get("claim") for c in open_claims(s)) or not any(c["id"] == held.get("claim") for c in s["claims"]):
            return emit({"cleared": False, "why": "in-use-or-not-ours"}, 1)
        os.unlink(allowance(path))
        return emit({"cleared": True})


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check").set_defaults(fn=cmd_check)
    sub.add_parser("jira-preview").set_defaults(fn=cmd_jira_preview)
    sub.add_parser("jira-verify").set_defaults(fn=cmd_jira_verify)
    p = sub.add_parser("next")
    p.add_argument("--dry-run", action="store_true")
    p.set_defaults(fn=cmd_next)
    p = sub.add_parser("finish")
    p.add_argument("--claim", required=True)
    p.add_argument("--why", required=True, choices=["nothing-left", "limit", "done", "error"])
    p.set_defaults(fn=cmd_finish)
    sub.add_parser("status").set_defaults(fn=cmd_status)
    for name in ("pause", "resume"):
        sub.add_parser(name).set_defaults(fn=cmd_pause)
    p = sub.add_parser("clear")
    p.add_argument("--path", required=True)
    p.set_defaults(fn=cmd_clear)
    a = ap.parse_args()
    try:
        return a.fn(a)
    except FileNotFoundError as e:
        return emit({"run": False, "why": "no-budget" if str(e.filename).endswith("budget.yaml") else "unreadable", "error": str(e)}, 1)
    except (contract.Unsound, OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as e:
        return emit({"run": False, "why": "unsound", "error": str(e)}, 1)


if __name__ == "__main__":
    sys.exit(main())
