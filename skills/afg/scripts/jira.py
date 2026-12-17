"""Read the configured Jira Cloud backlog for AFG observation."""
import http.client
import hashlib
import json
import os
import re
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

import contract
from host_settings import budget_document, create, home, jira_queries, jira_settings, store

MAX_PAGES = 10
MAX_RESPONSE = 2 * 1024 * 1024
CLOUD = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
ORIGIN = re.compile(rf"jira:({CLOUD}):([0-9]+)")


class Unavailable(Exception):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def read_json(opener, url, token):
    request = Request(url, headers={"Accept": "application/json", "Authorization": f"Bearer {token}"})
    try:
        with opener.open(request, timeout=5) as response:
            raw = response.read(MAX_RESPONSE + 1)
        if len(raw) <= MAX_RESPONSE:
            document = json.loads(raw)
            if isinstance(document, dict):
                return document
    except HTTPError as error:
        error.close()
        raise Unavailable(f"Jira returned HTTP {error.code}") from None
    except (OSError, http.client.HTTPException, RecursionError, ValueError):
        raise Unavailable("Could not read Jira response") from None
    raise Unavailable("Invalid Jira response")


def connection(settings):
    cloud = settings.get("cloud_id", "").lower()
    if not re.fullmatch(CLOUD, cloud):
        raise Unavailable("Set jira.cloud_id to the Jira Cloud site ID")
    base = f"https://api.atlassian.com/ex/jira/{cloud}/rest/api/3"
    token = settings["api_token"]
    opener = build_opener(NoRedirect())
    person = read_json(opener, f"{base}/myself", token)
    if not isinstance(person.get("accountId"), str) or not person["accountId"]:
        raise Unavailable("Jira did not verify the service account")
    return opener, base, token


def candidates(settings, jql):
    opener, base, token = connection(settings)
    query = {"jql": jql, "fields": "summary,updated", "maxResults": 50}
    tickets, seen = {}, set()
    for _ in range(MAX_PAGES):
        page = read_json(opener, f"{base}/search/jql?{urlencode(query)}", token)
        issues = page.get("issues")
        if not isinstance(issues, list) or not isinstance(page.get("isLast"), bool):
            raise Unavailable("Invalid Jira search page")
        for item in issues:
            fields = item.get("fields") if isinstance(item, dict) else None
            if not isinstance(fields, dict):
                raise Unavailable("Invalid Jira ticket")
            issue_id, key, title = item.get("id"), item.get("key"), fields.get("summary")
            if (not isinstance(issue_id, str) or not re.fullmatch(r"[0-9]+", issue_id)
                    or not isinstance(key, str) or not re.fullmatch(r"[A-Z][A-Z0-9_]*-[0-9]+", key)
                    or not isinstance(title, str) or any(token in value for value in (issue_id, key))):
                raise Unavailable("Invalid Jira ticket")
            updated = revision(fields.get("updated"))
            tickets[issue_id] = {"id": issue_id, "key": key, "title": title.replace(token, "<redacted>"), "updated": updated}
        if page["isLast"]:
            return list(tickets.values())
        cursor = page.get("nextPageToken")
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            raise Unavailable("Invalid Jira pagination")
        seen.add(cursor)
        query["nextPageToken"] = cursor
    raise Unavailable("Jira search exceeded the page limit. Narrow the JQL filter.")


def revision(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9T:.+Z-]+", value):
        raise Unavailable("Invalid Jira ticket revision")
    return value


def verification_path():
    return os.path.join(home(), "jira-verified.json")


def verify(settings, queries):
    routed(settings, queries)
    store(verification_path(), verification_stamp(settings, queries))


def verification_stamp(settings, queries):
    source = {k: settings.get(k) for k in ("cloud_id", "api_token")}
    source["queries"] = queries
    source["user"] = os.getuid() if hasattr(os, "getuid") else os.getlogin()
    return hashlib.sha256(json.dumps(source, sort_keys=True).encode()).hexdigest()


def verified(settings, queries):
    try:
        with open(verification_path(), encoding="utf-8") as f:
            return json.load(f) == verification_stamp(settings, queries)
    except (OSError, ValueError):
        return False


def routed(settings, queries):
    matches = {}
    for checkout, query in queries.items():
        for item in candidates(settings, query):
            entry = matches.setdefault(item["id"], (item, []))
            entry[1].append(checkout)
    return matches


def ticket(origin, checkout=None, require_queue=False):
    ref = ORIGIN.fullmatch(origin)
    if ref is None:
        raise Unavailable("Invalid Jira origin")
    cloud, issue_id = ref.groups()
    document = budget_document()
    settings = jira_settings(document)
    if not settings or settings.get("cloud_id", "").lower() != cloud:
        raise Unavailable("The recorded Jira site is not configured")
    if require_queue:
        queries = jira_queries(document)
        if settings.get("dispatch") != "on" or not verified(settings, queries):
            raise Unavailable("Jira dispatch requires a verified source")
        if routed(settings, queries).get(issue_id, (None, []))[1] != [checkout]:
            raise Unavailable("Jira ticket requires exactly one matching checkout")
    opener, base, token = connection(settings)
    return settings, ticket_fields(opener, f"{base}/issue/{issue_id}", token, issue_id)


def ticket_fields(opener, url, token, issue_id):
    issue = read_json(opener, f"{url}?fields=updated,status", token)
    if issue.get("id") != issue_id:
        raise Unavailable("Invalid Jira ticket revision")
    fields = issue.get("fields") or {}
    revision(fields.get("updated"))
    return fields


def claim_path(origin):
    cloud, issue_id = ORIGIN.fullmatch(origin).groups()
    directory = os.path.join(home(), "jira-claims")
    return os.path.join(directory, f"{cloud}-{issue_id}.json")


def claim(origin, checkout, job):
    path = claim_path(origin)
    directory = os.path.dirname(path)
    os.makedirs(directory, mode=0o700, exist_ok=True)
    if os.path.islink(directory):
        raise Unavailable("Jira claim directory is a symlink")
    return create(path, {"checkout": checkout, "job": job})


def release_claim(origin, checkout, job):
    path = claim_path(origin)
    if os.path.islink(os.path.dirname(path)) or os.path.islink(path):
        raise Unavailable("Jira claim path is a symlink")
    try:
        with open(path, encoding="utf-8") as claim_file:
            owner = json.load(claim_file)
    except FileNotFoundError:
        return
    if owner == {"checkout": checkout, "job": job}:
        os.unlink(path)


def resolution(origin, approved_revision, attempt):
    settings, fields = ticket(origin)
    if fields["updated"] != approved_revision:
        return "revision-changed"
    rule = settings.get("resolution")
    if not rule:
        return "disabled"
    opener, base, token = connection(settings)
    issue_id = ORIGIN.fullmatch(origin)[2]
    url = f"{base}/issue/{issue_id}"

    def status():
        return read_json(opener, f"{url}?fields=status", token)["fields"]["status"]["id"]

    current = fields["status"]["id"]
    if current == rule["to"]:
        return "already-at-target"
    if current != rule["from"]:
        return "source-state-changed"
    transitions = read_json(opener, f"{url}/transitions", token)["transitions"]
    if not any(t.get("id") == rule["transition"] and t.get("isGlobal") is False
               and t.get("isAvailable") is True and (t.get("to") or {}).get("id") == rule["to"]
               for t in transitions):
        return "transition-unavailable"
    fields = ticket_fields(opener, url, token, issue_id)
    if fields["updated"] != approved_revision:
        return "revision-changed"
    if fields["status"]["id"] != rule["from"]:
        return "source-state-changed"
    if not attempt():
        return "review-previous-attempt"
    body = json.dumps({"transition": {"id": rule["transition"]}}).encode("utf-8")
    request = Request(f"{url}/transitions", data=body, method="POST", headers={
        "Content-Type": "application/json", "Authorization": f"Bearer {token}",
    })
    try:
        with opener.open(request, timeout=5) as response:
            if response.status != 204:
                return "review-previous-attempt"
        return "resolved" if status() == rule["to"] else "review-previous-attempt"
    except (OSError, http.client.HTTPException, Unavailable, ValueError):
        return "review-previous-attempt"


def observe(document=None, checkout=None):
    try:
        if document is None:
            try:
                document = budget_document()
            except FileNotFoundError:
                return None
        if not isinstance(document, dict) or document.get("budget") != "1":
            raise Unavailable("Invalid AFG budget configuration")
        settings = jira_settings(document)
        if settings is None:
            return None
        queries = jira_queries(document)
        tickets = []
        dispatch = checkout is not None and settings.get("dispatch") == "on" and verified(settings, queries)
        for item, paths in routed(settings, queries).values():
            if checkout is not None and checkout not in paths:
                continue
            if len(paths) != 1:
                item["held"] = "multiple-matching-checkouts"
            else:
                item["route"] = {"status": "candidate", "path": paths[0]}
                if dispatch:
                    origin = f"jira:{settings['cloud_id'].lower()}:{item['id']}"
                    if os.path.lexists(claim_path(origin)):
                        item["held"] = "jira-ticket-claimed"
                    else:
                        item["origin"] = origin
            tickets.append(item)
        return {"status": "read-only", "tickets": tickets,
                **({"resolution_enabled": True} if settings.get("resolution") else {})}
    except (contract.Unsound, Unavailable) as error:
        return {"status": "unavailable", "reason": str(error)}
    except (OSError, KeyError, TypeError, ValueError):
        return {"status": "unavailable", "reason": "Could not read AFG budget configuration"}
