import { describe, expect, test } from "bun:test"
import { SUPPORTED_MODELS, TIERS, parseHostModels, requestedModels } from "./models"

describe("requested models", () => {
  test("a model pin names its host, and a pin that cannot be read is refused", () => {
    expect(parseHostModels(undefined)).toEqual({})
    expect(parseHostModels("claude=a-1, codex=b-2")).toEqual({ claude: "a-1", codex: "b-2" })
    expect(() => parseHostModels("a-1")).toThrow(/unknown host a-1/)
    expect(() => parseHostModels("gemini=a-1")).toThrow(/unknown host gemini/)
    expect(() => parseHostModels("claude=")).toThrow(/claude needs a model id/)
    expect(() => parseHostModels("claude=a,claude=b")).toThrow(/pinned twice/)
  })

  test("a tier pins each run host that has a row, and is refused beside an explicit pin", () => {
    for (const tier of TIERS) {
      expect(requestedModels(tier, undefined, ["claude", "grok"])).toEqual({ claude: SUPPORTED_MODELS.claude![tier] })
    }
    expect(requestedModels(undefined, "codex=x", ["codex"])).toEqual({ codex: "x" })
    expect(() => requestedModels("floor", "codex=x", ["codex"])).toThrow(/pass one/)
    expect(() => requestedModels("weakest", undefined, ["codex"])).toThrow(/want frontier or floor/)
  })
})
