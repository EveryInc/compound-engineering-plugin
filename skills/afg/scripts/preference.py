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
# At most this many open pull requests of AFG's own where others work too, and in a project this account cannot push to.
SHARED_CAP, GUEST_CAP = 3, 1
# How merging works here, in the words settings files use, and two things only an answer holds.
TERMS = ("autonomous_landing", "autonomous_merge_method", "autonomous_ci", "autonomous_checks", "autonomous_landing_steps")
# What Compound Engineering leaves in a project that uses it. It goes nowhere else. A project without its settings has the default root, `docs`.
OURS = (*("docs/" + n for n in ("plans", "solutions", "brainstorms", "ideation")), ".compound-engineering", ".context", "CONCEPTS.md", "STRATEGY.md")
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
    more = {"terms": dict, "terms_declined": bool}
    if not set(kinds) <= set(out) <= set(kinds) | set(more) or any(type(v) is not {**kinds, **more}[k] for k, v in out.items()) \
            or out["answer"] not in ANSWERS or not out["login"] or not all(REPOSITORY.fullmatch(out[k]) for k in ("target", "push")) \
            or "terms" in out and unsound(out["terms"]):
        raise Unreadable(f"{path}: not an answer this can read")
    return out


def unsound(t):
    """What is wrong with these merge terms, or None."""
    wanted = {"autonomous_landing": ("pull-request", "direct"), "autonomous_merge_method": ("squash", "rebase", "merge"), "autonomous_ci": ("required", "if-running", "ignored")}
    if not isinstance(t, dict) or set(t) - {*TERMS, "landing_rule_file", "accepted_reviewers"}:
        return "unknown term"
    missing = [k for k in ("autonomous_landing", "autonomous_merge_method", "autonomous_checks") if not t.get(k)]
    if missing:
        return f"{', '.join(missing)} missing"
    odd = [k for k, v in wanted.items() if k in t and t[k] not in v]
    if odd:
        return f"{odd[0]} must be one of {', '.join(wanted[odd[0]])}"
    if t["autonomous_landing"] == "direct" and t["autonomous_merge_method"] == "rebase":
        return "direct landing is one commit (squash), or the merge of one (merge)"
    if t.get("autonomous_ci") == "ignored" and t["autonomous_landing"] != "direct":
        return "autonomous_ci: ignored needs direct landing"

    def texts(v, least=0):
        return isinstance(v, list) and len(v) >= least and all(isinstance(x, str) and x.strip() for x in v)
    checks = t["autonomous_checks"]
    if not isinstance(checks, list) or not all(isinstance(c, dict) and not set(c) - {"run", "paths"} and texts(list(c.values())) and c.get("run") for c in checks) \
            or any(re.search(r"[\[\]{},!\\]", c.get("paths", "")) for c in checks):
        return "a check needs run, and may have paths"
    if not texts(t.get("autonomous_landing_steps", [])) or not texts(t.get("accepted_reviewers", [])):
        return "autonomous_landing_steps and accepted_reviewers are lists of text"
    file = t.get("landing_rule_file")
    return None if file is None or isinstance(file, str) and t.get("autonomous_landing_steps") else "landing_rule_file is the file the landing steps are quoted from"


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

def after(core, land, reset):
    """Whether this landing came after that rejection. Where nobody can tell, the rejection counts as the later one."""
    # When GitHub says each merged or closed.
    if land.get("ended_at") and reset.get("ended_at"):
        return core.parse_iso(land["ended_at"]) > core.parse_iso(reset["ended_at"])
    return core.parse_iso(land.get("seen") or land["at"]) > core.parse_iso(reset.get("seen") or reset["at"])


def leased(core, state):
    return bool(state.get("token")) and core.parse_iso(state["at"]) + core.LEASE_TTL >= core.now()


def carried(core, repo):
    """The answer that could not be saved and that the run now holding the lease was given."""
    state = core.read_state(repo)
    try:
        return state.get("answer") if leased(core, state) else None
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
    if (settings or answer["answer"] == "merge") and {answer["target"].lower(), answer["push"].lower()} != {repo.home[0].lower()}:
        # Settings speak for origin, and nothing ever merges anywhere else.
        return {"problem": "destination-differs", "detail": f"the saved answer is for {answer['target']}, and this checkout is of {repo.home[0]}"}
    foreign = not_ours(core, repo)
    return {"problem": "history-tracked", "detail": foreign} if foreign else answer


def not_ours(core, repo):
    """Why the history in the checkout may have come with the clone, or None. It could hold landings nobody here earned."""
    at = store.places(repo.main, None)[0]
    if not at or not os.path.lexists(at):
        return None
    # A submodule or a link on the way there brings its own content.
    listed = [store.opens_as(n) for n in core.git("ls-files", "-z", cwd=repo.main).stdout.split("\0") if n]
    if any((n + "/").startswith(store.CHECKOUT + "/") or store.CHECKOUT.startswith(n + "/") for n in listed):
        return f"{store.CHECKOUT} holds tracked files"
    links = [at, *(os.path.join(at, n) for n in os.listdir(at))] if os.path.isdir(at) else [at]
    link = next((p for p in links if os.path.islink(p)), None)
    return f"{link} is a link" if link else None


def policy(core, answer):
    """What an answer allows where the repository has no settings. Levels come from it, never from a profile."""
    terms = answer.get("terms") or {}
    return {**core.DEFAULTS, "autonomous_profile": None, "autonomous_ci": "if-running", **{k: v for k, v in terms.items() if k in TERMS},
            "accepted_reviewers": [core.spell(x) for x in terms.get("accepted_reviewers") or []]}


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


def split(repo):
    a = repo.answer
    return bool(a) and "problem" not in a and a["target"].lower() != a["push"].lower()


def fork_of(d, name):
    return d.get("fork") is True and name.lower() in {str((d.get(k) or {}).get("full_name")).lower() for k in ("parent", "source")}


def from_ours(repo, pr):
    """Whether this pull request comes from where this run pushes."""
    if not split(repo):
        return not pr["isCrossRepository"]
    return f"{(pr.get('headRepositoryOwner') or {}).get('login')}/{(pr.get('headRepository') or {}).get('name')}".lower() == repo.answer["push"].lower()


def on_the_team(core, repo):
    """Whether this account counts as the project's own. Only a saved answer lets one that cannot push get this far."""
    return not repo.answer or can_push(facts(core, repo, repo.answer["target"]))


def others(core, repo, name):
    """Whether another account can push there, or None when GitHub does not say."""
    key = ("others", name.lower())
    if key not in repo.seen:
        repo.seen[key] = ask_others(core, repo, name)
    return repo.seen[key]


def ask_others(core, repo, name):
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

def own_work(core, repo, fork, parent):
    """(whether this fork is a project of its own, the evidence). None when the two cannot be compared."""
    name, out = fork["full_name"], {"of": parent["full_name"]}
    try:
        there = f"{parent['full_name'].replace('/', ':')}:{parent['default_branch']}"
        out["commits_of_its_own"] = core.gh_json("api", f"repos/{name}/compare/{there}...{fork['default_branch']}")["ahead_by"]
        out["merged_inside"] = bool(core.gh_json("pr", "list", "-R", name, "--state", "merged", "--limit", "1", "--json", "number"))
    except core.UNREADABLE as e:
        return None, {**out, "unreadable": str(e)}
    return out["commits_of_its_own"] > 0 or out["merged_inside"], out


def own_fork(core, repo, project):
    """This account's fork of the project, made now when it has none, or None when neither can be confirmed."""
    name = f"{repo.login}/{project.split('/')[1]}"
    try:
        try:
            d = core.gh_json("api", f"repos/{name}")
        except core.Failure as e:
            if "404" not in str(e):
                raise
            name = core.gh_json("api", "-X", "POST", f"repos/{project}/forks")["full_name"]
            for _ in range(1 if os.environ.get("AFG_NO_WAIT") else 20):
                # GitHub makes it in the background.
                try:
                    d = core.gh_json("api", f"repos/{name}")
                    if core.git("ls-remote", "--heads", repo.address(name), check=False).stdout.strip():
                        break
                except core.Failure:
                    pass
                time.sleep(0 if os.environ.get("AFG_NO_WAIT") else 3)
            else:
                return None
        return d["full_name"] if fork_of(d, project) and can_push(d) else None
    except core.UNREADABLE:
        return None


def offers(core, repo):
    """(up to three choices this account can use here, which one to recommend and why, what they rest on)"""
    name = repo.home[0]
    here = facts(core, repo, name)
    push = can_push(here)
    who = others(core, repo, name) if push else None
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

    def into(up, fork):
        """The choices for a project that takes changes from this account's fork."""
        there, where = up["full_name"], f"your fork {fork}" if fork else "your fork, which it finds or creates"
        outside = {"answer": "pr", "to": there, "push": fork, "means": f"AFG opens pull requests in {there} from {where}. Its maintainers decide what merges."}
        held = {**branch, "to": there, "push": fork or there, "means": f"AFG prepares one finished branch at a time for {there} and publishes nothing. You open the pull request."}
        return [] if up.get("archived") is True else [held] if refuses(up) else [outside, held]
    if core.settings_of(repo):
        # The file decides; a person may only ask for less.
        return [pr] * (push and accepted) + [branch], None, found
    if here.get("archived") is True:
        return [], None, found
    if not push:
        choices = into(here, None)
        why = "this account cannot push here" + ("" if accepted else ", and the project takes no pull requests from it")
        return choices, {"answer": choices[0]["answer"], "to": name, "why": why}, found
    alone, why = who is False, "no other account can push here" if who is False else "other accounts can push here"
    first = run if alone else merge
    pick = first if alone else pr if accepted else branch
    parent = (here.get("parent") or {}).get("full_name") if here.get("fork") is True else None
    if not parent:
        return [first] + [pr] * accepted + [branch], {"answer": pick["answer"], "to": name, "why": why}, found
    up = facts(core, repo, parent)
    own, found["fork"] = own_work(core, repo, here, up)
    found["fork"]["pull_requests"] = refuses(up) or "accepted"
    there = into(up, here["full_name"])
    if own is False and there:
        return there + [pr] * accepted, {"answer": there[0]["answer"], "to": up["full_name"], "why": f"this fork has no work of its own, so it looks made to contribute to {up['full_name']}"}, found
    choices = [first] + [pr] * accepted + (there[:1] if accepted else there[:1] or [branch])
    if own is None:
        return choices, None, found
    return choices, {"answer": pick["answer"], "to": name, "why": (f"this fork has work of its own, and {why}" if own else f"{up['full_name']} is archived, and {why}")}, found


def choose(core, repo, answer, to, whole):
    """(the answer to save, why not). What it grants was offered here, now, to this account."""
    choices, _, _ = offers(core, repo)
    fits = [c for c in choices if c["answer"] == answer and (to is None or c["to"].lower() == to.lower())]
    if not fits or whole and not fits[0].get("whole_repository"):
        return None, ("choice-not-offered", choices)
    if len({c["to"] for c in fits}) > 1:
        return None, ("destination-missing", choices)
    # Asked for only now: making a fork is part of what they chose.
    push = fits[0]["push"] or own_fork(core, repo, fits[0]["to"])
    if not push:
        return None, ("fork-not-confirmed", choices)
    return {"answer": answer, "login": repo.login, "whole_repository": bool(whole), "target": fits[0]["to"], "push": push}, None


# --- whose work it is ---------------------------------------------------------------

def everyones(core, repo, policy):
    """Whether a run may work on other people's items. Settings files have rules of their own for this."""
    answer = policy.get("saved")
    return not answer or policy["autonomous_profile"] is None and answer["answer"] == "merge" and answer["whole_repository"] \
        and can_push(facts(core, repo, answer["target"])) and not shared(core, repo, answer["target"])


def may_close(core, repo, policy, rows):
    """The same, and whether it may close them."""
    return not policy.get("saved") or everyones(core, repo, policy) \
        and core.landed_count(repo, rows, None) >= core.EARN_AFTER and not merge_reasons(core, repo, policy)


def merge_reasons(core, repo, policy):
    """What still keeps a run from merging once that is earned. Every term only restricts: the gate decides the rest."""
    answer = policy["saved"]
    if not can_push(facts(core, repo, answer["target"])):
        return ["cannot-push"]
    terms = answer.get("terms")
    if not terms:
        return ["terms-missing"]
    rules, file = terms.get("autonomous_landing_steps") or [], terms.get("landing_rule_file")
    if not rules:
        return ["landing-rule-missing"] if shared(core, repo, answer["target"]) else []
    return ["landing-rule-changed"] if file and not all(quoted(core, repo, r, file) for r in rules) else []


def taken(core, repo, issue):
    """Whether somebody else has this issue."""
    people = [core.canonical(x) for x in issue.get("assignees") or []]
    return bool(people) and repo.login not in people


def not_for_this_run(core, repo, policy, origin):
    """Why work may not start from this issue or pull request, or None."""
    kind, _, number = origin.partition(":")
    if kind not in ("issue", "pr") or not number.isdigit() or everyones(core, repo, policy):
        return None
    item = core.gh_json("api", f"repos/{repo.name}/issues/{number}")
    if "pull_request" in item:
        return None if core.canonical(item.get("user") or {}) == repo.login else "not-yours"
    return "issue-taken" if taken(core, repo, item) else None


def open_cap(core, repo, policy):
    target = policy["saved"]["target"]
    if not can_push(facts(core, repo, target)):
        return GUEST_CAP
    return min(policy["autonomous_open_pr_cap"], SHARED_CAP) if shared(core, repo, target) else policy["autonomous_open_pr_cap"]


def open_count(core, repo, rows, but=None):
    """Open pull requests of AFG's own, those that wait for a person included, and the jobs about to open one."""
    done = {r["job"] for r in rows if r["event"] == "job-end" or r["event"] == "adopt" and r.get("pr")}
    meant = {r["job"] for r in rows if (r["event"] == "job" and r.get("opens_pr") or r["event"] == "publish" and r["opens"])
             and core.parse_iso(r["at"]) > core.now() - core.timedelta(days=1)}
    return len(core.open_own_prs(repo, rows)) + sum(1 for j in meant - done - {but} if not core.job_landed(rows, j))


# --- publishing -----------------------------------------------------------------------

def brought(core, base, sha):
    """Files this change adds under a place only Compound Engineering uses, where the project has no such place."""
    start = core.git("merge-base", base, sha).stdout.strip()
    added = [n for n in core.git("diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", start, sha).stdout.split("\0") if n]
    kept = {p for p in OURS if core.git("ls-tree", "--full-tree", start, "--", p).stdout.strip()}
    return sorted(n for n in added if n.endswith("config.local.yaml") and n.startswith(".compound-engineering/")
                  or any(n == p or n.startswith(p + "/") for p in OURS if p not in kept))


def same_work(core, repo, rows, pr):
    """Whether this open pull request is one AFG opened and nobody has added to since."""
    mine = core.adopted(rows, pr["number"])
    return bool(mine) and pr["state"] == "OPEN" and core.canonical(pr["author"]) == repo.login and mine[-1]["head"] == pr["headRefOid"]


def cmd_publish(core, a, repo):
    """Say yes or no to one push, before it is made: this commit, to this branch, for this pull request. The caller pushes."""
    policy, rows = core.load_policy(repo), core.ledger(repo)
    if not policy["active"]:
        return core.deny(policy["reason"])
    answer = policy.get("saved")
    if not answer:
        return core.deny("no-saved-answer")
    if answer["answer"] == "branch":
        return core.deny("publishes-nothing")
    if policy["autonomous_landing"] == "direct":
        return core.deny("lands-directly")
    job = core.job_of(rows, a.job)
    if not job or a.job in {r["job"] for r in rows if r["event"] == "job-end"} or core.job_landed(rows, a.job):
        return core.deny("job-missing")
    if not core.TARGET.fullmatch(a.branch):
        return core.deny("branch-invalid")
    if not core.SHA.match(a.sha):
        return core.deny("sha-invalid")
    if core.level_for(policy, job["motion"], repo.login, core.landed_count(repo, rows, job["motion"])) == "report":
        return core.deny("level-report")
    target, push = facts(core, repo, answer["target"]), facts(core, repo, answer["push"])
    reasons, opened = [], [r for r in rows if r["event"] == "adopt" and r["job"] == a.job and r.get("pr")]
    if not can_push(push):
        reasons.append("cannot-push")
    if split(repo) and not fork_of(push, answer["target"]):
        reasons.append("fork-not-confirmed")
    if a.branch in (repo.default, repo.onto, push.get("default_branch")):
        reasons.append("default-branch")
    base, beside = core.git("merge-base", repo.tip(), a.sha).stdout.strip(), ()
    if a.pr is None:
        if refuses(target):
            reasons.append(refuses(target))
        if opened:
            reasons.append("job-already-used")
        if not any(r["event"] == "adopt" and r["job"] == a.job and r.get("sha") == a.sha for r in rows):
            reasons.append("not-adopted")
        if core.git("ls-remote", "--heads", repo.push_to, f"refs/heads/{a.branch}").stdout.strip():
            reasons.append("branch-taken")
        cap = open_cap(core, repo, policy)
        if open_count(core, repo, rows, but=a.job) >= cap:
            reasons.append("open-pr-cap")
    else:
        pr = core.pr_view(repo, a.pr)
        if not any(r["pr"] == a.pr for r in opened) or not same_work(core, repo, rows, pr) or pr["headRefName"] != a.branch:
            return core.deny("not-yours")
        beside = (pr["headRefOid"],)
        repo.fetch_pr(a.pr, pr["headRefOid"])
        if core.git("merge-base", "--is-ancestor", pr["headRefOid"], a.sha, check=False).returncode != 0:
            reasons.append("not-fast-forward")
    if not core.local_commits_own(repo, a.sha, beside, base):
        reasons.append("author-not-trusted")
    extra = brought(core, repo.tip(), a.sha)
    if extra:
        reasons.append("not-the-projects")
    if reasons:
        return core.deny(*reasons, **({"files": extra} if extra else {}))
    latest = core.gh_json("api", f"repos/{repo.name}/pulls?state=all&sort=created&direction=desc&per_page=1")
    with core.locked(repo):
        core.require_lease(repo, a.token)
        core.append(repo, "publish", job=a.job, sha=a.sha, to=answer["push"], branch=a.branch, base=repo.onto, opens=a.pr is None, pr=a.pr,
                    after=max([p["number"] for p in latest], default=0))
    # An address may carry origin's token, which git's own credentials replace.
    return core.emit({"authorized": a.sha, "push": [re.sub(r"^(https?://)[^/@]*@", r"\1", repo.push_to), f"{a.sha}:refs/heads/{a.branch}"], "repository": repo.name, "base": repo.onto,
                      "pr": a.pr})


def authorized(core, repo, rows, job, pr):
    """Whether this is the pull request whose push was allowed, or its branch as GitHub itself brought it up to date."""
    row = next((r for r in reversed(rows) if r["event"] == "publish" and r["job"] == job), None)
    if not row or row["branch"] != pr["headRefName"] or row["base"] != pr["baseRefName"] \
            or not (pr["number"] > row["after"] if row["opens"] else pr["number"] == row["pr"]):
        return False
    return row["sha"] == pr["headRefOid"] or updated(core, repo, rows, pr)


def merges_to(core, ours, theirs, commit):
    """Whether joining the two gives exactly the files of this commit."""
    joined = core.git("merge-tree", "--write-tree", ours, theirs, check=False)
    return joined.returncode == 0 and joined.stdout.split("\n")[0].strip() == core.git("rev-parse", f"{commit}^{{tree}}").stdout.strip()


def updated(core, repo, rows, pr):
    mine, head = core.adopted(rows, pr["number"]), pr["headRefOid"]
    if not mine or not any(r["event"] == "update" and r["pr"] == pr["number"] and r["head"] == mine[-1]["head"] for r in rows):
        return False
    repo.fetch_pr(pr["number"], head)
    parents = core.git("log", "-1", "--format=%P", head).stdout.split()
    if len(parents) != 2 or parents[0] != mine[-1]["head"] \
            or core.git("merge-base", "--is-ancestor", parents[1], repo.tip(fresh=True), check=False).returncode != 0:
        return False
    # Nothing in it but the two it joins.
    return merges_to(core, *parents, head)


def words(text):
    return " ".join(text.split())


def quoted(core, repo, rule, file):
    """Whether this text is in that file of the project as it is now."""
    found = core.git("show", f"{repo.policy_tip()}:{file}", check=False)
    return found.returncode == 0 and len(words(rule)) >= 10 and words(rule) in words(found.stdout)


def said(core, repo, number, text):
    """Whether this account already left this comment, as when a run stopped before it could record it."""
    return any(core.canonical(c["user"]) == repo.login and (c.get("body") or "").strip() == text
               for c in core.gh_list(repo.name, "issues", number, "comments"))


def cmd_claim(core, a, repo):
    """Claim an issue the way the project asks before work on it starts. The one thing a run does to an issue it did not open."""
    policy, rows = core.load_policy(repo), core.ledger(repo)
    answer = policy.get("saved")
    if not policy["active"] or not answer or answer["answer"] == "branch":
        return core.deny(policy.get("reason") or ("publishes-nothing" if answer else "no-saved-answer"))
    kind, _, number = ((core.job_of(rows, a.job) or {}).get("origin") or "").partition(":")
    if kind != "issue":
        return core.deny("job-missing")
    if not quoted(core, repo, a.rule, a.rule_file):
        return core.deny("rule-not-found")
    if a.comment is not None and not 0 < len(a.comment.strip()) <= 300:
        return core.deny("comment-invalid")
    with core.locked(repo):
        core.require_lease(repo, a.token)
        if any(r["event"] == "claim" and r["issue"] == int(number) for r in core.ledger(repo)):
            return core.deny("already-claimed")
        issue = core.gh_json("api", f"repos/{repo.name}/issues/{number}")
        if issue.get("state") != "open":
            return core.deny("not-open")
        if taken(core, repo, issue):
            return core.deny("issue-taken")
        if a.assign:
            core.gh("issue", "edit", number, "-R", repo.name, "--add-assignee", "@me")
            after = core.gh_json("api", f"repos/{repo.name}/issues/{number}")
            if repo.login not in [core.canonical(x) for x in after.get("assignees") or []]:
                return core.deny("not-confirmed-claimed")
        elif not said(core, repo, number, a.comment.strip()):
            core.gh("issue", "comment", number, "-R", repo.name, "--body", a.comment.strip())
        core.append(repo, "claim", issue=int(number), job=a.job, rule=a.rule, how="assign" if a.assign else "comment")
    return core.emit({"claimed": int(number)})


# --- finished work --------------------------------------------------------------------

def reviewed(rows, job, head):
    """Somebody who did not write this exact version has read it and found it ready."""
    subjects = {f"pr:{r['pr']}" if r.get("pr") else f"direct:{r['sha']}" for r in rows if r["event"] == "adopt" and r["job"] == job}
    last = next((r for r in reversed(rows) if r["event"] == "receipt" and r.get("kind") == "review" and r.get("subject") in subjects and r.get("head") == head), None)
    return bool(last and last["ok"])


def merges(core, repo, policy, rows, motion):
    """Whether this run may merge its own work of this kind, as far as its answer goes."""
    return core.level_for(policy, motion, repo.login, core.landed_count(repo, rows, motion)) == "merge" \
        and (policy["autonomous_profile"] is not None or not merge_reasons(core, repo, policy))


def asks_terms(core, repo, policy, rows):
    """What a person must still say before a run may merge, once that is earned. Declining settles it until they ask for it."""
    if policy["autonomous_profile"] is not None or policy["saved"]["answer"] != "merge" or policy["saved"].get("terms_declined") \
            or core.landed_count(repo, rows, None) < core.EARN_AFTER:
        return []
    return [x for x in merge_reasons(core, repo, policy) if x != "cannot-push"]


def told_terms(core, repo, policy, rows):
    """Inside locked(): the request for terms, made to the person once."""
    asks = asks_terms(core, repo, policy, rows)
    if not asks:
        return {}
    first = not any(r["event"] == "terms" and r["asked"] == asks for r in rows)
    if first:
        core.append(repo, "terms", asked=asks)
    return {"terms": asks, **({"tell_owner": "merging is earned, and a person must say how this repository lands changes before AFG merges: run /afg"} if first else {})}


def for_person(core, repo, policy, rows, job, pr):
    """Whether nothing is left for a run on its own open pull request, as long as its checks do not fail."""
    motion = (core.job_of(rows, job) or {}).get("motion")
    return reviewed(rows, job, pr["headRefOid"]) and pr.get("mergeable") != "CONFLICTING" and pr.get("reviewDecision") != "CHANGES_REQUESTED" \
        and not merges(core, repo, policy, rows, motion)


def told_scope(core, repo, policy, rows):
    """Inside locked(): what a run must tell the person once, when it may no longer work on other people's items."""
    answer = policy["saved"]
    if not answer["whole_repository"]:
        return {}
    look = everyones(core, repo, policy)
    last = next((r["whole"] for r in reversed(rows) if r["event"] == "scope"), True)
    if look != last:
        core.append(repo, "scope", whole=look)
    return {"whole_repository": look, **({} if look or not last else {"tell_owner": "another account may now push here, so this run leaves other people's issues and pull requests alone"})}


# --- commands ---------------------------------------------------------------------

def cmd_preference(core, a, repo):
    path = file_of(repo)
    if not path:
        return core.deny("origin-unreadable")
    if a.set or a.remove or a.terms or a.decline_terms:
        with core.locked(repo):
            state = core.read_state(repo)
            if leased(core, state):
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
    if policy.get("saved") and not settings and saved and saved["answer"] == "merge":
        rows = core.ledger(repo)
        asks = asks_terms(core, repo, policy, rows)
        out["merging"] = {"landed": core.landed_count(repo, rows, None), "earned_at": core.EARN_AFTER, "missing": merge_reasons(core, repo, policy)}
        ask = "terms" if asks else ask
    return core.emit({**out, "access": found, "choices": choices, "recommend": recommend, "ask": ask})


def change(core, a, repo, path):
    if a.remove:
        try:
            os.unlink(path)
        except FileNotFoundError:
            return core.emit({"removed": False})
        return core.emit({"removed": True})
    if a.terms or a.decline_terms:
        return agree(core, a, repo, path)
    if core.settings_of(repo) == "local":
        return core.deny("settings-decide")
    answer, why = choose(core, repo, a.set, a.to, a.whole_repository)
    if why:
        return core.deny(why[0], choices=why[1])
    try:
        before = read(path) or {}
        if all(before.get(k) == answer[k] for k in ("answer", "login", "target")):
            answer.update({k: before[k] for k in ("terms", "terms_declined") if k in before})
    except Unreadable:
        pass
    try:
        save(path, answer)
    except OSError as e:
        whole = " --whole-repository" if answer["whole_repository"] else ""
        return core.deny("not-saved", error=str(e), this_run=f"begin --answer {answer['answer']} --to {answer['target']}{whole}")
    return core.emit({"saved": answer, "file": path})


def agree(core, a, repo, path):
    """Save how merging works here, as a person confirmed it, or that they want to go on merging themselves."""
    policy = core.load_policy(repo)
    answer = dict(policy.get("saved") or {})
    if answer.get("answer") != "merge" or policy["autonomous_profile"] is not None:
        return core.deny(policy.get("reason") or "no-merge-answer", detail=policy.get("detail"))
    answer.pop("terms_declined", None)
    if a.decline_terms:
        # Terms confirmed earlier would still let a run merge.
        answer.pop("terms", None)
        answer["terms_declined"] = True
    else:
        try:
            terms = json.loads(core.sys.stdin.buffer.read())
        except ValueError:
            return core.deny("terms-unreadable")
        problem = unsound(terms)
        if problem:
            return core.deny("terms-unsound", detail=problem)
        answer["terms"] = terms
        missing = merge_reasons(core, repo, {**policy, "saved": answer})
        if missing:
            return core.deny(*missing)
    try:
        save(path, answer)
    except OSError as e:
        return core.deny("not-saved", error=str(e))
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
    if split(repo) and not fork_of(facts(core, repo, answer["push"]), answer["target"]):
        return "fork-not-confirmed"
    if answer["answer"] == "branch":
        return "archived" if target.get("archived") is True else None
    if not can_push(facts(core, repo, answer["push"])):
        return "cannot-push"
    return refuses(target) if answer["answer"] == "pr" else None


def squashed(core, tip, sha):
    """Whether a person landed this commit in another shape: at the tip, or at an earlier commit that the files have moved on from."""
    base = core.git("merge-base", tip, sha, check=False).stdout.strip()
    if not base:
        return False
    files = [n for n in core.git("diff", "--name-only", "--no-renames", "-z", base, sha).stdout.split("\0") if n]
    since = core.git("rev-list", "--first-parent", f"{base}..{tip}", "--", *files).stdout.split()
    return any(merges_to(core, c, sha, c) for c in [tip, *since])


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
        if squashed(core, repo.tip(), r["sha"]):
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
    g.add_argument("--terms", action="store_true", help="save the merge terms a person confirmed, as JSON on standard input: " + ", ".join(TERMS)
                   + ", landing_rule_file (where the landing steps are quoted from) and accepted_reviewers (whose comments on AFG's own pull requests do not stop a merge)")
    g.add_argument("--decline-terms", action="store_true", help="they go on merging themselves")
    target(p)
    p = add("publish", own(cmd_publish))
    p.add_argument("--job", required=True)
    p.add_argument("--sha", required=True)
    p.add_argument("--branch", required=True, help="the branch the commit goes to; a new one, unless --pr names its pull request")
    p.add_argument("--pr", type=int, help="the run's own open pull request that this adds to; without it, the push is for a new one")
    p = add("claim", own(cmd_claim))
    p.add_argument("--job", required=True, help="the job whose origin is the issue")
    p.add_argument("--rule", required=True, help="the project's own words that ask for a claim")
    p.add_argument("--rule-file", required=True)
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--assign", action="store_true")
    g.add_argument("--comment")


def target(p):
    p.add_argument("--to", help="the repository the work is for, as a choice names it")
    p.add_argument("--whole-repository", action="store_true", help="they chose to have the repository run for them, other people's items included")
