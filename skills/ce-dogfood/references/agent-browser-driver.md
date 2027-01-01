# `agent-browser` Driver

Read this file only after the run has selected `agent-browser`. That happens when the host has no built-in browser that can cover this run's matrix.

## Bootstrap

Verify the direct CLI is installed. Use the direct binary, never `npx agent-browser`.

```bash
command -v agent-browser >/dev/null 2>&1 && echo "Ready" || echo "NOT INSTALLED"
```

If it is missing, stop as the skill's Prerequisites section says. Otherwise load the workflow and troubleshooting guide that matches the installed CLI before the first browser action:

```bash
agent-browser skills get core
```

If the CLI exists but cannot launch its browser, follow that guide's troubleshooting and report the exact launch failure. Do not report a launch error as a missing CLI.

## How this skill uses it

Take every command from that guide and from the full command reference it points to (`agent-browser skills get core --ref commands`); both match the installed version. The reference covers what a matrix can need beyond the basics: page errors, the console log, a phone-width viewport, and a failed request. This skill adds three rules:

- **Visible by default.** Open each session with `--headed` so the user can watch the run, unless the machine has no display to show it on. Later commands in that session reuse its window and do not need the flag.
- **One session per test user.** Give each test user its own `--session <name>` so logins never leak between users.
- **One screenshot directory per run**, in OS temp. Create it once and pass the path it prints to every screenshot: a shell variable does not survive into the next shell call.

Once, at the start of the run:

```bash
SHOTS="$(mktemp -d "${TMPDIR:-/tmp}/ce-dogfood-XXXXXX")";
if command -v cygpath >/dev/null 2>&1; then SHOTS="$(cygpath -m "$SHOTS")"; fi;
echo "$SHOTS"
```

Then, with the directory that printed:

```bash
agent-browser --headed --session <name> open "http://localhost:<port>/<route>";
agent-browser --session <name> screenshot "<printed directory>/<scenario>-<step>.png"
```
