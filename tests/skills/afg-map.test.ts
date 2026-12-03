import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { readFileSync, rmSync, symlinkSync } from "node:fs"
import path from "node:path"
import { cleanup, HANDS_OFF, ME, SCRIPT, WELCOME, World } from "../helpers/afg-world"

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

const TERMS = (fits = "    fits: MAP.md\n") => `contract: 1
owner: ${ME}
late_answers_go_to: deputy
work:
  bugs:
    must: { tests: pass }
    open_to: { team: auto-merge }
  features:
    about: one feature from the map
${fits}    must: { tests: pass }
    open_to:
      team: auto-merge
      anyone: human looks, 2 days
`
const NO_GAP_LEFT = MAP.replace(G3, G3.replace("| open | |", "| landed | #57 |")).replace(G4, G4.replace("| open | |", "| tried | every reader splits on it differently |"))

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
    ["a line under the rows that is not a row", MAP.replace(G4, G4.slice(2)), "a table ends at an empty line"],
    ["an area listed twice", MAP.replace("| Export | not explored | |", "| Search | explored | |"), "an area has a name, once"],
    ["no area at all", MAP.replace(/\| (Search|Export) \| (partly|not explored) .*\n/g, ""), "at least one area"],
  ])("refuses %s", (_name, text, why) => {
    expect(text).not.toBe(MAP)
    expect(readMap(text).error).toContain(why)
  })

  test("text that is not plain UTF-8 is refused", () => {
    const r = py("try:\n    contract.read_map(sys.stdin.read().replace('exact match only', 'exact \\udcff'))\n    print(json.dumps({}))\n"
      + "except contract.Unsound as e:\n    print(json.dumps({'error': str(e)}))", MAP)
    expect(r.error).toBe("the map is not plain UTF-8")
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

describe("a kind that fits a map", () => {
  let w: World
  beforeAll(() => {
    w = new World()
  })
  const contract = (cmd: string, terms: string, map: string | null) => {
    w.write("compound.yaml", WELCOME(terms))
    if (map === null) rmSync(path.join(w.repo, "MAP.md"), { force: true })
    else w.write("MAP.md", map)
    return spawnSync("python3", [CONTRACT, cmd], { cwd: w.repo, encoding: "utf8", env: ENV })
  }
  const check = (terms: string, map: string | null) => {
    const r = contract("check", terms, map)
    return { code: r.status, ...JSON.parse(r.stdout) }
  }

  test("checks sound, and says which gaps are open, top first", () => {
    const c = check(TERMS(), MAP)
    expect(c).toMatchObject({ code: 0, sound: true, maps: { features: { map: "MAP.md", open: ["G3", "G4"] } }, closed_for_now: [] })
    expect(c.work.features.fits).toBe("MAP.md")
  })

  test("the rule that says what the work is also says it is one gap", () => {
    const c = check(TERMS(), MAP)
    expect(c.work.features.is).toBe(
      "[features] this is one feature from the map and nothing else. It takes one gap that MAP.md lists as open, names that gap's id, records the result on its row, and adds or reopens no gap")
    expect(c.work.bugs.is).toBe("[bugs] this is bugs and nothing else")
  })

  test("a map with no open gap closes the kind for now, and the contract stays sound", () => {
    expect(check(TERMS(), NO_GAP_LEFT)).toMatchObject({ code: 0, sound: true, maps: { features: { open: [] } }, closed_for_now: ["features"] })
  })

  test.each([
    ["is missing", null, "work.features.fits: MAP.md: no such file beside the contract"],
    ["does not read", MAP.replace("## Gaps", "## Holes"), "work.features.fits: MAP.md: a map has one heading '## Gaps'"],
  ])("is not sound when its map %s", (_name, map, why) => {
    const c = check(TERMS(), map)
    expect(c).toMatchObject({ code: 1, sound: false })
    expect(c.error).toContain(why)
  })

  test.each([
    ["an absolute path", "/etc/MAP.md"],
    ["a path that climbs out", "docs/../../MAP.md"],
    ["a hidden folder", ".git/MAP.md"],
    ["a list", "[MAP.md, OTHER.md]"],
    ["nothing", ""],
  ])("refuses fits that is %s", (_name, value) => {
    expect(check(TERMS(`    fits: ${value}\n`), MAP)).toMatchObject({ code: 1, sound: false, error: "work.features.fits is the path of a map inside the repository, such as MAP.md" })
  })

  test("a map that is a link is not read", () => {
    contract("check", TERMS(), null)
    w.write("REAL.md", MAP)
    symlinkSync("REAL.md", path.join(w.repo, "MAP.md"))
    try {
      const r = spawnSync("python3", [CONTRACT, "check"], { cwd: w.repo, encoding: "utf8", env: ENV })
      expect(JSON.parse(r.stdout)).toMatchObject({ sound: false, error: "work.features.fits: MAP.md: no such file beside the contract" })
    } finally {
      rmSync(path.join(w.repo, "MAP.md"), { force: true })
    }
  })

  test("a map in a folder is read beside the contract", () => {
    w.write("docs/plan/MAP.md", MAP)
    expect(check(TERMS("    fits: docs/plan/MAP.md\n"), null)).toMatchObject({ code: 0, maps: { features: { map: "docs/plan/MAP.md", open: ["G3", "G4"] } } })
  })

  test("a contract without fits checks and prints as it always has", () => {
    const c = check(TERMS(""), null)
    expect(c).toMatchObject({ code: 0, sound: true })
    expect(Object.keys(c).sort()).toEqual(["code", "late_answers_go_to", "owner", "sound", "work"])
    expect(Object.keys(c.work.features).sort()).toEqual(["about", "checked_by", "examples", "is", "motion", "must", "open_to", "people", "rules", "runs"])
    expect(c.work.features.is).toBe("[features] this is one feature from the map and nothing else")
    expect(contract("table", TERMS(""), null).stdout).toBe(
      "| We are looking for | Show us | Our promise |\n|---|---|---|\n| bugs | tests pass | Team: auto-merge |\n"
      + "| one feature from the map | tests pass | Team: auto-merge. Anyone: a human looks, 2 days |\n")
  })

  test("the README table asks for the gap's id, without reading the map", () => {
    expect(contract("table", TERMS(), null).stdout).toContain(
      "| one feature from the map | tests pass, the id of an open gap in MAP.md | Team: auto-merge. Anyone: a human looks, 2 days |")
  })
})

describe("what is open to a contributor", () => {
  // The part of `who` that decides, given what the default branch holds at each path. None stands for a 404.
  const open = (terms: string, files: Record<string, string | null>) =>
    py(`given = json.loads(sys.stdin.read())
c = contract.read(given["terms"])
def load(path):
    if given["files"].get(path) is None:
        raise OSError("HTTP 404: Not Found")
    return given["files"][path]
print(json.dumps(contract.open_with_maps({k: {"as": "anyone"} for k in c["work"]}, c, load)))`, JSON.stringify({ terms: WELCOME(terms), files }))

  test("a kind that fits a map carries its open gaps in rank order and how to name one", () => {
    const [opened, closed] = open(TERMS(), { "MAP.md": MAP })
    expect(closed).toEqual({})
    expect(opened.bugs).toEqual({ as: "anyone" })
    expect(opened.features.fits.map).toBe("MAP.md")
    expect(opened.features.fits.gaps).toEqual([
      { id: "G3", gap: "Search finds a word inside a longer one", area: "Search" },
      { id: "G4", gap: "Export a page as | separated text", area: "Export" },
    ])
    expect(opened.features.fits.do).toContain('"[features] <gap id> <what changed>"')
    expect(opened.features.fits.do).toContain("keep the gap's id in the title and put features alone on the first line of the body")
    expect(opened.features.fits.do).toContain("In MAP.md change only that gap's row")
    expect(opened.features.fits.do).toContain('or to the words "this change" while it has none')
  })

  test.each([
    ["has no open gap", NO_GAP_LEFT, "MAP.md has no open gap"],
    ["is not on the default branch", null, "MAP.md does not read: HTTP 404: Not Found"],
    ["does not read", "# nothing here\n", "MAP.md does not read: a map has one heading '## Areas', and this has 0"],
  ])("a kind whose map %s is not open, and says why", (_name, map, why) => {
    const [opened, closed] = open(TERMS(), { "MAP.md": map })
    expect(Object.keys(opened)).toEqual(["bugs"])
    expect(closed).toEqual({ features: why })
  })

  test("a contract without fits is open as it always was", () => {
    expect(open(TERMS(""), {})).toEqual([{ bugs: { as: "anyone" }, features: { as: "anyone" } }, {}])
  })
})

describe("starting a job on a gap", () => {
  const SPEED = "  speed:\n    must: { tests: pass }\n    open_to: { team: auto-merge }\n"
  // The default branch holds the contract and, unless it is left out, the map.
  const world = (map: string | null = MAP, terms = TERMS() + SPEED) => {
    const w = new World(HANDS_OFF + "autonomous_motions: [climb, create]\n")
    w.write("compound.yaml", WELCOME(terms))
    if (map !== null) w.write("MAP.md", map)
    w.commit("contract and map")
    w.git(w.repo, "push", "-q", "origin", "main")
    return w.begin()
  }
  const job = (w: World, motion: string, ...more: string[]) =>
    w.run(["job", "--token", w.token, "--motion", motion, "--what", "x", "--origin", "internal",
      "--decision", "If the gap closes we keep the change, otherwise we record what was tried", ...more])
  const jobs = (w: World) =>
    readFileSync(path.join(w.repo, ".context/compound-engineering/afg/ledger.jsonl"), "utf8").trim().split("\n")
      .map((l) => JSON.parse(l)).filter((r) => r.event === "job")

  test("a kind that fits a map starts on an open gap, and the job records it", () => {
    const w = world()
    const started = job(w, "create", "--kind", "features", "--gap", "G4").json
    expect(started.reasons).toBeUndefined()
    expect(jobs(w)).toMatchObject([{ job: started.job, motion: "create", kind: "features", gap: "G4" }])
  })

  test("without a gap it is refused, and told which are open, top first", () => {
    const w = world()
    expect(job(w, "create", "--kind", "features").json).toMatchObject({ reasons: ["gap-missing"], map: "MAP.md", open: ["G3", "G4"] })
    expect(jobs(w)).toEqual([])
  })

  test.each([
    ["one that has landed", "G1"],
    ["one that was tried", "G2"],
    ["one the map does not list", "G9"],
    ["an open one in other letters", "g3"],
  ])("a gap that is not open is refused: %s", (_name, gap) => {
    expect(job(world(), "create", "--kind", "features", "--gap", gap).json).toMatchObject({ reasons: ["gap-not-open"], open: ["G3", "G4"] })
  })

  test("a map with no open gap starts nothing of that kind", () => {
    expect(job(world(NO_GAP_LEFT), "create", "--kind", "features", "--gap", "G3").json).toMatchObject({ reasons: ["gap-not-open"], open: [] })
  })

  test.each([
    ["is not on the default branch", null, "it is not a file on the default branch"],
    ["does not read", MAP.replace("## Gaps", "## Holes"), "a map has one heading '## Gaps'"],
  ])("a map that %s starts nothing of that kind", (_name, map, detail) => {
    const r = job(world(map), "create", "--kind", "features", "--gap", "G3").json
    expect(r).toMatchObject({ reasons: ["map-unreadable"], map: "MAP.md" })
    expect(r.detail).toContain(detail)
  })

  test("a map that the default branch holds as a link starts nothing of that kind", () => {
    const w = new World(HANDS_OFF + "autonomous_motions: [climb, create]\n")
    w.write("compound.yaml", WELCOME(TERMS() + SPEED))
    w.write("REAL.md", MAP)
    symlinkSync("REAL.md", path.join(w.repo, "MAP.md"))
    w.commit("contract and a linked map")
    w.git(w.repo, "push", "-q", "origin", "main")
    expect(job(w.begin(), "create", "--kind", "features", "--gap", "G3").json)
      .toMatchObject({ reasons: ["map-unreadable"], map: "MAP.md", detail: "it is not a file on the default branch" })
  })

  test("the map that counts is the default branch's, not the working copy's", () => {
    const w = world()
    w.write("MAP.md", MAP.replace(G4, `${G4}\n| G5 | Export to a spreadsheet | Export | open | |`))
    expect(job(w, "create", "--kind", "features", "--gap", "G5").json).toMatchObject({ reasons: ["gap-not-open"], open: ["G3", "G4"] })
  })

  test("a kind that fits no map starts as it always has, and takes no gap", () => {
    const w = world()
    expect(job(w, "climb", "--kind", "speed", "--gap", "G3").json.reasons).toEqual(["gap-without-map"])
    const started = job(w, "climb", "--kind", "speed").json
    expect(started.reasons).toBeUndefined()
    expect(jobs(w)).toHaveLength(1)
    expect(jobs(w)[0].gap).toBeUndefined()
  })

  test("a repository without a contract takes no gap", () => {
    const w = new World(HANDS_OFF + "autonomous_motions: [climb, create]\n").begin()
    expect(job(w, "climb", "--gap", "G3").json.reasons).toEqual(["gap-without-map"])
  })

  test("climb follows a map the same way", () => {
    const w = world(MAP, TERMS() + SPEED.replace("    must:", "    fits: MAP.md\n    must:"))
    expect(job(w, "climb", "--kind", "speed").json).toMatchObject({ reasons: ["gap-missing"], open: ["G3", "G4"] })
    expect(job(w, "climb", "--kind", "speed", "--gap", "G3").json.reasons).toBeUndefined()
  })
})
