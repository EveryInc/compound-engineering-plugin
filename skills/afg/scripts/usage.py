"""Tokens that sessions on this machine spent in some folders since a moment.

Read from the transcripts Claude Code keeps. Any other host is not measured, and
None says so: an unknown is never zero.
"""
import glob
import json
import os
from datetime import datetime, timezone


def parsed(t):
    return datetime.fromisoformat(t.replace("Z", "+00:00"))


def spent(folders, since, until=None):
    """Input, cache writes and output; what a cache gives back costs a tenth and is counted so. None when nothing is recorded."""
    root = os.environ.get("AFG_USAGE_DIR") or os.path.expanduser("~/.claude/projects")
    start, end = parsed(since), parsed(until) if until else None
    homes = [os.path.realpath(f) for f in folders if f]
    seen, total = {}, None
    for path in glob.glob(os.path.join(glob.escape(root), "**", "*.jsonl"), recursive=True):
        try:
            if datetime.fromtimestamp(os.path.getmtime(path), timezone.utc) < start:
                continue
            with open(path, encoding="utf-8", errors="replace") as f:
                for line in f:
                    if '"usage"' not in line:
                        continue
                    try:
                        r = json.loads(line)
                        u, at = r["message"]["usage"], parsed(r["timestamp"])
                        here = os.path.realpath(r["cwd"])
                        n = u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("output_tokens", 0) + u.get("cache_read_input_tokens", 0) // 10
                        key = r["message"].get("id") or (path, r["timestamp"])
                    except (ValueError, KeyError, TypeError, AttributeError):
                        continue
                    if at >= start and (end is None or at < end) and any(here == h or here.startswith(h + os.sep) for h in homes):
                        # A streamed message is written several times; the last is whole.
                        seen[key] = max(n, seen.get(key, 0))
                        total = 0
        except OSError:
            continue
    return None if total is None else sum(seen.values())
