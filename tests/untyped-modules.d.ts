// Types for the plain-JS modules tests import. Ambient module names cannot be
// relative, so each pattern matches the import specifier's tail.

declare module "*/index.js" {
  type ConfigHookInput = {
    skills?: { paths: string[] }
    command?: Record<string, { template: string; description?: string }>
  }
  const CompoundEngineeringPlugin: {
    id: string
    setup(ctx: never): Promise<void>
    server(): Promise<{ config(config: ConfigHookInput): Promise<void> }>
  }
  export default CompoundEngineeringPlugin
}

declare module "*/ce-optimize/scripts/decide.mjs" {
  export type ObjectiveComparison = {
    verdict: string
    delta: number
    relative: number
    violated: boolean
    spread?: number
    cleared_spread?: boolean
  }
  export type MeasurementProtocol = {
    mode: string
    repeat_count: number
    method: string
    source: string
  }
  export type SpreadRecord = {
    runs: number
    reproducible: boolean | null
    complete: boolean
    baseline_runs_required: number
    protocol: MeasurementProtocol | null
    objectives: Record<
      string,
      { runs: number; spread: number | null; threshold: number | null; smallest_visible_gain: number | null }
    >
    reason: string | null
  }
  export type DecideResult = {
    decision: string
    eligible: boolean
    next_measurement: string
    target_reached: boolean
    improved_objectives: string[]
    violated_objectives: string[]
    comparisons: Record<string, ObjectiveComparison>
    primary_delta: number | null
    rank_score: number
    regressions: string[]
    holdout: {
      agrees: boolean
      decision: string
      reason: string | null
      comparisons: Record<string, ObjectiveComparison>
      improved_objectives: string[]
      violated_objectives: string[]
    } | null
    evidence: {
      spread_measured: boolean
      cleared_spread: boolean | null
      runs: number | null
      reference_runs: number | null
      confirmed_by: string | null
    }
    reason?: string
  }
  export function median(values: number[]): number | null
  export function gatePasses(value: unknown, check: string): boolean
  export function compareObjective(input: Record<string, unknown>): ObjectiveComparison
  export function regressions(baseline: Record<string, unknown>, candidate: Record<string, unknown>): string[]
  export function spreadRecord(input: Record<string, unknown>): SpreadRecord
  export function decide(input: Record<string, unknown>): DecideResult
}
