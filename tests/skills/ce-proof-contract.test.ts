import { readFileSync } from "fs"
import path from "path"
import { describe, expect, test } from "bun:test"

function readRepoFile(relativePath: string): string {
  return readFileSync(path.join(process.cwd(), relativePath), "utf8")
}

const skill = readRepoFile("skills/ce-proof/SKILL.md")

describe("ce-proof v3 + owner lifecycle contract", () => {
  test("skill teaches Proof v3 read/edit surfaces", () => {
    expect(skill).toContain("/api/agent/")
    expect(skill).toContain("v3/document")
    expect(skill).toContain("v3/edit")
    expect(skill).toContain("share/markdown")
  })

  test("create workflow names accessToken and tokenUrl", () => {
    expect(skill).toContain("accessToken")
    expect(skill).toContain("tokenUrl")
  })

  test("skill documents the document lifecycle endpoint", () => {
    expect(skill).toContain("/api/documents/")
  })
})
