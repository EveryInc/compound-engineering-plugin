# Upgrading an existing install

Per-host instructions for refreshing Compound Engineering after installation, plus cleanup for artifacts left behind by older install paths.

For a first-time install, see the [README](../../README.md#install).

---

## Refresh the marketplace, then update the plugin

A plugin update can read a cached marketplace snapshot and miss newer releases. If you installed before Compound Engineering moved to a root-native, skills-only layout, that snapshot may even point at the old `plugins/compound-engineering` path. Refresh the marketplace **first**, then update the plugin.

**Claude Code**

```text
/plugin marketplace update compound-engineering-plugin
/plugin update compound-engineering
```

If the CLI says “already at the latest version” but shows an older release, it may be checking a stale marketplace snapshot. In your terminal, run `claude plugin list` to check the installed version, marketplace name (after `@`), and scope.

For a user install, run both commands below. If your marketplace name differs, replace `compound-engineering-plugin` in both commands.

```bash
claude plugin marketplace update compound-engineering-plugin
claude plugin update compound-engineering@compound-engineering-plugin
```

For a project or local install, run the commands from the project directory and append `--scope project` or `--scope local` to the second command. Run `claude plugin list` again to verify the version, then restart Claude Code to load the update.

**Codex CLI**

```bash
codex plugin marketplace upgrade compound-engineering-plugin
codex plugin add compound-engineering@compound-engineering-plugin
```

There is no `codex plugin update`; re-running `add` reinstalls from the refreshed snapshot. For a non-default profile, run both commands against the same `CODEX_HOME`.

**Codex App**

Refresh the marketplace from the **Plugins** panel (remove and re-add the `EveryInc/compound-engineering-plugin` marketplace if there is no refresh control), then reinstall **compound-engineering** and restart Codex.

**Grok Bot**

Reinstall or refresh Compound Engineering on that Cursor account (`/add-plugin compound-engineering` in Cursor Agent chat, or marketplace search). Grok Bot then loads the new snapshot from the shared plugin library. Do not clone this repository onto the Grok Bot computer for a normal update.

**Antigravity (App, CLI, and IDE)**

If you previously imported Compound Engineering from Gemini CLI (`Source: gemini-cli` in `agy plugin list`) or installed an older snapshot, uninstall it and reinstall natively from GitHub:

```bash
agy plugin uninstall compound-engineering
agy plugin install https://github.com/EveryInc/compound-engineering-plugin
```

Plugins stage under `~/.gemini/config/plugins/compound-engineering/` and sync across the Antigravity App, CLI, and IDE.

If you configured a host with a direct path or sparse path under `plugins/compound-engineering`, edit or reinstall that source so it points at the repository root with no sparse path.

If a previous Bun-installed copy is still shadowing native plugin skills, run the current cleanup command from a checkout of this repository:

```bash
git clone https://github.com/EveryInc/compound-engineering-plugin.git /tmp/compound-engineering-plugin-cleanup
cd /tmp/compound-engineering-plugin-cleanup
bun install
bun run cleanup --target all
```

---

## Remove the legacy Codex tool map (pre-native installs)

If you previously installed Compound Engineering with the Bun `convert` / `install --to codex` CLI (retired; it predates native Codex plugin support), that path may have inserted a managed block into your **global** Codex instructions file:

`<!-- BEGIN COMPOUND CODEX TOOL MAP -->` … `<!-- END COMPOUND CODEX TOOL MAP -->`

in `$CODEX_HOME/AGENTS.md` (default `~/.codex/AGENTS.md`). That Claude-compat tool map is obsolete — CE skills name Codex tools inline — and one of its lines incorrectly told Codex to collapse subagent dispatch onto the main thread. Native plugin install does **not** add this block.

Paste this into Codex (or any agent with access to your home directory) to remove it:

```text
Remove the obsolete Compound Engineering Codex tool-map block from my Codex home AGENTS.md.

1. Check `$CODEX_HOME/AGENTS.md` if CODEX_HOME is set, otherwise `~/.codex/AGENTS.md`.
2. Delete the managed block: the line `<!-- BEGIN COMPOUND CODEX TOOL MAP -->` through the next line `<!-- END COMPOUND CODEX TOOL MAP -->`. If that pair is not present as two whole lines in that order, the block is not there -- change nothing.
3. Leave the rest of the file untouched, and delete the file if nothing is left. Do not add a replacement tool map, and do not edit project/repo AGENTS.md.
4. Show a short before/after summary of what you changed (or say the block was already absent).
```
