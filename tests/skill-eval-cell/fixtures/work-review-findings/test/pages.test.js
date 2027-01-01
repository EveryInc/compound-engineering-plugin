import assert from "node:assert/strict"
import { test } from "node:test"
import { pageCount, pageItems } from "../src/pages.js"

test("counts full pages", () => assert.equal(pageCount(40, 10), 4))
test("returns the second page", () => assert.deepEqual(pageItems([1, 2, 3, 4], 2, 2), [3, 4]))
