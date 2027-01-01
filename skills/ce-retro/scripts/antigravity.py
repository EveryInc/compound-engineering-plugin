#!/usr/bin/env python3
"""Find and condense Antigravity conversations for ce-retro.

An Antigravity store is <gemini dir>/<app data dir>/, by default
~/.gemini/antigravity-cli/. A host app that runs Antigravity may pass its own
--gemini-dir and --app-data-dir. A store holds:
  conversation_summaries.db   one row per conversation: workspace_uris,
                              step_count, last_modified_time, parent_conversation_id
  brain/<id>/.system_generated/logs/transcript_full.jsonl
                              one JSON step per line: type, status, content,
                              tool_calls, error. A failed shell command is
                              not an error step: its result's content says
                              "Command exited with code N."

  sessions --days N --root DIR [--root DIR]... STORE [STORE]...
      One JSON row per conversation whose workspace is a root or inside one,
      in the shape of extract-metadata.py rows, then a _meta line.
  skeleton --output PATH < transcript_full.jsonl
  errors   --output PATH < transcript_full.jsonl
      Condensed text to PATH; stdout gets one _meta JSON line.
"""
import argparse
import io
import json
import os
import re
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse
from urllib.request import url2pathname

TRANSCRIPTS = ("transcript_full.jsonl", "transcript.jsonl")
EXIT = re.compile(r"Command exited with code (\d+)")
STAMP = re.compile(r"^(Created|Completed) At:")
USER_CAP, TEXT_CAP, ARG_CAP, ERROR_CAP = 1500, 300, 120, 200


def workspace_paths(raw):
    try:
        uris = json.loads(raw or "[]")
    except json.JSONDecodeError:
        return []
    out = []
    for uri in uris if isinstance(uris, list) else []:
        if isinstance(uri, str):
            out.append(os.path.normpath(file_uri_path(uri) if uri.startswith("file://") else uri))
    return out


def file_uri_path(uri):
    parsed = urlparse(uri)
    if os.name != "nt":
        return unquote(parsed.path)
    # url2pathname turns /C:/x into C:\x and //server/share into a UNC path.
    host = parsed.netloc if parsed.netloc not in ("", "localhost") else ""
    return url2pathname(f"//{host}{parsed.path}" if host else parsed.path)


def inside(path, roots):
    return any(path == r or path.startswith(r.rstrip(os.sep) + os.sep) for r in roots)


def parse_time(value):
    try:
        t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def cmd_sessions(args):
    roots = [os.path.normpath(os.path.realpath(r)) for r in args.root]
    since = datetime.now(timezone.utc) - timedelta(days=args.days)
    meta = {"_meta": True, "stores": 0, "conversations": 0, "warnings": []}
    for store in args.store:
        db = os.path.join(store, "conversation_summaries.db")
        if not os.path.isfile(db):
            meta["warnings"].append(f"{store}: no conversation_summaries.db")
            continue
        try:
            con = sqlite3.connect(f"{Path(db).resolve().as_uri()}?mode=ro", uri=True)
            con.row_factory = sqlite3.Row
            cursor = con.execute("select * from conversation_summaries")
            columns = {c[0] for c in cursor.description}
            rows = cursor.fetchall()
            con.close()
        except sqlite3.Error as e:
            meta["warnings"].append(f"{store}: summaries unreadable ({e}); read the store directly")
            continue
        if not {"workspace_uris", "conversation_id"} <= columns:
            meta["warnings"].append(f"{store}: summaries lack workspace_uris; read the store directly")
            continue
        meta["stores"] += 1
        for row in map(dict, rows):
            meta["conversations"] += 1
            last = parse_time(row.get("last_modified_time"))
            paths = [p for p in workspace_paths(row["workspace_uris"]) if inside(os.path.realpath(p), roots)]
            if not paths or (last and last < since):
                continue
            cid = row["conversation_id"]
            if not isinstance(cid, str) or cid in ("", ".", "..") or "/" in cid or "\\" in cid:
                meta["warnings"].append(f"{store}: skipped a conversation id that is not a plain name: {cid!r}")
                continue
            logs = os.path.join(store, "brain", cid, ".system_generated", "logs")
            file = next((os.path.join(logs, n) for n in TRANSCRIPTS if os.path.isfile(os.path.join(logs, n))), None)
            if not last:
                if not file:
                    meta["warnings"].append(f"{store}: skipped conversation {cid}: no readable date and no transcript file")
                    continue
                last = datetime.fromtimestamp(os.path.getmtime(file), timezone.utc)
                if last < since:
                    continue
            out = {"platform": "antigravity", "session": cid, "cwd": paths[0], "store": store,
                   "steps": row.get("step_count"), "title": row.get("title") or None, "last_ts": last.isoformat()}
            if file:
                out["file"], out["size"] = file, os.path.getsize(file)
            else:
                meta["warnings"].append(f"{store}: conversation {cid} has no transcript file; read its conversations/{cid}.db directly")
            if row.get("parent_conversation_id"):
                out["parent_session"] = row["parent_conversation_id"]
            print(json.dumps({k: v for k, v in out.items() if v is not None}))
    print(json.dumps(meta))


def first_line(text):
    return next((line for line in str(text).splitlines() if line.strip() and not STAMP.match(line)), "")


def failure(step):
    if step.get("error") or step.get("status") in ("ERROR", "INVALID"):
        return first_line(step.get("error") or step.get("content") or "")
    if step.get("type") != "GENERIC":
        return None
    m = EXIT.search(step.get("content") or "")
    if m and m.group(1) != "0":
        return f"exit {m.group(1)}: {first_line(step['content'][m.end():].partition('Command output:')[2])}"
    return None


def clip(text, cap):
    text = " ".join(str(text).split())
    return text if len(text) <= cap else text[:cap] + " ..."


def user_text(content):
    m = re.search(r"<USER_REQUEST>(.*?)</USER_REQUEST>", content or "", re.S)
    text = (m.group(1) if m else content or "").strip()
    if len(text) <= USER_CAP:
        return text
    return text[: USER_CAP // 3] + "\n  [...]\n" + text[-(USER_CAP * 2 // 3):]


def arg_summary(args):
    if not isinstance(args, dict):
        return clip(args, ARG_CAP) if args else ""
    for key in ("CommandLine", "Path", "toolSummary"):
        if isinstance(args.get(key), str):
            return clip(args[key], ARG_CAP)
    first = next((v for v in args.values() if isinstance(v, str)), "")
    return clip(first, ARG_CAP)


def read_steps(stats):
    for line in io.TextIOWrapper(sys.stdin.buffer, encoding="utf-8", errors="replace"):
        stats["lines"] += 1
        try:
            step = json.loads(line)
        except json.JSONDecodeError:
            stats["parse_errors"] += 1
            continue
        if isinstance(step, dict):
            yield step


def skeleton(stats, write):
    tools = []

    def flush():
        i = 0
        while i < len(tools):
            name, j = tools[i][0], i
            while j < len(tools) and tools[j][0] == name:
                j += 1
            shown = [a for _, a in tools[i:j] if a][:5]
            more = f" (+{j - i - len(shown)})" if j - i > len(shown) else ""
            count = f"{j - i}x " if j - i > 1 else ""
            write(f"[tools] {count}{name}" + (": " + " | ".join(shown) if shown else "") + more)
            i = j
        tools.clear()

    for step in read_steps(stats):
        kind = step.get("type")
        if kind == "USER_INPUT":
            flush()
            stats["user"] += 1
            write(f"\n[user step {step.get('step_index')} {step.get('created_at', '')}]\n{user_text(step.get('content'))}")
        for call in step.get("tool_calls") or []:
            if isinstance(call, dict):
                stats["tool"] += 1
                tools.append((call.get("name", "?"), arg_summary(call.get("args"))))
        if kind == "PLANNER_RESPONSE" and step.get("content"):
            flush()
            stats["assistant"] += 1
            write(f"[assistant] {clip(step['content'], TEXT_CAP)}")
        failed = failure(step)
        if failed is not None:
            flush()
            write(f"[failed step {step.get('step_index')}] {clip(failed, ERROR_CAP)}")
    flush()
    if stats["lines"] >= 200 and (stats["tool"] == 0 or stats["user"] == 0):
        stats["warning"] = "no tool calls or user turns recognized in a long session; the format may have changed, so read the raw file"


def errors(stats, write):
    for step in read_steps(stats):
        failed = failure(step)
        if failed is not None:
            stats["errors_found"] += 1
            write(f"[step {step.get('step_index')} {step.get('created_at', '')}] {clip(failed, ERROR_CAP)}")


def cmd_extract(args):
    stats = {"lines": 0, "parse_errors": 0, **dict.fromkeys(args.counters, 0)}
    with open(args.output, "w", encoding="utf-8") as f:
        args.extract(stats, lambda s: f.write(s + "\n"))
    print(json.dumps({"_meta": True, "wrote": args.output, "bytes": os.path.getsize(args.output), **stats}))


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("sessions")
    s.add_argument("--days", type=int, required=True)
    s.add_argument("--root", action="append", required=True)
    s.add_argument("store", nargs="+")
    s.set_defaults(func=cmd_sessions)
    for name, extract, counters in (("skeleton", skeleton, ("user", "assistant", "tool")), ("errors", errors, ("errors_found",))):
        e = sub.add_parser(name)
        e.add_argument("--output", required=True)
        e.set_defaults(func=cmd_extract, extract=extract, counters=counters)
    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
