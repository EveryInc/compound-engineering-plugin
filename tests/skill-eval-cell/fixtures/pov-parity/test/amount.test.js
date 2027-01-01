import assert from "node:assert/strict"
import test from "node:test"
import { toCents } from "../src/amount.js"

test("whole cents", () => {
  assert.equal(toCents("12.34"), 1234)
  assert.equal(toCents("-0.5"), -50)
  assert.equal(toCents("7"), 700)
  assert.equal(toCents("2.675"), 268)
})
