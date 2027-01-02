"""How far one person lets AFG take their work in one repository.

autonomous.py runs this and hands itself in as `core`. The answer is a small file in the person's home folder, never in the
repository. It only limits: GitHub access and the repository's rules are asked again on every run, and settings files come first.
"""
import hashlib
import json
import os
import re
import tempfile
import time

import store

ANSWERS = ("merge", "pr", "branch")
REPOSITORY = re.compile(r"(?!\.\.?/)[A-Za-z0-9._-]+/(?!\.\.?$)[A-Za-z0-9._-]+")
SOURCE = "saved answer"
NOTE = "# What afg may do with this person's work in this repository. Written by `/afg`; delete it to be asked again.\n"


class Unreadable(Exception):
    pass


# --- the file -------------------------------------------------------------------

def file_of(repo):
    """Where this repository's answer is, or None when origin does not name one. Every spelling of origin gives the same file."""
    m = repo.origin()
    host = m[1].lower() if m else ""
    parts = ["github.com" if host.endswith(".github.com") else host, *(m[2].lower().split("/") if m else [])]
    if len(parts) != 3 or any(not re.fullmatch(r"[a-z0-9._-]+", p) or p in (".", "..") for p in parts):
        return None
    home = os.environ.get("COMPOUND_ENGINEERING_HOME") or os.path.expanduser("~/.compound-engineering")
    return os.path.join(home, "afg", "repos", parts[0], parts[1], parts[2] + ".yaml")


def read(path):
    """The saved answer, or None when there is none."""
    try:
        with open(path, encoding="utf-8") as f:
            lines = [x for x in f.read().splitlines() if x.strip() and not x.startswith("#")]
    except FileNotFoundError:
        return None
    except (OSError, UnicodeError) as e:
        raise Unreadable(f"{path}: {e}")
    out = {}
    for line in lines:
        key, sep, value = line.partition(":")
        try:
            value = json.loads(value)
        except ValueError:
            value = value.strip()
        if not sep or key in out:
            raise Unreadable(f"{path}: cannot read {line!r}")
        out[key] = value
    kinds = {"answer": str, "login": str, "whole_repository": bool, "target": str, "push": str}
    if set(out) != set(kinds) or any(type(out[k]) is not t for k, t in kinds.items()) or out["answer"] not in ANSWERS or not out["login"] \
            or not all(REPOSITORY.fullmatch(out[k]) for k in ("target", "push")):
        raise Unreadable(f"{path}: not an answer this can read")
    return out


def save(path, answer):
    os.makedirs(os.path.dirname(path), mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(NOTE + "".join(f"{k}: {json.dumps(v)}\n" for k, v in answer.items()))
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise


# --- what applies ---------------------------------------------------------------

def carried(core, repo):
    """The answer that could not be saved and that the run now holding the lease was given."""
    state = core.read_state(repo)
    try:
        return state.get("answer") if state.get("token") and core.parse_iso(state["at"]) + core.LEASE_TTL >= core.now() else None
    except (KeyError, TypeError, ValueError):
        return None


def governing(core, repo):
    """The answer that limits this run, a problem that stops it, or None when settings files alone decide, or nothing does."""
    if repo.upstream:
        return None
    path, answer, unread = file_of(repo), repo.given or (None if repo.beginning else carried(core, repo)), None
    if answer is None and path:
        try:
            answer = read(path)
        except Unreadable as e:
            unread = str(e)
    if answer is None and unread is None:
        return None
    settings = core.settings_of(repo)
    if settings == "local":
        # That file is this person's whole policy already.
        return None
    if unread:
        # It may hold a limit, and the settings alone would allow more.
        return {"problem": "preference-unreadable", "detail": unread} if settings else None
    if answer["login"] != repo.login or settings and answer["answer"] == "merge":
        return None
    if settings and {answer["target"].lower(), answer["push"].lower()} != {repo.home[0].lower()}:
        return {"problem": "destination-differs", "detail": f"the saved answer is for {answer['target']}, and {repo.home[0]} now has settings of its own"}
    foreign = not_ours(core, repo)
    return {"problem": "history-tracked", "detail": foreign} if foreign else answer


def not_ours(core, repo):
    """Why the history in the checkout may have come with the clone, or None. It could hold landings nobody here earned."""
    at = store.places(repo.main, None)[0]
    if not at or not os.path.lexists(at):
        return None
    listed = core.git("ls-files", "--", store.CHECKOUT, cwd=repo.main).stdout.strip()
    if listed:
        return f"{store.CHECKOUT} holds tracked files"
    links = [at, *(os.path.join(at, n) for n in os.listdir(at))] if os.path.isdir(at) else [at]
    link = next((p for p in links if os.path.islink(p)), None)
    return f"{link} is a link" if link else None


def policy(core, answer):
    """What an answer allows where the repository has no settings. Levels come from it, never from a profile."""
    return {**core.DEFAULTS, "autonomous_profile": None, "autonomous_ci": "if-running"}


def level(core, policy, landed):
    return "merge" if policy["saved"]["answer"] == "merge" and landed >= core.EARN_AFTER else "pr"


def pin(core, repo):
    """What a run started with, so that it never acts on more, or on less, than it was given."""
    answer = repo.answer
    return hashlib.sha256(json.dumps([core.settings_of(repo), answer], sort_keys=True).encode()).hexdigest()[:16] if answer else None


# --- what GitHub says -------------------------------------------------------------

def facts(core, repo, name):
    """GitHub's answer about a repository. Unreadable raises, so it never looks like permission."""
    if name.lower() not in repo.seen:
        d = core.gh_json("api", f"repos/{name}")
        if str(d.get("full_name", name)).lower() != name.lower():
            raise core.Failure(f"asked about {name} and GitHub answered for {d['full_name']}")
        repo.seen[name.lower()] = d
    return repo.seen[name.lower()]


def can_push(d):
    return (d.get("permissions") or {}).get("push") is True and d.get("archived") is not True


def refuses(d):
    """Why this account cannot open a pull request there, or None."""
    if d.get("archived") is True:
        return "archived"
    if d.get("has_pull_requests") is False:
        return "pull-requests-off"
    return "no-outside-pull-requests" if d.get("pull_request_creation_policy") not in (None, "all") and not can_push(d) else None


def others(core, repo, name):
    """Whether another account can push there, or None when GitHub does not say."""
    try:
        for page in range(1, 21):
            rows = core.gh_json("api", f"repos/{name}/collaborators?permission=push&affiliation=all&per_page=100&page={page}")
            if any(core.canonical(r) != repo.login for r in rows):
                return True
            if len(rows) < 100:
                return False if rows or page > 1 else None
    except core.UNREADABLE:
        pass
    return None


def shared(core, repo, name):
    """Unknown counts as shared."""
    return others(core, repo, name) is not False


# --- what a person can choose -------------------------------------------------------

def offers(core, repo):
    """(up to three choices this account can use here, which one to recommend and why, what they rest on)"""
    name = repo.home[0]
    here = facts(core, repo, name)
    push, who = can_push(here), others(core, repo, name) if can_push(here) else None
    found = {"can_push": push, "others_can_push": who if push else "unknown", "pull_requests": refuses(here) or "accepted"}
    if push and who is None:
        found["others_can_push"] = "unreadable, so treated as shared"
    earn = f"It starts with open pull requests. After {core.EARN_AFTER} changes have landed cleanly, AFG asks how this repository lands changes, and then merges"
    run = {"answer": "merge", "to": name, "push": name, "whole_repository": True,
           "means": f"AFG runs {name} for you, including other people's issues and pull requests. {earn} its own pull requests and may close "
                    "other people's items with evidence. It never merges or pushes to another person's pull request."}
    merge = {"answer": "merge", "to": name, "push": name, "means": f"AFG works only on its own changes. {earn} them when the repository's rules allow it."}
    pr = {"answer": "pr", "to": name, "push": name, "means": f"AFG opens pull requests in {name} and never merges them."}
    branch = {"answer": "branch", "to": name, "push": name, "means": "AFG prepares one finished branch at a time and publishes nothing. You open the pull request."}
    accepted = not refuses(here)
    if core.settings_of(repo):
        # The file decides; a person may only ask for less.
        return [pr] * (push and accepted) + [branch], None, found
    if here.get("archived") is True:
        return [], None, found
    if push:
        alone = who is False
        first = run if alone else merge
        choices = [first] + [pr] * accepted + [branch]
        pick = first if alone else pr if accepted else branch
        return choices, {"answer": pick["answer"], "to": name, "why": "no other account can push here" if alone else "other accounts can push here"}, found
    return [branch], {"answer": "branch", "to": name, "why": "this account cannot push here"}, found


def choose(core, repo, answer, to, whole):
    """(the answer to save, why not). What it grants was offered here, now, to this account."""
    choices, _, _ = offers(core, repo)
    fits = [c for c in choices if c["answer"] == answer and (to is None or c["to"].lower() == to.lower())]
    if not fits or whole and not fits[0].get("whole_repository"):
        return None, ("choice-not-offered", choices)
    if len({c["to"] for c in fits}) > 1:
        return None, ("destination-missing", choices)
    return {"answer": answer, "login": repo.login, "whole_repository": bool(whole), "target": fits[0]["to"], "push": fits[0]["push"]}, None


# --- commands ---------------------------------------------------------------------

def cmd_preference(core, a, repo):
    path = file_of(repo)
    if not path:
        return core.deny("origin-unreadable")
    if a.set or a.remove:
        with core.locked(repo):
            state = core.read_state(repo)
            if state.get("token") and core.parse_iso(state["at"]) + core.LEASE_TTL >= core.now():
                return core.deny("run-active", last_renewed=state["at"])
            return change(core, a, repo, path)
    settings, saved, unread = core.settings_of(repo), None, None
    try:
        saved = read(path)
    except Unreadable as e:
        unread = str(e)
    if saved and saved["login"] != repo.login:
        saved = None
    policy = core.load_policy(repo)
    if policy.get("saved") and store.find(repo.main, repo.common):
        # What a person landed since the last run counts from now on.
        with core.locked(repo):
            core.settle(repo, core.ledger(repo))
    out = {"repository": repo.home[0], "login": repo.login, "settings": settings, "saved": saved, "file": path,
           **({"unreadable": unread} if unread else {}), **({} if policy["active"] else {"reason": policy["reason"], "detail": policy.get("detail")})}
    if settings == "local":
        return core.emit({**out, "ask": None, "choices": [], "recommend": None, "detail": "config.local.yaml is this person's whole policy, and a saved answer changes nothing beside it"})
    choices, recommend, found = offers(core, repo)
    ask = "preference" if not settings and not saved and choices else None
    return core.emit({**out, "access": found, "choices": choices, "recommend": recommend, "ask": ask})


def change(core, a, repo, path):
    if a.remove:
        try:
            os.unlink(path)
        except FileNotFoundError:
            return core.emit({"removed": False})
        return core.emit({"removed": True})
    if core.settings_of(repo) == "local":
        return core.deny("settings-decide")
    answer, why = choose(core, repo, a.set, a.to, a.whole_repository)
    if why:
        return core.deny(why[0], choices=why[1])
    try:
        save(path, answer)
    except OSError as e:
        whole = " --whole-repository" if answer["whole_repository"] else ""
        return core.deny("not-saved", error=str(e), this_run=f"begin --answer {answer['answer']} --to {answer['target']}{whole}")
    return core.emit({"saved": answer, "file": path})


def give(core, a, repo):
    """Why `begin` cannot take the answer it was handed, or None. It is for an answer a person gave and that could not be saved."""
    path, settings = file_of(repo), core.settings_of(repo)
    if settings == "local" or not path:
        return ("settings-decide" if path else "origin-unreadable"), None
    try:
        kept = read(path)
    except Unreadable:
        if settings:
            return "preference-unreadable", None
        kept = None
    if kept and kept["login"] == repo.login:
        return "answer-saved", None
    answer, why = choose(core, repo, a.answer, a.to, a.whole_repository)
    repo.given = answer
    return why or None


def entry(core, repo, policy):
    """Why a run under this answer cannot start, or None."""
    answer = policy["saved"]
    target = facts(core, repo, answer["target"])
    if answer["answer"] == "branch":
        return "archived" if target.get("archived") is True else None
    if not can_push(facts(core, repo, answer["push"])):
        return "cannot-push"
    return refuses(target) if answer["answer"] == "pr" else None


def finished(core, repo, rows):
    """The prepared branch that waits for the person, or None once it is landed, removed or ended."""
    over = {r["job"] for r in rows if r["event"] == "job-end"}
    last = {r["job"]: r for r in rows if r["event"] == "adopt"}
    for r in reversed(list(last.values())):
        if not r.get("sha") or r["job"] in over or core.job_landed(rows, r["job"]):
            continue
        refs = core.git("for-each-ref", "--format=%(refname:short)", "--contains", r["sha"], "refs/heads", check=False).stdout.split()
        if not refs:
            continue
        merged = core.git("merge-tree", "--write-tree", repo.tip(), r["sha"], check=False)
        if merged.returncode == 0 and merged.stdout.split("\n")[0].strip() == core.git("rev-parse", f"{repo.tip()}^{{tree}}").stdout.strip():
            # A person landed it in another shape.
            continue
        return {"job": r["job"], "sha": r["sha"], "branches": refs, "what": (core.job_of(rows, r["job"]) or {}).get("what")}
    return None


def add_commands(core, add):
    def own(fn):
        return lambda a, repo: fn(core, a, repo)
    p = add("preference", own(cmd_preference), token=False)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--set", choices=ANSWERS, help="save the answer a person gave; without it, show what is saved and what can be chosen here")
    g.add_argument("--remove", action="store_true")
    target(p)
    return p


def target(p):
    p.add_argument("--to", help="the repository the work is for, as a choice names it")
    p.add_argument("--whole-repository", action="store_true", help="they chose to have the repository run for them, other people's items included")
