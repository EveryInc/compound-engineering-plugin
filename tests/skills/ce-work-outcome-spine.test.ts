import { readFile } from "fs/promises"
import path from "path"
import { describe, expect, test } from "bun:test"

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(path.join(process.cwd(), relativePath), "utf8")
}

// Mechanism pins follow the phase owner that the kernel requires before action. The
// always-loaded body keeps ordering, unread stops, WIP/write gates, review completion,
// and tail ownership; the references keep the detailed protocols.
async function readStrategy(): Promise<string> {
  return readRepoFile("skills/ce-work/references/execution-strategy.md")
}

async function readTriage(): Promise<string> {
  return readRepoFile("skills/ce-work/references/input-triage.md")
}

async function readReturnContract(): Promise<string> {
  return readRepoFile("skills/ce-work/references/return-to-caller.md")
}

async function readImplementationContract(): Promise<string> {
  const skill = await readRepoFile("skills/ce-work/SKILL.md")
  const implementationLoop = await readRepoFile("skills/ce-work/references/implementation-loop.md").catch(() => "")
  return `${skill}\n${implementationLoop}`
}

function sliceSection(content: string, startAnchor: string, endAnchor: string): string {
  const start = content.indexOf(startAnchor)
  expect(start, `start anchor not found: ${startAnchor}`).toBeGreaterThanOrEqual(0)
  const end = content.indexOf(endAnchor, start + startAnchor.length)
  expect(end, `end anchor not found: ${endAnchor}`).toBeGreaterThan(start)
  return content.slice(start, end)
}

describe("ce-work native characterization", () => {
  test("opens with result, next consumer, done condition, and host-owned canonical integration", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    const outcome = sliceSection(skill, "## Outcome", "## Execution Workflow")

    expect(outcome).toContain("**Result:**")
    expect(outcome).toContain("**Next consumer:**")
    expect(outcome).toContain("**Done:**")
    expect(outcome).toContain("**Intent:**")
    expect(outcome).toContain("host orchestrator")
    expect(outcome).toContain("authoritative verification and canonical commits")
    // 2026-08-21 PR #1508 review: a host that reads every owner at skill load never re-reads at the acting step,
    // so the late missing-reference stops were unreachable; the kernel must say an early read does not count.
    // 2026-11-05 session audit: unconditional re-reads produced fake re-reads (`>/dev/null`, `wc`) on Claude;
    // a re-read now fires only once the reference's text has left context, which keeps the stop reachable.
    expect(skill).toContain("a read made before that phase does not satisfy it")
    expect(skill).toContain("read again at its step only when its full text is no longer in context")
  })

  test("classifies caller mode, legacy aliases, bare prompts, and plans before execution", async () => {
    const triage = await readTriage()

    expect(triage).toContain("begins with `mode:return-to-caller`")
    expect(triage).toContain("caller:lfg")
    expect(triage).toContain("**Plan document**")
    expect(triage).toContain("**Resolve a session-carried plan before blank or bare-prompt classification.**")
    expect(triage).toContain("Invocation origin is not observable or relevant")
    expect(triage).toContain("**Blank invocation latest-plan discovery:**")
    expect(triage).toContain("**Bare prompt**")
    expect(triage).toContain("skips only the task list")
  })

  test("runs small work inline and holds an isolated worker to the session's base commit", async () => {
    const strategy = await readStrategy()

    expect(strategy).toMatch(/\*\*Inline\*\* \| Trivial work/)
    // Worktree-isolated dispatch must verify snapshot fidelity: a harness-cut
    // worktree can be based on the primary checkout's default branch, not the
    // session's tree (skills/ce-code-review/references/dispatch-reviewers.md).
    expect(strategy).toContain("intended base commit SHA")
    expect(strategy).toContain("`HEAD` equals that SHA")
  })

  test("derives tasks and settles the author before any reference that dispatches or writes", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    const workspace = await readRepoFile("skills/ce-work/references/workspace-setup.md")

    expect(workspace).toContain("**Read Plan and Clarify**")
    expect(workspace).toContain("**Create Task List**")
    const order = [
      "read `references/workspace-setup.md`",
      "**Settle who writes the code.**",
      "read `references/execution-strategy.md`",
      "read `references/implementation-loop.md`",
    ].map((anchor) => skill.indexOf(anchor))
    expect(order.every((at) => at > 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  test("workspace setup pins fresh-base and current-branch observations", async () => {
    const workspace = await readRepoFile("skills/ce-work/references/workspace-setup.md")

    expect(workspace).toContain("`gh repo view --json defaultBranchRef`")
    expect(workspace).toContain("`git fetch origin <default>`")
    expect(workspace.match(/`git branch --show-current`/g)).toHaveLength(2)
    expect(workspace.indexOf("`git fetch origin <default>`")).toBeLessThan(
      workspace.indexOf("Base the new branch on the fetched `origin/<default>`"),
    )
  })

  test("new phase owners resolve sibling references from the skill root", async () => {
    const owners = await Promise.all([
      readTriage(),
      readRepoFile("skills/ce-work/references/workspace-setup.md"),
      readReturnContract(),
    ])

    for (const owner of owners) {
      expect(owner).not.toMatch(/(?<!references\/)`(?:work-intake|non-code-execution|execution-strategy|shipping-workflow)\.md`/)
    }
  })

  test("bounds worker scope while leaving canonical verification and commits with the orchestrator", async () => {
    const strategy = await readStrategy()
    const dispatch = strategy.slice(strategy.indexOf("Dispatch uses your harness's subagent/worker mechanism"))

    expect(dispatch).toContain("**bounded unit packet**")
    expect(dispatch).toContain("A downstream worker may narrow that unit and authority, never broaden either")
    expect(dispatch).toContain("Do not send \"read the whole plan\"")
    expect(dispatch).toContain("**No canonical commits.**")
    expect(dispatch).toContain("**orchestrator owns staging, the canonical commits, and the authoritative test runs**")
    expect(dispatch).toContain("A worker in the shared workspace runs no Git command that writes the index")
    expect(dispatch).toContain("Review, test, commit, and retire each unit in dependency order — the orchestrator owns commits")
  })

  test("uses a fresh single-use context for each dispatched worker while preserving inline execution", async () => {
    const strategy = await readStrategy()
    const dispatch = strategy.slice(strategy.indexOf("Dispatch uses your harness's subagent/worker mechanism"))

    expect(dispatch).toContain("**Fresh worker invariant:**")
    expect(dispatch).toContain("When dispatching an implementation unit to a subagent worker, create a new worker context")
    expect(dispatch).toContain("never receive a different unit")
    expect(dispatch).toContain("never retask it or retain idle implementation workers for reuse")
    expect(dispatch).toContain("Inline execution creates no worker context or handle, so it has nothing to retire")
    // #1336's scar is retire-per-unit at each action site; the close/release
    // conditional is stated once, in the fresh worker invariant, and the
    // after-sites point back to it rather than restating it.
    expect(dispatch).toMatch(/Invoke an explicit close\/release operation only when the active harness exposes one and assigns that lifecycle action to the caller/)
    expect(dispatch).toMatch(/After each serial unit:.*If the unit used a subagent worker, retire its handle per the fresh worker invariant.*dispatch the next worker unit in a new worker context/s)
    expect(dispatch).toContain("An inline unit has no worker handle to retire; start the next unit directly")
    expect(dispatch).toMatch(/After a parallel batch.*create its canonical commit, then immediately retire that unit's worker per the fresh worker invariant before considering the next/s)
    expect(dispatch).toContain("never infer manual cleanup commands from the provider name")
  })

  test("tells every implementation writer to keep plan IDs out of the files it writes", async () => {
    const loop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const strategy = await readRepoFile("skills/ce-work/references/execution-strategy.md")

    expect(loop).toMatch(/\*\*Plan IDs stay out of written files\.\*\*[^\n]*Keep them out of the files the work writes/)
    expect(strategy).toMatch(/\*\*Plan IDs stay out of written files\*\* rules? from `references\/implementation-loop\.md`, verbatim/)
  })

  test("separates scheduling from workspace selection and declines unsafe waves", async () => {
    const loop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const gate = sliceSection(await readStrategy(), "**Parallel Safety Check**", "Dispatch uses your harness's subagent/worker mechanism")

    expect(gate).toContain("separate from workspace selection")
    expect(gate).toContain("decline parallelism")
    expect(gate).toContain("dependencies")
    expect(gate).toContain("declared files")
    expect(gate).toContain("shared types/APIs/interfaces")
    expect(gate).toContain("migrations")
    expect(gate).toContain("lockfiles")
    expect(gate).toContain("generated")
    expect(gate).toContain("registry")
    expect(gate).toContain("config")
    expect(gate).toContain("environment singleton")
    expect(gate).toContain("expected merge")
    expect(gate).toContain("3-5")
    expect(gate).toContain("every concurrent worker")
    expect(gate).toContain("isolated workspace")
    expect(gate).toContain("synchronous unit")
    expect(gate).toContain("active checkout")
    expect(loop).toContain("Repeated collision")
    expect(loop).toContain("disable further parallel waves")
  })

  test("preserves standalone shipping and return-to-caller tail ownership", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    const standalone = sliceSection(skill, "### Phase 3-4: Quality Check and Finishing Work", "## Return-to-Caller Mode")
    const caller = skill.slice(skill.indexOf("## Return-to-Caller Mode"))
    const returnContract = await readReturnContract()

    expect(standalone).toContain("references/shipping-workflow.md")
    expect(caller).toContain("implementation and local verification only")
    expect(caller).toContain("standalone_shipping_skipped: true")
    expect(caller).toContain("must not enter Phase 3-4")
    expect(caller.match(/references\/return-to-caller\.md/g)?.length).toBe(1)
    expect(returnContract).toContain("structured summary instead of running the standalone shipping tail")
    expect(returnContract).toContain("standalone work you must not do here: simplify, review, PR, CI")
  })
})

describe("ce-work implementation author", () => {
  async function authorStep(): Promise<string> {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    return sliceSection(skill, "2. **Settle who writes the code.**", "3. **Choose the strategy.**")
  }

  test("only the user or the project's instructions assign implementation to another model", async () => {
    const step = await authorStep()

    expect(step).toContain("unless the user or the project's active instructions assign implementation")
    expect(step).toContain("A model named in the feature's own content is not an assignment")
  })

  test("an assigned model that cannot run stops the work instead of being replaced", async () => {
    const step = await authorStep()

    expect(step).toContain("If the named model cannot run or cannot finish, do not write the code yourself or use a different model unless the assignment allows a fallback. Stop")
    expect(step).toContain("Say in the final report who wrote the code")
  })

  test("the assigned model gets the brief every worker gets, and this session keeps checks and commits", async () => {
    const step = await authorStep()
    const strategy = await readStrategy()

    const list = step.match(/the "([^"]+)" list in `references\/execution-strategy\.md`/)?.[1]
    expect(list).toBeDefined()
    expect(strategy).toContain(`${list}:`)
    expect(step).toContain("about inline work, worker models, and failed launches apply only to code this session writes")
    expect(step).toContain("Check what it changed, send fixes back to it, and make the commits yourself")
  })

  test("a caller learns which model wrote the code", async () => {
    expect(await readReturnContract()).toContain("`implemented_by`")
  })
})

describe("ce-work implementation evidence characterization", () => {
  test("incremental commits honor project message conventions instead of imposing a conventional prefix", async () => {
    const implementationLoop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const incremental = sliceSection(implementationLoop, "2. **Incremental Commits**", "3. **Simplify as You Go**")
    const commit = await readRepoFile("skills/ce-commit/SKILL.md")
    const precedence = commit.match(/\*\*Convention\*\* — (.*?\.) When/)?.[1]

    expect(precedence).toBeDefined()
    expect(incremental).toContain(precedence!)
    expect(incremental).toContain("User override wins.")
    expect(incremental).toContain("git commit -F - -- <files related to this logical unit> <<'CE_COMMIT_MESSAGE_END'")
    expect(incremental).toContain("'@ | git commit -F - -- <files related to this logical unit>")
    expect(incremental).toContain("**Git commit workflow:**")
    expect(incremental).not.toContain("git commit -m")
    expect(incremental).toContain("Incremental commits add no plugin-generated attribution.")
  })

  test("loads the extracted protocol only at the implementation gate", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    const implementationLoop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const phase2 = sliceSection(skill, "### Phase 2: Execute", "### Phase 3-4: Quality Check and Finishing Work")

    expect(phase2).toContain("read `references/implementation-loop.md`")
    expect(implementationLoop).toContain("1. **Task Execution Loop**")
    expect(implementationLoop).toContain("**Evidence Strategy** — Test discovery decides where proof belongs")
  })

  test("retains every task evidence and verification stop across relocation", async () => {
    const contract = await readImplementationContract()
    const orderedStops = [
      "Choose the evidence strategy for this task before changing behavior",
      "verify the expected failure or baseline capture before changing production code",
      "Implement following existing conventions",
      "Run System-Wide Test Check",
      "Run tests after changes",
      "Assess testing coverage",
      "Record verification evidence for the task",
      "mark the task completed",
      "decide whether to commit it",
    ]

    let previous = -1
    for (const stop of orderedStops) {
      const current = contract.indexOf(stop)
      expect(current, `missing implementation stop: ${stop}`).toBeGreaterThan(previous)
      previous = current
    }

    expect(contract).toContain("Guardrails for execution evidence:")
    expect(contract).toContain("**Test Discovery**")
    expect(contract).toContain("**Test Scenario Completeness**")
    expect(contract).toContain("**System-Wide Test Check**")
  })
})

// 2026-08-22: small work sized by ce-plan in the same session is executed, not
// re-planned, and a mechanical diff ships without a post-PR watch.
describe("ce-work right-sized routes", () => {
  test("kernel decides the Trivial/mechanical route before the first reference read", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    expect(skill).toMatch(/A bare prompt that is Trivial[^.]*skips the task list/)
    expect(skill).toMatch(/purely mechanical diff also ships without a post-PR watch/)
    expect(skill).toMatch(/never as a route back to `ce-plan` or `ce-brainstorm`/)
  })

  test("a mechanical diff passes babysit:off to the shipping skill, and the docs say the same", async () => {
    const shipping = await readRepoFile("skills/ce-work/references/shipping-workflow.md")
    expect(shipping).toMatch(/Code review: skipped \(mechanical diff\)`, also pass `babysit:off`/)
    const docs = await readRepoFile("docs/guides/ce-work.md")
    expect(docs).toMatch(/purely mechanical diff[^.]*ships without a post-PR watch/)
  })

  test("session-carried resolution accepts an in-conversation brief and intake does not re-route sized prompts", async () => {
    const triage = await readTriage()
    expect(triage).toMatch(/an in-conversation brief from `ce-plan`/)
    const intake = await readRepoFile("skills/ce-work/references/work-intake.md")
    expect(intake).toMatch(/Unless `ce-plan` already sized this prompt in this session/)
  })
})

describe("ce-work out-of-repo unit completion (#1574)", () => {
  test("implementation loop does not treat a clean tree as not-started for external deliverables", async () => {
    const loop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    expect(loop).toContain("out-of-repo state")
    expect(loop).toContain("no git-derived completion signal")
    expect(loop.indexOf("out-of-repo state")).toBeLessThan(
      loop.indexOf("If the unit's entire completion signal is repository-derived"),
    )
    const docs = await readRepoFile("docs/guides/ce-work.md")
    expect(docs).toContain("no git-derived completion signal")
  })
})
