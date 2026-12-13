"""Read AFG installation settings without disclosing the private Jira block."""
import json
import os
import re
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
    if not isinstance(jira, dict) or set(jira) - {"api_token", "jql", "cloud_id", "projects", "accounts", "dispatch", "resolution"}:
        raise contract.Unsound("Unknown or invalid Jira settings")
    if jira.get("dispatch", "off") not in ("on", "off"):
        raise contract.Unsound("jira.dispatch must be on or off")
    resolution = jira.get("resolution")
    if resolution is not None and (
            not isinstance(resolution, dict) or set(resolution) != {"from", "to", "transition"}
            or any(not isinstance(v, str) or not re.fullmatch(r"[0-9]+", v) for v in resolution.values())
            or resolution["from"] == resolution["to"]):
        raise contract.Unsound("jira.resolution requires distinct from and to status IDs and a transition ID")
    for key in ("api_token", "jql", "cloud_id"):
        if key == "cloud_id" and key not in jira:
            continue
        value = jira.get(key)
        if not isinstance(value, str) or not value.strip():
            raise contract.Unsound(f"jira.{key} must be non-empty text")
    if re.search(r"\s", jira["api_token"]):
        raise contract.Unsound("jira.api_token must contain no whitespace")
    for key, name in (("projects", r"[A-Z][A-Z0-9_]*"), ("accounts", r"[^\s]+")):
        mapping = jira.get(key, {})
        if not isinstance(mapping, dict) or any(
                not re.fullmatch(name, k) or not isinstance(v, str) or not v.strip()
                for k, v in mapping.items()):
            raise contract.Unsound(f"jira.{key} must map identifiers to non-empty text")
    return jira


def jira_route(settings, issue_key, repositories):
    target = settings.get("projects", {}).get(issue_key.rsplit("-", 1)[0])
    if target is None:
        return {"status": "held", "reason": "project-unmapped"}
    path = os.path.realpath(os.path.expanduser(target))
    if path not in repositories:
        return {"status": "held", "reason": "checkout-not-configured"}
    return {"status": "candidate", "path": path}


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
