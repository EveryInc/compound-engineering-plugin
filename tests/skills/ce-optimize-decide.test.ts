import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import {
  compareObjective,
  decide,
  gatePasses,
  median,
  regressions,
  spreadRecord,
} from "../../skills/ce-optimize/scripts/decide.mjs"

setDefaultTimeout(20_000)

const SKILL_DIR = path.join(import.meta.dir, "..", "..", "skills", "ce-optimize")
const DECIDE = path.join(SKILL_DIR, "scripts", "decide.mjs")
const MEASURE = path.join(SKILL_DIR, "scripts", "measure.sh")
const SCHEMA = readFileSync(path.join(SKILL_DIR, "references", "optimize-spec-schema.yaml"), "utf8")
const LOG_SCHEMA = readFileSync(path.join(SKILL_DIR, "references", "experiment-log-schema.yaml"), "utf8")
const EXAMPLE = readFileSync(
  path.join(SKILL_DIR, "references", "example-expensive-benchmark-spec.yaml"),
  "utf8",
)
const LOOP = readFileSync(path.join(SKILL_DIR, "references", "loop.md"), "utf8")
const SPEC = readFileSync(path.join(SKILL_DIR, "references", "spec.md"), "utf8")
const MEASUREMENT = readFileSync(path.join(SKILL_DIR, "references", "measurement.md"), "utf8")
const PERSISTENCE = readFileSync(path.join(SKILL_DIR, "references", "persistence.md"), "utf8")
const TEMPLATE = readFileSync(
  path.join(SKILL_DIR, "references", "experiment-prompt-template.md"),
  "utf8",
)
const WRAP_UP = readFileSync(path.join(SKILL_DIR, "references", "wrap-up.md"), "utf8")
const SKILL_BODY = readFileSync(path.join(SKILL_DIR, "SKILL.md"), "utf8")

const BASELINE_WALL = 372.869
const OBSERVED = {
  nestedConcurrency2: 722.742,
  pythonSerialized: 513.811,
  reusedStub: 494.657,
  nestedConcurrency8: 924.515,
}

function hardSpec<T extends Record<string, unknown> = {}>(overrides: T = {} as T) {
  return {
    primary: { name: "wall_seconds", direction: "minimize", type: "hard" },
    degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
    comparison: { method: "absolute", noise_threshold: 0.02 },
    ...overrides,
  }
}

function snapshot(wall: number, extras: Record<string, unknown> = {}) {
  return {
    gates: { suite_passed: 1 },
    metrics: {
      wall_seconds: { aggregate: wall, samples: [wall] },
    },
    sample_count: 1,
    ...extras,
  }
}

describe("ce-optimize decide helpers", () => {
  test("median matches the configured aggregation for odd and even samples", () => {
    expect(median([504.309, 368.915, 372.869])).toBe(372.869)
    expect(median([1, 2, 3, 4])).toBe(2.5)
  })

  test("gate operators match the spec schema", () => {
    expect(gatePasses(1, "== 1")).toBe(true)
    expect(gatePasses(0.95, ">= 1.0")).toBe(false)
    expect(gatePasses(0, "<= 0")).toBe(true)
    expect(gatePasses(1, "!= 0")).toBe(true)
    expect(gatePasses("not-a-number", "!= 0")).toBe(false)
    expect(gatePasses(NaN, "!= 0")).toBe(false)
  })
})

describe("legacy single-primary absolute comparison", () => {
  const spec = hardSpec()
  const baseline = snapshot(10)

  test("a delta inside noise_threshold is inconclusive, not a keep", () => {
    const result = decide({ spec, baseline, candidate: snapshot(9.99) })
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
    expect(result.next_measurement).toBe("none")
  })

  test("an improvement above noise_threshold is a keep", () => {
    const result = decide({ spec, baseline, candidate: snapshot(9.97) })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
    expect(result.improved_objectives).toEqual(["wall_seconds"])
  })

  test("a clear regression is a revert", () => {
    const result = decide({ spec, baseline, candidate: snapshot(10.05) })
    expect(result.decision).toBe("revert")
    expect(result.eligible).toBe(false)
    expect(result.violated_objectives).toEqual(["wall_seconds"])
  })

  test("a failed degenerate gate is degenerate even if the primary improved", () => {
    const result = decide({
      spec,
      baseline,
      candidate: { gates: { suite_passed: 0 }, metrics: { wall_seconds: { aggregate: 1, samples: [1] } } },
    })
    expect(result.decision).toBe("degenerate")
    expect(result.eligible).toBe(false)
  })

  test("a non-finite gate value fails != instead of passing as NaN", () => {
    const spec = hardSpec({
      degenerate_gates: [{ name: "valid", check: "!= 0" }],
    })
    const result = decide({
      spec,
      baseline: snapshot(10, { gates: { valid: 1 } }),
      candidate: {
        gates: { valid: "not-a-number" },
        metrics: { wall_seconds: { aggregate: 1, samples: [1] } },
      },
    })
    expect(result.decision).toBe("degenerate")
    expect(result.eligible).toBe(false)
    expect(result.violated_objectives).toContain("valid")
  })

  test("a canonical nested spec keeps a clear primary improvement", () => {
    const spec = {
      metric: {
        primary: { name: "wall_seconds", direction: "minimize", type: "hard" },
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      },
      measurement: {
        stability: {
          mode: "stable",
          noise_threshold: 0.02,
          comparison: { method: "absolute" },
        },
      },
    }
    const result = decide({ spec, baseline: snapshot(10), candidate: snapshot(9.97) })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
    expect(result.improved_objectives).toEqual(["wall_seconds"])
  })

  test("a nested spec with required objectives keeps a CI-only win", () => {
    const spec = {
      metric: {
        primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
        objectives: [{ name: "ci_critical_path_seconds", direction: "minimize", role: "required" }],
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      },
      measurement: {
        stability: {
          comparison: { method: "relative", relative_threshold: 0.05 },
        },
      },
    }
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 101, samples: [101] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
  })

  test("a payload with no primary is an error, not an empty-required inconclusive", () => {
    const result = decide({
      spec: { degenerate_gates: [{ name: "suite_passed", check: "== 1" }] },
      baseline: snapshot(10),
      candidate: snapshot(1),
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain("primary")
  })

  test("the declared stability noise_threshold is the absolute bar when comparison omits it", () => {
    const spec = hardSpec({
      comparison: { method: "absolute" },
      measurement: { stability: { noise_threshold: 0.05 } },
    })
    const insideDefault = decide({ spec, baseline, candidate: snapshot(9.97) })
    expect(insideDefault.decision).toBe("inconclusive")
    expect(insideDefault.eligible).toBe(false)

    const aboveDeclared = decide({ spec, baseline, candidate: snapshot(9.94) })
    expect(aboveDeclared.decision).toBe("keep")
  })

  test("a non-finite required aggregate is an error, not an eligible keep", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [{ name: "ci_critical_path_seconds", direction: "minimize", role: "required" }],
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: "bad", samples: ["bad"] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
      },
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.reason).toContain("local_wall_seconds")
  })
})

describe("multi-objective acceptance", () => {
  const spec = hardSpec({
    primary: { name: "local_wall_seconds", direction: "minimize", type: "hard", target: 300 },
    objectives: [
      { name: "local_wall_seconds", direction: "minimize", role: "required", target: 300 },
      { name: "ci_critical_path_seconds", direction: "minimize", role: "required", target: 90 },
      { name: "runner_minutes", direction: "minimize", role: "required", target: 40 },
    ],
    comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
  })

  const baseline = {
    gates: { suite_passed: 1 },
    metrics: {
      local_wall_seconds: { aggregate: BASELINE_WALL, samples: [BASELINE_WALL] },
      ci_critical_path_seconds: { aggregate: 120, samples: [120] },
      runner_minutes: { aggregate: 50, samples: [50] },
    },
  }

  test("a CI-only win that does not regress the other required objectives is eligible", () => {
    const result = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 370, samples: [370] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
          runner_minutes: { aggregate: 49, samples: [49] },
        },
      },
    })
    expect(result.eligible).toBe(true)
    expect(result.decision).toBe("keep")
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
    expect(result.violated_objectives).toEqual([])
    expect(result.rank_score).toBeGreaterThan(0)
  })

  test("rank_score stays unit-invariant when the primary's unit is scaled", () => {
    const ranked = (scale: number, primaryMoved: boolean) => {
      const spec = hardSpec({
        primary: { name: "wall", direction: "minimize", type: "hard" },
        objectives: [
          { name: "wall", direction: "minimize", role: "required" },
          { name: "ci", direction: "minimize", role: "required" },
        ],
      })
      const baseline = {
        gates: { suite_passed: 1 },
        metrics: {
          wall: { aggregate: 1 * scale, samples: [1 * scale] },
          ci: { aggregate: 100, samples: [100] },
        },
      }
      const candidate = primaryMoved
        ? {
            gates: { suite_passed: 1 },
            metrics: {
              wall: { aggregate: 0.9 * scale, samples: [0.9 * scale] },
              ci: { aggregate: 100, samples: [100] },
            },
          }
        : {
            gates: { suite_passed: 1 },
            metrics: {
              wall: { aggregate: 1 * scale, samples: [1 * scale] },
              ci: { aggregate: 50, samples: [50] },
            },
          }
      return decide({ spec, baseline, candidate }).rank_score
    }
    const winnerAt = (scale: number) => (ranked(scale, true) >= ranked(scale, false) ? "primary" : "secondary")
    expect(winnerAt(1)).toBe(winnerAt(1000))
    expect(ranked(1, true)).toBeCloseTo(ranked(1000, true))
    expect(ranked(1, false)).toBeCloseTo(ranked(1000, false))
    expect(ranked(1, true)).toBeCloseTo(0.1)
    expect(ranked(1, false)).toBeCloseTo(0.5)
  })

  test("a CI win that regresses local wall beyond the threshold is not eligible", () => {
    const result = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 494.657, samples: [494.657] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
          runner_minutes: { aggregate: 49, samples: [49] },
        },
      },
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).toBe("revert")
    expect(result.violated_objectives).toContain("local_wall_seconds")
  })

  test("the primary remains required when objectives omit it", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [{ name: "ci_critical_path_seconds", direction: "minimize", role: "required" }],
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 150, samples: [150] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
      },
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).toBe("revert")
    expect(result.violated_objectives).toContain("local_wall_seconds")
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
  })

  test("a tolerated regression with no compensating gain is a revert, not inconclusive", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        {
          name: "local_wall_seconds",
          direction: "minimize",
          role: "required",
          max_regression: { type: "relative", value: 0.1 },
        },
      ],
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(100, {
        metrics: { local_wall_seconds: { aggregate: 100, samples: [100] } },
      }),
      candidate: snapshot(107, {
        metrics: { local_wall_seconds: { aggregate: 107, samples: [107] } },
      }),
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).toBe("revert")
    expect(result.violated_objectives).toEqual([])
    expect(result.comparisons.local_wall_seconds.verdict).toBe("regressed")
  })

  test("a negative max_regression bound does not turn an unchanged objective into a violation", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        {
          name: "local_wall_seconds",
          direction: "minimize",
          role: "required",
          max_regression: { type: "relative", value: -0.1 },
        },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
      },
    })
    expect(result.eligible).toBe(true)
    expect(result.decision).toBe("keep")
    expect(result.violated_objectives).toEqual([])
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
  })

  test("a looser max_regression is the violation bound, not the comparison threshold", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        {
          name: "local_wall_seconds",
          direction: "minimize",
          role: "required",
          max_regression: { type: "relative", value: 0.1 },
        },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 107, samples: [107] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
      },
    })
    expect(result.eligible).toBe(true)
    expect(result.decision).toBe("keep")
    expect(result.violated_objectives).toEqual([])
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
  })

  test("target_reached requires every declared required target, not only the primary", () => {
    const almost = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 280, samples: [280] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
          runner_minutes: { aggregate: 45, samples: [45] },
        },
      },
    })
    expect(almost.eligible).toBe(true)
    expect(almost.target_reached).toBe(false)

    const done = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 280, samples: [280] },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
          runner_minutes: { aggregate: 38, samples: [38] },
        },
      },
    })
    expect(done.target_reached).toBe(true)
  })

  test("a listed primary target does not replace the canonical primary target", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard", target: 300 },
      objectives: [
        { name: "local_wall_seconds", direction: "minimize", role: "required", target: 400 },
      ],
    })
    const result = decide({
      spec,
      baseline: snapshot(500, {
        metrics: { local_wall_seconds: { aggregate: 500, samples: [500] } },
      }),
      candidate: snapshot(350, {
        metrics: { local_wall_seconds: { aggregate: 350, samples: [350] } },
      }),
    })
    expect(result.eligible).toBe(true)
    expect(result.target_reached).toBe(false)
  })
})

describe("noise-aware comparison from the observed suite run", () => {
  const spec = hardSpec({
    comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
  })
  const baseline = snapshot(BASELINE_WALL, {
    metrics: {
      wall_seconds: {
        aggregate: BASELINE_WALL,
        samples: [368.915, 372.869, 375.1, 380.2, 504.309],
      },
    },
  })

  test("each screened experiment is a revert or censor, not a keep", () => {
    for (const wall of Object.values(OBSERVED)) {
      const result = decide({ spec, baseline, candidate: snapshot(wall) })
      expect(result.eligible).toBe(false)
      expect(["revert", "censored"]).toContain(result.decision)
    }
  })

  test("a 2% improvement against a 5% relative threshold is inconclusive", () => {
    const result = decide({ spec, baseline, candidate: snapshot(BASELINE_WALL * 0.98) })
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
  })

  test("a negative relative_threshold is rejected instead of turning a tie into a keep", () => {
    const result = decide({
      spec: hardSpec({ comparison: { method: "relative", relative_threshold: -0.05 } }),
      baseline: snapshot(10),
      candidate: snapshot(10),
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).toBe("inconclusive")
  })

  test("a zero baseline does not mix relative and absolute units", () => {
    const relativeSpec = hardSpec({
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 0.02 },
    })
    const atUnit = decide({
      spec: relativeSpec,
      baseline: snapshot(0),
      candidate: snapshot(0.01),
    })
    const scaled = decide({
      spec: relativeSpec,
      baseline: snapshot(0),
      candidate: snapshot(10),
    })
    expect(atUnit.decision).toBe("inconclusive")
    expect(scaled.decision).toBe(atUnit.decision)
    expect(atUnit.eligible).toBe(false)
    expect(scaled.eligible).toBe(false)
    expect(atUnit.rank_score).toBe(scaled.rank_score)
  })

  test("paired comparison of a scalar judge snapshot can still keep a real gain", () => {
    const spec = hardSpec({
      primary: { name: "mean_score", direction: "maximize", type: "judge" },
      comparison: { method: "paired", relative_threshold: 0.05, minimum_improvement: 0.3 },
    })
    const result = decide({
      spec,
      baseline: { gates: { suite_passed: 1 }, judge: { mean_score: 4.0 } },
      candidate: {
        gates: { suite_passed: 1 },
        judge: { mean_score: 4.5 },
        sample_count: 5,
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
  })

  test("paired comparison without sample ranges is inconclusive", () => {
    const spec = hardSpec({
      comparison: { method: "paired", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 100 } },
      candidate: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 90 } },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
  })

  test("paired comparison of a scalar snapshot still flags a clear regression", () => {
    const spec = hardSpec({
      comparison: { method: "paired", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 100 } },
      candidate: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 150 } },
    })
    expect(result.decision).toBe("revert")
    expect(result.eligible).toBe(false)
    expect(result.violated_objectives).toEqual(["wall_seconds"])
  })

  test("a sampled paired win does not keep when a required scalar objective regresses", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        { name: "local_wall_seconds", direction: "minimize", role: "required" },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      comparison: { method: "paired", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        diagnostics: { local_wall_seconds: 100 },
        metrics: {
          ci_critical_path_seconds: { aggregate: 120, samples: [118, 120, 122] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        diagnostics: { local_wall_seconds: 150 },
        metrics: {
          ci_critical_path_seconds: { aggregate: 80, samples: [78, 80, 82] },
        },
      },
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).toBe("revert")
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
    expect(result.violated_objectives).toEqual(["local_wall_seconds"])
  })

  test("persisted samples override a contradicting aggregate", () => {
    const spec = hardSpec({
      comparison: { method: "absolute", noise_threshold: 1 },
    })
    const result = decide({
      spec,
      baseline: snapshot(100),
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          wall_seconds: { aggregate: 80, samples: [120, 120, 120, 120, 120] },
        },
        sample_count: 5,
      },
    })
    expect(result.decision).toBe("revert")
    expect(result.eligible).toBe(false)
  })

  test("sample-only bundles use the configured aggregation, not always the median", () => {
    const spec = hardSpec({
      aggregation: "mean",
      comparison: { method: "absolute", noise_threshold: 1 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { samples: [0, 100, 100] } },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { samples: [80, 80, 80] } },
      },
    })
    expect(result.decision).toBe("revert")
    expect(result.eligible).toBe(false)
  })

  test("paired comparison is inconclusive when sample ranges overlap", () => {
    const result = compareObjective({
      baselineValue: BASELINE_WALL,
      candidateValue: 360,
      baselineSamples: [368.915, 372.869, 504.309],
      candidateSamples: [355, 380],
      direction: "minimize",
      type: "hard",
      comparison: { method: "paired", noise_threshold: 10, relative_threshold: 0.05 },
      maxRegression: null,
    })
    expect(result.verdict).toBe("inconclusive")
  })
})

describe("sampled paired baseline evidence", () => {
  const spec = hardSpec({
    comparison: { method: "paired", relative_threshold: 0.05 },
    stability_mode: "ladder",
    ladder: { confirmation_repeats: 5 },
  })

  test.each([8, 12])("does not reuse the last baseline sample to compare candidate %s", (value) => {
    const result = compareObjective({
      baselineValue: 10,
      candidateValue: value,
      baselineSamples: [10],
      candidateSamples: Array(5).fill(value),
      direction: "minimize",
      type: "hard",
      comparison: { method: "paired", relative_threshold: 0.05 },
      maxRegression: null,
    })
    expect(result.verdict).toBe("inconclusive")
    expect(result.violated).toBe(false)
  })

  test.each([1, 5])("rejects a short ladder baseline with %s candidate samples", (count) => {
    const result = decide({
      spec,
      baseline: snapshot(10, { sample_count: 5 }),
      candidate: snapshot(8, { metrics: { wall_seconds: { samples: Array(count).fill(8) } } }),
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.next_measurement).toBe("none")
    expect(result.reason).toBe("insufficient paired baseline samples: wall_seconds (1 observed, 5 required)")
  })

  test("rejects unpaired candidate samples even without a ladder", () => {
    const result = decide({
      spec: { ...spec, stability_mode: "stable" },
      baseline: snapshot(10),
      candidate: snapshot(8, { metrics: { wall_seconds: { samples: [8, 8] } } }),
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.reason).toBe("insufficient paired baseline samples: wall_seconds (1 observed, 2 required)")
  })

  test.each(["hard", "judge"])("checks the sampled baseline of a required non-primary %s objective", (type) => {
    const result = decide({
      spec: {
        ...spec,
        objectives: [{ name: "quality", type, direction: "maximize", role: "required" }],
      },
      baseline: snapshot(10, {
        metrics: { wall_seconds: { samples: Array(5).fill(10) }, quality: { samples: [4] } },
      }),
      candidate: snapshot(8, {
        metrics: { wall_seconds: { samples: Array(5).fill(8) }, quality: { samples: Array(5).fill(4) } },
      }),
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.reason).toBe("insufficient paired baseline samples: quality (1 observed, 5 required)")
  })

  test.each([
    [1, "promising", "confirm"],
    [5, "keep", "none"],
  ])("a complete baseline supports %s candidate samples", (count, decision, next) => {
    const result = decide({
      spec,
      baseline: snapshot(10, { metrics: { wall_seconds: { samples: Array(5).fill(10) } } }),
      candidate: snapshot(8, { metrics: { wall_seconds: { samples: Array(count).fill(8) } } }),
    })
    expect(result.decision).toBe(decision)
    expect(result.eligible).toBe(true)
    expect(result.next_measurement).toBe(next)
  })

  test("preserves scalar judge confirmation from sample_count with paired comparison", () => {
    const result = decide({
      spec: {
        ...spec,
        primary: { name: "mean_score", direction: "maximize", type: "judge" },
      },
      baseline: { judge: { mean_score: 4 } },
      candidate: { gates: { suite_passed: 1 }, judge: { mean_score: 4.5 }, sample_count: 5 },
    })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
    expect(result.next_measurement).toBe("none")
  })
})

describe("cost-aware measurement ladder", () => {
  const spec = hardSpec({
    stability_mode: "ladder",
    ladder: {
      smoke_command: "python tools/eval/measure.py --smoke",
      exploratory_pairs: 1,
      confirmation_repeats: 5,
      futility: { worse_factor: 1.2 },
    },
    comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
  })
  const baseline = snapshot(BASELINE_WALL)

  test("a failed smoke test is degenerate before any timed run", () => {
    const result = decide({
      spec,
      baseline,
      candidate: { ...snapshot(1), smoke_passed: false },
    })
    expect(result.decision).toBe("degenerate")
    expect(result.next_measurement).toBe("none")
    expect(result.reason).toContain("smoke")
  })

  test("the first 1.9x-worse sample is censored instead of spending the five-run protocol", () => {
    const result = decide({
      spec,
      baseline,
      candidate: { ...snapshot(OBSERVED.nestedConcurrency2), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("censored")
    expect(result.next_measurement).toBe("none")
  })

  test("multiplicative futility does not reverse the bound on a negative baseline", () => {
    const spec = hardSpec({
      primary: { name: "score", direction: "maximize", type: "hard" },
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
        futility: { worse_factor: 1.2 },
      },
      comparison: { method: "relative", relative_threshold: 0.1, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(-100, { metrics: { score: { aggregate: -100, samples: [-100] } } }),
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { score: { aggregate: -95, samples: [-95] } },
        smoke_passed: true,
        sample_count: 1,
      },
    })
    expect(result.decision).not.toBe("censored")
    expect(result.eligible).toBe(false)
  })

  test("a configured futility object applies the documented 1.2 worse_factor default", () => {
    const result = decide({
      spec: hardSpec({
        stability_mode: "ladder",
        ladder: {
          smoke_command: "python tools/eval/measure.py --smoke",
          exploratory_pairs: 1,
          confirmation_repeats: 5,
          futility: {},
        },
        comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
      }),
      baseline,
      candidate: { ...snapshot(BASELINE_WALL * 1.3), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("censored")
    expect(result.next_measurement).toBe("none")
  })

  test("elapsed-time futility does not censor an eligible required-objective win", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        { name: "local_wall_seconds", direction: "minimize", role: "required" },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
        futility: { worse_factor: 1.2, after_elapsed_seconds: 415 },
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: BASELINE_WALL, samples: [BASELINE_WALL] },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: {
            aggregate: BASELINE_WALL + 1,
            samples: Array(5).fill(BASELINE_WALL + 1),
          },
          ci_critical_path_seconds: { aggregate: 80, samples: Array(5).fill(80) },
        },
        smoke_passed: true,
        sample_count: 5,
        elapsed_seconds: 415,
      },
    })
    expect(result.eligible).toBe(true)
    expect(result.decision).toBe("keep")
    expect(result.improved_objectives).toEqual(["ci_critical_path_seconds"])
  })

  test("multiplicative futility does not censor when a required objective is still inside threshold", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        {
          name: "local_wall_seconds",
          direction: "minimize",
          role: "required",
          max_regression: { type: "relative", value: 0.5 },
        },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
        futility: { worse_factor: 1.2 },
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 100, samples: [100] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 130, samples: [130] },
          ci_critical_path_seconds: { aggregate: 96, samples: [96] },
        },
        smoke_passed: true,
        sample_count: 1,
      },
    })
    expect(result.decision).not.toBe("censored")
    expect(result.next_measurement).toBe("add_sample")
  })

  test("elapsed-time futility does not censor a candidate still inside the comparison threshold", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        { name: "local_wall_seconds", direction: "minimize", role: "required" },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
        futility: { worse_factor: 1.2, after_elapsed_seconds: 415 },
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 100, samples: [100] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 100, samples: [100] },
          ci_critical_path_seconds: { aggregate: 96, samples: [96] },
        },
        smoke_passed: true,
        sample_count: 1,
        elapsed_seconds: 415,
      },
    })
    expect(result.decision).not.toBe("censored")
    expect(result.next_measurement).toBe("add_sample")
  })

  test("an elapsed-time futility bound censors an already-noncompetitive live run", () => {
    const result = decide({
      spec: {
        ...spec,
        ladder: { ...spec.ladder, futility: { worse_factor: 1.2, after_elapsed_seconds: 415 } },
      },
      baseline,
      candidate: {
        ...snapshot(420),
        smoke_passed: true,
        sample_count: 1,
        elapsed_seconds: 415,
      },
    })
    expect(result.decision).toBe("censored")
  })

  test("a nonpositive after_elapsed_seconds bound does not censor a completed measurement", () => {
    const result = decide({
      spec: {
        ...spec,
        ladder: { ...spec.ladder, futility: { worse_factor: 1.2, after_elapsed_seconds: 0 } },
      },
      baseline,
      candidate: {
        ...snapshot(BASELINE_WALL),
        smoke_passed: true,
        sample_count: 1,
        elapsed_seconds: 10,
      },
    })
    expect(result.decision).not.toBe("censored")
  })

  test("a first sample with exploratory_pairs above 1 asks for another exploratory sample", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 2,
        confirmation_repeats: 5,
        futility: { worse_factor: 1.2 },
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).toBe("exploratory")
  })

  test("a promising first pair asks for confirmation instead of keeping on one sample", () => {
    const result = decide({
      spec,
      baseline,
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("promising")
    expect(result.eligible).toBe(true)
    expect(result.next_measurement).toBe("confirm")
  })

  test("an inconclusive first pair asks for one more sample, not the full protocol", () => {
    const result = decide({
      spec,
      baseline,
      candidate: { ...snapshot(BASELINE_WALL * 0.98), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.next_measurement).toBe("add_sample")
  })

  test("inconclusive sampling does not exceed the confirmation budget", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 3,
        confirmation_repeats: 3,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          wall_seconds: {
            aggregate: BASELINE_WALL * 0.98,
            samples: [BASELINE_WALL * 0.98, BASELINE_WALL * 0.98, BASELINE_WALL * 0.98],
          },
        },
        sample_count: 3,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.next_measurement).toBe("none")
  })

  test("an inconclusive extra sample is terminal before the confirmation budget", () => {
    const wall = BASELINE_WALL * 0.98
    const result = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { aggregate: wall, samples: [wall, wall] } },
        sample_count: 2,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.next_measurement).toBe("none")
    expect(result.eligible).toBe(false)
  })

  test("confirmation samples default to repeat_count when confirmation_repeats is omitted", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      repeat_count: 3,
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        futility: { worse_factor: 1.2 },
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { aggregate: 300, samples: [298, 300, 301] } },
        sample_count: 3,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
  })

  test("confirmation_repeats of 0 does not keep on the first favorable sample", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 0,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).not.toBe("none")
  })

  test("confirmation_repeats below exploratory_pairs still finishes the exploratory stage", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 3,
        confirmation_repeats: 2,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { aggregate: 300, samples: [298, 300] } },
        sample_count: 2,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).toBe("exploratory")
  })

  test("confirmation waits for every required objective's samples, not only the primary", () => {
    const spec = hardSpec({
      primary: { name: "local_wall_seconds", direction: "minimize", type: "hard" },
      objectives: [
        { name: "local_wall_seconds", direction: "minimize", role: "required" },
        { name: "ci_critical_path_seconds", direction: "minimize", role: "required" },
      ],
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: BASELINE_WALL, samples: Array(5).fill(BASELINE_WALL) },
          ci_critical_path_seconds: { aggregate: 120, samples: [120] },
        },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: {
          local_wall_seconds: { aggregate: 300, samples: Array(5).fill(300) },
          ci_critical_path_seconds: { aggregate: 80, samples: [80] },
        },
        smoke_passed: true,
        sample_count: 5,
      },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).not.toBe("none")
  })

  test("a stale low sample_count does not block keep when sample arrays are complete", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { aggregate: 300, samples: [298, 300, 301, 299, 302] } },
        sample_count: 1,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
  })

  test("a scalar judge snapshot can complete confirmation from sample_count", () => {
    const spec = hardSpec({
      primary: { name: "mean_score", direction: "maximize", type: "judge" },
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
      },
      comparison: { method: "relative", relative_threshold: 0.05, minimum_improvement: 0.3 },
    })
    const result = decide({
      spec,
      baseline: { gates: { suite_passed: 1 }, judge: { mean_score: 4.0 } },
      candidate: {
        gates: { suite_passed: 1 },
        judge: { mean_score: 4.5 },
        sample_count: 5,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
  })

  test("a listed judge primary reads the judge container instead of a same-named metric", () => {
    const spec = hardSpec({
      primary: { name: "mean_score", direction: "maximize", type: "judge" },
      objectives: [{ name: "mean_score", direction: "maximize", role: "required", type: "hard" }],
      comparison: { method: "absolute", noise_threshold: 0.02, minimum_improvement: 0.3 },
    })
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 10, samples: [10] } },
        judge: { mean_score: 4.5 },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 20, samples: [20] } },
        judge: { mean_score: 4.0 },
      },
    })
    expect(result.eligible).toBe(false)
    expect(result.decision).not.toBe("keep")
  })

  test("a declared sample_count larger than the sample array does not skip confirmation", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: 5 },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).not.toBe("none")
  })

  test("a nonnumeric sample_count does not skip confirmation", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: {
        smoke_command: "python tools/eval/measure.py --smoke",
        exploratory_pairs: 1,
        confirmation_repeats: 5,
      },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: "bad" },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).not.toBe("none")
  })

  test("a confirmed promising candidate becomes a keep after the full protocol", () => {
    const result = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: { aggregate: 300, samples: [298, 300, 301, 299, 302] } },
        sample_count: 5,
        smoke_passed: true,
      },
    })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
  })
})

describe("judge minimum as a comparison floor", () => {
  test("a relative judge gain below minimum_improvement is not a keep", () => {
    const spec = hardSpec({
      primary: { name: "mean_score", direction: "maximize", type: "judge" },
      comparison: { method: "relative", relative_threshold: 0.05 },
      minimum_improvement: 0.3,
    })
    const baseline = {
      gates: { suite_passed: 1 },
      metrics: { mean_score: { aggregate: 4.0, samples: [4.0] } },
    }
    const belowFloor = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.25, samples: [4.25] } },
      },
    })
    expect(belowFloor.decision).toBe("inconclusive")
    expect(belowFloor.eligible).toBe(false)

    const aboveFloor = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.4, samples: [4.4] } },
      },
    })
    expect(aboveFloor.decision).toBe("keep")
    expect(aboveFloor.eligible).toBe(true)
  })

  test("a listed judge primary keeps the judge floor instead of inheriting hard", () => {
    const spec = {
      metric: {
        primary: { name: "mean_score", direction: "maximize", type: "judge" },
        objectives: [{ name: "mean_score", direction: "maximize", role: "required", type: "hard" }],
        judge: { scoring: { primary: "mean_score" } },
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      },
    }
    const result = decide({
      spec,
      baseline: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.0, samples: [4.0] } },
      },
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.1, samples: [4.1] } },
      },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
  })

  test("canonical log snapshots keep a hard primary stored under diagnostics", () => {
    const result = decide({
      spec: hardSpec(),
      baseline: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 10 } },
      candidate: { gates: { suite_passed: 1 }, diagnostics: { wall_seconds: 9.97 } },
    })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
    expect(result.improved_objectives).toEqual(["wall_seconds"])
  })

  test("canonical log snapshots keep a judge win stored under judge, not metrics", () => {
    const spec = {
      metric: {
        primary: { name: "mean_score", direction: "maximize", type: "judge" },
        judge: { scoring: { primary: "mean_score" }, minimum_improvement: 0.3 },
        degenerate_gates: [{ name: "result_count", check: ">= 5" }],
      },
    }
    const result = decide({
      spec,
      baseline: { gates: { result_count: 10 }, judge: { mean_score: 4.0 } },
      candidate: { gates: { result_count: 10 }, judge: { mean_score: 4.5 } },
    })
    expect(result.decision).toBe("keep")
    expect(result.eligible).toBe(true)
    expect(result.improved_objectives).toEqual(["mean_score"])
  })

  test("an omitted judge minimum_improvement defaults to 0.3", () => {
    const spec = {
      metric: {
        primary: { name: "mean_score", direction: "maximize", type: "judge" },
        judge: { scoring: { primary: "mean_score" } },
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      },
    }
    const baseline = {
      gates: { suite_passed: 1 },
      metrics: { mean_score: { aggregate: 4.0, samples: [4.0] } },
    }
    const belowDefault = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.1, samples: [4.1] } },
      },
    })
    expect(belowDefault.decision).toBe("inconclusive")
    expect(belowDefault.eligible).toBe(false)

    const aboveDefault = decide({
      spec,
      baseline,
      candidate: {
        gates: { suite_passed: 1 },
        metrics: { mean_score: { aggregate: 4.4, samples: [4.4] } },
      },
    })
    expect(aboveDefault.decision).toBe("keep")
    expect(aboveDefault.eligible).toBe(true)
  })
})

describe("held-out confirmation", () => {
  const judgeSpec = {
    metric: {
      primary: { name: "mean_score", direction: "maximize", type: "judge" },
      judge: { scoring: { primary: "mean_score" }, sample_seed: 42, confirmation_seed: 7 },
      degenerate_gates: [{ name: "result_count", check: ">= 5" }],
    },
  }
  const baseline = { gates: { result_count: 10 }, judge: { mean_score: 4.0 } }
  const candidate = { gates: { result_count: 10 }, judge: { mean_score: 4.6 } }

  test("a would-be keep asks for the holdout pair instead of keeping", () => {
    const result = decide({ spec: judgeSpec, baseline, candidate })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).toBe("holdout")
    expect(result.eligible).toBe(true)
    expect(result.holdout).toBeNull()
  })

  test("a holdout that confirms the gain keeps", () => {
    const result = decide({
      spec: judgeSpec,
      baseline,
      candidate,
      holdout: { baseline, candidate: { gates: { result_count: 10 }, judge: { mean_score: 4.5 } } },
    })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
    expect(result.holdout?.agrees).toBe(true)
  })

  test("a holdout inside the threshold withholds the keep as inconclusive", () => {
    const result = decide({
      spec: judgeSpec,
      baseline,
      candidate,
      holdout: { baseline, candidate: { gates: { result_count: 10 }, judge: { mean_score: 4.1 } } },
    })
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
    expect(result.holdout?.agrees).toBe(false)
    expect(result.reason).toContain("holdout")
  })

  test("a holdout regression reverts a selection-sample win", () => {
    const result = decide({
      spec: judgeSpec,
      baseline,
      candidate,
      holdout: { baseline, candidate: { gates: { result_count: 10 }, judge: { mean_score: 3.2 } } },
    })
    expect(result.decision).toBe("revert")
    expect(result.eligible).toBe(false)
    expect(result.holdout?.violated_objectives).toEqual(["mean_score"])
  })

  test("a holdout candidate that fails a degenerate gate withholds the keep", () => {
    const result = decide({
      spec: judgeSpec,
      baseline,
      candidate,
      holdout: { baseline, candidate: { gates: { result_count: 0 }, judge: { mean_score: 4.9 } } },
    })
    expect(result.decision).toBe("degenerate")
    expect(result.eligible).toBe(false)
    expect(result.holdout?.violated_objectives).toEqual(["result_count"])
  })

  test("a confirmation_seed equal to sample_seed is not a holdout", () => {
    const spec = {
      metric: {
        ...judgeSpec.metric,
        judge: { scoring: { primary: "mean_score" }, sample_seed: 42, confirmation_seed: 42 },
      },
    }
    const result = decide({ spec, baseline, candidate })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
  })

  test("a measurement.holdout.command configures a holdout for a hard primary", () => {
    const spec = {
      metric: {
        primary: { name: "wall_seconds", direction: "minimize", type: "hard" },
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      },
      measurement: {
        holdout: { command: "python evaluate.py --holdout" },
        stability: { mode: "stable", noise_threshold: 0.02 },
      },
    }
    const asked = decide({ spec, baseline: snapshot(10), candidate: snapshot(9) })
    expect(asked.next_measurement).toBe("holdout")

    const confirmed = decide({
      spec,
      baseline: snapshot(10),
      candidate: snapshot(9),
      holdout: { baseline: snapshot(20), candidate: snapshot(18) },
    })
    expect(confirmed.decision).toBe("keep")
    expect(confirmed.next_measurement).toBe("none")
  })

  test("a holdout with an incomplete paired baseline withholds the keep", () => {
    const spec = hardSpec({
      objectives: [
        { name: "wall_seconds", direction: "minimize", role: "required" },
        { name: "ci_seconds", direction: "minimize", role: "required" },
      ],
      comparison: { method: "paired", relative_threshold: 0.05, noise_threshold: 1 },
      measurement: { holdout: { command: "python evaluate.py --holdout" } },
    })
    const pair = (wall: number[], ci: number[]) => ({
      gates: { suite_passed: 1 },
      metrics: { wall_seconds: { samples: wall }, ci_seconds: { samples: ci } },
    })
    const result = decide({
      spec,
      baseline: pair([10, 10], [20, 20]),
      candidate: pair([8, 8], [16, 16]),
      holdout: { baseline: pair([10], [20, 20]), candidate: pair([8, 8], [16, 16]) },
    })
    expect(result.decision).toBe("error")
    expect(result.eligible).toBe(false)
    expect(result.holdout?.agrees).toBe(false)
    expect(result.reason).toBe(
      "holdout has insufficient paired baseline samples: wall_seconds (1 observed, 2 required)",
    )
  })

  describe("a holdout is held to the protocol's run count", () => {
    const pair = (value: number, count: number) => ({
      gates: { suite_passed: 1 },
      metrics: { wall_seconds: { samples: Array(count).fill(value) } },
    })
    const holdoutSpec = (stability: Record<string, unknown>) =>
      hardSpec({
        ...stability,
        comparison: { method: "paired", relative_threshold: 0.05, noise_threshold: 1 },
        measurement: { holdout: { command: "python evaluate.py --holdout" } },
      })
    const repeat = holdoutSpec({ stability_mode: "repeat", repeat_count: 3 })
    const ladder = holdoutSpec({
      ladder: { enabled: true, confirmation_repeats: 3, exploratory_pairs: 1 },
    })
    const selection = { baseline: pair(10, 3), candidate: pair(8, 3) }
    const spread = spreadRecord({ spec: repeat, baseline: selection.baseline })

    test.each([
      ["repeat", { spec: repeat }],
      ["repeat with a recorded spread", { spec: repeat, spread }],
      ["ladder", { spec: ladder }],
    ])("%s: a short pair asks for the missing runs, and a full pair keeps", (_name, payload) => {
      for (const [reference, candidate] of [[1, 1], [3, 1], [1, 3]]) {
        const short = decide({
          ...payload,
          ...selection,
          holdout: { baseline: pair(10, reference), candidate: pair(8, candidate) },
        })
        expect(short.decision).toBe("promising")
        expect(short.next_measurement).toBe("holdout")
        expect(short.eligible).toBe(true)
        expect(short.holdout?.agrees).toBe(false)
        expect(short.reason).toContain(`${reference} reference and ${candidate} candidate of 3 runs`)
      }
      const full = decide({ ...payload, ...selection, holdout: selection })
      expect(full.decision).toBe("keep")
      expect(full.next_measurement).toBe("none")
    })

    test("a short pair that regresses still reverts", () => {
      const result = decide({
        spec: repeat,
        ...selection,
        holdout: { baseline: pair(10, 1), candidate: pair(12, 1) },
      })
      expect(result.decision).toBe("revert")
      expect(result.next_measurement).toBe("none")
    })

    test("aggregates count the runs their snapshot records", () => {
      const scored = (value: number, runs?: number) => ({
        gates: { suite_passed: 1 },
        metrics: { wall_seconds: value },
        ...(runs ? { sample_count: runs } : {}),
      })
      const spec = { ...repeat, comparison: { method: "relative", relative_threshold: 0.05 } }
      const holdoutOf = (runs?: number) => ({ baseline: scored(10, runs), candidate: scored(8, runs) })
      expect(decide({ spec, ...selection, holdout: holdoutOf() }).next_measurement).toBe("holdout")
      expect(decide({ spec, ...selection, holdout: holdoutOf(3) }).decision).toBe("keep")
    })
  })

  test("a holdout gain only in an objective the selection did not improve withholds the keep", () => {
    const spec = hardSpec({
      objectives: [
        { name: "wall_seconds", direction: "minimize", role: "required" },
        { name: "memory_mb", direction: "minimize", role: "required" },
      ],
      comparison: { method: "relative", relative_threshold: 0.05 },
      measurement: { holdout: { command: "python evaluate.py --holdout" } },
    })
    const snap = (wall: number, memory: number) => ({
      gates: { suite_passed: 1 },
      metrics: { wall_seconds: wall, memory_mb: memory },
    })
    const result = decide({
      spec,
      baseline: snap(10, 100),
      candidate: snap(8, 100),
      holdout: { baseline: snap(10, 100), candidate: snap(10, 80) },
    })
    expect(result.improved_objectives).toEqual(["wall_seconds"])
    expect(result.holdout?.improved_objectives).toEqual(["memory_mb"])
    expect(result.holdout?.agrees).toBe(false)
    expect(result.decision).toBe("inconclusive")
    expect(result.eligible).toBe(false)
  })

  test("a spec without a holdout keeps exactly as before", () => {
    const result = decide({ spec: hardSpec(), baseline: snapshot(10), candidate: snapshot(9.97) })
    expect(result.decision).toBe("keep")
    expect(result.next_measurement).toBe("none")
    expect(result.holdout).toBeNull()
  })

  test("the holdout is scored only after the ladder would keep", () => {
    const spec = hardSpec({
      stability_mode: "ladder",
      ladder: { exploratory_pairs: 1, confirmation_repeats: 5 },
      comparison: { method: "relative", relative_threshold: 0.05, noise_threshold: 10 },
      measurement: { holdout: { command: "python evaluate.py --holdout" } },
    })
    const result = decide({
      spec,
      baseline: snapshot(BASELINE_WALL),
      candidate: { ...snapshot(300), smoke_passed: true, sample_count: 1 },
    })
    expect(result.decision).toBe("promising")
    expect(result.next_measurement).toBe("confirm")
  })
})

describe("per-case regressions", () => {
  test("lists cases the reference passed and the candidate fails, without changing the decision", () => {
    const result = decide({
      spec: hardSpec(),
      baseline: snapshot(10, { cases: { a: true, b: true, c: false, d: 1 } }),
      candidate: snapshot(9.9, { cases: { a: true, b: false, c: true, d: 0 } }),
    })
    expect(result.decision).toBe("keep")
    expect(result.regressions).toEqual(["b", "d"])
  })

  test("is empty when either side has no cases", () => {
    expect(regressions({ cases: { a: true } }, {})).toEqual([])
    expect(regressions({}, { cases: { a: false } })).toEqual([])
    expect(decide({ spec: hardSpec(), baseline: snapshot(10), candidate: snapshot(9.9) }).regressions).toEqual([])
  })
})

describe("run-to-run spread of the unchanged baseline", () => {
  function scoreSpec<T extends Record<string, unknown> = {}>(overrides: T = {} as T) {
    return { primary: { name: "score", direction: "maximize", type: "hard" }, ...overrides }
  }
  function runs(samples: number[], extras: Record<string, unknown> = {}) {
    return { metrics: { score: { samples } }, ...extras }
  }
  const explicitStable = scoreSpec({
    measurement: { stability: { mode: "stable", noise_threshold: 0.1 } },
  })
  const judgeSpec = {
    primary: { name: "quality", direction: "maximize", type: "judge" },
    judge: { minimum_improvement: 0.3 },
  }
  function judged(samples: number[]) {
    return { judge: { quality: { samples } } }
  }

  describe("a keep must clear the recorded spread", () => {
    const baseline = runs([10, 10.4])
    const spread = spreadRecord({ spec: explicitStable, baseline })

    test("a gain inside the spread is inconclusive even when it clears the configured threshold", () => {
      const result = decide({ spec: explicitStable, baseline, spread, candidate: runs([10.5]) })
      expect(result.decision).toBe("inconclusive")
      expect(result.eligible).toBe(false)
      expect(result.comparisons.score.cleared_spread).toBe(false)
      expect(result.comparisons.score.spread).toBe(0.4)
      expect(result.evidence.cleared_spread).toBe(false)
      expect(result.reason).toContain("spread")
    })

    test("the same payload with no spread record decides as it always did", () => {
      const result = decide({ spec: explicitStable, baseline, candidate: runs([10.5]) })
      expect(result.decision).toBe("keep")
      expect(result.comparisons.score).toEqual({
        verdict: "improved",
        delta: result.comparisons.score.delta,
        relative: result.comparisons.score.relative,
        violated: false,
      })
      expect(result.evidence).toEqual({
        spread_measured: false,
        cleared_spread: null,
        runs: 1,
        reference_runs: 2,
        confirmed_by: "measurement",
      })
    })

    test("a judge payload with no spread record decides as it always did", () => {
      const result = decide({ spec: judgeSpec, baseline: judged([3.4]), candidate: judged([3.8]) })
      expect(result.decision).toBe("keep")
      expect(result.evidence.spread_measured).toBe(false)
      expect(result.evidence.cleared_spread).toBeNull()
    })

    test("a gain larger than the spread is kept", () => {
      const result = decide({ spec: explicitStable, baseline, spread, candidate: runs([10.7]) })
      expect(result.decision).toBe("keep")
      expect(result.comparisons.score.cleared_spread).toBe(true)
      expect(result.evidence).toEqual({
        spread_measured: true,
        cleared_spread: true,
        runs: 1,
        reference_runs: 2,
        confirmed_by: "measurement",
      })
    })

    test("a gain exactly equal to the spread is inconclusive", () => {
      const even = runs([10, 10.5])
      const result = decide({
        spec: explicitStable,
        baseline: even,
        spread: spreadRecord({ spec: explicitStable, baseline: even }),
        candidate: runs([10.75]),
      })
      expect(result.comparisons.score.delta).toBe(0.5)
      expect(result.comparisons.score.spread).toBe(0.5)
      expect(result.decision).toBe("inconclusive")
    })

    test("a gain equal to the spread in the metric's own decimals is inconclusive despite float residue", () => {
      // 10.6 - 10.2 is 0.40000000000000036 in floating point; the recorded spread is 0.4.
      const result = decide({ spec: explicitStable, baseline, spread, candidate: runs([10.6]) })
      expect(result.comparisons.score.delta).toBeGreaterThan(0.4)
      expect(result.comparisons.score.cleared_spread).toBe(false)
      expect(result.decision).toBe("inconclusive")
    })

    test("an incomplete spread record is an error, not a keep on the threshold alone", () => {
      const oneRun = runs([10])
      const incomplete = spreadRecord({ spec: scoreSpec(), baseline: oneRun })
      expect(incomplete.complete).toBe(false)
      const result = decide({ spec: scoreSpec(), baseline: oneRun, spread: incomplete, candidate: runs([11]) })
      expect(result.decision).toBe("error")
      expect(result.eligible).toBe(false)
      expect(result.reason).toBe(
        "baseline spread record is incomplete: the baseline has 1 of 2 runs this protocol needs",
      )
      expect(decide({ spec: scoreSpec(), baseline: oneRun, candidate: runs([11]) }).decision).toBe("keep")
    })

    test("a degenerate candidate still reports that a spread was recorded", () => {
      const spec = scoreSpec({
        measurement: { stability: { mode: "stable" } },
        degenerate_gates: [{ name: "suite_passed", check: "== 1" }],
      })
      const result = decide({ spec, baseline, spread, candidate: runs([12], { gates: { suite_passed: 0 } }) })
      expect(result.decision).toBe("degenerate")
      expect(result.evidence.spread_measured).toBe(true)
      expect(result.evidence.cleared_spread).toBe(false)
    })

    test("a regression inside the spread still reverts", () => {
      const result = decide({ spec: explicitStable, baseline, spread, candidate: runs([10]) })
      expect(result.decision).toBe("revert")
      expect(result.violated_objectives).toEqual(["score"])
      expect(result.evidence.confirmed_by).toBeNull()
    })

    test("a holdout gain inside the spread withholds the keep", () => {
      const spec = scoreSpec({
        measurement: {
          stability: { mode: "stable", noise_threshold: 0.1 },
          holdout: { command: "bench --holdout" },
        },
      })
      const selection = { spec, baseline, spread, candidate: runs([10.7]) }
      const inside = decide({ ...selection, holdout: { baseline: runs([10.2]), candidate: runs([10.5]) } })
      expect(inside.decision).toBe("inconclusive")
      expect(inside.holdout?.agrees).toBe(false)
      expect(inside.holdout?.comparisons.score.cleared_spread).toBe(false)
      expect(inside.evidence.cleared_spread).toBe(false)

      const clear = decide({ ...selection, holdout: { baseline: runs([10.2]), candidate: runs([10.8]) } })
      expect(clear.decision).toBe("keep")
      expect(clear.holdout?.agrees).toBe(true)
    })
  })

  describe("the spread record", () => {
    test("identical runs of a hard metric keep the single-run protocol", () => {
      const record = spreadRecord({ spec: scoreSpec(), baseline: runs([10, 10]) })
      expect(record).toEqual({
        runs: 2,
        reproducible: true,
        complete: true,
        baseline_runs_required: 2,
        protocol: { mode: "stable", repeat_count: 1, method: "absolute", source: "default" },
        objectives: { score: { runs: 2, spread: 0, threshold: 0.02, smallest_visible_gain: 0.02 } },
        reason: null,
      })
    })

    test("differing runs of a hard metric default to three paired runs and ask for the third", () => {
      const two = spreadRecord({ spec: scoreSpec(), baseline: runs([10, 10.4]) })
      expect(two.reproducible).toBe(false)
      expect(two.protocol).toEqual({ mode: "repeat", repeat_count: 3, method: "paired", source: "default" })
      expect(two.baseline_runs_required).toBe(3)
      expect(two.complete).toBe(false)
      expect(two.reason).toContain("2 of 3")
      expect(two.objectives.score.spread).toBe(0.4)

      const three = spreadRecord({ spec: scoreSpec(), baseline: runs([10, 10.4, 10.2]) })
      expect(three.complete).toBe(true)
      expect(three.runs).toBe(3)
      expect(three.objectives.score.threshold).toBe(0.51)
      expect(three.objectives.score.smallest_visible_gain).toBe(0.51)
    })

    test("a judge primary is never treated as reproducible, even when its scores agree", () => {
      const record = spreadRecord({ spec: judgeSpec, baseline: judged([3.4, 3.4, 3.4]) })
      expect(record.reproducible).toBe(false)
      expect(record.protocol).toEqual({ mode: "repeat", repeat_count: 3, method: "paired", source: "default" })
      expect(record.complete).toBe(true)
      expect(record.objectives.quality).toEqual({
        runs: 3,
        spread: 0,
        threshold: 0.3,
        smallest_visible_gain: 0.3,
      })
    })

    test("a spec that sets a mode keeps it, and the spread is still reported", () => {
      const record = spreadRecord({ spec: explicitStable, baseline: runs([10, 10.4]) })
      expect(record.reproducible).toBe(false)
      expect(record.protocol).toEqual({ mode: "stable", repeat_count: 1, method: "absolute", source: "spec" })
      expect(record.complete).toBe(true)
      expect(record.objectives.score.threshold).toBe(0.1)
      expect(record.objectives.score.smallest_visible_gain).toBe(0.4)
    })

    test("an explicit repeat mode with no count keeps the count of five", () => {
      const spec = scoreSpec({ measurement: { stability: { mode: "repeat" } } })
      const record = spreadRecord({ spec, baseline: runs([10, 10.4]) })
      expect(record.protocol).toEqual({ mode: "repeat", repeat_count: 5, method: "absolute", source: "spec" })
      expect(record.baseline_runs_required).toBe(5)
      expect(record.complete).toBe(false)
    })

    test("an explicit ladder reports its confirmation count", () => {
      const spec = scoreSpec({
        measurement: {
          stability: { mode: "ladder", ladder: { exploratory_pairs: 1, confirmation_repeats: 3 } },
        },
      })
      const record = spreadRecord({ spec, baseline: runs([10, 10.4, 10.2]) })
      expect(record.protocol).toEqual({ mode: "ladder", repeat_count: 3, method: "absolute", source: "spec" })
      expect(record.complete).toBe(true)
    })

    test("one baseline run cannot say anything about the spread", () => {
      for (const baseline of [runs([10]), { metrics: { score: 10 } }]) {
        const record = spreadRecord({ spec: scoreSpec(), baseline })
        expect(record.runs).toBe(1)
        expect(record.reproducible).toBeNull()
        expect(record.protocol).toBeNull()
        expect(record.complete).toBe(false)
        expect(record.baseline_runs_required).toBe(2)
        expect(record.objectives.score.spread).toBeNull()
        expect(record.objectives.score.smallest_visible_gain).toBeNull()
      }
    })

    test("a missing required metric is named and leaves the record incomplete", () => {
      const record = spreadRecord({ spec: scoreSpec(), baseline: { metrics: {} } })
      expect(record.complete).toBe(false)
      expect(record.reason).toContain("score")
    })

    test("the smallest visible gain is the larger of the spread and the configured threshold", () => {
      const relative = scoreSpec({ comparison: { method: "relative", relative_threshold: 0.05 } })
      const quiet = spreadRecord({ spec: relative, baseline: runs([100, 101]) })
      expect(quiet.objectives.score.spread).toBe(1)
      expect(quiet.objectives.score.threshold).toBe(5.025)
      expect(quiet.objectives.score.smallest_visible_gain).toBe(5.025)

      const loud = spreadRecord({ spec: relative, baseline: runs([100, 110]) })
      expect(loud.objectives.score.threshold).toBe(5.25)
      expect(loud.objectives.score.smallest_visible_gain).toBe(10)
    })

    describe("the smallest visible gain is the boundary the decision uses", () => {
      const relative = { comparison: { method: "relative", relative_threshold: 0.05 } }
      const cases: [string, Record<string, unknown>, number[]][] = [
        ["absolute, spread larger than the threshold", explicitStable, [100, 104]],
        ["relative, threshold larger than the spread", scoreSpec(relative), [100, 100]],
        ["relative, spread larger than the threshold", scoreSpec(relative), [100, 110, 104]],
        ["paired, threshold larger than the spread", scoreSpec(), [100, 101, 100]],
        ["paired, spread larger than the threshold", scoreSpec(), [100, 110, 104]],
      ]
      test.each(cases)("%s", (_label, spec, samples) => {
        const baseline = runs(samples)
        const spread = spreadRecord({ spec, baseline })
        expect(spread.complete).toBe(true)
        const smallest = spread.objectives.score.smallest_visible_gain as number
        const runsPerVersion = spread.protocol?.repeat_count ?? 1
        // One run per version is compared with the baseline's aggregate; repeated runs pair by index.
        const reference = runsPerVersion === 1 ? [median(samples) as number] : samples
        const gaining = (gain: number) => runs(reference.map((value) => value + gain))
        expect(decide({ spec, baseline, spread, candidate: gaining(smallest) }).decision).toBe("inconclusive")
        expect(decide({ spec, baseline, spread, candidate: gaining(smallest + 1) }).decision).toBe("keep")
      })
    })

    test("a zero baseline value defaults to the absolute comparison, and later decisions reuse it", () => {
      const spec = {
        primary: { name: "errors", direction: "minimize", type: "hard" },
        objectives: [{ name: "latency", direction: "minimize", role: "required" }],
      }
      const record = spreadRecord({
        spec,
        baseline: { metrics: { errors: { samples: [0, 0, 0] }, latency: { samples: [10, 10.4, 10.2] } } },
      })
      expect(record.protocol).toEqual({ mode: "repeat", repeat_count: 3, method: "absolute", source: "default" })

      // Every pair would have to improve under the paired comparison; the
      // middle pair does not, so a keep here shows the recorded method ruled.
      const result = decide({
        spec,
        spread: record,
        baseline: { metrics: { errors: { samples: [2, 2, 2] }, latency: { samples: [10, 10.4, 10.2] } } },
        candidate: { metrics: { errors: { samples: [1, 2, 1] }, latency: { samples: [10.2, 10.4, 10] } } },
      })
      expect(result.decision).toBe("keep")
      expect(result.improved_objectives).toEqual(["errors"])
    })
  })

  describe("the default protocol for a target whose runs differ", () => {
    const spec = scoreSpec()
    const baseline = runs([10, 10.4, 10.2])
    const spread = spreadRecord({ spec, baseline })

    test("three paired runs that each clear the spread are kept", () => {
      const result = decide({ spec, baseline, spread, candidate: runs([10.9, 11.3, 11.1]) })
      expect(result.decision).toBe("keep")
      expect(result.evidence).toEqual({
        spread_measured: true,
        cleared_spread: true,
        runs: 3,
        reference_runs: 3,
        confirmed_by: "measurement",
      })
    })

    test("a would-be keep on one run asks for the remaining runs", () => {
      const result = decide({ spec, baseline, spread, candidate: runs([11.1]) })
      expect(result.decision).toBe("promising")
      expect(result.next_measurement).toBe("confirm")
      expect(result.reason).toContain("1 of 3")
    })

    test("an explicit repeat count is held to the same rule once a spread is recorded", () => {
      const explicit = scoreSpec({
        measurement: { stability: { mode: "repeat", repeat_count: 5, noise_threshold: 0.1 } },
      })
      const five = runs([10, 10.4, 10.2, 10.1, 10.3])
      const payload = { spec: explicit, baseline: five, candidate: runs([10.9, 11.3, 11.1]) }
      expect(decide(payload).decision).toBe("keep")
      const held = decide({ ...payload, spread: spreadRecord({ spec: explicit, baseline: five }) })
      expect(held.decision).toBe("promising")
      expect(held.next_measurement).toBe("confirm")
    })
  })

  describe("who confirmed the gain", () => {
    const baseline = judged([3.4, 3.5, 3.3])
    const spread = spreadRecord({ spec: judgeSpec, baseline })
    const payload = { spec: judgeSpec, baseline, spread, candidate: judged([4.0, 4.1, 3.9]) }

    test("a judge whose scores were checked against the person's labels", () => {
      const result = decide({ ...payload, harness_validation: { calibration: "passed" } })
      expect(result.decision).toBe("keep")
      expect(result.evidence.confirmed_by).toBe("judge_checked_against_user_labels")
    })

    test("a judge nobody checked is named as that", () => {
      for (const harness_validation of [{ calibration: "not_run" }, { calibration: "waived" }, undefined]) {
        const result = decide({ ...payload, harness_validation })
        expect(result.decision).toBe("keep")
        expect(result.evidence.confirmed_by).toBe("unvalidated_judge")
      }
    })

    test("nothing is confirmed when nothing improved", () => {
      const result = decide({ ...payload, candidate: judged([3.4, 3.5, 3.3]) })
      expect(result.decision).toBe("inconclusive")
      expect(result.evidence.confirmed_by).toBeNull()
      expect(result.evidence.cleared_spread).toBe(false)
    })
  })
})

describe("decide.mjs CLI", () => {
  test("prints a JSON decision for a file path", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ce-optimize-decide-"))
    const inputPath = path.join(dir, "input.json")
    writeFileSync(
      inputPath,
      JSON.stringify({
        spec: hardSpec(),
        baseline: snapshot(10),
        candidate: snapshot(9.97),
      }),
    )
    const result = spawnSync("node", [DECIDE, inputPath], { encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout).decision).toBe("keep")
  })

  test("--spread prints the spread record for a file path", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ce-optimize-spread-"))
    const inputPath = path.join(dir, "input.json")
    writeFileSync(
      inputPath,
      JSON.stringify({
        spec: { primary: { name: "wall_seconds", direction: "minimize", type: "hard" } },
        baseline: { metrics: { wall_seconds: { samples: [10, 10.4] } } },
      }),
    )
    const result = spawnSync("node", [DECIDE, "--spread", inputPath], { encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
    const record = JSON.parse(result.stdout)
    expect(record.reproducible).toBe(false)
    expect(record.protocol.repeat_count).toBe(3)
    expect(record.decision).toBeUndefined()
  })
})

describe("measure.sh futility censor", () => {
  test("CE_OPTIMIZE_CENSOR_AFTER exits 125 instead of waiting for the full timeout", () => {
    const result = spawnSync("bash", [MEASURE, "sleep 10", "30", "."], {
      encoding: "utf8",
      env: { ...process.env, CE_OPTIMIZE_CENSOR_AFTER: "1" },
    })
    expect(result.status).toBe(125)
    expect(result.stderr).toContain("censored")
  })

  test("a fractional CE_OPTIMIZE_CENSOR_AFTER still censors a live run", () => {
    const result = spawnSync("bash", [MEASURE, "sleep 1", "30", "."], {
      encoding: "utf8",
      env: { ...process.env, CE_OPTIMIZE_CENSOR_AFTER: "0.2" },
    })
    expect(result.status).toBe(125)
    expect(result.stderr).toContain("censored")
  })

  test("a command exit 125 is not treated as censored when the deadline did not fire", () => {
    const result = spawnSync("bash", [MEASURE, "exit 125", "30", "."], {
      encoding: "utf8",
      env: { ...process.env, CE_OPTIMIZE_CENSOR_AFTER: "5" },
    })
    expect(result.status).toBe(125)
    expect(result.stderr).not.toContain("censored")
  })

  test("a command exit 124 is not rewritten to censored when the deadline did not fire", () => {
    const result = spawnSync("bash", [MEASURE, "exit 124", "30", "."], {
      encoding: "utf8",
      env: { ...process.env, CE_OPTIMIZE_CENSOR_AFTER: "5" },
    })
    expect(result.status).toBe(124)
    expect(result.stderr).not.toContain("censored")
  })
})

describe("schema and skill pins", () => {
  test("the spec schema documents optional objectives, comparison, and ladder", () => {
    expect(SCHEMA).toContain("objectives:")
    expect(SCHEMA).toContain("comparison.method, when set, must be one of: absolute, relative, paired")
    expect(SCHEMA).toContain(
      "exploratory_pairs and confirmation_repeats (or repeat_count) must be positive integers",
    )
    expect(SCHEMA).toContain("futility.after_elapsed_seconds, when set, must be a positive number")
    expect(MEASUREMENT).toContain("every required hard objective")
    expect(MEASUREMENT).toContain("A repeat-mode spec does not need ladder fields")
    expect(SCHEMA).toContain("- ladder")
    expect(SCHEMA).toContain("worse_factor")
    expect(SCHEMA).toContain("A spec without metric.objectives keeps single-primary acceptance")
    expect(SCHEMA).toContain("The primary is always a required comparison")
    expect(SCHEMA).toContain("each additional objective is a hard metric")
    expect(SCHEMA).toContain("Always hard. Additional objectives come from the measurement command.")
  })

  test("the experiment log schema includes inconclusive and censored outcomes", () => {
    expect(LOG_SCHEMA).toContain("- inconclusive")
    expect(LOG_SCHEMA).toContain("- censored")
    expect(LOG_SCHEMA).toContain("- promising")
    expect(LOG_SCHEMA).toContain("- not_selected")
  })

  test("long runs: two clocks, per-tick cap, approval and run_state records, capability conditions", () => {
    expect(SCHEMA).toContain("max_wall_hours:")
    expect(SCHEMA).toContain("max_experiments_per_tick:")
    expect(SCHEMA).toContain("stopping.max_wall_hours must be a positive number and at least stopping.max_hours")
    expect(SCHEMA).toContain("metric.judge.max_total_cost_usd must be set; unattended spend is never uncapped")
    expect(LOG_SCHEMA).toContain("  approval:")
    expect(LOG_SCHEMA).toContain("spec_sha256:")
    expect(LOG_SCHEMA).toContain("  run_state:")
    expect(LOG_SCHEMA).toContain("pending_waits:")
    expect(LOG_SCHEMA).toContain("active_seconds:")
    expect(LOG_SCHEMA).toContain("phase3_started_at:")
    expect(LOG_SCHEMA).toContain("enum: [running, waiting, blocked, final]")
    expect(SKILL_BODY).toContain("## Execution Surface")
    expect(SKILL_BODY).toContain("**durable state root**")
    expect(SKILL_BODY).toContain("**wake after turn end**")
    expect(SKILL_BODY).toContain("a missing binary or environment variable proves nothing")
    expect(SKILL_BODY).toContain("either bounded automatic resumption or an explicit manual-resume handback")
    expect(SKILL_BODY).toContain("bound to the spec digest and the caps it approved")
    expect(SKILL_BODY).toContain("the wall-clock backstop")
    expect(SKILL_BODY).not.toMatch(/Cursor Project|Agent Store|cursor-subscriptions/)
    expect(LOOP).toContain("**Tick boundary.**")
    expect(LOOP).toContain("`run_state.active_seconds` (not time since the invocation, not time spent waiting) >= `stopping.max_hours`")
    expect(LOOP).toContain("since `run_state.phase3_started_at` >= `stopping.max_wall_hours`")
    expect(LOOP).toContain("**Codex delegation condition.**")
    expect(LOOP).not.toContain("**Codex backend:**")
    expect(PERSISTENCE).toContain("### The State Root")
    expect(PERSISTENCE).toContain("### The Approval Record")
    expect(PERSISTENCE).toContain("never move a ledger mid-run")
    expect(PERSISTENCE).toContain("Never fake a wait with a foreground sleep")
    expect(MEASUREMENT).toContain("write the approval record")
    expect(WRAP_UP).toContain("<root>/optimize/<spec-name>-report.md")
    expect(SPEC).toContain("<state-root>/spec.yaml")
  })

  test("remote backend: enum, paired-or-relative rule, template delta, independent confirmation", () => {
    expect(SCHEMA).toContain("          - remote    #")
    expect(SCHEMA).toContain("execution.backend must be one of: worktree, codex, remote")
    expect(SCHEMA).toContain(
      "If execution.backend is 'remote', measurement.stability.comparison.method must be 'paired' or 'relative'",
    )
    expect(SKILL_BODY).toContain("**detached worker**")
    expect(SKILL_BODY).toContain("`execution.backend: remote` needs one")
    expect(TEMPLATE).toContain("## Delta for `execution.backend: remote`: measure and report")
    expect(TEMPLATE).toContain("<remote-worker>")
    expect(TEMPLATE).toContain("verify your HEAD is exactly {base_sha}")
    expect(TEMPLATE).toContain("measure PAIRED on this machine")
    expect(TEMPLATE).toContain("{result_ref}")
    expect(TEMPLATE).toContain("Do NOT run the measurement harness (the orchestrator handles this)")
    expect(LOOP).toContain("**Collecting a `remote` result.**")
    expect(LOOP).toContain("`base_sha` equals the `base_sha` you dispatched")
    expect(LOOP).toContain("never repair a worker's numbers")
    expect(LOOP).toContain("one independent measurement owns both the confirmation and the holdout")
    expect(LOOP).toContain("a pairing the candidate's author did not produce")
    expect(LOOP).toContain("that holdout is collected by the independent confirmation in 3.4")
    expect(LOG_SCHEMA).toContain("on every kind including holdout")
    expect(TEMPLATE).toContain("only when the harness emits them")
    expect(LOG_SCHEMA).toContain("          machine:")
    expect(LOG_SCHEMA).toContain("enum: [orchestrator, worker, confirmation_worker]")
    expect(LOG_SCHEMA).toContain("result_marker:")
    expect(MEASUREMENT).toContain("1.4 and 1.5 apply when experiments share this machine")
    expect(PERSISTENCE).toContain("| Detached worker |")
  })

  test("a keep earns its gain by doing the work the metric stands for; immutability is not anti-gaming", () => {
    // arXiv 2609.12039: a candidate can score by exploiting what the harness does not
    // observe without touching it (the optimize-live fixture's count()-skipping dedupe).
    // The keep step states the condition once; the template no longer claims immutability
    // prevents gaming.
    expect(LOOP).toContain("Every retained change must have earned its gain by doing the work the metric stands for.")
    expect(LOOP).toContain("or from breaking a `constraints` entry the harness does not check, is not a keep")
    expect(LOOP).toContain("Closing the gap is a harness or spec change for a new run")
    expect(TEMPLATE).toContain("which means the metric cannot be changed, not that it cannot be gamed")
    expect(TEMPLATE).not.toContain("cannot game the metric")
    expect(LOG_SCHEMA).toContain("its gain did not come from doing the work the metric stands for")
    expect(WRAP_UP).toContain("a revert found the harness does not check")
  })

  test("the expensive-benchmark example declares three required hard targets and a ladder", () => {
    expect(EXAMPLE).toContain("name: reduce-test-suite-wall-time")
    expect(EXAMPLE).toContain("local_wall_seconds")
    expect(EXAMPLE).toContain("ci_critical_path_seconds")
    expect(EXAMPLE).toContain("runner_minutes")
    expect(EXAMPLE).toContain("mode: ladder")
    expect(EXAMPLE).toContain("method: relative")
  })

  test("the loop and measurement references send comparison through decide.mjs", () => {
    expect(LOOP).toContain("scripts/decide.mjs")
    expect(MEASUREMENT).toContain("scripts/decide.mjs")
    expect(LOOP).toContain("every declared required target")
    expect(LOOP).toContain("every required objective value")
    expect(LOOP).toContain("the spec as loaded")
    expect(LOOP).toContain("elapsed wall time itself proves the candidate cannot become eligible")
    expect(LOG_SCHEMA).toContain("Required hard-objective snapshots")
    expect(LOG_SCHEMA).toContain("stay measured until integration")
    expect(LOOP).toContain("including 125 without that marker")
    expect(LOOP).toContain("same decide loop as step 3.3")
    expect(LOOP).toContain("fresh sample set")
    expect(LOOP).toContain("not_selected")
    expect(LOOP).toContain("no working Node runtime on PATH")
    expect(LOOP).toContain("whenever `next_measurement` is not `none`")
    expect(LOOP).toContain("Write a decide terminal only when `next_measurement` is `none`")
    expect(LOOP).toContain("one log entry per experiment")
    expect(LOOP).toContain("success proceeds to the first exploratory sample")
    expect(LOOP).toContain("CP-2 is incomplete until")
    expect(LOOP).toContain("uniquely identify the bytes")
    expect(LOOP).toContain("without replacing the standalone comparison")
    expect(SKILL_BODY).toContain("cheapest step that would change what gets implemented")
    expect(SKILL_BODY).toContain("locating measurement")
    expect(SKILL_BODY).toContain("**Outcome:**")
    expect(SPEC).toContain("**Horizon:**")
    expect(SKILL_BODY).toContain("references/spec.md")
    expect(SKILL_BODY).toContain('description: "Optimize a named target with a measured loop:')
    expect(SKILL_BODY).toContain("attribute a workload's cost, or score variants and keep winners")
    expect(SKILL_BODY).toContain("working system's metric should move")
    expect(SKILL_BODY).toContain("winning change is not already known")
    expect(SKILL_BODY).toContain("Use ce-debug when the job is diagnosis")
    expect(SKILL_BODY).toContain("use ce-work when the change is already known")
    expect(SKILL_BODY).not.toContain("unexpectedly slow")
    expect(SKILL_BODY).not.toContain("Optimize a working system against a measurable target")
    expect(SKILL_BODY).not.toContain("named workload's cost should drop")
    expect(SKILL_BODY).not.toContain("several variants must be scored and kept")
    expect(SKILL_BODY).not.toContain("Not for diagnosing failing or slow behavior (ce-debug)")
    expect(SKILL_BODY).not.toContain("faster, cheaper, or leaner")
    expect(SKILL_BODY).not.toContain("clustering, ranking, search, or prompt quality")
    expect(LOOP).toContain("locating measurement")
    expect(LOOP).toContain("the locating measurement is attribution")
    expect(LOOP).toContain("when the Phase 1 baseline total cannot say which hypothesis is worth keeping and those same conditions hold")
    expect(LOOP).not.toContain("implement only opportunities connected to an observed cost share")
    expect(LOOP).not.toContain("Missing profile data does not block")
    expect(LOOP).toContain("does not require a performance profile")
    expect(LOOP).toContain("attribute a cost change to one lever")
    expect(LOOP).toContain("unable to say whether the next hypothesis is worth keeping")
    expect(LOOP).toContain("no executable next action remains")
    expect(LOOP).toContain("cannot be obtained is a blocker")
    expect(LOOP).not.toContain("the backlog is empty and no new one can be generated")
    expect(LOOP).not.toContain(
      "no executable next action remains (no runnable hypothesis, no new one can be generated, and locating would not change keep or skip)",
    )
    expect(MEASUREMENT).toContain("not the cost shares")
    expect(LOG_SCHEMA).toContain("uniquely identifies the measured")
    expect(LOOP).not.toContain("confirm` or `add_sample")
    expect(MEASUREMENT).toContain("Spend only the measurement the current decision needs")
    expect(WRAP_UP).toContain("Not selected: <count>")
  })
})

describe("eval discipline pins", () => {
  const JUDGE_TEMPLATE = readFileSync(
    path.join(SKILL_DIR, "references", "judge-prompt-template.md"),
    "utf8",
  )
  const TEXT_TARGETS = readFileSync(path.join(SKILL_DIR, "references", "text-targets.md"), "utf8")
  const TEXT_EXAMPLE = readFileSync(
    path.join(SKILL_DIR, "references", "example-text-target-spec.yaml"),
    "utf8",
  )
  const JUDGE_EXAMPLE = readFileSync(
    path.join(SKILL_DIR, "references", "example-judge-spec.yaml"),
    "utf8",
  )
  const WRAP_UP = readFileSync(path.join(SKILL_DIR, "references", "wrap-up.md"), "utf8")

  test("the spec schema carries the holdout, calibration, and per-case keys and their rules", () => {
    expect(SCHEMA).toContain("holdout:")
    expect(SCHEMA).toContain("confirmation_seed:")
    expect(SCHEMA).toContain("calibration:")
    expect(SCHEMA).toContain("min_agreement:")
    expect(SCHEMA).toContain("per_case:")
    expect(SCHEMA).toContain("If metric.primary.type is 'judge', a holdout must be configured")
    expect(SCHEMA).toContain("waits between ticks through a wake after turn end, a holdout must be configured")
    expect(SCHEMA).toContain("the holdout is never used to select or generate hypotheses")
    // Calibration is human work, so it is required only where nobody is watching the judge.
    expect(SCHEMA).toContain("an attended judge run may proceed uncalibrated, stated at approval")
  })

  test("the judge model is a capability tier, not a vendor model name", () => {
    expect(SCHEMA).toContain("- cheap")
    expect(SCHEMA).toContain("- strong")
    expect(SCHEMA).not.toMatch(/^\s+- haiku\s*$/m)
    expect(SCHEMA).not.toMatch(/^\s+- sonnet\s*$/m)
    expect(JUDGE_EXAMPLE).toContain("model: cheap")
    expect(JUDGE_EXAMPLE).toContain("confirmation_seed:")
    expect(JUDGE_TEMPLATE).not.toContain("Designed for Haiku")
  })

  test("the judge template requires per-item feedback and repeatable scores", () => {
    expect(JUDGE_TEMPLATE).toContain('"feedback"')
    expect(JUDGE_TEMPLATE).toContain("the same item must receive the same score")
  })

  test("the log schema records harness validation, judge feedback, cost, regressions, and the holdout step", () => {
    expect(LOG_SCHEMA).toContain("harness_validation:")
    expect(LOG_SCHEMA).toContain("feedback:")
    expect(LOG_SCHEMA).toContain("content_hash:")
    expect(LOG_SCHEMA).toContain("regressions:")
    expect(LOG_SCHEMA).toContain("latency_seconds:")
    expect(LOG_SCHEMA).toContain("enum: [standalone, integrated, holdout]")
    expect(LOG_SCHEMA).toContain("enum: [none, smoke, exploratory, add_sample, confirm, holdout]")
    expect(LOG_SCHEMA).toContain("judge-cache.yaml")
    expect(PERSISTENCE).toContain("| `judge-cache.yaml` |")
  })

  test("Phase 1 gates on harness validity and states the holdout limitation at approval", () => {
    expect(MEASUREMENT).toContain("Validity gate (before the baseline)")
    expect(MEASUREMENT).toContain("does not reward a trivial shortcut")
    expect(MEASUREMENT).toContain("a probe with no inputs is recorded as not run and stated at approval, never asked for here")
    expect(SPEC).toContain("ask the user for nothing here")
    expect(MEASUREMENT).toContain("selection and reporting will share one sample")
    expect(SPEC).toContain("Exemplars for the validity gate")
    expect(SPEC).toContain("references/text-targets.md")
    expect(MEASUREMENT).toContain("references/text-targets.md")
  })

  test("the loop caches judge scores, confirms on the holdout before keep, and builds hypotheses from failure themes", () => {
    expect(LOOP).toContain("judge-cache.yaml")
    expect(LOOP).toContain("`next_measurement: holdout`")
    expect(LOOP).toContain("it does not enter the digest")
    expect(LOOP).toContain("**Failure themes:**")
    expect(LOOP).toContain("A rule per failing item is not a hypothesis")
    expect(WRAP_UP).toContain("**Held-out result and regressions:**")
  })

  test("text-targets.md names the coverage rule and the model roles", () => {
    expect(TEXT_TARGETS).toContain("every rule you want preserved needs a case that fails without it")
    expect(TEXT_TARGETS).toContain("A ceiling is a smell, not a finish")
    expect(TEXT_TARGETS).toContain("task model")
    expect(TEXT_TARGETS).toContain("`external-optimizer`")
    expect(TEXT_TARGETS).not.toMatch(/\b(?:DSPy|GEPA|MIPRO|COPRO|SIMBA)\b/)
    expect(TEXT_EXAMPLE).toContain("per_case: true")
    expect(TEXT_EXAMPLE).toContain("holdout:")
    expect(TEXT_EXAMPLE).toContain("name: prompt_tokens")
  })
})

function listSkillFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const next = path.join(dir, entry.name)
    return entry.isDirectory() ? listSkillFiles(next) : [next]
  })
}

describe("run-to-run spread pins", () => {
  const reference = (name: string) => readFileSync(path.join(SKILL_DIR, "references", name), "utf8")
  const RETURN_TO_CALLER = reference("return-to-caller.md")
  const CONFIRMERS = ["measurement", "judge_checked_against_user_labels", "unvalidated_judge"]

  test("the spec schema states the unset-mode rule and the keep floor", () => {
    expect(SCHEMA).toContain("When measurement.stability.mode is unset, the protocol is resolved in Phase 1")
    expect(SCHEMA).toContain("A measurement.stability.mode that is set is used as written")
    expect(SCHEMA).toContain("a gain at or inside the spread is inconclusive under every mode")
    expect(SCHEMA).not.toContain('default: { mode: "stable" }')
  })

  test("the first-run templates leave the protocol to Phase 1 and the others keep theirs", () => {
    expect(reference("example-hard-spec.yaml")).not.toMatch(/^\s*stability:/m)
    expect(reference("example-judge-spec.yaml")).not.toMatch(/^\s*stability:/m)
    expect(reference("example-text-target-spec.yaml")).toMatch(/^\s*mode: repeat$/m)
    expect(EXAMPLE).toMatch(/^\s*mode: ladder$/m)
  })

  test("the log schema carries the spread record and the evidence the script returns", () => {
    expect(LOG_SCHEMA).toContain("What `decide.mjs --spread` returned for the unchanged baseline")
    expect(LOG_SCHEMA).toContain("smallest_visible_gain")
    expect(LOG_SCHEMA).toContain(`values: [${CONFIRMERS.join(", ")}]`)
  })

  test("the script, the log schema and the return contract name the same confirmers", () => {
    const script = readFileSync(DECIDE, "utf8")
    for (const confirmer of CONFIRMERS) {
      expect(script).toContain(`"${confirmer}"`)
      expect(RETURN_TO_CALLER).toContain(`\`${confirmer}\``)
    }
  })

  test("Phase 1 measures the spread and the approval gate states it", () => {
    expect(MEASUREMENT).toContain('scripts/decide.mjs" --spread')
    expect(MEASUREMENT).toContain("**What this setup can tell apart.**")
    expect(MEASUREMENT).toContain("`smallest_visible_gain`")
    expect(MEASUREMENT).toContain("This is stated before any experiment spends anything")
  })

  test("the loop decides with the recorded spread and scores a repeated run fresh", () => {
    expect(LOOP).toContain("the log's `baseline.spread` record under the key `spread`")
    expect(LOOP).toContain("`baseline.spread.protocol`")
    expect(LOOP).toContain("never read the first one's result")
  })

  test("the wrap-up and the returned result say who confirmed the gain", () => {
    expect(WRAP_UP).toContain("confirmed only by an unvalidated judge, in those words")
    expect(WRAP_UP).toContain("whether the gain cleared the spread between identical runs")
    expect(RETURN_TO_CALLER).toContain("cleared the threshold and the measured spread")
    expect(RETURN_TO_CALLER).toContain("`cleared_spread`, `runs`, `confirmed_by`")
    expect(RETURN_TO_CALLER).toContain("The log's `baseline.spread` record is complete")
  })

  test("the climb motion reads return fields the contract defines", () => {
    const motions = readFileSync(path.join(SKILL_DIR, "..", "afg", "references", "motions.md"), "utf8")
    const climb = motions.slice(motions.indexOf("\n## climb"), motions.indexOf("\n## create"))
    for (const field of ["confirmed_gain", "cleared_spread", "confirmed_by", "runs"]) {
      expect(climb).toContain(`\`${field}\``)
      expect(RETURN_TO_CALLER).toContain(`\`${field}\``)
    }
  })
})

describe("ce-optimize skill prose", () => {
  test("does not use em dashes or the phrase load-bearing", () => {
    const offenders: string[] = []
    for (const file of listSkillFiles(SKILL_DIR)) {
      const text = readFileSync(file, "utf8")
      const rel = path.relative(process.cwd(), file)
      if (text.includes("\u2014")) offenders.push(`${rel}: em dash`)
      if (/load-bearing/i.test(text)) offenders.push(`${rel}: load-bearing`)
    }
    expect(offenders).toEqual([])
  })
})
