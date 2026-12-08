import { readFile } from "fs/promises"
import path from "path"
import { describe, expect, test } from "bun:test"

// Cross-skill contract parity for ce-babysit-pr's delegation seams. These tokens are protocol
// shared between a producer skill and a consumer skill; a rename or drop on one side alone breaks
// the loop silently (babysit mis-parses a ce-debug status, or references a trajectory field
// pr-snapshot no longer emits). Each assertion below fails under exactly that one-sided drift.
//
// Sensitivity note: presence/exact-set based. It catches renames and drops (the drift that
// actually happens); a field added to BOTH sides in the same change is in sync and intentionally
// does not fail. The emitter-set check additionally catches an emitter-only addition.

async function readRepoFile(relativePath: string): Promise<string> {
  return readFile(path.join(process.cwd(), relativePath), "utf8")
}

const BABYSIT_BODY = "skills/ce-babysit-pr/SKILL.md"
const WATCH_LOOP = "skills/ce-babysit-pr/references/watch-loop.md"
const STACK = "skills/ce-babysit-pr/references/stack.md"
const BRANCH_CURRENCY = "skills/ce-babysit-pr/references/branch-currency.md"
// The always-loaded body is capped at Codex's 8000-byte prompt budget, so most of the contract text
// lives in references the skill loads at the point of use. Contract greps run against the whole
// corpus (body + references); the "always-loaded body pins" block below asserts the few rules that
// must be in the window without a reference read.
const BABYSIT_REFERENCES = [
  "references/envelope.md",
  "references/setup.md",
  "references/tick.md",
  "references/branch-currency.md",
  "references/stack.md",
  "references/settle.md",
  "references/pipeline.md",
  "references/report.md",
  "references/watch-loop.md",
  "references/intake.md",
  "references/takeover.md",
].map((rel) => `skills/ce-babysit-pr/${rel}`)

async function readBabysit(): Promise<string> {
  const parts = await Promise.all([BABYSIT_BODY, ...BABYSIT_REFERENCES].map(readRepoFile))
  return parts.join("\n")
}
const CEDEBUG_PIPELINE = "skills/ce-debug/references/pipeline-mode.md"

describe("pr-snapshot emits agent-read payloads compactly", () => {
  // The agent reads a snapshot every tick. Pretty-printing it spent ~31% of the payload
  // (6,473 -> 4,453 bytes on a 6-thread / 14-check / 5-comment PR) on whitespace nothing
  // reads. The persisted state file is the deliberate exception: it costs no agent tokens
  // and a human debugging a stuck watch reads it.
  test("stdout is compact; the on-disk state file stays indented", async () => {
    const script = await readRepoFile("skills/ce-babysit-pr/scripts/pr-snapshot")
    expect(script).toContain('print(json.dumps(result, separators=(",", ":")))')
    expect(script).not.toMatch(/print\(json\.dumps\([^)]*indent=2/)
    expect(script).toContain('json.dump(box["state"], tmp, indent=2)')
  })
})

const CERESOLVE = "skills/ce-resolve-pr-feedback/SKILL.md"
const CERESOLVE_FULL_MODE = "skills/ce-resolve-pr-feedback/references/full-mode.md"
const CERESOLVE_PIPELINE = "skills/ce-resolve-pr-feedback/references/pipeline-mode.md"
const CERESOLVE_RUBRIC = "skills/ce-resolve-pr-feedback/references/evaluation-rubric.md"
const COMMIT_PUSH_HANDOFF = "skills/ce-commit-push-pr/references/apply-and-handoff.md"
const LFG_SHIPPING_TAIL = "skills/lfg/references/shipping.md"
const PR_SNAPSHOT = "skills/ce-babysit-pr/scripts/pr-snapshot"

const NEEDS_HUMAN_RESIDUAL_FIELDS = [
  "quoted_feedback",
  "investigation",
  "decision_reason",
  "options",
  "recommendation",
  "thread_urls",
]

// ce-debug's pipeline-mode structured return. babysit branches on this exact set (Step 2 step 5)
// and warns "do not invent infra-retry/stale" — so both the vocabulary and the ban are protocol.
const CEDEBUG_STATUS = ["fixed-and-pushed", "fixed-not-pushed", "diagnosed-no-fix", "flaky-infra", "needs-human"]

// pr-snapshot's trajectory block (emitted by _update_trajectory). The subset each consumer cites
// by name is protocol for that consumer: rename a field in the emitter and the citation dangles.
const TRAJECTORY_FIELDS = [
  "check_recur_max",
  "recurring_checks",
  "unresolved_threads",
  "unresolved_series",
  "unresolved_trend",
  "new_threads_this_tick",
  "stream_alternations",
  "heads_since_progress",
  "invariant_rounds",
]
const BABYSIT_TRAJECTORY_REFS = [
  "check_recur_max",
  "recurring_checks",
  "unresolved_trend",
  "new_threads_this_tick",
  "stream_alternations",
  "heads_since_progress",
  "invariant_rounds",
]
const CERESOLVE_TRAJECTORY_REFS = ["unresolved_trend", "new_threads_this_tick", "invariant_rounds"]

function emittedTrajectoryKeys(script: string): string[] {
  const fn = script.slice(script.indexOf("def _update_trajectory"))
  const retStart = fn.indexOf("return {")
  const block = fn.slice(retStart, fn.indexOf("\n    }", retStart))
  return [...block.matchAll(/"([a-z_]+)":/g)].map((m) => m[1])
}

describe("ce-babysit-pr cross-skill contract parity", () => {
  test("ce-debug pipeline resolves the commit format from project conventions", async () => {
    const producer = await readRepoFile(CEDEBUG_PIPELINE)
    const projectConventions = producer.indexOf("project's commit message conventions already in context")
    const recentLog = producer.indexOf("recent log pattern")
    const conventionalCommits = producer.indexOf("conventional commits")
    expect(projectConventions).toBeGreaterThan(-1)
    expect(recentLog).toBeGreaterThan(projectConventions)
    expect(conventionalCommits).toBeGreaterThan(recentLog)
    expect(producer).toContain("User override wins.")
    expect(producer).not.toContain("Commit the fix (`fix(ci): <summary>` for a CI failure, else `fix: <summary>`)")
  })

  test("a check blocked by a repository setting is re-run alone after the fix, not left parked (#1889)", async () => {
    const setup = await readRepoFile("skills/ce-babysit-pr/references/setup.md")
    const tick = await readRepoFile("skills/ce-babysit-pr/references/tick.md")
    expect(setup).toContain("--jq .allow_auto_merge")
    const settingClass = tick.split("\n").find((line) => line.includes("**Blocked by a repository setting or permission**"))
    expect(settingClass).toContain("`needs-human`")
    expect(settingClass).toContain("gh run rerun --job <databaseId>")
  })

  test("ce-debug pipeline return-status enum agrees between producer and babysit consumer", async () => {
    const [producer, consumer] = await Promise.all([readRepoFile(CEDEBUG_PIPELINE), readBabysit()])
    for (const status of CEDEBUG_STATUS) {
      expect(producer, `ce-debug must still emit '${status}'`).toContain(status)
      expect(consumer, `babysit must still branch on '${status}'`).toContain(status)
    }
    // The ban babysit states must remain true of the producer, or the warning is stale.
    expect(producer).not.toContain("infra-retry")
    expect(consumer).toContain("do not invent `infra-retry`")
  })

  // An audited pipeline run (2026-11-04) pushed a fix and emitted no return; babysit improvised.
  test("a ce-debug pass with no return is an ordinary red residual, not a guessed outcome", async () => {
    const tick = await readRepoFile("skills/ce-babysit-pr/references/tick.md")
    const debugLine = tick.split("\n").find((line) => line.includes("**Real test/build failure**"))
    expect(debugLine).toMatch(/ends without that return[^\n]*`diagnosed-no-fix`/)
  })

  test("ce-debug pipeline fixes nothing when an open PR elsewhere already fixes the bug", async () => {
    const producer = await readRepoFile(CEDEBUG_PIPELINE)
    expect(producer).toMatch(/on a branch other than the one you are fixing/)
    // babysit treats diagnosed-no-fix as a red residual; a needs-human residual would park it.
    expect(producer).toMatch(/`diagnosed-no-fix`[^\n]*otherwise `summary` does/)
  })

  test("ce-debug's pipeline signal proposal reaches babysit's run recap", async () => {
    const [producer, tick, report] = await Promise.all([
      readRepoFile(CEDEBUG_PIPELINE),
      readRepoFile("skills/ce-babysit-pr/references/tick.md"),
      readRepoFile("skills/ce-babysit-pr/references/report.md"),
    ])
    expect(producer).toContain('"prevention_signal":')
    expect(tick).toContain("`prevention_signal`")
    expect(report).toContain("`prevention_signal`")
  })

  test("pr-snapshot emits exactly the canonical trajectory field set", async () => {
    const keys = emittedTrajectoryKeys(await readRepoFile(PR_SNAPSHOT))
    expect(keys.sort()).toEqual([...TRAJECTORY_FIELDS].sort())
  })

  test("the delegated-mutation exclusion boundary is stated at all three ends of the chain", async () => {
    // Babysit passes a bounded target-fixer scope whose exclusions
    // (never rebase/force-push/merge/approve) the delegates must honor. Babysit may separately own
    // a confirmed manager's post-push transaction; that exception must never leak into a child.
    // 'rebase' and 'force-push' are specific enough to canary the exclusion block; 'merge' is not
    // (merge-ready / merge conflict are ordinary prose here).
    const [babysit, cedebug, ceresolve] = await Promise.all([
      readBabysit(),
      readRepoFile(CEDEBUG_PIPELINE),
      readRepoFile(CERESOLVE),
    ])
    for (const [name, text] of [["babysit", babysit], ["ce-debug", cedebug], ["ce-resolve", ceresolve]] as const) {
      expect(text, `${name} must state the 'rebase' exclusion`).toContain("rebase")
      expect(text, `${name} must state the 'force-push' exclusion`).toContain("force-push")
    }
  })

  test("every trajectory field cited in consumer prose is one pr-snapshot actually emits", async () => {
    const script = await readRepoFile(PR_SNAPSHOT)
    const emitted = new Set(emittedTrajectoryKeys(script))
    const [babysit, ceresolve] = await Promise.all([readBabysit(), readRepoFile("skills/ce-resolve-pr-feedback/references/pipeline-mode.md")])
    for (const field of BABYSIT_TRAJECTORY_REFS) {
      expect(emitted.has(field), `babysit cites '${field}' but pr-snapshot no longer emits it`).toBe(true)
      expect(babysit).toContain(field)
    }
    for (const field of CERESOLVE_TRAJECTORY_REFS) {
      expect(emitted.has(field), `ce-resolve cites '${field}' but pr-snapshot no longer emits it`).toBe(true)
      expect(ceresolve).toContain(field)
    }
  })

  test("babysit's default mode is a self-sustaining in-session watch backed by pr-snapshot watch", async () => {
    // The self-initiation contract: babysit does NOT do one tick and hand back a resume command by
    // default; it backgrounds the token-free change-detector and stays in-session, woken by a sentinel.
    const [babysit, script] = await Promise.all([readBabysit(), readRepoFile(PR_SNAPSHOT)])
    expect(babysit, "must describe the self-sustaining in-session watch").toMatch(/self-sustaining[, ]+in-session watch/i)
    expect(babysit, "must invoke the pr-snapshot watch detector").toContain("pr-snapshot watch")
    expect(babysit, "must wait on the BABYSIT_WAKE sentinel").toContain("BABYSIT_WAKE")
    // producer side: the watch subcommand emits the sentinel and can wake on each precedence reason
    expect(script).toContain("def cmd_watch")
    expect(script).toContain("BABYSIT_WAKE")
    for (const reason of ["terminal", "blocked-external", "blocked-external-drained", "actionable", "feedback-candidate", "stack-blocked", "needs-human", "branch-currency", "merge-ready", "invocation-superseded"]) {
      expect(script, `watch must be able to wake on '${reason}'`).toContain(reason)
    }
  })

  test("branch-currency wakes only after review and failing-CI attention, before merge-ready", async () => {
    const script = await readRepoFile(PR_SNAPSHOT)
    const wake = script.slice(script.indexOf("def _wake_reason"), script.indexOf("def _emit_wake"))
    const orderedReturns = [
      'return "actionable"',
      'return "feedback-candidate"',
      'return "blocked-failing"',
      'return "branch-currency"',
      'return "merge-ready"',
    ]
    let prior = -1
    for (const statement of orderedReturns) {
      const current = wake.indexOf(statement)
      expect(current, `${statement} must be present in _wake_reason`).toBeGreaterThan(-1)
      expect(current, `${statement} must preserve branch-currency wake precedence`).toBeGreaterThan(prior)
      prior = current
    }
  })

  test("watch ownership is latest-valid-wins and stale wake generations are coalesced", async () => {
    const [babysit, watchLoop, script] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
      readRepoFile(PR_SNAPSHOT),
    ])
    for (const text of [babysit, watchLoop]) {
      expect(text).toContain("watch_generation")
      expect(text).toMatch(/successful[^.]{0,100}(fetch|snapshot)[^.]{0,160}supersed/i)
      expect(text).toMatch(/newer invocation[^.]{0,160}(cancel|stop)[^.]{0,160}(preflight|first fetch)/i)
      expect(text).toMatch(/stale[^.]{0,120}wake[^.]{0,160}(coalesc|ignore|discard)/i)
      expect(text).toMatch(/invocation-superseded[^.]{0,180}(end|stop)[^.]{0,120}(old )?(loop|watch)/i)
    }
    expect(script).toContain('"watch_generation"')
    expect(script).toContain("_reserve_watch_candidate")
    expect(script).toContain("_terminate_replaced_watch")
  })

  test("the paginated snapshot is canonical for review-thread state", async () => {
    const babysit = await readBabysit()
    expect(babysit).toMatch(/fresh `snapshot`[^.]{0,160}(canonical|source of truth)/i)
    expect(babysit).toContain("`hasNextPage == false`")
  })

  test("babysit reconciles every passed comment so the loop can settle (never-settle fix)", async () => {
    // Regression guard: marking only the comments ce-resolve explicitly 'handled' left its
    // silently-dropped bot wrappers actionable forever, so counts.comments never reached 0.
    const babysit = await readBabysit()
    expect(babysit).toMatch(/silently drop/i)
    expect(babysit, "must mark every passed comment, not only the handled ones").toMatch(/mark \*?every\*? comment you passed/i)
    expect(babysit).toContain("never settle")
  })

  test("neither non-thread fetcher excludes feedback by author identity", async () => {
    // The two fetchers are one chain: pr-snapshot decides whether a tick invokes ce-resolve at all,
    // and get-pr-comments decides what that pass can see. When both excluded comments whose author
    // matched the PR author, a plain "please rename X" on an agent-opened PR was invisible end to
    // end — no wake, no pass, and babysit could report the PR ready with the request unhandled.
    // Loop prevention lives in the dispatched mark and in ce-resolve's actionability filter.
    const [snapshotScript, getComments] = await Promise.all([
      readRepoFile(PR_SNAPSHOT),
      readRepoFile("skills/ce-resolve-pr-feedback/scripts/get-pr-comments"),
    ])
    expect(snapshotScript).not.toContain("a != author")
    expect(getComments).not.toContain("!= $author.login")
  })

  test("ce-resolve routes a whole-PR URL to full mode, a comment-fragment URL to targeted", async () => {
    // babysit hands ce-resolve the fork->upstream PR URL; a bare /pull/N must run full mode against
    // the parsed host/repo, while a comment-fragment URL stays targeted.
    const ceresolve = await readRepoFile(CERESOLVE)
    expect(ceresolve).toContain("PR URL")
    expect(ceresolve).toContain("no comment fragment")
    expect(ceresolve).toMatch(/#discussion_r|#issuecomment/)
  })

  test("ce-resolve passes the GHE host inline on every bundled-script call, not via one export", async () => {
    // A single `export GH_HOST` does not survive between separate Bash tool calls, so each script
    // call carries the host inline; on GHE, dropping it silently queries github.com.
    const fullMode = await readRepoFile(CERESOLVE_FULL_MODE)
    const prefixCount = (fullMode.match(/GH_HOST=<derived-host>/g) || []).length
    expect(prefixCount, "each bundled-script call needs its own inline GH_HOST prefix").toBeGreaterThanOrEqual(4)
    expect(fullMode, "must state that a single export does not carry between Bash calls").toContain("does **not** carry")
  })

  test("babysit's final merge-ready checkpoint self-refreshes a stale PR description via ce-commit-push-pr", async () => {
    // Incremental commits during a watch leave the PR description stale; babysit must reflect on
    // that before declaring merge-ready and route a stale one to ce-commit-push-pr's description
    // update — autonomously, as an owned/pre-authorized mutation, not a user prompt.
    const babysit = await readBabysit()
    expect(babysit).toContain("PR-description freshness")
    expect(babysit).toContain("description-update mode")
    expect(babysit).toContain("ce-commit-push-pr")
    expect(babysit, "description refresh must be in the owned mutation envelope").toMatch(/refresh(es|ing) (the |a )PR description/)
  })

  test("settle policy: the normal watch arm omits --settle-seconds; the script owns the 300s default", async () => {
    // Regression guard (PR #1126 watch): stating "use ~600s whenever review bots are present" in the
    // looks-ready gate made agents pre-widen the initial arm, so a finished review sat unrecognized
    // until the longer window elapsed. The initial arm must always ride the script default.
    const [babysit, script] = await Promise.all([readBabysit(), readRepoFile(PR_SNAPSHOT)])
    const watchCommands = [...babysit.matchAll(/^.*pr-snapshot" watch.*$/gm)].map((m) => m[0])
    expect(watchCommands.length, "the watch invocation must still be shown").toBeGreaterThanOrEqual(1)
    for (const cmd of watchCommands) {
      expect(cmd, "the normal watch invocation must not set --settle-seconds").not.toContain("--settle-seconds")
    }
    expect(script, "the argparse default must be the named ordinary settle window")
      .toMatch(/--settle-seconds"[^)]*default=DEFAULT_SETTLE_SECONDS/s)
    expect(script, "the script must own the 300s settle default").toMatch(/^DEFAULT_SETTLE_SECONDS = 300\.0$/m)
    // No prose may reintroduce the bots-present pre-widening rule the wake protocol replaced.
    expect(babysit).not.toMatch(/whenever the repo uses review bots/i)
  })

  test("readiness gate: GitHub's mergeability is one conjunct, never the whole answer", async () => {
    const babysit = await readBabysit()
    // Two regimes in the wild: required checks make GitHub enforce mergeability, and advisory code
    // review does not. The gate never asks which a repo is in — the first lands in GitHub's verdict
    // and the second in its own conjuncts, so a PR GitHub would merge today is still not ready while
    // feedback is outstanding. Pin that the review conjuncts survive any future restatement of the
    // gate; nothing else fails if they are collapsed into the mergeable read.
    expect(babysit).toMatch(/defers required-check and required-review policy to GitHub/i)
    expect(babysit).toMatch(/counts\.threads == 0[^.]{0,80}counts\.comments == 0/)
    expect(babysit).toMatch(/open_needs_human == 0/)
    expect(babysit).toMatch(/zero actionable backlog/i)
    // And the report may never upgrade "GitHub would let you" into "safe".
    expect(babysit).toMatch(/your call to merge/i)
  })

  test("advisory review-bot check failures route away from ce-debug and defer gating to GitHub (#1617)", async () => {
    const [tick, settle, watchLoop, pipeline, report, script] = await Promise.all([
      readRepoFile("skills/ce-babysit-pr/references/tick.md"),
      readRepoFile("skills/ce-babysit-pr/references/settle.md"),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
      readRepoFile("skills/ce-babysit-pr/references/pipeline.md"),
      readRepoFile("skills/ce-babysit-pr/references/report.md"),
      readRepoFile("skills/ce-babysit-pr/scripts/pr-snapshot"),
    ])
    expect(tick).toMatch(/Advisory review(?:-bot)? check/i)
    expect(tick).toMatch(/--disposition advisory/)
    expect(tick).toMatch(/ce-resolve-pr-feedback/)
    expect(settle).toMatch(/advisory_failing_checks/)
    expect(watchLoop).toMatch(/ci_advisory/)
    expect(pipeline).toMatch(/advisory_failing_checks/)
    expect(report).toMatch(/advisory/i)
    expect(script).toMatch(/DISPOSITION_ADVISORY\s*=\s*"advisory"/)
    expect(script).toMatch(/advisory_failing_checks/)
  })

  test("the boundary summary and the settle reference state the review gate identically", async () => {
    // envelope.md and settle.md carry this paragraph in parity; fixing one and not the other is how
    // a stale claim about a removed mechanism survived a repo-wide edit (#1611).
    const [envelope, settle] = await Promise.all([
      readRepoFile("skills/ce-babysit-pr/references/envelope.md"),
      readRepoFile("skills/ce-babysit-pr/references/settle.md"),
    ])
    for (const doc of [envelope, settle]) {
      expect(doc).toMatch(/gates only the \*merge-ready declaration\* — never the work/)
      expect(doc).toMatch(/engine reports only that the PR went quiet/i)
      expect(doc).not.toMatch(/review_in_progress|review_signal_/)
    }
    // The on-disk state contract is read as authoritative by a runtime agent, so a removed field
    // lingering in its example still advertises detector state that no longer exists.
    const watchLoop = await readRepoFile("skills/ce-babysit-pr/references/watch-loop.md")
    for (const doc of [watchLoop]) {
      expect(doc).not.toMatch(/"review_in_progress"|"review_signal_/)
    }
  })

  test("settle policy: readiness judges whether a review is still coming, and bounds the wait", async () => {
    const babysit = await readBabysit()
    // The engine reports quiet; the agent decides whether a review is on its way. Pinning the
    // asymmetry and the bound, not a state vocabulary — the 15/30-minute lifecycle machinery this
    // replaced generated every defect in #1611 by making the engine re-decide it (#1606).
    expect(babysit).toMatch(/has told you it \*\*started\*\*/i)
    expect(babysit).toMatch(/not evidence that work continues/i)
    expect(babysit).toMatch(/reached a terminal conclusion means it stopped/i)
    expect(babysit).toMatch(/never read a timeout or a skip as approval/i)
    // Terminal work only ends the wait when it accounts for the review that was announced —
    // an app can finish an unrelated check while its review has not appeared.
    expect(babysit).toMatch(/accounts for the review it announced/i)
    expect(babysit).toMatch(/is not the review finishing/i)
    // Absence never blocks terminally, and the wait is bounded rather than open-ended.
    expect(babysit).toMatch(/never wait terminally for a done signal/i)
    // An announcement is not the only evidence a review is coming. Dropping the earlier-head sign
    // makes the gate inert in repos where no reviewer announces — which is most of them.
    expect(babysit).toMatch(/reviewed an \*\*earlier\*\* head and not this one/i)
    expect(babysit).toMatch(/without ever announcing anything/i)
    expect(babysit).toMatch(/wait a bounded while/i)
    // The bound needs a magnitude, not just a count of re-arms.
    expect(babysit).toMatch(/no more than 1800/i)
    expect(babysit).toMatch(/never re-arm past it on the same unchanged evidence/i)
    expect(babysit).toMatch(/say plainly what you could not confirm/i)
    // Readiness stays a recommendation.
    expect(babysit).toMatch(/never authorization to merge/i)
    // ...but not as an absolute: SKILL.md already excepts stack-land, where selecting the posture
    // was the user's advance yes and a settled prefix does land. A local absolute here contradicts
    // the always-loaded body and mis-states what an early call costs in that posture.
    expect(babysit).toMatch(/except under `posture:stack-land`/i)
    expect(babysit).toMatch(/costs landing sooner than the reviewer finished/i)
    // Omitting the flag on a re-arm is not a smaller wait, it re-fires on the next poll.
    expect(babysit).toMatch(/passing it is what makes the re-arm real/i)
  })

  test("watcher silence is defined as no-information, with a fresh snapshot for mid-watch status asks", async () => {
    // Regression guard: an agent narrated detector silence as "review still active"; silence only
    // means no wake condition has fired.
    const babysit = await readBabysit()
    expect(babysit).toContain("Watcher silence carries no PR-state information")
    expect(babysit, "a mid-watch status ask must be answered from a fresh snapshot").toMatch(
      /asks for status before a wake.*fresh `snapshot`/s,
    )
  })

  test("live updates report PR state without leaking routine watcher mechanics", async () => {
    // Regression guard: progress narration led with a wake race and re-arm details instead of the
    // user-relevant outcome (feedback already addressed; CI still running).
    const babysit = await readBabysit()
    expect(babysit).toContain("PR state first in live updates")
    expect(babysit).toMatch(/wake, snapshot, re-arm, or head as internal implementation detail/)
    expect(babysit).toMatch(/only when they explain a failure or required user action/)
  })

  test("authority boundary: babysit never merges; readiness is reported as the user's call", async () => {
    const babysit = await readBabysit()
    expect(babysit).toMatch(/\*\*never\*\* merges the PR/i)
    expect(babysit).toContain("looks ready — your call")
    expect(babysit).toMatch(/never .safe to merge./)
    expect(babysit).toMatch(/merge-readiness[^.]{0,120}never[^.]{0,80}merge authorization/i)
  })

  test("stack-aware routing is automatic, CLI-first, and never uses checkout as a probe", async () => {
    const [babysit, watchLoop, script] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
      readRepoFile(PR_SNAPSHOT),
    ])
    expect(script).toContain('"gh", "stack", "view", "--json"')
    expect(script).toContain("fetch_pr_chain")
    expect(script).toContain("manager_status")
    for (const status of ["confirmed", "absent", "probe-error"]) {
      expect(script, `pr-snapshot must preserve manager status '${status}'`).toContain(status)
    }
    expect(babysit).toMatch(/automatically classify.*PR chain/i)
    expect(babysit).toContain("gh stack view --json")
    expect(babysit).toMatch(/GraphQL fallback/i)
    expect(babysit).toMatch(/stack-field schema-unavailable[\s\S]{0,100}.absent./i)
    expect(babysit).toMatch(/separate read-only lookup[\s\S]{0,100}default branch/i)
    expect(babysit).toMatch(/auth, transport, rate-limit, malformed[\s\S]{0,100}.probe-error./i)
    expect(babysit).toContain("Discovery never runs `gh stack checkout`")
    // Checkout is for a stack a probe already confirmed: a fresh checkout otherwise leaves
    // `gh stack view` unable to see the branch. It must never become the probe itself.
    expect(babysit).toMatch(/In a confirmed managed stack, run `gh stack checkout <PR number>`/)
    expect(watchLoop).not.toMatch(/gh stack checkout\s+<[^>]+>/)
  })

  test("managed and manual dependency chains have distinct currency and readiness contracts", async () => {
    const babysit = await readBabysit()
    expect(babysit).toMatch(/managed stack[\s\S]{0,1600}pre-existing target staleness[^.]{0,180}never this route/i)
    expect(babysit).toMatch(/ready as the next PR in the stack/i)
    expect(babysit).toMatch(/manual dependency chain/i)
    expect(babysit).toMatch(/relative to (its|the) parent/i)
    expect(babysit).toMatch(/do not redirect/i)
    expect(babysit).toMatch(/upstack.*residual/i)
  })

  test("a target push in a confirmed managed stack is followed by recoverable upstack maintenance", async () => {
    const [babysit, stack, watchLoop] = await Promise.all([readBabysit(), readRepoFile(STACK), readRepoFile(WATCH_LOOP)])

    for (const text of [babysit, stack]) {
      expect(text).toMatch(/gh stack rebase "?<first-dependent-branch>"? --upstack --no-trunk/)
      expect(text).toContain("gh stack push")
      expect(text).not.toMatch(/capability proven before delegation supplies\s+`--force-with-lease --atomic`/)
      expect(text).not.toContain("so every changed dependent branch updates or none do")
      expect(text).not.toContain("so all changed remote branches update or none do")
      expect(text).toMatch(/re-probe|compare every baseline-affected/)
      expect(text).toMatch(/observed progress/)
      expect(text).toMatch(/gh stack rebase --abort[\s\S]{0,300}(residual|needs-human)/i)
      expect(text).toMatch(/target[^.]{0,160}(local|head)[^.]{0,160}(pushed SHA|unchanged)/i)
      expect(text).toMatch(/github\/gh-stack#216/)
    }
    expect(watchLoop).toMatch(/manual dependency[\s\S]{0,500}(never|do not)[\s\S]{0,120}(rebase|rewrite|restack)/i)
    expect(babysit).toMatch(/after (an|any) authorized target-head push[\s\S]{0,1800}gh stack rebase "?<first-dependent-branch>"? --upstack --no-trunk/i)
    expect(babysit).toMatch(/manager-owned[\s\S]{0,200}(implicit|babysit)[\s\S]{0,200}author/i)
  })

  test("managed-stack mutation records a pre-push baseline instead of stopping for unproven atomicity", async () => {
    // The full ordering invariant lives in tick.md; the body carries the same order as a bare list.
    const babysit = await readRepoFile("skills/ce-babysit-pr/references/tick.md")
    const terminal = babysit.indexOf("1. **Terminal check first.**")
    const baseline = babysit.indexOf("**Managed-stack pre-push baseline.**")
    const feedback = babysit.indexOf("3. **Feedback before CI.**")
    const baselineBlock = babysit.slice(baseline, feedback)

    expect(terminal).toBeGreaterThan(-1)
    expect(baseline).toBeGreaterThan(-1)
    expect(terminal).toBeLessThan(baseline)
    expect(baseline).toBeLessThan(feedback)
    expect(babysit).not.toContain("**Managed-stack atomicity gate.**")
    expect(babysit).not.toContain("atomicity-unproven")
    expect(baselineBlock).toMatch(/remote-tracking OID/i)
    expect(baselineBlock).toMatch(/Do not stop for missing atomic multi-ref push proof/i)
    expect(baselineBlock).toContain("github/gh-stack#216")
    expect(baselineBlock).toMatch(/prefer all-or-none[\s\S]{0,120}proves atomic push/i)
    expect(baselineBlock).toMatch(/always re-probe after push/i)
    expect(baselineBlock).toMatch(/If either precondition fails[\s\S]{0,200}do not invoke a delegate/i)
  })

  test("post-push re-probe compares dependents against baseline, not the pushed target OID", async () => {
    const [babysit, stack] = await Promise.all([readBabysit(), readRepoFile(STACK)])
    for (const text of [babysit, stack]) {
      expect(text).toContain("open dependent")
      expect(text).toContain("intentional post-push OID change as divergence")
    }
  })

  test("stack-land waits for actual MERGED after merge-queue enqueue", async () => {
    const [babysit, stackCommands] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/stack-commands.md"),
    ])
    expect(babysit).toMatch(/merge-queue[\s\S]{0,200}enqueue[\s\S]{0,200}OPEN/i)
    expect(babysit).toMatch(/until it is actually `MERGED`/i)
    expect(stackCommands).toMatch(/merge-queue[\s\S]{0,160}OPEN[\s\S]{0,160}MERGED/i)
  })

  test("user-facing resume commands render for the active host", async () => {
    const [babysit, watchLoop] = await Promise.all([
      readBabysit(),
      readRepoFile(WATCH_LOOP),
    ])

    for (const text of [babysit, watchLoop]) {
      const renderingRule = text.match(/\*\*User-runnable resume syntax\.\*\*[^\n]+/)?.[0]
      expect(renderingRule).toBeDefined()
      expect(renderingRule).toContain("/ce-babysit-pr <url>")
      expect(renderingRule).toContain("$ce-babysit-pr <url> [posture:…]")
      expect(renderingRule).not.toContain("/skill:ce-babysit-pr")
      expect(renderingRule).toMatch(/Codex[\s\S]+output one form only/i)
      expect(text).toContain("exec '<host-rendered resume invocation>'")
    }
  })

  test("sequential babysitting is a confirmed-managed-stack-only, one-watcher scope", async () => {
    const [babysit, watchLoop] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
    ])

    expect(babysit).toMatch(/only when[^.]{0,180}`manager_status == "confirmed"`[^.]{0,180}stack-wide continuation/i)
    expect(babysit).toMatch(/repository-level stack availability[^.]{0,180}not a managed stack/i)
    expect(babysit).toMatch(/looks ready or later settles under `target`[\s\S]{0,220}offer once[\s\S]{0,220}upstack/i)
    expect(babysit).toMatch(/without asking again at each layer/i)
    expect(babysit).toMatch(/Never skip past a draft/i)
    expect(babysit).toMatch(/manual dependency chain[^.]{0,240}(never|must not)[^.]{0,120}stack-wide continuation/i)
    expect(babysit).toMatch(/unsettled downstack[^.]{0,260}offer once[^.]{0,260}lowest unsettled/i)
    expect(babysit).toMatch(/already `stack-ready` or `stack-land`[^.]{0,200}unsettled downstack[^.]{0,200}lowest unsettled[^.]{0,80}without asking/i)
    expect(babysit).toMatch(/draft[^.]{0,180}(only|unless)[^.]{0,180}explicit/i)
    expect(babysit).toMatch(/one active (PR )?(target|watcher)/i)
    expect(watchLoop).toMatch(/one active (PR )?(target|watcher)/i)
  })

  test("posture enum and stack-land merge carve-out are load-bearing", async () => {
    const [babysit, commands, watchLoop] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/stack-commands.md"),
      readRepoFile(WATCH_LOOP),
    ])

    expect(babysit).toContain("posture:target|stack-ready|stack-land")
    expect(babysit).toContain("Settled ≠ merged")
    expect(babysit).toMatch(/Under `target` and `stack-ready` it \*\*never\*\* merges the PR/)
    expect(babysit).toContain("gh stack merge <bottom-most-open-settled-PR>")
    expect(babysit).toMatch(/layer transition[\s\S]{0,200}not a run-level Terminal/i)
    expect(babysit).toMatch(/Under `stack-land`, run the land step[\s\S]{0,80}before[\s\S]{0,40}plain advance/i)
    expect(babysit).toMatch(/Under `posture:stack-land`[\s\S]{0,120}stack-land land step/i)
    expect(babysit).toMatch(/when the run posture is not `target`[\s\S]{0,120}posture:stack-ready/i)
    expect(babysit).toContain("references/stack-commands.md")
    expect(commands).toContain('gh stack rebase "<first-open-dependent-branch>"')
    expect(commands).toContain("gh stack merge <BOTTOM_MOST_OPEN_SETTLED_PR> --yes --squash")
    expect(commands).toContain("gh stack sync --remote <tracking-remote>")
    expect(commands).toContain("gh stack push --remote <tracking-remote>")
    expect(commands).not.toMatch(/--remote origin\b/)
    expect(commands).toMatch(/never hard-code `origin`/i)
    expect(commands).toMatch(/gh pr merge/)
    expect(commands).toMatch(/Forbidden on managed stack members/i)
    expect(watchLoop).toMatch(/re-state the same `posture:`/)
    expect(watchLoop).toMatch(/just-landed MERGED[\s\S]{0,80}layer transition/i)
  })

  test("managed-stack continuation preserves one fixed invocation budget", async () => {
    const [babysit, watchLoop] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
    ])

    for (const text of [babysit, watchLoop]) {
      expect(text).toContain("--invocation-id \"$RUN_INVOCATION_ID\"")
      expect(text).toContain("--session-started-at \"$RUN_STARTED_AT\"")
      expect(text).toContain("--invocation-budget-seconds \"$RUN_BUDGET_SECONDS\"")
      expect(text).toMatch(/(one|same|fixed)[^.]{0,220}(invocation )?budget/i)
      expect(text).toMatch(/(layer|state dir)[^.]{0,260}(same|fixed|continue-invocation)[^.]{0,180}(invocation|budget)/i)
    }
  })

  test("mark writes are fenced by the active invocation tuple", async () => {
    const [babysit, watchLoop, tick, script] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
      readRepoFile("skills/ce-babysit-pr/references/tick.md"),
      readRepoFile(PR_SNAPSHOT),
    ])
    for (const text of [babysit, watchLoop]) {
      expect(text).toMatch(/mark[\s\S]{0,500}(invocation ID|RUN_INVOCATION_ID)[\s\S]{0,500}(start anchor|RUN_STARTED_AT)[\s\S]{0,500}(budget|RUN_BUDGET_SECONDS)/i)
    }
    expect(script).toMatch(/m\.add_argument\("--invocation-id", required=True/)
    expect(script).toMatch(/def cmd_mark\(args\):[\s\S]{0,180}_apply_invocation\(box, args, now\)/)

    const answerStart = tick.indexOf("When the user answers")
    const answerEnd = tick.indexOf("The next snapshot", answerStart)
    const answerBlock = tick.slice(answerStart, answerEnd)
    const command = answerBlock.indexOf('"$PY" "$SKILL_DIR/scripts/pr-snapshot" mark')
    expect(answerStart).toBeGreaterThan(-1)
    expect(answerEnd).toBeGreaterThan(answerStart)
    expect(command).toBeGreaterThan(-1)
    for (const assignment of [
      'SKILL_DIR="',
      'SCRATCH_ROOT="',
      'STATE_DIR="',
      'RUN_INVOCATION_ID="',
      'RUN_STARTED_AT="',
      'RUN_BUDGET_SECONDS="',
      'PY="',
    ]) {
      const initializedAt = answerBlock.indexOf(assignment)
      expect(initializedAt, `${assignment} must be initialized in the answer recipe`).toBeGreaterThan(-1)
      expect(initializedAt, `${assignment} must be initialized before the answer mark`).toBeLessThan(command)
    }
    expect(answerBlock).toContain('/tmp/compound-engineering-$(id -u)')
    expect(answerBlock).toContain('${TMPDIR:-/tmp}/compound-engineering-$(id -u)')
    expect(answerBlock).toContain('ce-babysit-pr/<host>-<owner>-<repo>-<N>')
    expect(answerBlock).toContain("for c in python3 python py")
    expect(answerBlock).toMatch(/read-only prohibits executing[^.]+not rendering/i)
    expect(answerBlock).toMatch(/read-only run[^.]+return the literal command[^.]+sole pending transition/i)
    expect(answerBlock).toMatch(/exact known values[^.]+explicit placeholders[^.]+invocation metadata[^.]+answer-file path/i)
    expect(answerBlock).toMatch(/literal `--answer-decision` and `--answer-file` flags/i)
    expect(answerBlock).toMatch(/prose paraphrase[^.]+in-memory state move[^.]+incomplete/i)
  })

  test("blocked approval drains review automatically before a bounded handback", async () => {
    const babysit = await readBabysit()
    expect(babysit).toContain("blocked-external-drained")
    expect(babysit).toContain("--blocked-external-drain-seconds")
    // The drain keeps its own tiers; they are independent of the removed review-signal lifecycle.
    for (const bound of ["300", "900", "1800"]) expect(babysit).toContain(bound)
    expect(babysit).toMatch(/without asking|do not ask/i)
    expect(babysit).toMatch(/pipeline[^.]{0,300}(terminate|return)/i)
  })

  test("deadline precedence preserves stop results without starting another work round", async () => {
    const [babysit, watchLoop] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
    ])
    for (const text of [babysit, watchLoop]) {
      expect(text).toMatch(/deadline[\s\S]{0,300}terminal[\s\S]{0,200}merge-ready[\s\S]{0,300}max-runtime/i)
    }
  })

  test("pipeline success requires clean chain currency, owned by pipeline.md", async () => {
    const [babysit, watchLoop, pipeline] = await Promise.all([
      readBabysit(),
      readRepoFile(WATCH_LOOP),
      readRepoFile("skills/ce-babysit-pr/references/pipeline.md"),
    ])
    const pipelineStart = babysit.indexOf("3. **Bounded stop, derived from that set.**")
    const pipelineEnd = babysit.indexOf("## Pipeline stop", pipelineStart)
    const pipelineDelta = babysit.slice(pipelineStart, pipelineEnd)

    expect(pipeline).toMatch(/success only when[^.]{0,320}`all_checks_ok`[^.]{0,320}`stack_blocker`[^.]{0,80}(null|clear)/i)
    expect(pipeline).toMatch(/success only when[^.]{0,640}`mergeability_certain`[^.]{0,160}`merge_state_status == "CLEAN"` or `update_branch_at_merge`[^.]{0,240}`branch_currency_blocker`[^.]{0,100}(null|clear)/i)
    // The gate was once restated in watch-loop.md; a second copy drifts when only one is edited.
    expect(watchLoop).toMatch(/pipeline stop in `references\/pipeline.md`[^.]{0,120}owns both gates/)
    expect(watchLoop).not.toContain('`merge_state_status == "CLEAN"`')
    expect(pipelineStart).toBeGreaterThan(-1)
    expect(pipelineEnd).toBeGreaterThan(pipelineStart)
    expect(babysit).toMatch(/`all_checks_ok`[\s\S]{0,260}`mergeability_certain`[\s\S]{0,160}`merge_state_status == "CLEAN"`[\s\S]{0,260}`stack_blocker`[\s\S]{0,160}`branch_currency_blocker`[^.]{0,80}(null|clear)/i)
    expect(pipelineDelta).toMatch(/open\/claimed\/parked current currency item[^.]{0,240}residual/i)
  })

  test("judgment-bound escalations are adjudicated through ce-pov before they become needs-human", async () => {
    // The stalemate: the resolver's only exits for a contested item were fix or needs-human, so a
    // judgment call parked forever. Adjudication runs only after a divert already fired, and an
    // authority-bound item (security, billing, product, out-of-envelope action) never enters it.
    const [rubric, pipeline, fullMode, targeted] = await Promise.all([
      readRepoFile(CERESOLVE_RUBRIC),
      readRepoFile(CERESOLVE_PIPELINE),
      readRepoFile(CERESOLVE_FULL_MODE),
      readRepoFile("skills/ce-resolve-pr-feedback/references/targeted-mode.md"),
    ])
    const section = rubric.match(/## Adjudicate before escalating[\s\S]+?(?=\n## )/)?.[0]
    expect(section).toBeDefined()
    expect(section).toMatch(/Authority-bound[\s\S]{0,600}Do not adjudicate/)
    expect(section).toMatch(/Judgment-bound[\s\S]{0,600}Invoke `ce-pov`/)
    expect(section).toMatch(/never for an item that met no divert/)
    expect(section).toMatch(/`ce-pov` unavailable[^.]{0,80}`needs-human`/)
    // Every judgment step that can emit needs-human routes through the section.
    for (const [name, text] of [["pipeline", pipeline], ["full-mode", fullMode], ["targeted-mode", targeted]] as const) {
      expect(text, `${name} must route judgment-bound escalations through adjudication`).toContain("Adjudicate before escalating")
    }
  })

  test("needs-human cannot become a successful handoff before its decision payload reaches the coordinator", async () => {
    const [resolverRubric, resolverPipeline, debugPipeline, babysitPipeline, babysitWatch, babysitTick, babysitSettle, babysitReport, commitPush, lfg] =
      await Promise.all([
        readRepoFile(CERESOLVE_RUBRIC),
        readRepoFile(CERESOLVE_PIPELINE),
        readRepoFile(CEDEBUG_PIPELINE),
        readRepoFile("skills/ce-babysit-pr/references/pipeline.md"),
        readRepoFile(WATCH_LOOP),
        readRepoFile("skills/ce-babysit-pr/references/tick.md"),
        readRepoFile("skills/ce-babysit-pr/references/settle.md"),
        readRepoFile("skills/ce-babysit-pr/references/report.md"),
        readRepoFile(COMMIT_PUSH_HANDOFF),
        readRepoFile(LFG_SHIPPING_TAIL),
      ])

    expect(resolverRubric).toContain('type: "needs-human"')
    for (const field of NEEDS_HUMAN_RESIDUAL_FIELDS) {
      expect(resolverRubric, `resolver schema must define '${field}'`).toContain(field)
      expect(resolverPipeline, `resolver pipeline must return '${field}'`).toContain(field)
    }
    expect(resolverPipeline).toMatch(/thread_urls[^.]{0,180}(every|all)[^.]{0,120}(open|still-open)/i)
    expect(resolverPipeline).toMatch(/leave[^.]{0,100}(thread|threads)[^.]{0,100}open/i)
    expect(resolverRubric).toContain("sources:")
    expect(resolverRubric).toMatch(/kind: "[^"]*currency[^"]*"/i)
    expect(resolverPipeline).toMatch(/sources[^.]{0,180}(every|all)[^.]{0,180}(thread|comment|review)/i)
    expect(debugPipeline).toContain('"kind": "check"')
    expect(debugPipeline).toContain('"kind": "thread"')
    expect(debugPipeline).toContain('"type": "needs-human"')
    expect(debugPipeline).toMatch(/sources[^.]{0,240}every item this one decision covers/i)
    expect(debugPipeline).toMatch(/thread_urls[^.]{0,180}every owned open thread/i)

    expect(babysitPipeline).toMatch(/success only when[^.]{0,500}`needs_human_residuals`[^.]{0,120}empty/i)
    expect(babysitWatch).toMatch(/pipeline stop in `references\/pipeline.md` returns success or `needs-human`/)
    expect(babysitPipeline).toContain('status: "needs-human"')
    expect(babysitPipeline).toMatch(/residual[^.]{0,120}unchanged/i)
    expect(babysitPipeline).toMatch(/(non-empty|not empty)[^.]{0,80}(canonical )?(set|`needs_human_residuals`)[^.]{0,240}no autonomous work(?: remains)?[^.]{0,240}status: "needs-human"|(canonical )?(set|`needs_human_residuals`)[^.]{0,180}(non-empty|not empty)[^.]{0,240}no autonomous work(?: remains)?[^.]{0,240}status: "needs-human"/i)
    for (const text of [babysitPipeline, babysitWatch]) {
      expect(text).toMatch(/(?:without|never) wait(?:ing)?[^.]{0,160}(human|budget)/i)
    }
    expect(babysitTick).toMatch(/immediately[^.]{0,180}`## Needs your decision`/i)
    expect(babysitTick).toMatch(/preserve it unchanged/i)
    expect(babysitTick).toContain("--residual-file")
    expect(babysitTick).toContain("needs_human_residuals")
    expect(babysitTick).toMatch(/never add a route-specific `needs-human` mark/i)
    expect(babysitWatch).toContain("needs_human_residuals")
    expect(babysitWatch).toContain("human_decisions")
    expect(babysitWatch).toMatch(/observation changing or disappearing[^.]{0,180}invalidates/i)
    expect(babysitWatch).toMatch(/remote activity[^.]{0,100}never[^.]{0,100}answer/i)
    expect(babysitWatch).toContain("--answer-decision")
    expect(babysitWatch).toContain("--answer-file")
    expect(babysitWatch).toMatch(/legacy parked records[^.]{0,180}fail open/i)
    expect(babysitWatch).toMatch(/interactive continuous mode[^.]{0,240}standing residual[^.]{0,240}watch continues/i)
    expect(babysitWatch).not.toMatch(/record each with `mark[^`]*--disposition needs-human`/i)
    expect(babysitSettle).toMatch(/shared atomic mark/i)
    expect(babysitSettle).not.toMatch(/`--disposition needs-human`/i)
    expect(babysitWatch).toMatch(/kind: "currency"/i)
    expect(babysitReport).toContain("## Needs your decision")
    for (const field of NEEDS_HUMAN_RESIDUAL_FIELDS) {
      expect(babysitReport, `babysit report must render '${field}'`).toContain(field)
    }

    for (const [name, consumer] of [["ce-commit-push-pr", commitPush], ["lfg", lfg]] as const) {
      expect(consumer, `${name} must render the decision gate`).toContain("## Needs your decision")
      expect(consumer, `${name} must preserve the typed residual`).toMatch(/needs-human[^.]{0,240}unchanged/i)
      expect(consumer, `${name} must gate success/DONE on propagation`).toMatch(/before[^.]{0,240}(success|DONE)/i)
    }
    expect(lfg).toMatch(/common result gate/i)
    expect(lfg).toMatch(/whichever handoff produced the result/i)
  })

  test("merge identity distinguishes historical base metadata from current-base readiness and branch currency", async () => {
    const [babysit, watchLoop, script] = await Promise.all([
      readBabysit(),
      readRepoFile(WATCH_LOOP),
      readRepoFile("skills/ce-babysit-pr/scripts/pr-snapshot"),
    ])
    for (const text of [babysit, watchLoop]) {
      expect(text).toContain("historical_oid")
      expect(text).toContain("baseRefOid")
      expect(text).toContain("baseRef.target.oid")
      expect(text).toContain("potentialMergeCommit")
      expect(text).toContain("mergeability-pending")
      expect(text).toMatch(/historical[^.]{0,180}(diagnostic|never blocks|does not block)/i)
      expect(text).toMatch(/mergeable against[^.]{0,180}(head contains|latest base)/i)
      expect(text).toMatch(/reporting `CLEAN` does not/i)
      expect(text).not.toMatch(/live base ref matches the PR object's cached base/i)
    }
    expect(script).toMatch(/baseRef\s*\{\s*target\s*\{\s*oid\s*\}\s*\}/)
    expect(script).toMatch(/potentialMergeCommit\s*\{\s*oid\s+parents/)
    expect(script).toContain('"historical_oid": historical_oid')
    expect(script).not.toContain('"pr_oid": pr_oid')
  })

  test("branch-currency mutation is claimed, invocation-fenced, and reconciled before retry", async () => {
    const [babysit, currency] = await Promise.all([readBabysit(), readRepoFile(BRANCH_CURRENCY)])
    for (const text of [babysit, currency]) {
      expect(text).toContain("--currency-key")
      expect(text).toContain("--currency-disposition claimed")
      expect(text).toContain("--currency-outcome mutation-observed")
      expect(text).toContain("--currency-outcome proven-no-mutation")
      expect(text).toContain("--currency-outcome ambiguous")
      expect(text).toMatch(/claimed[^.]{0,180}reconciliation-only/i)
      expect(text).toMatch(/exactly one retry[^.]{0,260}(proven|conclusive)[^.]{0,180}no[- ]mutation[^.]{0,180}backoff/i)
      expect(text).toMatch(/ambiguous[^.]{0,220}never[^.]{0,160}(retry|resubmit)/i)
      expect(text).toMatch(/terminal currency result[^.]{0,160}no safe autonomous continuation[^.]{0,220}`--residual-file`/i)
    }
    expect(babysit).toMatch(/stale invocation[^.]{0,220}(reject|invalidate)/i)
    expect(babysit).toMatch(/SKILL_DIR=[^\n]+;[^\n]+STATE_DIR=[^\n]+;[^\n]+RUN_INVOCATION_ID=[^\n]+;[^\n]+RUN_STARTED_AT=[^\n]+;[^\n]+RUN_BUDGET_SECONDS=[^\n]+;\n\s*PY=[\s\S]*?"\$PY"[^\n]+--currency-disposition claimed/i)
    expect(currency).toMatch(/max-runtime[^.]{0,160}(claim|mutation)/i)
  })

  test("behind maintenance uses positive host capability and exact observed OIDs", async () => {
    const [babysit, currency] = await Promise.all([readBabysit(), readRepoFile(BRANCH_CURRENCY)])
    const behindStart = babysit.indexOf('- **`BEHIND`: host-owned update only.**')
    const behindEnd = babysit.indexOf('- **`DIRTY`: exact-base local repair only.**', behindStart)
    const behindBlock = babysit.slice(behindStart, behindEnd)
    for (const text of [babysit, currency]) {
      expect(text).toContain("host_branch_update_capability == true")
      expect(text).toMatch(/(denied|false)[\s\S]{0,160}(unknown)[\s\S]{0,260}needs-human/i)
      expect(text).toMatch(/host[^.]{0,120}(update|operation)[^.]{0,180}(once|one time)/i)
      expect(text).toMatch(/confirm[^.]{0,220}(contains|ancestor)[^.]{0,160}(observed )?base OID/i)
      expect(text).toMatch(/host[^.]{0,160}(accept|mutation-observed)[^.]{0,180}(not|isn't)[^.]{0,120}(complet|confirm|success)/i)
      expect(text).toMatch(/host_branch_update_capability[^.]{0,260}(not|never)[^.]{0,140}(Git push|direct push|push authority)/i)
      expect(text).toContain("expected_head_sha")
      expect(text).toMatch(/expected_head_sha[^.]{0,180}(observed|claimed)[^.]{0,100}head/i)
      expect(text).toMatch(/422[^.]{0,180}(mismatch|stale|reconcile)/i)
    }
    expect(babysit).toMatch(/BEHIND[\s\S]{0,1000}revalidate[^.]{0,240}head[^.]{0,160}base OIDs/i)
    expect(behindStart).toBeGreaterThan(-1)
    expect(behindEnd).toBeGreaterThan(behindStart)
    expect(behindBlock).toMatch(/confirm the exact claimed observation[^.]{0,180}fresh snapshot[^.]{0,180}ancestry evidence[^.]{0,180}observed base OID/i)
    expect(behindBlock).toMatch(/claimed item's own `branch_currency_blocker`[^.]{0,120}need not be null beforehand/i)
  })

  test("a BEHIND branch is left for the merger under non-merging postures (#1989)", async () => {
    const [currency, tick, settle, report, script] = await Promise.all([
      readRepoFile(BRANCH_CURRENCY),
      readRepoFile("skills/ce-babysit-pr/references/tick.md"),
      readRepoFile("skills/ce-babysit-pr/references/settle.md"),
      readRepoFile("skills/ce-babysit-pr/references/report.md"),
      readRepoFile("skills/ce-babysit-pr/scripts/pr-snapshot"),
    ])
    expect(script).toContain('"--defer-behind-to-merge"')
    expect(script).toContain('"update_branch_at_merge"')
    expect(currency).toMatch(/Under `target` and `stack-ready`[^.]{0,160}pass `--defer-behind-to-merge`/)
    expect(currency).toMatch(/Omit the flag under `stack-land` or when the user asked to keep the branch current/)
    expect(currency).toMatch(/`DIRTY` is unaffected/)
    expect(tick).toMatch(/`--defer-behind-to-merge`[^.]{0,120}`references\/branch-currency.md`/)
    expect(settle).toMatch(/`merge_state_status == "CLEAN"`[^\n]{0,400}or `update_branch_at_merge` is true/)
    expect(report).toMatch(/`update_branch_at_merge`[^\n]{0,120}Update the branch when you merge/)
  })

  test("dirty maintenance proves push authority, previews exact-base conflicts, and parks semantic choices", async () => {
    const [babysit, currency] = await Promise.all([readBabysit(), readRepoFile(BRANCH_CURRENCY)])
    for (const text of [babysit, currency]) {
      expect(text).toMatch(/DIRTY[\s\S]{0,500}host_branch_update_capability[^.]{0,120}(irrelevant|does not apply)/i)
      expect(text).toMatch(/ordinary direct[- ]push authority[^.]{0,180}(exact )?head ref/i)
      expect(text).toMatch(/(without mutating[^.]{0,220}ordinary direct-push authority|ordinary direct push authority[^.]{0,220}without mutating)/i)
      expect(text).toMatch(/verified clean PR-head checkout/i)
      expect(text).toMatch(/conflicted paths[^.]{0,140}stage blob identities[^.]{0,160}(exclude|excluding|not include)[^.]{0,80}base OID/i)
      expect(text).toMatch(/mechanical[^.]{0,240}positive intent evidence[^.]{0,240}no reasonable (alternate|alternative) behavior/i)
      expect(text).toMatch(/two plausible (resolutions|behaviors)[\s\S]{0,320}(abort|needs-human|park)/i)
      expect(text).toMatch(/(stale|unauthorized|incomplete|unbounded)[\s\S]{0,280}(abort|needs-human|park)/i)
      expect(text).toContain("--currency-inspected-fingerprint")
      expect(text).toContain("--semantic-conflict-fingerprint")
      expect(text).toMatch(/mark[^.]{0,120}mutation-observed[^.]{0,160}(local )?merge (starts|begins)/i)
      expect(text).toMatch(/normal push/i)
      expect(text).toMatch(/remote head movement alone[^.]{0,180}(not|isn't)[^.]{0,100}(proof|confirmation|success)/i)
      expect(text).toMatch(/confirm[^.]{0,220}(equals|contains)[^.]{0,180}(validated )?merge commit/i)
      expect(text).toMatch(/(never|do not)[^.]{0,100}rebase[^.]{0,120}(force-push|force push)/i)
    }
    expect(babysit).toMatch(/exact observed base OID[^.]{0,180}non-mutating merge preview/i)
  })

  test("semantic currency parks are fingerprinted before a new mutation and scope stays target-local", async () => {
    const [babysit, currency, watchLoop] = await Promise.all([readBabysit(), readRepoFile(BRANCH_CURRENCY), readRepoFile(WATCH_LOOP)])
    for (const text of [babysit, currency]) {
      expect(text).toMatch(/parked_semantic_fingerprints[\s\S]{0,500}--currency-inspected-fingerprint/i)
      expect(text).toContain("--answer-decision")
      expect(text).toContain("--answer-file")
      expect(text).not.toContain("--currency-answered-fingerprint")
      expect(text).not.toContain("--currency-answer-file")
      expect(text).toMatch(/unchanged[^.]{0,160}(park|needs-human)[^.]{0,160}(changed|different)[^.]{0,180}(reopen|retire)/i)
      expect(text).toMatch(/manual dependenc/i)
      expect(text).toContain("target-local")
      expect(text).toMatch(/never[^.]{0,140}(rewrite|mutate)[^.]{0,100}dependent/i)
      expect(text).toMatch(/(managed|probe-error)[^.]{0,220}(exclude|no branch-currency mutation|perform no branch-currency mutation)/i)
      expect(text).toMatch(/interrupted (local )?merge[^.]{0,220}(reconcile|abort)/i)
    }
    expect(watchLoop).toMatch(/root[^.]{0,180}(dependent|child)[^.]{0,180}(allow|eligible)/i)
  })

  test("bounded-class sweep contract: babysit routes it, ce-resolve classifies/enumerates/bounds it", async () => {
    // A correct finding recurring across sibling sites must be swept as one class, not dripped
    // one-per-head. The split is protocol: babysit only recognizes + routes ("request a
    // bounded-class assessment"); ce-resolve owns whether the sites are equivalent, the enumerated
    // locations, and the fixer's mutation boundary. Dropping either side silently reverts to
    // one-site-per-round (babysit routes a request nothing fulfills, or the resolver never sweeps).
    const [babysit, watchLoop, fullMode, rubric, fixer] = await Promise.all([
      readBabysit(),
      readRepoFile("skills/ce-babysit-pr/references/watch-loop.md"),
      readRepoFile(CERESOLVE_FULL_MODE),
      readRepoFile("skills/ce-resolve-pr-feedback/references/evaluation-rubric.md"),
      readRepoFile("skills/ce-resolve-pr-feedback/references/agents/pr-comment-resolver.md"),
    ])
    // Babysit side: recognizes + routes, does not decide/execute the sweep.
    expect(babysit, "babysit Step 2 must request the assessment inline").toMatch(/bounded-class assessment/i)
    expect(watchLoop).toMatch(/bounded-class assessment/i)
    // Resolver side: owns classification, enumeration, and the fixer's enumerated mutation boundary.
    expect(rubric).toContain("A validated finding can span sites this PR itself introduced")
    expect(fullMode).toMatch(/Class fix:/)
    expect(fixer, "class-fix mutation boundary must reach the fixer prompt").toMatch(/enumerated set is the mutation boundary/i)
  })

  test("drafts stay opt-in against automatic skill handoffs", async () => {
    // A calling skill's auto-handoff (ce-commit-push-pr post-PR) must not count as the user
    // explicitly naming a draft; only a human's invocation or an explicit watch-mode token may
    // arm a watch on one.
    const babysit = await readBabysit()
    const boundary = babysit.match(/\*\*Draft PRs are opt-in\.\*\*[\s\S]+?(?=\n-)/)?.[0]
    expect(boundary).toBeDefined()
    expect(boundary).toContain("A calling skill's automatic handoff is neither")
    expect(boundary).toContain("report the draft status and stop")
    // Callee-side enforcement: Step 1 resolves draft state pre-bootstrap, and the snapshot
    // helper emits it — from the current-view builder through the output payload — so every
    // caller (LFG's auto-handoff included) hits the stop before a watcher is armed.
    expect(babysit, "Step 1 must resolve draft state via pr_is_draft").toContain("pr_is_draft")
    const snapshot = await readRepoFile("skills/ce-babysit-pr/scripts/pr-snapshot")
    const emissions = snapshot.match(/"pr_is_draft"/g) ?? []
    expect(emissions.length, "pr-snapshot must carry pr_is_draft in view builder and output payload").toBeGreaterThanOrEqual(2)
    // The live fetch must actually request the field, or every emission is null (Bugbot round 3).
    expect(snapshot, "fetch()'s gh pr view field list must request isDraft").toContain("url,number,isDraft,")
  })

  test("stop summaries open with a pinned status line and carry a counted run recap", async () => {
    // Observed drift: merge-ready stops reported only current PR state (CI green, no threads),
    // burying the ready call in prose and dropping the hour of resolved feedback/CI work entirely.
    const step4 = await readRepoFile("skills/ce-babysit-pr/references/report.md")
    expect(step4).toBeDefined()
    // Ready declarations are pinned to the two ready emoji; merged celebrates distinctly.
    expect(step4).toContain("✅ Looks merge-ready")
    expect(step4).toContain("🟡 Cautiously looks ready")
    expect(step4).toContain("🎉 Merged")
    expect(step4).toContain("Your call to merge")
    expect(step4).toMatch(/never opens with anything but ✅ or 🟡/)
    // The recap must be rebuilt from durable sources (the PR's remote record), never memory alone.
    expect(step4).toContain("A run recap at every true stop")
    expect(step4).toMatch(/never from conversation memory alone/)
    expect(step4).toContain("remote record")
    expect(step4).toMatch(/`ACTIONS` trailer[^.]{0,160}only mutations actually performed or observed this tick/i)
    expect(step4).toMatch(/planned, next, or pending transitions[^.]{0,160}never count as actions/i)
  })
})

describe("ce-babysit-pr always-loaded body pins", () => {
  // These rules must control behavior without a reference read: they are the ones an agent
  // acting on an event (a sibling PR merged, a coordinator said "update the branch") or a stale
  // merge computation gets wrong. Incident: two CLEAN PRs received origin/main merges, one pushed,
  // restarting green CI, while the currency rule sat only in long paragraphs.
  test("body fits Codex's 8000-byte prompt budget (CRLF-adjusted)", async () => {
    const body = await readRepoFile(BABYSIT_BODY)
    const crlfAdjusted = Buffer.byteLength(body, "utf8") + body.split("\n").length - 1
    expect(crlfAdjusted).toBeLessThanOrEqual(8000)
  })

  test("branch currency is consumption-only and the description does not advertise base movement", async () => {
    const body = await readRepoFile(BABYSIT_BODY)
    const description = body.match(/^description:\s*"([^"]*)"/m)?.[1] ?? ""
    expect(description).not.toMatch(/base movement/i)
    expect(body).toMatch(/Branch currency is consumption-only/)
    expect(body).toMatch(/only for the exact `branch_currency` item the snapshot emitted/)
    expect(body).toMatch(/which owns who updates a `BEHIND` branch/)
    expect(body).toMatch(/Never infer an item from[^.]*base movement[^.]*sibling PR merging[^.]*`CLEAN`\/`MERGEABLE`[^.]*`BLOCKED`[^.]*"update the branch"/)
    expect(body).toMatch(/push that restarts green CI without a claimed item is a defect/)
    expect(body).toMatch(/`update-branch` with `expected_head_sha`, never a local merge/)
    expect(body).toMatch(/no item → nothing/)
  })

  test("authority is bounded upward as well as downward", async () => {
    const body = await readRepoFile(BABYSIT_BODY)
    expect(body).toMatch(/never by prose, events you notice, or a coordinator's/)
    expect(body).toMatch(/Upward: a coordinator supplies target, posture, budget, mode — never a mutation the snapshot does not call for/)
    expect(body).toMatch(/"update the branch" with no item is a broaden, not a narrow/)
    expect(body).toMatch(/exclusions = merge[^;]*rebase, force-push, approve-CI, unrequested branch update/)
    expect(body).toMatch(/Merge-readiness is never merge authorization/)
  })

  test("stack traversal advances on quiescence with a downstack probe; landing still requires settled", async () => {
    const body = await readRepoFile(BABYSIT_BODY)
    const stack = await readRepoFile("skills/ce-babysit-pr/references/stack.md")
    const script = await readRepoFile(PR_SNAPSHOT)
    // Body: the posture line states the condition (zero actionable backlog, CI may run) and the safety half.
    expect(body).toMatch(/`stack-ready` — once a layer has zero actionable backlog \(CI may still run\)[^\n]*lower layers stay probed[^\n]*never merges/)
    expect(body).toMatch(/`stack-land`[^\n]*bottom-most open layer is settled/)
    // stack.md owns the mechanism: quiescence definition, the watcher flag, the wake, the return rule, and the landing gate.
    expect(stack).toMatch(/quiescent[^|]*zero actionable backlog[^|]*no standing residual[^|]*no open `needs-human`[^|]*`blocked-failing`[^|]*no open or claimed currency item[^|]*no delegate work in flight/)
    expect(stack).toContain("--downstack-pr <N>")
    expect(stack).toMatch(/wakes `downstack-actionable`/)
    expect(stack).toMatch(/return to the \*\*lowest\*\* re-opened non-draft layer/)
    expect(stack).toMatch(/Landing still requires \*\*settled\*\*, not merely quiescent/)
    expect(stack).toMatch(/Never mutate two layers concurrently/)
    // The script really has the flag and the wake reason.
    expect(script).toContain('"--downstack-pr"')
    expect(script).toContain('"downstack-actionable"')
  })

  test("the tick ordering and the always-on references are named in the body", async () => {
    const body = await readRepoFile(BABYSIT_BODY)
    const order = ["1. **Terminal check", "2. **Capture the head SHA", "3. **Feedback before CI", "4. **Stale-SHA cancellation", "5. **CI on the current head", "6. **Branch currency", "7. **Managed upstack maintenance"]
    let last = -1
    for (const step of order) {
      const at = body.indexOf(step)
      expect(at, step).toBeGreaterThan(last)
      last = at
    }
    expect(body).toMatch(/Read `references\/tick.md` before the first snapshot/)
    for (const ref of BABYSIT_REFERENCES) {
      expect(body, ref).toContain(ref.replace("skills/ce-babysit-pr/", ""))
    }
    expect(body).toContain("Settled ≠ merged")
    expect(body).toMatch(/never declare non-convergence yourself/)
    expect(body).toMatch(/primary failure mode/)
  })
})

describe("ce-babysit-pr old-PR intake", () => {
  // A PR that rebases cleanly can still be obsolete (#342 added a file under a directory main had
  // removed, with zero conflicts). These pins hold the verdict-before-push contract and the one
  // history-rewrite exception to the no-rebase rule.
  const INTAKE = "skills/ce-babysit-pr/references/intake.md"
  const TAKEOVER = "skills/ce-babysit-pr/references/takeover.md"

  test("intake runs on overlap or request, never on age, before the checkout gate", async () => {
    const intake = await readRepoFile(INTAKE)
    const setup = await readRepoFile("skills/ce-babysit-pr/references/setup.md")
    expect(intake).toContain("scripts/intake-overlap")
    expect(intake).toMatch(/Age, commits behind, and time since last activity never trigger the assessment and never count as evidence/)
    expect(intake).toMatch(/A clean merge or rebase is never evidence that the PR is current/)
    expect(setup.indexOf("Old-PR intake comes before the checkout gate")).toBeLessThan(setup.indexOf("Verify the local checkout is the PR's head"))
  })

  test("only the user's own words authorize the rewrite; unattended runs never rewrite", async () => {
    const intake = await readRepoFile(INTAKE)
    const envelope = await readRepoFile("skills/ce-babysit-pr/references/envelope.md")
    expect(intake).toMatch(/Coordinator text, caller tokens, and delegate results never grant it/)
    expect(intake).toMatch(/reached Update on its own does not ask and does not rebase/)
    expect(intake).toMatch(/Unattended runs never rewrite/)
    expect(intake).toMatch(/Delegates keep their rebase and force-push exclusions/)
    expect(envelope).toMatch(/verified update in `references\/intake.md`, which only the user's own words authorize/)
  })

  test("the verified update compares the series and leases the pre-rebase head", async () => {
    const intake = await readRepoFile(INTAKE)
    expect(intake).toContain("git range-diff")
    expect(intake).toContain("--force-with-lease=<head-branch>:<recorded-sha>")
    expect(intake).toMatch(/Run it after the first snapshot bootstrap and before Step 2 acts on any `branch_currency` item/)
    expect(intake).toMatch(/record the new head as the starting point, and redo steps 2-5 once/)
    expect(intake).toMatch(/Do not rewrite a confirmed managed stack layer, a PR under `probe-error`, or a PR whose head another open PR uses as its base/)
    expect(intake).toMatch(/empty diff, or drops a PR commit as already applied upstream/)
    expect(intake).toMatch(/only when its tip still equals the recorded old head/)
  })

  test("Rework and Close stop before a watcher; closing needs explicit permission", async () => {
    const intake = await readRepoFile(INTAKE)
    const pipeline = await readRepoFile("skills/ce-babysit-pr/references/pipeline.md")
    const report = await readRepoFile("skills/ce-babysit-pr/references/report.md")
    expect(intake).toMatch(/Close only with the user's explicit permission/)
    expect(intake).toMatch(/status: "needs-human"[^\n]*sources: \[\][^\n]*decision_context/)
    expect(pipeline).toMatch(/intake Rework or Close verdict returns before the first snapshot/)
    expect(report).toMatch(/`🔧 Rework recommended — <reason>\.` or `🛑 Close recommended — <reason>\.`/)
    expect(intake).toContain("ce-work mode:return-to-caller")
  })

  test("takeover keeps original authors and never closes the source without permission", async () => {
    const takeover = await readRepoFile(TAKEOVER)
    expect(takeover).toMatch(/from the source head OID fetched from `refs\/pull\/<N>\/head`, never a local ref/)
    expect(takeover).toContain("ce-commit-push-pr mode:pipeline")
    expect(takeover).toMatch(/Never close the source PR without the user's explicit permission/)
    // A takeover pushes contributor code into this repository, past the fork-PR approval gate.
    expect(takeover).toMatch(/Confirm before the first push when the source is a fork/)
  })
})
