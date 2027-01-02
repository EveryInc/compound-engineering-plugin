import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { rmSync, mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Asked } from "../helpers/afg-preference"
import { cleanup, HANDS_OFF, ME } from "../helpers/afg-world"

// A person's saved answer beside the settings files, and what holds a run to what it began with.
setDefaultTimeout(60_000)
afterAll(cleanup)

const DIRECT = HANDS_OFF + "autonomous_landing: direct\n"
const shared = (team: string | null = null, local?: string) => new Asked(team, local).access(true, ["teammate"]) as Asked

describe("beside a settings file", () => {
  test.each([
    ["an empty profile", null, "autonomous_profile:\n"], ["a partial local file", null, "autonomous_motions: [bugs]\n"],
    ["a malformed local file", null, "autonomous_profile hands-off\n"], ["an empty committed profile", "autonomous_profile:\n", undefined],
  ] as const)("%s is never read as no settings", (_n, team, local) => {
    const w = shared(team, local)
    const before = w.policy()
    w.set("pr")
    expect(before.active).toBe(false)
    expect(w.policy()).toEqual(before)
    expect(w.show().ask).toBeNull()
  })

  test("commented lines are no settings", () => {
    const w = shared("# autonomous_profile: hands-off\n")
    w.set("pr")
    expect(w.policy()).toMatchObject({ active: true, source: "saved answer" })
  })

  test.each([["as committed", undefined], ["tightened locally", "autonomous_profile: balanced\n"]])("open pull requests caps a hands-off file %s", (_n, local) => {
    const w = shared(HANDS_OFF, local)
    const before = w.policy()
    expect(before.levels.bugs).not.toBe("pr")
    w.set("pr")
    const after = w.policy()
    expect(after.levels).toEqual({ "main-red": "pr", bugs: "pr", backlog: "pr", stack: "pr" })
    const { saved, levels, ...rest } = after
    const { levels: _, ...was } = before
    expect(rest).toEqual(was)
    expect(saved.answer).toBe("pr")
  })

  test("work of a kind the file only lets runs report is not published", () => {
    const w = shared(HANDS_OFF + "autonomous_overrides:\n  - { motion: stack, max: report }\n")
    w.set("pr")
    w.begin()
    const job = w.job().job
    const sha = w.work("fix")
    expect(w.t("adopt", "--job", job, "--sha", sha).json.reasons).toBeUndefined()
    expect(w.publish({ job, sha }, "fix").reasons).toEqual(["level-report"])
  })

  test("it caps work that lands straight on the default branch, which stays unpublished", () => {
    const w = shared(DIRECT)
    w.set("pr")
    w.begin()
    const job = w.job().job
    const sha = w.work("fix")
    w.t("adopt", "--job", job, "--sha", sha)
    expect(w.t("direct", "--sha", sha, "--job", job).json.reasons).toContain("level-below-merge")
  })

  test.each([HANDS_OFF, DIRECT])("prepare a branch stops a run from landing or opening anything", (team) => {
    const w = shared(team)
    w.set("branch")
    expect(w.run(["begin"]).json.mode).toBe("contribute")
    expect(w.policy().levels.stack).toBe("pr")
  })

  test("merge changes nothing, and nothing changes a local file that is the whole policy", () => {
    const w = shared(HANDS_OFF)
    const before = w.policy()
    w.set("merge")
    expect(w.policy()).toEqual(before)
    const mine = shared(null, HANDS_OFF)
    const was = mine.policy()
    expect(mine.set("pr").json.reasons).toEqual(["settings-decide"])
    mkdirSync(path.dirname(mine.file), { recursive: true })
    writeFileSync(mine.file, `answer: pr\nlogin: ${ME}\nwhole_repository: false\ntarget: o/r\npush: o/r\n`)
    expect(mine.policy()).toEqual(was)
    expect(mine.show().ask).toBeNull()
  })

  test("one that cannot be read stops the run, and removing it restores the file", () => {
    const w = shared(HANDS_OFF)
    const before = w.policy()
    w.set("pr")
    writeFileSync(w.file, "answer: p")
    expect(w.policy()).toMatchObject({ active: false, reason: "preference-unreadable" })
    expect(w.run(["begin"]).json).toMatchObject({ token: null, reason: "preference-unreadable" })
    w.run(["preference", "--remove"])
    expect(w.policy()).toEqual(before)
  })
})

describe("a run keeps to what it began with", () => {
  const running = () => {
    const w = shared()
    w.set("pr")
    w.begin()
    return w
  }
  test.each([
    ["the answer", (w: Asked) => writeFileSync(w.file, w.saved()!.replace('"pr"', '"merge"'))],
    ["its removal", (w: Asked) => rmSync(w.file)],
    ["the settings", (w: Asked) => { w.write(".compound-engineering/config.yaml", HANDS_OFF); w.push(".compound-engineering/config.yaml") }],
    ["a local file", (w: Asked) => w.write(".compound-engineering/config.local.yaml", HANDS_OFF)],
  ])("when %s changes, it can only end", (_n, change) => {
    const w = running()
    change(w)
    const r = w.t("heartbeat")
    expect([r.code, r.json.error]).toEqual([3, expect.stringContaining("settings-changed")])
    expect(w.t("end").json).toEqual({ ended: true })
  })

  test("nothing changes an answer while it runs", () => {
    const w = running()
    expect(w.set("merge").json.reasons).toEqual(["run-active"])
    expect(w.run(["preference", "--remove"]).json.reasons).toEqual(["run-active"])
    w.t("end")
    expect(w.set("merge").code).toBe(0)
    expect(w.run(["begin"]).json.mode).toBe("act")
  })

  test("a run under settings alone is not touched by an answer that changes nothing", () => {
    const w = shared(HANDS_OFF)
    w.begin()
    mkdirSync(path.dirname(w.file), { recursive: true })
    writeFileSync(w.file, `answer: merge\nlogin: ${ME}\nwhole_repository: false\ntarget: o/r\npush: o/r\n`)
    expect(w.t("heartbeat").json).toEqual({ held: true })
  })
})
