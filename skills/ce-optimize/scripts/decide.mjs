#!/usr/bin/env node
// Decide keep / revert / inconclusive / censored / degenerate for one
// candidate against the current best. Owns multi-objective eligibility,
// noise-aware comparison, the measurement-ladder next step, and the spread
// between identical runs of the unchanged baseline.
//
// Usage:
//   node decide.mjs                 # JSON on stdin
//   node decide.mjs <input.json>
//   node decide.mjs --spread [<input.json>]
//
// A spec with no `objectives` and no `ladder` reproduces the legacy
// single-primary + absolute noise_threshold rule, except that a delta
// inside the threshold is `inconclusive` rather than a silent revert.
//
// Input: { spec, baseline, candidate, holdout? }. `holdout` is a second
// { baseline, candidate } snapshot pair from the held-out set. When the spec
// configures a holdout and the pair is absent, a would-be keep returns
// `next_measurement: "holdout"` instead of keeping. When either snapshot
// carries a `cases` object, the output lists `regressions` (report only).
//
// `--spread` takes { spec, baseline }, where the baseline snapshot holds one
// sample per run of the unchanged code, and prints the spread record: how far
// identical runs differ per required objective, the protocol that follows, and
// the smallest gain it can see. Pass that record back as the `spread` key of
// the decide input, with the log's `harness_validation`. A gain inside the
// recorded spread is `inconclusive`, never a keep. A record that is not
// `complete` is an `error`: the baseline needs the runs its `reason` names.
// Without a `spread` key the decision is the one this script always made.

export function median(values) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function parseCheck(check) {
  const match = String(check).trim().match(/^(>=|<=|==|!=|>|<)\s*(.+)$/)
  if (!match) {
    throw new Error(`invalid gate check: ${check}`)
  }
  return { op: match[1], threshold: Number(match[2]) }
}

export function gatePasses(value, check) {
  const { op, threshold } = parseCheck(check)
  const n = finiteNumber(value)
  if (n == null || !Number.isFinite(threshold)) return false
  switch (op) {
    case ">=":
      return n >= threshold
    case "<=":
      return n <= threshold
    case ">":
      return n > threshold
    case "<":
      return n < threshold
    case "==":
      return n === threshold
    case "!=":
      return n !== threshold
    default:
      return false
  }
}

function signedDelta(baseline, candidate, direction) {
  return direction === "minimize" ? baseline - candidate : candidate - baseline
}

function finiteNumber(value) {
  if (value == null || value === "") return null
  const n = typeof value === "number" ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

function firstNonNegativeNumber(values, fallback) {
  for (const value of values) {
    const n = finiteNumber(value)
    if (n != null && n >= 0) return n
  }
  return fallback
}

function withoutFloatResidue(value) {
  return value == null ? null : Number(value.toPrecision(12))
}

function positiveInteger(value, fallback) {
  const n = typeof value === "number" ? value : Number(value)
  if (!Number.isInteger(n) || n < 1) return fallback
  return n
}

function verdictFromSigned(delta, threshold) {
  if (delta > threshold) return "improved"
  if (delta < -threshold) return "regressed"
  return "inconclusive"
}

function closedResult(fields) {
  return {
    eligible: false,
    next_measurement: "none",
    target_reached: false,
    improved_objectives: [],
    violated_objectives: [],
    comparisons: {},
    primary_delta: null,
    rank_score: 0,
    regressions: [],
    holdout: null,
    evidence: emptyEvidence(false),
    ...fields,
  }
}

function emptyEvidence(spreadMeasured) {
  return {
    spread_measured: spreadMeasured,
    cleared_spread: spreadMeasured ? false : null,
    runs: null,
    reference_runs: null,
    confirmed_by: null,
  }
}

function casePassed(value) {
  return value === true || value === 1 || value === "1" || value === "true" || value === "pass"
}

// Cases the reference passed and the candidate fails. Report only: this never
// changes the decision, and a missing `cases` object on either side yields [].
export function regressions(baseline, candidate) {
  const before = baseline?.cases
  const after = candidate?.cases
  if (!before || typeof before !== "object" || !after || typeof after !== "object") return []
  return Object.keys(before)
    .filter((id) => casePassed(before[id]) && id in after && !casePassed(after[id]))
    .sort()
}

function holdoutConfigured(spec) {
  if (spec.measurement?.holdout?.command) return true
  const seed = spec.judge?.confirmation_seed
  if (seed == null) return false
  return spec.primary?.type === "judge" && seed !== (spec.judge?.sample_seed ?? 42)
}

function configuredAggregation(value) {
  return value === "mean" || value === "min" || value === "max" ? value : "median"
}

function aggregateSamples(samples, method) {
  if (!samples.length) return null
  if (method === "mean") return samples.reduce((sum, value) => sum + value, 0) / samples.length
  if (method === "min") return Math.min(...samples)
  if (method === "max") return Math.max(...samples)
  return median(samples)
}

function valueBundle(raw, aggregation = "median") {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const samples = Array.isArray(raw.samples) ? raw.samples.map(finiteNumber) : []
    if (samples.some((n) => n == null)) return { aggregate: null, samples: [] }
    const aggregate = samples.length
      ? aggregateSamples(samples, aggregation)
      : finiteNumber(raw.aggregate)
    return { aggregate: aggregate ?? null, samples }
  }
  if (raw != null && typeof raw !== "object") {
    const n = finiteNumber(raw)
    return n == null ? { aggregate: null, samples: [] } : { aggregate: n, samples: [] }
  }
  return null
}

function metricBundle(source, name, aggregation, type) {
  if (!source) return null
  const containers =
    type === "judge"
      ? [source.judge?.[name], source.metrics?.[name], source.diagnostics?.[name], source.gates?.[name]]
      : [source.metrics?.[name], source.judge?.[name], source.diagnostics?.[name], source.gates?.[name]]
  for (const raw of containers) {
    if (raw === undefined) continue
    return valueBundle(raw, aggregation)
  }
  return null
}

function normalizeSpec(spec) {
  const metric = spec.metric ?? {}
  const measurement = spec.measurement ?? {}
  const stability = spec.stability ?? measurement.stability ?? {}
  const primary = spec.primary ?? metric.primary ?? {}
  const judge = spec.judge ?? metric.judge
  const comparison = spec.comparison ?? stability.comparison
  return {
    ...spec,
    primary,
    objectives: spec.objectives ?? metric.objectives,
    degenerate_gates: spec.degenerate_gates ?? metric.degenerate_gates,
    judge,
    comparison,
    ladder: spec.ladder ?? stability.ladder ?? {},
    stability_mode: spec.stability_mode ?? stability.mode,
    aggregation: configuredAggregation(spec.aggregation ?? stability.aggregation),
    repeat_count: spec.repeat_count ?? stability.repeat_count,
    noise_threshold: spec.noise_threshold ?? stability.noise_threshold,
    minimum_improvement:
      spec.minimum_improvement ?? comparison?.minimum_improvement ?? judge?.minimum_improvement,
    measurement,
    stability,
  }
}

function comparisonDefaults(spec, protocolMethod) {
  const stability = spec.stability ?? spec.measurement?.stability ?? {}
  const comparison = spec.comparison ?? stability.comparison ?? {}
  const usesJudge = spec.primary?.type === "judge" || spec.judge != null
  return {
    method: comparison.method ?? protocolMethod ?? "absolute",
    noise_threshold: firstNonNegativeNumber(
      [comparison.noise_threshold, spec.noise_threshold, stability.noise_threshold],
      0.02,
    ),
    relative_threshold: firstNonNegativeNumber([comparison.relative_threshold], 0.05),
    minimum_improvement: firstNonNegativeNumber(
      [comparison.minimum_improvement, spec.minimum_improvement, spec.judge?.minimum_improvement],
      usesJudge ? 0.3 : null,
    ),
  }
}

function ladderCounts(spec) {
  const ladder = spec.ladder ?? {}
  const exploratoryPairs = positiveInteger(ladder.exploratory_pairs, 1)
  const confirmationRepeats = positiveInteger(ladder.confirmation_repeats ?? spec.repeat_count, 5)
  return {
    exploratoryPairs,
    confirmationRepeats: Math.max(confirmationRepeats, exploratoryPairs),
  }
}

function resolveProtocol(spec, { recorded, reproducible, zeroBaseline } = {}) {
  const method = spec.comparison?.method
  const mode = spec.stability_mode ?? (spec.ladder?.enabled ? "ladder" : null)
  if (mode) {
    let repeatCount = 1
    if (mode === "ladder") repeatCount = ladderCounts(spec).confirmationRepeats
    else if (mode !== "stable") repeatCount = positiveInteger(spec.repeat_count, 5)
    return { mode, repeat_count: repeatCount, method: method ?? "absolute", source: "spec" }
  }
  if (recorded?.mode) {
    return {
      mode: recorded.mode,
      repeat_count: positiveInteger(recorded.repeat_count, 1),
      method: method ?? recorded.method ?? "absolute",
      source: recorded.source ?? "default",
    }
  }
  if (reproducible === false) {
    return {
      mode: "repeat",
      repeat_count: positiveInteger(spec.repeat_count, 3),
      method: method ?? (zeroBaseline ? "absolute" : "paired"),
      source: "default",
    }
  }
  if (reproducible === true) {
    return { mode: "stable", repeat_count: 1, method: method ?? "absolute", source: "default" }
  }
  return null
}

function configuredThreshold(comparison, type, baselineValue) {
  const judgeFloor = type === "judge" ? comparison.minimum_improvement : null
  if (comparison.method !== "relative" && comparison.method !== "paired") {
    return judgeFloor ?? comparison.noise_threshold
  }
  const denom = Math.abs(baselineValue)
  if (!(denom > 0)) return null
  return Math.max(comparison.relative_threshold * denom, judgeFloor ?? 0)
}

function requiredObjectives(spec) {
  const primary = spec.primary ?? {}
  const listed = Array.isArray(spec.objectives) ? spec.objectives : []
  const extras = listed
    .map((objective) => ({
      name: objective.name,
      direction: objective.direction ?? primary.direction ?? "maximize",
      role: objective.role ?? "required",
      type: objective.type ?? "hard",
      target: objective.target ?? null,
      max_regression: objective.max_regression ?? null,
    }))
    .filter((objective) => objective.role !== "secondary")
  if (!primary.name) return extras
  const listedPrimary = extras.find((objective) => objective.name === primary.name)
  return [
    {
      name: primary.name,
      direction: primary.direction ?? listedPrimary?.direction ?? "maximize",
      role: "required",
      type: primary.type ?? listedPrimary?.type ?? "hard",
      target: primary.target ?? listedPrimary?.target ?? null,
      max_regression: listedPrimary?.max_regression ?? primary.max_regression ?? null,
    },
    ...extras.filter((objective) => objective.name !== primary.name),
  ]
}

export function compareObjective({
  baselineValue,
  candidateValue,
  baselineSamples,
  candidateSamples,
  direction,
  type,
  comparison,
  maxRegression,
  spread,
}) {
  const delta = signedDelta(baselineValue, candidateValue, direction)
  const denom = Math.abs(baselineValue)
  const relative = denom > 0 ? delta / denom : 0
  const absThreshold =
    type === "judge" && comparison.minimum_improvement != null
      ? comparison.minimum_improvement
      : comparison.noise_threshold
  const relativeThreshold = comparison.relative_threshold

  let verdict
  if ((comparison.method === "relative" || comparison.method === "paired") && denom <= 0) {
    verdict = "inconclusive"
  } else if (comparison.method === "relative") {
    verdict = verdictFromSigned(relative, relativeThreshold)
  } else if (comparison.method === "paired") {
    const baseSamples = baselineSamples?.filter((n) => n != null) ?? []
    const candSamples = candidateSamples?.filter((n) => n != null) ?? []
    const threshold = relativeThreshold * denom
    if (!baseSamples.length || !candSamples.length) {
      verdict =
        type === "judge"
          ? verdictFromSigned(delta, absThreshold)
          : verdictFromSigned(delta, threshold) === "regressed"
            ? "regressed"
            : "inconclusive"
    } else if (candSamples.length > baseSamples.length) {
      verdict = "inconclusive"
    } else {
      const diffs = candSamples.map((value, index) =>
        signedDelta(baseSamples[index], value, direction),
      )
      const lo = Math.min(...diffs)
      const hi = Math.max(...diffs)
      if (verdictFromSigned(lo, threshold) === "improved") verdict = "improved"
      else if (verdictFromSigned(hi, threshold) === "regressed") verdict = "regressed"
      else verdict = "inconclusive"
    }
  } else {
    verdict = verdictFromSigned(delta, absThreshold)
  }

  if (
    type === "judge" &&
    comparison.minimum_improvement != null &&
    verdict === "improved" &&
    delta <= comparison.minimum_improvement
  ) {
    verdict = "inconclusive"
  }

  // Both sides lose their float residue, so a gain equal to the spread in the
  // metric's own decimals never reads as larger than it.
  const measuredSpread = withoutFloatResidue(finiteNumber(spread))
  const clearedSpread = measuredSpread == null ? null : withoutFloatResidue(delta) > measuredSpread
  if (verdict === "improved" && clearedSpread === false) verdict = "inconclusive"

  let violated = verdict === "regressed"
  if (maxRegression && verdict !== "improved") {
    const rawBound = Number(maxRegression.value)
    if (Number.isFinite(rawBound) && rawBound >= 0) {
      const bound = maxRegression.type === "relative" ? rawBound * denom : rawBound
      violated = -delta > bound
      if (violated) verdict = "regressed"
    }
  }

  if (measuredSpread == null) return { verdict, delta, relative, violated }
  return { verdict, delta, relative, violated, spread: measuredSpread, cleared_spread: clearedSpread }
}

function evaluateGates(spec, candidate) {
  const gates = Array.isArray(spec.degenerate_gates) ? spec.degenerate_gates : []
  const values = candidate?.gates ?? {}
  const failures = []
  for (const gate of gates) {
    if (!gatePasses(values[gate.name], gate.check)) {
      failures.push(gate.name)
    }
  }
  return failures
}

function futilityBound(futility, baselineValue, direction) {
  const factor = finiteNumber(futility.worse_factor ?? 1.2)
  const baseline = finiteNumber(baselineValue)
  if (factor == null || factor <= 1 || baseline == null || baseline <= 0) return null
  return direction === "minimize" ? baseline * factor : baseline / factor
}

function isFutile({
  ladder,
  direction,
  baselineValue,
  candidateValue,
  elapsedSeconds,
  sampleCount,
  enabled,
}) {
  const futility = ladder.futility
  if (!enabled || futility == null || typeof futility !== "object") return false

  const afterElapsed = finiteNumber(futility.after_elapsed_seconds)
  if (
    afterElapsed != null &&
    afterElapsed > 0 &&
    elapsedSeconds != null &&
    Number(elapsedSeconds) >= afterElapsed &&
    signedDelta(baselineValue, candidateValue, direction) <= 0
  ) {
    return true
  }

  const bound = futilityBound(futility, baselineValue, direction)
  if (bound == null || candidateValue == null) return false
  const worse = signedDelta(bound, candidateValue, direction) <= 0
  return worse && (sampleCount ?? 1) <= (ladder.exploratory_pairs ?? 1)
}

function compareRequired({
  required,
  comparison,
  aggregation,
  baseline,
  candidate,
  ladderEnabled,
  confirmationRepeats,
  spreads,
}) {
  const comparisons = {}
  const improved = []
  const violated = []
  const missing = []
  const incompleteBaselines = []
  const candidateBundles = {}
  const baselineBundles = {}

  for (const objective of required) {
    const base = metricBundle(baseline, objective.name, aggregation, objective.type)
    const cand = metricBundle(candidate, objective.name, aggregation, objective.type)
    baselineBundles[objective.name] = base
    candidateBundles[objective.name] = cand
    if (!base || base.aggregate == null || !cand || cand.aggregate == null) {
      missing.push(objective.name)
      continue
    }
    if (comparison.method === "paired" && base.samples.length && cand.samples.length) {
      const requiredSamples = Math.max(cand.samples.length, ladderEnabled ? confirmationRepeats : 1)
      if (base.samples.length < requiredSamples) {
        incompleteBaselines.push(
          `${objective.name} (${base.samples.length} observed, ${requiredSamples} required)`,
        )
        continue
      }
    }
    const result = compareObjective({
      baselineValue: base.aggregate,
      candidateValue: cand.aggregate,
      baselineSamples: base.samples,
      candidateSamples: cand.samples,
      direction: objective.direction,
      type: objective.type,
      comparison,
      maxRegression: objective.max_regression,
      spread: spreads[objective.name],
    })
    comparisons[objective.name] = result
    if (result.verdict === "improved") improved.push({ name: objective.name, ...result })
    if (result.violated) violated.push(objective.name)
  }

  return { comparisons, improved, violated, missing, incompleteBaselines, candidateBundles, baselineBundles }
}

// The held-out pair is scored with the same gates, objectives, and thresholds
// as the selection pair. It confirms a keep; it never selects. A holdout that
// does not improve an objective the selection improved withholds the keep.
function confirmHoldout({
  spec,
  holdout,
  required,
  comparison,
  aggregation,
  selectionImproved,
  spreads,
  ladderEnabled = false,
  requiredRepeats = 1,
}) {
  const gateFailures = evaluateGates(spec, holdout.candidate)
  if (gateFailures.length) {
    return {
      comparisons: {},
      improved_objectives: [],
      violated_objectives: gateFailures,
      agrees: false,
      decision: "degenerate",
      reason: `holdout degenerate gate failed: ${gateFailures.join(", ")}`,
    }
  }
  const compared = compareRequired({
    required,
    comparison,
    aggregation,
    baseline: holdout.baseline ?? {},
    candidate: holdout.candidate ?? {},
    ladderEnabled,
    confirmationRepeats: requiredRepeats,
    spreads,
  })
  const summary = {
    comparisons: compared.comparisons,
    improved_objectives: compared.improved.map((item) => item.name),
    violated_objectives: compared.violated,
  }
  if (compared.missing.length) {
    return {
      ...summary,
      agrees: false,
      decision: "error",
      reason: `holdout missing required metric: ${compared.missing.join(", ")}`,
    }
  }
  // The holdout is measured under the same protocol as the selection pair:
  // both sides must carry the protocol's repeat count before it can confirm.
  const insufficientSamples = required
    .map((objective) => {
      const baseCount =
        compared.baselineBundles[objective.name]?.samples?.length ||
        positiveInteger(holdout.baseline?.sample_count, 1)
      const candCount =
        compared.candidateBundles[objective.name]?.samples?.length ||
        positiveInteger(holdout.candidate?.sample_count, 1)
      return { name: objective.name, baseCount, candCount }
    })
    .filter(({ baseCount, candCount }) => baseCount < requiredRepeats || candCount < requiredRepeats)
    .map(
      ({ name, baseCount, candCount }) =>
        `${name} (baseline ${baseCount} of ${requiredRepeats} required, candidate ${candCount} of ${requiredRepeats} required)`,
    )
  if (insufficientSamples.length) {
    return {
      ...summary,
      agrees: false,
      decision: "error",
      reason: `holdout has insufficient samples: ${insufficientSamples.join(", ")}`,
    }
  }
  if (compared.incompleteBaselines.length) {
    return {
      ...summary,
      agrees: false,
      decision: "error",
      reason: `holdout has insufficient paired baseline samples: ${compared.incompleteBaselines.join(", ")}`,
    }
  }
  if (compared.violated.length) {
    return {
      ...summary,
      agrees: false,
      decision: "revert",
      reason: `holdout regressed ${compared.violated.join(", ")}`,
    }
  }
  if (!compared.improved.some((item) => selectionImproved.includes(item.name))) {
    return {
      ...summary,
      agrees: false,
      decision: "inconclusive",
      reason: `holdout did not confirm the selection gain in ${selectionImproved.join(", ")}`,
    }
  }
  return { ...summary, agrees: true, decision: "keep", reason: null }
}

function rankScore(primaryComparison, improved) {
  if (primaryComparison?.verdict === "improved") return primaryComparison.relative ?? 0
  if (!improved.length) return primaryComparison?.relative ?? 0
  return Math.max(...improved.map((item) => item.relative ?? 0))
}

// How far identical runs of the unchanged baseline differ, and what follows
// from it. The baseline snapshot holds one sample per run. A judge primary is
// never treated as reproducible; a hard target is reproducible only when every
// required objective returned the same value on every run.
export function spreadRecord(input) {
  const spec = normalizeSpec(input.spec ?? {})
  const baseline = input.baseline ?? {}
  const primary = spec.primary ?? {}
  const aggregation = spec.aggregation ?? "median"
  const measured = requiredObjectives(spec).map((objective) => {
    const bundle = metricBundle(baseline, objective.name, aggregation, objective.type)
    const samples = bundle?.samples ?? []
    return {
      name: objective.name,
      type: objective.type,
      value: bundle?.aggregate ?? null,
      runs: samples.length || (bundle?.aggregate != null ? 1 : 0),
      spread: samples.length >= 2 ? withoutFloatResidue(Math.max(...samples) - Math.min(...samples)) : null,
    }
  })
  const runs = measured.length ? Math.min(...measured.map((item) => item.runs)) : 0
  const differed = measured.some((item) => item.spread > 0)
  let reproducible = null
  if (primary.type === "judge" || differed) reproducible = false
  else if (runs >= 2) reproducible = true

  const protocol = primary.name
    ? resolveProtocol(spec, { reproducible, zeroBaseline: measured.some((item) => item.value === 0) })
    : null
  const baselineRunsRequired = Math.max(2, protocol?.repeat_count ?? 1)
  const comparison = comparisonDefaults(spec, protocol?.method)
  const objectives = {}
  for (const item of measured) {
    const threshold =
      item.value == null ? null : withoutFloatResidue(configuredThreshold(comparison, item.type, item.value))
    objectives[item.name] = {
      runs: item.runs,
      spread: item.spread,
      threshold,
      smallest_visible_gain:
        item.spread == null || threshold == null ? null : Math.max(item.spread, threshold),
    }
  }

  const missing = measured.filter((item) => item.runs === 0).map((item) => item.name)
  let reason = null
  if (!primary.name) reason = "missing primary metric"
  else if (missing.length) reason = `missing required metric: ${missing.join(", ")}`
  else if (runs < baselineRunsRequired) {
    reason = `the baseline has ${runs} of ${baselineRunsRequired} runs this protocol needs`
  }

  return {
    runs,
    reproducible,
    complete: reason == null,
    baseline_runs_required: baselineRunsRequired,
    protocol,
    objectives,
    reason,
  }
}

function recordedSpreads(record, required) {
  const spreads = {}
  for (const objective of required) {
    const spread = finiteNumber(record?.objectives?.[objective.name]?.spread)
    if (spread != null) spreads[objective.name] = spread
  }
  return spreads
}

function runCount(bundles, required, snapshot) {
  return Math.min(
    ...required.map((objective) => {
      const fromSamples = bundles[objective.name]?.samples?.length
      if (Number.isInteger(fromSamples) && fromSamples > 0) return fromSamples
      return positiveInteger(snapshot.sample_count, 1)
    }),
  )
}

function confirmedBy(improved, required, calibration) {
  if (!improved.length) return null
  const judged = improved.some(
    (item) => required.find((objective) => objective.name === item.name)?.type === "judge",
  )
  if (!judged) return "measurement"
  return calibration === "passed" ? "judge_checked_against_user_labels" : "unvalidated_judge"
}

export function decide(input) {
  const spec = normalizeSpec(input.spec ?? {})
  const baseline = input.baseline ?? {}
  const candidate = input.candidate ?? {}
  const primary = spec.primary ?? {}
  if (!primary.name) {
    return closedResult({ decision: "error", reason: "missing primary metric" })
  }
  const record = input.spread && typeof input.spread === "object" ? input.spread : null
  if (record && record.complete === false) {
    return closedResult({
      decision: "error",
      reason: `baseline spread record is incomplete: ${record.reason ?? "measure the baseline again"}`,
    })
  }
  const protocol = resolveProtocol(spec, { recorded: record?.protocol })
  const comparison = comparisonDefaults(spec, protocol?.method)
  const required = requiredObjectives(spec)
  const spreads = recordedSpreads(record, required)
  const spreadMeasured = Object.keys(spreads).length > 0
  const ladder = spec.ladder ?? {}
  const ladderEnabled = Boolean(ladder.enabled || spec.stability_mode === "ladder")
  const { exploratoryPairs, confirmationRepeats } = ladderCounts(spec)
  const closed = (fields) => closedResult({ ...fields, evidence: emptyEvidence(spreadMeasured) })

  if (candidate.smoke_passed === false) {
    return closed({ decision: "degenerate", reason: "smoke test failed" })
  }

  const gateFailures = evaluateGates(spec, candidate)
  if (gateFailures.length) {
    return closed({
      decision: "degenerate",
      violated_objectives: gateFailures,
      reason: `degenerate gate failed: ${gateFailures.join(", ")}`,
    })
  }

  const aggregation = spec.aggregation ?? "median"
  const compared = compareRequired({
    required,
    comparison,
    aggregation,
    baseline,
    candidate,
    ladderEnabled,
    confirmationRepeats,
    spreads,
  })
  const { comparisons, improved, violated, missing, incompleteBaselines, candidateBundles, baselineBundles } =
    compared

  if (missing.length) {
    return closed({
      decision: "error",
      comparisons,
      reason: `missing required metric: ${missing.join(", ")}`,
    })
  }

  if (incompleteBaselines.length) {
    // Ladder next steps collect candidate samples; they cannot repair the baseline.
    return closed({
      decision: "error",
      comparisons,
      reason: `insufficient paired baseline samples: ${incompleteBaselines.join(", ")}`,
    })
  }

  const primaryBundle =
    candidateBundles[primary.name] ?? metricBundle(candidate, primary.name, aggregation, primary.type)
  const baselinePrimary =
    baselineBundles[primary.name] ?? metricBundle(baseline, primary.name, aggregation, primary.type)
  const primaryComparison = comparisons[primary.name] ?? null
  const eligible = improved.length > 0 && violated.length === 0
  const improvedNames = improved.map((item) => item.name)
  const stillContending = required.some(
    (objective) => comparisons[objective.name]?.verdict === "inconclusive",
  )
  const sampleCount = runCount(candidateBundles, required, candidate)

  if (
    !eligible &&
    !stillContending &&
    isFutile({
      ladder,
      direction: primary.direction,
      baselineValue: baselinePrimary?.aggregate,
      candidateValue: primaryBundle?.aggregate,
      elapsedSeconds: candidate.elapsed_seconds,
      sampleCount,
      enabled: ladderEnabled,
    })
  ) {
    return closed({
      decision: "censored",
      improved_objectives: improvedNames,
      violated_objectives: violated,
      comparisons,
      primary_delta: primaryComparison?.delta ?? null,
      reason: "noncompetitive under the predeclared futility bound",
    })
  }

  const withTargets = required.filter((objective) => objective.target != null)
  const targetReached =
    withTargets.length > 0 &&
    withTargets.every((objective) => {
      const value = candidateBundles[objective.name]?.aggregate
      if (value == null) return false
      return signedDelta(objective.target, value, objective.direction) >= 0
    })

  let decision
  if (eligible) decision = "keep"
  else if (violated.length) decision = "revert"
  else if (stillContending) decision = "inconclusive"
  else decision = "revert"

  let nextMeasurement = "none"
  if (ladderEnabled && ladder.smoke_command && candidate.smoke_passed == null) {
    nextMeasurement = "smoke"
  } else if (ladderEnabled && (decision === "keep" || decision === "inconclusive")) {
    const confirming = decision === "keep"
    const sampleBudget = confirming
      ? confirmationRepeats
      : Math.min(exploratoryPairs + 1, confirmationRepeats)
    if (sampleCount < sampleBudget) {
      if (confirming) decision = "promising"
      if (sampleCount < exploratoryPairs) nextMeasurement = "exploratory"
      else nextMeasurement = confirming ? "confirm" : "add_sample"
    }
  }

  const insideSpread = required
    .map((objective) => objective.name)
    .filter((name) => {
      const result = comparisons[name]
      return result?.verdict === "inconclusive" && result.cleared_spread === false && result.delta > 0
    })

  let reason = "no required objective improved"
  if (eligible) {
    reason = `improved ${improvedNames.join(", ")} without violating other required objectives`
  } else if (decision === "inconclusive") {
    reason = insideSpread.length
      ? `gain inside the measured spread between identical runs: ${insideSpread.join(", ")}`
      : "delta inside the comparison threshold"
  } else if (violated.length) {
    reason = `violated ${violated.join(", ")}`
  }

  if (record && protocol?.mode === "repeat" && decision === "keep" && sampleCount < protocol.repeat_count) {
    decision = "promising"
    nextMeasurement = "confirm"
    reason = `would keep on ${sampleCount} of ${protocol.repeat_count} runs; measure the rest before keeping`
  }

  // A holdout is scored only once the selection comparison would keep.
  let holdout = null
  let keepEligible = eligible
  if (decision === "keep" && nextMeasurement === "none" && holdoutConfigured(spec)) {
    if (input.holdout == null) {
      decision = "promising"
      nextMeasurement = "holdout"
      reason = "selection comparison would keep; held-out confirmation still missing"
    } else {
      holdout = confirmHoldout({
        spec,
        holdout: input.holdout,
        required,
        comparison,
        aggregation,
        selectionImproved: improvedNames,
        spreads,
        ladderEnabled,
        requiredRepeats: ladderEnabled
          ? confirmationRepeats
          : protocol?.mode === "repeat"
            ? protocol.repeat_count
            : 1,
      })
      if (!holdout.agrees) {
        decision = holdout.decision
        keepEligible = false
        reason = holdout.reason
      }
    }
  }

  return {
    decision,
    eligible: keepEligible,
    next_measurement: nextMeasurement,
    target_reached: targetReached,
    improved_objectives: improvedNames,
    violated_objectives: violated,
    comparisons,
    primary_delta: primaryComparison?.delta ?? null,
    rank_score: rankScore(primaryComparison, improved),
    regressions: regressions(baseline, candidate),
    holdout,
    evidence: {
      spread_measured: spreadMeasured,
      cleared_spread: spreadMeasured
        ? improved.length > 0 &&
          improved.every((item) => item.cleared_spread === true) &&
          (holdout == null || holdout.agrees)
        : null,
      runs: sampleCount,
      reference_runs: runCount(baselineBundles, required, baseline),
      confirmed_by: confirmedBy(improved, required, input.harness_validation?.calibration),
    },
    reason,
  }
}

function isCli(argv = process.argv) {
  const entry = argv[1] ?? ""
  return entry.endsWith("decide.mjs")
}

async function runCli(argv = process.argv, io = process) {
  const { readFileSync } = await import("node:fs")
  const args = argv.slice(2)
  const spread = args[0] === "--spread"
  const file = spread ? args[1] : args[0]
  const input = JSON.parse(readFileSync(file && file !== "-" ? file : 0, "utf8"))
  io.stdout.write(`${JSON.stringify(spread ? spreadRecord(input) : decide(input), null, 2)}\n`)
}

if (isCli()) {
  await runCli()
}
