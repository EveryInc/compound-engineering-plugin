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

    expect(strategy).toContain("Run every other unit inline in this context")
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

    expect(strategy).toContain("**bounded unit packet**")
    expect(strategy).toContain("A downstream worker may narrow that unit and authority, never broaden either")
    expect(strategy).toContain("Do not send \"read the whole plan\"")
    expect(strategy).toContain("No canonical commits: this session makes the commits and runs the authoritative tests")
    // #1598: a shared-workspace worker that writes the index corrupts its siblings' work.
    expect(strategy).toContain("let no worker write the git index")
    expect(strategy).toContain("wait for the whole batch to finish before you test or commit any of it")
    // #1383: one rejected optional argument collapsed a whole batch of dispatches into inline work.
    expect(strategy).toContain("Correct a rejected call once, and queue a unit refused for capacity until a slot frees")
    // #2044: a worker never sees the conversation, so limits the plan lacks must travel in the brief.
    expect(strategy).toContain("The user's stated limits from this run that bear on the unit, in the user's words")
  })

  test("gives each dispatched worker one unit and never reuses it", async () => {
    expect(await readStrategy()).toContain("Give each worker one unit, and never send a finished worker a different one")
  })

  test("tells every implementation writer to keep plan IDs out of the files it writes", async () => {
    const loop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const build = sliceSection(loop, "## What to build", "## Proof")

    // Workers get "What to build" verbatim, so the rule reaches them only while it stays in that section.
    expect(build).toMatch(/\*\*Plan IDs stay out of written files\.\*\*[^\n]*Keep them out of the files the work writes/)
    expect(await readStrategy()).toContain("The **What to build** and **Proof** sections of `references/implementation-loop.md`, verbatim")
  })

  test("runs units in parallel only when nothing they need or write is shared", async () => {
    const strategy = await readStrategy()
    const gate = sliceSection(strategy, "Units are independent only when", "**Workspaces.**")

    for (const surface of ["types", "migrations", "lockfiles", "generated output", "registries", "config", "dev server"]) {
      expect(gate).toContain(surface)
    }
    expect(strategy).toContain("stop dispatching in parallel and finish the affected units serially")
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
    const incremental = sliceSection(implementationLoop, "## Commits", "## Report")

    expect(incremental).toContain(
      "match project commit conventions already in context; else match the recent log pattern; else conventional commits",
    )
    expect(incremental).toContain("User override wins.")
    expect(incremental).toContain("git commit -F - -- <files related to this logical unit> <<'CE_COMMIT_MESSAGE_END'")
    expect(incremental).toContain("'@ | git commit -F - -- <files related to this logical unit>")
    expect(incremental).not.toContain("git commit -m")
    expect(incremental).toContain("Incremental commits add no plugin-generated attribution.")
  })

  test("loads the extracted protocol only at the implementation gate", async () => {
    const skill = await readRepoFile("skills/ce-work/SKILL.md")
    const implementationLoop = await readRepoFile("skills/ce-work/references/implementation-loop.md")
    const phase2 = sliceSection(skill, "### Phase 2: Execute", "### Phase 3-4: Quality Check and Finishing Work")

    expect(phase2).toContain("read `references/implementation-loop.md`")
    expect(implementationLoop).toContain("Read this before the first implementation write")
  })

  test("asks for proof that can fail, recorded while it can still be observed", async () => {
    const proof = sliceSection(await readImplementationContract(), "## Proof", "## UI work")

    expect(proof).toContain("see it fail for the expected reason before changing production code")
    // #2078: a behavior held by two guards passes its test with either one deleted.
    expect(proof).toContain("the test fails when each guard alone is removed")
    // #1779: tests that restate the code or assert internal calls cannot fail for a real regression.
    expect(proof).toContain("It proves nothing when its expected value comes from the code under test")
    expect(proof).toContain("**Record verification evidence for each unit as you go**")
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
