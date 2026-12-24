import { readFile } from "fs/promises"
import path from "path"
import { describe, expect, test } from "bun:test"

const ROOT = process.cwd()

async function skillFile(relative: string): Promise<string> {
  return readFile(path.join(ROOT, "skills/ce-pov", relative), "utf8")
}

function between(content: string, start: string, end: string): string {
  const from = content.indexOf(start)
  const to = content.indexOf(end, from + start.length)
  if (from < 0 || to <= from) throw new Error(`missing contract region: ${start} -> ${end}`)
  return content.slice(from, to)
}

function compact(content: string): string {
  return content.replace(/\s+/g, " ")
}

describe("ce-pov subject-shape contract", () => {
  test("the activation contract names all three POV shapes and avoids generic repo profiling", async () => {
    const skill = await skillFile("SKILL.md")

    expect(skill).toContain("external-adoption question")
    expect(skill).toContain("holistic take")
    expect(skill).toContain("approach set")
    expect(skill).toContain("Send scouts directly to candidate-specific current evidence")
    expect(skill).not.toContain("repo-profile-cache")
  })

  test("licenses bounded inline grounding while keeping the prior-decision scan mandatory", async () => {
    const skill = await skillFile("SKILL.md")
    const phaseOne = between(skill, "### Phase 1: Ground", "### Phase 2: Verify Grounding")

    expect(phaseOne).toContain("Send scouts directly to candidate-specific current evidence")
    expect(phaseOne).toMatch(/bounded reads.*instead of dispatching scouts/)
    expect(phaseOne).toMatch(/a pointer to check, never self-verifying/)
    expect(phaseOne).toMatch(/unscoped or noisy grounding still dispatches/)
    expect(phaseOne).toMatch(/prior-decision scan.*stays mandatory on either path/)
  })

  test("semantic cross-model requests activate without the oracle shorthand", async () => {
    const skill = await skillFile("SKILL.md")
    const frontmatter = skill.split("---", 3)[1] ?? ""

    expect(frontmatter).toContain("consult other models")
    expect(frontmatter).toContain("reconcile their opinions")
  })

  test("the always-loaded Phase 0 frame names the document and approach intents", async () => {
    const skill = await skillFile("SKILL.md")
    const phaseZero = between(skill, "### Phase 0: Frame and Classify", "### Phase 1: Ground")

    expect(phaseZero).toContain("Document-take")
    expect(phaseZero).toContain("Approach-set")
  })

  test("consumer adaptation preserves decision substance and oracle activation", async () => {
    const skill = await skillFile("SKILL.md")
    const consumer = between(skill, "## Consumer and interaction", "## Artifact Root")
    expect(consumer).toContain("Lead with the decision")
    expect(consumer).toContain("evidence, material tradeoffs, uncertainty, and conditions")
    expect(consumer).toContain("return the result and leave continuation to its owner")
    expect(consumer).toContain("explicit oracle or named-peer request still runs the panel")
    expect(skill.split("---", 3)[1]).toContain("oracle panel")
  })

  test("intake and boundaries distinguish takes, findings reviews, and supplied approaches", async () => {
    const [intake, boundaries] = await Promise.all([
      skillFile("references/intake.md"),
      skillFile("references/boundaries.md"),
    ])

    expect(intake).toContain("**Document-take**")
    expect(intake).toContain("**Approach-set**")
    expect(boundaries).toContain('"review this doc"')
    expect(boundaries).toContain('"what do you think of this doc?"')
    expect(boundaries).toContain("`ce-doc-review`")
    expect(boundaries).toContain("Options developed")
    expect(boundaries).toContain("rough options needing development")
    expect(boundaries).toContain("`ce-bakeoff`")
    expect(boundaries).toContain("`ce-ideate`")
  })

  test("method keeps adoption grades and defines honest non-adoption outcomes", async () => {
    const method = await skillFile("references/method.md")

    for (const grade of ["**Adopt**", "**Trial**", "**Hold**", "**Reject**", "**Not-our-problem**"]) {
      expect(method).toContain(grade)
    }
    expect(method).toContain('**"Blocked — insufficient project grounding"**')
    expect(method).toContain('**"Blocked — external evidence unavailable"**')
    expect(method).toContain('**"Either is viable"**')
    expect(method).toContain("Never manufacture certainty with a scorecard")
  })
})

describe("ce-pov cross-model panel contract", () => {
  // Split by load-time: the body must route into the panel protocol before any
  // participation or offer decision (that pointer has to fire from the window),
  // while the protocol's own mechanics — granted authority, announcement, retry
  // approval, the shared tree — live in the reference the pointer mandates.
  test("loads the panel protocol before deciding whether to offer", async () => {
    const skill = await skillFile("SKILL.md")
    const phaseThree = between(skill, "### Phase 3: Point of View", "### Phase 4: Deliver and return")

    expect(phaseThree).toContain("may qualify for a proactive offer")
    expect(phaseThree).toContain("before resolving participation or deciding whether to offer")
    expect(phaseThree).toContain("references/cross-model-panel.md")
  })

  test("the panel protocol owns authority, announcement, and the shared tree", async () => {
    const panel = compact(await skillFile("references/cross-model-panel.md"))

    expect(panel).toContain("authorizes the panel protocol's normal read-only consultation")
    expect(panel).toContain("Announce the selected peers before dispatch")
    expect(panel).toMatch(/Ask only when a retry adds an unexpected recipient or intermediary/)
    expect(panel).toContain("shared working tree")
  })

  test("forms an independent solo POV before the panel and emits only after it finishes", async () => {
    const skill = await skillFile("SKILL.md")
    const phaseThree = between(skill, "### Phase 3: Point of View", "### Phase 4: Deliver and return")

    const formSolo = phaseThree.indexOf("form ce-pov's own independent POV")
    const runPanel = phaseThree.search(/[Ff]inish the panel branch/)
    const emitFinal = phaseThree.indexOf("Only then deliver")

    expect(formSolo).toBeGreaterThan(-1)
    expect(runPanel).toBeGreaterThan(formSolo)
    expect(emitFinal).toBeGreaterThan(runPanel)
    expect(phaseThree).toContain("Freeze that position")
    expect(phaseThree).toMatch(/keep it out of an independent peer's initial context/i)
    expect(phaseThree).toMatch(/critique that position|reconciliation round/)
  })

  test("discloses panel status after any summons even when no panel runs", async () => {
    const skill = await skillFile("SKILL.md")
    const panel = await skillFile("references/cross-model-panel.md")
    const phaseThree = between(skill, "### Phase 3: Point of View", "### Phase 4: Deliver and return")

    // Body pin: the disclosure itself must fire when the result is composed.
    // Corpus pins: how a summons is recognized across channels, and the
    // no-summons case, are decided inside the mandated panel reference.
    expect(phaseThree).toContain("states which peers ran")
    expect(panel).toMatch(/caller's paraphrase in one channel never cancels/)
    expect(panel).toMatch(/no summons keeps the solo result unchanged with no panel note/)
    expect(panel).toMatch(/summons was present but the panel branch never entered/)
  })

  test("continuation preserves authority without obligatory menus", async () => {
    const skill = await skillFile("SKILL.md")
    const followup = await skillFile("references/followup.md")
    expect(skill).toContain("For a requested write-up or continuation, read `references/followup.md`")
    expect(followup).toContain("original request authorized the downstream action")
    expect(followup).toContain("result must resolve the decision needed for that action")
    expect(followup).toContain("inherited scope")
    expect(followup).toContain("non-destructive and otherwise authorized")
    expect(followup).toContain("Do not add a menu or capture offer")
  })

  test("returns missing context without interviewing the user", async () => {
    const skill = await skillFile("SKILL.md")
    expect(skill).toContain("Blocked — missing context")
    expect(skill).toContain("Do not interview the user")
    expect(skill).toContain("The calling agent decides whether to ask for clarification")
  })

  test("delegates only an unresolved understanding question and retains the judgment", async () => {
    const skill = await skillFile("SKILL.md")
    expect(skill).toContain("judgment requires an explanation of unresolved behavior or design rationale")
    expect(skill).toContain("invoke `ce-explain`")
    expect(skill).toContain("Use adequate current evidence instead of repeating an investigation")
    expect(skill).toContain("Keep ownership of the judgment here")
    expect(skill).not.toContain("mode:return-to-caller")
  })

  test("uses the JSON Schema draft supported by the Claude CLI", async () => {
    const schema = JSON.parse(await skillFile("references/pov-schema.json"))

    expect(schema.$schema).toBe("http://json-schema.org/draft-07/schema#")
  })

  test("requires explicit movement and an independence receipt", async () => {
    const schema = JSON.parse(await skillFile("references/pov-schema.json"))

    expect(schema.required).toContain("movement")
    expect(schema.properties.movement.enum).toEqual(["initial", "moved", "held"])
    expect(schema.properties.independence_verified.type).toBe("boolean")
    expect(schema.properties.cross_model_target.type).toBe("string")
    expect(schema.properties.cross_model_harness.type).toBe("string")
    expect(schema.properties.serving_family.type).toBe("string")
  })

  test("pins participation counts and the complete stop-rule enum", async () => {
    const panel = await skillFile("references/cross-model-panel.md")

    expect(panel).toContain("shorthand for the panel behavior, not a keyword gate")
    expect(panel).toMatch(/consult other models.*independent peer opinions.*reconcile their disagreement/s)
    expect(panel).toMatch(/Named peers:\*\* exact and uncapped/)
    expect(panel).toContain("up to two reachable")
    for (const stop of ["**`confident`**", "**`no-movement`**", "**`limit-reached`**"]) {
      expect(panel).toContain(stop)
    }
    expect(panel).toMatch(/Route `confident` to\s+the \*\*Confident\*\* disclosure/)
    expect(panel).toMatch(/Route `no-movement` and `limit-reached` to\s+the \*\*Stalemate\*\* disclosure/)
    expect(panel).toContain("effective user-authorized finite limit")
    expect(panel).not.toContain("`cap-2`")
  })

  test("pins material dissent for every subject and bounded reconcile context", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    expect(prose).toContain("different adoption grade")
    expect(prose).toContain("different selected approach")
    expect(prose).toContain("document bottom lines that imply different reader actions")
    expect(prose).toContain("full original subject")
    expect(prose).toMatch(/five succinct.*source-attributed evidence bullets per voice/)
  })

  test("pins fixed-route announcement and bounded authority without secrecy claims", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    expect(prose).toContain("Resolve one concrete target")
    expect(prose).toContain("Announce the selected target and route")
    expect(prose).toMatch(/Invoking `oracle` authorizes.*read-only consultation/)
    expect(prose).toMatch(/retry would add an unexpected recipient or intermediary.*ask/)
    expect(prose).toMatch(/read-only|may not mutate/)
    expect(prose).toContain("cooperative")
    expect(prose).toMatch(/never promise that secrets.*are inaccessible/)
    expect(panel).not.toContain("privacy notice")
    expect(prose).toMatch(/Do not recite.*CLI versions.*commit hashes.*route health/)
    expect(prose).toContain("return failure to the host")
  })

  test("keeps initial independent payloads blind while critique and reconciliation expose positions", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const dispatch = between(panel, "## 4. Dispatch, wait, reap, and collect", "## 5. Detect dissent")
    const prose = compact(dispatch)

    expect(prose).toMatch(/initial `independent` round, exclude ce-pov's position and every other voice's conclusion/)
    expect(prose).toMatch(/proposal, document, or approach set.*subject.*fully available/)
    expect(prose).toMatch(/host's own argument.*is reconcile-round material, not round-1 material/)
    expect(prose).toMatch(/Define round-1 evidence by provenance/)
    expect(prose).toContain("rejecting every supplied option, or the framing itself, is a valid position")
    expect(prose).toContain("present the options symmetrically in the payload's own words")
    expect(prose).toMatch(/For `skeptic` mode, include ce-pov's position/)
    expect(prose).toMatch(/Reconciliation payloads.*include already-formed positions/)
    expect(prose).toMatch(/Do not duplicate readable files/)
  })

  test("packages a prior-opinion subject as first-class without capitulating", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const invocation = await skillFile("references/invocation.md")
    const prose = compact(panel)

    expect(panel).toContain("Prior-opinion subjects")
    expect(prose).toMatch(/already-formed position.*that position is the subject artifact and ships in the payload/)
    expect(prose).toMatch(/enter convergence \(unlike `skeptic` mode/)
    expect(panel).toContain("never capitulated to")
    expect(invocation).toContain("not a revision prompt")
  })

  test("grounds initial peers in the subject and shared tree without a host-curated project floor", async () => {
    const peer = await skillFile("references/agents/pov-peer.md")
    const prose = compact(peer)

    expect(prose).toMatch(/supplied subject.*shared working tree/)
    expect(prose).toContain("Do not require or infer a host-curated project summary")
    expect(prose).not.toContain("verified project floor")
    expect(prose).not.toContain("shared project floor")
  })

  test("uses the default reconciliation cap as a user-extensible checkpoint", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const reconcile = between(panel, "## 5. Detect dissent", "## 6. Decide and disclose")
    const prose = compact(reconcile)

    expect(prose).toMatch(/independent initial round plus at most two reconcile exchanges/)
    expect(prose).toMatch(/"one pass" or "one round" means no reconcile exchange/)
    expect(prose).toContain("cap stops automatic dispatch")
    expect(prose).toMatch(/Recommend a specific number of additional exchanges only when/)
    expect(prose).toMatch(/Further rounds require user approval/)
    expect(prose).toMatch(/new finite cap, never an open-ended loop/)
  })

  test("names the peer result artifact and pins result-path at job start", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    expect(prose).toContain('cross-model-pov.sh" --emit-target "<fixed-route>" "<model-id>"')
    expect(prose).toContain("Use the returned target for `--label` and pass `<run-dir>/pov-<target>.json` as `--result-path`.")
    expect(panel).toContain('--label "<target>" --result-path "<run-dir>/pov-<target>.json"')
  })

  test("keeps include and exclude path filters explicitly cooperative in the worker prompt", async () => {
    const worker = await skillFile("scripts/cross-model-pov.sh")
    const scopePrompt = between(worker, '<repository-read-scope enforcement=', "<subject-payload>")

    expect(scopePrompt).toContain("cooperative-unless-adapter-supported")
    expect(scopePrompt).toContain("INCLUDE_PATHS")
    expect(scopePrompt).toContain("EXCLUDE_PATHS")
  })

  test("pins fail-closed host attestation and classified skip evidence", async () => {
    const panel = await skillFile("references/cross-model-panel.md")

    expect(panel).toContain("host-provided markers and serving evidence")
    expect(panel).toContain("automatic discovery excludes")
    expect(panel).not.toContain("non-egressing authentication or capability probe")
    expect(panel).toContain("Do not preflight authentication there")
    expect(panel).toContain("provider-capable worker attempt owns authentication truth")
    expect(panel).toContain("rather than guessing")
    expect(panel).toContain("ownership-checked `result`")
    expect(panel).toContain("`peer skip evidence`")
    expect(panel).toContain("quota, authentication, or route failure")
  })

  test("documents complete bounded wait invocations without a separate shell sleep", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    // The runner owns the deadline and names the next step, so agents never hand-roll the poll loop.
    expect(panel).toContain(
      'wait --max-secs 30 --deadline-secs "${CROSS_MODEL_HARD_SECS:-600}" --deadline-grace-secs 10 <job-ids...>',
    )
    for (const line of ["`all settled`", "`waiting: ...`", "`deadline passed: reap <job-ids>, then wait once more; ...`"]) {
      expect(panel).toContain(line)
    }
    expect(prose).toMatch(/`--skill`, `--run-id`, and `--label` are start-only/)
    expect(prose).toMatch(/Do not add a separate shell sleep.*`wait` itself provides the bounded polling delay/)
  })

  test("pins repository grounding, snapshot identity, and common reconcile evidence", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    expect(prose).toContain("repository root")
    expect(prose).toContain("ordered include and exclude")
    expect(prose).toContain("cooperative")
    expect(prose).toContain("committed revision")
    expect(prose).toContain("dirty and untracked")
    expect(prose).toContain("before every reconcile dispatch")
    expect(prose).toContain("before final fold-in")
    for (const classification of ["`verified`", "`contradicted`", "`unverifiable`"]) {
      expect(panel).toContain(classification)
    }
  })

  test("pins Cursor-default identity and bounded adaptability without silent recipient changes", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const prose = compact(panel)

    expect(prose).toContain("Cursor default/Auto")
    expect(prose).toContain("Composer")
    expect(prose).toContain("Routing is adaptable only inside hard boundaries")
    expect(prose).toContain("declared preferred mapping first")
    expect(prose).toContain("same requested target")
    expect(prose).toContain("independence_verified")
    expect(prose).toMatch(/unexpected recipient or intermediary.*ask/)
    expect(prose).toContain("return failure to the host")
  })

  test("requires a named model for a pinned Cursor peer and keeps generic Gemini on Antigravity", async () => {
    const panel = await skillFile("references/cross-model-panel.md")
    const participants = compact(between(panel, "## 1. Resolve", "## 2. Normalize"))

    expect(participants).toContain("Choose `cursor-model` only when the user gives a specific Cursor model id or names a specific model via Cursor.")
    expect(participants).toContain("A request for a Gemini peer without a named Cursor model binds `antigravity`.")
    expect(participants).toContain("Pinned Cursor targets never enter automatic discovery, including bare `oracle`.")
    expect(participants).toMatch(/Count voices sharing the Cursor intermediary as at most one independent confirmation/)
    expect(panel).toMatch(/^\| Per-model Cursor target \| `cursor-model` \|$/m)
  })

  test("pins the four-part downstream handoff conjunction", async () => {
    const panel = await skillFile("references/cross-model-panel.md")

    expect(panel).toContain("original prompt explicitly authorized")
    expect(panel).toContain("non-stalemated")
    expect(panel).toMatch(/inherited\s+scope/)
    expect(panel).toContain("non-destructive")
    expect(panel).toContain("otherwise authorized")
  })

  test("the worker rejects output without non-empty string position and reasoning", async () => {
    const worker = await skillFile("scripts/cross-model-pov.sh")
    const usableOutputGate = between(worker, "pov_shaped()", "# Backward-compatible matrix")

    expect(usableOutputGate).toContain('(.position|type)=="string" and (.position|length)>0')
    expect(usableOutputGate).toContain('(.reasoning|type)=="string" and (.reasoning|length)>0')
    expect(usableOutputGate).toContain('.movement=="initial"')
    expect(usableOutputGate).toContain('.movement=="moved"')
    expect(usableOutputGate).toContain('.movement=="held"')
  })
})
