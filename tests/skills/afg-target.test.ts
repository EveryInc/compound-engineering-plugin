import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { appendFileSync, readFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const TARGET = HANDS_OFF + "autonomous_target_branch: release\n"

// A repository whose `release` branch has moved on from main, with PRs opened against it.
function onRelease(team: string | null = TARGET, local?: string) {
  const w = new World(team, local)
  w.git(w.repo, "checkout", "-q", "-b", "rel", "origin/main")
  w.write("line.txt", "r\n")
  w.commit("line only", ["line.txt"])
  w.git(w.repo, "push", "-q", "origin", "HEAD:refs/heads/release")
  w.git(w.repo, "checkout", "-q", "main")
  w.git(w.repo, "fetch", "-q", "origin")
  w.onto = "release"
  return w
}

const tipOf = (w: World, branch: string) => w.git(w.repo, "ls-remote", "origin", `refs/heads/${branch}`).split(/\s/)[0]
const ledger = (w: World) =>
  readFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l))

describe("approved target branch", () => {
  test("a ready PR into the approved branch is prepared but never merged or updated by the script", () => {
    // GitHub's merge and update-branch calls pin the head only; nothing pins the base, so no named-target write is made.
    const w = onRelease()
    const main = tipOf(w, "main")
    const release = tipOf(w, "release")
    expect(w.run(["policy"]).json).toMatchObject({ active: true, autonomous_target_branch: "release" })
    const head = w.ready()
    expect(w.gate()).toMatchObject({ reasons: ["target-merge-unpinned"], base: release, landing_branch: "release" })
    expect(w.land(7, head, "--dry-run").json.reasons).toEqual(["target-merge-unpinned"])
    expect(w.land(7, head).json.reasons).toEqual(["target-merge-unpinned"])
    expect(w.writes()).toEqual([])
    expect([tipOf(w, "release"), tipOf(w, "main")]).toEqual([release, main])
    const rows = ledger(w)
    expect(rows.filter((r) => ["land-intent", "land"].includes(r.event))).toEqual([])
    expect(rows.filter((r) => r.event === "receipt").every((r) => r.onto === "release")).toBe(true)
    expect(w.run(["observe"]).json).toMatchObject({ default_branch: "main", landing_branch: "release" })
    // A trusted author's PR is babysat and handed over, never landed.
    expect(w.run(["observe"]).json.prs.find((p: any) => p.number === 7).handling).toBe("babysit")
  })

  test("a ready target PR is handed to a person, who merges it", () => {
    const w = onRelease()
    w.ready()
    const page = w.run(["page", "--pr", "7"]).json
    expect(page.why_you).toEqual([expect.stringContaining("only a person merges")])
    expect(page.waiting_for).toEqual([])
    const html = readFileSync(page.page, "utf8")
    expect(html).toContain("merge it yourself")
    expect(html).not.toContain("and it lands")
    const parked = w.run(["park", "--token", w.token, "--item", "pr:7", "--why", "target-merge-unpinned", "--recommend", "merge it",
      "--needs", "authority", "--tried", "gate", "--updated", "2026-01-01T00:00:00Z"])
    expect(parked.code).toBe(0)
    expect(w.writes()).toEqual([])
  })

  test("a person's merge of an adopted PR is credited to the approved branch", () => {
    const w = onRelease().begin()
    const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "update a dependency", "--origin", "internal", "--opens-pr"]).json.job
    const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
    expect(w.run(["adopt", "--token", w.token, "--job", job, "--pr", "7", "--head", head]).code).toBe(0)
    w.git(w.repo, "push", "-q", "origin", `${head}:refs/heads/release`)
    Object.assign(w.w.prs[7], { state: "MERGED", mergeCommit: { oid: head } })
    w.save()
    w.run(["end", "--token", w.token])
    w.begin()

    const rows = ledger(w)
    expect(rows.filter((r) => r.event === "land")).toMatchObject([{ pr: 7, by: "person", onto: "release", merge_sha: head }])
    expect(rows.filter((r) => r.event === "rejected")).toEqual([])
  })

  test("a PR behind the target is never brought up to date by the script, dry run included", () => {
    const w = onRelease()
    const head = w.ready()
    w.git(w.repo, "checkout", "-q", "-b", "rel4", "origin/release")
    w.write("more.txt", "m\n")
    w.commit("release moves", ["more.txt"])
    w.git(w.repo, "push", "-q", "origin", "HEAD:refs/heads/release")
    w.git(w.repo, "checkout", "-q", "main")
    for (const extra of [["--dry-run"], []]) {
      const r = w.run(["update", "--token", w.token, "--pr", "7", ...extra]).json
      expect(r.reasons).toEqual(["target-merge-unpinned"])
      expect(r.would_update).toBeUndefined()
    }
    expect(w.land(7, head).json.reasons).toEqual(expect.arrayContaining(["target-merge-unpinned", "behind"]))
    expect(w.writes()).toEqual([])
  })

  test("without the setting, a PR into another branch is refused as before", () => {
    const w = onRelease(HANDS_OFF).begin()
    w.pr(7, { "app.rb": "two\n" })
    expect(w.gate().reasons).toContain("not-default-base")
    expect(w.run(["observe"]).json.landing_branch).toBe("main")
  })

  test.each([["the default branch", "main"], ["a branch nobody approved", "rogue"]])("with a target, a PR into %s is refused", (_n, base) => {
    const w = onRelease()
    w.git(w.repo, "push", "-q", "origin", "main:refs/heads/rogue")
    w.begin()
    const head = w.pr(7, { "app.rb": "two\n" }, undefined, { baseRefName: base })
    expect(w.gate().reasons).toContain("not-target-base")
    expect(w.land(7, head).json.reasons).toContain("not-target-base")
    expect(w.writes()).toEqual([])
  })

  test("a PR repointed away from the target after its receipts is refused", () => {
    const w = onRelease()
    const head = w.ready()
    w.w.prs[7].baseRefName = "main"
    w.save()
    expect(w.land(7, head).json.reasons).toContain("not-target-base")
    expect(w.writes()).toEqual([])
  })

  test("a target named only on the target branch, or only in the local file, approves nothing", () => {
    // Policy on main names no target; the release branch's own copy does.
    const w = onRelease(HANDS_OFF)
    w.git(w.repo, "checkout", "-q", "-b", "rel2", "origin/release")
    w.write(".compound-engineering/config.yaml", TARGET)
    w.commit("rogue policy on release")
    w.git(w.repo, "push", "-q", "origin", "HEAD:refs/heads/release")
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.run(["policy"]).json.autonomous_target_branch).toBeNull()
    w.begin().pr(7, { "app.rb": "two\n" })
    expect(w.gate().reasons).toContain("not-default-base")
    for (const [team, local] of [[HANDS_OFF, "autonomous_target_branch: release\n"], [null, "autonomous_profile: hands-off\nautonomous_target_branch: release\n"]]) {
      const l = new World(team, local!)
      expect(l.run(["policy"]).json).toMatchObject({ active: false, reason: "policy-malformed" })
    }
    // Repeating the approved branch locally is allowed; naming another is not.
    expect(onRelease(TARGET, "autonomous_target_branch: release\n").run(["policy"]).json.active).toBe(true)
    expect(onRelease(TARGET, "autonomous_target_branch: other\n").run(["policy"]).json.reason).toBe("policy-malformed")
  })

  test.each([
    ["a wildcard", "release/*"],
    ["a pattern", "release-?"],
    ["ref syntax", "release@{1}"],
    ["the default branch", "main"],
    ["a parent reference", "a..b"],
  ])("a target that is %s turns autonomous mode off", (_n, name) => {
    expect(new World(HANDS_OFF + `autonomous_target_branch: "${name}"\n`).run(["policy"]).json).toMatchObject({ active: false, reason: "policy-malformed" })
  })

  test.each([["direct", "autonomous_landing: direct\n"], ["upstream", "autonomous_landing: upstream\n"]])("a target on the %s route turns autonomous mode off", (_n, extra) => {
    expect(new World(TARGET + extra).run(["policy"]).json).toMatchObject({ active: false, reason: "policy-malformed" })
  })

  test("a moved target voids the receipts and needs an update", () => {
    const w = onRelease()
    const head = w.ready()
    w.git(w.repo, "checkout", "-q", "-b", "rel3", "origin/release")
    w.write("more.txt", "m\n")
    w.commit("release moves", ["more.txt"])
    w.git(w.repo, "push", "-q", "origin", "HEAD:refs/heads/release")
    w.git(w.repo, "checkout", "-q", "main")
    expect(w.gate().reasons).toEqual(expect.arrayContaining(["behind", "test-missing", "review-missing"]))
    expect(w.land(7, head).json.reasons).toContain("behind")
    expect(w.writes()).toEqual([])
  })

  test("receipts made for one branch never count for another at the same commit", () => {
    // Receipts for a PR into main, then the policy approves a target that sits exactly where main was.
    const w = new World()
    const was = tipOf(w, "main")
    w.git(w.repo, "push", "-q", "origin", "main:refs/heads/release")
    const head = w.ready()
    w.write(".compound-engineering/config.yaml", TARGET)
    w.commit("approve release")
    w.git(w.repo, "push", "-q", "origin", "main")
    w.w.prs[7].baseRefName = "release"
    w.save()
    expect(tipOf(w, "release")).toBe(was)
    const reasons = w.gate().reasons
    expect(reasons).toEqual(expect.arrayContaining(["test-missing", "review-missing"]))
    expect(w.land(7, head).json.reasons).toEqual(expect.arrayContaining(["test-missing", "review-missing"]))
    expect(w.writes()).toEqual([])
  })

  test("rules and the merge queue are read on the target, not the default branch", () => {
    const w = onRelease()
    w.ready()
    w.w.rules_error_on = ["main"]
    w.save()
    expect(w.gate().reasons).toEqual(["target-merge-unpinned"])
    w.w.rules_error_on = ["release"]
    w.save()
    expect(w.gate().reasons).toEqual(["target-merge-unpinned", "rules-unreadable"])
    w.w.rules_error_on = []
    w.w.queues = { release: { id: "q" }, main: null }
    w.save()
    expect(w.gate().reasons).toEqual(["target-merge-unpinned", "merge-queue"])
    expect(w.calls().filter((c) => c[1]?.includes("/rules/branches/")).every((c) => c[1]!.includes("/branches/release?"))).toBe(true)
  })

  test("CI on the target decides: its own failures deny, another base's runs do not count", () => {
    const w = onRelease()
    const head = w.ready()
    w.w.flows[head] = [{ event: "pull_request", status: "completed", conclusion: "failure", name: "into-main", pull_requests: [{ base: { ref: "main" } }] }]
    w.save()
    expect(w.gate().reasons).toEqual(["target-merge-unpinned"])
    w.w.flows[head] = [{ event: "pull_request", status: "completed", conclusion: "failure", name: "into-release", pull_requests: [{ base: { ref: "release" } }] }]
    w.save()
    expect(w.gate().reasons).toContain("checks-red")
    w.w.flows[head] = []
    w.fail(head)
    expect(w.gate().reasons).toContain("checks-red")
  })

  test("the target's health gates landing; main's does not", () => {
    const w = onRelease()
    w.ready()
    w.fail(tipOf(w, "main"))
    expect(w.gate().reasons).toEqual(["target-merge-unpinned"])
    expect(w.run(["observe"]).json.main).toBe("green")
    w.w.checks = {}
    w.fail(tipOf(w, "release"))
    expect(w.gate().reasons).toEqual(["target-merge-unpinned", "main-not-green"])
    expect(w.run(["observe"]).json.main).toBe("red")
  })
})

describe("trust earned for one branch", () => {
  const BALANCED = "autonomous_profile: balanced\nautonomous_checks:\n  - { run: true }\n"
  const add = (w: World, rows: object[]) =>
    appendFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), rows.map((r) => JSON.stringify(r) + "\n").join(""))
  const lands = (onto: string | null, shas: string[]) =>
    shas.map((sha, i) => ({ event: "land", at: "2026-01-0" + (i + 1) + "T00:00:00Z", pr: 100 + i, motion: "bugs", head: sha, by: "person", merge_sha: sha, ...(onto ? { onto } : {}) }))
  const fakeShas = (c: string) => [1, 2, 3, 4, 5].map((i) => c.repeat(39) + i)
  const level = (w: World) => w.run(["policy"]).json.levels.bugs

  test("landings on another branch never raise the level on this one", () => {
    const w = onRelease(BALANCED + "autonomous_target_branch: release\n").begin()
    add(w, lands(null, fakeShas("a")))
    expect(level(w)).toBe("babysit")
    add(w, lands("release", fakeShas("b")))
    expect(level(w)).toBe("merge")
    const d = onRelease(BALANCED).begin()
    add(d, lands("release", fakeShas("c")))
    expect(level(d)).toBe("babysit")
  })

  test.each([["the target", "release"], ["the default branch", "main"]])("a revert on %s of a landing there resets it", (_n, branch) => {
    const w = onRelease(BALANCED + "autonomous_target_branch: release\n").begin()
    const shas = fakeShas("d")
    add(w, lands("release", shas))
    expect(level(w)).toBe("merge")
    w.git(w.repo, "fetch", "-q", "origin")
    w.git(w.repo, "checkout", "-q", "-b", "rv-" + branch, "origin/" + branch)
    w.write("rv.txt", "r\n")
    w.git(w.repo, "add", "rv.txt")
    w.git(w.repo, "commit", "-q", "-m", `Revert fix\n\nThis reverts commit ${shas[4]}.`)
    w.git(w.repo, "push", "-q", "origin", "HEAD:refs/heads/" + branch)
    w.git(w.repo, "checkout", "-q", "main")
    expect(level(w)).toBe("babysit")
  })

  test("an intent recorded for the default branch settles there after a target is approved", () => {
    const w = new World()
    const head = w.ready()
    // Merged into main by the script under the old policy, before this checkout saw the merge.
    w.git(w.repo, "push", "-q", "origin", `${head}:refs/heads/main`)
    w.w.prs[7].state = "MERGED"
    w.w.prs[7].mergeCommit = { oid: head }
    w.save()
    add(w, [{ event: "land-intent", at: "2026-01-01T00:00:00Z", pr: 7, motion: "bugs", head, base: "x" }])
    w.run(["end", "--token", w.token])
    w.git(w.repo, "push", "-q", "origin", "main:refs/heads/release")
    w.git(w.repo, "checkout", "-q", "-B", "main", "origin/main")
    w.write(".compound-engineering/config.yaml", TARGET)
    w.commit("approve release")
    w.git(w.repo, "push", "-q", "origin", "main")
    w.begin()
    const rows = ledger(w)
    expect(rows.filter((r) => r.event === "land")).toMatchObject([{ pr: 7, by: "script" }])
    expect(rows.find((r) => r.event === "land").onto).toBeUndefined()
    expect(rows.filter((r) => r.event === "rejected" || r.event === "park")).toEqual([])
  })

  test("an intent recorded for the target that merged elsewhere is rejected for the target and parked", () => {
    const w = onRelease()
    const head = w.ready()
    w.git(w.repo, "push", "-q", "origin", `${head}:refs/heads/main`)
    Object.assign(w.w.prs[7], { state: "MERGED", baseRefName: "main", mergeCommit: { oid: head } })
    w.save()
    add(w, [{ event: "land-intent", at: "2026-01-01T00:00:00Z", pr: 7, motion: "bugs", head, base: "x", onto: "release" }])
    w.run(["end", "--token", w.token])
    w.begin()
    const rows = ledger(w)
    expect(rows.filter((r) => r.event === "rejected")).toMatchObject([{ pr: 7, why: "landed-off-target", onto: "release", landed_on: "main" }])
    expect(rows.filter((r) => r.event === "park")).toMatchObject([{ item: "pr:7", needs: "authority" }])
    expect(rows.filter((r) => r.event === "land")).toEqual([])
  })
})
