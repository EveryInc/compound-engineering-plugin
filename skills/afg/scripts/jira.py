"""Read the configured Jira Cloud backlog for AFG observation."""
import http.client
import json
import re
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

import contract
from host_settings import budget_document, jira_settings

MAX_PAGES = 10
MAX_RESPONSE = 2 * 1024 * 1024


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


def candidates(settings):
    cloud = settings.get("cloud_id", "")
    if not re.fullmatch(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", cloud):
        raise Unavailable("Set jira.cloud_id to the Jira Cloud site ID")
    cloud = cloud.lower()
    base = f"https://api.atlassian.com/ex/jira/{cloud}/rest/api/3"
    token = settings["api_token"]
    opener = build_opener(NoRedirect())
    person = read_json(opener, f"{base}/myself", token)
    if not isinstance(person.get("accountId"), str) or not person["accountId"]:
        raise Unavailable("Jira did not verify the service account")

    query = {"jql": settings["jql"], "fields": "summary", "maxResults": 50}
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
            tickets[issue_id] = {"id": issue_id, "key": key, "title": title.replace(token, "<redacted>")}
        if page["isLast"]:
            return list(tickets.values())
        cursor = page.get("nextPageToken")
        if not isinstance(cursor, str) or not cursor or cursor in seen:
            raise Unavailable("Invalid Jira pagination")
        seen.add(cursor)
        query["nextPageToken"] = cursor
    raise Unavailable("Jira search exceeded the page limit. Narrow the JQL filter.")


def observe():
    """None selects GitHub Issues. Jira observations are held for human review."""
    try:
        try:
            document = budget_document()
        except FileNotFoundError:
            return None
        if not isinstance(document, dict) or document.get("budget") != "1":
            raise Unavailable("Invalid AFG budget configuration")
        settings = jira_settings(document)
        if settings is None:
            return None
        return {"status": "read-only", "tickets": candidates(settings)}
    except (contract.Unsound, Unavailable) as error:
        return {"status": "unavailable", "reason": str(error)}
    except OSError:
        return {"status": "unavailable", "reason": "Could not read AFG budget configuration"}
