import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { cleanup, SCRIPT, World } from "../helpers/afg-world"

setDefaultTimeout(60_000)
afterAll(cleanup)

const SCRIPTS = path.dirname(SCRIPT)
const CONTRACT = path.join(SCRIPTS, "contract.py")
const ENV = { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: "1" }

const MAP = `# Where this project stands

Anything outside the two tables is for people.

## Areas

| Area | Status | Notes |
|---|---|---|
| Search | partly | exact match only |
| Export | not explored | |

## Gaps

| Id | Gap | Area | Status | Result |
|---|---|---|---|---|
| G3 | Search finds a word inside a longer one | Search | open | |
| G1 | Search ignores case | Search | landed | #41 |
| G4 | Export a page as \\| separated text | Export | open | |
| G2 | Fuzzy search by edit distance | Search | tried | too slow without an index |

Ask the owner before adding a row.
`
const G3 = "| G3 | Search finds a word inside a longer one | Search | open | |"
const G4 = "| G4 | Export a page as \\| separated text | Export | open | |"

// Calls into contract.py without the network: the functions that decide are pure.
const py = (code: string, input = "") => {
  const r = spawnSync("python3", ["-c", `import json, sys\nsys.path.insert(0, ${JSON.stringify(SCRIPTS)})\nimport contract\n${code}`], { input, encoding: "utf8", env: ENV })
  if (r.status !== 0) throw new Error(r.stderr)
  return JSON.parse(r.stdout)
}
const readMap = (text: string) =>
  py("try:\n    print(json.dumps(contract.read_map(sys.stdin.read())))\nexcept contract.Unsound as e:\n    print(json.dumps({'error': str(e)}))", text)

describe("reading a map", () => {
  test("open gaps come back in row order, with closed rows skipped", () => {
    const m = readMap(MAP)
    expect(m.areas.map((a: any) => [a.area, a.status])).toEqual([["Search", "partly"], ["Export", "not explored"]])
    expect(m.gaps.map((g: any) => g.id)).toEqual(["G3", "G1", "G4", "G2"])
    expect(py("print(json.dumps([g['id'] for g in contract.open_gaps(contract.read_map(sys.stdin.read()))]))", MAP)).toEqual(["G3", "G4"])
  })

  test("a pipe inside a cell is read as text, and the row keeps its line", () => {
    const g4 = readMap(MAP).gaps[2]
    expect(g4).toMatchObject({ id: "G4", gap: "Export a page as | separated text", area: "Export", status: "open", result: "" })
    expect(MAP.split("\n")[g4.line - 1]).toBe(G4)
  })

  test("a map with no gaps left to list still reads", () => {
    expect(readMap(MAP.replace(/\| G\d .*\n/g, "")).gaps).toEqual([])
  })

  test.each([
    ["no Gaps heading", MAP.replace("## Gaps", "## Holes"), "one heading '## Gaps'"],
    ["two Areas headings", MAP + "\n## Areas\n", "one heading '## Areas'"],
    ["a header cell of another name", MAP.replace("| Id | Gap |", "| Key | Gap |"), "starts | Id | Gap | Area | Status | Result |"],
    ["no row of dashes", MAP.replace("|---|---|---|\n", ""), "a row of dashes"],
    ["an area status nobody defined", MAP.replace("| Search | partly |", "| Search | half |"), "not 'half'"],
    ["a gap status nobody defined", MAP.replace("| Search | open | |", "| Search | doing | |"), "not 'doing'"],
    ["an id used twice", MAP.replace("| G1 |", "| g3 |"), "used once"],
    ["an id that is not a slug", MAP.replace("| G3 |", "| 3 G |"), "starts with a letter"],
    ["a gap in an area the map does not list", MAP.replace("| Export | open |", "| Sharing | open |"), "does not list: 'Sharing'"],
    ["an open gap with a result", MAP.replace("| Search | open | |", "| Search | open | half done |"), "exactly when it is no longer open"],
    ["a closed gap without a result", MAP.replace("| landed | #41 |", "| landed | |"), "exactly when it is no longer open"],
    ["a row with too few cells", MAP.replace("| Search | open | |", "| Search | open |"), "a row has 5 cells, and this has 4"],
    ["an area listed twice", MAP.replace("| Export | not explored | |", "| Search | explored | |"), "an area has a name, once"],
    ["no area at all", MAP.replace(/\| (Search|Export) \| (partly|not explored) .*\n/g, ""), "at least one area"],
  ])("refuses %s", (_name, text, why) => {
    expect(text).not.toBe(MAP)
    expect(readMap(text).error).toContain(why)
  })

  test("a refusal names the line", () => {
    const text = MAP.replace("| Search | open | |", "| Search | doing | |")
    expect(readMap(text).error).toStartWith(`line ${text.split("\n").findIndex((l) => l.includes("doing")) + 1}:`)
  })
})

describe("who may land a change to a map", () => {
  let w: World
  beforeAll(() => {
    w = new World()
    w.write("MAP.md", MAP)
    w.commit("map")
  })
  const widens = (text: string | null, ...more: string[]) => {
    if (text !== null) w.write("MAP.md", text)
    const r = spawnSync("python3", [CONTRACT, "widens", "--map", "MAP.md", "--base", "HEAD", ...more], { cwd: w.repo, encoding: "utf8", env: { ...w.env, ...ENV } })
    return { code: r.status, ...JSON.parse(r.stdout) }
  }
  const LANDED = G3.replace("| open | |", "| landed | #57 |")

  test.each([
    ["nothing changed", MAP, []],
    ["one gap closed with what landed", MAP.replace(G3, LANDED), ["G3"]],
    ["one gap closed with what was learned", MAP.replace(G4, G4.replace("| open | |", "| tried | every reader splits on it differently |")), ["G4"]],
    ["an area moved forward, with its note", MAP.replace("| Search | partly | exact match only |", "| Search | explored | matches inside words too |"), []],
    ["a gap closed and its area moved forward", MAP.replace(G3, LANDED).replace("| Export | not explored | |", "| Export | partly | |"), ["G3"]],
  ])("a run may land: %s", (_name, text, closed) => {
    expect(widens(text)).toEqual({ code: 0, widens: false, map: "MAP.md", closed, owner: [] })
  })

  test.each([
    ["a new gap", MAP.replace(G4, `${G4}\n| G5 | Export to a spreadsheet | Export | open | |`), "+ | G5 |"],
    ["a reopened gap", MAP.replace("| Search | landed | #41 |", "| Search | open | |"), "+ | G1 | Search ignores case | Search | open | |"],
    ["an open gap reworded", MAP.replace("inside a longer one", "anywhere in any file"), "anywhere in any file"],
    ["a gap reworded as it closes", MAP.replace(G3, LANDED.replace("inside a longer one", "anywhere")), "anywhere"],
    ["two open gaps swapped", MAP.replace(G3, "@").replace(G4, G3).replace("@", G4), "+ | G4 |"],
    ["a closed row moved below the open ones", MAP.replace(`${G3}\n`, "").replace(G4, `${G4}\n${LANDED}`), "- | G3 |"],
    ["a row removed", MAP.replace(`${G4}\n`, ""), "- | G4 |"],
    ["a result rewritten", MAP.replace("too slow without an index", "fast enough after all"), "fast enough after all"],
    ["one closed state traded for the other", MAP.replace("| tried | too slow without an index |", "| landed | #58 |"), "+ | G2 |"],
    ["an area moved back", MAP.replace("| Search | partly |", "| Search | not explored |"), "+ | Search | not explored |"],
    ["an area's note alone", MAP.replace("exact match only", "prefix match too"), "prefix match too"],
    ["a new area", MAP.replace("| Export | not explored | |", "| Export | not explored | |\n| Sharing | not explored | |"), "+ | Sharing |"],
    ["a sentence outside the tables", MAP.replace("Ask the owner before adding a row.", "Add rows freely."), "+ Add rows freely."],
    ["a map that no longer reads", MAP.replace("| Search | open | |", "| Search | doing | |"), "not 'doing'"],
  ])("only the owner lands: %s", (_name, text, line) => {
    const r = widens(text)
    expect(r).toMatchObject({ code: 1, widens: true })
    expect(r.owner.join("\n")).toContain(line)
  })

  test("a map that is new, or gone, is the owner's", () => {
    w.write("docs/OTHER.md", MAP)
    const other = (...args: string[]) => {
      const r = spawnSync("python3", [CONTRACT, "widens", "--map", "docs/OTHER.md", ...args], { cwd: w.repo, encoding: "utf8", env: { ...w.env, ...ENV } })
      return { code: r.status, ...JSON.parse(r.stdout) }
    }
    expect(other("--base", "HEAD")).toMatchObject({ code: 1, widens: true, owner: ["the map is new"] })
    const added = w.commit("another map", ["docs/OTHER.md"])
    w.git(w.repo, "rm", "-q", "docs/OTHER.md")
    w.git(w.repo, "commit", "-q", "-m", "remove it")
    expect(other("--base", added, "--head", "HEAD")).toMatchObject({ code: 1, widens: true, owner: ["the map is gone"] })
  })

  test("two commits are compared without the working copy", () => {
    const base = w.head()
    w.write("MAP.md", MAP.replace(G3, LANDED))
    const closed = w.commit("close G3", ["MAP.md"])
    w.write("MAP.md", "scribble\n")
    expect(widens(null, "--base", base, "--head", closed)).toMatchObject({ code: 0, widens: false, closed: ["G3"] })
    w.git(w.repo, "reset", "-q", "--hard", base)
  })

  test.each([
    ["a path that leaves the repository", ["--map", "../MAP.md", "--base", "HEAD"], "inside the repository"],
    ["a base that is not a commit", ["--map", "MAP.md", "--base", "nowhere"], "is not a commit here"],
    ["a base that would be read as an option", ["--map", "MAP.md", "--base=--all"], "is not a commit here"],
    ["a file that is at neither end", ["--map", "NONE.md", "--base", "HEAD"], "not a file at either end"],
  ])("answers nothing about %s", (_name, args, why) => {
    const r = spawnSync("python3", [CONTRACT, "widens", ...args], { cwd: w.repo, encoding: "utf8", env: { ...w.env, ...ENV } })
    expect(r.status).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ sound: false })
    expect(JSON.parse(r.stdout).error).toContain(why)
  })
})
