# Recover evidence that compaction removed

Compaction replaces earlier turns with a summary. The summary can keep that an attempt failed and drop why. The host's session file on disk normally still holds the full record, so get the missing results and reasons from it.

**Run this command to extract the session's messages.** A keyword search you write yourself over the raw file misses messages, because each line is nested JSON.

Set `SESSION_ID` to this session's ID. Read it from the variable of the host you are running in, such as `CODEX_THREAD_ID` in Codex or `CLAUDE_CODE_SESSION_ID` in Claude Code. The other host's variable can also be set, because a host launched from another one inherits it. If your host exposes no ID, search the session files for a distinctive phrase from a user message you can still see, and use the ID in the name of the file that contains it.

```bash
SKILL_DIR="<absolute path of the directory containing the SKILL.md you just read>";
SESSION_ID="<this session's ID>"; [ -n "$SESSION_ID" ] || { echo "SESSION_ID is empty" >&2; exit 1; };
PY="$(for c in python3 python py; do command -v "$c" >/dev/null 2>&1 && "$c" -c '' >/dev/null 2>&1 && { echo "$c"; break; }; done)"; [ -n "$PY" ] || { echo "no working Python 3 interpreter on PATH" >&2; exit 1; };
REPO_ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd);
FILE="$(bash "$SKILL_DIR/scripts/session-history/discover-sessions.sh" "$(basename "$REPO_ROOT")" 7 --cwd "$REPO_ROOT" | grep -- "${SESSION_ID}[^/]*\$" | head -n 1)"; [ -n "$FILE" ] || { echo "no session file for $SESSION_ID" >&2; exit 1; };
OUT="$(mktemp "${TMPDIR:-/tmp}/ce-compound-session-XXXXXX")";
if command -v cygpath >/dev/null 2>&1; then FILE="$(cygpath -m "$FILE")"; OUT="$(cygpath -m "$OUT")"; fi;
"$PY" "$SKILL_DIR/scripts/session-history/extract-skeleton.py" --output "$OUT" < "$FILE" && echo "session: $FILE" && echo "extract: $OUT"
```

Find each attempt in the extract and read the messages that follow it. The extract omits tool output and cuts each message at 800 characters. On Pi and oh-my-pi it also leaves out what came before the last compaction. When the result or reason is not in the extract, look for it in the session file before you conclude it is missing. Print only short excerpts, because the file's lines can be very long. Never copy a credential out of either file.

**A result or reason you did not find is unknown.** That includes when the command fails. Continue the capture, and write "reason not recovered" in the place where the reason would go. Do not fill that place with how such an approach usually fails. A later reader would take it as what happened here.
