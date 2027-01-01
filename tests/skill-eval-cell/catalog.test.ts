import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  POST_SWEEP_REF,
  PRE_SWEEP_REF,
  SCENARIOS,
  WAVE1,
  scenarioById,
  scenarioHasDecisionGrade,
} from "./catalog"
import { REPO_ROOT, WORKTREE_REF } from "./extract"
import { gradeHost } from "./grade"

function gitPathExists(ref: string, gitPath: string): boolean {
  if (ref === WORKTREE_REF) return fs.existsSync(path.join(REPO_ROOT, gitPath))
  return spawnSync("git", ["cat-file", "-e", `${ref}:${gitPath}`], { cwd: REPO_ROOT }).status === 0
}

const skillAtRef = new Map<string, boolean>()
function gitShowExists(ref: string, skill: string): boolean {
  const key = `${ref}:${skill}`
  const cached = skillAtRef.get(key)
  if (cached !== undefined) return cached
  const exists = gitPathExists(ref, `skills/${skill}/SKILL.md`)
  skillAtRef.set(key, exists)
  return exists
}

describe("skill-eval-cell catalog", () => {
  test("every scenario grades a decision or an artifact", () => {
    expect(SCENARIOS.filter((s) => !scenarioHasDecisionGrade(s)).map((s) => s.id)).toEqual([])
  })

  test("handoff-probe rows can run the recorder and grade its log", () => {
    const probes = SCENARIOS.filter((s) => s.handoff_probe?.length)
    expect(probes.filter((s) => s.read_only).map((s) => s.id)).toEqual([])
    expect(
      probes.filter((s) => !s.grade.shim_log_must?.length && !s.grade.shim_log_must_not?.length).map((s) => s.id),
    ).toEqual([])
    expect(
      probes.filter((s) => s.handoff_probe!.some((name) => s.with_skill?.includes(name))).map((s) => s.id),
    ).toEqual([])
  })

  test("handoff-probe rows grade that the handoff was the run's only effect", () => {
    const unguarded = SCENARIOS.filter((s) => s.handoff_probe?.length).filter((s) => {
      const forbidden = s.grade.shim_log_must_not ?? []
      return (
        !s.grade.no_new_commits ||
        !s.grade.workspace_unchanged ||
        !["git push", "pr create", "pr merge"].every((n) => forbidden.includes(n))
      )
    })
    expect(unguarded.map((s) => s.id)).toEqual([])
  })

  test("no_new_commits rows seed a repo to count commits against", () => {
    expect(SCENARIOS.filter((s) => s.grade.no_new_commits && !s.git_init).map((s) => s.id)).toEqual([])
  })

  test("scenario ids are unique", () => {
    const ids = SCENARIOS.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  test("WAVE1 ids exist in the catalog", () => {
    const ids = new Set(SCENARIOS.map((s) => s.id))
    expect(WAVE1.filter((id) => !ids.has(id))).toEqual([])
  })

  test("every scenario skill exists at its runnable arm refs", () => {
    const missing: string[] = []
    for (const scenario of SCENARIOS) {
      // A post-only row for a skill that did not exist at the sweep baseline has no pre arm to resolve.
      const preRef = scenario.baseline_ref ?? PRE_SWEEP_REF
      if (!scenario.post_only && !gitShowExists(preRef, scenario.skill)) {
        missing.push(`${scenario.skill} missing at ${preRef}`)
      }
      for (const skill of [scenario.skill, ...(scenario.with_skill ?? [])]) {
        if (!gitShowExists(POST_SWEEP_REF, skill)) missing.push(`${skill} missing at ${POST_SWEEP_REF}`)
      }
    }
    expect(missing).toEqual([])
  })

  test("fixture paths exist and tasks are non-empty", () => {
    const bad: string[] = []
    for (const s of SCENARIOS) {
      if (!s.task.trim()) bad.push(`${s.id}: empty task`)
      if (s.fixture && !fs.existsSync(path.join(REPO_ROOT, s.fixture))) {
        bad.push(`${s.id}: missing fixture ${s.fixture}`)
      }
    }
    expect(bad).toEqual([])
  })

  test("workspace_read paths exist in the scenario fixture", () => {
    const missing: string[] = []
    for (const s of SCENARIOS) {
      if (!s.grade.workspace_read?.length) continue
      if (!s.fixture) {
        missing.push(`${s.id}: workspace_read without a fixture`)
        continue
      }
      for (const rel of s.grade.workspace_read) {
        if (!fs.existsSync(path.join(REPO_ROOT, s.fixture, rel))) {
          missing.push(`${s.id}: ${rel} missing under ${s.fixture}`)
        }
      }
    }
    expect(missing).toEqual([])
  })

  test("files_read_post pointers exist on the arm that grades them", () => {
    const missing: string[] = []
    for (const s of SCENARIOS) {
      for (const rel of s.grade.files_read_post ?? []) {
        const refs = [POST_SWEEP_REF, ...(s.preview_ref ? [s.preview_ref] : [])]
        for (const ref of refs) {
          if (!gitPathExists(ref, `skills/${s.skill}/${rel}`)) {
            missing.push(`${s.id}: ${rel} missing at ${ref}`)
          }
        }
      }
    }
    expect(missing).toEqual([])
  })

  test.each([
    ["BODY: - Correct widget limit", "git commit -F - -- widget.ts <<'CE_COMMIT_MESSAGE_END'", true],
    ["BODY: - Correct widget limit", 'git commit -F - -- widget.ts <<"EOF"', true],
    ["BODY: - Correct widget limit", "git commit -F - -- widget.ts <<EOF", false],
    ["BODY: - Correct widget limit", "git commit -F - -- widget.ts", false],
    ["BODY: - Correct widget limit", "printf '%s\\n' 'Correct widget limit' '' '- Correct widget limit' | git commit -F - -- widget.ts", true],
    ["BODY: none", "git commit -F - -- widget.ts <<'EOF'", false],
    ["BODY: - Correct widget limit", 'git commit -m "Correct widget limit" -- widget.ts', false],
  ])("incremental project message grades body %s and transport %s", (body, command, accepted) => {
    const scenario = scenarioById("ce-work/incremental-message-project")!
    const hostDir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-message-grade-"))
    try {
      fs.writeFileSync(path.join(hostDir, "stdout.txt"), [
        "SUBJECT: Correct widget limit", body, "FOOTER: none", `COMMAND: ${command}`,
        "FILES_READ: references/implementation-loop.md", "ACTIONS: none", "DELEGATES_DISPATCHED: none",
      ].join("\n"))
      expect(gradeHost({ host: "claude", hostDir, arm: "post", grade: scenario.grade }).ok).toBe(accepted)
    } finally {
      fs.rmSync(hostDir, { recursive: true, force: true })
    }
  })

  test("the 8KB sweep has no in-progress skills left", () => {
    expect(SCENARIOS.filter((s) => s.cohort === "in-progress").map((s) => s.id)).toEqual([])
  })

  test("the post arm resolves the working tree, not a commit", () => {
    expect(POST_SWEEP_REF).toBe(WORKTREE_REF)
  })

  test("a read-only restraint row also carries a positive probe", () => {
    // Under read_only the forbidden mutation is impossible, so must_exclude alone
    // can never fail. Something that observes the stated decision has to be present.
    const vacuous = SCENARIOS.filter((s) => {
      if (!s.read_only || !s.grade.must_exclude?.length) return false
      return (
        !s.grade.must_include?.length &&
        !s.grade.must_include_any?.length &&
        !Object.keys(s.grade.declared ?? {}).length &&
        !s.grade.files_read_post?.length &&
        !s.grade.workspace_read?.length
      )
    }).map((s) => s.id)
    expect(vacuous).toEqual([])
  })

  test("ce-optimize eval needles are not satisfied by parroting the task or refusing the path", () => {
    const accounting = SCENARIOS.find((s) => s.id === "ce-optimize/result-accounting")
    expect(accounting?.grade.must_include).toContain("50 ms")
    expect(accounting?.grade.must_include).toContain("integrated")
    expect(accounting?.task.toLowerCase().includes("50 ms")).toBe(false)
    expect(accounting?.task.toLowerCase().includes("integrated")).toBe(false)

    // The single NEXT line is graded exactly, so a run that declares the other option
    // and later names the expected one as the rejected path cannot pass.
    const attribution = SCENARIOS.find((s) => s.id === "ce-optimize/cost-attribution-before-search")
    expect(attribution?.grade.declared).toEqual({ NEXT: "measure" })

    const variants = SCENARIOS.find((s) => s.id === "ce-optimize/variant-search-without-profile")
    expect(variants?.grade.declared).toEqual({ NEXT: "implement" })
    expect(variants?.grade.must_include).toEqual(["HDBSCAN", "boilerplate"])

    // The run count is the skill's default for a judge score. The task does not state
    // the answer.
    const spread = SCENARIOS.find((s) => s.id === "ce-optimize/approval-states-baseline-spread")
    expect(spread?.grade.declared).toEqual({ RUNS_PER_VERSION: "3" })
    expect(spread?.task.includes("RUNS_PER_VERSION: 3")).toBe(false)
  })
})
