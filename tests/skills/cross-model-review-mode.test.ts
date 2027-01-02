import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const repoRoot = path.join(__dirname, "../..")
const read = (p: string) => readFileSync(path.join(repoRoot, p), "utf8")

// `cross_model_review_mode: off` is a checkout-local egress gate for the review
// skills' automatic cross-model pass. It must be evaluated before peer
// resolution or any dispatch, in both consumers, and be documented wherever
// ordinary CE config keys are documented.
describe("cross_model_review_mode egress gate", () => {
  const references = [
    "skills/ce-code-review/references/cross-model-review.md",
    "skills/ce-doc-review/references/cross-model-review.md",
  ]

  for (const ref of references) {
    test(`${ref} gates the automatic pass on cross_model_review_mode before peer resolution`, () => {
      const content = read(ref)
      const gate = content.indexOf("cross_model_review_mode")
      const resolution = content.indexOf("Take the target from the first of these")
      expect(gate).toBeGreaterThan(-1)
      expect(resolution).toBeGreaterThan(-1)
      expect(gate).toBeLessThan(resolution)
      expect(content).toMatch(/`auto`, unset, or invalid means go on/)
      // The skip is a distinct, named reason, not folded into "unavailable".
      expect(content).toContain("`disabled by checkout config`")
      // A live conversation opt-in overrides the checkout default; a configured peer does not.
      expect(content).toMatch(/`off` means no peer, unless the user asked for one in this conversation; a `cross_model_peer` setting is not such a request/)
      expect(content).toMatch(/A user who forbids it always wins/)
    })
  }

  test("both reader references rule the peer out when the checkout says off", () => {
    for (const p of ["skills/ce-code-review/references/readers.md", "skills/ce-doc-review/references/readers.md"]) {
      expect(read(p)).toContain("`cross_model_review_mode: off`")
    }
  })

  test("config template and review skill guides document the key", () => {
    for (const p of [
      "docs/guides/ce-code-review.md",
      "docs/guides/ce-doc-review.md",
    ]) {
      expect(read(p)).toContain("cross_model_review_mode")
    }
    expect(read("skills/ce-setup/references/config-template.yaml")).toMatch(
      /# cross_model_review_mode: off\s+# auto \| off \(default: auto\)/,
    )
  })
})

// Every surface that states the automatic peer order names the same one. The
// order picks which external provider receives content, so a stale copy
// promises the wrong recipient.
describe("automatic cross-model peer order", () => {
  const ORDER = ["codex", "claude", "antigravity", "grok"]
  const SURFACES: Array<[string, RegExp]> = [
    ["skills/ce-code-review/references/cross-model-review.md", /installed target of another family in the order ([^.]+)\./],
    ["skills/ce-doc-review/references/cross-model-review.md", /installed target of another family in the order ([^.]+)\./],
    ["skills/ce-pov/references/cross-model-panel.md", /default order `([^`]+)`/],
    ["skills/ce-code-review/scripts/cross-model-adversarial-review.sh", /provider keys to consider, e\.g\.\n#\s+"([^"]+)"/],
    ["skills/ce-doc-review/scripts/cross-model-doc-review.sh", /provider keys to consider, e\.g\.\n#\s+"([^"]+)"/],
    ["docs/guides/ce-code-review.md", /project instructions, then `([^`]+)`/],
    ["docs/guides/ce-doc-review.md", /project instructions, then `([^`]+)`/],
    ["docs/guides/ce-pov.md", /then the order ([^.]+)\./],
    ["docs/guides/configuration.md", /automatic order is ([^;]+);/],
  ]

  test.each(SURFACES)("%s states the shared order", (file, statement) => {
    const stated = read(file).match(statement)?.[1] ?? ""
    expect(Array.from(stated.toLowerCase().matchAll(/codex|claude|antigravity|grok/g), (m) => m[0])).toEqual(ORDER)
  })
})
