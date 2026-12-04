import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, World } from "../helpers/afg-world"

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
  test("a ready PR into the approved branch lands there, pinned to its head, and main is untouched", () => {
    const w = onRelease()
    const main = tipOf(w, "main")
    expect(w.run(["policy"]).json).toMatchObject({ active: true, autonomous_target_branch: "release" })
    const head = w.ready()
    expect(w.gate()).toMatchObject({ allowed: true, base: tipOf(w, "release") })
    expect(w.land(7, head).json.landed).toBe(7)
    expect(w.writes()).toEqual([["pr", "merge", "7", "-R", "o/r", "--squash", "--match-head-commit", head]])
    expect(tipOf(w, "release")).toBe(head)
    expect(tipOf(w, "main")).toBe(main)
    const rows = ledger(w)
    expect(rows.filter((r) => r.event === "land")).toMatchObject([{ pr: 7, onto: "release", by: "script" }])
    expect(rows.filter((r) => r.event === "receipt").every((r) => r.onto === "release")).toBe(true)
    expect(w.run(["observe"]).json).toMatchObject({ default_branch: "main", landing_branch: "release" })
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
    expect(w.gate().reasons).toEqual(["behind", "test-missing", "review-missing"])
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

  test("a PR retargeted while it merges is not a landing, and the owner hears of it", () => {
    const w = onRelease()
    const head = w.ready()
    w.w.retarget_on_merge = "main"
    w.save()
    expect(w.land(7, head).json).toMatchObject({ reasons: ["landed-off-target"], landed_on: "main" })
    expect(w.run(["digest"]).json.land).toEqual([])
    const rows = ledger(w)
    expect(rows.filter((r) => r.event === "rejected")).toMatchObject([{ pr: 7, why: "landed-off-target", onto: "release" }])
    expect(rows.filter((r) => r.event === "park")).toMatchObject([{ item: "pr:7", needs: "authority", why: "landed-off-target" }])
  })

  test("rules and the merge queue are read on the target, not the default branch", () => {
    const w = onRelease()
    w.ready()
    w.w.rules_error_on = ["main"]
    w.save()
    expect(w.gate().allowed).toBe(true)
    w.w.rules_error_on = ["release"]
    w.save()
    expect(w.gate().reasons).toEqual(["rules-unreadable"])
    w.w.rules_error_on = []
    w.w.queues = { release: { id: "q" }, main: null }
    w.save()
    expect(w.gate().reasons).toEqual(["merge-queue"])
    expect(w.calls().filter((c) => c[1]?.includes("/rules/branches/")).every((c) => c[1]!.includes("/branches/release?"))).toBe(true)
  })

  test("CI on the target decides: its own failures deny, another base's runs do not count", () => {
    const w = onRelease()
    const head = w.ready()
    w.w.flows[head] = [{ event: "pull_request", status: "completed", conclusion: "failure", name: "into-main", pull_requests: [{ base: { ref: "main" } }] }]
    w.save()
    expect(w.gate().allowed).toBe(true)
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
    expect(w.gate().allowed).toBe(true)
    expect(w.run(["observe"]).json.main).toBe("green")
    w.w.checks = {}
    w.fail(tipOf(w, "release"))
    expect(w.gate().reasons).toEqual(["main-not-green"])
    expect(w.run(["observe"]).json.main).toBe("red")
  })
})
