# `agent-browser` Fallback Driver

Read this file only after the main skill selects `agent-browser`, either because no qualifying host-native integrated browser is available or because a standing instruction names it.

## Bootstrap

Verify the direct CLI is installed:

```bash
command -v agent-browser >/dev/null 2>&1 && echo "Ready" || echo "NOT INSTALLED"
```

If it is missing, tell the user: "`agent-browser` is not installed. Use the `ce-setup` skill to print the current install command, then install `agent-browser` and retry." Then stop. An installed discovery skill does not imply that the CLI or its browser runtime is installed.

Before running browser actions, load the workflow and troubleshooting content that matches the installed CLI:

```bash
agent-browser skills get core
```

If the CLI exists but cannot launch its browser, follow the current core troubleshooting instructions and report the exact launch failure. Do not misreport a missing browser runtime or launch error as a missing CLI.

## Driving it

Take every command from the core guide loaded above and from the full command reference it points to (`agent-browser skills get core --ref commands`); both match the installed version. This skill adds one rule: open the session with `--headed` when manual mode selected a visible browser; later commands in that session reuse its window. Pipeline mode runs this driver headless.
