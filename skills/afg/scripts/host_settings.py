"""Read AFG installation settings without disclosing the private Jira block."""
import json
import os
import re
import subprocess
import tempfile

import contract


def home():
    return os.path.join(os.environ.get("COMPOUND_ENGINEERING_HOME") or os.path.expanduser("~/.compound-engineering"), "afg")


def budget_document():
    with open(os.path.join(home(), "budget.yaml"), encoding="utf-8") as f:
        try:
            return contract.parse(f.read())
        except (contract.Unsound, UnicodeDecodeError):
            # Parser diagnostics can include the original line, including credentials.
            raise contract.Unsound("budget.yaml is not valid AFG YAML") from None


def jira_settings(document):
    if "jira" not in document:
        return None
    jira = document["jira"]
    if not isinstance(jira, dict) or set(jira) - {"api_token", "cloud_id", "dispatch", "resolution"}:
        raise contract.Unsound("Unknown or invalid Jira settings")
    if jira.get("dispatch", "off") not in ("on", "off"):
        raise contract.Unsound("jira.dispatch must be on or off")
    resolution = jira.get("resolution")
    if resolution is not None and (
            not isinstance(resolution, dict) or set(resolution) != {"from", "to", "transition"}
            or any(not isinstance(v, str) or not re.fullmatch(r"[0-9]+", v) for v in resolution.values())
            or resolution["from"] == resolution["to"]):
        raise contract.Unsound("jira.resolution requires distinct from and to status IDs and a transition ID")
    for key in ("api_token", "cloud_id"):
        if key == "cloud_id" and key not in jira:
            continue
        value = jira.get(key)
        if not isinstance(value, str) or not value.strip():
            raise contract.Unsound(f"jira.{key} must be non-empty text")
    if re.search(r"\s", jira["api_token"]):
        raise contract.Unsound("jira.api_token must contain no whitespace")
    return jira


def checkout_identity(worktrees):
    first = worktrees.partition("\n\n")[0].splitlines()
    if not first or not first[0].startswith("worktree ") or "bare" in first[1:]:
        return None
    return os.path.realpath(first[0][len("worktree "):])


def jira_queries(document):
    queries = {}
    for repo in document.get("repos", []):
        if "jql" in repo:
            path = os.path.realpath(os.path.expanduser(repo["path"]))
            try:
                worktrees = subprocess.run(["git", "worktree", "list", "--porcelain"], cwd=path,
                                           capture_output=True, check=True, timeout=60)
                checkout = checkout_identity(worktrees.stdout.decode("utf-8", "surrogateescape"))
            except (OSError, subprocess.SubprocessError):
                raise contract.Unsound("Each Jira queue needs a readable Git checkout") from None
            if checkout is None:
                raise contract.Unsound("Each Jira queue needs a non-bare Git checkout")
            query = repo["jql"]
            if checkout in queries or not isinstance(query, str) or not query.strip():
                raise contract.Unsound("Each Jira checkout needs one non-empty JQL query")
            queries[checkout] = query
    return queries


def create(path, value):
    """Written whole, and only where nothing is."""
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(value, f)
        os.link(tmp, path)
        return True
    except FileExistsError:
        return False
    finally:
        os.unlink(tmp)


def store(path, value):
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path))
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(value, f, indent=1)
    os.replace(tmp, path)
