export function arg(flag: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(flag)
  if (i === -1) return fallback
  return process.argv[i + 1]
}

export function flag(name: string): boolean {
  return process.argv.includes(name)
}

export type FlagSpec = { values: readonly string[]; booleans: readonly string[] }

const ALWAYS_ACCEPTED = ["--", "--help", "-h"]

// `arg` and `flag` only look up names they are asked for, so anything else on the
// command line is silently dropped: `"--ref <sha>"` as one token once ran the pre
// arm on the current worktree. Refuse every argument a script does not read.
export function argErrors(args: readonly string[], spec: FlagSpec): string[] {
  const errors: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (spec.values.includes(args[i])) {
      const value = args[i + 1]
      if (value === undefined || value.startsWith("-")) errors.push(`${args[i]} needs a value`)
      else i++
    } else if (!spec.booleans.includes(args[i]) && !ALWAYS_ACCEPTED.includes(args[i])) {
      errors.push(`unknown argument: ${args[i]}`)
    }
  }
  return errors
}

/** Print usage and exit 0 on --help, or exit 2 with the errors and usage on a bad command line. */
export function checkArgs(spec: FlagSpec, usage: string): void {
  if (flag("--help") || flag("-h")) {
    console.log(usage)
    process.exit(0)
  }
  const errors = argErrors(process.argv.slice(2), spec)
  if (errors.length > 0) {
    console.error(`${errors.join("\n")}\n\n${usage}`)
    process.exit(2)
  }
}
