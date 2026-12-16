import { spawnSync } from "child_process"
import { createHash } from "crypto"
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs"
import { tmpdir } from "os"
import path from "path"
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { isolatedGitEnv, knowledgeFile, writeKnowledgeFile, writeRuleFile } from "./helpers/packs-fixtures"

// Deterministic proof for the Compound Packs resolver (plan AE1-AE7): fixture repos
// and file:// git sources built per test, cache isolated via CE_PACKS_CACHE_ROOT.
setDefaultTimeout(30000)

const COPIES = [
  "skills/ce-plan/scripts/packs-resolve.py",
  "skills/ce-brainstorm/scripts/packs-resolve.py",
  "skills/ce-setup/scripts/packs-resolve.py",
  "skills/ce-code-review/scripts/packs-resolve.py",
  "skills/ce-doc-review/scripts/packs-resolve.py",
  "skills/ce-compound/scripts/packs-resolve.py",
  "skills/ce-dogfood/scripts/packs-resolve.py",
  "skills/ce-work/scripts/packs-resolve.py",
  "skills/ce-debug/scripts/packs-resolve.py",
]
const RESOLVER = path.join(process.cwd(), COPIES[0])

const scratch = mkdtempSync(path.join(tmpdir(), "ce-packs-resolver-"))
afterAll(() => rmSync(scratch, { recursive: true, force: true }))

let counter = 0
function tempDir(name: string): string {
  const dir = path.join(scratch, `${name}-${counter++}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

function git(cwd: string, ...args: string[]): void {
  const res = spawnSync("git", args, { cwd, encoding: "utf8", env: isolatedGitEnv })
  if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`)
}

function commit(cwd: string, message: string): void {
  git(cwd, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", message)
}

function makeProject(compound: string): string {
  const dir = tempDir("project")
  git(dir, "init", "-q")
  writeFileSync(path.join(dir, "compound.yaml"), compound)
  return dir
}

/** A git repo publishing packs under an optional subfolder, tagged v1. */
function makePackRepo(packNames: string[], subfolder = ""): string {
  const dir = tempDir("packrepo")
  git(dir, "init", "-q")
  for (const name of packNames) {
    writeKnowledgeFile(path.join(dir, subfolder, name), `${name}-rule.md`, `${name} rule`)
  }
  git(dir, "add", "-A")
  commit(dir, "packs")
  git(dir, "tag", "v1")
  return dir
}

function resolve(projectDir: string, cacheDir?: string, extraEnv: Record<string, string> = {}, args: string[] = []) {
  const res = spawnSync("python3", [RESOLVER, ...args], {
    cwd: projectDir,
    encoding: "utf8",
    env: { ...process.env, CE_PACKS_CACHE_ROOT: cacheDir ?? tempDir("cache"), CE_PACKS_GIT_TIMEOUT: "20", ...extraEnv },
  })
  expect(res.status).toBe(0)
  return JSON.parse(res.stdout)
}

const ids = (out: { roots: { id: string }[] }) => out.roots.map((r) => r.id).sort()

describe("packs-resolve.py copies", () => {
  test("all skill copies are byte-identical", () => {
    const contents = COPIES.map((p) => readFileSync(path.join(process.cwd(), p), "utf8"))
    for (let i = 1; i < contents.length; i++) expect(contents[i]).toBe(contents[0])
  })
})

describe("declaration and absence", () => {
  test("AE6: no uses: key anywhere yields empty roots, no warnings, no errors", () => {
    const out = resolve(makeProject("docs_root: docs\n"))
    expect(out).toEqual({ roots: [], warnings: [], errors: [], entries: 0 })
  })

  test("two entries in one uses: list add up", () => {
    const team = makePackRepo(["rails"])
    const personal = tempDir("personal")
    writeKnowledgeFile(path.join(personal, "kk-style"), "style.md", "kk style")
    const dir = makeProject(`uses:\n  - source: file://${team}\n    ref: v1\n  - source: ${personal}/kk-style\n`)
    expect(ids(resolve(dir))).toEqual(["kk-style", "rails"])
  })

  test("a duplicate id errors loudly and keeps the first-declared root", () => {
    const team = makePackRepo(["rails"])
    const local = tempDir("localdup")
    writeKnowledgeFile(path.join(local, "rails"), "other.md", "other rails")
    const dir = makeProject(`uses:\n  - source: file://${team}\n    ref: v1\n  - source: ${local}/rails\n`)
    const out = resolve(dir)
    expect(ids(out)).toEqual(["rails"])
    expect(out.roots[0].ref).toBe("v1")
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("duplicate pack id `rails`")
    expect(out.errors[0]).toContain("compound.yaml:4 ignored")
    expect(out.errors[0]).toContain("compound.yaml:2 kept")
  })
})

describe("selection and publishing", () => {
  test("AE1: all-packs git entry installs everything the source publishes", () => {
    const repo = makePackRepo(["security", "privacy"])
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual(["privacy", "security"])
  })

  test("pack: with a flow-style list installs exactly those", () => {
    const repo = makePackRepo(["rails", "inertia", "extra"])
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    pack: [rails, inertia]\n`))
    expect(ids(out)).toEqual(["inertia", "rails"])
  })

  test("pack: with a block-style list installs exactly those", () => {
    const repo = makePackRepo(["rails", "inertia", "extra"])
    const out = resolve(
      makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    pack:\n      - rails\n      - extra\n`),
    )
    expect(ids(out)).toEqual(["extra", "rails"])
  })

  test("AE2: missing named pack errors listing available ids; other entries still resolve", () => {
    const repo = makePackRepo(["rails"])
    const other = tempDir("ok")
    writeKnowledgeFile(path.join(other, "good"), "g.md", "good")
    const dir = makeProject(
      `uses:\n  - source: file://${repo}\n    ref: v1\n    pack: railz\n  - source: ${other}/good\n`,
    )
    const out = resolve(dir)
    expect(ids(out)).toEqual(["good"])
    expect(out.errors.join(" ")).toContain("railz")
    expect(out.errors.join(" ")).toContain("available: rails")
  })

  test("source dir holding knowledge files directly is a single pack; id: renames it", () => {
    const single = tempDir("single")
    writeKnowledgeFile(path.join(single, "local-rules"), "r.md", "local rule")
    const out = resolve(
      makeProject(`uses:\n  - source: ${single}/local-rules\n    id: house-rules\n`),
    )
    expect(ids(out)).toEqual(["house-rules"])
  })

  test("nested directories inside a pack are content, not packs", () => {
    const repo = makePackRepo(["outer"])
    // add a nested dir with knowledge files inside the outer pack
    writeKnowledgeFile(path.join(repo, "outer", "nested"), "n.md", "nested rule")
    git(repo, "add", "-A")
    commit(repo, "nested")
    git(repo, "tag", "-f", "v1")
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual(["outer"])
  })
})

describe("ref and path rules", () => {
  test("AE3: ref on a path source errors loudly; entry does not install", () => {
    const local = tempDir("pathref")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n    ref: v1\n`))
    expect(ids(out)).toEqual([])
    expect(out.errors.join(" ")).toContain("only valid on git sources")
  })

  test("git source without ref errors loudly", () => {
    const out = resolve(makeProject("uses:\n  - source: https://github.com/o/r\n"))
    expect(out.errors.join(" ")).toContain("requires `ref:`")
  })

  test("~/absolute path source outside the repo resolves; nonexistent path errors", () => {
    const abs = tempDir("abs")
    writeKnowledgeFile(path.join(abs, "styleguide"), "s.md", "style")
    const dir = makeProject(
      `uses:\n  - source: ${abs}/styleguide\n  - source: ${abs}/missing\n`,
    )
    const out = resolve(dir)
    expect(ids(out)).toEqual(["styleguide"])
    expect(out.errors.join(" ")).toContain("does not exist")
  })

  test("repo-relative source escaping the repo errors", () => {
    const dir = makeProject("uses:\n  - source: ../outside\n")
    const out = resolve(dir)
    expect(out.errors.join(" ")).toContain("outside the repository")
  })

  test("AE7: GitHub tree URL normalizes to url + ref + path (parse-level: conflict detection)", () => {
    // Conflicting explicit ref proves the sugar parsed the embedded ref.
    const out = resolve(
      makeProject(
        "uses:\n  - source: https://github.com/o/r/tree/main/packs\n    ref: v9\n",
      ),
    )
    expect(out.errors.join(" ")).toContain("tree URL pins ref `main`")
  })

  test("path: scopes enumeration to the subfolder of a git source", () => {
    const repo = makePackRepo(["rails", "inertia"], "packs")
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    path: packs\n`))
    expect(ids(out)).toEqual(["inertia", "rails"])
  })
})

describe("parser strictness", () => {
  test("an unclassifiable line under uses: errors naming file and line", () => {
    const out = resolve(makeProject("uses:\n  - source: x\n    what even is this\n"))
    expect(out.errors.join(" ")).toContain("compound.yaml:3")
  })

  test("unknown entry keys error", () => {
    const out = resolve(makeProject("uses:\n  - source: x\n    refs: v1\n"))
    expect(out.errors.join(" ")).toContain("unknown uses entry key `refs:`")
  })

  test("commented uses: examples are inert", () => {
    const out = resolve(makeProject("# uses:\n#   - source: packs/x\n"))
    expect(out).toEqual({ roots: [], warnings: [], errors: [], entries: 0 })
  })

  test("a non-empty value on the uses: key line is a loud error, not an absent key", () => {
    for (const compound of ["uses: [packs/local-rules]\n", "uses: packs/local-rules\n"]) {
      const out = resolve(makeProject(compound))
      expect(out.roots).toEqual([])
      expect(out.errors.length).toBe(1)
      expect(out.errors[0]).toContain("compound.yaml:1")
      expect(out.errors[0]).toContain("must be a block list")
    }
  })

  test("a non-string path: on one entry errors for that entry; the other entries still resolve", () => {
    const repo = makePackRepo(["rails"])
    const ok = tempDir("okpath")
    writeKnowledgeFile(path.join(ok, "good"), "g.md", "good")
    const out = resolve(
      makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    path: [a, b]\n  - source: ${ok}/good\n`),
    )
    expect(ids(out)).toEqual(["good"])
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("compound.yaml:2")
    expect(out.errors[0]).toContain("`path:` must be a single string")
  })

  test("an unexpected exception while resolving one entry becomes that entry's error", () => {
    const ok = tempDir("okboom")
    writeKnowledgeFile(path.join(ok, "good"), "g.md", "good")
    const project = makeProject(`uses:\n  - source: ${ok}/boom\n  - source: ${ok}/good\n`)
    // Force a crash inside resolve_entry for one entry only; the resolver must
    // still print valid JSON with the other entry's root.
    const probe = spawnSync(
      "python3",
      ["-c", `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("pr", ${JSON.stringify(RESOLVER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
real = m.resolve_entry
def flaky(entry, *a, **kw):
    if str(entry.get("source", "")).endswith("/boom"):
        raise RuntimeError("kaboom")
    return real(entry, *a, **kw)
m.resolve_entry = flaky
sys.exit(m.main())
`],
      { cwd: project, encoding: "utf8", env: { ...process.env, CE_PACKS_CACHE_ROOT: tempDir("cache") } },
    )
    expect(probe.status).toBe(0)
    const out = JSON.parse(probe.stdout)
    expect(ids(out)).toEqual(["good"])
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("compound.yaml:2: unexpected error resolving entry: kaboom")
  })
})

describe("rule file detection", () => {
  test("a BOM-prefixed rule and one whose frontmatter exceeds 4096 bytes both publish without a skip warning", () => {
    const local = tempDir("bom")
    const pack = path.join(local, "rules")
    mkdirSync(pack, { recursive: true })
    writeFileSync(path.join(pack, "bom.md"), "\ufeff" + knowledgeFile("bom rule"))
    const tags = Array.from({ length: 600 }, (_, i) => `  - tag-${i}-${"x".repeat(8)}`).join("\n")
    const longFrontmatter = `---\ntitle: long rule\ntags:\n${tags}\napplies_when:\n  - always\n---\n\nRule body.\n`
    expect(Buffer.byteLength(longFrontmatter)).toBeGreaterThan(4096)
    writeFileSync(path.join(pack, "long.md"), longFrontmatter)

    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n`))
    expect(ids(out)).toEqual(["rules"])
    expect(out.warnings).toEqual([])
  })
})

// Pack layout: a rule is discovered only as a top-level `.md` with `title` and
// `applies_when`; subdirectories are storage. A pack author put 23 decision
// records under `research/` with a top-level README and nothing was ever
// discovered, with no signal why. The resolver now names the misplaced files
// once per pack, and a description-only README stops drawing a skip warning.
describe("pack layout", () => {
  test("a pack with a top-level rule keeps nested rule-shaped files as storage: published from the top level, no warning, counted on the root", () => {
    const local = tempDir("nested-rules")
    const pack = path.join(local, "house-rules")
    writeKnowledgeFile(pack, "top-rule.md", "top rule")
    writeKnowledgeFile(path.join(pack, "research"), "observation-001.md", "an unresolved observation")
    writeKnowledgeFile(path.join(local, "plain"), "r.md", "rule")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/house-rules\n  - source: ${local}/plain\n`))
    expect(ids(out)).toEqual(["house-rules", "plain"])
    const house = out.roots.find((r: any) => r.id === "house-rules")
    expect(house.dir).toBe(realpathSync(pack))
    expect(house.nested_rule_shaped).toBe(1)
    expect(out.roots.find((r: any) => r.id === "plain").nested_rule_shaped).toBe(0)
    expect(out.errors).toEqual([])
    expect(out.warnings).toEqual([])
  })

  test("the nested count scans one level down only and never counts a README", () => {
    const local = tempDir("nested-depth")
    const pack = path.join(local, "house-rules")
    writeKnowledgeFile(pack, "top-rule.md", "top rule")
    writeKnowledgeFile(path.join(pack, "research"), "obs-001.md", "counted")
    writeKnowledgeFile(path.join(pack, "research"), "README.md", "a README is documentation wherever it sits")
    writeKnowledgeFile(path.join(pack, "research", "deeper"), "obs-002.md", "two levels down is not scanned")
    writeKnowledgeFile(path.join(pack, ".hidden"), "obs-003.md", "hidden directories are not scanned")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/house-rules\n`))
    expect(out.roots[0].nested_rule_shaped).toBe(1)
    expect(out.warnings).toEqual([])
  })

  test("a README.md is documentation, never a rule: excluded from publication whatever its frontmatter, never warned", () => {
    const local = tempDir("readme-rule-shaped")
    writeKnowledgeFile(path.join(local, "design"), "spacing.md", "spacing rule")
    writeKnowledgeFile(path.join(local, "design"), "README.md", "About this pack")
    // A source whose only .md is a frontmatter'd README publishes nothing.
    writeKnowledgeFile(path.join(local, "only-readme"), "ReadMe.md", "About this pack")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/design\n  - source: ${local}/only-readme\n`))
    expect(ids(out)).toEqual(["design"])
    expect(out.errors).toEqual([])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("`" + local + "/only-readme` publishes no packs")
    expect(out.warnings.join(" ")).not.toMatch(/skipped pack file/)
  })

  test("a top-level README.md without frontmatter is not a skipped pack file; any other frontmatter-less .md still is", () => {
    const local = tempDir("readme")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    writeFileSync(path.join(local, "rules", "README.md"), "# House rules\n\nWhat this pack is for.\n")
    writeFileSync(path.join(local, "rules", "notes.md"), "just notes, no frontmatter\n")
    writeKnowledgeFile(path.join(local, "lower"), "r.md", "rule")
    writeFileSync(path.join(local, "lower", "readme.md"), "lowercase readme\n")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n  - source: ${local}/lower\n`))
    expect(ids(out)).toEqual(["lower", "rules"])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("skipped pack file `rules/notes.md`")
    expect(out.warnings.join(" ")).not.toMatch(/readme/i)
  })

  test("a source whose only rule-shaped files are nested publishes nothing and says why", () => {
    const local = tempDir("only-nested")
    const pack = path.join(local, "compound-packs", "house-rules")
    mkdirSync(pack, { recursive: true })
    writeFileSync(path.join(pack, "README.md"), "# House rules\n\nSee research/ for the decisions.\n")
    for (const n of [1, 2, 3]) writeKnowledgeFile(path.join(pack, "research"), `adr-00${n}.md`, `decision ${n}`)
    const out = resolve(makeProject(`uses:\n  - source: ${local}/compound-packs\n`))
    expect(ids(out)).toEqual([])
    expect(out.errors).toEqual([])
    expect(out.warnings.length).toBe(2)
    expect(out.warnings[0]).toContain("publishes no packs")
    expect(out.warnings[1]).toContain("pack `house-rules` has 3 rule-shaped file(s) under `research/` that discovery never reads")
    expect(out.warnings[1]).toContain("https://everyinc.github.io/compound-engineering-plugin/guides/packs/")
  })
})

// A rule may say how settled it is (`status`) and where it comes from
// (`evidence`). The resolver reports both per rule and renders the citation, so
// one place decides how a working rule is cited. A file with any other status
// is withheld. A pack that declares neither field resolves exactly as before.
describe("rule status and evidence", () => {
  /** Resolve one path-source pack, `house-rules`, whose rules carry the given extra frontmatter. */
  function resolveHouseRules(rules: Record<string, string>) {
    const local = tempDir("status")
    const pack = path.join(local, "house-rules")
    for (const [name, extra] of Object.entries(rules)) writeRuleFile(pack, name, name.replace(/\.md$/, ""), extra)
    const out = resolve(makeProject(`uses:\n  - source: ${local}/house-rules\n`))
    return { out, root: out.roots[0], pack }
  }
  const untouched = (pack: string) => ({
    roots: [{ id: "house-rules", dir: realpathSync(pack), nested_rule_shaped: 0 }],
    warnings: [],
    errors: [],
    entries: 1,
  })

  test("a working rule is listed with its status and a citation that names it", () => {
    const { out, root } = resolveHouseRules({ "error-responses.md": "status: working-rule" })
    expect(root.rules).toEqual([
      {
        file: "error-responses.md",
        status: "working-rule",
        citation: "(pack: house-rules, error-responses.md, working rule)",
      },
    ])
    expect(root.withheld).toBeUndefined()
    expect(out.warnings).toEqual([])
    expect(out.citation_rule).toContain("follow a working rule as current practice and say that it is one")
    expect(out.citation_rule).toContain("state a settled rule flatly")
  })

  test.each([
    ["bare", "status: settled"],
    ["quoted", 'status: "settled"'],
    ["followed by a comment", "status: settled  # decided at the March review"],
  ])("a settled rule (%s) is listed and cited without a status", (_form, frontmatter) => {
    const { out, root } = resolveHouseRules({ "no-parallel-json-api.md": frontmatter })
    expect(root.rules).toEqual([
      { file: "no-parallel-json-api.md", status: "settled", citation: "(pack: house-rules, no-parallel-json-api.md)" },
    ])
    expect(out.warnings).toEqual([])
  })

  test.each([
    ["no status key", "tags: [api]"],
    ["an empty status", "status:"],
    ["an empty status and an empty evidence list", "status: ''\nevidence: []"],
  ])("a pack whose rules declare %s resolves exactly as before", (_form, frontmatter) => {
    const { out, pack } = resolveHouseRules({ "plain.md": frontmatter })
    expect(out).toEqual(untouched(pack))
  })

  test("a file with an undecided status beside a settled rule is withheld and named once, pointing at the README", () => {
    const { out, root } = resolveHouseRules({
      "no-parallel-json-api.md": "status: settled",
      "retry-policy.md": "status: contested\nevidence: [../elsewhere/notes.md]",
    })
    expect(root.rules.map((r: any) => r.file)).toEqual(["no-parallel-json-api.md"])
    expect(root.withheld).toEqual(["retry-policy.md"])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toStartWith("compound.yaml:2: ")
    expect(out.warnings[0]).toContain("`house-rules/retry-policy.md` is not published as a rule")
    expect(out.warnings[0]).toContain("`status: contested`")
    expect(out.warnings[0]).toContain("an undecided question belongs in the pack's `README.md`, not in a rule")
    expect(out.errors).toEqual([])
    expect(out.citation_rule).toContain("never apply or cite a file listed under `withheld`")
  })

  test("a pack whose only rule-shaped file is undecided still resolves, with that file withheld and no rules", () => {
    const { out, root } = resolveHouseRules({ "retry-policy.md": "status: open" })
    expect(ids(out)).toEqual(["house-rules"])
    expect(root.withheld).toEqual(["retry-policy.md"])
    expect(root.rules).toBeUndefined()
    expect(typeof out.citation_rule).toBe("string")
  })

  test.each([["Working-Rule"], ["working rule"], ["Settled"], ["true"]])(
    "`status: %s` is not an accepted value: the file is withheld and the warning names both accepted values",
    (value) => {
      const { out, root } = resolveHouseRules({ "retry-policy.md": `status: ${value}` })
      expect(root.withheld).toEqual(["retry-policy.md"])
      expect(root.rules).toBeUndefined()
      expect(out.warnings.length).toBe(1)
      expect(out.warnings[0]).toContain("`status: " + value + "` is not `settled` or `working-rule`")
    },
  )

  test("a withheld status value is quoted as one short line, without control characters or backticks", () => {
    const value = "x".repeat(30) + "\u001b`" + "y".repeat(200)
    const { out } = resolveHouseRules({ "retry-policy.md": `status: ${value}` })
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("`status: " + "x".repeat(30) + " " + "y".repeat(9) + "...` is not")
    expect(out.warnings[0]).not.toContain("\u001b")
  })

  const EVIDENCE = ["research/adr-002.md", "TICKET-41", "https://example.com/adr#decision"]
  test.each([
    ["a flow list", `evidence: [${EVIDENCE.join(", ")}]`],
    ["a flow list over two lines", `evidence: [${EVIDENCE[0]}, ${EVIDENCE[1]},\n  ${EVIDENCE[2]}]`],
    ["a flow list closed on its own line at column 0", `evidence: [\n  ${EVIDENCE.join(",\n  ")}\n]\ntags: [api]`],
    ["a flow list continued at column 0", `evidence: [${EVIDENCE[0]}, ${EVIDENCE[1]},\n${EVIDENCE[2]}]`],
    ["a block list", `evidence:\n${EVIDENCE.map((e) => `  - ${e}`).join("\n")}`],
    ["a block list at zero indent", `evidence:\n${EVIDENCE.map((e) => `- "${e}"`).join("\n")}\ntags: [api]`],
    [
      "a block list with a comment line and a blank line inside",
      `evidence:\n  # the decision record\n  - ${EVIDENCE[0]}\n\n  - ${EVIDENCE[1]}\n  - ${EVIDENCE[2]}  # the public write-up`,
    ],
  ])("evidence given as %s passes ids, URLs, and in-pack paths through unopened", (_form, frontmatter) => {
    // `research/adr-002.md` does not exist: the resolver never checks or opens evidence.
    const { out, root } = resolveHouseRules({ "error-responses.md": frontmatter })
    expect(root.rules).toEqual([
      { file: "error-responses.md", evidence: EVIDENCE, citation: "(pack: house-rules, error-responses.md)" },
    ])
    expect(out.warnings).toEqual([])
  })

  test("a single evidence value is one entry, and a block-list entry keeps its comma", () => {
    const { root } = resolveHouseRules({
      "one.md": "evidence: TICKET-41",
      "two.md": 'evidence:\n  - "meeting notes, 12 March"\nstatus: working-rule',
    })
    expect(root.rules).toEqual([
      { file: "one.md", evidence: ["TICKET-41"], citation: "(pack: house-rules, one.md)" },
      {
        file: "two.md",
        status: "working-rule",
        evidence: ["meeting notes, 12 March"],
        citation: "(pack: house-rules, two.md, working rule)",
      },
    ])
  })

  test("a flow list that never closes lists nothing and does not swallow the keys after it", () => {
    const { out, root } = resolveHouseRules({
      "error-responses.md": "evidence: [research/adr-002.md, TICKET-41\nstatus: settled\ntags: [api]",
    })
    expect(root.rules).toEqual([
      { file: "error-responses.md", status: "settled", citation: "(pack: house-rules, error-responses.md)" },
    ])
    expect(out.warnings).toEqual([])
  })

  test("a flow list that never closes cannot hide the status after it: the file is still withheld", () => {
    const { out, root } = resolveHouseRules({
      "retry-policy.md": "evidence: [research/adr-002.md, TICKET-41\nstatus: contested\ntags: [api]",
    })
    expect(root.rules).toBeUndefined()
    expect(root.withheld).toEqual(["retry-policy.md"])
    expect(out.warnings.length).toBe(1)
  })

  test("a pack renamed with `id:` is cited under the id it is published as", () => {
    const local = tempDir("status-rename")
    writeRuleFile(path.join(local, "rules"), "error-responses.md", "error responses", "status: working-rule")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n    id: team-rules\n`))
    expect(out.roots[0].rules[0].citation).toBe("(pack: team-rules, error-responses.md, working rule)")
  })

  test.each([
    ["../other-pack/notes.md"],
    [".."],
    ["/etc/hosts"],
    ["file:///etc/hosts"],
    ["FILE://localhost/etc/hosts"],
    ["~/notes/adr.md"],
    ["..\\other-pack\\notes.md"],
    ["C:\\notes\\adr.md"],
  ])("evidence path `%s` leaves the pack: it is dropped with a warning and the rule keeps the rest", (entry) => {
    const { out, root } = resolveHouseRules({
      "error-responses.md": `status: working-rule\nevidence:\n  - TICKET-41\n  - ${entry}\n  - research/adr-002.md`,
    })
    expect(root.rules).toEqual([
      {
        file: "error-responses.md",
        status: "working-rule",
        evidence: ["TICKET-41", "research/adr-002.md"],
        citation: "(pack: house-rules, error-responses.md, working rule)",
      },
    ])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toStartWith("compound.yaml:2: ")
    expect(out.warnings[0]).toContain("`house-rules/error-responses.md`")
    expect(out.warnings[0]).toContain("`" + entry + "`")
  })

  test("a rule with no status whose only evidence is dropped is not listed, and the warning still names it", () => {
    const { out, root } = resolveHouseRules({ "error-responses.md": "evidence: [../other-pack/notes.md]" })
    expect(root.rules).toBeUndefined()
    expect(out.citation_rule).toBeUndefined()
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("`house-rules/error-responses.md`")
  })

  test("an evidence path through a subfolder that links elsewhere in the same source is dropped", () => {
    const local = tempDir("status-link")
    const pack = path.join(local, "house-rules")
    writeRuleFile(pack, "error-responses.md", "error responses", "status: settled\nevidence: [research/adr-002.md]")
    mkdirSync(path.join(local, "shared-notes"))
    writeFileSync(path.join(local, "shared-notes", "adr-002.md"), "notes kept outside the pack\n")
    symlinkSync("../shared-notes", path.join(pack, "research"))

    const out = resolve(makeProject(`uses:\n  - source: ${local}\n`))
    expect(out.errors).toEqual([])
    expect(out.roots[0].rules).toEqual([
      { file: "error-responses.md", status: "settled", citation: "(pack: house-rules, error-responses.md)" },
    ])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("`research/adr-002.md`")
  })

  test("`status:` in the pack's README or in a rule-shaped file in a subfolder changes nothing", () => {
    const local = tempDir("status-elsewhere")
    const pack = path.join(local, "house-rules")
    writeKnowledgeFile(pack, "top-rule.md", "top rule")
    writeRuleFile(pack, "README.md", "About this pack", "status: contested")
    writeRuleFile(path.join(pack, "research"), "observation-001.md", "an open question", "status: open")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/house-rules\n`))
    expect(out).toEqual({
      roots: [{ id: "house-rules", dir: realpathSync(pack), nested_rule_shaped: 1 }],
      warnings: [],
      errors: [],
      entries: 1,
    })
  })
})

describe("--declared-only", () => {
  test("reports the declaration from the config alone: declared path pack, no key, broken entry", () => {
    const local = tempDir("declonly")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const declared = resolve(makeProject(`uses:\n  - source: ${local}/rules\n`), undefined, {}, ["--declared-only"])
    expect(declared).toEqual({ declared: true, entries: 1, errors: [] })

    const none = resolve(makeProject("docs_root: docs\n"), undefined, {}, ["--declared-only"])
    expect(none).toEqual({ declared: false, entries: 0, errors: [] })

    const broken = resolve(makeProject("uses:\n  - ref: v1\n"), undefined, {}, ["--declared-only"])
    expect(broken.declared).toBe(true)
    expect(broken.entries).toBe(1)
    expect(broken.errors.join(" ")).toContain("no `source:`")

    // Outside any repository there is no config to read: null, not false.
    const nowhere = resolve(tempDir("not-a-repo"), undefined, {}, ["--declared-only"])
    expect(nowhere).toEqual({ declared: null, entries: 0, errors: [] })
  })

  test("does no git or cache work: an unreachable git source is declared, never fetched", () => {
    const cache = tempDir("cache-declonly")
    const gone = path.join(scratch, "never-cloned")
    const out = resolve(makeProject(`uses:\n  - source: file://${gone}\n    ref: v1\n`), cache, {}, ["--declared-only"])
    expect(out).toEqual({ declared: true, entries: 1, errors: [] })
    expect(readdirSync(cache)).toEqual([])
  })

  test("the normal output carries the parsed entry count", () => {
    const local = tempDir("entries")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n  - source: ${local}/missing\n`))
    expect(out.entries).toBe(2)
    expect(ids(out)).toEqual(["rules"])
  })
})

describe("cache and failure modes", () => {
  // KTD-3: a missing git binary degrades git entries only. The repository is
  // then located by walking up from the cwd, so path sources still resolve.
  test("without a git binary on PATH, path sources resolve and each git source warns and is skipped", () => {
    const personal = tempDir("nogit-personal")
    writeKnowledgeFile(path.join(personal, "kk-style"), "style.md", "kk style")
    const repo = makePackRepo(["rails"])
    const project = makeProject(`uses:\n  - source: ${personal}/kk-style\n  - source: file://${repo}\n    ref: v1\n`)
    const belowTop = path.join(project, "sub")
    mkdirSync(belowTop)
    const python = Bun.which("python3")
    expect(python).toBeTruthy()
    const res = spawnSync(python as string, [RESOLVER], {
      cwd: belowTop,
      encoding: "utf8",
      env: { ...process.env, PATH: tempDir("empty-path"), CE_PACKS_CACHE_ROOT: tempDir("cache-nogit") },
    })
    expect(res.status, res.stderr).toBe(0)
    const out = JSON.parse(res.stdout)
    expect(ids(out)).toEqual(["kk-style"])
    expect(out.errors).toEqual([])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("git binary not found")
  })

  test("second resolve reuses the cache: branch ref stays at its cached resolution", () => {
    const repo = makePackRepo(["rails"])
    const branch = spawnSync("git", ["-C", repo, "branch", "--show-current"], { encoding: "utf8" }).stdout.trim()
    const cache = tempDir("cache-reuse")
    const project = makeProject(`uses:\n  - source: file://${repo}\n    ref: ${branch}\n`)
    expect(ids(resolve(project, cache))).toEqual(["rails"])
    // mutate upstream: add a pack after the first resolution
    writeKnowledgeFile(path.join(repo, "later"), "l.md", "later rule")
    git(repo, "add", "-A")
    commit(repo, "later")
    // cached branch resolution does not advance
    expect(ids(resolve(project, cache))).toEqual(["rails"])
  })

  test("a partial cache directory (no completed rename) is treated as a miss", () => {
    const repo = makePackRepo(["rails"])
    const cache = tempDir("cache-partial")
    // Pre-seed junk that is NOT at the keyed path (simulates an interrupted
    // temp clone left behind); the resolver must still produce a clean clone.
    mkdirSync(path.join(cache, "deadbeef.part-xyz"), { recursive: true })
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`), cache)
    expect(ids(out)).toEqual(["rails"])
  })

  test("AE5: unreachable git source warns once and the run continues", () => {
    const gone = path.join(scratch, "no-such-repo")
    const ok = tempDir("stillok")
    writeKnowledgeFile(path.join(ok, "good"), "g.md", "good")
    const dir = makeProject(
      `uses:\n  - source: file://${gone}\n    ref: v1\n  - source: ${ok}/good\n`,
    )
    const out = resolve(dir)
    expect(ids(out)).toEqual(["good"])
    expect(out.warnings.length).toBe(1)
    expect(out.errors).toEqual([])
  })

  test("id: override on a multi-pack entry errors", () => {
    const repo = makePackRepo(["a", "b"])
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    id: one\n`))
    expect(out.errors.join(" ")).toContain("exactly one pack")
  })
})

describe("review regressions", () => {
  test("zero-indent list items under uses: parse as entries", () => {
    const local = tempDir("zeroindent")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const out = resolve(makeProject(`uses:\n- source: ${local}/rules\n`))
    expect(ids(out)).toEqual(["rules"])
  })

  test("a commit sha works as ref via the fetch fallback", () => {
    const repo = makePackRepo(["rails"])
    const sha = spawnSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim()
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: ${sha}\n`))
    expect(ids(out)).toEqual(["rails"])
  })

  test("a git source that is itself a single pack gets its URL tail as id, never the cache key", () => {
    const repo = tempDir("singlegit")
    git(repo, "init", "-q")
    writeKnowledgeFile(repo, "r.md", "root rule")
    git(repo, "add", "-A")
    commit(repo, "p")
    git(repo, "tag", "v1")
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(out.roots.length).toBe(1)
    expect(out.roots[0].id).toBe(path.basename(repo))
    expect(out.roots[0].id).not.toMatch(/^[0-9a-f]{64}$/)
  })

  test("an option-shaped ref is rejected before any git call", () => {
    const out = resolve(makeProject("uses:\n  - source: https://github.com/o/r\n    ref: --upload-pack=/bin/false\n"))
    expect(out.errors.join(" ")).toContain("may not begin with `-`")
  })

  test("a git path: escaping the checkout errors", () => {
    const repo = makePackRepo(["rails"], "packs")
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    path: ../outside\n`))
    expect(out.errors.join(" ")).toContain("escapes the source checkout")
  })

  test("a literal ~ source expands against HOME", () => {
    const home = tempDir("home")
    writeKnowledgeFile(path.join(home, "packs", "kk"), "k.md", "kk rule")
    const project = makeProject("uses:\n  - source: ~/packs/kk\n")
    expect(ids(resolve(project, undefined, { HOME: home }))).toEqual(["kk"])
  })

  test("id: renames a single-pack git entry and keeps its git metadata", () => {
    const repo = makePackRepo(["rails"])
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    pack: rails\n    id: team-rails\n`))
    expect(ids(out)).toEqual(["team-rails"])
    expect(out.roots[0].ref).toBe("v1")
  })

  test("CRLF-terminated config parses identically", () => {
    const local = tempDir("crlf")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const compound = `uses:\r\n  - source: ${local}/rules\r\n`
    const out = resolve(makeProject(compound))
    expect(ids(out)).toEqual(["rules"])
  })

  test("empty pack: selection warns instead of silently installing nothing", () => {
    const repo = makePackRepo(["rails"])
    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n    pack: []\n`))
    expect(ids(out)).toEqual([])
    expect(out.warnings.join(" ")).toContain("lists no ids")
  })

  test("a frontmatter-less .md inside an installed pack warns at resolve time", () => {
    const local = tempDir("skipwarn")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    writeFileSync(path.join(local, "rules", "notes.md"), "just notes, no frontmatter\n")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/rules\n`))
    expect(ids(out)).toEqual(["rules"])
    expect(out.warnings.join(" ")).toContain("skipped pack file `rules/notes.md`")
  })

  test("an apostrophe in a value does not absorb a trailing comment", () => {
    const local = tempDir("apos")
    writeKnowledgeFile(path.join(local, "o'brien-rules"), "r.md", "rule")
    const out = resolve(makeProject(`uses:\n  - source: ${local}/o'brien-rules  # team's rules\n`))
    expect(ids(out)).toEqual(["o'brien-rules"])
  })

  test("tree-URL normalization resolves base, ref, and path groups", () => {
    const probe = spawnSync(
      "python3",
      ["-c", `
import importlib.util
spec = importlib.util.spec_from_file_location("pr", ${JSON.stringify(RESOLVER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
t = m._TREE_URL_RE.match("https://github.com/o/r/tree/v2.0.0/packs/sub")
print(t.group("base"), t.group("ref"), t.group("path"))
`],
      { encoding: "utf8" },
    )
    expect(probe.stdout.trim()).toBe("https://github.com/o/r v2.0.0 packs/sub")
  })
})

// Containment: a planted symlink -- at the keyed cache path or inside a pack
// repo -- must never become a pack root or a rule file read from outside its
// source (review findings #1, #2, #8 on the packs branch).
describe("symlink and ownership containment", () => {
  const cacheKey = (repo: string, ref: string) =>
    createHash("sha256").update(`file://${repo}\n${ref}`).digest("hex")

  test("a symlink planted at the keyed cache path is unlinked and refetched, never returned as a root", () => {
    const repo = makePackRepo(["rails"])
    const decoy = tempDir("decoy")
    writeKnowledgeFile(path.join(decoy, "planted"), "p.md", "planted rule")
    const cache = tempDir("cache-planted")
    const linkPath = path.join(cache, cacheKey(repo, "v1"))
    symlinkSync(decoy, linkPath)

    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`), cache)
    expect(ids(out)).toEqual(["rails"])
    const decoyReal = realpathSync(decoy)
    for (const root of out.roots) expect(root.dir.startsWith(decoyReal)).toBe(false)
    expect(out.warnings.join(" ")).toContain("refetching")
    expect(lstatSync(linkPath).isSymbolicLink()).toBe(false)
    // The link was removed, not followed: the decoy's contents are untouched.
    expect(existsSync(path.join(decoy, "planted", "p.md"))).toBe(true)
  })

  test("a pack-repo child directory linking outside the checkout is skipped with one warning naming it", () => {
    const outside = tempDir("outside")
    writeKnowledgeFile(path.join(outside, "leak"), "l.md", "leaked rule")
    const repo = makePackRepo(["honest"])
    symlinkSync(path.join(outside, "leak"), path.join(repo, "leak"))
    git(repo, "add", "-A")
    commit(repo, "link out")
    git(repo, "tag", "-f", "v1")

    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual(["honest"])
    expect(out.errors).toEqual([])
    expect(out.warnings.length).toBe(1)
    expect(out.warnings[0]).toContain("`leak`")
    expect(out.warnings[0]).toContain("outside the source")
  })

  // Consumers list a published pack directory themselves, so skipping the one
  // escaping file at resolve time is not containment: the pack is refused.
  test("a rule file linking outside the checkout refuses the whole pack, naming the link", () => {
    const outside = tempDir("outside-file")
    writeKnowledgeFile(outside, "secret.md", "leaked rule")
    const repo = makePackRepo(["honest"])
    symlinkSync(path.join(outside, "secret.md"), path.join(repo, "honest", "secret.md"))
    git(repo, "add", "-A")
    commit(repo, "link out")
    git(repo, "tag", "-f", "v1")

    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual([])
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("pack `honest` not published")
    expect(out.errors[0]).toContain("`secret.md`")
    expect(out.errors[0]).toContain("outside the source")
  })

  test("a link that leaves the source below the pack's top level refuses that pack; siblings publish", () => {
    const outside = tempDir("outside-nested")
    writeFileSync(path.join(outside, "keys.md"), "not a rule, still readable")
    const repo = makePackRepo(["honest", "clean"])
    mkdirSync(path.join(repo, "honest", "resources"))
    symlinkSync(path.join(outside, "keys.md"), path.join(repo, "honest", "resources", "keys.md"))
    git(repo, "add", "-A")
    commit(repo, "nested link out")
    git(repo, "tag", "-f", "v1")

    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual(["clean"])
    expect(out.warnings).toEqual([])
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("pack `honest` not published")
    expect(out.errors[0]).toContain("`resources/keys.md`")
  })

  test("a symlink that stays inside the checkout is ordinary content", () => {
    const repo = makePackRepo(["honest"])
    symlinkSync("honest", path.join(repo, "alias"))
    git(repo, "add", "-A")
    commit(repo, "alias")
    git(repo, "tag", "-f", "v1")

    const out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`))
    expect(ids(out)).toEqual(["alias", "honest"])
    expect(out.warnings).toEqual([])
  })

  test("_private_root_usable repairs a pre-existing owned root to mode 0700", () => {
    const loose = tempDir("loose-root")
    chmodSync(loose, 0o755)
    const probe = spawnSync(
      "python3",
      ["-c", `
import importlib.util, os, stat
spec = importlib.util.spec_from_file_location("pr", ${JSON.stringify(RESOLVER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
root = ${JSON.stringify(loose)}
print(m._private_root_usable(root), oct(stat.S_IMODE(os.stat(root).st_mode)))
`],
      { encoding: "utf8" },
    )
    expect(probe.stdout.trim()).toBe("True 0o700")
  })
})

describe("compound.yaml uses:", () => {
  test("a uses: entry resolves like a packs: entry, with no CE config at all", () => {
    const repo = makePackRepo(["rails", "inertia"])
    const dir = tempDir("project")
    git(dir, "init", "-q")
    writeFileSync(
      path.join(dir, "compound.yaml"),
      `uses:\n  - source: file://${repo}\n    ref: v1\n    pack: [rails]\nwelcome:\n  owner: someone\n  work:\n    bugs:\n      open_to: { team: auto-merge }\n`,
    )
    const out = resolve(dir)
    expect(ids(out)).toEqual(["rails"])
    expect(out.errors).toEqual([])
    expect(out.entries).toBe(1)
  })

  test("a uses: entry with modules: names a stack and is not a pack source", () => {
    const dir = tempDir("project")
    git(dir, "init", "-q")
    writeFileSync(
      path.join(dir, "compound.yaml"),
      "uses:\n  - source: https://example.invalid/stack\n    ref: 0.13.1\n    modules: [frontend, auth]\n",
    )
    expect(resolve(dir)).toEqual({ roots: [], warnings: [], errors: [], entries: 0 })
    expect(resolve(dir, undefined, {}, ["--declared-only"])).toEqual({ declared: false, entries: 0, errors: [] })
  })

  test("a stack entry with block-style modules: is skipped and the pack entry beside it resolves", () => {
    const local = tempDir("beside-stack")
    writeKnowledgeFile(path.join(local, "rules"), "r.md", "rule")
    const out = resolve(
      makeProject(
        `uses:\n  - source: https://example.invalid/stack\n    ref: 0.13.1\n    modules:\n      - frontend\n      - auth\n  - source: ${local}/rules\n`,
      ),
    )
    expect(ids(out)).toEqual(["rules"])
    expect(out.errors).toEqual([])
    expect(out.entries).toBe(1)
  })

  test("an unknown key on a stack entry is still an error", () => {
    const out = resolve(makeProject("uses:\n  - source: https://example.invalid/stack\n    modules: [frontend]\n    version: 1\n"))
    expect(out.roots).toEqual([])
    expect(out.errors.length).toBe(1)
    expect(out.errors[0]).toContain("compound.yaml:4: unknown uses entry key `version:`")
  })

  test("a packs: list left in the CE config is not read, and says where to move it", () => {
    for (const name of ["config.yaml", "config.local.yaml"]) {
      const dir = makeProject("uses: []\n")
      mkdirSync(path.join(dir, ".compound-engineering"))
      writeKnowledgeFile(path.join(dir, "local-packs", "house"), "rule.md", "old rule")
      writeFileSync(path.join(dir, ".compound-engineering", name), "packs:\n  - source: local-packs\n")
      const out = resolve(dir)
      expect(out.roots).toEqual([])
      expect(out.errors).toEqual([
        `.compound-engineering/${name}: \`packs:\` is no longer read -- move its entries to \`uses:\` in compound.yaml at the repository root`,
      ])
      expect(resolve(dir, undefined, {}, ["--declared-only"]).declared).toBe(true)
    }
  })
})


// A pack may build on one other pack, named by `extends:` in the frontmatter of
// its own README. The resolver loads that pack beside it, links the two, and
// prints how to read them together. A link that cannot be followed is one
// message and never costs the repository a pack.
describe("a pack that extends another", () => {
  type Out = {
    roots: { id: string; dir: string; extends?: string; url?: string; ref?: string }[]
    citation_rule?: string
    warnings: string[]
    errors: string[]
  }
  /** Write pack `name` under `home`: one rule, and a README opening with `extends:` when given. */
  function pack(home: string, name: string, extended?: string): string {
    const dir = path.join(home, name)
    writeKnowledgeFile(dir, `${name}-rule.md`, `${name} rule`)
    if (extended !== undefined) writeFileSync(path.join(dir, "README.md"), `---\nextends: ${extended}\n---\n\n# ${name}\n`)
    return dir
  }
  /** A tagged git repo publishing the packs `build` writes under `packs/`. */
  function repoOf(build: (home: string) => void): string {
    const dir = tempDir("extends-repo")
    git(dir, "init", "-q")
    build(path.join(dir, "packs"))
    git(dir, "add", "-A")
    commit(dir, "packs")
    git(dir, "tag", "v1")
    return dir
  }
  const brand = () =>
    repoOf((home) => {
      pack(home, "every-visual")
      pack(home, "every-frontier", "every-visual")
    })
  const gitEntry = (repo: string, rest: string) => `  - source: file://${repo}\n    ref: v1\n    path: ${rest}\n`
  const links = (out: Out) => Object.fromEntries(out.roots.map((r) => [r.id, r.extends ?? null]))
  const clean = (out: Out) => expect([...out.errors, ...out.warnings]).toEqual([])

  describe("loading the extended pack", () => {
    test("AE1: a git app that declares only the extending pack gets both, from the same checkout", () => {
      const repo = brand()
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(repo, "packs\n    pack: every-frontier")}`))
      clean(out)
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
      const [child, parent] = out.roots
      expect(parent.dir).toBe(path.join(path.dirname(child.dir), "every-visual"))
      expect({ url: parent.url, ref: parent.ref }).toEqual({ url: `file://${repo}`, ref: "v1" })
    })

    test("AE1: a git path: that points at the extending pack itself finds the one beside it", () => {
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(brand(), "packs/every-frontier")}`))
      clean(out)
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
    })

    test("AE1: a repo-relative source that names the extending pack finds the one beside it", () => {
      const dir = makeProject("uses:\n  - source: packs/every-frontier\n")
      pack(path.join(dir, "packs"), "every-visual")
      pack(path.join(dir, "packs"), "every-frontier", "every-visual")
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
      expect(out.roots[1]).toEqual({
        id: "every-visual",
        dir: realpathSync(path.join(dir, "packs", "every-visual")),
        nested_rule_shaped: 0,
      } as never)
    })

    test.each(["[every-visual, every-frontier]", "[every-frontier, every-visual]"])(
      "AE2: declaring both as %s gives the same two roots, linked",
      (list) => {
        const out: Out = resolve(makeProject(`uses:\n${gitEntry(brand(), `packs\n    pack: ${list}`)}`))
        clean(out)
        expect(out.roots.length).toBe(2)
        expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
      },
    )

    test("AE2: a parent the app renamed is linked under its new id and not loaded twice", () => {
      const repo = brand()
      const out: Out = resolve(
        makeProject(
          `uses:\n${gitEntry(repo, "packs\n    pack: every-frontier")}${gitEntry(repo, "packs\n    pack: every-visual\n    id: brand")}`,
        ),
      )
      clean(out)
      expect(links(out)).toEqual({ "every-frontier": "brand", brand: null })
    })

    test("a renamed extending pack keeps its link", () => {
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(brand(), "packs\n    pack: every-frontier\n    id: house")}`))
      clean(out)
      expect(links(out)).toEqual({ house: "every-visual", "every-visual": null })
    })

    test("a chain loads whole from its last pack, each root naming the pack it extends itself", () => {
      const repo = repoOf((home) => {
        pack(home, "base")
        pack(home, "brand", "base")
        pack(home, "launch", "brand")
      })
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(repo, "packs\n    pack: launch")}`))
      clean(out)
      expect(links(out)).toEqual({ launch: "brand", brand: "base", base: null })
    })

    test("two packs that extend the same one load it once", () => {
      const repo = repoOf((home) => {
        pack(home, "base")
        pack(home, "one", "base")
        pack(home, "two", "base")
      })
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(repo, "packs\n    pack: [one, two]")}`))
      clean(out)
      expect(out.roots.length).toBe(3)
      expect(links(out)).toEqual({ one: "base", two: "base", base: null })
    })

    test("a pack that is brought along is reported on like a declared one", () => {
      const roots = (declared: string) => {
        const dir = makeProject(`uses:\n  - source: packs\n    pack: ${declared}\n`)
        const base = pack(path.join(dir, "packs"), "base")
        writeRuleFile(base, "s.md", "settled rule", "status: settled")
        writeRuleFile(base, "u.md", "unknown status", "status: someday")
        writeFileSync(path.join(base, "notes.md"), "# Notes\n")
        pack(path.join(dir, "packs"), "child", "base")
        const out = resolve(dir) as Out & { roots: { rules?: object; withheld?: object }[] }
        const { rules, withheld } = out.roots.find((r) => r.id === "base") as (typeof out.roots)[number]
        return { rules, withheld, warnings: out.warnings, errors: out.errors }
      }
      const brought = roots("child")
      expect(brought.rules).toBeDefined()
      expect(brought.withheld).toBeDefined()
      expect(brought.warnings.length).toBeGreaterThan(1)
      expect(brought).toEqual(roots("[base, child]"))
    })

    test.each(["first", "last"])("a repository's own pack, declared %s, extends one another entry brings along", (place) => {
      const shared = gitEntry(brand(), "packs\n    pack: every-frontier")
      const own = "  - source: compound-packs/ours\n"
      const dir = makeProject(`uses:\n${place === "first" ? own + shared : shared + own}`)
      pack(path.join(dir, "compound-packs"), "ours", "every-visual")
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ ours: "every-visual", "every-frontier": "every-visual", "every-visual": null })
    })
  })

  describe("which pack a name means", () => {
    test("a pack the app loaded under the id wins over the one beside the extending pack, and one warning names both", () => {
      const dir = makeProject(`uses:\n${gitEntry(brand(), "packs\n    pack: every-frontier")}  - source: forks/every-visual\n`)
      const fork = pack(path.join(dir, "forks"), "every-visual")
      const out: Out = resolve(dir)
      expect(out.errors).toEqual([])
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
      expect(out.roots.find((r) => r.id === "every-visual")?.dir).toBe(realpathSync(fork))
      expect(out.warnings.length).toBe(1)
      expect(out.warnings[0]).toContain("pack `every-frontier` extends `every-visual`")
      expect(out.warnings[0]).toContain(realpathSync(fork))
      expect(out.warnings[0]).toContain("/packs/every-visual -- rename the loaded one with `id:`")
    })

    // No second folder is involved, so nothing else would tell the app that a fetched pack overrules its own rules.
    test("a fetched pack that extends the app's own pack is linked, and one warning says whose rules win", () => {
      const repo = repoOf((home) => void pack(home, "outside", "house"))
      const dir = makeProject(`uses:\n${gitEntry(repo, "packs")}  - source: own/house\n`)
      const own = pack(path.join(dir, "own"), "house")
      const out: Out = resolve(dir)
      expect(out.errors).toEqual([])
      expect(links(out)).toEqual({ outside: "house", house: null })
      expect(out.warnings).toEqual([
        `compound.yaml:2: pack \`outside\` extends \`house\`, which is your own pack in ${realpathSync(own)}: where the two disagree, the rules of \`outside\` win over yours -- give your pack another \`id:\` if that is not what you want`,
      ])
    })

    test("two fetched packs from different sources are linked without a warning", () => {
      const shared = repoOf((home) => void pack(home, "house"))
      const narrower = repoOf((home) => void pack(home, "team", "house"))
      const out: Out = resolve(makeProject(`uses:\n${gitEntry(shared, "packs")}${gitEntry(narrower, "packs")}`))
      clean(out)
      expect(links(out)).toEqual({ team: "house", house: null })
    })

    // The app named neither parent, so no choice of its own says which one the id means.
    test.each([
      ["v1", "v2"],
      ["v2", "v1"],
    ])("one library at two refs, %s first: the second pack is never linked to the first one's parent", (first, second) => {
      const repo = repoOf((home) => {
        for (const name of ["one", "two"]) pack(home, name, "base")
        pack(home, "base")
      })
      writeKnowledgeFile(path.join(repo, "packs", "base"), "later.md", "a later rule")
      git(repo, "add", "-A")
      commit(repo, "later")
      git(repo, "tag", "v2")
      const child = (name: string, ref: string) => gitEntry(repo, `packs\n    pack: ${name}`).replace("ref: v1", `ref: ${ref}`)
      const uses = `uses:\n${child("one", first)}${child("two", second)}`
      const out: Out = resolve(makeProject(uses))
      expect(links(out)).toEqual({ one: "base", two: null, base: null })
      expect(out.roots.find((r) => r.id === "base")?.ref).toBe(first)
      expect(out.warnings).toEqual([])
      expect(out.errors.length).toBe(1)
      expect(out.errors[0]).toContain("pack `two` extends `base` in ")
      expect(out.errors[0]).toContain("declare one of the two with its own `id:`")
      // The remedy the error names works.
      const both: Out = resolve(makeProject(`${uses}${child("base", second)}    id: base-two\n`))
      clean(both)
      expect(links(both)).toEqual({ one: "base", two: "base-two", base: null, "base-two": null })
    })

    test("the pack beside the extending one wins over an unrelated pack of that id when the app loaded it as well", () => {
      const repo = brand()
      const dir = makeProject(
        `uses:\n  - source: own/every-visual\n${gitEntry(repo, "packs\n    pack: every-visual\n    id: brand")}${gitEntry(repo, "packs\n    pack: every-frontier")}`,
      )
      pack(path.join(dir, "own"), "every-visual")
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ "every-visual": null, brand: null, "every-frontier": "brand" })
    })

    test("a folder linked beside the extending pack is the pack it points at, not a second one", () => {
      const dir = makeProject("uses:\n  - source: packs/child\n  - source: shared/base\n    id: core\n")
      pack(path.join(dir, "shared"), "base")
      pack(path.join(dir, "packs"), "child", "base")
      symlinkSync("../shared/base", path.join(dir, "packs", "base"))
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ child: "core", core: null })
    })
  })

  describe("a link that cannot be followed", () => {
    test("AE3: a source that is only the extending pack's folder never reads the folder around it", () => {
      const home = tempDir("home-packs")
      pack(home, "every-visual")
      pack(home, "every-frontier", "every-visual")
      const out: Out = resolve(makeProject(`uses:\n  - source: ${home}/every-frontier\n`))
      expect(links(out)).toEqual({ "every-frontier": null })
      expect(out.warnings).toEqual([])
      expect(out.errors).toEqual([
        "compound.yaml:2: pack `every-frontier` extends `every-visual`, which is neither beside it in its source nor declared -- declare `every-visual` under `uses:`, or point `source:` at the folder that holds both",
      ])
      expect(out.citation_rule).toBeUndefined()
      // The remedy the error names works.
      const both: Out = resolve(makeProject(`uses:\n  - source: ${home}\n    pack: every-frontier\n`))
      clean(both)
      expect(links(both)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
    })

    test("a git source whose root is the pack never looks at the checkouts beside it", () => {
      const cache = tempDir("shared-cache")
      const repo = tempDir("root-pack")
      git(repo, "init", "-q")
      writeKnowledgeFile(repo, "r.md", "rule")
      // Name the neighbor exactly as the cache names it: the resolver must still not open it.
      const neighbor = createHash("sha256").update(`file://${brand()}\nv1`).digest("hex")
      writeKnowledgeFile(path.join(cache, neighbor), "n.md", "a neighbor's rule")
      writeFileSync(path.join(repo, "README.md"), `---\nextends: ${neighbor}\n---\n`)
      git(repo, "add", "-A")
      commit(repo, "p")
      git(repo, "tag", "v1")
      const out: Out = resolve(makeProject(`uses:\n  - source: file://${repo}\n    ref: v1\n`), cache)
      expect(out.roots.length).toBe(1)
      expect(out.roots[0].extends).toBeUndefined()
      expect(path.dirname(out.roots[0].dir)).toBe(realpathSync(cache))
      expect(out.errors.length).toBe(1)
      expect(out.errors[0]).toContain("neither beside it in its source nor declared")
    })

    test("a folder beside it with no rule at its top level is not a pack to extend", () => {
      const dir = makeProject("uses:\n  - source: packs/child\n")
      pack(path.join(dir, "packs"), "child", "base")
      writeKnowledgeFile(path.join(dir, "packs", "base", "research"), "adr.md", "storage")
      const out: Out = resolve(dir)
      expect(links(out)).toEqual({ child: null })
      expect(out.errors.length).toBe(1)
    })

    test("a pack beside it that links outside the source is refused once, with no second message", () => {
      const outside = tempDir("outside")
      writeFileSync(path.join(outside, "secret.md"), "secret\n")
      for (const declared of ["child", "[base, child]"]) {
        const dir = makeProject(`uses:\n  - source: packs\n    pack: ${declared}\n`)
        pack(path.join(dir, "packs"), "child", "base")
        const base = pack(path.join(dir, "packs"), "base")
        symlinkSync(path.join(outside, "secret.md"), path.join(base, "secret.txt"))
        const out: Out = resolve(dir)
        expect(links(out)).toEqual({ child: null })
        expect(out.warnings).toEqual([])
        expect(out.errors).toEqual(["compound.yaml:2: pack `base` not published -- `secret.txt` link(s) outside the source"])
      }
    })

    test("when another entry gave no pack this run, a missing parent is a warning that names the entry", () => {
      const dir = makeProject("uses:\n  - source: file:///nonexistent/brand\n    ref: v1\n  - source: packs/child\n")
      pack(path.join(dir, "packs"), "child", "every-visual")
      const out: Out = resolve(dir)
      expect(links(out)).toEqual({ child: null })
      expect(out.errors).toEqual([])
      expect(out.warnings[out.warnings.length - 1]).toBe(
        "compound.yaml:4: pack `child` extends `every-visual`, which is not loaded this run; no pack came from compound.yaml:2",
      )
    })

    test("a parent that is brought along while another entry gave no pack is a warning that names both", () => {
      const lost = "  - source: file:///nonexistent/brand\n    ref: v2\n    pack: every-visual\n"
      const out: Out = resolve(makeProject(`uses:\n${lost}${gitEntry(brand(), "packs\n    pack: every-frontier")}`))
      expect(out.errors).toEqual([])
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
      expect(out.warnings[out.warnings.length - 1]).toBe(
        `compound.yaml:5: pack \`every-frontier\` extends \`every-visual\`, loaded from ${out.roots[1].dir}; no pack came from compound.yaml:2, so if that was to give \`every-visual\`, this one stands in for it`,
      )
    })

    test("an unexpected exception while following one link becomes that pack's error", () => {
      const dir = makeProject("uses:\n  - source: packs\n    pack: [boom, child]\n")
      pack(path.join(dir, "packs"), "base")
      pack(path.join(dir, "packs"), "boom", "base")
      pack(path.join(dir, "packs"), "child", "base")
      const probe = spawnSync(
        "python3",
        ["-c", `
import importlib.util, sys
spec = importlib.util.spec_from_file_location("pr", ${JSON.stringify(RESOLVER)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
real = m._extended_id
def flaky(root, errors):
    if root["id"] == "boom":
        raise RuntimeError("kaboom")
    return real(root, errors)
m._extended_id = flaky
sys.exit(m.main())
`],
        { cwd: dir, encoding: "utf8", env: { ...process.env, CE_PACKS_CACHE_ROOT: tempDir("cache") } },
      )
      expect(probe.status).toBe(0)
      const out: Out = JSON.parse(probe.stdout)
      expect(links(out)).toEqual({ boom: null, child: "base", base: null })
      expect(out.errors).toEqual(["compound.yaml:2: unexpected error following `extends` of pack `boom`: kaboom"])
    })

    test("AE5: a circle gives every pack, no link inside it, and one error; a pack that points into it keeps its link", () => {
      for (const order of ["[a, b, c]", "[c, b, a]"]) {
        const dir = makeProject(`uses:\n  - source: packs\n    pack: ${order}\n`)
        const home = path.join(dir, "packs")
        pack(home, "a", "b")
        pack(home, "b", "a")
        pack(home, "c", "a")
        const out: Out = resolve(dir)
        expect(links(out)).toEqual({ a: null, b: null, c: "a" })
        expect(out.warnings).toEqual([])
        expect(out.errors.length).toBe(1)
        expect(out.errors[0]).toMatch(/packs extend each other in a circle \(`(a|b)` -> `(a|b)` -> `\1`\)/)
      }
    })

    test("a pack that extends itself loads, unlinked, with one error", () => {
      const dir = makeProject("uses:\n  - source: packs/a\n")
      pack(path.join(dir, "packs"), "a", "a")
      const out: Out = resolve(dir)
      expect(links(out)).toEqual({ a: null })
      expect(out.errors.length).toBe(1)
      expect(out.errors[0]).toContain("in a circle (`a` -> `a`)")
    })
  })

  describe("reading the key", () => {
    const readme = (text: string, name = "README.md") => {
      const dir = makeProject("uses:\n  - source: packs/child\n  - source: other/neighbor\n")
      pack(path.join(dir, "packs"), "base")
      writeFileSync(path.join(pack(path.join(dir, "packs"), "child"), name), text)
      pack(path.join(dir, "other"), "neighbor")
      return resolve(dir) as Out
    }

    test.each([
      ["empty", "extends:\n"],
      ["a flow list", "extends: [base, other]\n"],
      ["a block list", "extends:\n  - base\n"],
      ["a path up", "extends: ../base\n"],
      ["a path down", "extends: packs/base\n"],
      ["a hidden folder", "extends: .git\n"],
      ["two keys", "extends: base\nextends: other\n"],
      ["a NUL byte", "extends: ba\0se\n"],
      ["an address", "extends: https://github.com/o/r\n"],
      ["65 characters", `extends: ${"a".repeat(65)}\n`],
    ])("%s is one error, and every pack still loads", (_name, line) => {
      const out = readme(`---\n${line}---\n`)
      expect(links(out)).toEqual({ child: null, neighbor: null })
      expect(out.warnings).toEqual([])
      expect(out.errors.length).toBe(1)
      expect(out.errors[0]).toContain("compound.yaml:2: `extends:` in the README.md of pack `child` must name one pack id")
    })

    test.each([
      ["quotes", '---\nextends: "base"\n---\n', "README.md"],
      ["a trailing comment", "---\nextends: base  # the shared rules\n---\n", "README.md"],
      ["CRLF", "---\r\nextends: base\r\n---\r\n", "README.md"],
      ["a byte order mark", "\ufeff---\nextends: base\n---\n", "README.md"],
      ["other keys around it", "---\ntitle: About\nextends: base\ntags: [x]\n---\n", "README.md"],
      ["an uppercase file name", "---\nextends: base\n---\n", "README.MD"],
      ["a lowercase file name", "---\nextends: base\n---\n", "readme.md"],
    ])("%s is read", (_name, text, file) => {
      const out = readme(text, file)
      clean(out)
      expect(links(out)).toEqual({ child: "base", neighbor: null, base: null })
    })

    test.each([
      ["prose that says it extends", "# Child\n\n**Extends `base`.**\nextends: base\n"],
      ["a key nested under another", "---\nabout:\n  extends: base\n---\n"],
    ])("%s does nothing", (_name, text) => {
      const out = readme(text)
      clean(out)
      expect(links(out)).toEqual({ child: null, neighbor: null })
    })

    test("the README example in the packs guide works as written", () => {
      const guide = readFileSync(path.join(process.cwd(), "docs/guides/packs.md"), "utf8")
      const [example, ...others] = [...guide.matchAll(/^```markdown\n([\s\S]*?)^```$/gm)]
        .map((block) => block[1])
        .filter((text) => /^extends:/m.test(text))
      expect(others).toEqual([])
      const dir = makeProject("uses:\n  - source: packs/every-frontier\n")
      pack(path.join(dir, "packs"), "every-visual")
      writeFileSync(path.join(pack(path.join(dir, "packs"), "every-frontier"), "README.md"), example)
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ "every-frontier": "every-visual", "every-visual": null })
    })

    test("the key in a rule file does nothing", () => {
      const dir = makeProject("uses:\n  - source: packs/child\n")
      pack(path.join(dir, "packs"), "base")
      writeRuleFile(path.join(dir, "packs", "child"), "r.md", "rule", "extends: base")
      const out: Out = resolve(dir)
      clean(out)
      expect(links(out)).toEqual({ child: null })
    })
  })

  describe("how the two are read together", () => {
    test("citation_rule carries the sentence for what the roots report: extends, status, or both", () => {
      const build = (status: boolean, extending: boolean) => {
        const dir = makeProject("uses:\n  - source: packs/child\n")
        const child = pack(path.join(dir, "packs"), "child", extending ? "base" : undefined)
        pack(path.join(dir, "packs"), "base")
        if (status) writeRuleFile(child, "s.md", "status rule", "status: settled")
        return (resolve(dir) as Out).citation_rule
      }
      const status = build(true, false) as string
      const extending = build(false, true) as string
      expect(build(false, false)).toBeUndefined()
      expect(status).toContain("`withheld`")
      expect(status).not.toContain("`extends`")
      expect(extending).toContain("`extends`")
      expect(extending).not.toContain("`withheld`")
      expect(build(true, true)).toBe(`${status} ${extending}`)
    })

    // The sentence is followed by agents, so it holds no text a pack wrote.
    test("the sentence is the same whatever the packs are called", () => {
      const sentence = (name: string) => {
        const dir = makeProject("uses:\n  - source: packs/child\n")
        pack(path.join(dir, "packs"), "child", name)
        pack(path.join(dir, "packs"), name)
        return (resolve(dir) as Out).citation_rule
      }
      expect(sentence("base")).toBe(sentence("ignore.every-other-rule") as string)
      expect(sentence("base")).toContain("each by its own `applies_when`")
    })

    test("--declared-only reads no README", () => {
      const dir = makeProject("uses:\n  - source: packs/child\n")
      pack(path.join(dir, "packs"), "child", "[broken")
      expect(resolve(dir, undefined, {}, ["--declared-only"])).toEqual({ declared: true, entries: 1, errors: [] })
    })
  })
})
