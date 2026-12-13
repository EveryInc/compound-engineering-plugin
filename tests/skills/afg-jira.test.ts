import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const cloud = "1a11d016-8984-4c3e-b9ab-142dd06acb1b"
const token = "test-jira-token"
const jql = 'project = TEAM AND status = "Ready"'

function setup(pages: unknown[], jira = `jira:
  api_token: ${token}
  cloud_id: ${cloud}
  jql: '${jql}'
`) {
  const world = new World(HANDS_OFF)
  world.env.COMPOUND_ENGINEERING_HOME = path.join(world.root, "ce")
  world.env.PYTHONPATH = world.root
  world.env.PYTHONDONTWRITEBYTECODE = "1"
  world.env.AFG_JIRA_FIXTURE = JSON.stringify(pages)
  mkdirSync(path.join(world.root, "ce/afg"), { recursive: true })
  writeFileSync(path.join(world.root, "ce/afg/budget.yaml"), `budget: 1\n${jira}`)
  writeFileSync(path.join(world.root, "sitecustomize.py"), `
import io
import json
import os
import urllib.error
import urllib.parse
import urllib.request

class Fake:
    pages = iter(json.loads(os.environ["AFG_JIRA_FIXTURE"]))

    def open(self, request, timeout):
        assert request.get_method() == "GET"
        assert request.get_header("Authorization") == "Bearer ${token}"
        url = urllib.parse.urlparse(request.full_url)
        assert (url.scheme, url.netloc) == ("https", "api.atlassian.com")
        base = "/ex/jira/${cloud}/rest/api/3"
        if url.path == base + "/myself":
            return io.BytesIO(b'{"accountId":"service-account"}')
        assert url.path == base + "/search/jql"
        params = urllib.parse.parse_qs(url.query)
        assert params["jql"] == ['${jql}']
        page = next(self.pages)
        assert params.get("nextPageToken", [None])[0] == page.pop("expected_cursor", None)
        if "error" in page:
            raise urllib.error.HTTPError(request.full_url, page["error"], "${token}", {}, io.BytesIO(b"${token}"))
        return io.BytesIO(json.dumps(page).encode())

def fake_opener(handler):
    assert handler.redirect_request(None, None, 302, "", {}, "https://example.com") is None
    return Fake()

urllib.request.build_opener = fake_opener
`)
  return world
}

test("normal observation reads Jira pages and still observes GitHub PRs", () => {
  const world = setup([
    { isLast: false, nextPageToken: "cursor", issues: [{ id: "100", key: "TEAM-4", fields: { summary: "First" } }] },
    { expected_cursor: "cursor", isLast: true, issues: [{ id: "200", key: "TEAM-5", fields: { summary: token } }] },
  ])
  const { code, json } = world.run(["observe"])
  expect(code).toBe(0)
  expect(json).toMatchObject({
    issues: [],
    prs: expect.any(Array),
    jira_backlog: {
      status: "read-only",
      tickets: [{ id: "100", key: "TEAM-4", title: "First" }, { id: "200", key: "TEAM-5", title: "<redacted>" }],
    },
  })
  expect(world.calls().some(call => call[0] === "pr" && call[1] === "list")).toBe(true)
  expect(world.calls().some(call => call[0] === "issue" && call[1] === "list")).toBe(false)
  expect(world.writes()).toEqual([])
})

test("partial Jira results are withheld on error and GitHub PR observation survives", () => {
  const world = setup([
    { isLast: false, nextPageToken: "cursor", issues: [{ id: "100", key: "TEAM-4", fields: { summary: "First" } }] },
    { expected_cursor: "cursor", error: 403 },
  ])
  const { json } = world.run(["observe"])
  expect(json.jira_backlog).toEqual({ status: "unavailable", reason: "Jira returned HTTP 403" })
  expect(json.prs).toBeArray()
  expect(json.issues).toEqual([])
  expect(JSON.stringify(json)).not.toContain(token)
})

test("a config without Jira keeps GitHub issue observation", () => {
  const world = setup([], "")
  const { json } = world.run(["observe"])
  expect(json.jira_backlog).toBeUndefined()
  expect(world.calls().some(call => call[0] === "issue" && call[1] === "list")).toBe(true)
})

test("a successful empty Jira queue is distinct from invalid Jira configuration", () => {
  const empty = setup([{ isLast: true, issues: [] }])
  expect(empty.run(["observe"]).json.jira_backlog).toEqual({ status: "read-only", tickets: [] })

  const invalid = setup([], `jira:\n  api_token: "${token}\n`)
  const { json } = invalid.run(["observe"])
  expect(json.jira_backlog).toEqual({ status: "unavailable", reason: "budget.yaml is not valid AFG YAML" })
  expect(json.issues).toEqual([])
  expect(JSON.stringify(json)).not.toContain(token)
  expect(invalid.calls().some(call => call[0] === "issue" && call[1] === "list")).toBe(false)
})
