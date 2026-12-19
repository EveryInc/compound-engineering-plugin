import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { argErrors } from "./cli"

setDefaultTimeout(20_000)

const SPEC = { values: ["--skill", "--ref"], booleans: ["--read-only"] }

describe("skill-eval argErrors", () => {
  test("a valid command line has no errors", () => {
    expect(argErrors(["--skill", "ce-work", "--ref", "abc123", "--read-only"], SPEC)).toEqual([])
  })

  test("--help, -h and a -- separator are accepted", () => {
    expect(argErrors(["--", "--skill", "ce-work", "--help", "-h"], SPEC)).toEqual([])
  })

  test("an unknown argument is refused", () => {
    expect(argErrors(["--skill", "ce-work", "--reff", "abc"], SPEC)).toEqual(["unknown argument: --reff", "unknown argument: abc"])
  })

  test("a flag and its value joined into one token is refused", () => {
    expect(argErrors(["--skill", "ce-work", "--ref abc123"], SPEC)).toEqual(["unknown argument: --ref abc123"])
  })

  test("a value flag with its value missing is refused", () => {
    expect(argErrors(["--skill", "ce-work", "--ref"], SPEC)).toEqual(["--ref needs a value"])
    expect(argErrors(["--ref", "--read-only"], SPEC)).toEqual(["--ref needs a value"])
  })
})

// These must fail before any host is spawned or workspace created.
describe("skill-eval drivers refuse bad arguments", () => {
  for (const script of ["run.ts", "judge.ts"]) {
    test(`${script} exits 2 with usage on an unrecognized argument`, () => {
      const r = spawnSync("bun", [path.join(import.meta.dir, script), "--out", "/nonexistent/x", "--skill", "ce-work", "--ref abc123"], {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: process.env.HOME },
        timeout: 20000,
      })
      expect(r.status).toBe(2)
      expect(r.stderr).toContain("unknown argument: --ref abc123")
      expect(r.stderr).toContain("usage: bun run test:skill-eval-")
    })
  }
})
