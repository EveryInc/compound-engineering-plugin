#!/usr/bin/env python3
"""Policy, state and landing gate for afg.

This script is the only writer of autonomous-mode state and the only path through which
autonomous mode merges, pushes to the default branch, updates a PR branch, or closes
an item. It reads policy and GitHub facts itself; a caller supplies only what to
act on and receipts the script checks.

Every subcommand prints one JSON object. Exit statuses:
  0  done, or allowed
  1  denied (the object carries "reasons")
  2  command-line misuse
  3  the repository, GitHub, or the store could not be read or written
Anything unreadable denies.
Where a subcommand accepts --dry-run (check <subcommand> --help), it previews without
performing the requested action, but may still update run bookkeeping (for example,
clean --dry-run renews the lease and records worktrees while removing nothing).

Store: <main checkout>/.context/compound-engineering/afg/ under a settings file, and
<git common dir>/compound-engineering/afg/ without one or in a bare repository. Every linked
worktree shares it, and history that exists stays where it is (store.py).
  state.json    the run lease
                What a person said of this repository is not here but in their home folder (preference.py).
  ledger.jsonl  append-only events: run, job, job-end, worker, worker-end, adopt, receipt, rule,
                main-check, looked, blocked, chose, audit, flags, publish, claim, scope, terms,
                upstream-rules, upstream-search, upstream-judge, upstream-ready, upstream-verdict,
                park, answer, retire, land-intent, land, rejected, close, update
  allowance.json  optional and always in the checkout's folder, written by whatever shares
                this machine's capacity across repositories: {"version": 1, "jobs": <at once>, "expires_at": <UTC>}, and
                optionally "work" (kinds of the contract), "tokens" and "granted_at".
                Present, it bounds every new job; this script only reads it.
"""
import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import lru_cache

try:
    import fcntl
except ImportError:
    fcntl = None

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import contract  # noqa: E402  the files beside this one
import page  # noqa: E402
import preference  # noqa: E402
import store  # noqa: E402
import upstream  # noqa: E402
import usage  # noqa: E402

LEASE_TTL = timedelta(hours=3)
EARN_AFTER = 5
LEVELS = ["report", "pr", "babysit", "merge"]
PROFILES = ["cautious", "balanced", "hands-off"]
MOTIONS = ["main-red", "bugs", "security", "backlog", "stack", "climb", "create"]
DEFAULT_MOTIONS = ["main-red", "bugs", "backlog", "stack"]
# motion -> (start, ceiling) per profile
_REPAIR = [("pr", "pr"), ("babysit", "merge"), ("merge", "merge")]
TABLE = {
    "main-red": _REPAIR,
    "bugs": _REPAIR,
    "backlog": _REPAIR,
    "stack": _REPAIR,
    "security": [("pr", "pr"), ("pr", "pr"), ("pr", "merge")],
    "climb": [("report", "report"), ("pr", "merge"), ("merge", "merge")],
    "create": [("report", "report"), ("pr", "pr"), ("pr", "merge")],
    # Upstream only, where nothing lands.
    "tend": [("pr", "pr")] * 3,
}
# The skill a job's work must have gone through. lfg is how work gets done; a measured search is the exception.
CALLEES = {"climb": ["ce-optimize", "lfg"], "tend": ["lfg"]}
# A job that answers someone's request records who asked.
ORIGIN_REQUIRED = {"bugs", "security", "backlog"}
# Nobody asked for this work, so the run says before it starts what the result would change.
DECIDES = {"climb", "create"}
DECISION_FORM = "if this comes out X we do Y, otherwise Z"
DECISION = re.compile(r"\s*if\b.+\botherwise\b.*\w", re.I | re.S)
# Jobs in a row that may take up one idea while another has had none.
FOLLOW_UPS = 2
DEFAULTS = {"autonomous_motions": DEFAULT_MOTIONS, "autonomous_jobs_per_hour": None, "autonomous_open_pr_cap": 5,
            "autonomous_overrides": [], "autonomous_trusted_authors": [], "autonomous_babysit_authors": [],
            "autonomous_rules": [], "autonomous_landing_steps": [], "autonomous_judges": [], "autonomous_ignored_checks": [], "autonomous_checks": [],
            "autonomous_landing": "pull-request", "autonomous_ci": "required", "autonomous_merge_method": None,
            "autonomous_target_branch": None}
CHOICES = {"autonomous_landing": ["pull-request", "direct", "upstream"], "autonomous_ci": ["required", "if-running", "ignored"],
           "autonomous_merge_method": ["squash", "rebase", "merge"]}
# How work lands is the repository's own rule; a local file may repeat it, never replace it.
FIXED = ["autonomous_landing", "autonomous_ci", "autonomous_merge_method", "autonomous_checks", "autonomous_ignored_checks",
         "autonomous_target_branch"]
# One branch, named exactly: no pattern, no ref syntax. Who approves it is the default branch's policy alone.
TARGET = re.compile(r"(?!.*\.\.)(?!.*//)(?!.*@\{)(?!.*\.lock$)(?!.*/$)(?!.*\.$)[A-Za-z0-9][A-Za-z0-9._/-]{0,199}")
# The approved landing branch of the policy read last, or None. Receipts and landings carry it, so one never counts for another.
ONTO = None
PARK_DAYS = 7
# What parked work may wait for, and for how long at most.
UNTIL = re.compile(r"date:([0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01]))|pr:([1-9][0-9]*)")
WAIT_DAYS = 30
# How many recent entries a digest prints of the kinds the owner need not be told, and how much of a long text and a hash.
DIGEST_RECENT, DIGEST_TEXT, DIGEST_HASH = 5, 160, 12
# How long a choice can still be checked and a reader's flags stay shown, and how much a reader may flag.
TRAIL_DAYS, FLAG_MAX, FLAG_TEXT = 7, 10, 400
ITEM_KINDS = ("pr", "issue", "main", "idea", "security", "commit", "sweep", "setting")
PARK_NEEDS = ("authority", "access", "fact", "later")
EVIDENCE = re.compile(r"^(commit:[0-9a-f]{40}|(pr|issue):[1-9][0-9]*)$")
JOBS_AT_ONCE = 2
JOBS_WITH_ROOM = 4
BUSY_PER_CPU = 4
LANES = 3
MACHINE_WAIT = 2 * 3600
# What can keep a job from starting now and passes without anyone deciding anything.
PASSING = {"machine-busy", "allowance-spent", "jobs-at-once"}
KEYS = {
    "autonomous_profile": "str",
    "autonomous_motions": "list",
    "autonomous_overrides": "maps",
    "autonomous_trusted_authors": "list",
    "autonomous_babysit_authors": "list",
    "autonomous_rules": "list",
    "autonomous_jobs_per_hour": "int",
    "autonomous_open_pr_cap": "int",
    "autonomous_landing": "str",
    "autonomous_ci": "str",
    "autonomous_merge_method": "str",
    "autonomous_checks": "maps",
    "autonomous_landing_steps": "list",
    "autonomous_judges": "list",
    "autonomous_ignored_checks": "list",
    "autonomous_upstream_open": "int",
    "autonomous_target_branch": "str",
}
OK_CONCLUSIONS = {"success", "neutral", "skipped"}
NOT_CI = {"issues", "issue_comment", "schedule", "workflow_dispatch", "discussion", "discussion_comment", "label",
          "milestone", "watch", "fork", "gollum", "public", "page_build", "pull_request_review_comment"}
SHA = re.compile(r"^[0-9a-f]{40}$")
TOKEN_HEX = 16

# Changes a human always lands. Matched against old and new paths, lowercased.
HARD_PATHS = [
    ("judge", rf"^(?:{re.escape(contract.PATH)}|{re.escape(contract.OLD)})$|^\.github/promises\.svg$"),
    ("judge", r"(^|/)\.(github|gitlab|circleci|buildkite|husky|compound-engineering|claude|codex|cursor|agents|vscode|devcontainer)/"),
    ("judge", r"(^|/)(\.gitlab-ci\.ya?ml|\.travis\.yml|azure-pipelines\.ya?ml|bitbucket-pipelines\.ya?ml|jenkinsfile|appveyor\.yml|\.drone\.yml)$|(^|/)\.githooks/"),
    ("judge", r"(^|/)(karma\.conf\.[^/]+|\.mocharc[^/]*|\.eslintrc[^/]*|phpunit\.xml[^/]*|[^/]*\.workspace\.[^/]+|jest\.setup\.[^/]+|tsconfig[^/]*\.json|turbo\.json|nx\.json|build\.gradle[^/]*|\.swcrc|biome\.jsonc?)$"),
    ("judge", r"(^|/)(\.pnpmfile\.c?js|pnpm-workspace\.yaml|build\.rs|gradlew[^/]*|pom\.xml|noxfile\.py|cmakelists\.txt|taskfile\.ya?ml|deno\.jsonc?|\.?mise\.toml|\.envrc|\.cursorrules|claude\.local\.md|action\.ya?ml|\.releaserc[^/]*)$|(^|/)(\.yarn|\.cargo|\.mvn)/"),
    # Installed packages are never source, and a tool's own settings decide what it reports.
    ("judge", r"(^|/)(node_modules|\.venv|venv|site-packages|vendor/bundle)/|\.env$"),
    ("judge", r"(^|/)\.[^/]+(rc|\.ya?ml|\.jsonc?|\.toml|\.c?js|\.ini|ignore)$|\.config\.[^/]+$"),
    ("judge", r"(^|/)(agents|claude|gemini|coding_standards|review)\.md$"),
    ("judge", r"(^|/)(\.mcp\.json|\.gitattributes|\.gitmodules|codeowners|makefile|rakefile|justfile|dockerfile[^/]*|docker-compose[^/]*|conftest\.py|pytest\.ini|tox\.ini|setup\.(py|cfg)|lefthook\.ya?ml|\.pre-commit-config\.ya?ml|\.npmrc|\.yarnrc[^/]*|bunfig\.toml|\.bundle/config|\.rspec)$"),
    ("judge", r"(^|/)(jest|vitest|vite|playwright|cypress|babel|webpack|rollup|eslint|karma|metro)[^/]*\.config\.[^/]+$"),
    ("judge", r"(^|/)(spec|test|tests)/(.*_helper\.rb|setup\.[^/]+|rails_helper\.rb)$"),
    ("judge", r"(^|/)(bin|script|scripts)/"),
    ("migration", r"(^|/)(migrations?|migrate)/|(^|/)(schema|structure)\.(rb|sql|prisma)$|\.sql$"),
    ("permissions", r"(^|[/_.-])(auth|oauth|sso|saml|authn|authz|authentication|authorization|permissions?|policies|policy|roles?|acl|rbac|sessions?|login|passwords?|iam)([/_.-]|$)"),
    ("billing", r"(^|[/_.-])(billing|payments?|stripe|subscriptions?|invoices?|checkout|pricing|charges?|refunds?)([/_.-]|$)"),
    ("secrets", r"(^|/)\.env([.]|$)|\.(pem|key|p12|pfx|keystore)$|(^|[/_.-])(secrets?|credentials?)([/_.-]|$)"),
    ("release", r"(^|/)(version|\.goreleaser[^/]*|release[^/]*|changelog\.md|.*\.gemspec|fastlane/.*)$|(^|/)(terraform|k8s|helm|deploy)/|\.tf$"),
]
HARD_LINES = [
    ("data-deletion", r"\b(drop\s+(table|column|database)|truncate\s+table|delete\s+from)\b|\b(delete_all|destroy_all|deleteMany|drop_table|remove_column)\b"),
    ("secrets", r"BEGIN [A-Z ]*PRIVATE KEY|(api[_-]?key|secret|password|access[_-]?token)['\"]?\s*[:=]\s*['\"][^'\"]{8,}"),
]
TEST_FILE = re.compile(r"(^|/)(tests?|specs?|__tests__|e2e|cypress)/|[._-](test|spec)\.[^/]+$|(^|/)test_[^/]+\.py$")
NOT_A_TEST = re.compile(r"^\s*($|//|#\s|import\s[^'\"]*\sfrom\s*['\"][^'\"]+['\"];?\s*$|from\s+\S+\s+import\s+[\w, ]+$)")
# What decides only what a check reports. Anything else that judges a change can also run, grant or publish.
GUARD = re.compile(
    r"(^|/)(\.rubocop[^/]*\.ya?ml|\.eslintrc(\.json|\.ya?ml)?|\.eslintignore|\.prettierrc(\.json|\.ya?ml)?|\.prettierignore|"
    r"\.stylelintrc(\.json|\.ya?ml)?|\.stylelintignore|\.oxlintrc\.json|biome\.jsonc?|\.markdownlint(\.json|\.ya?ml)?|\.golangci\.ya?ml|\.flake8|\.pylintrc|"
    r"\.?ruff\.toml|\.erb[-_]lint\.ya?ml|\.reek\.ya?ml|\.standard\.ya?ml|\.editorconfig|brakeman\.ignore)$")
# The project's own test folder, which nothing ships from.
OWN_TEST = re.compile(r"^((desktop|demo|frontend|sync|bridge|live|web)/)?(test|tests|spec)/")
# Dependency manifests pass only when nothing but version numbers changed.
MANIFEST = re.compile(r"(^|/)(package\.json|gemfile|cargo\.toml|pyproject\.toml|go\.mod|requirements[^/]*\.txt|composer\.json)$")
LOCKFILE = re.compile(r"(^|/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|gemfile\.lock|cargo\.lock|poetry\.lock|uv\.lock|go\.sum|composer\.lock)$")
VERSION = re.compile(r"v?\d+(?:\.\d+)+(?:[-+.][0-9A-Za-z.-]+)?")


class Failure(Exception):
    pass


# What a read raises when a fact is missing, malformed or out of reach.
UNREADABLE = (Failure, OSError, KeyError, TypeError, ValueError, AttributeError)


def emit(obj, code=0):
    sys.stdout.write(json.dumps(obj, indent=2, sort_keys=True) + "\n")
    return code


def deny(*reasons, **extra):
    return emit({"allowed": False, "reasons": list(dict.fromkeys(reasons)), **extra}, 1)


def now():
    return datetime.now(timezone.utc)


def iso(t):
    return t.isoformat(timespec="seconds").replace("+00:00", "Z")


def parse_iso(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


# --- processes ---------------------------------------------------------------

def _env():
    env = dict(os.environ)
    for k in ("GH_REPO", "GH_FORCE_TTY", "CLICOLOR_FORCE", "FORCE_COLOR"):
        env.pop(k, None)
    env.update(NO_COLOR="1", GIT_TERMINAL_PROMPT="0", GH_PROMPT_DISABLED="1")
    return env


def run(args, cwd=None, timeout=180):
    try:
        p = subprocess.run(args, cwd=cwd, env=_env(), capture_output=True, timeout=timeout)
        # Decoded here so a carriage return inside a line is kept, not turned into a line end.
        p.stdout, p.stderr = (x.decode("utf-8", "surrogateescape") for x in (p.stdout, p.stderr))
        return p
    except (OSError, subprocess.TimeoutExpired) as e:
        raise Failure(f"{args[0]} could not run: {e}")


def git(*args, cwd=None, check=True):
    r = run(["git", *args], cwd=cwd)
    if check and r.returncode != 0:
        raise Failure(f"git {' '.join(args[:3])}: {r.stderr.strip()}")
    return r


def gh(*args):
    if gh.read_only and not upstream.readable(args):
        raise Failure(f"gh {' '.join(args[:2])} could change a project this account does not maintain")
    r = run(["gh", *args])
    if r.returncode != 0:
        raise Failure(f"gh {' '.join(args[:4])}: {(r.stderr or r.stdout).strip()}")
    return r.stdout


gh.read_only = False


def gh_json(*args):
    out = gh(*args)
    try:
        return json.loads(out)
    except ValueError as e:
        raise Failure(f"gh {' '.join(args[:3])} returned invalid JSON: {e}")


def gh_list(repo, kind, number, what):
    """A complete listing, or a Failure when it cannot be read completely."""
    out = []
    for page in range(1, 11):
        rows = gh_json("api", f"repos/{repo}/{kind}/{number}/{what}?per_page=100&page={page}")
        if not isinstance(rows, list):
            break
        out += rows
        if len(rows) < 100:
            return out
    raise Failure(f"too many {what} on {kind} {number} to read completely")


# --- repository --------------------------------------------------------------

class Repo:
    def __init__(self):
        common = git("rev-parse", "--path-format=absolute", "--git-common-dir").stdout.strip()
        self.common = os.path.realpath(common)
        first = git("worktree", "list", "--porcelain").stdout.strip().split("\n\n")[0].splitlines()
        self.main = None if "bare" in first else os.path.realpath(first[0][len("worktree "):])
        self._gh = self._home = self._tip = self._home_tip = self._login = self._up = self._onto = self._land_tip = self._answer = None
        self.beginning = False
        # An answer handed to `begin`, and what GitHub said about repositories so far.
        self.given, self.seen = None, {}

    @property
    def upstream(self):
        """In upstream mode, the fork and its parent. Every fact here is then about the parent."""
        if self._up is None:
            self._up = upstream.facts(sys.modules[__name__], self) if upstream.wanted(sys.modules[__name__], self) else False
        return self._up

    @property
    def answer(self):
        """The saved answer that limits this run, a dict with a "problem" that stops it, or None."""
        if self._answer is None:
            self._answer = preference.governing(sys.modules[__name__], self) or False
        return self._answer or None

    @property
    def push_to(self):
        push = (self.answer or {}).get("push")
        return self.address(push) if push and push.lower() != self.home[0].lower() else "origin"

    @property
    def away(self):
        """(name, default branch) of the repository the work is for, when a saved answer names another one than origin."""
        target = (self.answer or {}).get("target")
        if not target or target.lower() == self.home[0].lower():
            return None
        d = preference.facts(sys.modules[__name__], self, target)
        return d["full_name"], d["default_branch"]

    @property
    def source(self):
        """Where git reads the repository the work is for."""
        return self.address(self.name) if self.away else "origin"

    def address(self, name):
        """The same transport and credentials as origin, with only the name changed. No remote is added."""
        m = self.origin()
        return m.string[:m.start(2)] + name + m.string[m.end(2):]

    def origin(self):
        """Origin's URL matched as (1: host, 2: owner/name), or None when it is not a repository URL."""
        url = git("config", "--get", "remote.origin.url", check=False).stdout.strip()
        return re.search(r"^(?:[a-z+]+://)?(?:[^@/]+@)?([^/:]+)(?::\d+)?[:/]([^/:]+/[^/]+?)(?:\.git)?/?$", url)

    @property
    def info(self):
        """The name and default branch of the repository the work is for."""
        if self._gh is None:
            if not self.upstream:
                self._gh = self.away or self.home
            elif "problem" in self.upstream:
                raise Failure(f"{self.upstream['problem']}: {self.upstream['detail']}")
            else:
                self._gh = (self.upstream["parent"], self.upstream["parent_default"])
        return self._gh

    @property
    def home(self):
        """Origin's name and default branch."""
        if self._home is None:
            # Settings and code come from origin, so GitHub facts must be about origin too.
            m = self.origin()
            if not m:
                raise Failure("origin is not a GitHub repository URL")
            d = gh_json("repo", "view", f"{m[1]}/{m[2]}", "--json", "nameWithOwner,defaultBranchRef")
            if d["nameWithOwner"].lower() != m[2].lower():
                raise Failure(f"origin is {m[2]} but GitHub answered for {d['nameWithOwner']}")
            self._home = (d["nameWithOwner"], d["defaultBranchRef"]["name"])
        return self._home

    @property
    def name(self):
        return self.info[0]

    @property
    def default(self):
        return self.info[1]

    @property
    def login(self):
        if self._login is None:
            self._login = gh_json("api", "user")["login"].lower()
        return self._login

    @property
    def onto(self):
        """The branch pull requests land on: the default branch, or the one target the default branch's policy approves."""
        if self._onto is None:
            # Set before reading policy, so whatever that read touches sees the default branch.
            self._onto = self.default
            if not self.upstream:
                load_policy(self)
        return self._onto

    def tip(self, fresh=False):
        """The tip of the landing branch. Everything about landing is judged on it; policy never is (policy_tip)."""
        if self.onto == self.default:
            return self.policy_tip(fresh)
        if fresh or self._land_tip is None:
            ref = f"refs/remotes/origin/{self.onto}"
            git("fetch", "--quiet", "--no-tags", "origin", f"+refs/heads/{self.onto}:{ref}")
            self._land_tip = git("rev-parse", ref).stdout.strip()
        return self._land_tip

    def policy_tip(self, fresh=False):
        """The tip of the default branch, where the contract, maps and a project's rules are read, and settings too where it is origin's."""
        if not self.upstream and not self.away:
            return self.home_tip(fresh)
        if fresh or self._tip is None:
            ref = f"refs/afg/{'parent' if self.upstream else 'target'}/{self.default}"
            kept = upstream.kept_tip(sys.modules[__name__], self) if self.upstream else None
            if kept:
                self._tip = kept
                return kept
            upstream.plain(sys.modules[__name__], ref)
            git("fetch", "--quiet", "--no-tags", self.upstream["parent_url"] if self.upstream else self.source, f"+refs/heads/{self.default}:{ref}")
            self._tip = git("rev-parse", ref).stdout.strip()
        return self._tip

    def home_tip(self, fresh=False):
        """The tip of origin's default branch. Settings are only ever read here."""
        if fresh or self._home_tip is None:
            ref = f"refs/remotes/origin/{self.home[1]}"
            git("fetch", "--quiet", "--no-tags", "origin", f"+refs/heads/{self.home[1]}:{ref}")
            self._home_tip = git("rev-parse", ref).stdout.strip()
        return self._home_tip

    def fetch_pr(self, number, expected):
        ref = f"refs/afg/pr-{number}"
        git("fetch", "--quiet", "--no-tags", self.source, f"+refs/pull/{number}/head:{ref}")
        got = git("rev-parse", ref).stdout.strip()
        if got != expected:
            raise Failure(f"fetched head {got[:12]} is not {expected[:12]}")


# --- policy ------------------------------------------------------------------

def strip_comment(line):
    out, quote = [], ""
    for i, ch in enumerate(line):
        prev = line[i - 1] if i else " "
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "'\"" and prev in " \t[{,:":
            quote = ch
        elif ch == "#" and prev in " \t":
            break
        out.append(ch)
    return "".join(out).rstrip()


def split_flow(text):
    parts, buf, quote = [], "", ""
    for i, ch in enumerate(text):
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "'\"" and (not buf.strip() or buf.rstrip().endswith(":")):
            quote = ch
        elif ch == ",":
            parts.append(buf)
            buf = ""
            continue
        buf += ch
    if buf.strip():
        parts.append(buf)
    return [p.strip() for p in parts]


def scalar(raw):
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "'\"":
        return raw[1:-1]
    return raw


def flow_map(text, where):
    if not (text.startswith("{") and text.endswith("}")):
        raise ValueError(f"{where}: expected {{ key: value, ... }}")
    out = {}
    for part in split_flow(text[1:-1]):
        key, sep, val = part.partition(":")
        if not sep:
            raise ValueError(f"{where}: expected key: value in {part!r}")
        out[key.strip()] = scalar(val)
    return out


def parse_policy(text, label):
    """The autonomous_* keys of one config file. Raises ValueError on anything malformed."""
    values, key = {}, None
    for n, raw in enumerate(text.lstrip("﻿").splitlines(), 1):
        line, where = strip_comment(raw), f"{label}:{n}"
        if not line.strip():
            continue
        body = line.strip()
        if body[0] == "-" and key is not None:
            item = body[1:].strip()
            if KEYS[key] == "maps":
                values[key].append(flow_map(item, where) if item.startswith("{") else dict([pair(item, where)]))
            elif KEYS[key] == "list" and item:
                values[key].append(scalar(item))
            else:
                raise ValueError(f"{where}: {key} does not take a list item here")
            continue
        if line[0] in " \t":
            if key is None:
                continue
            if KEYS[key] == "maps" and values[key]:
                k, v = pair(body, where)
                values[key][-1][k] = v
                continue
            raise ValueError(f"{where}: unexpected line under {key}")
        name, sep, rest = line.partition(":")
        name, rest, key = name.strip(), rest.strip(), None
        if not name.startswith("autonomous_"):
            continue
        if not sep or name not in KEYS:
            raise ValueError(f"{where}: unknown key {name}")
        if name in values:
            raise ValueError(f"{where}: {name} is set twice")
        kind = KEYS[name]
        if kind in ("list", "maps"):
            if rest == "":
                values[name], key = [], name
            elif rest.startswith("[") and rest.endswith("]") and (kind == "list" or rest == "[]"):
                values[name] = [scalar(p) for p in split_flow(rest[1:-1])]
            else:
                raise ValueError(f"{where}: {name} must be a list")
        elif rest == "":
            continue
        elif kind == "int":
            if not re.fullmatch(r"\d{1,3}", rest):
                raise ValueError(f"{where}: {name} must be a whole number")
            values[name] = int(rest)
        elif kind == "bool":
            if rest not in ("true", "false"):
                raise ValueError(f"{where}: {name} must be true or false")
            values[name] = rest == "true"
        else:
            values[name] = scalar(rest)
    if values.get("autonomous_profile", PROFILES[0]) not in PROFILES:
        raise ValueError(f"{label}: autonomous_profile must be one of {', '.join(PROFILES)}")
    for k, allowed in CHOICES.items():
        if values.get(k, allowed[0]) not in allowed:
            raise ValueError(f"{label}: {k} must be one of {', '.join(allowed)}")
    if values.get("autonomous_ci") == "ignored" and values.get("autonomous_landing") != "direct":
        raise ValueError(f"{label}: autonomous_ci: ignored needs autonomous_landing: direct")
    if "autonomous_target_branch" in values:
        if not TARGET.fullmatch(values["autonomous_target_branch"]) or values["autonomous_target_branch"] == "HEAD":
            raise ValueError(f"{label}: autonomous_target_branch names one branch exactly, without patterns")
        if values.get("autonomous_landing", "pull-request") != "pull-request":
            raise ValueError(f"{label}: autonomous_target_branch needs autonomous_landing: pull-request")
    if values.get("autonomous_landing") == "direct" and values.get("autonomous_merge_method") == "rebase":
        raise ValueError(f"{label}: direct landing is one commit (squash), or the merge of one (merge)")
    for c in values.get("autonomous_checks", []):
        if set(c) - ({"run", "paths", "for"} if values.get("autonomous_landing") == "upstream" else {"run", "paths"}) or not c.get("run"):
            raise ValueError(f"{label}: a check needs run, and may have paths")
        globs(c.get("paths", ""), label)
    for g in values.get("autonomous_judges", []):
        globs(g, label)
    here = values.get("autonomous_landing") == "upstream"
    if not here and any(k.startswith("autonomous_upstream") for k in values):
        raise ValueError(f"{label}: autonomous_upstream_open needs autonomous_landing: upstream")
    for m in values.get("autonomous_motions", []):
        if m not in (upstream.MOTIONS if here else MOTIONS):
            raise ValueError(f"{label}: unknown motion {m}")
    for k in ("autonomous_trusted_authors", "autonomous_babysit_authors"):
        if k in values:
            values[k] = [spell(v) for v in values[k]]
    for o in values.get("autonomous_overrides", []):
        if "author" in o:
            o["author"] = spell(o["author"])
        if set(o) - {"motion", "author", "max"} or o.get("max") not in LEVELS or len(o) < 2:
            raise ValueError(f"{label}: an override needs max (one of {', '.join(LEVELS)}) and motion or author")
        if "motion" in o and o["motion"] not in MOTIONS:
            raise ValueError(f"{label}: unknown motion {o['motion']}")
    return values


def globs(text, label):
    if re.search(r"[\[\]{},!\\]", text):
        raise ValueError(f"{label}: paths take * ** and ? only, separated by spaces: {text!r}")


def spell(login):
    """The one spelling every author comparison uses."""
    return re.sub(r"^app/(.*)$", r"\1[bot]", login.strip().lstrip("@").lower())


def pair(text, where):
    k, sep, v = text.partition(":")
    if not sep:
        raise ValueError(f"{where}: expected key: value")
    return k.strip(), scalar(v)


def settings_texts(repo):
    """(the settings file on the default branch, the local one), each "" when there is none."""
    tip, path = repo.home_tip(), ".compound-engineering/config.yaml"
    listed = git("ls-tree", "--full-tree", "--name-only", tip, "--", path).stdout.strip()
    team, mine = git("show", f"{tip}:{path}").stdout if listed else "", ""
    local = os.path.join(repo.main, ".compound-engineering", "config.local.yaml") if repo.main else ""
    if local and os.path.isfile(local):
        with open(local, encoding="utf-8") as f:
            mine = f.read()
    return team, mine


def mentions_settings(text):
    """Whether any line sets, or tries to set, an autonomous_* key. Parsed values cannot say: an empty one is dropped."""
    return any(re.match(r"[\W_]*autonomous|\{.*autonomous", strip_comment(line).strip(), re.I) for line in text.lstrip("\ufeff").splitlines())


def settings_of(repo):
    """Which settings files speak here: "committed", "local" or None. The committed one decides what the other may do."""
    team, mine = map(mentions_settings, settings_texts(repo))
    return "committed" if team else "local" if mine else None


def load_policy(repo):
    if repo.upstream:
        return load_upstream(repo)
    global ONTO
    ONTO, repo._onto = None, repo.default
    saved = repo.answer
    if saved and "problem" in saved:
        return {"active": False, "reason": saved["problem"], "detail": saved["detail"]}
    tip = repo.policy_tip()
    team_text, local_text = settings_texts(repo)
    try:
        team = parse_policy(team_text, "config.yaml")
        mine = parse_policy(local_text, "config.local.yaml")
        odd = upstream.unread(sys.modules[__name__], local_text)
        if odd:
            raise ValueError(f"config.local.yaml: a setting that cannot be read: {odd.strip()}")
    except ValueError as e:
        return {"active": False, "reason": "policy-malformed", "detail": str(e)}
    if "upstream" in (team.get("autonomous_landing"), mine.get("autonomous_landing")):
        return {"active": False, "reason": "policy-malformed", "detail": "autonomous_landing: upstream belongs in config.local.yaml, in plain form"}
    if "autonomous_profile" in team:
        p = {**DEFAULTS, **team}
        source = "default branch, tightened by config.local.yaml" if mine else "default branch"
        if "autonomous_profile" in mine:
            p["autonomous_profile"] = min(p["autonomous_profile"], mine["autonomous_profile"], key=PROFILES.index)
        for k in ("autonomous_motions", "autonomous_trusted_authors", "autonomous_babysit_authors"):
            if k in mine:
                p[k] = [v for v in p[k] if v in mine[k]]
        for k in ("autonomous_jobs_per_hour", "autonomous_open_pr_cap"):
            if k in mine:
                p[k] = mine[k] if p[k] is None else min(p[k], mine[k])
        conflicts = [k for k in FIXED if k in mine and mine[k] != p[k]]
        if conflicts:
            return {"active": False, "reason": "policy-malformed",
                    "detail": f"config.local.yaml cannot replace the repository's {', '.join(conflicts)}"}
        for k in ("autonomous_overrides", "autonomous_rules", "autonomous_landing_steps", "autonomous_judges"):
            p[k] = p[k] + mine.get(k, [])
    elif team:
        return {"active": False, "reason": "policy-malformed",
                "detail": "config.yaml sets autonomous_* keys without autonomous_profile"}
    elif "autonomous_target_branch" in mine:
        return {"active": False, "reason": "policy-malformed",
                "detail": "autonomous_target_branch is approved only by config.yaml on the default branch"}
    elif "autonomous_profile" in mine:
        p, source = {**DEFAULTS, **mine}, "config.local.yaml"
    elif saved and not settings_of(repo):
        p, source = preference.policy(sys.modules[__name__], saved), preference.SOURCE
    else:
        return {"active": False, "reason": "no-profile"}
    if saved:
        p["saved"] = saved
    if p["autonomous_profile"] == "hands-off" and "autonomous_ci" not in {**team, **mine}:
        # Hosted CI that does not run says nothing. Its own failures still count.
        p["autonomous_ci"] = "if-running"
    def at_tip(name):
        if modes.get(name, "100644") not in ("100644", "100755"):
            raise contract.Unsound(f"{name} is a link or a folder")
        return git("show", f"{tip}:{name}").stdout if name in modes else None
    try:
        # One listing for both names: {path: mode} of those the tip holds at its root.
        listed = git("ls-tree", "--full-tree", tip, "--", contract.OLD, contract.PATH).stdout.splitlines()
        modes = {row.split("\t", 1)[1]: row.split()[0] for row in listed}
        p["contract"] = contract.contract_of(at_tip)
    except (contract.Unsound, UnicodeError) as e:
        # A contract that says something this cannot read permits nothing.
        return {"active": False, "reason": "contract-malformed", "detail": str(e)}
    if p["autonomous_target_branch"] == repo.default:
        return {"active": False, "reason": "policy-malformed",
                "detail": "autonomous_target_branch names the default branch; leave it unset to land there"}
    repo.policy = p
    ONTO = p["autonomous_target_branch"]
    repo._onto = ONTO or repo.default
    return {"active": True, "source": source, **p}


def load_upstream(repo):
    """The owner's local file is the whole policy. What the project commits is never policy here."""
    if "problem" in repo.upstream:
        return {"active": False, "reason": repo.upstream["problem"], "detail": repo.upstream["detail"]}
    try:
        text = upstream.local_text(repo)
        odd = upstream.unread(sys.modules[__name__], text)
        if odd:
            raise ValueError(f"config.local.yaml: a setting that cannot be read: {odd.strip()}")
        p = upstream.settings(sys.modules[__name__], parse_policy(text, "config.local.yaml"))
    except ValueError as e:
        return {"active": False, "reason": "policy-malformed", "detail": str(e)}
    if "autonomous_profile" not in p:
        return {"active": False, "reason": "no-profile"}
    repo.policy = p
    return {"active": True, "source": "config.local.yaml", **p}


def rule_id(rule):
    return hashlib.sha256(rule.encode("utf-8")).hexdigest()[:12]


def judged(policy, kinds=None):
    """Everything in the owner's words that must be confirmed at the exact head before it lands. Without kinds, all of it."""
    terms = policy.get("contract") or {"work": {}}
    return policy["autonomous_rules"] + policy["autonomous_landing_steps"] \
        + [r for k, w in terms["work"].items() if kinds is None or k in kinds
           # Whoever starts work names its kind, so what it is gets confirmed too.
           for r in w["rules"] + ([w["is"]] if kinds is None or len(kinds) == 1 else [])]


def contract_runs(policy, kinds):
    return [c for k in kinds for c in policy["contract"]["work"][k]["runs"]] if policy.get("contract") else []


def ran_for(policy, kinds):
    """What a test receipt must say it ran, where some kind has commands of its own."""
    return {"kinds": sorted(kinds)} if policy.get("contract") and any(w["runs"] for w in policy["contract"]["work"].values()) else {}


def checks_id(policy):
    named = {k: w["runs"] for k, w in policy["contract"]["work"].items() if w["runs"]} if policy.get("contract") else {}
    return hashlib.sha256(json.dumps([policy["autonomous_checks"], named] if named else policy["autonomous_checks"], sort_keys=True).encode()).hexdigest()[:12]


def kinds_of(policy, job, motion):
    return contract.kinds_for(policy["contract"], (job or {}).get("kind"), motion) if policy.get("contract") else []


def contract_says(policy, job, motion, author, team):
    """(why the contract keeps this from landing by itself, what it promised). It never allows what something else refuses."""
    if not policy.get("contract"):
        return [], None
    kinds = kinds_of(policy, job, motion)
    if job and job.get("kind") and kinds and policy["contract"]["work"][kinds[0]]["motion"] != motion:
        return ["not-listed"], None
    return contract.verdict(policy["contract"], kinds, author, team)


def gap_denial(a, repo, policy):
    """(reasons, facts) against the gap this job names or leaves out, or None: a kind that fits a map takes one of its open gaps (references/map.md)."""
    path = policy["contract"]["work"][a.kind].get("fits") if policy.get("contract") else None
    if not path:
        return (["gap-without-map"], {}) if a.gap else None
    try:
        entry = git("ls-tree", "--full-tree", repo.policy_tip(), "--", path).stdout.split()
        if not entry or entry[0] not in ("100644", "100755"):
            raise contract.Unsound("it is not a file on the default branch")
        open_now = [g["id"] for g in contract.open_gaps(contract.read_map(git("show", f"{repo.policy_tip()}:{path}").stdout))]
    except (contract.Unsound, UnicodeError) as e:
        return ["map-unreadable"], {"map": path, "detail": str(e)}
    if a.gap in open_now:
        return None
    return ["gap-not-open" if a.gap else "gap-missing"], {"map": path, "open": open_now}


def applying_checks(policy, names):
    out = []
    for c in policy["autonomous_checks"]:
        wanted = c.get("paths", "").split()
        if not wanted or any(glob_match(n, g) for n in names for g in wanted):
            out.append(c["run"])
    return out


def level_for(policy, motion, author, landed):
    if not policy["active"] or motion not in policy["autonomous_motions"]:
        return "report"
    if policy["autonomous_landing"] == "upstream":
        return "report"
    if policy["autonomous_profile"] is None:
        return preference.level(sys.modules[__name__], policy, landed)
    start, ceiling = TABLE[motion][PROFILES.index(policy["autonomous_profile"])]
    level = ceiling if landed >= EARN_AFTER else start
    if policy.get("saved"):
        # The file says what the repository allows, and this person wants no more than an open pull request.
        level = min(level, "pr", key=LEVELS.index)
    for o in policy["autonomous_overrides"]:
        if o.get("motion", motion) == motion and o.get("author", author) == author:
            level = min(level, o["max"], key=LEVELS.index)
    return level


# --- store -------------------------------------------------------------------

def store_dir(repo, create=True):
    checkout, shared = store.places(repo.main, repo.common)
    path = store.find(repo.main, repo.common)
    if path is None:
        if not create:
            return checkout or shared
        # Only a new history asks what the settings are.
        path = checkout if checkout and (repo.upstream or settings_of(repo)) else shared
    at = repo.main if path == checkout else repo.common
    for part in os.path.relpath(path, at).split(os.sep):
        at = os.path.join(at, part)
        if os.path.islink(at):
            raise Failure(f"store path is a symlink: {at}")
        if not os.path.isdir(at):
            if not create:
                return path
            os.makedirs(at, mode=0o700, exist_ok=True)
    st = os.lstat(path)
    if hasattr(os, "getuid") and st.st_uid != os.getuid():
        raise Failure(f"store is not owned by the current user: {path}")
    if st.st_mode & 0o077:
        os.chmod(path, 0o700)
    return path


@contextmanager
def locked(repo):
    if fcntl is None:
        raise Failure("no file locking on this platform; autonomous mode cannot write state safely")
    fd = os.open(os.path.join(store_dir(repo), "lock"),
                 os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def read_state(repo):
    path = os.path.join(store_dir(repo, create=False), "state.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {"corrupt": True}
    except FileNotFoundError:
        return {}
    except ValueError:
        return {"corrupt": True}


def write_state(repo, state):
    d = store_dir(repo)
    fd, tmp = tempfile.mkstemp(dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            json.dump(state, f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, os.path.join(d, "state.json"))
    except BaseException:
        os.unlink(tmp)
        raise


def append(repo, event, **fields):
    if event in ("receipt", "adopt", "land-intent", "land", "rejected"):
        # Evidence, work and landings say which branch they were for; none means the default branch.
        onto = fields.pop("onto") if "onto" in fields else repo.onto
        if onto and onto != repo.default:
            fields["onto"] = onto
    if repo.answer and "problem" not in repo.answer:
        fields["repo"] = repo.name.lower()
    path = os.path.join(store_dir(repo), "ledger.jsonl")
    line = (json.dumps({"event": event, "at": iso(now()), **fields}, sort_keys=True) + "\n").encode()
    fd = os.open(path, os.O_RDWR | os.O_APPEND | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise Failure("ledger is not a regular file")
        size = os.fstat(fd).st_size
        if size:
            os.lseek(fd, size - 1, os.SEEK_SET)
            if os.read(fd, 1) != b"\n":
                line = b"\n" + line
        # Callers hold the repository lock. A short write followed by ENOSPC
        # must not leave half an event for the next ledger reader.
        written = 0
        try:
            while written < len(line):
                count = os.write(fd, line[written:])
                if count == 0:
                    raise OSError("ledger write made no progress")
                written += count
        except OSError:
            if written:
                os.ftruncate(fd, size)
            raise
    finally:
        os.close(fd)


def ledger(repo):
    path = os.path.join(store_dir(repo, create=False), "ledger.jsonl")
    rows = []
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                try:
                    row = json.loads(line)
                    parse_iso(row["at"])
                    row["event"]
                except (ValueError, KeyError, TypeError) as e:
                    raise Failure(f"ledger.jsonl has an unreadable row; a person must repair it: {e}")
                rows.append(row)
    except FileNotFoundError:
        pass
    # Contributing upstream by settings writes rows without a name, and there they are the parent's.
    return about(rows, repo.name if repo.upstream else repo.home[0], repo.name) if repo.away or any("repo" in r for r in rows) else rows


def about(rows, home, name):
    """What the history holds about one repository. A checkout can have worked for a fork and for its parent, and a row without a name is `home`'s."""
    return [r for r in rows if r.get("repo", home.lower()) == name.lower()]


@contextmanager
def machine_turn(repo, token, seconds, alone=False):
    """One check at a time on this machine, and up to two more while processors are idle. Waiting is not failing.

    alone: nothing else runs in any lane meanwhile, because idle processors are what a measurement leaves.
    """
    if fcntl is None or not hasattr(os, "getuid"):
        raise Failure("file locking is unavailable")
    path = os.path.join(os.environ.get("AFG_TURN_DIR") or "/tmp", f"afg-line-{os.getuid()}.lock")
    more, fd, ticket = [], os.open(path, os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0), 0o600), None
    try:
        if os.fstat(fd).st_uid != os.getuid():
            raise Failure("the machine lock belongs to someone else")
        end, beat = now() + timedelta(seconds=seconds), now()
        more = [os.open(f"{path}.{n}", os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0), 0o600)
                for n in range(2, LANES + 1)]
        ticket = take_ticket(path + ".d")
        while True:
            try:
                if not first_in_line(ticket):
                    raise OSError("not yet")
                try:
                    for lane in [fd, *more] if alone else [fd]:
                        fcntl.flock(lane, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError:
                    if alone:
                        for lane in [fd, *more]:
                            fcntl.flock(lane, fcntl.LOCK_UN)
                    if alone or not machine_spare():
                        raise
                    for extra in more:
                        try:
                            fcntl.flock(extra, fcntl.LOCK_EX | fcntl.LOCK_NB)
                            break
                        except OSError:
                            continue
                    else:
                        raise
                break
            except OSError:
                if now() > end:
                    raise Failure("other checks held this machine too long; try again later")
                time.sleep(2)
                if token and (now() - beat).total_seconds() > 300:
                    with locked(repo):
                        require_lease(repo, token)
                    beat = now()
        # The place in line is for waiting. The next one waits while this runs.
        os.unlink(ticket)
        ticket = None
        yield
    finally:
        os.close(fd)
        for extra in more:
            os.close(extra)
        if ticket:
            try:
                os.unlink(ticket)
            except OSError:
                pass


def take_ticket(line):
    """First come, first served. A lock alone goes to whoever asks at the right moment."""
    os.makedirs(line, mode=0o700, exist_ok=True)
    st = os.lstat(line)
    if not stat.S_ISDIR(st.st_mode) or st.st_uid != os.getuid():
        raise Failure("the machine queue belongs to someone else")
    ticket = os.path.join(line, f"{time.time_ns():020d}-{os.getpid()}")
    os.close(os.open(ticket, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600))
    return ticket


def first_in_line(ticket):
    for name in sorted(os.listdir(os.path.dirname(ticket))):
        m = re.fullmatch(r"\d{20}-(\d+)", name)
        if not m:
            continue
        if name == os.path.basename(ticket):
            return True
        try:
            os.kill(int(m.group(1)), 0)
            return False
        except ProcessLookupError:
            # Whoever held this one is gone.
            try:
                os.unlink(os.path.join(os.path.dirname(ticket), name))
            except OSError:
                pass
    return True


def load_now():
    try:
        return round(os.getloadavg()[0], 1)
    except (OSError, AttributeError):
        return None


def machine_calm():
    """Quiet enough that a timing test failing now says something about the code."""
    limit = os.environ.get("AFG_LOAD_LIMIT")
    try:
        return os.getloadavg()[0] < (float(limit) if limit else 0.5 * (os.cpu_count() or 1))
    except (OSError, AttributeError, ValueError):
        return True


def machine_spare():
    """Processors are idle now. The load average says what was wanted minutes ago."""
    limit = os.environ.get("AFG_SPARE_LIMIT")
    if machine_busy():
        return False
    try:
        if limit:
            return os.getloadavg()[0] < float(limit)
        p = subprocess.run(["ps", "-Ao", "pcpu="], capture_output=True, text=True, timeout=5)
        used = sum(float(x.replace(",", ".")) for x in p.stdout.split())
        return p.returncode == 0 and used < 55 * (os.cpu_count() or 1)
    except (OSError, AttributeError, ValueError, subprocess.SubprocessError):
        return False


def machine_busy():
    """Far more is waiting for a processor than this machine can run, or the system says memory is critical."""
    limit = os.environ.get("AFG_LOAD_LIMIT")
    if sys.platform == "darwin" and not limit:
        try:
            p = subprocess.run(["/usr/sbin/sysctl", "-n", "kern.memorystatus_vm_pressure_level"], capture_output=True, text=True, timeout=5)
            if p.stdout.strip() == "4":
                return True
        except (OSError, subprocess.SubprocessError):
            pass
    try:
        return os.getloadavg()[0] > (float(limit) if limit else BUSY_PER_CPU * (os.cpu_count() or 1))
    except (OSError, AttributeError, ValueError):
        return False


def require_token(token):
    if not token:
        raise Failure("token-missing: pass --token with the token `begin` returned")


def require_lease(repo, token, ending=False):
    """Inside locked(): the caller still holds the run, what it was given still stands, and its lease is renewed."""
    state = read_state(repo)
    require_token(token)
    if state.get("token") != token:
        raise Failure("lease-lost: another run holds or took over the lease")
    if parse_iso(state["at"]) + LEASE_TTL < now():
        raise Failure("lease-lost: the lease expired")
    if not ending and preference.pin(sys.modules[__name__], repo) != state.get("pin"):
        raise Failure("settings-changed: the settings, the account or the saved answer are not what this run began with; end it, and a new run can go on")
    state["at"] = iso(now())
    write_state(repo, state)


def allowance_path(repo):
    return store.allowance(repo.main, repo.common)


def allowance(repo):
    """What an outside allocator permits here, or None when nothing allocates.

    A present file that cannot be trusted permits nothing: it says that something
    allocates, and not what.
    """
    nothing = {"jobs": 0, "state": "unreadable"}
    try:
        # Never waits on a pipe: the caller may hold the store lock.
        fd = os.open(allowance_path(repo), os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0))
    except FileNotFoundError:
        return None
    except OSError:
        return nothing
    try:
        regular = stat.S_ISREG(os.fstat(fd).st_mode)
        text = os.read(fd, 4096) if regular else b""
    except OSError:
        return nothing
    finally:
        os.close(fd)
    try:
        data = json.loads(text)
        jobs, expires = data["jobs"], parse_iso(data["expires_at"])
        sound = type(data["version"]) is int and data["version"] == 1 and type(jobs) is int and jobs >= 0 and expires.tzinfo is not None
        work, tokens, since = data.get("work"), data.get("tokens"), data.get("granted_at")
        sound = sound and (work is None or isinstance(work, list) and all(isinstance(k, str) for k in work))
        sound = sound and (tokens is None or type(tokens) is int and tokens >= 0 and parse_iso(since).tzinfo is not None)
        spent = sound and expires <= now()
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError, OverflowError):
        return nothing
    if not sound:
        return nothing
    return {"jobs": 0 if spent else jobs, "state": "expired" if spent else "current", "expires_at": iso(expires),
            **({"work": work} if work is not None else {}), **({"tokens": tokens, "granted_at": since} if tokens is not None else {})}


def active_work(rows):
    """Jobs not adopted or ended, and workers not ended. A worker can outlive the run that
    started it, so earlier runs' count too, until they are too old to still be going."""
    done = {r["job"] for r in rows if r["event"] in ("adopt", "job-end")} | {r["worker"] for r in rows if r["event"] == "worker-end"}
    recent = now() - 2 * LEASE_TTL
    return [r for r in rows if (r["event"] == "job" and r["job"] not in done or r["event"] == "worker" and r["worker"] not in done)
            and parse_iso(r["at"]) > recent]


def allowance_reasons(repo, rows):
    given = allowance(repo)
    if given is None:
        begun = next((r for r in reversed(rows) if r["event"] == "run"), {})
        return ["allowance-missing"] if begun.get("under_allowance", begun.get("allowed")) else []
    if given["state"] != "current":
        return [f"allowance-{given['state']}"]
    if "tokens" in given:
        used = usage.spent([repo.main or repo.common, *note_worktrees(repo)], given["granted_at"])
        if used is not None and used >= given["tokens"]:
            return ["allowance-tokens-spent"]
    return ["allowance-spent"] if len(active_work(rows)) >= given["jobs"] else []


def note_worktrees(repo):
    """Where this repository's work has run, kept after `clean` removes it, so what it spent there still counts."""
    path = os.path.join(store_dir(repo), "worktrees.txt")
    known = set()
    if os.path.isfile(path):
        with open(path, encoding="utf-8") as f:
            known = set(f.read().splitlines())
    new = [t["worktree"] for t in worktrees() if t["worktree"] not in known]
    if new:
        with open(path, "a", encoding="utf-8") as f:
            f.write("".join(f"{n}\n" for n in new))
    return known | set(new)


def going_now(rows):
    return [{k: r[k] for k in ("job", "worker", "what", "at") if k in r} for r in active_work(rows)]


def allowance_facts(repo, rows):
    return {"allowance": {**(allowance(repo) or {}), "file": allowance_path(repo)}, "going": going_now(rows)}


def deny_allowance(repo, rows, reasons):
    return deny(*reasons, **allowance_facts(repo, rows))


def place_reasons(repo, rows, motion=None):
    """(why no place is free for a job now, places left), asked the same way by `job` and by whatever waits for one."""
    going, repair = active_work(rows), motion == "main-red"
    busy = ["machine-busy"] if not repair and machine_busy() else []
    reasons, given = allowance_reasons(repo, rows), allowance(repo)
    # Without an allocator nothing else shares this machine out.
    places = given["jobs"] if given else JOBS_WITH_ROOM if machine_spare() else JOBS_AT_ONCE
    # A repair everything else waits for takes one place beyond the limit.
    spare = repair and not any(r.get("motion") == "main-red" for r in going)
    if not reasons and given is None and len(going) >= places + spare:
        reasons = ["jobs-at-once"]
    return busy + reasons, places - len(going)


def jobs_left(policy, rows):
    """None when the owner set no hourly limit."""
    if policy["autonomous_jobs_per_hour"] is None:
        return None
    cutoff = now() - timedelta(hours=1)
    used = sum(1 for r in rows if r["event"] == "job" and parse_iso(r["at"]) > cutoff)
    return max(0, policy["autonomous_jobs_per_hour"] - used)


def joined_work(rows, merges, subjects, cwd=None):
    """Adopted source commits included in the same job's confirmed direct merge."""
    adoptions = {r["sha"]: r for r in rows if r["event"] == "adopt" and r.get("sha")}
    relevant_jobs = {adoptions[sha]["job"] for sha in subjects & adoptions.keys()}
    jobs = {}
    for sha in (subjects | merges) & adoptions.keys():
        adoption = adoptions[sha]
        jobs.setdefault(adoption["job"], set()).add(sha)
    included, unreadable = set(), set()
    for sha in merges & adoptions.keys():
        adoption = adoptions[sha]
        same_job = jobs[adoption["job"]]
        if adoption["job"] not in relevant_jobs or len(same_job) < 2:
            continue
        joined = adoption.get("joined")
        if joined is None:
            # Early ledgers predate joined. The commit header also works in a shallow clone.
            obj = git("cat-file", "commit", sha, cwd=cwd, check=False)
            if obj.returncode:
                unreadable.add(sha)
                continue
            header = obj.stdout.partition("\n\n")[0]
            parents = [line[7:] for line in header.splitlines() if line.startswith("parent ")]
            joined = parents[1:]
        elif not isinstance(joined, dict):
            raise Failure("ledger contains unreadable joined commits")
        included.update(same_job.intersection(joined))
    # A shallow clone can prove inclusion from the merge even when its source object is absent.
    if unreadable - included:
        raise Failure("cannot verify historical direct landings: missing commit " + min(unreadable - included))
    return included & subjects


def counted_landings(rows, selected, cwd=None):
    lands = [r for r in selected if r["event"] == "land"]
    merges = {r["sha"] for r in rows if r["event"] == "land" and r.get("sha") and r.get("by") == "script"}
    # Older ledgers also credited the adopted source, under either attribution.
    included = joined_work(rows, merges, {r["sha"] for r in lands if r.get("sha")}, cwd)
    return [r for r in lands if r.get("sha") not in included]


def landed_count(repo, rows, motion):
    """Clean landings in this motion onto the current landing branch since its last revert or rejected PR.

    Trust earned on one branch never counts on another. A rejection on any branch still resets it, and a revert counts
    whether it sits on the landing branch or the default branch, where policy is read. Under a saved answer alone every
    motion counts together, in the order GitHub gives.
    """
    policy = getattr(repo, "policy", None) or {}
    every = bool(policy.get("saved")) and policy["autonomous_profile"] is None
    lands = [r for r in rows if r["event"] == "land" and (every or r.get("motion") == motion) and r.get("onto") == ONTO]
    rejected = [r for r in rows if r["event"] == "rejected" and (every or r.get("motion") == motion)]
    last = max((parse_iso(r["at"]) for r in rejected), default=None) if not every else None
    ours = {r.get("merge_sha") for r in lands}
    numbers = {r["pr"] for r in lands if r.get("pr")}
    merges = {r["sha"] for r in lands if r.get("sha") and r.get("by") == "script"}
    log = git("log", "-i", "--extended-regexp", "--grep=reverts? (commit |[A-Za-z0-9_./-]*#)", "--format=%cI%x00%B%x01",
              *dict.fromkeys((repo.tip(), repo.policy_tip()))).stdout
    possible = []
    for entry in filter(None, (e.strip("\n") for e in log.split("\x01"))):
        when, _, body = entry.partition("\x00")
        at = parse_iso(when)
        if last and at <= last:
            continue
        commits = set(re.findall(r"This reverts commit ([0-9a-f]{40})", body))
        if ours & commits or numbers & {int(n) for n in re.findall(r"[Rr]everts? (?:[\w.-]+/[\w.-]+)?#(\d+)", body)}:
            last = at
        elif commits:
            possible.append((at, commits))
    # Only a later revert of a joined source can move the known reset forward.
    for at, commits in sorted(possible, key=lambda r: r[0], reverse=True):
        if last and at <= last:
            break
        if joined_work(rows, merges, commits):
            last = at
            break
    if every:
        lands = [r for r in lands if all(preference.after(sys.modules[__name__], r, x) for x in rejected)]
    return len(counted_landings(rows, (r for r in lands if last is None or parse_iso(every and r.get("ended_at") or r["at"]) > last)))


# --- GitHub facts ------------------------------------------------------------

NOT_STARTED = "The job was not started because "


def never_started(repo, flow):
    """Names of this run's jobs, when GitHub itself refused to start every one that failed. Nothing in a repository can fake it."""
    if not flow.get("id"):
        return None
    jobs = gh_json("api", f"repos/{repo.name}/actions/runs/{flow['id']}/jobs?per_page=100")
    if jobs["total_count"] > len(jobs["jobs"]):
        return None
    bad = [j for j in jobs["jobs"] if j.get("conclusion") not in OK_CONCLUSIONS]
    for j in bad:
        if j.get("conclusion") != "failure" or j.get("runner_id") or j.get("steps"):
            return None
        notes = gh_json("api", f"repos/{repo.name}/check-runs/{j['id']}/annotations")
        if not any((n.get("message") or "").startswith(NOT_STARTED) for n in notes):
            return None
    return {j["id"] for j in bad} if bad else None


def ci_signals(repo, sha, onto, ignored):
    runs = gh_json("api", f"repos/{repo.name}/commits/{sha}/check-runs?per_page=100")
    stats = gh_json("api", f"repos/{repo.name}/commits/{sha}/status?per_page=100")
    flows = gh_json("api", f"repos/{repo.name}/actions/runs?head_sha={sha}&per_page=100")
    rows, contexts, flow_rows = runs["check_runs"], stats["statuses"], flows["workflow_runs"]
    if runs["total_count"] > len(rows) or len(contexts) >= 100 or flows["total_count"] > len(flow_rows):
        return None
    # Comments, schedules, manual runs and Dependabot's own updater attach to the same commit without testing it.
    # Code scanning is dynamic too and does test it, so the event alone does not say; GitHub sets the path.
    apart = [f for f in flow_rows if f.get("event") in NOT_CI
             or f.get("event") == "dynamic" and f.get("path") == "dynamic/dependabot/dependabot-updates"
             or onto and str(f.get("event", "")).startswith("pull_request") and f.get("pull_requests")
             and all(((x.get("base") or {}).get("ref")) != onto for x in f["pull_requests"])]
    ci = [f for f in flow_rows if f not in apart]
    other = {f.get("check_suite_id") for f in apart}
    rows = [c for c in rows if (c.get("check_suite") or {}).get("id") not in other - {None}]
    rows = [c for c in rows if c.get("name") not in ignored]
    contexts = [c for c in contexts if c.get("context") not in ignored]
    return rows, contexts, ci


UNCOVERED_LOOKBACK = 5


@lru_cache(maxsize=None)
def uncovered(repo, sha, onto, ignored):
    """True when no CI covers this repository: no workflow that tests commits, and nothing on recent commits either.

    A commit pushed seconds ago is quiet even where CI exists, and an outside service can post statuses with no
    workflow at all, so both must hold. Anything that cannot be read counts as covered.
    """
    try:
        flows = gh_json("api", f"repos/{repo.name}/actions/workflows?per_page=100")
        # GitHub lists Dependabot, the dependency graph and Copilot as active workflows with no file; only a
        # workflow file or code scanning tests commits.
        if flows["total_count"] > len(flows["workflows"]) or any(
                f.get("state") == "active" and str(f.get("path", "")).startswith((".github/workflows/", "dynamic/github-code-scanning/"))
                for f in flows["workflows"]):
            return False
        # A long pull request can hold the whole lookback, so the landing branch's own recent commits count too.
        fork = git("merge-base", sha, repo.tip()).stdout.strip()
        earlier = git("rev-list", "--first-parent", f"--max-count={UNCOVERED_LOOKBACK + 1}", sha).stdout.split()[1:]
        base = git("rev-list", "--first-parent", f"--max-count={UNCOVERED_LOOKBACK + 1}", fork).stdout.split()
        # A shallow clone hides the history an outside service may have reported on.
        if min(len(earlier), len(base) - 1) < UNCOVERED_LOOKBACK and git("rev-parse", "--is-shallow-repository").stdout.strip() == "true":
            return False
        for commit in dict.fromkeys(c for c in earlier + base if c != sha):
            signals = ci_signals(repo, commit, onto, ignored)
            if signals is None or any(signals):
                return False
    except UNREADABLE:
        return False
    return True


def checks_at(repo, sha, onto=None):
    """(state, failing names, names that succeeded). state is green, red, unknown, or not-run when GitHub started nothing.

    With onto, a pull-request run that GitHub ties only to pull requests into another branch says nothing about this one.
    """
    policy = getattr(repo, "policy", None) or {}
    ignored = set(policy.get("autonomous_ignored_checks", []))
    signals = ci_signals(repo, sha, onto, ignored)
    if signals is None:
        return "unknown", [], []
    rows, contexts, ci = signals
    idle = False
    if policy.get("autonomous_ci") == "if-running":
        idle = not (rows or contexts or ci) and uncovered(repo, sha, onto, frozenset(ignored))
        for f in [f for f in ci if f.get("status") == "completed" and f.get("conclusion") == "failure"]:
            dead = never_started(repo, f)
            if dead:
                idle = True
                ci = [x for x in ci if x is not f]
                rows = [c for c in rows if c.get("id") not in dead]
    # A workflow between jobs shows only finished checks, so the run itself must be finished.
    pending = any(f.get("status") != "completed" for f in ci)
    failed = set()
    passed = {f["name"] for f in ci if f.get("name") and f.get("conclusion") == "success"}
    for c in rows:
        if c.get("status") != "completed":
            pending = True
        elif c.get("conclusion") not in OK_CONCLUSIONS:
            failed.add(c["name"])
        elif c["conclusion"] == "success":
            passed.add(c["name"])
    for c in contexts:
        if c.get("state") == "success":
            passed.add(c["context"])
        elif c.get("state") == "pending":
            pending = True
        else:
            failed.add(c["context"])
    passed -= failed
    failed |= {f.get("name") or "workflow run" for f in ci
               if f.get("status") == "completed" and f.get("conclusion") not in OK_CONCLUSIONS}
    if failed:
        return "red", sorted(failed), sorted(passed)
    if idle and not pending:
        return "not-run", [], sorted(passed)
    if pending or not passed:
        return "unknown", [], sorted(passed)
    return "green", [], sorted(passed)


def rules_on_default(repo):
    """Active rule types on the landing branch, or None when they cannot be read."""
    r = run(["gh", "api", f"repos/{repo.name}/rules/branches/{repo.onto}?per_page=100"])
    if r.returncode != 0:
        text = r.stdout + r.stderr
        # GitHub answers this for a plan where no rules can exist.
        return [] if "403" in text and "Upgrade to GitHub" in text else None
    try:
        types = [x.get("type") for x in json.loads(r.stdout)]
        return types if len(types) < 100 else None
    except (ValueError, AttributeError):
        return None


def has_merge_queue(repo):
    """Classic branch protection can hold a queue that the rules listing never shows."""
    owner, name = repo.name.split("/")
    query = "query($o:String!,$n:String!,$b:String!){repository(owner:$o,name:$n){mergeQueue(branch:$b){id}}}"
    d = gh_json("api", "graphql", "-f", f"query={query}", "-f", f"o={owner}", "-f", f"n={name}", "-f", f"b={repo.onto}")
    return d["data"]["repository"]["mergeQueue"] is not None


def canonical(author):
    """One spelling per account, so a user named like a bot never matches the bot."""
    login = author.get("login") or ""
    bot = author.get("is_bot") or author.get("type") == "Bot" or login.startswith("app/") or login.endswith("[bot]")
    login = login.lower()
    return re.sub(r"^app/|\[bot\]$", "", login) + "[bot]" if bot else login


PR_FIELDS = ("number,state,isDraft,author,headRefOid,headRefName,isCrossRepository,"
             "headRepositoryOwner,maintainerCanModify,baseRefName,mergeable,mergeStateStatus,reviewDecision,title,url,updatedAt")


def pr_view(repo, number):
    return gh_json("pr", "view", str(number), "-R", repo.name, "--json", PR_FIELDS + (",headRepository" if preference.split(repo) else ""))


def glob_match(name, glob):
    """`*` crosses directories; `**/` may match none."""
    pat = re.escape(glob).replace(r"\*\*/", "(?:.*/)?").replace(r"\*\*", ".*").replace(r"\*", ".*").replace(r"\?", ".")
    return re.fullmatch(pat, name) is not None


def judge_hits(policy, names):
    """Files the owner or a check command names as deciding whether a change passes."""
    said = {t.strip("'\"();") for c in policy.get("autonomous_checks", []) for t in (c["run"] + " " + c.get("for", "").replace(",", " ")).split()}
    said |= {t.strip("'\"();") for w in (policy.get("contract") or {"work": {}})["work"].values() for c in w["runs"] for t in c.split()}
    owner = [n for n in names if any(glob_match(n, g) for g in policy.get("autonomous_judges", []))]
    run = [n for n in names if n in said or f"./{n}" in said]
    return [f"judge:{n}" for n in owner] + [f"{'guard' if is_guard(n) else 'judge'}:{n}" for n in run]


def is_guard(p):
    low = p.lower()
    named = re.search(r"(^|[_.-])(guard|lint|gate)([_.-]|$)", low.rsplit("/", 1)[-1])
    return bool(GUARD.search(low) or (named and TEST_FILE.search(low) and not low.endswith(".sh")))


def stops(policy, facts, own):
    """Hard limits that still need a person. Hands-off settles a guard in its own work by a verdict and a probe."""
    settles = own and policy["autonomous_profile"] == "hands-off" and policy["autonomous_landing"] != "upstream"
    return [h for h in facts["hard"] if not (settles and h.startswith("guard:"))]


def guards_of(facts):
    return sorted(h.partition(":")[2] for h in facts["hard"] if h.startswith("guard:"))


def diff_facts(repo, base, head, policy=None):
    """Files changed from the merge base, and every hard limit the change matches."""
    mb = git("merge-base", base, head).stdout.strip()
    hits, files, touched, manifests = [], set(), set(), []
    raw = git("diff", "--raw", "--no-abbrev", "-M", "-z", mb, head).stdout.split("\0")
    i = 0
    while i < len(raw) and raw[i]:
        old_mode, new_mode, _, _, status = raw[i].lstrip(":").split(" ")
        paths = raw[i + 1:i + (3 if status[0] in "RC" else 2)]
        i += 1 + len(paths)
        files.add(paths[-1])
        touched |= set(paths)
        for mode in (old_mode, new_mode):
            if mode in ("120000", "160000"):
                hits.append(f"unclassified:{paths[-1]}")
        if old_mode != new_mode and "000000" not in (old_mode, new_mode):
            hits.append(f"unclassified:{paths[-1]}")
        for p in paths:
            low = p.lower()
            if MANIFEST.search(low):
                manifests.append(p)
            elif not LOCKFILE.search(low):
                # userAuth and UserAuth read as user_auth.
                spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])", "_", p).lower()
                mine = [name for name, pat in HARD_PATHS if re.search(pat, low) or re.search(pat, spaced)]
                # A changelog line releases nothing.
                if low.rsplit("/", 1)[-1] == "changelog.md" and only_grows(mb, head, p):
                    mine = [n for n in mine if n != "release"]
                if is_guard(p):
                    mine.append("guard")
                if GUARD.search(low):
                    # Its own name is what a judge pattern sees; a protected folder or subject around it still counts.
                    around = low.rsplit("/", 1)[0] + "/" if "/" in low else ""
                    mine = [n for n in mine if n != "judge"] + \
                        [n for n, pat in HARD_PATHS if n == "judge" and around and re.search(pat, around)]
                hits += [f"{name}:{p}" for name in mine]
    for row in git("diff", "--numstat", "--no-renames", "-z", mb, head).stdout.split("\0"):
        added, _, rest = row.partition("\t")
        removed, _, name = rest.partition("\t")
        if added == "-":
            hits.append("unclassified:binary change")
        elif name and TEST_FILE.search(name.lower()) and int(removed) > int(added):
            # Tests judge the change; a person decides to have fewer of them. Imports, comments and blank lines are not tests.
            counted = [s for s, t in changed_lines(mb, head, name) if not NOT_A_TEST.search(t)]
            if counted.count("-") > counted.count("+"):
                hits.append(f"fewer-tests:{name}")
    major = False
    for p in sorted(set(manifests)):
        verdict = manifest_change(changed_lines(mb, head, p))
        if verdict == "other":
            hits.append(f"judge:{p}")
        major = major or verdict == "major"
    for p in files:
        if LOCKFILE.search(p.lower()):
            lines = changed_lines(mb, head, p)
            if p.lower().endswith("gemfile.lock"):
                major = major or gem_major(git("show", f"{mb}:{p}", check=False).stdout, git("show", f"{head}:{p}", check=False).stdout)
            elif p.lower().endswith("package-lock.json"):
                was, will = (git("show", f"{x}:{p}", check=False).stdout for x in (mb, head))
                verdict = npm_change(was, will)
                major = major or verdict == "major"
                if verdict == "source":
                    hits.append(f"unclassified:{p}")
                continue
            else:
                major = major or lock_major(lines)
            if lock_source_changed(lines):
                hits.append(f"unclassified:{p}")
    for _, text in changed_lines(mb, head):
        if "\r" in text.rstrip("\r"):
            hits.append("unclassified:carriage return")
        hits += [f"{name}:changed line" for name, pat in HARD_LINES if name != "data-deletion" and re.search(pat, text, re.I)]
    for p in touched:
        # A test cleans up its own database. What ships does not.
        if not OWN_TEST.search(p.lower()):
            hits += [f"data-deletion:changed line in {p}" for _, text in changed_lines(mb, head, p)
                     if any(n == "data-deletion" and re.search(pat, text, re.I) for n, pat in HARD_LINES)]
    hits += judge_hits(policy or {}, touched)
    if re.search(r"\[(skip ci|ci skip|no ci|skip actions|actions skip)\]|^(skip-checks|release-as):",
                 git("log", "--format=%B", f"{mb}..{head}").stdout, re.I | re.M):
        hits.append("release:commit message")
    dependencies = bool(files) and all(MANIFEST.search(f.lower()) or LOCKFILE.search(f.lower()) for f in files)
    return {"merge_base": mb, "files": len(files), "hard": sorted(set(hits)), "major": major,
            "only_dependencies": dependencies, "names": sorted(touched)}


def only_grows(base, head, path):
    return not any(s == "-" for s, _ in changed_lines(base, head, path))


def changed_lines(base, head, path=None):
    """[(sign, text)] for every changed line. File headers end at the first hunk."""
    args = ["diff", "-U0", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", base, head]
    if path is not None:
        args += ["--", f":(top,literal){path}"]
    out, in_hunk = [], False
    for line in git(*args).stdout.split("\n"):
        if line.startswith("diff --git "):
            in_hunk = False
        elif line.startswith("@@"):
            in_hunk = True
        elif in_hunk and line[:1] in ("+", "-"):
            out.append((line[0], line[1:]))
    return out


def major_pair(x, y):
    xs, ys = [v.lstrip("v").split(".") for v in (x, y)]
    return xs[0] != ys[0] or (xs[0] == "0" and xs[1] != ys[1])


def lock_source_changed(lines):
    """Where a dependency comes from changed, or its contents did without its version."""
    def hosts(sign):
        return {h for s, t in lines if s == sign for h in re.findall(r"[a-z+]+://([^/\s\"']+)", t)}

    def versions(sign):
        return sorted(v for s, t in lines if s == sign for v in VERSION.findall(re.sub(r"\S+://\S+", "", t)))
    git_source = any(s == "+" and re.search(r"git\+|git@|github:|\.git\b|file:|link:", t) for s, t in lines)
    return bool(hosts("+") - hosts("-")) or git_source or versions("+") == versions("-")


def lock_major(lines):
    old = [v for sign, t in lines if sign == "-" for v in VERSION.findall(t)]
    new = [v for sign, t in lines if sign == "+" for v in VERSION.findall(t)]
    return not old or len(old) != len(new) or any(major_pair(x, y) for x, y in zip(old, new))


def npm_change(old, new):
    """By package name: a direct dependency that is new, or any that changed majorly, is major. Where it comes from may not change."""
    try:
        docs = [json.loads(x) for x in (old, new)]
        a, b = (d["packages"] for d in docs)
    except (ValueError, KeyError, TypeError, RecursionError):
        return "source"
    # An older format lists every package twice, and only one copy is read here.
    if any(d.get("lockfileVersion") != 3 or "dependencies" in d for d in docs) \
            or any(not isinstance(p, dict) or not all(isinstance(v, dict) for v in p.values()) for p in (a, b)):
        return "source"
    host = "https://registry.npmjs.org/"

    def own(p):
        return {k for f in ("dependencies", "devDependencies", "optionalDependencies") for k in (p.get("", {}).get(f) or {})}
    if own(b) - own(a):
        return "major"
    verdict = "same"
    for k, v in b.items():
        if not k:
            continue
        o = a.get(k)
        name = k.split("node_modules/")[-1]
        # The package at this path, from the public registry, under its own name.
        here = "name" not in v and str(v.get("resolved", "")).startswith(f"{host}{name}/-/")
        if v.get("inBundle") and "resolved" not in v and not v.get("link"):
            # Shipped inside the package above it, whose own entry is checked.
            up = k
            while up in b and b[up].get("inBundle"):
                up = up.rsplit("/node_modules/", 1)[0] if "/node_modules/" in up else ""
            holder = b.get(up) or {}
            own_name = up.split("node_modules/")[-1]
            held = up and str(holder.get("resolved", "")).startswith(f"{host}{own_name}/-/") and holder.get("integrity")
            if o == v or held and holder != a.get(up) and (o is None or o.get("inBundle")):
                continue
            return "source"
        if o is not None and here and not str(o.get("resolved", "")).startswith(f"{host}{name}/-/"):
            return "source"
        if v.get("link") or not here or not v.get("integrity"):
            if o != v:
                return "source"
            continue
        if o is None:
            if v.get("hasInstallScript"):
                return "source"
            continue
        if o.get("version") == v.get("version"):
            if o.get("integrity") != v.get("integrity") or o.get("resolved") != v.get("resolved"):
                return "source"
        elif v.get("hasInstallScript") and not o.get("hasInstallScript"):
            return "source"
        else:
            x, y = (str(e.get("version", "0.0")) + ".0" for e in (o, v))
            # Below 1.0 a minor may break whoever asked for it directly; a transitive one is its parent's business.
            direct = k == f"node_modules/{name}" and name in own(b)
            if major_pair(x, y) and (direct or x.split(".")[0] != y.split(".")[0]):
                verdict = "major"
    return verdict


def gem_major(old, new):
    """A gem that is new, or whose own version changed majorly. What one gem asks of another is not an install."""
    def gems(text):
        out = {}
        for name, v in re.findall(r"^ {4}(\S+) \(([^)]+)\)\r?$", text, re.M):
            out.setdefault(name, set()).add(v.split("-")[0])
        return out
    was, now_ = gems(old), gems(new)
    rest = [re.search(r"^(?:RUBY VERSION|BUNDLED WITH)\r?\n\s+(.+)$", t, re.M | re.S) for t in (old, new)]
    tools = [VERSION.findall(r.group(1)) if r else [] for r in rest]
    return not was or not set(now_) <= set(was) or len(tools[0]) != len(tools[1]) \
        or any(major_pair(x, y) for x, y in zip(*tools)) \
        or any(major_pair(x, y) for n in now_ for x in was[n] for y in now_[n])


def manifest_change(lines):
    minus = [t for sign, t in lines if sign == "-"]
    plus = [t for sign, t in lines if sign == "+"]
    if not minus or len(minus) != len(plus):
        return "other"
    kind = "versions"
    for a, b in zip(minus, plus):
        own = re.match(r"""\s*["']?version["']?\s*[:=]""", b)
        if own or VERSION.sub("V", a) != VERSION.sub("V", b) or not VERSION.search(b):
            return "other"
        if any(major_pair(x, y) for x, y in zip(VERSION.findall(a), VERSION.findall(b))):
            kind = "major"
    return kind


def adopted(rows, number):
    return [r for r in rows if r["event"] == "adopt" and r.get("pr") == number]


def commits_attributed(repo, pr, allowed):
    """Every commit up to this exact head belongs to an allowed account GitHub can vouch for."""
    commits = gh_list(repo.name, "pulls", pr["number"], "commits")
    if not commits or len(commits) >= 250 or commits[-1].get("sha") != pr["headRefOid"]:
        return False
    owner = ((pr.get("headRepositoryOwner") or {}).get("login") or "").lower()
    for c in commits:
        who = canonical(c.get("author") or {})
        verified = (c.get("commit", {}).get("verification") or {}).get("verified") is True
        # The address on an unsigned commit can be anyone's, unless only that person can push there.
        alone = pr.get("isCrossRepository") is True and pr.get("maintainerCanModify") is False
        if who not in allowed or (not verified and not (alone and who == owner and who != repo.login)):
            return False
    return True


def author_facts(repo, policy, rows, pr):
    """Who this PR may be trusted as: own, own-unrecorded, trusted, babysit or unlisted."""
    author = canonical(pr["author"])
    if author == repo.login:
        mine = [r for r in adopted(rows, pr["number"]) if r.get("head") == pr["headRefOid"]]
        if mine and preference.from_ours(repo, pr):
            return "own", author, mine[-1]
        # The same account's other PRs are a person's, and a person lands them.
        return "own-unrecorded", author, None
    trusted = set(policy.get("autonomous_trusted_authors", []))
    babysit = set(policy.get("autonomous_babysit_authors", []))
    if author in trusted and commits_attributed(repo, pr, trusted | {repo.login}):
        return "trusted", author, None
    if author in babysit and commits_attributed(repo, pr, trusted | babysit | {repo.login}):
        return "babysit", author, None
    return "unlisted", author, None


def people_on(repo, kind, number, heard=()):
    """Everyone whose text or code is part of an issue or PR. Who only comments or reviews may be named in `heard`, and is left out."""
    item = gh_json("api", f"repos/{repo.name}/issues/{number}")
    people, said = [item.get("user")], [c.get("user") for c in gh_list(repo.name, "issues", number, "comments")]
    if kind == "pr":
        for what in ("comments", "reviews"):
            said += [c.get("user") for c in gh_list(repo.name, "pulls", number, what)]
        people += [c.get("author") for c in gh_list(repo.name, "pulls", number, "commits")]
    return {canonical(p or {}) for p in people} | {canonical(p or {}) for p in said} - set(heard)


def origin_trusted(repo, policy, origin, heard=()):
    if origin in ("internal", "external"):
        return origin == "internal"
    kind, _, number = origin.partition(":")
    if kind == "idea":
        # The run's own found work. `job` refuses one that was never parked.
        return True
    if kind not in ("issue", "pr") or not number.isdigit():
        raise Failure(f"origin must be internal, external, issue:N, pr:N or idea:SLUG, not {origin!r}")
    return people_on(repo, kind, number, heard) <= set(policy["autonomous_trusted_authors"]) | {repo.login}


def work_trusted(repo, policy, rows, number):
    """Asked again at landing: every job behind this PR, and everyone who has since spoken on either."""
    jobs = [job_of(rows, r["job"]) for r in adopted(rows, number)]
    return all(j and j.get("origin_trusted") and origin_trusted(repo, policy, j["origin"]) for j in jobs) \
        and origin_trusted(repo, policy, f"pr:{number}", policy.get("accepted_reviewers") or ())


def receipt(rows, subject, head, base, kind, **match):
    for r in reversed(rows):
        if (r["event"] == "receipt" and r.get("subject") == subject and r.get("kind") == kind and r.get("onto") == ONTO
                and all(r.get(k) == v for k, v in match.items())):
            return r if r.get("head") == head and r.get("base") == base else None
    return None


def change_of(base, head):
    """The exact change: each path with the content it had and has. The same only on files nobody else touched."""
    mb = git("merge-base", base, head).stdout.strip()
    raw = git("diff", "--raw", "--no-abbrev", "--no-renames", "-z", mb, head).stdout
    return hashlib.sha256(raw.encode("utf-8", "surrogateescape")).hexdigest() if raw else None


def carried_review(rows, subject, head, base):
    return carried_review_on(rows, subject, head, base, ONTO)


def carried_review_on(rows, subject, head, base, onto):
    """A review of this exact change on an earlier base, when nothing in the folders it touches has moved since."""
    jobs = {r["job"] for r in rows if r["event"] == "adopt" and (r.get("sha") == head or f"pr:{r.get('pr')}" == subject)}
    mine = {f"direct:{r['sha']}" if r.get("sha") else f"pr:{r.get('pr')}" for r in rows if r["event"] == "adopt" and r["job"] in jobs}
    # The latest word on this job's work, whatever it was about.
    last = next((r for r in reversed(rows) if r["event"] == "receipt" and r.get("kind") == "review" and r.get("subject") in mine
                 and r.get("onto") == onto), None)
    if not last or not last.get("ok") or not last.get("change") or last["change"] != change_of(base, head):
        return None
    if git("merge-base", "--is-ancestor", last["from"], base, check=False).returncode != 0:
        return None
    mb = git("merge-base", base, head).stdout.strip()
    folders = {os.path.dirname(n) for n in git("diff", "--name-only", "--no-renames", "-z", mb, head).stdout.split("\0") if n}
    # Every commit between, so a change and its revert both count.
    moved = git("log", "--no-show-signature", "--format=", "--name-only", "--no-renames", "-m", "-z", f"{last['from']}..{base}").stdout.split("\0")
    def near(n):
        at = os.path.dirname(n)
        return at in folders or any(f and at.startswith(f + "/") for f in folders)
    return None if any(n.strip() and near(n.strip()) for n in moved) else last


def receipt_reasons(policy, rows, subject, head, base, guards=(), kinds=()):
    out = []
    for g in guards:
        r = receipt(rows, subject, head, base, "guard", file=g, checks=checks_id(policy))
        if r is None:
            out.append("guard-missing")
        elif not r.get("ok"):
            out.append("guard-failed")
    for kind in ("test", "review"):
        # A test under different checks is not a test under these.
        match = {"checks": checks_id(policy), **ran_for(policy, kinds)} if kind == "test" else {}
        r = receipt(rows, subject, head, base, kind, **match)
        if r is None and kind == "review":
            r = carried_review(rows, subject, head, base)
        if r is None:
            out.append(f"{kind}-missing")
        elif not r.get("ok"):
            out.append(f"{kind}-failed")
    for rule in judged(policy, kinds):
        r = receipt(rows, subject, head, base, "rule", rule=rule_id(rule))
        if r is None:
            out.append("rule-unjudged")
        elif not r.get("ok"):
            out.append("rule-denied")
    return out


def main_reasons(repo, motion, job, passed, head_state=None):
    state, failing, _ = checks_at(repo, repo.tip())
    if state in ("green", "not-run"):
        return []
    if state == "red" and motion == "main-red" and job and job.get("red_tip") == repo.tip() \
            and (set(failing) <= set(passed) or head_state == "not-run"):
        # When GitHub runs nothing for the repair, its test on this tip stands for the checks that fail there.
        return []
    return ["main-not-green"]


def job_landed(rows, job_id, events=("land",)):
    work = {r.get("sha") or r.get("pr") for r in rows if r["event"] == "adopt" and r["job"] == job_id}
    return any(r["event"] in events and (r.get("sha") or r.get("pr")) in work for r in rows)


def job_of(rows, job_id):
    return next((r for r in rows if r["event"] == "job" and r.get("job") == job_id), None)


def park_lookup(rows):
    """Compute park state once, only if an unfinished adoption needs it."""
    @lru_cache(maxsize=1)
    def current():
        return parked(rows)
    return current


def outcome_of(rows, job_id, current_parks):
    """What became of a job, for a reader who sets it beside the decision it was to change."""
    if job_landed(rows, job_id):
        return {"outcome": "landed"}
    if job_landed(rows, job_id, ("rejected",)):
        return {"outcome": "rejected"}
    end = next((r for r in reversed(rows) if r["event"] == "job-end" and r["job"] == job_id), None)
    if end:
        return {"outcome": "ended", "why": end["why"]}
    latest = next(((n, rows[n]) for n in range(len(rows) - 1, -1, -1) if rows[n]["event"] == "adopt" and rows[n].get("job") == job_id), None)
    if not latest:
        return {"outcome": "started"}
    idx, adopt = latest
    item = f"pr:{adopt['pr']}" if adopt.get("pr") else f"commit:{adopt.get('sha')}"
    if item in current_parks():
        return {"outcome": "parked"}
    if adopt.get("pr") and any(r["event"] == "close" and r.get("item") == item for r in rows[idx + 1:]):
        return {"outcome": "closed"}
    return {"outcome": "in flight"}


def motion_of(job, facts):
    """The caller never picks the motion: it is the recorded job's, or what the diff is."""
    return job["motion"] if job else "stack" if facts["only_dependencies"] else "backlog"


def on_the_team(repo, pr, author):
    """Whether this author can push here. Listing someone as trusted does not make them the team."""
    if author == repo.login:
        return preference.on_the_team(sys.modules[__name__], repo)
    if not pr["isCrossRepository"]:
        return True
    try:
        return gh_json("api", f"repos/{repo.name}/collaborators/{author}/permission").get("permission") in ("admin", "maintain", "write")
    except (Failure, AttributeError):
        return False


def gate(repo, policy, rows, number):
    """Everything that decides whether this PR may merge now."""
    if not policy["active"]:
        return [policy["reason"]], {}
    pr = pr_view(repo, number)
    head, base, reasons = pr["headRefOid"], repo.tip(), []
    if pr["state"] != "OPEN":
        return ["not-open"], {"pr": pr}
    trust, author, adoption = author_facts(repo, policy, rows, pr)
    job = job_of(rows, adoption["job"]) if adoption else None
    repo.fetch_pr(number, head)
    facts = diff_facts(repo, base, head, policy)
    motion = motion_of(job, facts)
    level = level_for(policy, motion, author, landed_count(repo, rows, motion))
    if policy["autonomous_landing"] == "direct":
        reasons.append("lands-directly")
    if trust not in ("own", "trusted"):
        reasons.append("author-not-trusted")
    if trust == "own" and not job:
        reasons.append("job-missing")
    if job and not work_trusted(repo, policy, rows, number):
        reasons.append("origin-not-trusted")
    if level != "merge":
        reasons.append(f"level-{level}")
    elif policy["autonomous_profile"] is None:
        reasons += preference.merge_reasons(sys.modules[__name__], repo, policy)
    if pr["isDraft"]:
        reasons.append("draft")
    if pr["baseRefName"] != repo.onto:
        reasons.append("not-target-base" if ONTO else "not-default-base")
    if ONTO:
        # GitHub's merge and update-branch calls pin the head, never the base: a retarget just before either sends it to
        # a branch nobody approved. No later check undoes that, so the script never makes either write for a target.
        reasons.append("target-merge-unpinned")
    if gh_json("pr", "list", "-R", repo.name, "--base", pr["headRefName"], "--state", "open", "--json", "number"):
        reasons.append("stack-member")
    if pr["reviewDecision"] in ("CHANGES_REQUESTED", "REVIEW_REQUIRED"):
        reasons.append("review-required")
    if pr["mergeable"] != "MERGEABLE":
        reasons.append("not-mergeable")
    state, _, passed = checks_at(repo, head, ONTO)
    # Unstable means a check nothing requires failed, and which ones count is judged by name below.
    steady = ("CLEAN", "HAS_HOOKS", "BEHIND") + (("UNSTABLE",) if state in ("green", "not-run") else ())
    if pr["mergeStateStatus"] not in steady:
        reasons.append(f"merge-state-{pr['mergeStateStatus'].lower()}")
    rules = rules_on_default(repo)
    if rules is None:
        reasons.append("rules-unreadable")
    elif "merge_queue" in rules or has_merge_queue(repo):
        reasons.append("merge-queue")
    if state not in ("green", "not-run"):
        reasons.append(f"checks-{state}")
    _, main_failing, main_passed = checks_at(repo, base)
    judges = set(main_passed) | set(main_failing)
    if state == "green" and judges and not set(passed) & judges:
        # Something passed, but nothing that also judges the default branch.
        reasons.append("checks-unrelated")
    reasons += main_reasons(repo, motion, job, passed, state)
    if git("merge-base", "--is-ancestor", base, head, check=False).returncode != 0:
        reasons.append("behind")
    stopped = stops(policy, facts, trust == "own")
    if stopped:
        reasons.append("hard-limit")
    if facts["major"]:
        reasons.append("major-update")
    reasons += receipt_reasons(policy, rows, f"pr:{number}", head, base, () if stopped else guards_of(facts), kinds_of(policy, job, motion))
    said, promised = contract_says(policy, job, motion, author, bool(policy.get("contract")) and on_the_team(repo, pr, author))
    reasons += said
    return reasons, {**({"promised": promised} if promised else {}),
                     "kind": (job or {}).get("kind"), "pr": number, "url": pr["url"], "head": head, "base": base, "level": level, "motion": motion,
                     "author": author, "trust": trust, "hard_limits": stopped, "guards": guards_of(facts), "branch": pr["headRefName"],
                     **({"landing_branch": ONTO} if ONTO else {})}


# --- commands ----------------------------------------------------------------

def cmd_policy(a, repo):
    p = load_policy(repo)
    if p["active"]:
        rows = ledger(repo)
        p["levels"] = {m: level_for(p, m, None, landed_count(repo, rows, m)) for m in p["autonomous_motions"]}
        p["rules"] = [{"id": rule_id(r), "text": r} for r in judged(p)]
        if p.get("contract"):
            p["kinds"] = {k: {"motion": w["motion"], "team": w["open_to"].get("team"), "rules": [rule_id(r) for r in [w["is"], *w["rules"]]], "examples": w["examples"]}
                          for k, w in p["contract"]["work"].items()}
        p["jobs_left"] = jobs_left(p, rows)
        p["landing"] = p["autonomous_landing"]
        p["allowance"] = {"enforced": True, **(allowance(repo) or {"state": "none"})}
    return emit(p)


def branch_tip(repo, branch, tips):
    """The fresh tip of a branch a ledger row names (None: the default branch), or None when it cannot be read."""
    if branch not in tips:
        if branch is None:
            tips[branch] = repo.policy_tip(fresh=True)
        elif branch == ONTO:
            tips[branch] = repo.tip(fresh=True)
        elif TARGET.fullmatch(branch):
            ref = f"refs/afg/onto/{branch}"
            got = git("fetch", "--quiet", "--no-tags", "origin", f"+refs/heads/{branch}:{ref}", check=False).returncode == 0
            tips[branch] = git("rev-parse", ref).stdout.strip() if got else None
        else:
            tips[branch] = None
    return tips[branch]


def settle(repo, rows):
    """Record how PRs ended: a merge this script asked for, or a person's verdict on an own PR.

    Each is judged against the branch recorded with it, never the one a later policy names.
    """
    stamp = {"seen": iso(now())} if repo.answer else {}

    def when(at):
        return {**stamp, "ended_at": iso(parse_iso(at).astimezone(timezone.utc))} if stamp and at else stamp
    ended = {(r.get("pr"), r.get("head")) for r in rows if r["event"] in ("land", "rejected") and r.get("pr")}
    heads = {}
    for r in rows:
        if r["event"] in ("land-intent", "adopt") and r.get("pr"):
            motion = r.get("motion") or (job_of(rows, r["job"]) or {}).get("motion")
            heads[r["pr"]] = {"head": r["head"], "motion": motion, "by": r["event"], "onto": r.get("onto")}
    closed = {r["item"] for r in rows if r["event"] == "close"}
    recorded = {r["pr"] for r in rows if r["event"] == "adopt" and r.get("pr") and f"pr:{r['pr']}" not in closed}
    tips = {}
    tip = branch_tip(repo, ONTO, tips)
    intents = {r["sha"]: r for r in rows if r["event"] == "land-intent" and r.get("sha")}
    landed = {r.get("merge_sha") for r in rows if r["event"] == "land"}
    confirmed = {r["sha"] for r in rows if r["event"] == "land" and r.get("sha") and r.get("by") == "script"}
    # Work that became a pull request lands as that.
    opened = {r["job"] for r in rows if r["event"] == "adopt" and r.get("pr")}
    adoptions = {r["sha"]: r for r in rows if r["event"] == "adopt" and r.get("sha") and r["job"] not in opened}
    rows_of = {**adoptions, **intents}

    def on_branch(sha, branch):
        at = branch_tip(repo, branch, tips)
        return bool(at) and git("merge-base", "--is-ancestor", sha, at, check=False).returncode == 0

    reached = {sha for sha in (intents.keys() | adoptions.keys()) - landed if on_branch(sha, rows_of[sha].get("onto"))}
    included = joined_work(rows, confirmed | (reached & intents.keys()), reached)
    for sha in reached - included:
        if sha in intents:
            motion, by = intents[sha]["motion"], "script"
        else:
            job = job_of(rows, adoptions[sha]["job"]) or {}
            motion, by = job.get("motion"), "person"
        append(repo, "land", sha=sha, motion=motion, head=sha, by=by, merge_sha=sha, onto=rows_of[sha].get("onto"),
               # It cannot have landed before it was made.
               **when(git("log", "-1", "--format=%cI", sha).stdout.strip()))
    for number, h in heads.items():
        if (number, h["head"]) in ended:
            continue
        try:
            pr = gh_json("pr", "view", str(number), "-R", repo.name, "--json", "state,mergeCommit,headRefOid,baseRefName" + (",mergedAt,closedAt" if stamp else ""))
        except Failure:
            continue  # one unreadable PR never stops a run; asked again next time
        meant = h["onto"] or repo.default
        if pr["state"] == "MERGED" and pr.get("baseRefName") != meant:
            # Merged into a branch it was not recorded for: never a clean landing, and the owner hears of a merge the script asked for.
            append(repo, "rejected", pr=number, motion=h["motion"], head=h["head"], why="landed-off-target",
                   landed_on=pr.get("baseRefName"), onto=h["onto"], **when(pr.get("mergedAt")))
            if h["by"] == "land-intent":
                append(repo, "park", item=f"pr:{number}", updated=None, main=None, tip=tip, why="landed-off-target",
                       recommend=f"check what merged into {pr.get('baseRefName')} and revert it if it should not be there",
                       needs="authority", tried=f"the script merged it after reading its base as {meant}", instruction=None)
        elif pr["state"] == "MERGED" and pr["headRefOid"] == h["head"]:
            sha = (pr.get("mergeCommit") or {}).get("oid") or ""
            if not SHA.match(sha) or not on_branch(sha, h["onto"]):
                continue  # merged, but not visible on its branch yet; asked again next run
            append(repo, "land", pr=number, motion=h["motion"], head=h["head"],
                   by="script" if h["by"] == "land-intent" else "person", merge_sha=sha, onto=h["onto"], **when(pr.get("mergedAt")))
        elif pr["state"] in ("MERGED", "CLOSED") and number in recorded:
            # Closed, or merged only after a person changed it: not a clean landing.
            append(repo, "rejected", pr=number, motion=h["motion"], head=h["head"], onto=h["onto"], **when(pr.get("mergedAt") or pr.get("closedAt")))


def not_the_maintainer(repo, policy):
    """Why this account only contributes here. Settings that come with a clone speak for whoever maintains it."""
    if not policy.get("contract") or repo.upstream:
        return None
    facts = gh_json("api", f"repos/{repo.name}")
    if (facts.get("permissions") or {}).get("push") is False:
        return "cannot-push"
    # A fork's own maintainer says so in a file the clone did not bring.
    return "fork" if facts.get("fork") and "config.local.yaml" not in policy["source"] else None


def one_answer_blocks(repo, policy, rows):
    """The parked repair of the default branch that every landing waits for, once a run has come back with nothing because of it.

    One run a day still looks, and so does one after the tip moved, the owner answered, or anything landed.
    """
    local = policy["autonomous_landing"] == "direct" and policy["autonomous_ci"] == "ignored"
    for item, p in parked(rows).items():
        if p.get("needs") not in ("authority", "access") or p.get("tip") != repo.tip():
            continue
        kind, _, n = item.partition(":")
        jobs = [r["job"] for r in rows if r["event"] == "adopt" and (kind == "pr" and str(r.get("pr")) == n or kind == "commit" and r.get("sha") == n)]
        if kind != "main" and not any((job_of(rows, j) or {}).get("motion") == "main-red" for j in jobs):
            continue
        at = max(i for i, r in enumerate(rows) if r["event"] == "park" and r["item"] == item)
        since = rows[at:]
        runs = [r for r in since if r["event"] == "run"]
        if runs and parse_iso(runs[-1]["at"]) > now() - timedelta(days=1) and not any(r["event"] in ("land", "close", "answer", "rejected", "adopt") for r in since) \
                and (not local and checks_at(repo, repo.tip())[0] not in ("green", "not-run") or fails_here(repo, rows)):
            return p
    return None


def cmd_begin(a, repo):
    if a.answer:
        why = preference.give(sys.modules[__name__], a, repo)
        if why:
            return deny(why[0], choices=why[1])
    policy = load_policy(repo)
    if not policy["active"] or a.dry_run:
        return emit({"token": None, "mode": "report-only", "reason": policy.get("reason", "dry-run"),
                     "detail": policy.get("detail")})
    saved = policy.get("saved")
    prepares = saved and saved["answer"] == "branch"
    if not saved or policy["autonomous_profile"] and not prepares:
        stranger = not_the_maintainer(repo, policy)
        if stranger:
            return emit({"token": None, "mode": "contribute", "why": stranger})
    cannot = preference.entry(sys.modules[__name__], repo, policy) if saved else None
    if cannot:
        return emit({"token": None, "mode": "report-only", "reason": cannot, "detail": f"this account's access to {repo.name} does not allow the saved answer"})
    with locked(repo):
        if repo.upstream:
            upstream.mark(sys.modules[__name__], repo)
        state = read_state(repo)
        if state.get("corrupt"):
            return deny("state-corrupt")
        reclaimed = False
        if state.get("token"):
            if parse_iso(state["at"]) + LEASE_TTL >= now():
                # Never the token: whoever has it can act as that run.
                return deny("locked", last_renewed=state["at"], expires=iso(parse_iso(state["at"]) + LEASE_TTL),
                            holder={"began": state.get("began"), "worktree": state.get("worktree")})
            reclaimed = True
        token = secrets.token_hex(TOKEN_HEX // 2)
        settle(repo, ledger(repo))
        rows = ledger(repo)
        left = preference.finished(sys.modules[__name__], repo, rows) if prepares else None
        if left:
            write_state(repo, {})
            return emit({"token": None, "mode": "waiting", "why": "the prepared branch is not landed or removed yet", **left})
        held = None if a.anyway or repo.upstream or prepares else one_answer_blocks(repo, policy, rows)
        if held:
            first = not any(r["event"] == "blocked" and r["item"] == held["item"] and r["parked_at"] == held["at"] for r in rows)
            if first:
                append(repo, "blocked", item=held["item"], parked_at=held["at"])
            write_state(repo, {})
            return emit({"token": None, "mode": "blocked", "item": held["item"], "why": held["why"], "recommend": held["recommend"], "tell_owner": first})
        scope, terms = ({}, {}) if not saved else (preference.told_scope(sys.modules[__name__], repo, policy, rows), preference.told_terms(sys.modules[__name__], repo, policy, rows))
        tell = "; ".join(x["tell_owner"] for x in (scope, terms) if "tell_owner" in x)
        under_allowance = allowance(repo) is not None
        write_state(repo, {"token": token, "at": iso(now()), "began": iso(now()),
                           "worktree": git("rev-parse", "--show-toplevel", check=False).stdout.strip(), **(upstream.keep(repo) if repo.upstream else {}),
                           **({"pin": preference.pin(sys.modules[__name__], repo)} if saved else {}), **({"answer": repo.given} if repo.given else {})})
        try:
            append(repo, "run", token_hash=hashlib.sha256(token.encode()).hexdigest()[:12], reclaimed=reclaimed, under_allowance=under_allowance)
        except (Failure, OSError):
            # Still under the lock: only this unissued lease can be here.
            os.unlink(os.path.join(store_dir(repo), "state.json"))
            raise
    told = {"saved": saved, "first_run": not any(r["event"] == "run" for r in rows), "repository": repo.name, "default_branch": repo.default, **scope, **terms, **({"tell_owner": tell} if tell else {})} if saved else {}
    return emit({"token": token, "mode": "contribute" if prepares else "act", "reclaimed": reclaimed, "jobs_left": jobs_left(policy, ledger(repo)), **told})


def worktrees():
    for block in git("worktree", "list", "--porcelain").stdout.strip().split("\n\n")[1:]:
        yield dict(x.partition(" ")[::2] for x in block.splitlines())


def holders(sha, base):
    """What holds this commit now. For a merge, also what holds the branch it joins, which is where the work was done."""
    # Anyone's new worktree sits on what the default branch already has.
    joined = [p for p in git("rev-list", "--parents", "-n", "1", sha).stdout.split()[2:]
              if git("merge-base", "--is-ancestor", p, base, check=False).returncode == 1]
    return {**held_by(sha), "joined": {p: held_by(p) for p in joined}}


def held_by(sha):
    refs = [x.split(" ")[0] for x in git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads").stdout.splitlines()
            if x.endswith(" " + sha)]
    return {"trees": [w["worktree"] for w in worktrees() if w.get("HEAD") == sha], "refs": refs}


def on_github(repo, number, sha):
    """Whether this pull request still holds the commit. A branch can be rewritten after it was adopted."""
    try:
        head = pr_view(repo, number)["headRefOid"]
        if head == sha:
            return True
        repo.fetch_pr(number, head)
        return git("merge-base", "--is-ancestor", sha, head, check=False).returncode == 0
    except UNREADABLE:
        return False


def cmd_clean(a, repo):
    """Remove what landed work, and a commit GitHub now holds, left behind here. Uncommitted work, parked branches and other people's worktrees stay."""
    with locked(repo):
        require_lease(repo, a.token)
    note_worktrees(repo)
    rows, tip = ledger(repo), repo.tip()
    done = {r["job"] for r in rows if r["event"] == "adopt" and job_landed(rows, r["job"])}
    kept = {k.partition(":")[2] for k in parked(rows) if k.startswith("commit:")}
    # Recorded as a commit and then as the head of its pull request, as under a saved answer.
    sent = {(r["job"], r["head"]): r["pr"] for r in rows if r["event"] == "adopt" and r.get("pr")}
    mine = [r for r in rows if r["event"] == "adopt" and r.get("sha") and r["sha"] not in kept
            and (r["job"] in done or (r["job"], r["sha"]) in sent and any(held_by(r["sha"]).values())
                 and on_github(repo, sent[r["job"], r["sha"]], r["sha"]))]
    ours = {(p, r["sha"]) for r in mine for p in r.get("trees", []) + r.get("refs", [])}
    ours |= {(p, sha) for r in mine for sha, h in r.get("joined", {}).items() if sha not in kept for p in h["trees"] + h["refs"]}
    paths, left, here = [], [], os.path.realpath(os.getcwd())
    in_use, kept_refs = set(), {f"refs/heads/{b}" for b in (repo.default, repo.onto, *([repo.home[1]] if repo.away else []))}
    for lines in list(worktrees()):
        tree, head = lines["worktree"], lines.get("HEAD", "")
        # An active check can hold the adopted SHA. Only its creator cleans up its checkout.
        if re.match(r"afg-(test|check|guard)-", os.path.basename(os.path.dirname(tree))):
            in_use.add(lines.get("branch"))
            continue
        if (tree, head) in ours and "locked" not in lines and not (here + os.sep).startswith(os.path.realpath(tree) + os.sep):
            # Without --force, git itself refuses a tree with changed or untracked files.
            if not a.dry_run and git("worktree", "remove", tree, check=False).returncode != 0:
                left.append({"worktree": tree, "head": head})
                in_use.add(lines.get("branch"))
                continue
            paths.append(tree)
        else:
            in_use.add(lines.get("branch"))
    for row in git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads").stdout.splitlines():
        ref, sha = row.split(" ")
        if (ref, sha) not in ours or ref in in_use or ref in kept_refs:
            continue
        if not a.dry_run and git("update-ref", "-d", ref, sha, check=False).returncode != 0:
            left.append({"branch": ref, "head": sha})
            continue
        paths.append(ref)
    store = store_dir(repo)
    for name in os.listdir(store):
        path = os.path.join(store, name)
        if re.fullmatch(r"test-[0-9a-f]{12}\.log", name) and now().timestamp() - os.path.getmtime(path) > 7 * 86400:
            if not a.dry_run:
                os.unlink(path)
            paths.append(path)
    if a.dry_run:
        return emit({"candidates": paths, "removed": [], "left": left, "tip": tip})
    git("worktree", "prune", check=False)
    return emit({"removed": paths, "left": left, "tip": tip})


def cmd_end(a, repo):
    with locked(repo):
        require_lease(repo, a.token, ending=True)
        write_state(repo, {})
    return emit({"ended": True})


def cmd_heartbeat(a, repo):
    with locked(repo):
        require_lease(repo, a.token)
    return emit({"held": True})


def was_owners(rows, item):
    """Neither an answer nor parking it again as unfinished work makes the owner's question the run's to settle."""
    return any(r["event"] == "park" and r["item"] == item and r.get("needs") != "later" for r in rows)


def owner_question(rows, item):
    """A question for the owner about this item that no answer has closed. Parking it again as `later` does not."""
    last = next((r for r in reversed(rows) if r["event"] == "answer" and r["item"] == item
                 or r["event"] == "park" and r["item"] == item and r.get("needs") != "later"), None)
    return last if last and last["event"] == "park" else None


def parked(rows):
    out, taken = {}, {}
    own_prs = {f"pr:{r['pr']}" for r in rows if r["event"] == "adopt" and r.get("pr")}

    def external_question(item):
        # Neither a deferral nor a local replacement answers the question about its source PR.
        return (item in out and item.startswith("pr:") and item not in own_prs
                and out[item].get("needs") != "later")

    for n, r in enumerate(rows):
        if r["event"] == "park":
            if r.get("needs") != "later" or not external_question(r["item"]):
                out[r["item"]] = r
        elif r["event"] == "answer":
            out.pop(r["item"], None)
            taken.pop(r["item"], None)
        elif r["event"] in ("land", "rejected"):
            out.pop(f"pr:{r.get('pr')}", None)
            # Earlier attempts at the same job are settled with it.
            jobs = {x["job"] for x in rows if x["event"] == "adopt" and r.get("sha") and x.get("sha") == r["sha"]}
            for x in rows:
                if x["event"] == "adopt" and x.get("sha") and (x["job"] in jobs or x["sha"] == r.get("sha")):
                    out.pop(f"commit:{x['sha']}", None)
        elif r["event"] in ("close", "drop"):
            out.pop(r["item"], None)
            taken.pop(r["item"], None)
        elif r["event"] == "adopt":
            # Work on it exists now; a job that only started may end with nothing.
            origin = (job_of(rows, r["job"]) or {}).get("origin")
            if r.get("sha") and external_question(origin):
                continue
            if not (origin or "").startswith("idea:") or not was_owners(rows, origin):
                p = out.pop(origin, None)
                if p and origin.startswith("idea:"):
                    taken[origin] = n, p
    if not taken:
        return out
    over = {r["job"] for r in rows if r["event"] == "job-end"}
    for item, (n, p) in taken.items():
        # Every job that took the idea up since it was last parked is over, and none landed or was rejected since: it is work again.
        since = rows[n:]
        jobs = {r["job"] for r in since if r["event"] == "adopt" and (job_of(rows, r["job"]) or {}).get("origin") == item}
        if jobs <= over and not any(job_landed(since, j, ("land", "rejected")) for j in jobs):
            out.setdefault(item, p)
    return out


def wait_facts(repo, number):
    """(the PR, what about it would make it due again)"""
    p = gh_json("pr", "view", str(number), "-R", repo.name, "--json",
                "state,author,headRefOid,updatedAt,mergeable,reviewDecision,statusCheckRollup")
    checks = sorted(f"{c.get('name') or c.get('context')} {c.get('status')} {c.get('conclusion') or c.get('state')}" for c in p.get("statusCheckRollup") or [])
    return p, [p["state"], p["headRefOid"], p["updatedAt"], p.get("mergeable"), p.get("reviewDecision"), checks]


def check_states(p):
    return {c.get("name") or c.get("context") or "?": c.get("conclusion") or c.get("state") or c.get("status")
            for c in p.get("statusCheckRollup") or []}


def snapshot_of(repo, kind, number, issue):
    """What `since` compares with: the facts a person deciding the item would ask about."""
    if kind == "issue":
        return {"state": issue.get("state"), "comments": issue.get("comments")}
    p = wait_facts(repo, number)[0]
    return {"state": p["state"], "head": p["headRefOid"], "mergeable": p.get("mergeable"), "review": p.get("reviewDecision"),
            "checks": check_states(p), "comments": issue.get("comments")}


def still_to_come(repo, until):
    m = UNTIL.fullmatch(str(until))
    return bool(m) and (m[1] > iso(now())[:10] if m[1] else wait_facts(repo, m[2])[0]["state"] == "OPEN")


def wait_began(repo, rows, item):
    """When the wait this item is still in began, however often it was parked since; now when it is in none."""
    p = None
    for r in rows:
        if r.get("item") == item:
            p = r if r["event"] == "park" and r.get("until") else None if r["event"] in ("answer", "close", "drop") else p
    began = p and p.get("since", p["at"])
    return began if p and still_to_come(repo, p["until"]) else iso(now())


def lasts(began):
    return now() - timedelta(days=WAIT_DAYS) < parse_iso(began) <= now()


def until_facts(repo, a, kind, number, began):
    """What about the item would make it due again, or None when it may not wait for this."""
    m = UNTIL.fullmatch(a.until)
    if not m or a.needs != "later" or not (kind == "idea" or UNTIL.fullmatch(a.item)) or a.until == a.item or repo.upstream \
            or not lasts(began) or not still_to_come(repo, a.until) or m[1] and m[1] > iso(parse_iso(began) + timedelta(days=WAIT_DAYS))[:10]:
        return None
    pr, facts = wait_facts(repo, number) if kind == "pr" else (None, [])
    return None if pr and (pr["state"] != "OPEN" or canonical(pr["author"]) == repo.login or pr["updatedAt"] != a.updated) else facts


def waiting(repo, rows, main=None):
    """The parked items that nothing can move yet, for every listing. Whatever changed or cannot be read is due now."""
    out, held = set(), {k: p for k, p in parked(rows).items() if p.get("until") and k.startswith(("idea:", "pr:"))}
    if not held or repo.upstream:
        return out
    if main is None:
        load_policy(repo)
        main = checks_at(repo, repo.tip())[0]
    for item, p in held.items():
        try:
            if main in ("green", "not-run") and p["needs"] == "later" and not owner_question(rows, item) \
                    and lasts(p["at"]) and lasts(p.get("since", p["at"])) and still_to_come(repo, p["until"]) \
                    and (item.startswith("idea:") or wait_facts(repo, item[3:])[1] == p["facts"]):
                out.add(item)
        except (Failure, KeyError, TypeError, ValueError, AttributeError):
            continue
    return out


def cmd_observe(a, repo):
    policy, rows = load_policy(repo), ledger(repo)
    if repo.upstream:
        return upstream.observe(sys.modules[__name__], repo, policy, rows)
    state, failing, _ = checks_at(repo, repo.tip())
    saved = policy.get("saved")
    prs = gh_json("pr", "list", "-R", repo.name, "--state", "open", "--limit", "200", "--json",
                  "number,title,author,isDraft,headRefOid,headRefName,headRepositoryOwner,maintainerCanModify,baseRefName,isCrossRepository,updatedAt,mergeStateStatus,labels" + (",mergeable,reviewDecision" if saved else "") + (",headRepository" if preference.split(repo) else ""))
    issues = gh_json("issue", "list", "-R", repo.name, "--state", "open", "--limit", "200", "--json",
                     "number,title,author,updatedAt,labels" + (",assignees" if saved else ""))
    look = preference.everyones(sys.modules[__name__], repo, policy)
    park, waits = parked(rows), waiting(repo, rows, state)

    def is_parked(item, updated):
        p = park.get(item)
        # Checks that have not finished, or never started, show nothing about whether main changed, and
        # finishing green is no news. Red is, and so is green where checks could not start.
        same = p and (p.get("main") == state or state in ("unknown", "not-run")
                      or p.get("main") == "unknown" and state == "green")
        return bool(p and p.get("needs") != "later" and p.get("updated") == updated and same
                    and parse_iso(p["at"]) > now() - timedelta(days=PARK_DAYS))

    for p in prs:
        p["parked"] = is_parked(f"pr:{p['number']}", p["updatedAt"])
        if f"pr:{p['number']}" in waits:
            # Both words mean skip it; one without the other reads as a fault.
            p["parked"] = p["waiting"] = True
        p["job"] = next((r["job"] for r in reversed(adopted(rows, p["number"]))), None)
        try:
            p["handling"], error = handling(repo, policy, rows, p), None
        except (Failure, KeyError, TypeError, ValueError) as e:
            p["handling"], error = "diff-only", str(e)
        p["author"] = canonical(p["author"])
        if error:
            p["error"] = error
        if saved and p["handling"] == "own":
            p["finished"] = preference.for_person(sys.modules[__name__], repo, policy, rows, p["job"], p) and checks_at(repo, p["headRefOid"])[0] in ("green", "not-run")
        elif not look:
            p["for_this_run"] = p["handling"] == "own-moved"
    for i in issues:
        if not look:
            i["for_this_run"] = not preference.taken(sys.modules[__name__], repo, i)
        i["author"], i["parked"] = canonical(i["author"]), is_parked(f"issue:{i['number']}", i["updatedAt"])
    return emit({"repo": repo.name, "default_branch": repo.default, "landing_branch": repo.onto, "tip": repo.tip(), "main": state,
                 "main_failing": failing, "looked": looked_at(repo, rows), "prs": prs, "issues": issues, "unfinished_jobs": unfinished(rows),
                 "parked_other": [{**r, "waiting": True} if k in waits else r for k, r in park.items() if not k.startswith(("pr:", "issue:"))],
                 "truncated": len(prs) >= 200 or len(issues) >= 200})


def handling(repo, policy, rows, p):
    trust, who, adoption = author_facts(repo, policy, rows, p)
    if trust == "own":
        return "own"
    if trust == "own-unrecorded":
        return "own-moved" if p["job"] else "diff-only"
    if trust == "unlisted":
        return "diff-only"
    repo.fetch_pr(p["number"], p["headRefOid"])
    motion = motion_of(None, diff_facts(repo, repo.tip(), p["headRefOid"], policy))
    level = level_for(policy, motion, who, landed_count(repo, rows, motion))
    if LEVELS.index(level) < LEVELS.index("babysit"):
        return "diff-only"
    return "land" if trust == "trusted" and level == "merge" and not ONTO else "babysit"


def unfinished(rows):
    """Recent PR jobs whose PR was never recorded, such as after a crash."""
    done = {r["job"] for r in rows if r["event"] in ("adopt", "job-end")}
    recent = now() - timedelta(days=1)
    return [r for r in rows if r["event"] == "job" and r.get("opens_pr") and r["job"] not in done
            and parse_iso(r["at"]) > recent]


def open_own_prs(repo, rows):
    numbers = {r["pr"] for r in rows if r["event"] == "adopt" and r.get("pr")}
    live = gh_json("pr", "list", "-R", repo.name, "--state", "open", "--author", "@me", "--limit", "200", "--json", "number,author")
    if len(live) >= 200:
        raise Failure("too many open PRs to count")
    return [p["number"] for p in live if p["number"] in numbers and canonical(p["author"]) == repo.login]


def target_of(origin):
    """What a job works on, as the ledger names it: the parked idea it takes up. Work the run found itself has no name until it is parked."""
    return origin if origin.startswith("idea:") else None


def follow_ups(rows, motion, target):
    """The jobs of this motion that took the target up one after another, the latest last. The owner's answer on it starts the count again."""
    chain = []
    for r in rows:
        if r["event"] == "job" and r.get("motion") == motion:
            chain = chain + [r] if target_of(r.get("origin") or "") == target else []
        elif r["event"] == "answer" and r.get("item") == target:
            chain = []
    return chain


def untried_ideas(repo, rows, target, main):
    """Other ideas the run parked for itself that no job has ever taken up and that one could take up now."""
    taken = {r.get("origin") for r in rows if r["event"] == "job"}
    waits = waiting(repo, rows, main)
    return sorted(k for k in parked(rows) if k.startswith("idea:") and k not in taken | waits | {target} and not was_owners(rows, k))


def park_followed(repo, rows, main, target, jobs, untried):
    """Inside locked(): the refused idea is parked again with what its jobs learned, once for each account of them."""
    began = next(n for n, r in enumerate(rows) if r["event"] == "job" and r["job"] == jobs[0])
    learned = []
    current_parks = park_lookup(rows)
    for j in jobs:
        became = outcome_of(rows, j, current_parks)
        learned.append(f"{job_of(rows, j)['what']}: {became['outcome']}" + (f" ({became['why']})" if became.get("why") else ""))
    # What the run wrote down when it parked the idea between those jobs, and not an earlier refusal's account of them.
    learned += [r["tried"] for r in rows[began:] if r["event"] == "park" and r["item"] == target and r.get("tried") and "jobs" not in r]
    tried = "; ".join(learned)
    last = next((r for r in reversed(rows) if r.get("item") == target), None)
    if last and last["event"] == "park" and (last.get("jobs"), last.get("tried")) == (jobs, tried):
        return
    # Every listing shows an item's latest row, so this one carries what the run said of the idea when it parked it.
    parked_row = next(r for r in reversed(rows) if r["event"] == "park" and r["item"] == target)
    said = parked_row.get("parked_as") or {k: parked_row.get(k) for k in ("why", "recommend", "tried")}
    append(repo, "park", item=target, updated=None, main=main, tip=repo.tip(), why="follow-up-limit",
           recommend=f"take up {', '.join(untried)} first; {len(jobs)} jobs in a row have taken this one up",
           needs="later", tried=tried, instruction=None, jobs=jobs, parked_as=said)


def job_denials(a, repo, policy, rows, origin, state):
    """Every (reasons, facts) against this job now, in the order `job` asks. It records nothing, but none means yes only inside locked()."""
    given = allowance(repo) or {}
    if given.get("work") is not None and a.kind not in given["work"]:
        yield ["allowance-other-work"], allowance_facts(repo, rows)
    full, _ = place_reasons(repo, rows, a.motion)
    if "machine-busy" in full:
        yield ["machine-busy"], {}
    if (policy.get("saved") or {}).get("answer") == "branch":
        left = preference.finished(sys.modules[__name__], repo, rows)
        if left:
            yield ["branch-waiting"], left
        if a.opens_pr or any(r["event"] == "job" for r in active_work(rows)):
            yield ["opens-nothing" if a.opens_pr else "one-at-a-time"], {}
    if origin.startswith("idea:") and not any(r["event"] == "park" and r["item"] == origin for r in rows):
        yield ["origin-unknown"], {}
    if origin.startswith("idea:") and owner_question(rows, origin):
        yield ["owner-decides"], {}
    if origin not in ("internal", "external") and any(r["origin"] == origin for r in unfinished(rows)):
        yield ["job-unfinished"], {}
    target = target_of(origin)
    if a.motion in DECIDES and target:
        chain = follow_ups(rows, a.motion, target)
        others = untried_ideas(repo, rows, target, state) if len(chain) >= FOLLOW_UPS else []
        if others:
            yield ["follow-up-limit"], {"target": target, "jobs": [r["job"] for r in chain], "untried": others}
    if jobs_left(policy, rows) == 0:
        yield ["hourly-cap"], {}
    reasons = upstream.job_reasons(sys.modules[__name__], repo, policy, rows, a) if repo.upstream else []
    if reasons:
        yield reasons, {}
    full = [x for x in full if x != "machine-busy"]
    if full:
        yield full, {"going": going_now(rows)} if full == ["jobs-at-once"] else allowance_facts(repo, rows)
    # With CI ignored the checks here say whether main is broken, and a repair gets no exception from them.
    local = policy["autonomous_landing"] == "direct" and policy["autonomous_ci"] == "ignored"
    if a.motion == "main-red" and state != "red" and not local and not fails_here(repo, rows):
        yield ["main-not-red"], {}
    if a.opens_pr:
        if level_for(policy, a.motion, repo.login, landed_count(repo, rows, a.motion)) == "report":
            yield ["level-report"], {}
        if policy.get("saved"):
            if preference.open_count(sys.modules[__name__], repo, rows) >= preference.open_cap(sys.modules[__name__], repo, policy):
                yield ["open-pr-cap"], {}
            return
        live = open_own_prs(repo, rows)
        # What waits for a person cannot be finished here, so it leaves its place to other work, up to as many again.
        waiting = {i for i, r in parked(rows).items() if r.get("needs") != "later"}
        movable = [n for n in live if f"pr:{n}" not in waiting]
        cap, begun = policy["autonomous_open_pr_cap"], len(unfinished(rows))
        if len(movable) + begun >= cap or len(live) + begun >= 2 * cap:
            repairs = [r for r in rows if r["event"] == "adopt" and r.get("pr") in live
                       and (job_of(rows, r["job"]) or {}).get("motion") == "main-red"]
            repairs += [r for r in unfinished(rows) if r["motion"] == "main-red"]
            if a.motion != "main-red" or repairs:
                yield ["open-pr-cap"], {}


def fails_here(repo, rows):
    """The saved checks, last run on this very tip, failed. Hosted checks can be older than what broke it."""
    last = next((r for r in reversed(rows) if r["event"] == "main-check"), None)
    return bool(last and last["tip"] == repo.tip() and not last["ok"] and last.get("checks") == checks_id(repo.policy) and parse_iso(last["at"]) > now() - timedelta(days=1))


def lasting(against, otherwise):
    """The first that waiting for a place does not lift (not in PASSING): it would refuse the job anyway."""
    return next((x for x in against if not set(x[0]) <= PASSING), otherwise)


def start_job(a, repo):
    """(reasons, facts): the job when nothing is against it, recorded under the lock that the last check was made in."""
    policy = load_policy(repo)
    if not policy["active"]:
        return [policy["reason"]], {}
    if a.motion not in policy["autonomous_motions"]:
        return ["motion-off"], {}
    if policy.get("contract"):
        listed = {k: w["motion"] for k, w in policy["contract"]["work"].items()}
        if a.kind is None:
            return ["kind-missing"], {"listed": listed}
        if listed.get(a.kind) != a.motion:
            return ["not-listed"], {"listed": listed}
        if contract.audience(policy["contract"], a.kind, repo.login, preference.on_the_team(sys.modules[__name__], repo)) is None:
            return ["not-open-to-author"], {"listed": listed}
    refused = gap_denial(a, repo, policy)
    if refused:
        return refused
    if a.motion in ORIGIN_REQUIRED and (not a.origin or a.motion == "bugs" and (a.origin == "internal" or a.origin.startswith("idea:")) and not repo.upstream):
        return ["origin-missing"], {}
    if a.motion in DECIDES and not DECISION.match(a.decision or ""):
        return ["decision-missing"], {"form": DECISION_FORM}
    origin = a.origin or "internal"
    if policy.get("saved"):
        why = preference.not_for_this_run(sys.modules[__name__], repo, policy, origin)
        if why:
            return [why], {}
    trusted = origin_trusted(repo, policy, origin)
    state, _, _ = checks_at(repo, repo.tip())
    if not a.wait and machine_busy() and a.motion != "main-red":
        # Asked before the lease, so asking again and again does not keep it. Refused whatever this reads: only the reason can differ.
        busy = ["machine-busy"], {}
        try:
            # The follow-up limit parks its idea, so it is told under the lock, where that can be recorded.
            return lasting((x for x in job_denials(a, repo, policy, ledger(repo), origin, state) if x[0] != ["follow-up-limit"]), busy)
        except UNREADABLE:
            return busy
    with locked(repo):
        require_lease(repo, a.token)
        rows = ledger(repo)
        against = job_denials(a, repo, policy, rows, origin, state)
        first = next(against, None)
        if first and a.wait and set(first[0]) <= PASSING:
            # Nobody waits for a place that what comes later would refuse anyway.
            first = lasting(against, first)
        if first:
            if first[0] == ["follow-up-limit"]:
                park_followed(repo, rows, state, **first[1])
            return first
        job = secrets.token_hex(6)
        append(repo, "job", job=job, motion=a.motion, origin=origin, origin_trusted=trusted,
               red_tip=repo.tip() if a.motion == "main-red" else None, what=a.what,
               opens_pr=a.opens_pr, **({"kind": a.kind} if a.kind else {}), **({"decision": a.decision} if a.decision else {}),
               **({"gap": a.gap} if a.gap else {}))
    return [], {"job": job, "motion": a.motion, "origin_trusted": trusted}


def cmd_job(a, repo):
    if not 0 <= a.wait <= MACHINE_WAIT:
        return deny("wait-invalid")
    end = now() + timedelta(seconds=a.wait)
    while True:
        reasons, facts = start_job(a, repo)
        if not reasons:
            return emit(facts)
        if not set(reasons) <= PASSING or now() >= end:
            return deny(*reasons, **facts)
        # Looked at without the lock. Trying again renews the lease and notices what no longer allows the job.
        again = min(end, now() + timedelta(seconds=300))
        while True:
            time.sleep(min(15, max(1, (end - now()).total_seconds())))
            if now() >= again or not set(place_reasons(repo, ledger(repo), a.motion)[0]) & PASSING:
                break
        repo, why = open_repo(a)
        if why:
            return deny(*why)


def cmd_looked(a, repo):
    """This motion was looked at on this tip and held nothing to do, so the next run need not read it all again."""
    with locked(repo):
        require_lease(repo, a.token)
        if a.tip != repo.tip():
            return deny("base-moved")
        append(repo, "looked", motion=a.motion, tip=a.tip, what=a.what)
    return emit({"looked": a.motion, "tip": a.tip})


def looked_at(repo, rows):
    out = {}
    for r in rows:
        # Saved checks can start failing without a new commit. Only a later survey can clear that motion again.
        if r["event"] == "main-check" and not r["ok"] and r["tip"] == repo.tip():
            out.pop("main-red", None)
        if r["event"] == "looked" and r["tip"] == repo.tip() and parse_iso(r["at"]) > now() - timedelta(days=PARK_DAYS):
            out[r["motion"]] = {"at": r["at"], "what": r["what"]}
    return out


def cmd_job_end(a, repo):
    """A job that will produce no PR stops counting toward the open PR cap."""
    with locked(repo):
        require_lease(repo, a.token)
        append(repo, "job-end", job=a.job, why=a.why)
    return emit({"ended": a.job})


def cmd_worker(a, repo):
    """A worker on work already in flight, such as a fix or babysitting, takes a place like a job."""
    with locked(repo):
        require_lease(repo, a.token)
        rows = ledger(repo)
        reasons = allowance_reasons(repo, rows)
        if reasons:
            return deny_allowance(repo, rows, reasons)
        worker = secrets.token_hex(6)
        append(repo, "worker", worker=worker, what=a.what)
    return emit({"worker": worker})


def cmd_worker_end(a, repo):
    with locked(repo):
        require_lease(repo, a.token)
        append(repo, "worker-end", worker=a.worker)
    return emit({"ended": a.worker})


def local_commits_own(repo, sha, beside=(), base=None):
    """A local commit on top of the tip, or of an earlier one, made by this account and published by nobody."""
    base = base or repo.tip()
    if git("merge-base", "--is-ancestor", base, sha, check=False).returncode != 0 or sha == base:
        return False
    me = git("config", "user.email").stdout.strip().lower()
    lines = git("log", "--format=%H %ae %ce", f"{base}..{sha}", *[f"^{x}" for x in beside]).stdout.lower().split("\n")
    commits = [x.split(" ") for x in lines if x]
    if not me or not commits or any(c[1:] != [me, me] for c in commits):
        return False
    return all(unpublished(repo, c[0]) for c in commits)


def tended(repo, sha, job):
    """Published commits that work on an own PR may sit on. Only in upstream mode, where nothing is pushed to it."""
    return upstream.beside(sys.modules[__name__], repo, sha) if repo.upstream and job and job["motion"] == "tend" else ()


def unpublished(repo, sha):
    """GitHub says it has never seen this commit. Any other answer is a no."""
    p = run(["gh", "api", f"repos/{repo.name}/commits/{sha}"])
    return p.returncode != 0 and re.search(r"HTTP (404|422)|No commit found", p.stdout + p.stderr) is not None


def cmd_adopt(a, repo):
    """Record exactly what a worker produced for a job."""
    if a.sha:
        if not SHA.match(a.sha):
            return deny("sha-invalid")
        if not local_commits_own(repo, a.sha, tended(repo, a.sha, job_of(ledger(repo), a.job))):
            return deny("base-moved" if not repo.upstream and on_earlier_tip(repo, a.sha) else "author-not-trusted")
        job = job_of(ledger(repo), a.job)
        if repo.upstream and job and job["motion"] == "tend":
            why = upstream.message_reasons(sys.modules[__name__], repo.tip(), a.sha, None, tended(repo, a.sha, job))
            if why:
                return deny(*why)
        # Nobody else can have a commit that was never published, so what holds it now is this job's.
        what = {"sha": a.sha, "head": a.sha, **holders(a.sha, repo.tip())}
    else:
        pr = pr_view(repo, a.pr)
        for _ in range(5):
            if pr["headRefOid"] == a.head or os.environ.get("AFG_NO_WAIT"):
                break
            # GitHub can lag a push by a few seconds.
            time.sleep(3)
            pr = pr_view(repo, a.pr)
        if pr["headRefOid"] != a.head:
            return deny("head-moved")
        if canonical(pr["author"]) != repo.login or not preference.from_ours(repo, pr):
            return deny("author-not-trusted")
        commits = gh_list(repo.name, "pulls", a.pr, "commits")
        if not commits or len(commits) >= 250 or commits[-1].get("sha") != a.head:
            return deny("head-moved")
        who = {canonical(c.get("author") or {}) for c in commits}
        if who != {repo.login}:
            return deny("commit-not-attributed", authors=sorted(who))
        what = {"pr": a.pr, "head": a.head}
    with locked(repo):
        require_lease(repo, a.token)
        rows = ledger(repo)
        job = job_of(rows, a.job)
        if not job:
            return deny("job-missing")
        mine = [r for r in rows if r["event"] == "adopt" and r["job"] == a.job]
        if a.pr is not None and repo.answer:
            if not preference.authorized(sys.modules[__name__], repo, rows, a.job, pr):
                return deny("not-authorized")
        callees = CALLEES.get(job["motion"], ["lfg"])
        named = {f"compound-engineering:{c}": c for c in callees}
        via = sorted({named.get(v, v) for v in a.via})
        if not mine and not set(via) & set(callees):
            # Asked once per job: a later head is a fix or a rebase of the same work.
            return deny("callee-missing", callees=callees)
        if any(r["event"] == "adopt" and (r.get("pr") or r.get("sha")) == (what.get("pr") or what.get("sha")) and (job_of(rows, r["job"]) or {}).get("kind") not in (None, job.get("kind")) for r in rows):
            # The same work does not become another kind because its terms are easier.
            return deny("kind-changed")
        # Under a saved answer, work is recorded as a commit first and as its pull request once that is open.
        if any(r.get("pr") != what.get("pr") for r in mine if not (repo.answer and what.get("pr") and r.get("sha"))) or job_landed(rows, a.job):
            return deny("job-already-used")
        if a.sha and any(r["event"] == "adopt" and r.get("sha") == a.sha and r["job"] != a.job for r in rows):
            return deny("commit-already-used")
        append(repo, "adopt", job=a.job, via=via, **what)
        note_worktrees(repo)
    return emit({"job": a.job, **what})


def subject_of(a, repo, policy, rows):
    """(subject, head, why not) for a PR or a direct-landing commit."""
    if a.pr is not None:
        pr = pr_view(repo, a.pr)
        trust, _, _ = author_facts(repo, policy, rows, pr)
        repo.fetch_pr(a.pr, pr["headRefOid"])
        return f"pr:{a.pr}", pr["headRefOid"], [] if trust in ("own", "trusted") else ["author-not-trusted"]
    if not SHA.match(a.sha or ""):
        return None, None, ["sha-invalid"]
    recorded = next((r for r in rows if r["event"] == "adopt" and r.get("sha") == a.sha), None)
    if not recorded and local_commits_own(repo, a.sha):
        return None, None, ["not-adopted"]
    if not recorded or not local_commits_own(repo, a.sha, tended(repo, a.sha, job_of(rows, recorded["job"]))):
        # Refused either way. Its own work on a tip that has since moved is not a question of whose it is.
        return None, None, ["base-moved" if recorded and not repo.upstream and on_earlier_tip(repo, a.sha) else "author-not-trusted"]
    return f"direct:{a.sha}", a.sha, []


def on_earlier_tip(repo, sha):
    """Whether this is an own commit on a point of the default branch that its tip has moved past."""
    tip = repo.tip()
    if git("merge-base", "--is-ancestor", tip, sha, check=False).returncode == 0:
        return False
    base = git("merge-base", tip, sha, check=False).stdout.strip()
    return bool(base) and local_commits_own(repo, sha, base=base)


def job_for_subject(a, rows):
    if a.pr is not None:
        found = adopted(rows, a.pr)
        return job_of(rows, found[-1]["job"]) if found else None
    row = next((r for r in reversed(rows) if r["event"] == "adopt" and r.get("sha") == a.sha), None)
    return job_of(rows, row["job"]) if row else None


def is_own(a, repo, policy, rows):
    return a.pr is None or author_facts(repo, policy, rows, pr_view(repo, a.pr))[0] == "own"


def short_temp_dir(prefix):
    """Put check temp dirs under /tmp when the caller's temp path would make TMPDIR too long for UNIX sockets."""
    if os.name == "posix" and os.path.isdir("/tmp") and os.access("/tmp", os.W_OK | os.X_OK) \
            and len(os.path.join(tempfile.gettempdir(), prefix + "XXXXXXXX", "t")) > 36:
        try:
            return tempfile.mkdtemp(prefix=prefix, dir="/tmp")
        except OSError:
            pass
    return tempfile.mkdtemp(prefix=prefix)


def scrubbed_env(tmp):
    env = {k: v for k, v in os.environ.items()
           if not re.search(r"TOKEN|SECRET|PASSWORD|CREDENTIAL|API_?KEY|^GH_|^GITHUB_|^SSH_", k, re.I)
           # Nor anything that could point a test at a service in use or at its environment.
           and not re.search(r"DATABASE|REDIS|MONGO|(^|_)(DB|DSN)(_|$)|^PG[A-Z]+$|^MYSQL_|^(RAILS|RACK|NODE|APP)_ENV$|_(URL|URI)$", k, re.I)}
    subtmp = os.path.join(tmp, "t")
    os.makedirs(subtmp, exist_ok=True)
    env.update(TMPDIR=subtmp, GH_CONFIG_DIR=os.path.join(tmp, "no-gh"), GIT_TERMINAL_PROMPT="0", GIT_ASKPASS="true",
               GIT_SSH_COMMAND="false", GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", CI="1",
               # A project's tests never write this person's answers.
               COMPOUND_ENGINEERING_HOME=os.path.join(tmp, "no-ce"))
    return env


def still_at(tree, head):
    """The checked-out files are still exactly the commit under test."""
    at = git("rev-parse", "HEAD", cwd=tree, check=False).stdout.strip()
    hidden = git("ls-files", "-v", cwd=tree, check=False).stdout
    dirty = git("status", "--porcelain", "--untracked-files=no", cwd=tree, check=False)
    return at == head and dirty.returncode == 0 and not dirty.stdout.strip() \
        and not any(x[:1].islower() or x[:1] == "S" for x in hidden.split("\n") if x)


def kill_group(proc):
    """End whatever the command left running."""
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
    proc.wait()


def prepare_check_retry(tree, head, env, deadline, out):
    """Earlier checks may install dependencies, so retry the full sequence from a clean tree."""
    calm = min(deadline, time.monotonic() + 600)
    while time.monotonic() < calm and not machine_calm():
        time.sleep(min(5, max(0, calm - time.monotonic())))
    for clean in (["reset", "--quiet", "--hard", head], ["clean", "-ffdxq"]):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            return False
        try:
            result = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *clean], cwd=tree,
                                    env=env, capture_output=True, text=True, timeout=remaining)
        except subprocess.TimeoutExpired:
            out.write(b"Could not prepare check retry: deadline exceeded.\n")
            return False
        if result.returncode:
            out.write(f"Could not prepare check retry: {result.stderr.strip()}\n".encode())
            return False
    return True


def cmd_test(a, repo):
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    rows, base = ledger(repo), repo.tip()
    subject, head, why = subject_of(a, repo, policy, rows)
    if why:
        return deny(*why)
    facts = diff_facts(repo, base, head, policy)
    stopped = stops(policy, facts, is_own(a, repo, policy, rows))
    if stopped:
        # Code that could rewrite its own judge is not run unattended.
        return deny("hard-limit", hard_limits=stopped)
    if a.pr is not None:
        pr = pr_view(repo, a.pr)
        if handling(repo, policy, rows, {**pr, "job": None}) == "diff-only" or pr["headRefOid"] != head:
            return deny("level-below-babysit")
    named = job_for_subject(a, rows)
    motion = motion_of(named, facts)
    commands = applying_checks(policy, facts["names"]) + contract_runs(policy, kinds_of(policy, named, motion))
    if not commands:
        return deny("no-check-applies")
    if a.dry_run:
        shape = [shape_reason(policy, base, head)] if a.sha and policy["autonomous_landing"] == "direct" else []
        return emit({"would_run": commands, "head": head, "base": base, "guards": guards_of(facts),
                     "landing": [r for r in shape if r]})
    with locked(repo):
        require_lease(repo, a.token)
    with machine_turn(repo, a.token, MACHINE_WAIT):
        if repo.tip(fresh=True) != base:
            # Nothing tested on the old tip could land.
            return deny("base-moved", base=base)
        tmp = short_temp_dir("afg-test-")
        tree, log, proc, code = os.path.join(tmp, "tree"), os.path.join(store_dir(repo), f"test-{head[:12]}.log"), None, "interrupted"
        ran = []
        for sig in (signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, interrupted)
        try:
            env = scrubbed_env(tmp)
            add = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", tree, head],
                                 cwd=repo.main or repo.common, env=env, capture_output=True, text=True)
            if add.returncode != 0:
                raise Failure(f"worktree: {add.stderr.strip()}")
            print(f"log: {log}", file=sys.stderr, flush=True)
            with open(log, "wb") as out:
                deadline = time.monotonic() + a.timeout
                first = []
                for attempt in (1, 2):
                    if attempt == 2 and not prepare_check_retry(tree, head, env, deadline, out):
                        break
                    for index, command in enumerate(commands):
                        start = out.tell()
                        if time.monotonic() >= deadline:
                            out.write(f"\nDeadline exceeded before running: {command}  (attempt {attempt})\n".encode())
                            if not ran or code == 0:
                                code, failed_at = "timeout", (start, out.tell())
                            break
                        # Keep the first failure until the retry actually starts.
                        if index == 0:
                            ran, code, failed_at = [], 0, None
                        out.write(f"\n$ {command}  (attempt {attempt})\n".encode())
                        out.flush()
                        proc = subprocess.Popen(command, shell=True, cwd=tree, env=env, stdin=subprocess.DEVNULL, stdout=out,
                                                stderr=subprocess.STDOUT, start_new_session=True)
                        try:
                            one = proc.wait(timeout=max(0, deadline - time.monotonic()))
                        except subprocess.TimeoutExpired:
                            one = "timeout"
                        kill_group(proc)
                        proc = None
                        if one == 0 and not still_at(tree, head):
                            one = "changed-the-tree"
                        ran.append({"run": command, "exit": one, "attempts": attempt, "load": load_now()})
                        out.seek(0, os.SEEK_END)
                        if one == "timeout":
                            out.write(f"\nTimed out after {a.timeout}s deadline.\n".encode())
                        if one != 0 and code == 0:
                            code, failed_at = one, (start, out.tell())
                        if one == "timeout":
                            break
                    if attempt == 1:
                        first = ran
                    if code == 0 or time.monotonic() >= deadline or any(r["exit"] in ("timeout", "changed-the-tree") for r in ran):
                        break
                flaky = [r["run"] for original, r in zip(first, ran) if original["exit"] != 0 and r["exit"] == 0]
            tail = ""
            if failed_at:
                start, end = failed_at
                with open(log, "rb") as f:
                    f.seek(max(start, end - 3000))
                    tail = f.read(min(3000, end - start)).decode("utf-8", "replace")
        finally:
            if proc is not None:
                kill_group(proc)
            git("worktree", "remove", "--force", tree, cwd=repo.main or repo.common, check=False)
            shutil.rmtree(tmp, ignore_errors=True)
    with locked(repo):
        require_lease(repo, a.token)
        append(repo, "receipt", kind="test", subject=subject, head=head, base=base, ok=code == 0, exit=code,
               checks=checks_id(policy), ran=ran, **ran_for(policy, kinds_of(policy, named, motion)))
    return emit({"ok": code == 0, "exit": code, "ran": ran, "log": log, "guards": guards_of(facts), "flaky": flaky, "head": head, "base": base, "tail": tail if code != 0 else ""}, 0 if code == 0 else 1)


def cmd_room(a, repo):
    """Wait until a job could start here. Run in the background, its end wakes whoever waits."""
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    end, beat = now() + timedelta(seconds=a.timeout), now()
    while True:
        rows = ledger(repo)
        reasons, left = place_reasons(repo, rows)
        if not reasons:
            return emit({"room": left})
        if not set(reasons) <= PASSING:
            return deny_allowance(repo, rows, [x for x in reasons if x not in PASSING])
        if now() > end:
            return deny("no-room-yet", going=len(active_work(rows)))
        time.sleep(min(15, max(1, a.timeout)))
        if a.token and (now() - beat).total_seconds() > 300:
            with locked(repo):
                require_lease(repo, a.token)
            beat = now()


def cmd_turn(a, repo):
    """Run one heavy command here, in this machine's turn, without credentials. For a worker's own checks."""
    tmp, proc = short_temp_dir("afg-turn-"), None
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    try:
        with machine_turn(repo, None, MACHINE_WAIT, a.alone):
            proc = subprocess.Popen(a.run, shell=True, env=scrubbed_env(tmp), stdin=subprocess.DEVNULL, stdout=sys.stderr,
                                    start_new_session=True)
            try:
                code = proc.wait(timeout=a.timeout)
            except subprocess.TimeoutExpired:
                code = "timeout"
    finally:
        if proc is not None:
            kill_group(proc)
        shutil.rmtree(tmp, ignore_errors=True)
    return emit({"ok": code == 0, "exit": code}, 0 if code == 0 else 1)


def cmd_check(a, repo):
    """Run candidate checks on the default branch tip exactly as `test` would. Records nothing, except with --saved."""
    if bool(a.run) == a.saved:
        return deny("run-or-saved")
    if a.saved:
        policy = load_policy(repo)
        if not policy["active"]:
            return deny(policy["reason"])
        if repo.upstream:
            return deny("upstream-refuses")
        a.run = [c["run"] for c in policy["autonomous_checks"]]
        if not a.run:
            return deny("no-check-applies")
        with locked(repo):
            require_lease(repo, a.token)
    head, tmp, proc, ran, replayed = repo.tip(), short_temp_dir("afg-check-"), None, [], False
    tree, log = os.path.join(tmp, "tree"), os.path.join(tmp, "log")
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    try:
        with machine_turn(repo, a.token if a.saved else None, MACHINE_WAIT):
            env = scrubbed_env(tmp)
            add = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", tree, head],
                                 cwd=repo.main or repo.common, env=env, capture_output=True, text=True)
            if add.returncode != 0:
                raise Failure(f"worktree: {add.stderr.strip()}")
            # A recorded failure decides something, so the ordered checks are tried once more on a clean tree.
            for attempt in (1, 2) if a.saved else (1,):
                if attempt == 2:
                    # Earlier checks may install dependencies used by later ones.
                    # Recreate the entire ordered sequence after cleaning the tree.
                    prepared = True
                    for clean in (["reset", "--quiet", "--hard", head], ["clean", "-ffdxq"]):
                        result = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *clean], cwd=tree,
                                                env=env, capture_output=True)
                        if result.returncode != 0:
                            prepared = False
                            break
                    if not prepared or not still_at(tree, head):
                        # Keep the failed first pass instead of retrying in an uncleaned tree.
                        break
                attempt_ran = []
                for command in a.run:
                    if a.saved:
                        with locked(repo):
                            require_lease(repo, a.token)
                    with open(log, "wb") as out:
                        proc = subprocess.Popen(command, shell=True, cwd=tree, env=env, stdin=subprocess.DEVNULL, stdout=out,
                                                stderr=subprocess.STDOUT, start_new_session=True)
                        try:
                            code = proc.wait(timeout=a.timeout)
                        except subprocess.TimeoutExpired:
                            code = "timeout"
                        kill_group(proc)
                    if code == 0 and not still_at(tree, head):
                        code = "changed-the-tree"
                    with open(log, encoding="utf-8", errors="replace") as f:
                        attempt_ran.append({"run": command, "exit": code, "tail": "" if code == 0 else f.read()[-1500:]})
                ran = attempt_ran
                if attempt == 2:
                    replayed = True
                if all(x["exit"] == 0 for x in ran) or any(x["exit"] in ("timeout", "changed-the-tree") for x in ran):
                    break
    finally:
        if proc is not None:
            kill_group(proc)
        git("worktree", "remove", "--force", tree, cwd=repo.main or repo.common, check=False)
        shutil.rmtree(tmp, ignore_errors=True)
    ok = all(x["exit"] == 0 for x in ran)
    if a.saved:
        with locked(repo):
            require_lease(repo, a.token)
            # Record only a valid completed pass or a failure confirmed by a clean replay.
            valid = not any(x["exit"] in ("timeout", "changed-the-tree") for x in ran)
            if valid and (ok or replayed):
                append(repo, "main-check", tip=head, ok=ok, checks=checks_id(policy), failed=[x["run"] for x in ran if x["exit"] != 0])
    return emit({"ok": ok, "head": head, "ran": ran}, 0 if ok else 1)


def cmd_review(a, repo):
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    try:
        review = json.load(sys.stdin)
        scope = review["scope"]
        severities = [f.get("severity") for f in review["findings"]]
    except (ValueError, KeyError, TypeError, AttributeError):
        return deny("review-unreadable")
    rows, base = ledger(repo), repo.tip()
    subject, head, why = subject_of(a, repo, policy, rows)
    facts = diff_facts(repo, base, head, policy) if head else None
    if review.get("status") != "complete":
        why.append("review-not-complete")
    if review.get("verdict") != "Ready to merge":
        why.append("review-not-ready")
    if "P0" in severities or "P1" in severities:
        why.append("review-open-findings")
    if scope.get("head_sha") != head:
        why.append("head-moved")
    if facts and (scope.get("base") not in (facts["merge_base"], f"base:{base}", base)
                  or scope.get("files_changed") != facts["files"]):
        why.append("review-scope-mismatch")
    recordable = head is not None and "head-moved" not in why and "author-not-trusted" not in why
    if recordable and not a.dry_run:
        with locked(repo):
            require_lease(repo, a.token)
            append(repo, "receipt", kind="review", subject=subject, head=head, base=base, ok=not why,
                   change=change_of(base, head), **{"from": facts["merge_base"]},
                   run_id=str(review.get("run_id")), finding_count=len(severities))
    return deny(*why) if why else emit({"ok": True, "head": head, "base": base})


def cmd_guard(a, repo):
    """Record an independent verdict on one guard file, and prove the check still catches a planted violation."""
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    try:
        v = json.load(sys.stdin)
        said = all(isinstance(v[k], str) and v[k].strip() for k in ("reviewer", "reason", "probe", "expect")) and \
            isinstance(v["narrow"], bool) and isinstance(v["probe_is_real"], bool)
    except (ValueError, KeyError, TypeError):
        said = False
    if not said:
        return deny("guard-unreadable")
    rows, base = ledger(repo), repo.tip()
    subject, head, why = subject_of(a, repo, policy, rows)
    if why:
        return deny(*why)
    facts = diff_facts(repo, base, head, policy)
    if a.file not in guards_of(facts):
        return deny("not-a-guard", guards=guards_of(facts))
    stopped = stops(policy, facts, is_own(a, repo, policy, rows))
    if stopped:
        return deny("hard-limit", hard_limits=stopped)
    if v.get("head_sha") != head:
        return deny("head-moved")
    reasons = [r for k, r in (("narrow", "guard-not-narrow"), ("probe_is_real", "probe-not-real")) if not v[k]]

    def record(*more, **extra):
        why = reasons + list(more)
        with locked(repo):
            require_lease(repo, a.token)
            append(repo, "receipt", kind="guard", subject=subject, head=head, base=base, file=a.file, ok=not why,
                   checks=checks_id(policy), reviewer=v["reviewer"], why=v["reason"], probe=v["probe"],
                   expect=v["expect"], reasons=why)
        return deny(*why, **extra) if why else emit({"ok": True, "file": a.file, **extra})
    if reasons:
        return record()
    if v.get("check") not in applying_checks(policy, facts["names"]):
        return deny("check-unknown", checks=applying_checks(policy, facts["names"]))
    passed = receipt(rows, subject, head, base, "test", checks=checks_id(policy))
    if not passed or not passed["ok"]:
        return deny("test-missing")
    with locked(repo):
        require_lease(repo, a.token)
    log = os.path.join(store_dir(repo), f"test-{head[:12]}.log")
    with open(log, encoding="utf-8", errors="replace") as f:
        # The log also names each command, which is not what it printed.
        if v["expect"] in "\n".join(x for x in f.read().split("\n") if not re.match(r"\$ .*\(attempt \d\)$", x)):
            return record("probe-text-not-new")
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    tmp, proc = short_temp_dir("afg-guard-"), None
    tree, patch, out_path = (os.path.join(tmp, n) for n in ("tree", "patch", "log"))
    missed = []
    try:
        env = scrubbed_env(tmp)
        add = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "worktree", "add", "--quiet", "--detach", tree, head],
                             cwd=repo.main or repo.common, env=env, capture_output=True, text=True)
        if add.returncode != 0:
            raise Failure(f"worktree: {add.stderr.strip()}")
        with open(patch, "w", encoding="utf-8", newline="") as f:
            f.write(v["probe"])
        put = subprocess.run(["git", "-c", "core.hooksPath=/dev/null", "apply", "--index", patch], cwd=tree, env=env,
                             capture_output=True, text=True)
        if put.returncode != 0:
            return record("probe-does-not-apply", error=put.stderr.strip())
        names = git("diff", "--cached", "--name-only", "--no-renames", "-z", head, cwd=tree).stdout.split("\0")
        modes = [row.split(" ")[:2] for row in git("diff", "--cached", "--raw", "--no-renames", "-z", head, cwd=tree).stdout.split("\0") if row.startswith(":")]
        if any(new != "100644" and (new != "100755" or old != ":100755") and new != "000000" for old, new in modes):
            return record("probe-changes-a-mode")
        bad = [n for n in names if n and (TEST_FILE.search(n.lower()) or n == a.file or judge_hits(policy, [n]) or is_guard(n)
                                          or any(re.search(p, n.lower()) for k, p in HARD_PATHS if k == "judge")
                                          or MANIFEST.search(n.lower()) or LOCKFILE.search(n.lower()))]
        if bad:
            # The violation goes where work goes. Editing a check to fail proves nothing about it.
            return record("probe-touches-a-judge", files=bad)
        with machine_turn(repo, a.token, MACHINE_WAIT), open(out_path, "wb") as out:
            proc = subprocess.Popen(v["check"], shell=True, cwd=tree, env=env, stdin=subprocess.DEVNULL, stdout=out,
                                    stderr=subprocess.STDOUT, start_new_session=True)
            try:
                code = proc.wait(timeout=a.timeout)
            except subprocess.TimeoutExpired:
                code = "timeout"
            kill_group(proc)
        with open(out_path, encoding="utf-8", errors="replace") as f:
            text = f.read()
        if code in (0, "timeout") or v["expect"] not in text:
            missed.append("probe-not-caught")
    finally:
        if proc is not None:
            kill_group(proc)
        git("worktree", "remove", "--force", tree, cwd=repo.main or repo.common, check=False)
        shutil.rmtree(tmp, ignore_errors=True)
    return record(*missed, exit=code, tail=text[-3000:])


def interrupted(*_):
    raise Failure("the test run was interrupted")


def cmd_rule(a, repo):
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    if not set(a.rule) <= {rule_id(r) for r in judged(policy)}:
        return deny("rule-unknown")
    rows, base = ledger(repo), repo.tip()
    subject, head, why = subject_of(a, repo, policy, rows)
    if why:
        return deny(*why)
    if a.head != head:
        return deny("head-moved")
    with locked(repo):
        require_lease(repo, a.token)
        for rule in a.rule:
            append(repo, "receipt", kind="rule", subject=subject, head=head, base=base, rule=rule,
                   ok=a.verdict == "pass", why=a.why)
    return emit({"recorded": a.verdict, "head": head})


def cmd_page(a, repo):
    """What the person who decides reads. It lands nothing and counts as no receipt."""
    policy = load_policy(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    shots = []
    for s in a.shot:
        name, sep, path = s.partition("=")
        if not sep or not os.path.isfile(path) or not path.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".gif")):
            return deny("shot-invalid")
        shots.append((name, "file://" + os.path.realpath(path)))
    p, why = page.build(sys.modules[__name__], repo, policy, ledger(repo), a.pr, a.sha, shots)
    if why:
        return deny(*why)
    result = {k: p[k] for k in ("title", "why_you", "waiting_for", "due", "decider", "undo")}
    if a.inline:
        result["html"] = page.render(p)
    else:
        result["page"] = page.write(sys.modules[__name__], repo, p)
    return emit(result)


def cmd_gate(a, repo):
    reasons, facts = gate(repo, load_policy(repo), ledger(repo), a.pr)
    return deny(*reasons, **facts) if reasons else emit({"allowed": True, **facts})


def cmd_update(a, repo):
    """Bring a PR that is otherwise next to land up to date, voiding its receipts."""
    policy, rows = load_policy(repo), ledger(repo)
    reasons, facts = gate(repo, policy, rows, a.pr)
    remade = {"behind", "checks-unknown", "checks-red", "checks-unrelated", "merge-state-unstable"}
    if {"checks-red", "checks-unknown"} & set(reasons) and "review-required" not in reasons:
        remade.add("merge-state-blocked")
    if facts.get("motion") == "main-red" and checks_at(repo, repo.tip())[0] == "red":
        # The repair is rebound to the new tip once it is up to date.
        remade.add("main-not-green")
    blocking = [r for r in reasons if r not in remade and not r.startswith(("test-", "review-missing", "review-failed", "rule-", "guard-"))]
    if blocking or "behind" not in reasons:
        return deny(*(blocking or ["not-behind"]), **facts)
    if ONTO:
        return deny("target-merge-unpinned", **facts)  # gate says so too; this is the write it protects
    if a.dry_run:
        return emit({"would_update": a.pr, **facts})
    with locked(repo):
        require_lease(repo, a.token)
        gh("api", "-X", "PUT", f"repos/{repo.name}/pulls/{a.pr}/update-branch", "-f", f"expected_head_sha={facts['head']}")
        append(repo, "update", pr=a.pr, head=facts["head"])
    # GitHub moves the head a moment later. Without it the caller reads the PR again, often too early.
    head = None
    for _ in range(1 if os.environ.get("AFG_NO_WAIT") else 15):
        try:
            head = pr_view(repo, a.pr)["headRefOid"]
        except (Failure, KeyError, TypeError):
            # The update is made and recorded. Not seeing its head does not undo that.
            break
        if head != facts["head"]:
            break
        head = None
        if not os.environ.get("AFG_NO_WAIT"):
            time.sleep(1)
    return emit({"updated": a.pr, "was": facts["head"], **({"head": head} if head else {})})


def merge_method(repo, policy):
    if policy["autonomous_merge_method"]:
        return "--" + policy["autonomous_merge_method"]
    d = gh_json("api", f"repos/{repo.name}")
    for flag, key in (("--squash", "allow_squash_merge"), ("--rebase", "allow_rebase_merge"), ("--merge", "allow_merge_commit")):
        if d.get(key):
            return flag
    raise Failure("no readable merge method")


def cmd_land(a, repo):
    policy = load_policy(repo)
    reasons, facts = gate(repo, policy, ledger(repo), a.pr)
    if facts.get("head") and facts["head"] != a.head:
        reasons.append("head-moved")
    if reasons:
        return deny(*reasons, **facts)
    if ONTO:
        return deny("target-merge-unpinned", **facts)  # gate says so too; this is the write it protects
    if a.dry_run:
        return emit({"would_merge": a.pr, **facts})
    method = merge_method(repo, policy)
    with locked(repo):
        require_lease(repo, a.token)
        if repo.tip(fresh=True) != facts["base"]:
            return deny("base-moved", **facts)
        append(repo, "land-intent", pr=a.pr, motion=facts["motion"], head=a.head, base=facts["base"])
        gh("pr", "merge", str(a.pr), "-R", repo.name, method, "--match-head-commit", a.head)
        settle(repo, ledger(repo))
        done = [r for r in ledger(repo) if r["event"] == "land" and r.get("pr") == a.pr and r["head"] == a.head]
    if not done:
        return deny("not-confirmed-merged", **facts)
    return emit({"landed": a.pr, "merge_sha": done[-1]["merge_sha"]})


def shape_reason(policy, base, head):
    """Why these commits cannot be fast-forwarded onto the tip as one, or None."""
    if git("merge-base", "--is-ancestor", base, head, check=False).returncode != 0 or head == base:
        return "not-fast-forward"
    if policy["autonomous_merge_method"] == "merge":
        # One commit, joined by a merge that adds nothing of its own.
        parents = git("log", "-1", "--format=%P", head).stdout.split()
        if len(parents) != 2 or parents[0] != base or git("log", "-1", "--format=%P", parents[1]).stdout.split() != [base] \
                or git("rev-parse", f"{head}^{{tree}}").stdout != git("rev-parse", f"{parents[1]}^{{tree}}").stdout:
            return "not-one-merged-commit"
    elif git("rev-list", "--count", f"{base}..{head}").stdout.strip() != "1":
        return "not-one-commit"
    return None


def direct_gate(a, repo, policy, rows):
    """(everything that refuses this commit, facts about it)"""
    if not policy["active"]:
        return [policy["reason"]], {}
    subject, head, why = subject_of(argparse.Namespace(pr=None, sha=a.sha), repo, policy, rows)
    if why:
        return why, {}
    job, base, reasons = job_of(rows, a.job), repo.tip(), []
    if policy["autonomous_landing"] != "direct":
        reasons.append("direct-off")
    if not job:
        return [*reasons, "job-missing"], {}
    if not any(r["event"] == "adopt" and r["job"] == a.job and r.get("sha") == head for r in rows):
        reasons.append("job-mismatch")
    if job_landed(rows, a.job):
        reasons.append("job-already-used")
    if {r["job"] for r in rows if r["event"] == "adopt" and r.get("sha") == head} != {a.job}:
        reasons.append("commit-already-used")
    if not job.get("origin_trusted") or not origin_trusted(repo, policy, job["origin"]):
        reasons.append("origin-not-trusted")
    if level_for(policy, job["motion"], repo.login, landed_count(repo, rows, job["motion"])) != "merge":
        reasons.append("level-below-merge")
    elif policy["autonomous_profile"] is None:
        reasons += preference.merge_reasons(sys.modules[__name__], repo, policy)
    branch = gh_json("api", f"repos/{repo.name}/branches/{repo.default}")
    if branch.get("protected") is not False or rules_on_default(repo) != []:
        reasons.append("default-branch-protected")
    shape = shape_reason(policy, base, head)
    if shape:
        reasons.append(shape)
    facts = diff_facts(repo, base, head, policy)
    stopped = stops(policy, facts, True)
    if stopped:
        reasons.append("hard-limit")
    if facts["major"]:
        reasons.append("major-update")
    if policy["autonomous_ci"] in ("required", "if-running"):
        state = checks_at(repo, base)[0]
        if state not in ("green", "not-run") and not (state == "red" and job["motion"] == "main-red" and job.get("red_tip") == base):
            # An unpublished repair has no hosted checks; its test on this tip stands for them.
            reasons.append("main-not-green")
    # With CI ignored the checks here are the gate: the test receipt is for this commit on this tip, which is what the default
    # branch becomes. So a red main neither blocks a tested commit nor excuses an untested one.
    reasons += receipt_reasons(policy, rows, subject, head, base, () if stopped else guards_of(facts), kinds_of(policy, job, job["motion"]))
    if policy.get("saved") and preference.brought(sys.modules[__name__], base, head):
        reasons.append("not-the-projects")
    said, promised = contract_says(policy, job, job["motion"], repo.login, True)
    reasons += said
    return reasons, {"job": job, "head": head, "base": base, "hard_limits": stopped, "guards": guards_of(facts), **({"promised": promised} if promised else {})}


def cmd_direct(a, repo):
    """Fast-forward the default branch to one tested, reviewed commit of its own."""
    reasons, facts = direct_gate(a, repo, load_policy(repo), ledger(repo))
    if reasons:
        return deny(*reasons, **{k: v for k, v in facts.items() if k in ("hard_limits", "guards", "promised")})
    job, head, base = facts["job"], facts["head"], facts["base"]
    if a.dry_run:
        return emit({"would_push": head, "base": base})
    with locked(repo):
        require_lease(repo, a.token)
        if repo.tip(fresh=True) != base:
            return deny("base-moved")
        append(repo, "land-intent", sha=head, motion=job["motion"], head=head, base=base)
        git("-c", "core.hooksPath=/dev/null", "push", "--quiet", "--no-follow-tags", "--recurse-submodules=no", "origin", f"{head}:refs/heads/{repo.default}")
        settle(repo, ledger(repo))
        if not any(r["event"] == "land" and r.get("merge_sha") == head for r in ledger(repo)):
            return deny("not-confirmed-landed")
    return emit({"landed": head})


def evidence_reasons(repo, item, how, ref):
    kind, _, value = ref.partition(":")
    if how in ("fixed", "replaced") and kind == "commit" and SHA.match(value):
        known = git("cat-file", "-e", f"{value}^{{commit}}", check=False).returncode == 0
        # Closing says the default branch has it, wherever work lands.
        if known and git("merge-base", "--is-ancestor", value, repo.policy_tip(), check=False).returncode == 0:
            return []
    elif how in ("fixed", "replaced") and kind == "pr" and value.isdigit() and int(value) != item["number"]:
        pr = gh_json("pr", "view", value, "-R", repo.name, "--json", "state,baseRefName")
        if pr["state"] == "MERGED" and pr["baseRefName"] == repo.default:
            return []
    elif how == "duplicate" and kind == "issue" and value.isdigit() and int(value) < item["number"]:
        other = gh_json("api", f"repos/{repo.name}/issues/{value}")
        if other.get("state_reason") not in ("duplicate", "not_planned") and "pull_request" not in other:
            return []
    return ["evidence-unproven"]


def cmd_close(a, repo):
    policy, rows = load_policy(repo), ledger(repo)
    if not policy["active"]:
        return deny(policy["reason"])
    item = gh_json("api", f"repos/{repo.name}/issues/{a.number}")
    reasons = []
    own = policy.get("saved") and a.kind == "pr" and adopted(rows, a.number) and canonical(item.get("user") or {}) == repo.login
    if policy.get("saved") and not own and not preference.may_close(sys.modules[__name__], repo, policy, rows):
        reasons.append("not-yours")
    # A saved answer never lowers what the file says of closing, and without a file AFG may always take back its own.
    level = level_for({**policy, "saved": None}, "backlog", canonical(item.get("user") or {}), landed_count(repo, rows, "backlog")) \
        if policy["autonomous_profile"] else None
    if level and LEVELS.index(level) < LEVELS.index("babysit"):
        reasons.append(f"level-{level}")
    if item.get("state") != "open":
        reasons.append("not-open")
    is_pr = "pull_request" in item
    if is_pr != (a.kind == "pr"):
        reasons.append("wrong-kind")
    if len(a.comment.strip()) < 20:
        reasons.append("comment-missing")
    reasons += evidence_reasons(repo, item, getattr(a, "as"), a.evidence)
    if reasons:
        return deny(*reasons)
    if a.dry_run:
        return emit({"would_close": f"{a.kind}:{a.number}", "evidence": a.evidence})
    with locked(repo):
        require_lease(repo, a.token)
        gh(a.kind, "close", str(a.number), "-R", repo.name)
        if gh_json("api", f"repos/{repo.name}/issues/{a.number}").get("state") != "closed":
            return deny("not-confirmed-closed")
        gh(a.kind, "comment", str(a.number), "-R", repo.name, "--body", f"{a.comment.strip()}\n\nEvidence: {a.evidence}")
        append(repo, "close", item=f"{a.kind}:{a.number}", how=getattr(a, "as"), evidence=a.evidence)
    return emit({"closed": f"{a.kind}:{a.number}"})


# What a run supplies itself, by testing, reviewing, judging, fixing, updating or waiting. Only its own PR is its to fix.
RUN_FIXES = re.compile(r"-failed$|^(not-mergeable|checks-red|merge-state-dirty)$")
RUN_SUPPLIES = re.compile(r"^((test|review|guard)-(missing|failed)|rule-unjudged|behind|not-mergeable|main-not-green|checks-(red|unknown)|merge-state-(unknown|unstable|dirty))$")


def cmd_park(a, repo):
    if not a.tried.strip():
        return deny("nothing-tried")
    if a.instruction is not None and len(a.instruction.strip()) < 20:
        return deny("instruction-missing")
    kind, _, number = a.item.partition(":")
    if kind not in ITEM_KINDS:
        return deny("item-invalid")
    updated = snapshot = None
    if kind in ("pr", "issue"):
        issue = gh_json("api", f"repos/{repo.name}/issues/{number}")
        updated = issue["updated_at"]
    if updated is not None and a.updated != updated:
        return deny("item-moved", updated=updated)
    if updated is not None:
        try:
            snapshot = snapshot_of(repo, kind, number, issue)
        except UNREADABLE:
            # Parking is the safe direction; `since` says what it can without a snapshot.
            snapshot = None
    began = wait_began(repo, ledger(repo), a.item) if a.until is not None else None
    facts = until_facts(repo, a, kind, number, began) if began else []
    if facts is None:
        return deny("until-invalid", waits_since=began)
    promised = None
    if a.needs == "authority" and kind == "commit":
        policy, rows = load_policy(repo), ledger(repo)
        named = job_for_subject(argparse.Namespace(pr=None, sha=number), rows)
        if policy["active"] and named:
            promised = contract_says(policy, named, named["motion"], repo.login, preference.on_the_team(sys.modules[__name__], repo))[1]
    if a.needs == "authority" and kind == "pr":
        try:
            refused, facts = gate(repo, load_policy(repo), ledger(repo), int(number))
            promised = facts.get("promised")
            if facts.get("trust") != "own" and any(RUN_FIXES.search(r) for r in refused):
                refused = None
        except (Failure, OSError, KeyError, TypeError, ValueError, AttributeError):
            # A gate that cannot be read shows nothing about who must decide.
            refused = None
        # An instruction can require a person independently of the gate's review promise.
        if not a.instruction and refused is not None and all(RUN_SUPPLIES.match(r) for r in refused):
            return deny("nothing-refuses", gate=refused)
    # Read under the same settings as observe, or the two name one main differently.
    load_policy(repo)
    state, _, _ = checks_at(repo, repo.tip())
    with locked(repo):
        require_lease(repo, a.token)
        if a.until and owner_question(ledger(repo), a.item):
            return deny("owner-decides")
        # What waits is never waited for, so no two can wait for each other.
        if a.until and parked(ledger(repo)).get(a.until, {}).get("until"):
            return deny("until-waits")
        # An answer ends what was promised before it.
        before = next((r for r in reversed(ledger(repo)) if r["event"] == "answer" and r["item"] == a.item or r["event"] == "park" and r["item"] == a.item and r.get("due")), None)
        due = promised and {"due": (before or {}).get("due") or iso(now() + timedelta(days=promised["days"])), "promised": promised}
        append(repo, "park", item=a.item, updated=updated, main=state, tip=repo.tip(), why=a.why, **(due or {}), recommend=a.recommend,
               needs=a.needs, tried=a.tried, instruction=a.instruction, **({"until": a.until, "since": began, "facts": facts} if a.until else {}),
               **({"snapshot": snapshot} if snapshot else {}))
    return emit({"parked": a.item})


def talk_since(repo, kind, number, at):
    """Who wrote on the item after it was parked: counts, authors and links, never what they wrote."""
    lists = [("comments", "issues", "comments")] + ([("reviews", "pulls", "reviews"), ("review_comments", "pulls", "comments")] if kind == "pr" else [])
    out = {}
    for name, where, what in lists:
        new = [c for c in gh_list(repo.name, where, number, what)
               if (c.get("submitted_at") or c.get("created_at")) and parse_iso(c.get("submitted_at") or c["created_at"]) > parse_iso(at)]
        out[name] = {"count": len(new), "authors": sorted({canonical(c.get("user") or {}) for c in new}),
                     "links": [c["html_url"] for c in new if c.get("html_url")]}
    return out


def head_since(repo, number, was, now_head):
    if was == now_head:
        return {"moved": False}
    commits = gh_list(repo.name, "pulls", number, "commits")
    shas = [c.get("sha") for c in commits]
    if was not in shas:
        # GitHub lists at most 250 commits of a PR, so beyond that a missing head proves nothing.
        return {"moved": True, "was": was, "now": now_head, "rewritten": True if len(commits) < 250 else "unknown"}
    new = commits[shas.index(was) + 1:]
    return {"moved": True, "was": was, "now": now_head, "rewritten": False,
            "new_commits": [{"sha": c["sha"], "author": canonical(c.get("author") or {})} for c in new]}


def cmd_since(a, repo):
    """What changed about a parked item since it was parked, for the person about to decide it. Reads only."""
    rows = ledger(repo)
    p = parked(rows).get(a.item)
    if not p:
        return deny("not-parked")
    kind, _, number = a.item.partition(":")
    snap = p.get("snapshot")
    out = {"item": a.item, "parked": {k: p.get(k) for k in ("at", "needs", "why", "recommend")}, "snapshot": "taken" if snap else "none"}
    if kind in ("pr", "issue"):
        issue = gh_json("api", f"repos/{repo.name}/issues/{number}")
        out["updated"] = {"was": p.get("updated"), "now": issue["updated_at"]}
        if snap:
            if kind == "pr":
                pr = wait_facts(repo, number)[0]
                out["head"] = head_since(repo, number, snap["head"], pr["headRefOid"])
                was_checks, now_checks = snap.get("checks") or {}, check_states(pr)
                out["checks"] = [{"check": n, "was": was_checks.get(n), "now": now_checks.get(n)}
                                 for n in sorted(set(was_checks) | set(now_checks)) if was_checks.get(n) != now_checks.get(n)]
                fields = {"state": pr["state"], "mergeable": pr.get("mergeable"), "review": pr.get("reviewDecision"), "comments": issue.get("comments")}
            else:
                fields = {"state": issue.get("state"), "comments": issue.get("comments")}
            out["transitions"] = {k: {"was": snap.get(k), "now": v} for k, v in fields.items() if snap.get(k) != v}
        out["talk"] = talk_since(repo, kind, number, p["at"])
    # Read under the same settings as park, or the two name one main differently.
    load_policy(repo)
    tip = repo.tip()
    out["main"] = {"tip": {"was": p.get("tip"), "now": tip}, "state": {"was": p.get("main"), "now": checks_at(repo, tip)[0]}}
    at = next(n for n, r in enumerate(rows) if r is p)
    out["landed"] = [{"at": r["at"], "pr": r.get("pr"), "sha": (r.get("merge_sha") or r.get("sha") or "")[:DIGEST_HASH], "motion": r.get("motion")}
                     for r in rows[at + 1:] if r["event"] == "land"]
    if kind == "commit":
        out["behind"] = {0: False, 1: True}.get(git("merge-base", "--is-ancestor", tip, number, check=False).returncode)
    out["changed"] = any([
        "updated" in out and out["updated"]["was"] != out["updated"]["now"],
        out.get("head", {}).get("moved"), out.get("checks"), out.get("transitions"),
        any(t["count"] for t in out.get("talk", {}).values()),
        any(v["was"] != v["now"] for v in out["main"].values()), out["landed"], out.get("behind"),
    ])
    return emit(out)


def cmd_drop(a, repo):
    """Clear an idea a run parked for itself once a recorded landing finished it. The owner's questions stay."""
    if not a.item.startswith("idea:"):
        return deny("item-invalid")
    with locked(repo):
        require_lease(repo, a.token)
        rows = ledger(repo)
        if a.item not in parked(rows):
            return deny("not-parked")
        parks = [(n, r) for n, r in enumerate(rows) if r["event"] == "park" and r["item"] == a.item]
        if was_owners(rows, a.item):
            return deny("owner-decides")
        # Parked after a landing means that landing did not finish it.
        # A digest prints the first characters of a hash; only those of a single recorded landing name one.
        named = {h for r in rows if r["event"] == "land" for h in (r.get("sha"), r.get("merge_sha"))
                 if h and (h == a.landed or len(a.landed) >= DIGEST_HASH and h.startswith(a.landed))}
        landed = named.pop() if len(named) == 1 else None
        if not landed or not any(r["event"] == "land" and landed in (r.get("sha"), r.get("merge_sha")) and n > parks[-1][0]
                                 for n, r in enumerate(rows)) \
                or git("merge-base", "--is-ancestor", landed, repo.tip(), check=False).returncode != 0:
            return deny("landing-unrecorded")
        append(repo, "drop", item=a.item, landed=landed, why=a.why)
    return emit({"dropped": a.item})


def decisions(rows):
    """Answers that still apply. A retired or replaced one stops applying."""
    gone = {r["id"] for r in rows if r["event"] == "retire"}
    gone |= {r["replaces"] for r in rows if r["event"] == "answer" and r.get("replaces")}
    return [r for r in rows if r["event"] == "answer" and r["id"] not in gone]


def cmd_answer(a, repo):
    """Record what a person decided. Nothing that allows or denies a landing reads this."""
    if a.reason_from != "none" and not (a.reason or "").strip():
        return deny("reason-missing")
    with locked(repo):
        rows = ledger(repo)
        if a.replaces and a.replaces not in [r["id"] for r in decisions(rows)]:
            return deny("decision-unknown")
        key = secrets.token_hex(4)
        append(repo, "answer", id=key, item=a.item, situation=a.situation, options=a.option, choice=a.choice,
               reason=a.reason if a.reason_from != "none" else None, reason_from=a.reason_from,
               scope=a.scope, replaces=a.replaces)
    return emit({"id": key, "item": a.item})


def cmd_retire(a, repo):
    with locked(repo):
        if a.id not in [r["id"] for r in decisions(ledger(repo))]:
            return deny("decision-unknown")
        append(repo, "retire", id=a.id, why=a.why)
    return emit({"retired": a.id})


def cmd_decisions(a, repo):
    # A one-time answer settled its own item and is not a precedent.
    return emit({"decisions": [r for r in decisions(ledger(repo)) if r["scope"] == "future"]})


def cmd_digest(a, repo):
    cutoff = now() - timedelta(hours=a.hours)
    history = ledger(repo)
    rows = [r for r in history if parse_iso(r["at"]) > cutoff]
    lands = counted_landings(history, rows)

    def brief(r, *names):
        return {k: r[k] for k in names if k in r}

    def of(*kinds):
        return [r for r in rows if r["event"] in kinds]

    def clip(v):
        return v[:DIGEST_TEXT] + "..." if isinstance(v, str) and len(v) > DIGEST_TEXT else [clip(x) for x in v] if isinstance(v, list) else v

    out = {k: of(k) for k in ("rejected", "close", "update", "answer", "drop")}
    seen = trail(history)
    out["chose"] = [{k: v for k, v in r.items() if v is not None and k != "event"}
                    for r in seen["live"] + (seen["replaced"] if a.full else []) if parse_iso(r["at"]) > cutoff]
    # A few facts each, because every landing is printed, with the start of the hash, which `drop --landed` takes.
    out["land"] = lands if a.full else [{**brief(r, "pr", "motion", "by"), "merge_sha": (r.get("merge_sha") or r.get("sha") or "")[:DIGEST_HASH]} for r in lands]
    # Ledgers from before the hash hold a run's token, which lets whoever reads it act as that run.
    out["run"] = [brief(r, "at", "reclaimed", "under_allowance") for r in of("run")]
    out["job"] = [brief(r, "at", "job", "motion", "what", "origin") for r in of("job")]
    current_parks = park_lookup(history)
    out["decided"] = [{**brief(r, "at", "job", "motion", "what", "origin", "decision"), **outcome_of(history, r["job"], current_parks)} for r in of("job") if r.get("decision")]
    skills = {r["job"]: r["via"] for r in of("adopt") if r.get("via")}
    # What the owner must decide or be told is never left out or cut.
    left_out, told = {}, ("land", "close", "rejected", "answer", "drop", "decided")
    if not a.full:
        left_out = {k: len(v) - DIGEST_RECENT for k, v in {**out, "skills": skills}.items() if k not in told and len(v) > DIGEST_RECENT}
        out = {k: v if k in told else [{n: clip(x) for n, x in r.items()} for r in v[-DIGEST_RECENT:]] for k, v in out.items()}
        skills = dict(list(skills.items())[-DIGEST_RECENT:])
    # Adopted work no audit covers: the latest few here, as with the other kinds; the board names more.
    waits = seen["unchecked_jobs"]
    if not a.full:
        if len(waits) > DIGEST_RECENT:
            left_out["unchecked_jobs"] = len(waits) - DIGEST_RECENT
        waits = [{"job": j["job"], "head": j["head"][:DIGEST_HASH]} for j in waits[-DIGEST_RECENT:]]
    return emit({"since": iso(cutoff), **out, "left_out": left_out, "skills": skills,
                 # Guards changed without a person, told afterward.
                 "guards": [r for r in rows if r["event"] == "receipt" and r.get("kind") == "guard" and r["ok"]],
                 # The window never narrows what no audit covered, what was corrected, or the last audit. A reader's flags are whole.
                 "trail": {**{k: seen[k] for k in ("unchecked", "corrected", "audit")}, "unchecked_jobs": waits,
                           "flags": [f for f in seen["flags"] if parse_iso(f["at"]) > cutoff]},
                 "prepared": upstream.waiting(sys.modules[__name__], repo, ledger(repo)) if repo.upstream and "problem" not in repo.upstream else [],
                 "parked": [brief(r, "at", "item", "needs", "why", "recommend")
                            for r in sorted(current_parks().values(), key=lambda r: r["at"]) if parse_iso(r["at"]) > cutoff]})


# --- the trail: what a run chose, what the script could check, what a reader flagged ---

def trail(rows):
    """The state of the trail, for the digest and the board alike, so the two cannot disagree about one ledger.

    Lenient about rows: the board hands over ledgers that this script did not validate.
    """
    cutoff = now() - timedelta(days=TRAIL_DAYS)

    def recent(r):
        try:
            return parse_iso(r["at"]) > cutoff
        except (KeyError, TypeError, ValueError, AttributeError):
            return False

    chose = [r for r in rows if r.get("event") == "chose" and r.get("id")]
    audits = [r for r in rows if r.get("event") == "audit" and r.get("id")]
    replaced = {r["replaces"] for r in chose if r.get("replaces")}
    found = {c["id"]: c.get("found") for a in audits for c in a.get("choices") or [] if isinstance(c, dict) and c.get("id")}
    heads = {(j.get("job"), j.get("head")) for a in audits for j in a.get("jobs") or [] if isinstance(j, dict)}
    live = [{**r, "found": found.get(r["id"])} for r in chose if r["id"] not in replaced]
    last = {}
    for r in rows:
        if r.get("event") == "adopt" and r.get("job") and r.get("head"):
            last[r["job"]] = r
    return {
        "live": live,
        "choices": sum(recent(r) for r in live),
        "replaced": [r for r in chose if r["id"] in replaced],
        # One bound for every reader: a choice or an adopted head older than this is neither checked nor called unchecked.
        "unchecked": [r["id"] for r in live if recent(r) and r["found"] in (None, "unchecked")],
        "unchecked_jobs": [{"job": j, "head": r["head"]} for j, r in last.items() if recent(r) and (j, r["head"]) not in heads],
        "corrected": [{"id": r["id"], "what": r.get("what"), "replaces": r["replaces"]}
                      for r in live if recent(r) and found.get(r.get("replaces")) == "missing"],
        "audit": ({k: audits[-1].get(k) for k in ("id", "at", "result")} if audits else None),
        "flags": [{k: r.get(k) for k in ("at", "audit", "reviewer", "read", "why", "flags")}
                  for r in rows if r.get("event") == "flags" and recent(r)],
    }


def clean(text):
    return without_token(text) if isinstance(text, str) else text


def cmd_chose(a, repo):
    """Record a choice the ledger would otherwise miss: a fork taken, an approach dropped, a step skipped."""
    if a.evidence and not EVIDENCE.match(a.evidence):
        return deny("evidence-invalid")
    # An item names something, so one holding what looks like a token is refused instead of rewritten.
    if a.item and (a.item.partition(":")[0] not in ITEM_KINDS or without_token(a.item) != a.item):
        return deny("item-invalid")
    with locked(repo):
        require_lease(repo, a.token)
        rows = ledger(repo)
        about = {"job": a.job, "item": a.item}
        if a.replaces:
            # History is never edited: the earlier row stays, and this one stands in its place for the same work.
            old = next((r for r in trail(rows)["live"] if r["id"] == a.replaces), None)
            if not old:
                return deny("choice-unknown")
            kept = {k: old.get(k) for k in about}
            if any(about.values()) and about != kept:
                return deny("choice-moved")
            about = kept
        elif a.job and not job_of(rows, a.job):
            return deny("job-missing")
        key = secrets.token_hex(4)
        append(repo, "chose", id=key, what=clean(a.what), why=clean(a.why), evidence=a.evidence, result=clean(a.result),
               by=a.by, replaces=a.replaces, **about)
    return emit({"id": key})


def github_has(path):
    """(whether GitHub has it, what it answered). None when it could not say, which is not a no."""
    try:
        p = run(["gh", "api", path])
    except Failure:
        return None, {}
    if p.returncode != 0:
        return (False if re.search(r"HTTP (404|410|422)|No commit found", p.stdout + p.stderr) else None), {}
    try:
        data = json.loads(p.stdout)
    except ValueError:
        return None, {}
    return True, data if isinstance(data, dict) else {}


def evidence_found(repo, ref):
    """Whether what a choice points at exists. That it supports the choice is for a reader to say."""
    if not ref:
        return {"found": "none"}
    kind, _, value = ref.partition(":")
    try:
        if kind == "commit" and git("cat-file", "-e", f"{value}^{{commit}}", check=False).returncode == 0:
            return {"found": "exists", "where": "local"}
        name = repo.name
    except UNREADABLE:
        # Git or GitHub not answering at all is this choice unread, never the audit refused.
        return {"found": "unchecked"}
    has, data = github_has(f"repos/{name}/{'commits' if kind == 'commit' else 'pulls' if kind == 'pr' else 'issues'}/{value}")
    if has is None:
        return {"found": "unchecked"}
    if not has:
        return {"found": "missing"}
    state = "merged" if data.get("merged") else data.get("state")
    return {"found": "exists", **({"state": state} if kind != "commit" and state else {})}


def park_matches_head(item, head, park):
    if item.startswith("commit:"):
        return item == f"commit:{head}"
    if item.startswith("pr:"):
        snap = park.get("snapshot")
        return isinstance(snap, dict) and snap.get("head") == head
    return False


def park_report(rows, item, head, current_parks):
    """Minimal park evidence for an adopted head, when a current matching park row stands."""
    park = current_parks().get(item)
    if not park:
        return None
    if park.get("needs") == "later":
        owner = owner_question(rows, item)
        if owner and owner.get("needs") in PARK_NEEDS and park_matches_head(item, head, owner):
            park = owner
    if not park_matches_head(item, head, park):
        return None
    needs = park.get("needs")
    return {"needs": needs} if needs in PARK_NEEDS else None


def job_report(repo, rows, job_id, head, token=None, current_parks=None):
    """What the ledger holds for an adopted head. The skills are the run's word; the receipts are the script's."""
    adopts = [r for r in rows if r["event"] == "adopt" and r["job"] == job_id]
    latest = adopts[-1]
    subject = f"pr:{latest['pr']}" if latest.get("pr") else f"direct:{latest['sha']}"
    park_item = f"pr:{latest['pr']}" if latest.get("pr") else f"commit:{latest['sha']}"
    job = job_of(rows, job_id) or {}

    def receipt_of(kind):
        # On whatever base it was made: a base that has since moved does not unmake a check of this head.
        r = next((r for r in reversed(rows) if r["event"] == "receipt" and r.get("kind") == kind and r.get("subject") == subject
                  and r.get("head") == head), None)
        if not r and kind == "review":
            try:
                r = audit_carried_review(repo, rows, subject, head, latest)
            except UNREADABLE:
                r = None
            return {"base": r["base"], "carried_from": r["head"]} if r else None
        if not r:
            return None
        if r.get("ok"):
            return {"base": r["base"]}
        failed = {"base": r["base"], "ok": False}
        raw_id = str(r["run_id"]) if r.get("run_id") is not None else ""
        if raw_id and raw_id != "None" and not (token and token.lower() in raw_id.lower()):
            failed["run_id"] = clean(raw_id)
        return failed

    parked_info = park_report(rows, park_item, head, current_parks or park_lookup(rows))
    out = {"job": job_id, "head": head, "subject": subject, "motion": job.get("motion"), "what": job.get("what"),
           "named_by_run": sorted({v for r in adopts for v in r.get("via") or []}),
           "choices": sum(1 for r in rows if r["event"] == "chose" and r.get("job") == job_id),
           **({"parked": parked_info} if parked_info else {})}
    if repo.upstream:
        verdict = next((r for r in reversed(rows) if r["event"] == "upstream-verdict" and r["job"] == job_id and r["sha"] == head), None)
        return {**out, "reproduce": receipt_of("reproduce"), "verdict": {"ok": verdict["ok"], "no": verdict["no"]} if verdict else None}
    return {**out, "test": receipt_of("test"), "review": receipt_of("review")}


def audit_carried_review(repo, rows, subject, head, adoption):
    """Use the adopted branch, and replay a script landing only with evidence available at its gate."""
    key = "pr" if adoption.get("pr") else "sha"
    onto = adoption.get("onto")
    intent = None
    for i, row in enumerate(rows):
        if row.get(key) != adoption[key] or row.get("head") != head or row.get("onto") != onto:
            continue
        if row["event"] == "land-intent":
            intent = i
        elif row["event"] == "land":
            if row.get("by") != "script" or intent is None:
                return None
            base = rows[intent].get("base")
            if not base or not SHA.fullmatch(base):
                return None
            return carried_review_on(rows[:intent], subject, head, base, onto)
    base = branch_tip(repo, onto, {})
    return carried_review_on(rows, subject, head, base, onto) if base else None


def cmd_audit(a, repo):
    """Check what can be checked about the choices and adopted work no earlier audit covered. It reports; it never refuses."""
    rows = ledger(repo)
    t = trail(rows)
    # Read before the lock, and one at a time: what cannot be read is unchecked for that choice alone.
    choices = [{**r, **evidence_found(repo, r.get("evidence"))} for r in t["live"] if r["id"] in t["unchecked"]]
    current_parks = park_lookup(rows)
    jobs = [job_report(repo, rows, j["job"], j["head"], token=a.token, current_parks=current_parks) for j in t["unchecked_jobs"]]
    done = {r["job"] for r in rows if r["event"] in ("adopt", "job-end")}
    cutoff = now() - timedelta(days=TRAIL_DAYS)
    going = [{"job": r["job"], "what": r.get("what")} for r in rows
             if r["event"] == "job" and r["job"] not in done and parse_iso(r["at"]) > cutoff]
    with locked(repo):
        require_lease(repo, a.token)
        if not choices and not jobs:
            return emit({"result": "nothing-new", "still_going": going})
        states = {c["found"] for c in choices}
        result = "missing" if "missing" in states else "unchecked" if "unchecked" in states else "clean"
        key = secrets.token_hex(4)
        append(repo, "audit", id=key, result=result, jobs=jobs,
               choices=[{k: c[k] for k in ("id", "found", "where", "state") if k in c} for c in choices])
    return emit({"audit": key, "result": result, "choices": choices, "jobs": jobs, "still_going": going})


def cmd_flags(a, repo):
    """What a reader that did not do the work says the owner should look at, or that no such reader ran."""
    d = None
    if a.none:
        if not (a.why or "").strip():
            return deny("why-missing")
    else:
        require_token(a.token)
        d = upstream.stdin_json(sys.modules[__name__])
        flags = (d or {}).get("flags")

        def said(v):
            return isinstance(v, str) and v.strip() and len(v) <= FLAG_TEXT

        if d is None or not said(d.get("reviewer")) or not isinstance(d.get("audit"), str) or not isinstance(flags, list) \
                or len(flags) > FLAG_MAX or not all(isinstance(f, dict) and said(f.get("about")) and said(f.get("why")) for f in flags):
            return deny("flags-unreadable")
    with locked(repo):
        require_lease(repo, a.token)
        audits = [r["id"] for r in ledger(repo) if r["event"] == "audit"]
        if d is None:
            append(repo, "flags", audit=audits[-1] if audits else None, read=False, why=clean(a.why))
            return emit({"read": False})
        if d["audit"] not in audits:
            return deny("audit-unknown")
        # Who read it, and that it read apart from the run, is the run's word.
        append(repo, "flags", audit=d["audit"], read=True, reviewer=clean(d["reviewer"]),
               flags=[{"about": clean(f["about"]), "why": clean(f["why"])} for f in flags])
    return emit({"read": True, "flags": len(flags)})


def open_repo(a):
    """(the repository with nothing read yet, why this command may not run in it)"""
    repo, why = Repo(), []
    repo.beginning = a.cmd == "begin"
    if upstream.wanted(sys.modules[__name__], repo):
        gh.read_only = True
        os.environ["GH_HOST"] = "github.com"
        why = upstream.refuse(a)
    elif m := repo.origin():
        # A call that names only owner/name goes to gh's default host, which must be origin's: with gh signed in
        # to two hosts, the same name on the other one is another repository. gh takes a *.github.com host in a
        # repository argument as github.com, but not in GH_HOST.
        host = m[1].lower()
        os.environ["GH_HOST"] = "github.com" if host.endswith(".github.com") else host
    return repo, why


def without_token(text):
    """The text with nothing shaped like a run's token in it."""
    # A longer run can hold the token with other text beside it. A whole commit hash is not one.
    return re.sub(r"(?i)(?<![0-9a-f])(?![0-9a-f]{40}(?![0-9a-f]))[0-9a-f]{%d,}" % TOKEN_HEX, "<token>", text)


class Parser(argparse.ArgumentParser):
    """Subcommands inherit it."""

    def error(self, message):
        super().error(without_token(message))


def main():
    ap = Parser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    def add(name, fn, token=True, dry=False):
        p = sub.add_parser(name)
        p.set_defaults(fn=fn, dry_run=False, token=None)
        if token:
            p.add_argument("--token")
        if dry:
            p.add_argument("--dry-run", action="store_true")
        return p

    def subject(p):
        g = p.add_mutually_exclusive_group(required=True)
        g.add_argument("--pr", type=int)
        g.add_argument("--sha")

    add("policy", cmd_policy, token=False)
    p = add("begin", cmd_begin, token=False, dry=True)
    p.add_argument("--anyway", action="store_true", help="a person is here: run although one answer blocks every landing")
    p.add_argument("--answer", choices=preference.ANSWERS, help="for this run only: the answer a person gave that could not be saved")
    preference.target(p)
    preference.add_commands(sys.modules[__name__], add)
    add("end", cmd_end)
    add("clean", cmd_clean, dry=True)
    add("heartbeat", cmd_heartbeat)
    add("observe", cmd_observe, token=False)
    p = add("job", cmd_job)
    p.add_argument("--motion", required=True, choices=MOTIONS + ["tend"])
    p.add_argument("--origin")
    p.add_argument("--kind", help="the kind of work the contract lists; required where compound.yaml holds a welcome: block")
    p.add_argument("--what", required=True)
    p.add_argument("--decision", help=f"what the result changes, as one sentence: \"{DECISION_FORM}\"; required for climb and create")
    p.add_argument("--opens-pr", action="store_true")
    p.add_argument("--wait", type=int, default=0, help="seconds to wait for a place, up to two hours; any other denial answers at once")
    p.add_argument("--gap", help="the open gap this job takes, where its kind fits a map (references/map.md)")
    p = add("looked", cmd_looked)
    p.add_argument("--tip", required=True, help="the full tip from observe that was inspected")
    p.add_argument("--motion", required=True, choices=MOTIONS)
    p.add_argument("--what", required=True, help="what was read")
    p = add("adopt", cmd_adopt)
    p.add_argument("--job", required=True)
    subject(p)
    p.add_argument("--head", help="the PR head the worker reported; required with --pr")
    p.add_argument("--via", action="append", default=[], help="each skill the work went through, from the session that ran it")
    p = add("job-end", cmd_job_end)
    p.add_argument("--job", required=True)
    p.add_argument("--why", required=True)
    add("worker", cmd_worker).add_argument("--what", required=True)
    add("worker-end", cmd_worker_end).add_argument("--worker", required=True)
    p = add("test", cmd_test, dry=True)
    subject(p)
    p.add_argument("--timeout", type=int, default=3600)
    add("room", cmd_room).add_argument("--timeout", type=int, default=3600)
    p = add("turn", cmd_turn, token=False)
    p.add_argument("--run", required=True)
    p.add_argument("--alone", action="store_true", help="for a measurement: no other check runs beside it")
    p.add_argument("--timeout", type=int, default=1200)
    p = add("check", cmd_check)
    p.add_argument("--run", action="append", default=[])
    p.add_argument("--saved", action="store_true", help="run every saved check on the tip and record it; takes the token")
    p.add_argument("--timeout", type=int, default=3600)
    subject(add("review", cmd_review, dry=True))
    p = add("guard", cmd_guard)
    subject(p)
    p.add_argument("--file", required=True)
    p.add_argument("--timeout", type=int, default=3600)
    p = add("rule", cmd_rule)
    subject(p)
    p.add_argument("--rule", required=True, action="append", help="repeat for rules that one reason covers")
    p.add_argument("--head", required=True)
    p.add_argument("--verdict", required=True, choices=["pass", "fail"])
    p.add_argument("--why", required=True)
    p = add("page", cmd_page, token=False)
    subject(p)
    p.add_argument("--inline", action="store_true", help="return the HTML in the JSON response without saving a page")
    p.add_argument("--shot", action="append", default=[], help="<before or after>=<image file>")
    for name, fn in (("gate", cmd_gate), ("update", cmd_update), ("land", cmd_land)):
        p = add(name, fn, token=name != "gate", dry=name != "gate")
        p.add_argument("--pr", type=int, required=True)
        if name == "land":
            p.add_argument("--head", required=True)
    p = add("direct", cmd_direct, dry=True)
    p.add_argument("--sha", required=True)
    p.add_argument("--job", required=True)
    p = add("close", cmd_close, dry=True)
    p.add_argument("--kind", required=True, choices=["issue", "pr"])
    p.add_argument("--number", type=int, required=True)
    p.add_argument("--as", required=True, choices=["fixed", "duplicate", "replaced"])
    p.add_argument("--evidence", required=True, help="commit:<sha>, pr:<n> or issue:<n>")
    p.add_argument("--comment", required=True)
    p = add("park", cmd_park)
    p.add_argument("--item", required=True)
    p.add_argument("--updated", help="updatedAt of the pr or issue as this run read it")
    p.add_argument("--why", required=True)
    p.add_argument("--recommend", required=True)
    p.add_argument("--needs", required=True, choices=PARK_NEEDS,
                   help="what only a person can supply; later: unfinished work the next run continues")
    p.add_argument("--until", help="with later, for an idea or another author's PR: date:<YYYY-MM-DD>, at most 30 days after this wait began, or pr:<n> while that PR is open")
    p.add_argument("--tried", required=True, help="how this run tried to settle it, and what that showed")
    p.add_argument("--instruction", help="with authority: the project instruction, quoted, that reserves this for a person")
    add("since", cmd_since, token=False).add_argument("--item", required=True)
    p = add("answer", cmd_answer, token=False)
    p.add_argument("--item", required=True)
    p.add_argument("--situation", required=True)
    p.add_argument("--option", action="append", default=[])
    p.add_argument("--choice", required=True)
    p.add_argument("--reason")
    p.add_argument("--reason-from", required=True, choices=["stated", "confirmed", "none"])
    p.add_argument("--scope", required=True, choices=["once", "future"])
    p.add_argument("--replaces")
    p = add("retire", cmd_retire, token=False)
    p.add_argument("--id", required=True)
    p.add_argument("--why", required=True)
    add("decisions", cmd_decisions, token=False)
    p = add("drop", cmd_drop)
    p.add_argument("--item", required=True)
    p.add_argument("--landed", required=True, help="the recorded landing that finished or replaced it: its hash, or the start a digest prints")
    p.add_argument("--why", required=True)
    p = add("chose", cmd_chose)
    p.add_argument("--what", required=True, help="what was chosen")
    p.add_argument("--why", required=True)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--job", help="the job it was made in")
    g.add_argument("--item", help="or what it is about, as park names it")
    p.add_argument("--evidence", help="commit:<sha>, pr:<n> or issue:<n>")
    p.add_argument("--result", help="what came of it")
    p.add_argument("--by", choices=["run", "worker"], default="run", help="worker: a worker made it and reported it")
    p.add_argument("--replaces", help="the id of an earlier choice this one corrects")
    add("audit", cmd_audit)
    p = add("flags", cmd_flags)
    p.add_argument("--none", action="store_true", help="no reader apart from the run could read it")
    p.add_argument("--why", help="with --none: why")
    p = add("digest", cmd_digest, token=False)
    p.add_argument("--hours", type=int, default=24)
    p.add_argument("--full", action="store_true", help="every entry of the window, untrimmed")

    upstream.add_commands(sys.modules[__name__], add)

    a = ap.parse_args()
    try:
        repo, why = open_repo(a)
        return deny(*why) if why else a.fn(a, repo)
    except UNREADABLE as e:
        return emit({"allowed": False, "reasons": ["unreadable"], "error": without_token(f"{type(e).__name__}: {e}")}, 3)


if __name__ == "__main__":
    sys.exit(main())
