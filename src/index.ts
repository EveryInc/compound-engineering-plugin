#!/usr/bin/env bun
import { defineCommand, runMain } from "citty"
import packageJson from "../package.json"
import cleanup from "./commands/cleanup"

const main = defineCommand({
  meta: {
    name: "compound-plugin",
    version: packageJson.version,
    description: "Back up stale compound-engineering artifacts left by retired install paths",
  },
  subCommands: {
    cleanup: () => cleanup,
  },
})

runMain(main)
