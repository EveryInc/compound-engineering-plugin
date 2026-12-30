#!/usr/bin/env node
import { parseArgs } from "node:util"
import { push } from "./push.js"

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { region: { type: "string", default: "eu-west-1" } },
})
const [command, dir] = positionals
if (command !== "push" || !dir) {
  console.error("usage: shipline push <dir> [--region <name>]")
  process.exit(2)
}
await push(dir, { region: values.region })
