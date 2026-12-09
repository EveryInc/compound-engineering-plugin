# MiniMax Code (`mcode`) Spec (Plugins and Skills)

Last verified: 2026-12-09, empirically against the published `@minimax-ai/code` 0.8.4 CLI on Linux with an isolated `HOME`, plus the public source and docs of [MiniMax-AI/minimax-code](https://github.com/MiniMax-AI/minimax-code).

## Primary sources

```text
https://github.com/MiniMax-AI/minimax-code/blob/main/docs/examples.md#4-manage-plugins
https://github.com/MiniMax-AI/minimax-code/blob/main/docs/plugins/package-format-v1.md
```

## How MiniMax Code finds local plugins

MiniMax Code scans the direct child directories of `<data dir>/plugins/`. The data dir is `~/.minimax` by default, `~/.minimax-<profile>` for a named profile, or `MINIMAX_DATA_DIR` / `MAVIS_DATA_DIR` when set. A discovered local package counts as installed and is listed as `<name>@local`.

For each child directory, the runtime picks a manifest in this order:

| Manifest | Reader |
| --- | --- |
| root `plugin.json` | Agent Plugins 1.0.0 reader, used only when the manifest declares the Agent Plugins `$schema` |
| `.minimax-plugin/plugin.json` | Native MiniMax Plugin V1 |
| `.claude-plugin/plugin.json` | Claude-compatible reader |
| `.codex-plugin/plugin.json` | Codex-compatible reader |

CE's root `plugin.json` deliberately omits the Agent Plugins `$schema` (see [`agent-plugins.md`](agent-plugins.md)), so MiniMax Code falls through to `.claude-plugin/plugin.json`. The Claude-compatible reader loads every `skills/<name>/SKILL.md` under the package root. CE therefore needs no `.minimax-plugin/` manifest, and none is added.

The public CLI does not import plugins from a GitHub URL or register third-party marketplaces. `mcode plugin marketplace add` exists in 0.8.4, but it reports "Plugin marketplaces are not available in this build." The supported third-party path is the local plugins directory.

## Package limits that affect CE

The runtime rejects a local package when:

- any entry is a symlink (`SYMLINK_NOT_ALLOWED`);
- the package has more than 1,024 files, or more than 64 MiB in total.

A full CE checkout trips both rules: it has five symlinks (`CLAUDE.md`, `.claude/skills`, and three under `.agy/`) and about 2,300 files, mostly under `tests/`. Copying the checkout without `.git/`, `tests/`, and `site/`, then deleting the symlinks, leaves about 960 files, and MiniMax Code loads it with all 39 skills. Dereferencing the symlinks instead of deleting them duplicates the linked trees and pushes the copy back over the file limit.

## Install

```bash
git clone --depth 1 https://github.com/EveryInc/compound-engineering-plugin
mkdir -p ~/.minimax/plugins/compound-engineering
tar -C compound-engineering-plugin -c --exclude=./.git --exclude=./tests --exclude=./site -f - . \
  | tar -x -C ~/.minimax/plugins/compound-engineering
find ~/.minimax/plugins/compound-engineering -type l -delete
```

## Verification

- `mcode plugin list --marketplace local` shows `[*] compound-engineering@local enabled`, and `--json` reports `"skillCount": 39`.
- The `/plugins` panel lists `compound-engineering@local` as enabled.
- Typing `/compound-engineering:` in the prompt lists 39 skills named `/compound-engineering:<skill>`. After `mcode plugin disable compound-engineering@local` and a restart, the same prefix lists none.

A running TUI kept showing the skills after the plugin directory was moved away until `/plugins` was refreshed with `Ctrl+R`. Refresh the panel or start a new session after installing or removing the plugin.
