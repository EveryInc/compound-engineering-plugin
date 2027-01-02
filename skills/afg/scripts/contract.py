#!/usr/bin/env python3
"""The welcome: block of compound.yaml: what work a repository welcomes, from whom, and what happens when it passes.

  contract.py check [--file F]       is this contract sound, and what does it say
  contract.py write --from F         put a draft's welcome: block into compound.yaml, and change nothing else in it
  contract.py who                    may this account contribute here, and to what
  contract.py table [--file F]       the README table, so it never says something else
  contract.py widens --map F --base REF [--head REF]
                                     may a run land this change to a map, or is it the owner's (exit 1)
  contract.py badge --out F.svg      the "agents welcome" badge
  contract.py promises [--out D]     the share of promises kept, counted from GitHub
  contract.py receipts --file F      is every quote behind a drafted term in the source it cites
                [--contract C]       and does every kind and must name of that draft have one
                [--public [OUT]]     write the copy that is safe to share: private quotes as pointers

Read from the default branch, never from a change it judges. It can only make a
landing stricter: what it calls auto-merge still needs everything else a landing needs.
Every command prints one JSON object, except `table`. Exit 1: not sound, or not open here.
"""
import argparse
import base64
import bisect
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone

PATH = "compound.yaml"
# The block of PATH that holds the terms. Every other block is another tool's, and this never parses one.
BLOCK = "welcome"
# Where the terms used to live. It is not read, and one that was meant as a contract is never passed over in silence.
OLD = "contract.yaml"
MOVED = f"{OLD} is no longer read: move its keys under {BLOCK}: in {PATH}, then delete {OLD}"
# The receipts file that is safe to share: named for the block, since PATH also holds what other tools own.
RECEIPTS = BLOCK + ".receipts.json"
STATUSES = ("settled", "working-rule", "contested")
MAX = 64 * 1024
# A kind's motion, where its name says it. Any other kind states its own.
MOTION = {"main-branch": "main-red", "bugs": "bugs", "security": "security", "backlog": "backlog", "dependencies": "stack",
          "speed": "climb", "performance": "climb", "cost": "climb", "refactoring": "climb", "tests": "climb", "docs": "climb",
          "skills": "climb", "evals": "climb", "harness": "climb", "learnings": "climb",
          "polish": "create", "design": "create", "features": "create"}
MOTIONS = {"main-red", "bugs", "security", "backlog", "stack", "climb", "create"}
AUDIENCES = ("team", "named", "anyone")
HUMAN = re.compile(r"human(?: looks)?, (\d{1,3}) days?")
LOGIN = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?")
TITLE = re.compile(r"\s*\[([a-z0-9-]+)\]", re.I)
# A line of a pull request's body that is a kind and nothing else, with or without the title's brackets.
NAMED = re.compile(r"\s*(?:\[([a-z0-9-]+)\]|([a-z0-9-]+))\s*", re.I)
PROMISE_DAYS, PROMISE_MIN = 90, 10


class Unsound(ValueError):
    pass


# --- the part of YAML a contract uses ------------------------------------------

def _comment(line):
    quote = ""
    for i, ch in enumerate(line):
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "'\"" and (i == 0 or line[i - 1] in " \t[{,:"):
            quote = ch
        elif ch == "#" and (i == 0 or line[i - 1] in " \t"):
            return line[:i].rstrip()
    return line.rstrip()


def _split(text):
    parts, buf, quote, deep = [], "", "", 0
    for ch in text:
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "'\"" and (not buf.strip() or buf.rstrip().endswith(":")):
            quote = ch
        elif ch in "[{":
            deep += 1
        elif ch in "]}":
            deep -= 1
        elif ch == "," and not deep:
            parts.append(buf)
            buf = ""
            continue
        buf += ch
    if quote or deep:
        raise Unsound(f"brackets or quotes do not close in {text!r}")
    return [p.strip() for p in parts + [buf] if p.strip()]


def _value(text):
    text = text.strip()
    if text[:2] in ("- ", "? "):
        raise Unsound(f"one item a line: {text!r}")
    if text[:1] in "[{" and text[:1]:
        if text[-1] != {"[": "]", "{": "}"}[text[0]]:
            raise Unsound(f"brackets do not close in {text!r}")
        parts = _split(text[1:-1])
        if text[0] == "[":
            return [_value(p) for p in parts]
        out = {}
        for p in parts:
            k, v = _pair(p)
            if k in out:
                raise Unsound(f"{k} is set twice")
            out[k] = _value(v)
        return out
    if text[:1] in ("'", '"'):
        # What real YAML would unescape is refused rather than read another way.
        if len(text) < 2 or text[-1] != text[0] or text[0] in text[1:-1] or text[0] == '"' and "\\" in text:
            raise Unsound(f"plain quotes only, with none inside: {text!r}")
        return text[1:-1]
    if re.search(r":(\s|$)", text):
        raise Unsound(f"quote text that has a colon: {text!r}")
    if text[:1] in ("&", "*", "!", "|", ">", "@", "`", "%"):
        raise Unsound(f"a contract does not use {text[0]!r}")
    return text


def _pair(text):
    m = re.match(r"([A-Za-z0-9_.-]+|\"[^\"]+\"|'[^']+')\s*:(?:\s+|$)(.*)", text, re.S)
    if not m:
        raise Unsound(f"expected key: value in {text!r}")
    return m[1].strip("'\""), m[2].strip()


def parse(text, first=1):
    """Maps, lists and text. Anything else raises, so nothing is ever half understood. `first` is the line the text starts on."""
    if len(text.encode("utf-8", "surrogatepass")) > MAX:
        raise Unsound("the file is too large")
    lines = []
    for n, raw in enumerate(text.lstrip("﻿").splitlines(), first):
        line = _comment(raw)
        if line.strip():
            if "\t" in line[:len(line) - len(line.lstrip())]:
                raise Unsound(f"line {n} is indented with a tab")
            lines.append((n, len(line) - len(line.lstrip(" ")), line.strip()))
    value, at = _block(lines, 0, lines[0][1] if lines else 0)
    if at != len(lines):
        raise Unsound(f"line {lines[at][0]} is indented where nothing holds it")
    return value


def _block(lines, at, indent):
    if at < len(lines) and (lines[at][2] == "-" or lines[at][2].startswith("- ")):
        out = []
        while at < len(lines) and lines[at][1] == indent and (lines[at][2] == "-" or lines[at][2].startswith("- ")):
            item = lines[at][2][1:].strip()
            if not item:
                raise Unsound(f"line {lines[at][0]} is an empty item")
            out.append(_value(item))
            at += 1
        return out, at
    out = {}
    while at < len(lines) and lines[at][1] == indent:
        n, _, body = lines[at]
        try:
            key, rest = _pair(body)
        except Unsound as e:
            raise Unsound(f"line {n}: {e}")
        if key in out:
            raise Unsound(f"line {n}: {key} is set twice")
        at += 1
        if rest:
            out[key] = _value(rest)
        elif at < len(lines) and (lines[at][1] > indent or lines[at][1] == indent and lines[at][2].startswith("- ")):
            out[key], at = _block(lines, at, lines[at][1])
        else:
            out[key] = ""
    return out, at


# --- the contract ----------------------------------------------------------------

def outcome(text, who, kind):
    if text in ("auto-merge", "auto_merge"):
        if who == "anyone":
            raise Unsound(f"work.{kind}.open_to.anyone: a stranger's work never auto-merges; say: human looks, <n> days")
        return {"then": "auto", "days": None}
    m = HUMAN.fullmatch(str(text))
    if not m or not 1 <= int(m[1]) <= 90:
        raise Unsound(f"work.{kind}.open_to.{who}: say auto-merge, or: human looks, <1 to 90> days")
    return {"then": "human", "days": int(m[1])}


def _content(lines):
    """(its place, its depth, its text) for each line that is neither blank nor a comment."""
    seen = []
    for i, raw in enumerate(lines):
        body = _comment(raw.lstrip("\ufeff") if i == 0 else raw)
        if body.strip():
            seen.append((i, len(body) - len(body.lstrip(" \t")), body.strip()))
    return seen


def span(lines):
    """Where the terms are in the lines of PATH: (the line of the block's key, the line after the block's last), counted
    from 0, or None for a file with no such block. Only the file's top-level lines are looked at, so nothing another
    block holds is read. A key that is there and cannot hold terms raises: it is never taken for no block."""
    seen = _content(lines)
    if not seen:
        return None
    top, key = seen[0][1], rf"""(["']?){BLOCK}\1"""
    if seen[0][2].startswith("{"):
        if re.search(rf"[{{,]\s*{key}\s*:", "\n".join(body for _, _, body in seen)):
            raise Unsound(f"{BLOCK}: is written one key a line, and this file is one map in braces")
        return None
    found = []
    for at, (i, indent, body) in enumerate(seen):
        if indent > top:
            continue
        if re.fullmatch(rf"\?\s*{key}\s*(:.*)?", body):
            raise Unsound(f"line {i + 1}: write {BLOCK}: as a plain key")
        m = re.fullmatch(rf"{key}[ \t]*:(.*)", body)
        if m:
            found.append((at, i, m[2].strip()))
    if not found:
        return None
    if len(found) > 1:
        raise Unsound(f"line {found[1][1] + 1}: {BLOCK}: is set twice")
    at, first, rest = found[0]
    if rest:
        raise Unsound(f"line {first + 1}: {BLOCK}: holds its terms on the lines under it")
    last = first
    for i, indent, _ in seen[at + 1:]:
        if indent <= top:
            break
        last = i
    if last == first:
        raise Unsound(f"line {first + 1}: {BLOCK}: has nothing under it")
    return first, last + 1


def read(text):
    """The terms under BLOCK in the text of PATH, or None for a file with no such block. Raises Unsound."""
    if "\0" in text or any("\udc80" <= ch <= "\udcff" for ch in text):
        raise Unsound("the file is not plain UTF-8")
    lines = text.splitlines(True)
    at = span(lines)
    if at is None:
        return None
    c = parse("".join(lines[at[0] + 1:at[1]]), at[0] + 2)
    if not isinstance(c, dict) or c.get("contract") != "1":
        raise Unsound("contract: 1 is the only version this reads")
    known = {"contract", "owner", "late_answers_go_to", "start_here", "work", "not_listed", "rules", "works_best_with"}
    if set(c) - known:
        raise Unsound(f"unknown: {', '.join(sorted(set(c) - known))}")
    for k in ("owner", "late_answers_go_to"):
        if not isinstance(c.get(k), str) or not LOGIN.fullmatch(c[k].lstrip("@")):
            raise Unsound(f"{k} is one GitHub login")
        c[k] = c[k].lstrip("@").lower()
    if c.get("not_listed", "refused") != "refused":
        raise Unsound("not_listed is always refused")
    if not isinstance(c.get("work"), dict) or not c["work"]:
        raise Unsound("work lists at least one kind")
    work = {}
    for kind, w in c["work"].items():
        w, fits = fits_of(kind, w)
        if not re.fullmatch(r"[a-z][a-z0-9-]{0,39}", kind) or not isinstance(w, dict):
            raise Unsound(f"work.{kind}: a kind is lower case words joined by -, with its terms under it")
        if set(w) - {"about", "must", "checked_by", "open_to", "motion", "examples"}:
            raise Unsound(f"work.{kind}: unknown {', '.join(sorted(set(w) - {'about', 'must', 'checked_by', 'open_to', 'motion', 'examples'}))}")
        for key in ("about", "examples", "motion", "checked_by"):
            if key in w and (not isinstance(w[key], str) or not w[key]):
                raise Unsound(f"work.{kind}.{key} is text")
        motion = w.get("motion") or MOTION.get(kind)
        if motion not in MOTIONS:
            raise Unsound(f"work.{kind}: add motion, one of {', '.join(sorted(MOTIONS))}")
        must, runs = w.get("must"), []
        if not isinstance(must, dict) or not must:
            raise Unsound(f"work.{kind}.must says what a change has to show")
        rules = []
        for name, v in must.items():
            if isinstance(v, dict):
                if set(v) - {"run", "shows"} or not all(isinstance(x, str) and x for x in v.values()) or "run" not in v:
                    raise Unsound(f"work.{kind}.must.{name}: {{ run: <command>, shows: <what> }}")
                runs.append(v["run"])
                if v.get("shows"):
                    rules.append(f"[{kind}] {name}: {v['shows']}")
            elif not isinstance(v, str) or not v:
                raise Unsound(f"work.{kind}.must.{name} is empty")
            elif (name, v) != ("tests", "pass"):
                # The script's own test already says that the tests pass.
                rules.append(f"[{kind}] {name}: {v}")
        by = w.get("checked_by", "repository")
        if by != "repository" and (not isinstance(by, str) or not LOGIN.fullmatch(by.lstrip("@"))):
            raise Unsound(f"work.{kind}.checked_by is repository, or one GitHub login")
        opened = w.get("open_to")
        if not isinstance(opened, dict) or not opened or set(opened) - set(AUDIENCES):
            raise Unsound(f"work.{kind}.open_to names {', '.join(AUDIENCES)}")
        to, people = {}, []
        for who, v in opened.items():
            if who == "named":
                if not isinstance(v, dict) or set(v) != {"people", "then"} or not isinstance(v["people"], list) or not v["people"] \
                        or not all(isinstance(x, str) and LOGIN.fullmatch(x.lstrip("@")) for x in v["people"]):
                    raise Unsound(f"work.{kind}.open_to.named: {{ people: [<login>], then: <what happens> }}")
                people = [x.lstrip("@").lower() for x in v["people"]]
                v = v["then"]
            to[who] = outcome(v, who, kind)
            if to[who]["then"] == "auto" and by != "repository":
                raise Unsound(f"work.{kind}: {by} checks it, so it cannot auto-merge")
        work[kind] = {"motion": motion, "is": f"[{kind}] this is {w.get('about') or kind} and nothing else", "rules": rules, "runs": runs, "must": must, "checked_by": by.lstrip("@").lower(),
                      "open_to": to, "people": people, "about": w.get("about", ""), "examples": w.get("examples", "")}
        if fits:
            work[kind] = fitted(work[kind], fits)
    return {"owner": c["owner"], "late_answers_go_to": c["late_answers_go_to"], "work": work}


def _not_text(text):
    return "\0" in text or any("\udc80" <= ch <= "\udcff" for ch in text)


def _was_contract(text):
    """Whether the reader that took OLD for the contract would have: what it read, and what it refused as a broken one."""
    text = text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n")
    if _not_text(text):
        return True
    if text.lstrip().startswith("{"):
        text = re.sub(r"(?m)^\s*\{|[{,]\s*(?=[\"']?(?:contract|work|open_to)[\"']?\s*:)", "\n", text)
        return bool(re.search(r"(?m)^[ \t]*[\"']?(work|contract)[\"']?[ \t]*:", text)) and "open_to" in text
    named = re.search(r"(?m)^[ \t]*[\"']?contract[\"']?[ \t]*:", text)
    work = re.search(r"(?m)^[ \t]*[\"']?work[\"']?[ \t]*:", text)
    return bool(work and (named or re.search(r"open_to[\"']?[ \t]*:", text))
                or re.search(r"(?m)^[\"']?contract[\"']?[ \t]*:\s*[\"']?\d+[\"']?\s*(#.*)?$", text))


def contract_of(load):
    """The terms a repository holds, or None for none. `load` gives the text of a file at its root, or None where
    there is no such file. Every route reads through this, so an owner whose terms still sit in OLD is told on each."""
    old = load(OLD)
    if old is not None and _was_contract(old):
        raise Unsound(MOVED)
    text = load(PATH)
    return None if text is None else read(text)


def beside(path):
    """A loader for a local file read as PATH. A file of that name is taken for the repository's own, so OLD is looked
    for in its folder. A draft under another name is read alone, whatever sits beside it."""
    def load(name):
        full = path if name == PATH else os.path.join(os.path.dirname(path), name)
        if name != PATH and (os.path.basename(path) != PATH or not os.path.isfile(full)):
            return None
        # Bytes that are not UTF-8 come back as marks the reader refuses by name, as they do on the route through git.
        with open(full, encoding="utf-8", errors="surrogateescape") as f:
            return f.read()
    return load


def _raw(path):
    """A file's lines, each with the line end it has, so that joining them gives back every byte.
    A byte order mark stands alone before them, so it stays with its file and not with a line taken from it."""
    with open(path, "rb") as f:
        text = f.read().decode("utf-8", "surrogateescape")
    mark = text[:1] if text[:1] == "\ufeff" else ""
    return [mark] * bool(mark) + text[len(mark):].splitlines(True)


def write(draft, path):
    """Put the draft's BLOCK into `path` and leave every byte outside that block's lines as it was. Returns what `write` prints.

    Nothing is written unless the file it would leave holds sound terms. OLD beside it does not stop the write,
    because an owner moving their terms writes them here first: it is named as the file to delete.
    """
    new = _raw(draft)
    if read("".join(new)) is None:
        raise Unsound(f"no {BLOCK}: block in {draft}")
    first, end = span(new)
    block = new[first:end]
    if not block[-1].endswith(("\n", "\r")):
        block[-1] += "\n"
    if os.path.islink(path) or os.path.isdir(path):
        raise Unsound(f"{path} is a link or a folder")
    created = not os.path.exists(path)
    old = [] if created else _raw(path)
    there, others = span(old), _content(old)
    if others and _content(block)[0][1] != others[0][1]:
        raise Unsound(f"{BLOCK}: starts in another column in {draft} than the blocks of {path} do")
    if there:
        out = old[:there[0]] + block + old[there[1]:]
    else:
        # After what is there: on a line of its own, and after an empty one.
        ended = not old or old[-1].endswith(("\n", "\r"))
        out = old + ([] if ended else ["\n"]) + (["\n"] if old and old[-1].strip() else []) + block
    text = "".join(out)
    c = read(text)
    if c is None:
        raise Unsound(f"{path} is not written one key a line, so it cannot hold {BLOCK}:")
    folder = os.path.dirname(path)
    maps_checked(c, folder or ".")
    left = beside(path)(OLD)
    # Only a file this reader could read as the old terms is named to delete. One it cannot read may be someone else's.
    moved = left is not None and not _not_text(left) and _was_contract(left)
    tmp = f"{path}.{os.getpid()}.tmp"
    try:
        with open(tmp, "wb") as f:
            f.write(text.encode("utf-8"))
        if not created:
            shutil.copymode(path, tmp)
        os.replace(tmp, path)
    finally:
        if os.path.lexists(tmp):
            os.remove(tmp)
    return {"wrote": path, "created": created, **({"delete": os.path.join(folder, OLD)} if moved else {})}


def kinds_for(c, kind, motion):
    """What applies to this work: the kind it was started as, or every listed kind that its motion could be."""
    if kind:
        return [kind] if kind in c["work"] else []
    return [k for k, w in c["work"].items() if w["motion"] == motion]


def audience(c, kind, login, team):
    w = c["work"][kind]
    if team and "team" in w["open_to"]:
        return "team"
    if login in w["people"]:
        return "named"
    return "anyone" if "anyone" in w["open_to"] else None


def verdict(c, kinds, login, team):
    """(why it may not land by itself, what a person promised). The strictest of the kinds it could be."""
    if not kinds:
        return ["not-listed"], None
    reasons, promised = [], None
    for k in kinds:
        who = audience(c, k, login, team)
        if who is None:
            reasons.append("not-open-to-author")
            continue
        o = c["work"][k]["open_to"][who]
        if o["then"] == "human":
            reasons.append("contract-human")
            if promised is None or o["days"] < promised["days"]:
                by = c["work"][k]["checked_by"]
                promised = {"kind": k, "days": o["days"], "by": c["owner"] if by == "repository" else by, "late": c["late_answers_go_to"]}
    return list(dict.fromkeys(reasons)), promised


# --- the map a kind fits (references/map.md) -------------------------------------

AREA_STEPS = ("not explored", "partly", "explored")
GAP_STATES = ("open", "landed", "tried")
GAP_ID = re.compile(r"[A-Za-z][A-Za-z0-9-]{0,31}")
MAP_FILE = re.compile(r"(?=.{1,200}$)[A-Za-z0-9_][A-Za-z0-9_.-]*(?:/[A-Za-z0-9_][A-Za-z0-9_.-]*)*")
MAP_TABLES = {"areas": ("area", "status", "notes"), "gaps": ("id", "gap", "area", "status", "result")}
MAP_UNREADABLE = (Unsound, OSError, KeyError, TypeError, ValueError, UnicodeError)


def _lines(text):
    return text.lstrip("\ufeff").replace("\r\n", "\n").replace("\r", "\n").split("\n")


def _cells(line):
    """The cells of one table row, or None for a line that is not one. A pipe inside a cell is written \\|."""
    parts = re.split(r"(?<!\\)\|", line.strip())
    if len(parts) < 3 or parts[0] or parts[-1]:
        return None
    return [p.replace("\\|", "|").strip() for p in parts[1:-1]]


def _table(lines, name):
    """The rows of the one table under '## <name>', each with the line it is on."""
    head = MAP_TABLES[name]
    at = [i for i, line in enumerate(lines) if re.fullmatch(rf"##\s+{name}\s*", line, re.I)]
    if len(at) != 1:
        raise Unsound(f"a map has one heading '## {name.title()}', and this has {len(at)}")
    i = at[0] + 1
    while i < len(lines) and _cells(lines[i]) is None and not lines[i].startswith("#"):
        i += 1
    if i >= len(lines) or [c.lower() for c in _cells(lines[i]) or []] != list(head):
        raise Unsound(f"line {min(i, len(lines) - 1) + 1}: the table under '## {name.title()}' starts | {' | '.join(h.title() for h in head)} |")
    rule = _cells(lines[i + 1]) if i + 1 < len(lines) else None
    if not rule or len(rule) != len(head) or not all(re.fullmatch(r":?-+:?", c) for c in rule):
        raise Unsound(f"line {i + 2}: a row of dashes follows the header")
    rows = []
    for n in range(i + 2, len(lines)):
        cells = _cells(lines[n])
        if cells is None:
            if lines[n].strip() and not lines[n].startswith("#"):
                raise Unsound(f"line {n + 1}: a table ends at an empty line, and this line is not a row")
            break
        if len(cells) != len(head):
            raise Unsound(f"line {n + 1}: a row has {len(head)} cells, and this has {len(cells)}")
        rows.append({**dict(zip(head, cells)), "line": n + 1})
    return rows


def read_map(text):
    """A map's areas and gaps in file order, which is the gaps' rank. Raises Unsound for any other shape, naming the line."""
    if "\0" in text or any("\udc80" <= ch <= "\udcff" for ch in text):
        raise Unsound("the map is not plain UTF-8")
    if len(text.encode("utf-8", "surrogatepass")) > MAX:
        raise Unsound("the map is too large")
    lines = _lines(text)
    areas, gaps = _table(lines, "areas"), _table(lines, "gaps")
    if not areas:
        raise Unsound("a map lists at least one area")
    names, ids = set(), set()
    for a in areas:
        if not a["area"] or a["area"] in names:
            raise Unsound(f"line {a['line']}: an area has a name, once")
        if a["status"] not in AREA_STEPS:
            raise Unsound(f"line {a['line']}: an area is {', '.join(AREA_STEPS[:-1])} or {AREA_STEPS[-1]}, not {a['status']!r}")
        names.add(a["area"])
    for g in gaps:
        if not GAP_ID.fullmatch(g["id"]) or g["id"].lower() in ids:
            raise Unsound(f"line {g['line']}: a gap's id starts with a letter, holds letters, digits and -, and is used once, not {g['id']!r}")
        if not g["gap"]:
            raise Unsound(f"line {g['line']}: gap {g['id']} says what is missing")
        if g["area"] not in names:
            raise Unsound(f"line {g['line']}: gap {g['id']} is in an area the map does not list: {g['area']!r}")
        if g["status"] not in GAP_STATES:
            raise Unsound(f"line {g['line']}: a gap is {', '.join(GAP_STATES[:-1])} or {GAP_STATES[-1]}, not {g['status']!r}")
        if (g["status"] == "open") == bool(g["result"]):
            raise Unsound(f"line {g['line']}: gap {g['id']} has a result exactly when it is no longer open")
        ids.add(g["id"].lower())
    return {"areas": areas, "gaps": gaps}


def open_gaps(m):
    return [g for g in m["gaps"] if g["status"] == "open"]


def fits_of(kind, w):
    """(a kind's terms without `fits`, the map it names or ""), so the contract reader reads the rest as it always has."""
    if not isinstance(w, dict) or "fits" not in w:
        return w, ""
    if not isinstance(w["fits"], str) or not MAP_FILE.fullmatch(w["fits"]):
        raise Unsound(f"work.{kind}.fits is the path of a map inside the repository, such as MAP.md")
    return {k: v for k, v in w.items() if k != "fits"}, w["fits"]


def fitted(w, path):
    """A kind that fits a map: the rule that says what it is also says it is one gap, so one confirmation covers both."""
    return {**w, "fits": path,
            "is": f"{w['is']}. It takes one gap that {path} lists as open, names that gap's id, records the result on its row, and adds or reopens no gap"}


def map_gaps(c, load):
    """{kind: (its map, that map's open gaps in rank order, why the map does not read or "")} for each kind that fits one."""
    read_once = {}
    for path in {w["fits"] for w in c["work"].values() if w.get("fits")}:
        try:
            read_once[path] = open_gaps(read_map(load(path))), ""
        except MAP_UNREADABLE as e:
            read_once[path] = [], f"{e}"[:300] or "it cannot be read"
    return {k: (w["fits"], *read_once[w["fits"]]) for k, w in c["work"].items() if w.get("fits")}


def maps_checked(c, folder):
    """What `check` adds where a kind fits a map beside the contract. A map that is missing or does not read is not sound."""
    def load(path):
        full = os.path.join(folder, path)
        if os.path.islink(full) or not os.path.isfile(full):
            raise Unsound("no such file beside the contract")
        with open(full, encoding="utf-8") as f:
            return f.read()
    found = map_gaps(c, load)
    for k, (path, _, why) in found.items():
        if why:
            raise Unsound(f"work.{k}.fits: {path}: {why}")
    return {"maps": {k: {"map": path, "open": [g["id"] for g in gaps]} for k, (path, gaps, _) in found.items()},
            "closed_for_now": [k for k, (_, gaps, _) in found.items() if not gaps]} if found else {}


def open_with_maps(open_here, c, load):
    """(what is open to this account, what is closed for now and why): a kind that fits a map is open while that map has an open gap."""
    out, closed = dict(open_here), {}
    for k, (path, gaps, why) in map_gaps(c, load).items():
        if k not in out:
            continue
        if not gaps:
            closed[k] = f"{path} does not read: {why}" if why else f"{path} has no open gap"
            del out[k]
            continue
        out[k] = {**out[k], "fits": {
            "map": path,
            "do": f'Take one gap, the first that no open pull request names. Title the pull request "[{k}] <gap id> <what changed>". '
                  f"Where titles here must take another form, keep the gap's id in the title and put {k} alone on the first line of the body. "
                  f"In {path} change only that gap's row: its status to landed, and its result to the pull request's number, "
                  'or to the words "this change" while it has none.',
            "gaps": [{"id": g["id"], "gap": g["gap"], "area": g["area"]} for g in gaps]}}
    return out, closed


def shows_gap(w):
    """What the README table adds to "Show us" for a kind that fits a map. The map is not read, so the table never goes stale."""
    return f", the id of an open gap in {w['fits']}" if w.get("fits") else ""


def owner_changes(before, after):
    """(the lines of this change to a map that only the owner lands, the gap ids it closes).

    A run may close an open gap with its result and move an area forward, each on the row where it stands. Undo exactly
    that in the newer map: whatever still differs from the older one widens or rewrites the map, whatever the edit was.
    """
    old, new = read_map(before), read_map(after)
    then, now = _lines(before), _lines(after)
    was, closed = {g["id"]: g for g in old["gaps"]}, []
    for g in new["gaps"]:
        o = was.get(g["id"])
        if o and o["status"] == "open" and g["status"] != "open" and (o["gap"], o["area"]) == (g["gap"], g["area"]):
            now[g["line"] - 1] = then[o["line"] - 1]
            closed.append(g["id"])
    stood = {a["area"]: a for a in old["areas"]}
    for a in new["areas"]:
        o = stood.get(a["area"])
        if o and AREA_STEPS.index(a["status"]) > AREA_STEPS.index(o["status"]):
            now[a["line"] - 1] = then[o["line"] - 1]
    if now == then:
        return [], closed
    gone, come = _parted(then, now)
    return [f"- {x}" for x in gone[:3]] + [f"+ {x}" for x in come[:3]], closed


def _parted(then, now):
    """The lines of each version between the start and the end that both share."""
    shared = min(len(then), len(now))
    start = 0
    while start < shared and then[start] == now[start]:
        start += 1
    end = 0
    while end < shared - start and then[-1 - end] == now[-1 - end]:
        end += 1
    return then[start:len(then) - end], now[start:len(now) - end]


def _shown(ref, path):
    """The file at that commit, or None where the commit has none."""
    git = lambda *args: subprocess.run(["git", *args], capture_output=True, timeout=60)
    if ref.startswith("-") or git("rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}").returncode != 0:
        raise Unsound(f"{ref!r} is not a commit here")
    p = git("show", f"{ref}:{path}")
    return p.stdout if p.returncode == 0 else None


def widens(path, base, head=None):
    """(what `widens` prints, its exit code): 0 only when a run may land this change to the map."""
    if not MAP_FILE.fullmatch(path):
        raise Unsound("--map is the path of a map inside the repository, such as MAP.md")
    before = _shown(base, path)
    if head:
        after = _shown(head, path)
    elif os.path.isfile(path) and not os.path.islink(path):
        with open(path, "rb") as f:
            after = f.read()
    else:
        after = None
    if before is None and after is None:
        raise Unsound(f"{path} is not a file at either end")
    closed = []
    if before is None or after is None:
        owner = [f"the map is {'new' if before is None else 'gone'}"]
    else:
        try:
            owner, closed = owner_changes(before.decode("utf-8"), after.decode("utf-8"))
        except (Unsound, UnicodeError) as e:
            owner = [f"{e}"]
    return {"widens": bool(owner), "map": path, "closed": closed, "owner": owner}, 1 if owner else 0


# --- receipts: the owner's own words behind each drafted term --------------------------

def _words(text):
    """The text with every run of whitespace as one space, and the line each word starts on."""
    words, starts, lines, at, line, seen = [], [], [], 0, 1, 0
    for m in re.finditer(r"\S+", text):
        line += text.count("\n", seen, m.start())
        seen = m.start()
        words.append(m[0])
        starts.append(at)
        lines.append(line)
        at += len(m[0]) + 1
    return " ".join(words), starts, lines


def _line(quote, source):
    """The line a quote starts on, or 0. The same characters as whole words, however they are spaced."""
    text, starts, lines = source
    q = _words(quote)[0]
    at = text.find(q)
    while at >= 0:
        before, after = text[at - 1:at], text[at + len(q):at + len(q) + 1]
        if not (before.isalnum() and q[0].isalnum()) and not (after.isalnum() and q[-1].isalnum()):
            return lines[bisect.bisect_right(starts, at) - 1]
        at = text.find(q, at + 1)
    return 0


def _day(text):
    try:
        return bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", text)) and bool(date.fromisoformat(text))
    except (TypeError, ValueError):
        return False


def _work_tree(folder):
    """The work tree a folder is in, or "" when it is in none. A repository git cannot read is not taken for none."""
    p = subprocess.run(["git", "-C", folder, "rev-parse", "--show-toplevel"], capture_output=True)
    if p.returncode == 0 and p.stdout.strip():
        return os.path.realpath(p.stdout.decode("utf-8", "surrogateescape").rstrip("\r\n"))
    here = os.path.realpath(folder)
    while True:
        if os.path.lexists(os.path.join(here, ".git")):
            raise Unsound(f"git cannot say what it tracks in {here}: {p.stderr.decode('utf-8', 'replace').strip()[:300]}")
        if os.path.dirname(here) == here:
            return ""
        here = os.path.dirname(here)


def _held(here, path):
    """How git holds a path, asked of the repository the path is in: tracked (in the work tree this runs in),
    elsewhere (tracked in another), ignored, loose (a commit could take it), or outside every work tree."""
    real = os.path.realpath(path)
    folder = os.path.dirname(real)
    while not os.path.isdir(folder) and os.path.dirname(folder) != folder:
        folder = os.path.dirname(folder)
    top = _work_tree(folder)
    if not top:
        return "outside"
    git = lambda *args: subprocess.run(["git", "-C", top, *args, "--", real], capture_output=True).returncode
    if git("ls-files", "--error-unmatch") == 0:
        return "tracked" if top == here else "elsewhere"
    # Anything but a plain yes, a failed probe included, is a file a commit could take.
    return "ignored" if git("check-ignore", "-q") == 0 else "loose"


def receipts(path, contract=None):
    """(what a receipts file shows, the copy of it that is safe to share).

    A quote that is found is in its source; what it meant is for a reader. A quote is private unless
    its source is a file tracked here or it says private: false, and a private quote is refused
    wherever a commit could take it.
    """
    with open(path, encoding="utf-8") as f:
        try:
            doc = json.load(f)
        except ValueError as e:
            raise Unsound(f"{path} is not JSON: {e}")
    if not isinstance(doc, dict) or type(doc.get("receipts")) is not int or doc["receipts"] != 1:
        raise Unsound("receipts: 1 is the only version this reads")
    extra = set(doc) - {"receipts", "speakers", "terms", "gaps"}
    if extra:
        raise Unsound(f"unknown: {', '.join(sorted(extra))}")
    speakers, terms, gaps = doc.get("speakers"), doc.get("terms", []), doc.get("gaps", [])
    if not isinstance(speakers, list) or not speakers or not all(isinstance(x, str) and x.strip() for x in speakers):
        raise Unsound("speakers names the owner and the people trusted to speak for the repository")
    if any(x.strip().lower().endswith("[bot]") for x in speakers):
        raise Unsound("a bot is never a speaker")
    if not isinstance(terms, list) or not isinstance(gaps, list) or not all(isinstance(x, dict) for x in terms + gaps):
        raise Unsound("terms and gaps are lists of entries")
    may = {x.strip().casefold() for x in speakers}
    bad, found, sources, held, seen = [], [], {}, {}, set()
    text = lambda x, key: x[key] if isinstance(x.get(key), str) and x[key].strip() else ""
    flag = lambda term, problem, detail: bad.append({"term": term, "problem": problem, "detail": detail})
    undated = lambda x: f"answered {x['answered']!r} is not a day written YYYY-MM-DD"
    here = _work_tree(os.getcwd())

    def hold(x):
        if x not in held:
            held[x] = _held(here, x)
        return held[x]

    def entry(x, keys):
        """A term's or a gap's name, once it is told apart from every other and holds only known keys."""
        name = text(x, "term")
        if not name or name in seen:
            flag(name, "repeated-term" if name else "missing-field", "listed twice" if name else "term")
        seen.add(name)
        if set(x) - keys:
            flag(name, "unknown-key", ", ".join(sorted(set(x) - keys)))
        return name

    def checked(name, under, r):
        """One quoted statement: is it whole, is the quote in the source it cites, and what of it may be shared."""
        if not isinstance(r, dict):
            return flag(name, "missing-field", f"{under} holds entries with quote, source, where, who, when")
        if set(r) - {"quote", "source", "where", "who", "when", "private"}:
            flag(name, "unknown-key", ", ".join(sorted(set(r) - {"quote", "source", "where", "who", "when", "private"})))
        missing = [k for k in ("quote", "source", "where", "who", "when") if not text(r, k)]
        if missing:
            return flag(name, "missing-field", f"{under}: {', '.join(missing)}")
        private = r["private"] is not False if "private" in r else hold(r["source"]) != "tracked"
        if private:
            # The draft is this run's own file. A source another repository already tracks is that repository's own.
            safe = {r["source"]: ("ignored", "outside", "elsewhere"), path: ("ignored", "outside")}
            open_to_git = [x for x in (path, r["source"]) if os.path.exists(x) and hold(x) not in safe[x]]
            if open_to_git:
                flag(name, "private-quote-exposed", f"a commit could take {' and '.join(open_to_git)}; keep a private quote and the copy it came from where git ignores them")
        if not _day(r["when"]):
            flag(name, "bad-date", f"{r['when']!r} is not a day written YYYY-MM-DD")
        if under != "context" and r["who"].strip().casefold() not in may:
            flag(name, "not-a-speaker", f"{r['who']} is not under speakers; their words are context")
        if len(r["quote"].split()) < 3:
            return flag(name, "quote-too-short", "under three words is found almost anywhere")
        if r["source"] not in sources:
            try:
                with open(r["source"], encoding="utf-8") as f:
                    sources[r["source"]] = _words(f.read())
            except (OSError, UnicodeError) as e:
                sources[r["source"]] = f"{e}"
        if isinstance(sources[r["source"]], str):
            return flag(name, "source-missing", f"{r['source']}: {sources[r['source']]}")
        line = _line(r["quote"], sources[r["source"]])
        if not line:
            return flag(name, "quote-not-found", f"not word for word in {r['source']}")
        found.append({"term": name, "under": under, "source": r["source"], "line": line, "private": private})
        if private:
            return {"where": r["where"], "who": r["who"], "when": r["when"], "private": True}
        # A path git does not hold exists on this machine alone, so it is not a pointer anyone else can follow.
        return {k: v for k, v in r.items() if k != "source" or hold(r["source"]) == "tracked"}

    filled, ask, share = [], [], []
    for t in terms:
        name = entry(t, {"term", "says", "status", "receipts", "acted", "against", "differs", "context", "answered"})
        wrong = [k for k in ("receipts", "against", "context") if not isinstance(t.get(k, []), list)] \
            + [k for k in ("says",) if not text(t, k)] + [k for k in ("acted", "differs") if k in t and not text(t, k)]
        if wrong:
            flag(name, "missing-field", ", ".join(wrong))
        if "answered" in t and not _day(t["answered"]):
            flag(name, "bad-date", undated(t))
        said = {k: t[k] if isinstance(t.get(k), list) else [] for k in ("receipts", "against", "context")}
        share.append({**t, **{under: [checked(name, under, r) for r in quotes] for under, quotes in said.items() if under in t}})
        status = t.get("status")
        if status not in STATUSES:
            flag(name, "unknown-status", f"one of {', '.join(STATUSES)}")
        elif not said["receipts"]:
            flag(name, "no-receipt", "nothing a speaker said is cited for it")
        elif status == "settled" and not text(t, "acted") and len({(f"{r.get('source')}", f"{r.get('when')}") for r in said["receipts"] if isinstance(r, dict)}) < 2:
            flag(name, "settled-once", "settled is said twice, in another source or on another day, or said once with acted")
        elif status == "contested" and not said["against"] and not text(t, "differs"):
            flag(name, "contested-one-sided", "contested names the other side under against or differs")
        if status == "contested" and "answered" not in t:
            ask.append({"term": name, "why": "contested", "says": text(t, "says")})
        else:
            filled.append({"term": name, "says": text(t, "says"), "status": status, **({"answered": t["answered"]} if "answered" in t else {})})
    for g in gaps:
        name = entry(g, {"term", "ask", "says", "answered"})
        missing = [k for k in (("ask", "says") if "answered" in g else ("ask",)) if not text(g, k)]
        if missing:
            flag(name, "missing-field", ", ".join(missing))
        if "answered" not in g:
            ask.append({"term": name, "why": "gap", "ask": text(g, "ask")})
        elif not _day(g["answered"]):
            flag(name, "bad-date", undated(g))
        else:
            filled.append({"term": name, "says": text(g, "says"), "answered": g["answered"]})
    if contract:
        c = contract_of(beside(contract))
        if c is None:
            raise Unsound(f"no {BLOCK}: block in {contract}")
        for kind, w in c["work"].items():
            for need in [f"work.{kind}"] + [f"work.{kind}.must.{m}" for m in w["must"]]:
                if need not in seen:
                    flag(need, "uncovered", f"{contract} has it, and no term or gap is about it")
    if bad:
        return {"sound": False, "problems": bad}, None
    return {"sound": True, "speakers": speakers, "filled": filled, "ask": ask, "found": found}, {"receipts": 1, "speakers": speakers, "terms": share, "gaps": gaps}


# --- GitHub, only to read --------------------------------------------------------

def gh(*args):
    p = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60, env={**os.environ, "GH_PROMPT_DISABLED": "1", "NO_COLOR": "1"})
    if p.returncode != 0:
        raise OSError((p.stderr or p.stdout).strip()[:300])
    return json.loads(p.stdout)


def target(name=None):
    url = subprocess.run(["git", "config", "--get", "remote.origin.url"], capture_output=True, text=True).stdout.strip()
    m = re.search(r"[:/]([^/:]+/[^/]+?)(?:\.git)?/?$", url)
    if not m:
        raise OSError("origin is not a GitHub repository")
    if name:
        return gh("api", f"repos/{name}"), name.lower() != m[1].lower()
    r = gh("api", f"repos/{m[1]}")
    return (r["parent"], True) if r.get("fork") and r.get("parent") else (r, False)


def remote_contract(repo):
    def load(name):
        try:
            return remote_text(repo, name)
        except OSError as e:
            if "404" in str(e):
                return None
            raise
    return contract_of(load)


def remote_text(repo, path):
    f = gh("api", f"repos/{repo['full_name']}/contents/{path}?ref={repo['default_branch']}")
    return base64.b64decode(f["content"]).decode("utf-8")


def who(name=None):
    repo, fork = target(name)
    c = remote_contract(repo)
    if not c:
        return {"welcome": False, "repository": repo["full_name"], "why": "no contract: this repository has not opted in"}, 1
    login = gh("api", "user")["login"].lower()
    facts = gh("api", f"repos/{repo['full_name']}")
    team = bool((facts.get("permissions") or {}).get("push"))
    open_here = {}
    for k, w in c["work"].items():
        a = audience(c, k, login, team)
        if a:
            open_here[k] = {"as": a, **w["open_to"][a], "must": w["must"], "about": w["about"], "examples": w["examples"]}
    open_here, closed = open_with_maps(open_here, c, lambda path: remote_text(repo, path))
    return {"welcome": bool(open_here), "repository": repo["full_name"], "fork": fork, "login": login, "team": team, "open": open_here,
            "default_branch": repo["default_branch"], "why": "" if open_here else "nothing is open to this account",
            **({"closed_for_now": closed} if closed else {})}, 0 if open_here else 1


QUERY = """query($q:String!,$after:String){search(query:$q,type:ISSUE,first:50,after:$after){issueCount pageInfo{hasNextPage endCursor} nodes{... on PullRequest{
number title body author{login} authorAssociation createdAt closedAt mergedAt mergedBy{login}
comments(first:50){nodes{author{login __typename} authorAssociation createdAt}} reviews(first:50){nodes{author{login __typename} authorAssociation submittedAt}}
timelineItems(last:1,itemTypes:[CLOSED_EVENT]){nodes{... on ClosedEvent{actor{login}}}}}}}}"""


def outside(name, since):
    out, after = [], None
    for _ in range(20):
        r = gh("api", "graphql", "-f", f"query={QUERY}", "-f", f"q=repo:{name} is:pr created:>={since}", *(("-f", f"after={after}") if after else ()))["data"]["search"]
        if r["issueCount"] > 1000:
            # Search stops there without saying so.
            break
        for p in filter(None, r["nodes"]):
            people = lambda xs: [x for x in xs["nodes"] if (x.get("author") or {}).get("__typename") != "Bot"]
            closed = (p["timelineItems"]["nodes"] or [{}])[-1]
            out.append({**p, "comments": people(p["comments"]), "reviews": people(p["reviews"]), "closedBy": ((closed or {}).get("actor") or {}).get("login") or ""})
        if not r["pageInfo"]["hasNextPage"]:
            return out
        after = r["pageInfo"]["endCursor"]
    raise OSError("too many pull requests to count completely")


def parsed(t):
    return datetime.fromisoformat(t.replace("Z", "+00:00"))


def kind_of(title, body):
    """The kind a pull request says it is, or None. It is the [kind] its title starts with. A title that starts with
    no bracketed word leaves it to the body: the first line a reader of the rendered body sees, where that line is
    the kind and nothing else. Empty lines and HTML comments are not seen, so a template's opening comment is passed."""
    m = TITLE.match(title or "")
    if m:
        return m[1].lower()
    seen = re.sub(r"<!--.*?-->", "", body or "", flags=re.S)
    m = NAMED.fullmatch(next((line for line in seen.splitlines() if line.strip()), ""))
    return (m[1] or m[2]).lower() if m else None


def kept(c, prs, now):
    """(kept, broken) over pull requests that name a listed kind which promised this author a person."""
    good = bad = 0
    for p in prs:
        kind = kind_of(p["title"], p.get("body"))
        login = ((p.get("author") or {}).get("login") or "").lower()
        if kind not in c["work"] or p.get("authorAssociation") in ("OWNER", "MEMBER", "COLLABORATOR"):
            continue
        a = audience(c, kind, login, False)
        o = c["work"][kind]["open_to"][a] if a else None
        if not o or o["then"] != "human":
            continue
        opened = parsed(p["createdAt"])
        due = opened + timedelta(days=o["days"])
        said = [parsed(x.get("createdAt") or x.get("submittedAt")) for x in p.get("comments", []) + p.get("reviews", [])
                if x.get("authorAssociation") in ("OWNER", "MEMBER", "COLLABORATOR") and (x.get("createdAt") or x.get("submittedAt"))
                and not ((x.get("author") or {}).get("login") or "").endswith("[bot]")]
        by = ((p.get("mergedBy") or {}).get("login") or "").lower()
        if p.get("mergedAt") and by and by != login:
            said.append(parsed(p["mergedAt"]))
        if p.get("closedAt") and not p.get("mergedAt") and p.get("closedBy", "").lower() == login and not said and parsed(p["closedAt"]) <= due:
            # Withdrawn in time by its own author: nobody owed it an answer any more.
            continue
        if p.get("closedAt") and not said:
            # Closed without a word is a no that names nothing.
            bad += 1
            continue
        if said and min(said) <= due:
            good += 1
        elif now > due:
            bad += 1
    return good, bad


# --- badges --------------------------------------------------------------------------

def esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def svg(left, right, bg="#9ce5f5", fg="#121212"):
    a, b = int(len(left) * 7.3) + 22, int(len(right) * 7.3) + 22
    t = 'font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif" font-size="12.5" font-weight="600"'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{a + b}" height="28" role="img" aria-label="{esc(left)}: {esc(right)}">'
            f'<title>{esc(left)}: {esc(right)}</title><rect width="{a}" height="28" fill="#121212"/><rect x="{a}" width="{b}" height="28" fill="{bg}"/>'
            f'<text x="11" y="18.5" fill="#fff" textLength="{a - 22}" lengthAdjust="spacingAndGlyphs" {t}>{esc(left)}</text>'
            f'<text x="{a + 11}" y="18.5" fill="{fg}" textLength="{b - 22}" lengthAdjust="spacingAndGlyphs" {t}>{esc(right)}</text></svg>\n')


def promise_badge(good, bad):
    n = good + bad
    if n < PROMISE_MIN:
        return svg("promises", "no record yet", "#d1d9e0"), None
    share = good * 100 // n
    return (svg("promises kept", f"{share}%", "#1f7a3d", "#fff") if share >= 90 else svg("promises kept", f"{share}%", "#f5c451")), share


def table(c):
    say = {"auto": lambda o: "auto-merge", "human": lambda o: f"a human looks, {o['days']} day{'s' if o['days'] != 1 else ''}"}
    cell = lambda t: str(t).replace("|", "\\|").replace("\n", " ")
    rows = ["| We are looking for | Show us | Our promise |", "|---|---|---|"]
    for k, w in c["work"].items():
        show = ", ".join(f"{n} {v['shows'] if isinstance(v, dict) and v.get('shows') else 'passes' if isinstance(v, dict) else v}" for n, v in w["must"].items())
        show += shows_gap(w)
        people = {"team": "Team", "anyone": "Anyone", "named": "Named people"}
        promise = ". ".join(f"{people[who]}: {say[o['then']](o)}" for who, o in w["open_to"].items())
        rows.append(f"| {cell(w['about'] or k)} | {cell(show)} | {cell(promise)} |")
    return "\n".join(rows)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("check", "table"):
        sub.add_parser(name).add_argument("--file", default=PATH)
    p = sub.add_parser("write")
    p.add_argument("--from", dest="draft", required=True)
    p.add_argument("--file", default=PATH)
    sub.add_parser("who").add_argument("--for", dest="name", help="the repository the work is for, as owner/name; without it, origin, or its parent where origin is a fork")
    p = sub.add_parser("widens")
    p.add_argument("--map", required=True)
    p.add_argument("--base", required=True)
    p.add_argument("--head")
    sub.add_parser("badge").add_argument("--out", required=True)
    p = sub.add_parser("promises")
    p.add_argument("--out")
    p = sub.add_parser("receipts")
    p.add_argument("--file", required=True)
    p.add_argument("--contract")
    p.add_argument("--public", nargs="?", const=RECEIPTS)
    a = ap.parse_args()
    try:
        if a.cmd == "widens":
            out, code = widens(a.map, a.base, a.head)
            print(json.dumps(out, indent=2))
            return code
        if a.cmd in ("check", "table"):
            c = contract_of(beside(a.file))
            if c is None:
                raise Unsound(f"no {BLOCK}: block in this file")
            print(table(c) if a.cmd == "table" else json.dumps({"sound": True, **c, **maps_checked(c, os.path.dirname(a.file) or ".")}, indent=2))
            return 0
        if a.cmd == "write":
            print(json.dumps(write(a.draft, a.file), indent=2))
            return 0
        if a.cmd == "who":
            out, code = who(a.name)
            print(json.dumps(out, indent=2))
            return code
        if a.cmd == "badge":
            with open(a.out, "w", encoding="utf-8") as f:
                f.write(svg("Compound Engineering", "agents welcome"))
            print(json.dumps({"wrote": a.out}))
            return 0
        if a.cmd == "receipts":
            out, share = receipts(a.file, a.contract)
            if share and a.public:
                with open(a.public, "w", encoding="utf-8") as f:
                    f.write(json.dumps(share, indent=2, ensure_ascii=False) + "\n")
                out["wrote"] = a.public
            print(json.dumps(out, indent=2))
            return 0 if out["sound"] else 1
        repo, _ = target()
        c = remote_contract(repo)
        if not c:
            raise Unsound("no contract on the default branch")
        now = datetime.now(timezone.utc)
        since = (now - timedelta(days=PROMISE_DAYS)).date().isoformat()
        prs = outside(repo["full_name"], since)
        good, bad = kept(c, prs, now)
        image, share = promise_badge(good, bad)
        if a.out:
            with open(os.path.join(a.out, "promises.svg"), "w", encoding="utf-8") as f:
                f.write(image)
        print(json.dumps({"kept": good, "broken": bad, "share": share, "days": PROMISE_DAYS, "enough": share is not None}))
        return 0
    except (Unsound, OSError, KeyError, TypeError, ValueError, UnicodeError, subprocess.SubprocessError) as e:
        print(json.dumps({"sound": False, "error": f"{e}"}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
