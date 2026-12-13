"""Read AFG installation settings without disclosing the private Jira block."""
import os
import re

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
    if not isinstance(jira, dict) or set(jira) - {"api_token", "jql", "cloud_id"}:
        raise contract.Unsound("jira accepts api_token, jql and cloud_id")
    for key in ("api_token", "jql", "cloud_id"):
        if key == "cloud_id" and key not in jira:
            continue
        value = jira.get(key)
        if not isinstance(value, str) or not value.strip():
            raise contract.Unsound(f"jira.{key} must be non-empty text")
    if re.search(r"\s", jira["api_token"]):
        raise contract.Unsound("jira.api_token must contain no whitespace")
    return jira
