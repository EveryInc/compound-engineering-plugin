import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { existsSync } from "node:fs"
import { cleanup, HANDS_OFF, ME, store, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

// What a person with a settings file has, whole, so that a key added, dropped or changed for them shows here.
const DEFAULTS = {
  active: true,
  allowance: { enforced: true, state: "none" },
  autonomous_babysit_authors: [], autonomous_checks: [], autonomous_ci: "required", autonomous_ignored_checks: [], autonomous_jobs_per_hour: null,
  autonomous_judges: [], autonomous_landing: "pull-request", autonomous_landing_steps: [], autonomous_merge_method: null,
  autonomous_motions: ["main-red", "bugs", "backlog", "stack"], autonomous_open_pr_cap: 5, autonomous_overrides: [], autonomous_rules: [],
  autonomous_target_branch: null, autonomous_trusted_authors: [], contract: null, jobs_left: null, landing: "pull-request", rules: [],
}
const every = (level: string) => ({ "main-red": level, bugs: level, backlog: level, stack: level })

// A run, another person's issue that main already fixes, and an own tested and reviewed change.
function decide(w: World) {
  const policy = w.run(["policy"]).json
  const begun = w.run(["begin"]).json
  w.token = begun.token ?? "none"
  const history = existsSync(store(w))
  w.w.issues["1"] = { number: 1, user: { login: "someone" }, state: "open" }
  w.save()
  const fixed = w.git(w.repo, "rev-parse", "origin/main")
  const close = w.run(["close", "--token", w.token, "--kind", "issue", "--number", "1", "--as", "fixed", "--evidence", `commit:${fixed}`, "--comment", "x".repeat(30)]).json
  const job = w.run(["job", "--token", w.token, "--motion", "stack", "--what", "x", "--opens-pr"]).json
  const head = w.pr(7, { "app.rb": "two\n" }, { login: ME })
  w.run(["adopt", "--token", w.token, "--job", job.job ?? "none", "--pr", "7", "--head", head])
  w.run(["test", "--token", w.token, "--pr", "7"])
  w.run(["review", "--token", w.token, "--pr", "7"], w.reviewJson(head))
  const gate = w.gate()
  return { policy, mode: begun.mode, reason: begun.reason, history, closes: close.closed ?? close.reasons, lands: gate.allowed || gate.reasons, job: job.reasons ?? "started" }
}

describe("settings files decide as they always have", () => {
  test.each<[string, string | null, string | undefined, any, any]>([
    ["committed hands-off", HANDS_OFF, undefined,
      { ...DEFAULTS, source: "default branch", autonomous_profile: "hands-off", autonomous_ci: "if-running", autonomous_checks: [{ run: "true" }], autonomous_trusted_authors: ["dependabot[bot]"], levels: every("merge") },
      { mode: "act", history: true, closes: "issue:1", lands: true, job: "started" }],
    ["committed, tightened by a local file", HANDS_OFF, "autonomous_profile: cautious\n",
      { ...DEFAULTS, source: "default branch, tightened by config.local.yaml", autonomous_profile: "cautious", autonomous_checks: [{ run: "true" }], autonomous_trusted_authors: ["dependabot[bot]"], levels: every("pr") },
      { mode: "act", history: true, closes: ["level-pr"], lands: ["level-pr"], job: "started" }],
    ["a local file alone", null, "autonomous_profile: balanced\nautonomous_checks:\n  - { run: true }\n",
      { ...DEFAULTS, source: "config.local.yaml", autonomous_profile: "balanced", autonomous_checks: [{ run: "true" }], levels: every("babysit") },
      { mode: "act", history: true, closes: "issue:1", lands: ["level-babysit"], job: "started" }],
    ["committed direct landing", HANDS_OFF + "autonomous_landing: direct\n", undefined,
      { ...DEFAULTS, source: "default branch", autonomous_profile: "hands-off", autonomous_ci: "if-running", autonomous_checks: [{ run: "true" }], autonomous_trusted_authors: ["dependabot[bot]"], autonomous_landing: "direct", landing: "direct", levels: every("merge") },
      { mode: "act", history: true, closes: "issue:1", lands: ["lands-directly"], job: "started" }],
  ])("%s", (_name, team, local, policy, decided) => {
    const w = new World(team, local)
    w.w.permission = "admin"
    expect(decide(w)).toEqual({ policy, reason: undefined, ...decided })
  })

  const bare = { active: false, reason: "no-profile" }
  const malformed = (detail: string) => ({ active: false, reason: "policy-malformed", detail })
  test.each<[string, string | null, string | undefined, any]>([
    ["a committed profile without a value", "autonomous_profile:\n", undefined, bare],
    ["a committed file without a profile", "autonomous_jobs_per_hour: 3\n", undefined, malformed("config.yaml sets autonomous_* keys without autonomous_profile")],
    ["a local file without a profile", null, "autonomous_jobs_per_hour: 3\n", bare],
    ["a local profile without a value", null, "autonomous_profile:\n", bare],
    ["a local key nobody knows", null, "autonomous_mood: good\n", malformed("config.local.yaml:1: unknown key autonomous_mood")],
    ["settings that are only comments", "# autonomous_profile: balanced\n", "# autonomous_profile: balanced\n", bare],
  ])("%s runs nothing and keeps no history", (_name, team, local, policy) => {
    const w = new World(team, local)
    const off = [policy.reason]
    expect(decide(w)).toEqual({ policy, mode: "report-only", reason: policy.reason, history: false, closes: off, lands: off, job: off })
  })

  test("without a contract, settings still give a run to an account that cannot push", () => {
    const w = new World()
    w.w.repo_facts = { allow_squash_merge: true, permissions: { push: false } }
    w.save()
    expect(w.run(["begin"]).json.mode).toBe("act")
  })
})
