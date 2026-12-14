import { afterAll, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const cloud = "1a11d016-8984-4c3e-b9ab-142dd06acb1b"
const token = "test-jira-token"
const updated = "2026-12-13T00:00:00.000+0000"
const edited = "2026-12-13T01:00:00.000+0000"
const jql = 'project = TEAM AND status = "Ready"'
const orderedJql = jql + " ORDER BY updated"
const approver = "jira-operator"
const shared = { id: "100", key: "TEAM-4", fields: { updated, summary: "Shared" } }
const jiraConfig = `jira:
  api_token: ${token}
  cloud_id: ${cloud}
`

function setup(pages: unknown[] | Record<string, unknown[]>, jira = jiraConfig, policy = HANDS_OFF) {
  const world = new World(policy)
  world.env.COMPOUND_ENGINEERING_HOME = path.join(world.root, "ce")
  world.env.PYTHONPATH = world.root
  world.env.PYTHONDONTWRITEBYTECODE = "1"
  world.env.AFG_JIRA_FIXTURE = JSON.stringify(Array.isArray(pages) ? { [jql]: pages } : pages)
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
    queues = {query: iter(pages) for query, pages in json.loads(os.environ["AFG_JIRA_FIXTURE"]).items()}
    issue_reads = 0
    transitions_read = False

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
            Fake.issue_reads += 1
            edit_at = os.environ.get("AFG_JIRA_EDIT_AT")
            changed = (edit_at == "resolution" and Fake.issue_reads > 1
                       or edit_at == "transition" and Fake.transitions_read)
            revision = "${edited}" if changed or status == "2" else "${updated}"
            return io.BytesIO(json.dumps({"id":"100","key":"TEAM-4","fields":{"updated":revision,"status":{"id":status}}}).encode())
        if url.path == base + "/issue/100/transitions":
            Fake.transitions_read = True
            return io.BytesIO(b'{"transitions":[{"id":"50","isGlobal":false,"isAvailable":true,"to":{"id":"2"}}]}')
        assert url.path == base + "/search/jql"
        params = urllib.parse.parse_qs(url.query)
        page = next(self.queues[params["jql"][0]])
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
  const world = setup([{ isLast: true, issues: [shared] }])
  const result = spawnSync("python3", [path.join(path.dirname(SCRIPT), "allocate.py"), "jira-preview"], {
    cwd: world.repo, env: world.env, encoding: "utf8",
  })
  expect(result.status).toBe(0)
  expect(JSON.parse(result.stdout)).toMatchObject({
    tracker: "jira",
    route: { status: "by-jql" },
    jira_backlog: { status: "read-only", tickets: [{ id: "100", title: "Shared" }] },
  })
  expect(readdirSync(path.join(world.root, "ce/afg"))).toEqual(["budget.yaml"])
  expect(world.calls()).toEqual([])
})

test("a Jira ticket matching two checkout queries is held", () => {
  const first = { id: "101", key: "TEAM-5", fields: { updated, summary: "First checkout" } }
  const second = { id: "102", key: "TEAM-6", fields: { updated, summary: "Second checkout" } }
  const world = setup({
    [jql]: [{ isLast: true, issues: [shared, first] }],
    [orderedJql]: [{ isLast: true, issues: [shared, second] }],
  })
  world.git(world.root, "init", "-q", "-b", "main", "another-repo")
  appendFileSync(path.join(world.root, "ce/afg/budget.yaml"), `  - { path: "${path.join(world.root, "another-repo")}", jql: '${orderedJql}' }\n`)
  expect(world.run(["observe"]).json.jira_backlog.tickets).toMatchObject([
    { id: "100", key: "TEAM-4", title: "Shared", updated, held: "multiple-matching-checkouts" },
    { id: "101", route: { status: "candidate" } },
  ])
})

function dispatchFixture(resolution = "", linked = false) {
  const pages = [
    { isLast: true, issues: [{ id: "100", key: "TEAM-4", fields: { updated, summary: "Private title" } }] },
  ]
  const world = setup({ [jql]: pages, [orderedJql]: pages }, `${jiraConfig}  dispatch: on\n${resolution}`,
    HANDS_OFF + `  - ${approver}\n  - ${ME}\n`)
  if (linked) {
    const checkout = path.join(world.root, "linked")
    world.git(world.repo, "worktree", "add", "-q", "--detach", checkout)
    const budget = path.join(world.root, "ce/afg/budget.yaml")
    writeFileSync(budget, readFileSync(budget, "utf8").replace(world.repo, checkout))
    world.repo = checkout
  }
  world.w.repo_facts = { private: true, allow_squash_merge: true }
  world.w.jira_approval = { user: { login: approver }, body: `AFG approve jira:${cloud}:100 ${updated}` }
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
  expect(start().json.reasons).toEqual(["jira-origin-held"])
  world.w.jira_approval.user.login = approver
  world.save()
  expect(start().json).toMatchObject({ job: expect.any(String), origin_trusted: true })
  expect(start().json.reasons).toEqual(["jira-ticket-claimed"])
})

test("a confirmed no-work Jira job releases only its own claim", () => {
  const { world, origin, start } = dispatchFixture()
  const { job } = start().json
  const end = (...flags: string[]) => world.run(["job-end", "--token", world.token, "--job", job,
    "--why", "Worker stopped", ...flags]).json

  expect(end()).toEqual({ ended: job })
  expect(start().json.reasons).toEqual(["jira-ticket-claimed"])
  expect(end("--no-work")).toEqual({ ended: job })
  expect(world.run(["observe"]).json.jira_backlog.tickets).toMatchObject([{ origin }])
  expect(start().json.job).toEqual(expect.any(String))
  expect(end("--no-work")).toEqual({ ended: job })
  expect(start().json.reasons).toEqual(["jira-ticket-claimed"])
})

test("observation skips a Jira ticket only while its park still applies", () => {
  const { world, origin } = dispatchFixture()
  const park = (revision: string) => world.run(["park", "--token", world.token, "--item", origin,
    "--updated", revision, "--why", "Missing detail", "--recommend", "Clarify the ticket",
    "--needs", "fact", "--tried", "Read the ticket"]).json

  expect(park(edited)).toMatchObject({ reasons: ["item-moved"], updated })
  expect(park(updated)).toEqual({ parked: origin })
  const activeParks = world.run(["observe"]).json.parked_other
  expect(activeParks).toMatchObject([{ item: origin, updated }])

  world.env.AFG_JIRA_FIXTURE = JSON.stringify({
    [jql]: [{ isLast: true, issues: [{ ...shared, fields: { ...shared.fields, updated: edited } }] }],
  })
  const { json } = world.run(["observe"])
  expect(json.jira_backlog.tickets).toMatchObject([{ origin, updated: edited }])
  expect(json.parked_other).toEqual([])

  const ledger = path.join(world.repo, ".context/compound-engineering/afg/ledger.jsonl")
  const activePark = activeParks[0]
  appendFileSync(ledger, JSON.stringify({ ...activePark, updated: null }) + "\n")
  expect(world.run(["observe"]).json.parked_other).toEqual([])
  const expired = new Date(Date.now() - 8 * 86_400_000).toISOString()
  appendFileSync(ledger, JSON.stringify({ ...activePark, updated: edited, at: expired }) + "\n")
  expect(world.run(["observe"]).json.parked_other).toEqual([])
})

test("a configured linked worktree can observe and dispatch its Jira ticket", () => {
  const { world, origin, start } = dispatchFixture("", true)
  expect(world.run(["observe"]).json.jira_backlog.tickets).toMatchObject([{ origin }])
  expect(start().json).toMatchObject({ job: expect.any(String), origin_trusted: true })
})

test("Jira configuration rejects two queries for the same checkout", () => {
  const world = setup([])
  const linked = path.join(world.root, "linked")
  world.git(world.repo, "worktree", "add", "-q", "--detach", linked)
  appendFileSync(path.join(world.root, "ce/afg/budget.yaml"), `  - { path: "${linked}", jql: '${orderedJql}' }\n`)
  const result = spawnSync("python3", [path.join(path.dirname(SCRIPT), "allocate.py"), "check"], {
    cwd: world.repo, env: world.env, encoding: "utf8",
  })
  expect(result.status).not.toBe(0)
  expect(result.stdout).toContain("Each Jira checkout needs one non-empty JQL query")
})

test("editing JQL invalidates verification before dispatch", () => {
  const { world, start } = dispatchFixture()
  const file = path.join(world.root, "ce/afg/budget.yaml")
  const { json } = world.run(["observe"])
  expect(json.jira_backlog.tickets[0].origin).toBeDefined()
  const config = readFileSync(file, "utf8")
  writeFileSync(file, config.replace(jql, orderedJql))
  expect(world.run(["observe"]).json.jira_backlog.tickets[0].origin).toBeUndefined()
  expect(start().json.reasons).toEqual(["jira-origin-held"])
})

test.each([
  ["disabled", ""],
  ["resolved", ""],
  ["review-previous-attempt", ""],
  ["revision-changed", "resolution"],
  ["revision-changed", "transition"],
])("Jira resolution reports %s (edit at %s)", (expected, editAt) => {
  const { world, start } = dispatchFixture(expected === "disabled" ? "" : `  resolution:
    from: 1
    to: 2
    transition: 50
`)
  const { job } = start().json
  const resolve = () => world.run(["jira-resolve", "--token", world.token, "--job", job]).json
  expect(resolve().reasons).toEqual(["jira-landing-unverified"])
  const head = world.head()
  const log = path.join(world.repo, ".context/compound-engineering/afg/ledger.jsonl")
  const append = (row: object) => appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n")
  append({ event: "adopt", job, head, sha: head })
  append({ event: "land", pr: 99, head, merge_sha: head })
  expect(resolve().reasons).toEqual(["jira-landing-unverified"])
  expect(existsSync(path.join(world.root, "ce/jira-test-status.attempts"))).toBe(false)
  append({ event: "land", head, sha: head, merge_sha: head })
  world.w.jira_approval.user.login = ME
  world.save()
  expect(resolve().reasons).toEqual(["jira-origin-held"])
  world.w.jira_approval.user.login = approver
  world.save()
  if (expected === "review-previous-attempt") world.env.AFG_JIRA_TIMEOUT = "1"
  if (editAt) world.env.AFG_JIRA_EDIT_AT = editAt
  expect(resolve().jira_resolution).toBe(expected)
  if (editAt) {
    expect(existsSync(path.join(world.root, "ce/jira-test-status.attempts"))).toBe(false)
    expect(readFileSync(log, "utf8")).not.toContain("jira-resolution-intent")
    return
  }
  delete world.env.AFG_JIRA_TIMEOUT
  if (expected === "resolved") {
    expect(resolve().reasons).toEqual(["jira-origin-held"])
    world.w.jira_approval.body = world.w.jira_approval.body.replace(updated, edited)
    world.save()
  }
  expect(resolve().jira_resolution).toBe(expected === "resolved" ? "already-at-target" : expected)
})
