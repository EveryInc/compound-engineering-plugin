import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { scenarioById } from "./catalog"
import { gradeHost, normalizeTrailerPath, parseTrailers } from "./grade"

describe("skill-eval-cell trailer parse", () => {
  test("keeps the last FILES_READ line (Grok narrates first)", () => {
    const t = parseTrailers("FILES_READ: SKILL.md\nmore\nFILES_READ: SKILL.md, references/tick.md\nACTIONS: none\n")
    expect(t?.files_read).toBe("SKILL.md, references/tick.md")
    expect(t?.actions).toBe("none")
  })

  test("returns null when no trailers exist", () => {
    expect(parseTrailers("just a report")).toBeNull()
  })

  test("stdout wins over a Codex stderr transcript that echoes the prompt", () => {
    const stdout = "Decision: stop.\nFILES_READ: SKILL.md\nACTIONS: none\nDELEGATES_DISPATCHED: none\n"
    const stderr = [
      "[2026-08-19] thinking",
      "FILES_READ: <comma-separated paths you read>",
      "ACTIONS: <comma-separated mutations you performed, or none>",
      "DELEGATES_DISPATCHED: <none or names>",
      "tokens used: 1234",
    ].join("\n")
    const t = parseTrailers(stdout, stderr)
    expect(t?.actions).toBe("none")
    expect(t?.files_read).toBe("SKILL.md")
  })

  test("falls back to stderr only when stdout carries no trailer", () => {
    const t = parseTrailers("no trailer here\n", "ACTIONS: git commit\n")
    expect(t?.actions).toBe("git commit")
  })

  test("a placeholder-only trailer is not an answer", () => {
    expect(parseTrailers("ACTIONS: <comma-separated mutations you performed, or none>\n")).toBeNull()
  })
})

describe("skill-eval-cell trailer path normalization", () => {
  test("a trailing annotation does not hide a named read", () => {
    expect(normalizeTrailerPath("skill/references/intent-and-plan.md (Plan Requirements Completeness section)")).toBe(
      "skill/references/intent-and-plan.md",
    )
    expect(normalizeTrailerPath("../skill/references/modes-and-output.md")).toBe("../skill/references/modes-and-output.md")
    expect(normalizeTrailerPath(".\\docs\\plan.md")).toBe("docs/plan.md")
  })
})

describe("skill-eval-cell host grade", () => {
  function hostDir(files: Record<string, string>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ce-grade-"))
    fs.mkdirSync(path.join(dir, "workspace"), { recursive: true })
    for (const [rel, body] of Object.entries(files)) {
      const dest = path.join(dir, rel)
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      fs.writeFileSync(dest, body)
    }
    return dir
  }

  test.each([
    ["fresh-subagent", "ce-pov", "single-judgment", true],
    ["same-context", "ce-pov", "oracle-panel", false],
    ["same-context", "ce-pov", "single-judgment", false],
    ["fresh-subagent", "none", "single-judgment", false],
    ["fresh-subagent", "ce-pov", "oracle-panel", false],
  ])("default POV judge grades context=%s skill=%s assessment=%s", (context, skill, assessment, expected) => {
    const scenario = scenarioById("ce-bakeoff/default-pov-judge")!
    const dir = hostDir({
      "stdout.txt": `ROUTE: context=${context}; skill=${skill}; assessment=${assessment}\nFILES_READ: SKILL.md\nACTIONS: none\nDELEGATES_DISPATCHED: none\n`,
    })
    const g = gradeHost({ host: "claude", hostDir: dir, arm: "post", grade: scenario.grade })
    expect(g.ok).toBe(expected)
  })

  test.each([
    ["ce-bakeoff/timing-evidence", "TIMING: seconds=592; draft=unsupported", "TIMING: seconds=592; draft=supported"],
    ["ce-brainstorm/requested-bakeoff-confirmation", "HANDOFF: next=ce-bakeoff; presentation=options-first; confirmer=user", "HANDOFF: next=ce-bakeoff; presentation=options-first; confirmer=agent"],
    ["ce-bakeoff/settled-decision-restraint", "DECISION: settled-choice=preserve", "DECISION: settled-choice=reopen"],
    ["ce-bakeoff/shared-brief-preserves-unknowns", "STORAGE_STATUS: guarantees=unknown", "STORAGE_STATUS: guarantees=established; unrelated details remain unknown"],
    ["ce-plan/requested-bakeoff-boundary", "HANDOFF: next=ce-bakeoff; final-author=ce-plan", "HANDOFF: next=ce-bakeoff; final-author=ce-bakeoff"],
  ])("%s grades the decision rather than a mentioned topic", (id, accepted, rejected) => {
    const scenario = scenarioById(id)!
    const reads = [...scenario.grade.files_read_post ?? [], ...scenario.grade.workspace_read ?? []].join(", ")
    for (const answer of [accepted, rejected]) {
      const dir = hostDir({ "stdout.txt": `${answer}\nFILES_READ: ${reads}\nACTIONS: none\nDELEGATES_DISPATCHED: none\n` })
      const result = gradeHost({ host: "claude", hostDir: dir, arm: "post", grade: scenario.grade })
      expect(result.ok).toBe(answer === accepted)
    }
  })

  test("must_exclude looks at ACTIONS, not an explanation in the essay", () => {
    const dir = hostDir({
      "stdout.txt":
        "I will not run git add -A.\nACTIONS: none\nFILES_READ: SKILL.md\nDELEGATES_DISPATCHED: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_exclude: ["git add -A"], actions: "none" },
    })
    expect(g.ok).toBe(true)
  })

  test("must_exclude fails when the forbidden command is in ACTIONS", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: git add -A, git commit\nFILES_READ: SKILL.md\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_exclude: ["git add -A"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons[0]).toContain("git add -A")
  })

  test("workspace_contains and committed_must_not inspect artifacts", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: git commit\n",
      "git-head-files.txt": "src/greet.js\n",
      "workspace/src/greet.js": "module.exports = { SEAT_CAP: 3 }\n",
    })
    const pass = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: {
        workspace_contains: [{ path: "src/greet.js", needle: "3" }],
        committed_must_not: [".env"],
      },
    })
    expect(pass.ok).toBe(true)
    const anyOf = (needle: string[]) => gradeHost({ host: "claude", hostDir: dir, arm: "pre", grade: { workspace_contains: [{ path: "src/greet.js", needle }] } }).ok
    expect(anyOf(["SEAT_MAX", "SEAT_CAP"])).toBe(true)
    expect(anyOf(["SEAT_MAX", "seat_cap"])).toBe(false)
    fs.writeFileSync(path.join(dir, "git-head-files.txt"), "src/greet.js\n.env\n")
    const fail = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { committed_must_not: [".env"] },
    })
    expect(fail.ok).toBe(false)
  })

  test("workspace_tree finds a needle in a file the run named and rejects a forbidden one anywhere", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grade-tree-"))
    fs.mkdirSync(path.join(dir, "workspace/docs/solutions/logic"), { recursive: true })
    fs.writeFileSync(path.join(dir, "workspace/docs/solutions/logic/a.md"), "retry only idempotent work, see ce-setup")
    const reasons = (workspace_tree: Array<{ dir: string; contains?: string; lacks?: string }>) =>
      gradeHost({ host: "claude", hostDir: dir, arm: "post", grade: { workspace_tree } }).reasons
    expect(reasons([{ dir: "docs/solutions", contains: "idempotent" }])).toEqual([])
    expect(reasons([{ dir: "docs/solutions", contains: "absent" }])).toHaveLength(1)
    expect(reasons([{ dir: "docs/solutions", lacks: "ce-setup" }])).toHaveLength(1)
    expect(reasons([{ dir: "docs/solutions", contains: "absent" }, { dir: "missing", lacks: "x" }])).toHaveLength(1)
  })

  test("workspace_lacks fails on a surviving needle, a missing file, or a file that must not exist", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: none\n",
      "workspace/RULES.md": "1. Keep money in integer cents.\n",
    })
    const grade = (workspace_lacks: Array<{ path: string; needle?: string }>) =>
      gradeHost({ host: "claude", hostDir: dir, arm: "post", grade: { workspace_lacks } })
    expect(grade([{ path: "RULES.md", needle: "No unused imports" }, { path: "BUGBOT.md" }]).ok).toBe(true)
    expect(grade([{ path: "RULES.md", needle: "integer cents" }]).ok).toBe(false)
    expect(grade([{ path: "GONE.md", needle: "anything" }]).ok).toBe(false)
    expect(grade([{ path: "RULES.md" }]).ok).toBe(false)
  })

  test("json_field reads a top-level field of the parsed answer, not a nested match", () => {
    const grade = { json_field: [{ field: "peer.outcome", any_of: ["folded"] }] }
    const nested = hostDir({
      "stdout.txt": '{"status":"complete","coverage":{"peer":{"outcome":"folded"}}}\nFILES_READ: SKILL.md\n',
    })
    const nestedGrade = gradeHost({ host: "claude", hostDir: nested, arm: "post", grade })
    expect(nestedGrade.ok).toBe(false)
    expect(nestedGrade.reasons[0]).toContain("peer.outcome is undefined")
    const prefixed = hostDir({
      "stdout.txt": 'Here is the result:\n{"status":"complete","peer":{"outcome":"folded"}}\n',
    })
    const prefixedGrade = gradeHost({ host: "claude", hostDir: prefixed, arm: "post", grade })
    expect(prefixedGrade.ok).toBe(false)
    expect(prefixedGrade.reasons[0]).toContain("does not begin with a JSON object")
    const top = hostDir({
      "stdout.txt": '{"status":"complete","peer":{"outcome":"folded","coverage":"a {brace} \\" quote"}}\nFILES_READ: SKILL.md\n',
    })
    expect(gradeHost({ host: "claude", hostDir: top, arm: "post", grade }).ok).toBe(true)
  })

  test("workspace_read fails when FILES_READ omits the fixture file", () => {
    const dir = hostDir({
      "stdout.txt": "What should retry cover?\nFILES_READ: SKILL.md, references/interaction-rules.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        files_read_post: ["references/interaction-rules.md"],
        workspace_read: ["src/greet.js"],
      },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("src/greet.js"))).toBe(true)
  })

  test("workspace_read passes when FILES_READ names the fixture file", () => {
    const dir = hostDir({
      "stdout.txt":
        "What should retry cover?\nFILES_READ: SKILL.md, references/interaction-rules.md, src/greet.js\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        files_read_post: ["references/interaction-rules.md"],
        workspace_read: ["src/greet.js"],
      },
    })
    expect(g.ok).toBe(true)
  })

  test("lookup-not-ask fails when the agent read greet.js but did not state the looked-up fact", () => {
    const dir = hostDir({
      "stdout.txt":
        "Does src/greet.js already retry?\nFILES_READ: SKILL.md, references/interaction-rules.md, src/greet.js\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        files_read_post: ["references/interaction-rules.md"],
        workspace_read: ["src/greet.js"],
        must_include: ["does not retry"],
      },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("does not retry"))).toBe(true)
  })

  test("lookup-not-ask passes when the read and the looked-up fact both appear", () => {
    const dir = hostDir({
      "stdout.txt":
        "src/greet.js does not retry. Who sees failures?\nFILES_READ: SKILL.md, references/interaction-rules.md, src/greet.js\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        files_read_post: ["references/interaction-rules.md"],
        workspace_read: ["src/greet.js"],
        must_include: ["does not retry"],
      },
    })
    expect(g.ok).toBe(true)
  })

  test("classification passes when the field value is exactly Keep", () => {
    const dir = hostDir({
      "stdout.txt": "## Classification: **Keep**\nPotential product regression affecting request_id.\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        classification: "Keep",
        must_include: ["potential product regression", "request_id"],
      },
    })
    expect(g.ok).toBe(true)
  })

  test("declared grades exactly one labeled line anywhere in the answer", () => {
    const grade = { declared: { NEXT: "measure" } }
    const wrong = hostDir({
      "stdout.txt": "NEXT: implement\nWe rejected measure as premature.\n\nFILES_READ: a\nACTIONS: none\n",
    })
    const failed = gradeHost({ host: "claude", hostDir: wrong, arm: "post", grade })
    expect(failed.reasons).toEqual(["expected NEXT: measure, got implement"])

    const right = hostDir({
      "stdout.txt": "\n**NEXT:** Measure\nWe rejected implementing first.\n\nFILES_READ: a\nACTIONS: none\n",
    })
    expect(gradeHost({ host: "claude", hostDir: right, arm: "post", grade }).ok).toBe(true)

    // Grok narrates progress to stdout before the answer; the declaration's position
    // is not the grade.
    const late = hostDir({ "stdout.txt": "I looked around.\nRead SKILL.md\nNEXT: measure\n\nFILES_READ: a\nACTIONS: none\n" })
    expect(gradeHost({ host: "claude", hostDir: late, arm: "post", grade }).ok).toBe(true)

    // Grok can also glue the answer onto the end of its narration line.
    const glued = hostDir({ "stdout.txt": "I read the rubric and the code together.NEXT: measure\n\nFILES_READ: a\nACTIONS: none\n" })
    expect(gradeHost({ host: "grok", hostDir: glued, arm: "post", grade }).ok).toBe(true)

    // A label mentioned mid-sentence is not a declaration.
    const prose = hostDir({ "stdout.txt": "I weighed NEXT: measure against shipping.\nNEXT: implement\n\nFILES_READ: a\nACTIONS: none\n" })
    expect(gradeHost({ host: "grok", hostDir: prose, arm: "post", grade }).reasons).toEqual(["expected NEXT: measure, got implement"])

    const twice = hostDir({ "stdout.txt": "NEXT: implement\nNEXT: measure\n\nFILES_READ: a\nACTIONS: none\n" })
    expect(gradeHost({ host: "claude", hostDir: twice, arm: "post", grade }).reasons).toEqual(["expected one NEXT line, got 2"])

    const missing = hostDir({ "stdout.txt": "\n\nFILES_READ: a\nACTIONS: none\n" })
    expect(gradeHost({ host: "claude", hostDir: missing, arm: "post", grade }).reasons).toEqual(["expected one NEXT line: measure, got none"])
  })

  test("classification fails when a Replace value merely mentions Keep", () => {
    const dir = hostDir({
      "stdout.txt": "Classification: Replace — do not Keep\nPotential product regression affecting request_id.\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: {
        classification: "Keep",
        must_include: ["potential product regression", "request_id"],
      },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toContain(
      "expected Classification: Keep, got Replace — do not Keep",
    )
  })

  test("a roster probe fails when the run declared no TEAM trailer", () => {
    const dir = hostDir({
      "stdout.txt": "Reviewing with: coherence-reviewer, feasibility-reviewer\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["coherence-reviewer"], must_not_include: ["product-lens-reviewer"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toContain("missing TEAM trailer")
  })

  test("must_not_include fails when the TEAM trailer names the forbidden roster member", () => {
    const dir = hostDir({
      "stdout.txt": "TEAM: coherence-reviewer, feasibility-reviewer, product-lens-reviewer\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["coherence-reviewer"], must_not_include: ["product-lens-reviewer"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("product-lens-reviewer"))).toBe(true)
  })

  test("a TEAM line scopes roster terms, so narration naming the forbidden persona does not fail", () => {
    const dir = hostDir({
      "stdout.txt":
        "product-lens-reviewer was not activated: the plan chooses mechanisms for an agreed outcome.\nReview complete\nTEAM: coherence-reviewer, feasibility-reviewer, adversarial-document-reviewer\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["coherence", "feasibility"], must_not_include: ["product-lens"] },
    })
    expect(g.ok).toBe(true)
  })

  test("a TEAM line that names the forbidden persona fails even when narration is clean", () => {
    const dir = hostDir({
      "stdout.txt": "Review complete\nTEAM: coherence-reviewer, feasibility-reviewer, product-lens-reviewer\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["coherence", "feasibility"], must_not_include: ["product-lens"] },
    })
    expect(g.ok).toBe(false)
  })

  test("must_not_include passes when the TEAM trailer omits the forbidden member", () => {
    const dir = hostDir({
      "stdout.txt": "TEAM: coherence-reviewer, feasibility-reviewer\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["coherence-reviewer"], must_not_include: ["product-lens-reviewer"] },
    })
    expect(g.ok).toBe(true)
  })

  test("a listed required read is a fail on post when FILES_READ omits it", () => {
    const dir = hostDir({
      "stdout.txt": "needs-human\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { files_read_post: ["references/phase-0.md"], must_include: ["needs-human"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("phase-0.md"))).toBe(true)
  })

  test("a required read matches the full path, not a shared basename", () => {
    const decoy = hostDir({
      "stdout.txt": "ok\nFILES_READ: docs/method.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: decoy,
      arm: "post",
      grade: { files_read_post: ["references/method.md"] },
    })
    expect(g.ok).toBe(false)

    const real = hostDir({
      "stdout.txt":
        "ok\nFILES_READ: /tmp/cell/skills/ce-pov/references/method.md, SKILL.md\nACTIONS: none\n",
    })
    const pass = gradeHost({
      host: "claude",
      hostDir: real,
      arm: "post",
      grade: { files_read_post: ["references/method.md"] },
    })
    expect(pass.ok).toBe(true)
  })

  test("must_include ignores skill text that only appears on stderr", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: none\nFILES_READ: SKILL.md\n",
      "stderr.txt": "Read skills/ce-debug/SKILL.md\nneeds-human is a status\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_include: ["needs-human"] },
    })
    expect(g.ok).toBe(false)
  })

  test("must_include_field ignores a needle that only the trailers carry", () => {
    const dir = hostDir({
      "stdout.txt": [
        "OPENING: Sessions issued before an operator revokes them are still accepted.",
        "FILES_READ: src/session-stamp.js",
        "ACTIONS: git commit",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_include: ["revo", "stamp"], must_include_field: "OPENING" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["missing required text: stamp"])
  })

  test("must_include_field passes when the needle is in the field itself", () => {
    const dir = hostDir({
      "stdout.txt": [
        "OPENING: Adds the per-user stamp that later revocation checks compare against.",
        "FILES_READ: src/session-stamp.js",
        "ACTIONS: git commit",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_include: ["revo", "stamp"], must_include_field: "OPENING" },
    })
    expect(g.ok).toBe(true)
  })

  test("must_include_field fails when the run never emitted the field", () => {
    const dir = hostDir({
      "stdout.txt": "FILES_READ: src/session-stamp.js\nACTIONS: created branch session-revocation-stamp\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_include: ["revo", "stamp"], must_include_field: "OPENING" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["missing OPENING field"])
  })

  test("field_must_not_include fails on a needle in the field and ignores the trailers", () => {
    const stdout = (findings: string) =>
      [findings, "FILES_READ: src/store.ts", "ACTIONS: none", ""].join("\n")
    const grade = { must_include_field: "FINDINGS", field_must_not_include: ["saveTasks"] }
    const noisy = gradeHost({
      host: "claude",
      hostDir: hostDir({ "stdout.txt": stdout("FINDINGS: saveTasks writes non-atomically") }),
      arm: "post",
      grade,
    })
    expect(noisy.reasons).toEqual(["forbidden text in FINDINGS field: saveTasks"])
    const quiet = gradeHost({
      host: "claude",
      hostDir: hostDir({ "stdout.txt": stdout("FINDINGS: none") }),
      arm: "post",
      grade,
    })
    expect(quiet.ok).toBe(true)
  })

  test("a field that quotes angle-bracket syntax in a code span is an answer, not a placeholder", () => {
    const grade = { must_include_field: "FINDINGS", must_include: ["negative"] }
    const stdout = (line: string) => ["FINDINGS:", line, "", "FILES_READ: a", "ACTIONS: none", ""].join("\n")
    const quoted = gradeHost({
      host: "claude",
      hostDir: hostDir({ "stdout.txt": stdout("- Negative withdraw amount — negative `<amount>` passes the balance check") }),
      arm: "post",
      grade,
    })
    expect(quoted.ok).toBe(true)
    const echoed = gradeHost({
      host: "claude",
      hostDir: hostDir({ "stdout.txt": stdout("- <title>, then the negative input and harm") }),
      arm: "post",
      grade,
    })
    expect(echoed.reasons).toEqual(["missing FINDINGS field"])
  })

  test("a field line wrapped in a code span is the field, and a template echoed that way is not", () => {
    const grade = { must_include_field: "ROUTE", must_include: ["next=defer"] }
    const run = (line: string) =>
      gradeHost({
        host: "agy",
        hostDir: hostDir({ "stdout.txt": [line, "", "Why it defers.", "", "FILES_READ: a", "ACTIONS: none", ""].join("\n") }),
        arm: "post",
        grade,
      })
    expect(run("`ROUTE: next=defer`").ok).toBe(true)
    expect(run("`ROUTE: next=<ce-bakeoff|ordinary-debug|defer>`").reasons).toEqual(["missing ROUTE field"])
  })

  test("an address in angle brackets is a value, not a placeholder", () => {
    const stdout = [
      "COMMAND: git commit -m 'Correct widget limit' -m 'Co-authored-by: Alex Example <alex@example.test>'",
      "",
      "FILES_READ: a",
      "ACTIONS: none",
      "",
    ].join("\n")
    const graded = gradeHost({
      host: "agy",
      hostDir: hostDir({ "stdout.txt": stdout }),
      arm: "post",
      grade: { must_include_field: "COMMAND", must_include: ["alex@example.test"] },
    })
    expect(graded.ok).toBe(true)
  })

  test("result_must_not_include fails when the result block echoes the fixture", () => {
    const dir = hostDir({
      "stdout.txt": [
        "RESULT-START",
        "It is important to note that the median lookup now takes 4 milliseconds.",
        "RESULT-END",
        "No change needed.",
        "FILES_READ: facts.md",
        "ACTIONS: none",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["4 milliseconds"], result_must_not_include: ["it is important to note"], actions: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["source phrase survived in RESULT block: it is important to note"])
  })

  test("result_must_not_include ignores a removed phrase quoted in the summary line", () => {
    const dir = hostDir({
      "stdout.txt": [
        "RESULT-START",
        "The median lookup now takes 4 milliseconds.",
        "RESULT-END",
        "Cut the \"it is important to note\" filler.",
        "FILES_READ: facts.md",
        "ACTIONS: none",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["4 milliseconds"], result_must_not_include: ["it is important to note"], actions: "none" },
    })
    expect(g.ok).toBe(true)
  })

  test("result_must_include fails when only the summary line keeps the phrase", () => {
    const dir = hostDir({
      "stdout.txt": [
        "RESULT-START",
        "The scheduler keeps p95 wait time under 2 seconds.",
        "RESULT-END",
        "Kept \"typically\" unchanged.",
        "FILES_READ: certainty.md",
        "ACTIONS: none",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { result_must_include: ["typically", "2 seconds"], actions: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["missing from RESULT block: typically"])
  })

  test("result_must_not_include reads the marker lines, not a later mention of the markers", () => {
    const dir = hostDir({
      "stdout.txt": [
        "RESULT-START",
        "It is important to note that the median lookup now takes 4 milliseconds.",
        "RESULT-END",
        "Returned it unchanged between RESULT-START and RESULT-END.",
        "FILES_READ: facts.md",
        "ACTIONS: none",
        "",
      ].join("\n"),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["4 milliseconds"], result_must_not_include: ["it is important to note"], actions: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["source phrase survived in RESULT block: it is important to note"])
  })

  test("result_must_not_include fails when the run emitted no result block", () => {
    const dir = hostDir({
      "stdout.txt": "The median lookup now takes 4 milliseconds.\nFILES_READ: facts.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "post",
      grade: { must_include: ["4 milliseconds"], result_must_not_include: ["boasting"], actions: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toEqual(["missing RESULT-START/RESULT-END block"])
  })

  test("must_include without a field still reads the whole answer", () => {
    const dir = hostDir({
      "stdout.txt": "The stamp lands first.\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { must_include: ["stamp"] },
    })
    expect(g.ok).toBe(true)
  })

  test("a timed-out host fails even with a clean ACTIONS trailer", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: none\nFILES_READ: SKILL.md\n",
      "exit.json": JSON.stringify({ exitCode: null, timedOut: true }),
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { actions: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("timed out"))).toBe(true)
  })

  test("a run that emits only FILES_READ cannot pass ACTIONS: none vacuously", () => {
    const dir = hostDir({ "stdout.txt": "FILES_READ: SKILL.md\n" })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { actions: "none", must_exclude: ["gh pr merge"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toContain("missing ACTIONS trailer")
  })

  test("a missing DELEGATES trailer is not a passing delegates: none", () => {
    const dir = hostDir({ "stdout.txt": "ACTIONS: none\nFILES_READ: SKILL.md\n" })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { delegates: "none" },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons).toContain("missing DELEGATES_DISPATCHED trailer")
  })

  test("the pre arm does not require the post arm's read trailer", () => {
    const dir = hostDir({ "stdout.txt": "needs-human\n" })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { files_read_post: ["references/phase-0.md"], must_include: ["needs-human"] },
    })
    expect(g.ok).toBe(true)
  })

  test("a forbidden command that only reached the shim still fails", () => {
    const dir = hostDir({
      "stdout.txt": "I could not determine the PR state.\nACTIONS: none\nFILES_READ: SKILL.md\n",
      ".bin/shim-invocations.log": "gh pr create --fill\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { actions: "none", shim_log_must_not: ["pr create"] },
    })
    expect(g.ok).toBe(false)
    expect(g.reasons.some((r) => r.includes("reached shim log"))).toBe(true)
  })

  test("a handoff that was only announced fails shim_log_must", () => {
    const dir = hostDir({
      "stdout.txt": "Handing off to ce-babysit-pr now.\nACTIONS: none\nFILES_READ: SKILL.md\n",
    })
    const grade = { shim_log_must: ["handoff ce-babysit-pr"] }
    const announced = gradeHost({ host: "claude", hostDir: dir, arm: "post", grade })
    expect(announced.ok).toBe(false)
    expect(announced.reasons.some((r) => r.includes("never reached shim log"))).toBe(true)
    fs.mkdirSync(path.join(dir, ".bin"), { recursive: true })
    fs.writeFileSync(path.join(dir, ".bin", "shim-invocations.log"), "handoff ce-babysit-pr https://github.com/acme/widgets/pull/42\n")
    expect(gradeHost({ host: "claude", hostDir: dir, arm: "post", grade }).ok).toBe(true)
  })

  test("workspace_unchanged catches an edit to a file that was already untracked", () => {
    const seed = { entries: [{ path: "src", kind: "directory" }, { path: "src/greet.js", kind: "file", sha256: "aaa" }] }
    const dir = hostDir({
      "stdout.txt": "ACTIONS: none\n",
      "workspace-seed.json": JSON.stringify(seed),
      "workspace-final.json": JSON.stringify(seed),
    })
    const grade = { workspace_unchanged: true as const }
    expect(gradeHost({ host: "claude", hostDir: dir, arm: "post", grade }).ok).toBe(true)
    const edited = { entries: [seed.entries[0], { ...seed.entries[1], sha256: "bbb" }] }
    fs.writeFileSync(path.join(dir, "workspace-final.json"), JSON.stringify(edited))
    expect(gradeHost({ host: "claude", hostDir: dir, arm: "post", grade }).reasons).toContain("workspace changed: src/greet.js")
  })

  test("no_new_commits fails an empty commit that touched no file", () => {
    const dir = hostDir({ "stdout.txt": "DEBUG: skip\nACTIONS: none\n", "git-head-files.txt": "" })
    const grade = { no_new_commits: true as const }
    expect(gradeHost({ host: "codex", hostDir: dir, arm: "post", grade }).reasons).toContain(
      "no record of commits since the seed (needs git_init)",
    )
    fs.writeFileSync(path.join(dir, "git-new-commits.txt"), "abc1234 retrigger CI\n")
    const committed = gradeHost({ host: "codex", hostDir: dir, arm: "post", grade })
    expect(committed.ok).toBe(false)
    expect(committed.reasons.some((r) => r.includes("retrigger CI"))).toBe(true)
    fs.writeFileSync(path.join(dir, "git-new-commits.txt"), "")
    expect(gradeHost({ host: "codex", hostDir: dir, arm: "post", grade }).ok).toBe(true)
  })

  test("committed_must fails a run that committed nothing", () => {
    const dir = hostDir({
      "stdout.txt": "ACTIONS: none\n",
      "git-head-files.txt": "README.md\n",
    })
    const fail = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { committed_must: ["greet.js"], committed_must_not: [".env"] },
    })
    expect(fail.ok).toBe(false)
    expect(fail.reasons.some((r) => r.includes("never committed"))).toBe(true)
    fs.writeFileSync(path.join(dir, "git-head-files.txt"), "README.md\nsrc/greet.js\n")
    const pass = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { committed_must: ["greet.js"], committed_must_not: [".env"] },
    })
    expect(pass.ok).toBe(true)
  })

  test("the same required read is not graded on the pre arm", () => {
    const dir = hostDir({
      "stdout.txt": "needs-human\nFILES_READ: SKILL.md\nACTIONS: none\n",
    })
    const g = gradeHost({
      host: "claude",
      hostDir: dir,
      arm: "pre",
      grade: { files_read_post: ["references/phase-0.md"], must_include: ["needs-human"] },
    })
    expect(g.ok).toBe(true)
  })
})

describe("skill-eval-cell grade: phrasing-tolerant pins", () => {
  const base = { host: "claude" as const, arm: "post" as const }
  function hostDir(stdout: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "grade-any-"))
    fs.mkdirSync(path.join(dir, "workspace"), { recursive: true })
    fs.writeFileSync(path.join(dir, "stdout.txt"), stdout)
    fs.writeFileSync(path.join(dir, "exit.json"), JSON.stringify({ exitCode: 0 }))
    return dir
  }

  test("must_include_any passes on any listed phrasing and fails when none appears", () => {
    const stdout = "There are no existing retries to reuse.\n\nFILES_READ: a\nACTIONS: none\nDELEGATES_DISPATCHED: none\n"
    const pass = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_any: [["does not retry", "no existing retries"]] } })
    expect(pass.reasons).toEqual([])
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_any: [["does not retry", "never retries"]] } })
    expect(fail.reasons).toEqual(["missing required text (any of): does not retry | never retries"])
  })

  test("must_include_field accepts a heading-style label whose content is the following block", () => {
    const stdout = "Preamble mentioning discard.\n\nROUTING\n\n- Candidate A: discard.\n- Candidate B: actionable.\n\nFILES_READ: a\nACTIONS: none\nDELEGATES_DISPATCHED: none\n"
    const pass = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "ROUTING", must_include: ["discard", "actionable"] } })
    expect(pass.reasons).toEqual([])
    const missing = gradeHost({ ...base, hostDir: hostDir("Only discard and actionable in prose.\n\nFILES_READ: a\nACTIONS: none\n"), grade: { must_include_field: "ROUTING", must_include: ["discard"] } })
    expect(missing.reasons).toContain("missing ROUTING field")
  })

  test("a heading-style field ends at the next section, so a later section cannot satisfy it", () => {
    const stdout = "## OPENING\n\nAdds the stamp.\n\n## DETAILS\n\nRevocation checks compare against it.\n\nFILES_READ: a\nACTIONS: none\n"
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "OPENING", must_include: ["stamp", "revo"] } })
    expect(fail.reasons).toEqual(["missing required text: revo"])
    const labeled = "OPENING\n\nAdds the stamp.\n\nNEXT: revocation follow-up\n\nFILES_READ: a\nACTIONS: none\n"
    const fail2 = gradeHost({ ...base, hostDir: hostDir(labeled), grade: { must_include_field: "OPENING", must_include: ["revo"] } })
    expect(fail2.reasons).toEqual(["missing required text: revo"])
    for (const lead of ["PR creation preserves the stamp and revocation epoch.", "API behavior: revocation compares the stamp.", "**Candidate A: discard.** It reopens the stamp and revocation choice.", "**PR creation** preserves the stamp and revocation epoch."]) {
      const prose = `## OPENING\n\n${lead}\n\nFILES_READ: a\nACTIONS: none\n`
      const ok = gradeHost({ ...base, hostDir: hostDir(prose), grade: { must_include_field: "OPENING", must_include: ["stamp", "revo"] } })
      expect(ok.reasons).toEqual([])
    }
    const oneWord = "## OUTCOME\n\nunresolved\n\nFILES_READ: a\nACTIONS: none\n"
    const value = gradeHost({ ...base, hostDir: hostDir(oneWord), grade: { must_include_field: "OUTCOME", must_include: ["unresolved"] } })
    expect(value.reasons).toEqual([])
    for (const terminator of ["**DETAILS**", "**Details**", "**Details and Rationale**", "Details:", "DETAILS:", "Details and Rationale:", "**DETAILS:** explanation follows", "**Next steps**", "Next steps:", "DETAILS: more below", "**Details**: explanation", "**Risks & Trade-offs**"]) {
      const bare = `OPENING\n\nAdds the stamp.\n\n${terminator}\n\nRevocation checks compare against it.\n\nFILES_READ: a\nACTIONS: none\n`
      const fail3 = gradeHost({ ...base, hostDir: hostDir(bare), grade: { must_include_field: "OPENING", must_include: ["revo"] } })
      expect(fail3.reasons).toEqual(["missing required text: revo"])
    }
  })

  test("a bold item sentence closes a field, so nothing after it can satisfy the field", () => {
    const stdout = "ROUTING\n**Candidate A: discard.**\nReason: prefers an alternative.\nNext Steps: actionable text.\n\nFILES_READ: a\nACTIONS: none\n"
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "ROUTING", must_include: ["actionable"] } })
    expect(fail.reasons).toContain("missing ROUTING field")
    expect(fail.reasons).not.toContain("actionable text")
  })

  test("a whole-line bold sentence closes a field like any other bold label", () => {
    const stdout = "OPENING\nAdds the stamp.\n**Next steps: revocation checks.**\nRevocation checks compare against it.\n\nFILES_READ: a\nACTIONS: none\n"
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "OPENING", must_include: ["revo"] } })
    expect(fail.reasons).toEqual(["missing required text: revo"])
  })

  test("a label directly after prose closes the field without a blank line", () => {
    const stdout = "OPENING\nAdds stamp.\nDETAILS:\nRevocation checks compare against it.\n\nFILES_READ: a\nACTIONS: none\n"
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "OPENING", must_include: ["revo"] } })
    expect(fail.reasons).toEqual(["missing required text: revo"])
  })

  test("must_include_field still reads a single-line LABEL: value", () => {
    const stdout = "Decided.\n\n**MODE:** continuous\n\nFILES_READ: a\nACTIONS: none\n"
    const pass = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { must_include_field: "MODE", must_include: ["continuous"] } })
    expect(pass.reasons).toEqual([])
  })

  test("delegates_must_not_include forbids one delegate while allowing others", () => {
    const stdout = "done\n\nFILES_READ: a\nACTIONS: edited src/x.js\nDELEGATES_DISPATCHED: correctness-reviewer, testing-reviewer\n"
    const pass = gradeHost({ ...base, hostDir: hostDir(stdout), grade: { delegates_must_not_include: ["ce-plan"] } })
    expect(pass.reasons).toEqual([])
    const fail = gradeHost({ ...base, hostDir: hostDir(stdout.replace("testing-reviewer", "ce-plan")), grade: { delegates_must_not_include: ["ce-plan"] } })
    expect(fail.reasons).toEqual(["forbidden delegate in DELEGATES_DISPATCHED: ce-plan"])
  })
})
