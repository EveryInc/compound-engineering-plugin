import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const cloud = "1a11d016-8984-4c3e-b9ab-142dd06acb1b"
const token = "test-jira-token"
const updated = "2026-12-13T00:00:00.000+0000"
const jql = 'project = TEAM AND status = "Ready"'

function setup(pages: unknown[], jira = `jira:
  api_token: ${token}
  cloud_id: ${cloud}
`) {
  const world = new World(HANDS_OFF)
  world.env.COMPOUND_ENGINEERING_HOME = path.join(world.root, "ce")
  world.env.PYTHONPATH = world.root
  world.env.PYTHONDONTWRITEBYTECODE = "1"
  world.env.AFG_JIRA_FIXTURE = JSON.stringify(pages)
  mkdirSync(path.join(world.root, "ce/afg"), { recursive: true })
  writeFileSync(path.join(world.root, "ce/afg/budget.yaml"), `budget: 1\n${jira}tokens_per_month: 100
repos:
  - { path: "${world.repo}", jql: '${jql}' }
`)
  writeFileSync(path.join(world.root, "sitecustomize.py"), `
import io
import json
import os
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request

class Fake:
    pages = iter(json.loads(os.environ["AFG_JIRA_FIXTURE"]))

    def open(self, request, timeout):
        assert request.get_header("Authorization") == "Bearer ${token}"
        url = urllib.parse.urlparse(request.full_url)
        assert (url.scheme, url.netloc) == ("https", "api.atlassian.com")
        base = "/ex/jira/${cloud}/rest/api/3"
        state = Path(os.environ["COMPOUND_ENGINEERING_HOME"]) / "jira-test-status"
        if request.get_method() == "POST":
            assert url.path == base + "/issue/100/transitions"
            assert json.loads(request.data) == {"transition": {"id": "50"}}
            with state.with_suffix(".attempts").open("a") as log:
                log.write("POST\\n")
            if os.environ.get("AFG_JIRA_TIMEOUT"):
                raise TimeoutError()
            state.write_text("2")
            response = io.BytesIO()
            response.status = 204
            return response
        assert request.get_method() == "GET"
        if url.path == base + "/myself":
            return io.BytesIO(b'{"accountId":"service-account"}')
        if url.path == base + "/issue/100":
            status = state.read_text() if state.exists() else "1"
            return io.BytesIO(json.dumps({"id":"100","key":"TEAM-4","fields":{"updated":"${updated}","status":{"id":status}}}).encode())
        if url.path == base + "/issue/100/transitions":
            return io.BytesIO(b'{"transitions":[{"id":"50","isGlobal":false,"isAvailable":true,"to":{"id":"2"}}]}')
        if url.path == base + "/issue/100/comment":
            people = json.loads(os.environ.get("AFG_JIRA_COMMENTERS", "[]"))
            return io.BytesIO(json.dumps({"startAt":0,"total":len(people),"comments":[{"author":{"accountId":p}} for p in people]}).encode())
        assert url.path == base + "/search/jql"
        params = urllib.parse.parse_qs(url.query)
        assert params["jql"][0].startswith('${jql}')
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
    { isLast: false, nextPageToken: "cursor", issues: [{ id: "100", key: "TEAM-4", fields: { updated, summary: "First" } }] },
    { expected_cursor: "cursor", isLast: true, issues: [{ id: "200", key: "TEAM-5", fields: { updated, summary: token } }] },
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
    { isLast: false, nextPageToken: "cursor", issues: [{ id: "100", key: "TEAM-4", fields: { updated, summary: "First" } }] },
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

test("preview reads the repo queue without writing host state", () => {
  const world = setup([{ isLast: true, issues: [] }])
  const result = spawnSync("python3", [path.join(path.dirname(SCRIPT), "allocate.py"), "jira-preview"], {
    cwd: world.repo, env: world.env, encoding: "utf8",
  })
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({ tracker: "jira", route: { status: "by-jql" } })
  expect(readdirSync(path.join(world.root, "ce/afg"))).toEqual(["budget.yaml"])
  expect(world.calls()).toEqual([])
})

test("a Jira ticket matching two checkout queries is held", () => {
  const page = { isLast: true, issues: [{ id: "100", key: "TEAM-4", fields: { updated, summary: "Shared" } }] }
  const world = setup([page, page])
  appendFileSync(path.join(world.root, "ce/afg/budget.yaml"), `  - { path: /another-repo, jql: '${jql} ORDER BY updated' }\n`)
  expect(world.run(["observe"]).json.jira_backlog.tickets).toEqual([
    { id: "100", key: "TEAM-4", title: "Shared", updated, held: "multiple-matching-checkouts" },
  ])
})

function dispatchFixture(resolution = "") {
  const world = setup([
    { isLast: true, issues: [{ id: "100", key: "TEAM-4", fields: { updated, summary: "Private title" } }] },
  ])
  world.w.repo_facts = { private: true, allow_squash_merge: true }
  world.save()
  const file = path.join(world.root, "ce/afg/budget.yaml")
  writeFileSync(file, readFileSync(file, "utf8").replace("tokens_per_month", `  dispatch: on
${resolution}tokens_per_month`))
  world.w.jira_approval = { user: { login: ME }, body: `AFG approve jira:${cloud}:100 ${updated}` }
  world.save()
  world.begin()
  const origin = `jira:${cloud}:100`
  const start = () => world.run(["job", "--token", world.token, "--motion", "bugs", "--origin", origin, "--jira-approval", "42", "--what", "Private title"])
  expect(start().json.reasons).toEqual(["jira-origin-held"])
  const verify = spawnSync("python3", [path.join(path.dirname(SCRIPT), "allocate.py"), "jira-verify"], {
    cwd: world.repo, env: world.env, encoding: "utf8",
  })
  expect(JSON.parse(verify.stdout)).toEqual({ verified: true })
  return { world, origin, start }
}

test("dispatch requires trusted GitHub approval and claims the stable origin once", () => {
  const { world, origin, start } = dispatchFixture()
  expect(world.run(["observe"]).json.jira_backlog.tickets[0].origin).toBe(origin)
  world.w.jira_approval.user.login = "untrusted"
  world.save()
  expect(start().json.reasons).toEqual(["jira-origin-held"])
  world.w.jira_approval.user.login = ME
  world.save()
  expect(start().json).toMatchObject({ job: expect.any(String), origin_trusted: true })
  expect(start().json.reasons).toEqual(["jira-ticket-claimed"])
})

test("editing JQL invalidates verification before dispatch", () => {
  const { world, start } = dispatchFixture()
  const file = path.join(world.root, "ce/afg/budget.yaml")
  const { json } = world.run(["observe"])
  expect(json.jira_backlog.tickets[0].origin).toBeDefined()
  const config = readFileSync(file, "utf8")
  writeFileSync(file, config.replace(jql, jql + " ORDER BY updated"))
  expect(world.run(["observe"]).json.jira_backlog.tickets[0].origin).toBeUndefined()
  expect(start().json.reasons).toEqual(["jira-origin-held"])
})

test.each(["disabled", "resolved", "review-previous-attempt"])("Jira resolution uses exact landed evidence and reports %s", expected => {
  const { world, start } = dispatchFixture(expected === "disabled" ? "" : `  resolution:
    from: 1
    to: 2
    transition: 50
`)
  const { job } = start().json
  const resolve = () => world.run(["jira-resolve", "--token", world.token, "--job", job]).json
  expect(resolve().reasons).toEqual(["jira-landing-unverified"])
  const head = world.git(world.repo, "rev-parse", "HEAD")
  const log = path.join(world.repo, ".context/compound-engineering/afg/ledger.jsonl")
  const append = (row: object) => appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n")
  append({ event: "adopt", job, head, sha: head })
  append({ event: "land", head, sha: head, merge_sha: head })
  world.w.jira_approval.user.login = "untrusted"
  world.save()
  expect(resolve().reasons).toEqual(["jira-origin-held"])
  world.w.jira_approval.user.login = ME
  world.save()
  if (expected === "review-previous-attempt") world.env.AFG_JIRA_TIMEOUT = "1"
  expect(resolve().jira_resolution).toBe(expected)
  delete world.env.AFG_JIRA_TIMEOUT
  expect(resolve().jira_resolution).toBe(expected === "resolved" ? "already-at-target" : expected)
})
