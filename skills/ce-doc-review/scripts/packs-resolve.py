#!/usr/bin/env python3
"""Resolve the Compound Packs this repo declares in `compound.yaml` into pack roots.

Reads the `uses:` list from `<repo-root>/compound.yaml`, validates each entry, resolves path and git sources, enumerates the packs each
source publishes, applies selection, and prints one JSON object to stdout:

    {"roots": [{"id": "...", "dir": "/abs/path", "nested_rule_shaped": 0}],
     "warnings": [...], "errors": [...], "entries": <number of parsed packs entries>}

`nested_rule_shaped` counts the rule-shaped `.md` files one level below the
pack's top level. Discovery never reads them (subdirectories are storage), so
the count is informational and is reported by the health check, not warned.

A rule's frontmatter may say how settled the rule is and where it comes from:

    status: working-rule                 # or settled
    evidence: [research/adr-002.md, TICKET-41, https://example.com/adr]

A root whose rules declare neither key gains nothing from this. Otherwise the
root also carries the keys that apply, and the output carries a `citation_rule`
saying how to use them:

    "rules": [{"file": "error-responses.md", "status": "working-rule",
               "evidence": ["research/adr-002.md", "TICKET-41"],
               "citation": "(pack: <id>, error-responses.md, working rule)"}],
    "withheld": ["retry-policy.md"]

`rules` lists each top-level rule that declares an accepted `status` or keeps
at least one evidence entry, with the citation to use for it. `withheld` lists
each rule-shaped file whose `status` is any other value: it is not published as
a rule, and a warning names it. Evidence is passed through as written and never
opened; an entry shaped like a path is dropped, with a warning, when it is
absolute or resolves outside the pack.

A pack may build on one other pack, named in the frontmatter that opens its
own `README.md`:

    extends: every-visual

The named pack is loaded too, and so is any pack that one extends. It is the
folder of that name directly beside the extending pack, inside the same source;
when that folder is not loaded and `compound.yaml` declares another pack under
the id, it is the declared one. No source is ever fetched for it. The extending
root then carries the loaded pack's id, and `citation_rule` says which of the
two governs where they disagree:

    "extends": "every-visual"

Exit 0 whenever resolution ran (per-entry failures are data in `errors` /
`warnings`); non-zero only when the resolver itself cannot run. Consumers treat
`errors` as loud per-entry configuration problems and `warnings` as degraded
availability (e.g. an unreachable git source skipped per the warn-and-continue
contract).

`--declared-only` answers the config-only question without touching git or the
cache: it parses the `uses:` list in `compound.yaml`, shape-checks each entry,
and prints

    {"declared": <bool|null>, "entries": <n>, "errors": [...]}

where `declared` is true when any entry parsed or the `uses:` block is
malformed (a broken declaration is still a declaration the consumer should
surface), false when `compound.yaml` names no packs, and null when no
repository -- and so no `compound.yaml` -- could be located.

`compound.yaml` is the tool-neutral file at the repository root: `uses:` lists
what the repository takes from compound libraries, in the entry shape below. An
entry that carries `modules:` names a compound stack, not a pack source; this
resolver skips it. Every other top-level key in that file is ignored here.

A `packs:` list in `.compound-engineering/config.yaml` or `config.local.yaml`
is no longer read. One that is still there is a loud error naming the move, so
a repository never loses its packs without being told.

Entry shape (documented subset -- anything else under `uses:` is a loud error):

    uses:
      - source: packs/local-rules              # repo-relative path
      - source: ~/packs/kk-style               # ~ or absolute path
      - source: https://github.com/o/r         # git URL: ref required
        ref: v1.2.0                            # tag, sha, or branch
        path: packs                            # optional subfolder (git only)
        pack: [rails, inertia]                 # one id, a list, or omit = all
        id: rails-core                         # rename (single-pack entries)
      - source: https://github.com/o/r/tree/main/packs   # tree-URL sugar

Git sources cache under `<scratch-root>/ce-packs/<sha256(url\\nref)>` with an
atomic temp-clone-then-rename, so a keyed path's existence proves a complete
clone. All git subprocesses run non-interactively (GIT_TERMINAL_PROMPT=0, ssh
BatchMode, bounded timeout): missing credentials degrade to a warning, never a
hang. A missing `git` binary degrades git sources only (each warns and is
skipped); path sources still resolve, with the repository located by walking up
from the working directory to the nearest `.git` entry. Environment overrides:
CE_PACKS_CACHE_ROOT (cache base for tests), CE_PACKS_GIT_TIMEOUT (seconds,
default 60).

A published pack is a directory a consumer lists and reads itself, so nothing
in it may link outside its source: a pack whose tree holds such a link is not
published (a loud per-entry error), never trimmed a file at a time.
"""

from __future__ import annotations

import argparse
import functools
import hashlib
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile

IS_WINDOWS = os.name == "nt"
_uid_getter = getattr(os, "geteuid", None) or getattr(os, "getuid", None)
_EFFECTIVE_UID = _uid_getter() if _uid_getter is not None else None
GIT_TIMEOUT = float(os.environ.get("CE_PACKS_GIT_TIMEOUT") or 60)

SHARED_FILE = "compound.yaml"
USES_KEY = "uses"
RETIRED_FILES = ("config.yaml", "config.local.yaml")
RETIRED_KEY = "packs"
SCALAR_KEYS = ("source", "ref", "path", "id")
LIST_KEYS = ("pack", "modules")
KNOWN_KEYS = {*SCALAR_KEYS, *LIST_KEYS}
_TREE_URL_RE = re.compile(
    r"^(?P<base>https?://github\.com/[^/\s]+/[^/\s]+?)(?:\.git)?/tree/(?P<ref>[^/\s]+)(?:/(?P<path>[^\s]*))?/?$"
)


def _is_git_url(source: str) -> bool:
    return bool(
        re.match(r"^(https?|ssh|git|file)://", source) or re.match(r"^[\w.-]+@[\w.-]+:", source)
    )


def _within(path: str, parent: str) -> bool:
    """True when `path` is `parent` or lies below it (both already realpath'd)."""
    return path == parent or path.startswith(parent + os.sep)


# --- scratch root (peer-job-runner shape: probe /tmp, fall back to TMPDIR) ---

def _owned_dir(path: str) -> bool:
    """Directory, not a symlink, owned by the effective uid (POSIX)."""
    try:
        st = os.lstat(path)
    except OSError:
        return False
    if not stat.S_ISDIR(st.st_mode):
        return False
    if _EFFECTIVE_UID is not None and st.st_uid != _EFFECTIVE_UID:
        return False
    return True


def _private_root_usable(path: str) -> bool:
    """Create or repair `path` as a private (0700) root owned by this user."""
    try:
        os.mkdir(path, 0o700)
    except FileExistsError:
        pass
    except OSError:
        return False
    if not IS_WINDOWS:
        if not _owned_dir(path):
            return False
        try:
            os.chmod(path, 0o700)
        except OSError:
            return False
    return os.path.isdir(path) and os.access(path, os.W_OK)


def _trusted_checkout(path: str) -> bool:
    """A real directory (never a symlink) that this user owns; ownership is POSIX-only."""
    if os.path.islink(path) or not os.path.isdir(path):
        return False
    return IS_WINDOWS or _owned_dir(path)


@functools.lru_cache(maxsize=None)
def cache_base() -> str | None:
    configured = os.environ.get("CE_PACKS_CACHE_ROOT")
    if configured:
        root = os.path.abspath(configured)
        os.makedirs(root, exist_ok=True)
        return root
    if IS_WINDOWS:
        base = os.environ.get("LOCALAPPDATA") or tempfile.gettempdir()
        root = os.path.join(base, "compound-engineering-packs")
        return root if _private_root_usable(root) else None
    if _EFFECTIVE_UID is None:
        return None
    for base in ("/tmp", os.environ.get("TMPDIR") or "/tmp"):
        root = os.path.join(base, f"compound-engineering-{_EFFECTIVE_UID}")
        if _private_root_usable(root):
            packs = os.path.join(root, "ce-packs")
            if _private_root_usable(packs):
                return packs
    return None


# --- minimal YAML reader for the documented uses: subset ---------------------

def _strip_comment(line: str) -> str:
    """Drop a trailing comment (a # preceded by whitespace, outside quotes).

    A quote toggles quoted state only when it opens a value (start of line or
    after `: `/`- `/`[`/`,`) or closes one it opened -- a mid-word apostrophe
    (``it's``) is ordinary content and must not absorb a later comment.
    """
    out, quote = [], ""
    for i, ch in enumerate(line):
        prev = line[i - 1] if i else " "
        if quote:
            if ch == quote:
                quote = ""
        elif ch in "'\"" and prev in " \t[,:":
            quote = ch
        elif ch == "#" and prev in " \t":
            break
        out.append(ch)
    return "".join(out).rstrip()


def _scalar(raw: str):
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "'\"":
        return raw[1:-1]
    if raw.lower() in ("true", "false"):
        return raw.lower() == "true"
    return raw


def _parse_value(raw: str):
    raw = raw.strip()
    if raw.startswith("[") and raw.endswith("]"):
        inner = raw[1:-1].strip()
        return [] if not inner else [_scalar(part) for part in inner.split(",")]
    return _scalar(raw)


def parse_entries_block(path: str, errors: list, block: str) -> list:
    if not os.path.isfile(path):
        return []
    with open(path, encoding="utf-8-sig", errors="replace") as fh:
        lines = fh.read().splitlines()
    entries, in_block, current, pending_list_key = [], False, None, None
    for lineno, raw in enumerate(lines, 1):
        line = _strip_comment(raw)
        if not line.strip():
            continue
        indent = len(line) - len(line.lstrip())
        if indent == 0 and not (in_block and line.lstrip().startswith("-")):
            # A new top-level key ends the block; a zero-indent list item
            # (`- source: ...`) is still part of it -- YAML allows both styles.
            key, sep, rest = line.partition(":")
            in_block = bool(sep) and key.strip() == block and rest.strip() in ("", "[]")
            if sep and key.strip() == block and not in_block:
                errors.append(
                    f"{os.path.basename(path)}:{lineno}: `{block}:` must be a block list of"
                    f" `- source: ...` entries (got `{line.strip()}`)"
                )
            current, pending_list_key = None, None
            continue
        if not in_block:
            continue
        stripped = line.strip()
        loc = f"{os.path.basename(path)}:{lineno}"
        if stripped.startswith("- ") or stripped == "-":
            body = stripped[1:].strip()
            if pending_list_key and current is not None and ":" not in body:
                current[pending_list_key].append(_scalar(body))
                continue
            current, pending_list_key = {"_origin": os.path.basename(path), "_line": lineno}, None
            entries.append(current)
            if body:
                if ":" not in body:
                    errors.append(f"{loc}: unrecognized {block} entry `{stripped}` -- expected `key: value`")
                    continue
                key, _, val = body.partition(":")
                _set_key(current, key.strip(), val, loc, errors, block)
            continue
        if current is None:
            errors.append(f"{loc}: unrecognized line under {block}: `{stripped}` -- expected a `- source: ...` entry")
            continue
        if ":" not in stripped:
            errors.append(f"{loc}: unrecognized line under {block}: `{stripped}` -- expected `key: value`")
            continue
        key, _, val = stripped.partition(":")
        key = key.strip()
        if val.strip() == "" and key in LIST_KEYS:
            current[key] = []
            pending_list_key = key
            continue
        pending_list_key = None
        _set_key(current, key, val, loc, errors, block)
    return entries


def _is_stack_entry(entry: dict) -> bool:
    return "modules" in entry


def _set_key(entry: dict, key: str, raw_val: str, loc: str, errors: list, block: str) -> None:
    if key not in KNOWN_KEYS:
        errors.append(f"{loc}: unknown {block} entry key `{key}:` -- accepted keys: {', '.join(sorted(KNOWN_KEYS))}")
        return
    entry[key] = _parse_value(raw_val)


# --- git ---------------------------------------------------------------------

@functools.lru_cache(maxsize=None)
def _git_env() -> dict:
    env = dict(os.environ)
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_ASKPASS"] = env.get("GIT_ASKPASS") or "true"
    ssh = env.get("GIT_SSH_COMMAND") or "ssh"
    if "BatchMode" not in ssh:
        env["GIT_SSH_COMMAND"] = ssh + " -o BatchMode=yes"
    return env


def _run_git(args: list, cwd: str | None = None):
    return subprocess.run(
        ["git", *args], cwd=cwd, env=_git_env(), timeout=GIT_TIMEOUT,
        capture_output=True, text=True,
    )


def resolve_git_source(url: str, ref: str, warnings: list, label: str) -> str | None:
    """Return the cached checkout dir for url@ref, cloning on miss. None = warn+skip."""
    if shutil.which("git") is None:
        warnings.append(f"{label}: git binary not found; source skipped")
        return None
    base = cache_base()
    if base is None:
        warnings.append(f"{label}: no writable cache root for git sources; source skipped")
        return None
    key = hashlib.sha256(f"{url}\n{ref}".encode()).hexdigest()
    dest = os.path.join(base, key)
    if os.path.lexists(dest):
        if _trusted_checkout(dest):
            return dest
        warnings.append(f"{label}: cached checkout {dest} is a symlink or not owned by this user; refetching")
        # rmtree refuses to follow a symlink (and ignores a plain file); unlink
        # those explicitly so a planted link is removed, never its target.
        shutil.rmtree(dest, ignore_errors=True)
        if os.path.islink(dest) or os.path.isfile(dest):
            try:
                os.unlink(dest)
            except OSError:
                pass
        if os.path.lexists(dest):
            warnings.append(f"{label}: cannot replace untrusted cached checkout {dest}; source skipped")
            return None
    tmp = tempfile.mkdtemp(prefix=f"{key}.part-", dir=base)
    try:
        try:
            proc = _run_git(["clone", "--quiet", "--depth", "1", "--no-recurse-submodules",
                             "--branch", ref, "--end-of-options", url, tmp])
        except subprocess.TimeoutExpired:
            warnings.append(f"{label}: git clone timed out after {int(GIT_TIMEOUT)}s; source skipped")
            return None
        if proc.returncode != 0:
            # tag/branch clone failed -- retry treating ref as a commit sha
            try:
                fetched = (
                    _run_git(["init", "--quiet", tmp]).returncode == 0
                    and _run_git(["fetch", "--quiet", "--depth", "1", "--end-of-options", url, ref], cwd=tmp).returncode == 0
                    and _run_git(["checkout", "--quiet", "FETCH_HEAD"], cwd=tmp).returncode == 0
                )
                if not fetched:
                    warnings.append(f"{label}: cannot fetch `{ref}` from {url}; source skipped")
                    return None
            except subprocess.TimeoutExpired:
                warnings.append(f"{label}: git fetch timed out after {int(GIT_TIMEOUT)}s; source skipped")
                return None
        if not os.path.lexists(dest):
            try:
                os.replace(tmp, dest)
            except OSError:
                # Expected when another resolver published the same key
                # concurrently; anything else leaves no checkout to return.
                if not os.path.lexists(dest):
                    warnings.append(f"{label}: could not publish the clone to {dest}; source skipped")
                    return None
        if _trusted_checkout(dest):
            return dest
        warnings.append(
            f"{label}: cached checkout {dest} appeared during the clone and is a symlink or not owned by this user; source skipped"
        )
        return None
    finally:
        if os.path.isdir(tmp):
            shutil.rmtree(tmp, ignore_errors=True)


# --- pack enumeration --------------------------------------------------------

_FRONTMATTER_KEYS = ("title:", "applies_when:")
_FRONTMATTER_CAP = 64 * 1024  # frontmatter must close within this many characters
# A pack's README is its description, never a rule, whatever frontmatter it
# carries: it is not published, not reported as skipped, and not counted. The
# one key read from it is `extends:`.
_README = "readme.md"


@functools.lru_cache(maxsize=None)
def _frontmatter(path: str) -> tuple | None:
    """The lines between the file's opening `---` and the `---` line that closes
    it within the cap; None when the file has no such block or cannot be read.
    A UTF-8 BOM is not part of the content."""
    try:
        with open(path, encoding="utf-8-sig", errors="replace") as fh:
            lines = fh.read(_FRONTMATTER_CAP).splitlines()
    except OSError:
        return None
    if not lines or lines[0].strip() != "---":
        return None
    for end, line in enumerate(lines[1:], 1):
        if line.strip() == "---":
            return tuple(lines[1:end])
    return None


@functools.lru_cache(maxsize=None)
def _is_knowledge_file(path: str) -> bool:
    """True when the file's frontmatter carries `title:` and `applies_when:`."""
    lines = _frontmatter(path)
    if lines is None:
        return False
    fm = "\n".join(lines)
    return all(re.search(rf"^\s*{re.escape(k)}", fm, re.MULTILINE) for k in _FRONTMATTER_KEYS)


def _contained_md_files(directory: str, boundary: str, escaped: list) -> list:
    """Paths of the `.md` entries directly under `directory`, minus its README,
    whose real path stays within `boundary` (a realpath). An entry that links
    outside it is appended to `escaped` and never opened, so a pack cannot read
    files off the user's machine."""
    try:
        names = sorted(os.listdir(directory))
    except OSError:
        return []
    files = []
    for name in names:
        if not name.endswith(".md") or name.lower() == _README:
            continue
        child = os.path.join(directory, name)
        if _within(os.path.realpath(child), boundary):
            files.append(child)
        else:
            escaped.append(child)
    return files


def _contained_child_dirs(directory: str, boundary: str, escaped: list) -> list:
    """`(name, path)` of the non-hidden directories directly under `directory`
    whose real path stays within `boundary`; one that links outside it is
    appended to `escaped` and never entered."""
    try:
        names = sorted(os.listdir(directory))
    except OSError:
        return []
    dirs = []
    for name in names:
        child = os.path.join(directory, name)
        if name.startswith(".") or not os.path.isdir(child):
            continue
        if _within(os.path.realpath(child), boundary):
            dirs.append((name, child))
        else:
            escaped.append(child)
    return dirs


def _has_knowledge_files(directory: str, boundary: str, escaped: list) -> bool:
    return any(_is_knowledge_file(f) for f in _contained_md_files(directory, boundary, escaped))


def _escaping_links(root: str, boundary: str) -> list:
    """Symlinks anywhere under `root` (walked without following links) whose real
    path leaves `boundary`, sorted. Only a link can leave: every other entry sits
    under `root`, which is already inside the boundary."""
    leaks = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        for name in dirnames + filenames:
            child = os.path.join(dirpath, name)
            if os.path.islink(child) and not _within(os.path.realpath(child), boundary):
                leaks.append(child)
    return sorted(leaks)


def enumerate_packs(source_root: str, boundary: str, escaped: list, self_name: str | None = None) -> dict:
    """Map published pack id -> dir. Immediate children only; self = single pack.

    `boundary` is the realpath every child directory and rule file must stay
    within (the git checkout, the repository, or the source root itself); a
    child that links outside it is recorded in `escaped` and skipped. Symlinks
    that stay inside the boundary are ordinary content.
    """
    if _has_knowledge_files(source_root, boundary, escaped):
        name = self_name or os.path.basename(os.path.abspath(source_root))
        return {name: source_root}
    return {
        name: child
        for name, child in _contained_child_dirs(source_root, boundary, escaped)
        if _has_knowledge_files(child, boundary, escaped)
    }


def nested_rule_shaped(pack_dir: str, boundary: str) -> tuple:
    """`(total, subdirs)`: how many rule-shaped files sit in the immediate
    subdirectories of `pack_dir`, and which subdirectories hold them. Scans one
    level down only, inside `boundary`, so the pack's data is never walked.
    Subdirectories are storage, so these files are counted, never published."""
    hits, total = [], 0
    for name, child in _contained_child_dirs(pack_dir, boundary, []):
        count = sum(1 for f in _contained_md_files(child, boundary, []) if _is_knowledge_file(f))
        if count:
            hits.append(name)
            total += count
    return total, hits


def nested_rules_warning(pack_id: str, pack_dir: str, boundary: str) -> str | None:
    """The warning for a pack directory with no rule at its top level whose
    subdirectories hold rule-shaped files: it registers, yet nothing can ever be
    discovered. None when the subdirectories hold none. The caller establishes
    that the top level is empty of rules; a pack with top-level rules keeps its
    nested files as storage and gets `nested_rule_shaped` instead."""
    total, hits = nested_rule_shaped(pack_dir, boundary)
    if not hits:
        return None
    where = ", ".join(f"`{name}/`" for name in hits)
    return (
        f"pack `{pack_id}` has {total} rule-shaped file(s) under {where} that discovery"
        " never reads -- move rules to the pack's top level (see https://everyinc.github.io/compound-engineering-plugin/guides/packs/, Pack layout)"
    )


# --- rule status and evidence ------------------------------------------------

# The accepted `status` values, each with what it adds to the rule's citation.
_STATUS_CITATION = {"settled": "", "working-rule": ", working rule"}
_QUOTE_CAP = 40  # characters of pack-authored text quoted inside one warning
# The one statement of how a consumer cites and applies what `rules` and
# `withheld` report; printed as `citation_rule` whenever a root carries either.
CITATION_RULE = (
    "Cite a rule listed under `rules` by its `citation`: follow a working rule as"
    " current practice and say that it is one, state a settled rule flatly, and"
    " never apply or cite a file listed under `withheld`."
)


def _text(raw: str) -> str:
    """A frontmatter value as plain text: trimmed, without its surrounding quotes."""
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in "'\"":
        return raw[1:-1].strip()
    return raw


def _one_line(text: str) -> str:
    """Pack-authored text made safe to quote in a warning: printable characters
    only, no backtick, whitespace collapsed, cut at the cap."""
    flat = " ".join("".join(ch if ch.isprintable() and ch != "`" else " " for ch in text).split())
    return flat if len(flat) <= _QUOTE_CAP else flat[:_QUOTE_CAP] + "..."


_TOP_LEVEL_KEY = re.compile(r"^([A-Za-z_][\w-]*)\s*:(?:\s+(.*))?$")


def _evidence_entries(raw: str, following: list) -> list:
    """The entries of an `evidence:` value, as written. A flow list is split on
    every comma and may close on a later line; one that reaches another
    top-level key without closing lists nothing. An empty value takes the block
    list on the lines that follow. Anything else is one entry."""
    if raw.startswith("["):
        for line in following:
            if raw.endswith("]") or _TOP_LEVEL_KEY.match(line):
                break
            raw += " " + line.strip()
        return [_text(part) for part in raw[1:-1].split(",")] if raw.endswith("]") else []
    if raw:
        return [_text(raw)]
    entries = []
    for line in following:
        item = line.strip()
        if item != "-" and not item.startswith("- "):
            break
        entries.append(_text(item[1:]))
    return entries


def _rule_fields(path: str) -> tuple:
    """`(status, evidence)` from the top-level `status:` and `evidence:` keys of
    a rule's frontmatter: the status as written ("" when absent or empty) and
    the non-empty evidence entries. Every top-level `status:` line is read
    whatever the evidence value around it looks like, so a malformed list can
    never hide a status."""
    lines = [line for line in map(_strip_comment, _frontmatter(path) or ()) if line.strip()]
    status, evidence = "", []
    for i, line in enumerate(lines):
        match = _TOP_LEVEL_KEY.match(line)
        if not match:
            continue
        key, raw = match.group(1), (match.group(2) or "").strip()
        if key == "status":
            status = _text(raw)
        elif key == "evidence":
            evidence = _evidence_entries(raw, lines[i + 1:])
    return status, [entry for entry in evidence if entry]


def _evidence_stays_in_pack(entry: str, real_pack: str) -> bool:
    """False only for an evidence entry that names a local path which is
    absolute or whose resolved location is outside the pack; a `file:` URL is
    such a path in another spelling. Any other URL (`scheme://`) and an id (no
    path separator, no leading `.` or `~`) always pass. The path is resolved
    through symlinks and never opened, so it need not exist."""
    if re.match(r"^file:", entry, re.IGNORECASE):
        return False
    if re.match(r"^[A-Za-z][A-Za-z0-9+.-]*://", entry):
        return True
    posix = entry.replace("\\", "/")
    if "/" not in posix and not posix.startswith((".", "~")):
        return True
    if posix.startswith(("/", "~")) or re.match(r"^[A-Za-z]:", posix):
        return False
    try:
        return _within(os.path.realpath(os.path.join(real_pack, posix)), real_pack)
    except (OSError, ValueError):
        return False


def rule_report(pack_id: str, pack_dir: str, boundary: str, label: str, warnings: list) -> dict:
    """The `rules` and `withheld` keys for one published pack's root, each
    present only when it has something to list, so a pack whose rules declare
    neither `status` nor `evidence` adds nothing. Appends one warning per
    withheld file and per dropped evidence entry."""
    real_pack = os.path.realpath(pack_dir)
    rules, withheld = [], []
    for child in _contained_md_files(pack_dir, boundary, []):
        if not _is_knowledge_file(child):
            continue
        name = os.path.basename(child)
        status, declared = _rule_fields(child)
        if status and status not in _STATUS_CITATION:
            withheld.append(name)
            warnings.append(
                f"{label}: pack file `{pack_id}/{name}` is not published as a rule --"
                f" `status: {_one_line(status)}` is not `settled` or `working-rule`;"
                " an undecided question belongs in the pack's `README.md`, not in a rule"
            )
            continue
        evidence = []
        for entry in declared:
            if _evidence_stays_in_pack(entry, real_pack):
                evidence.append(entry)
            else:
                warnings.append(
                    f"{label}: dropped evidence `{_one_line(entry)}` from pack file `{pack_id}/{name}`"
                    " -- an evidence path must be relative and stay inside the pack"
                )
        if not status and not evidence:
            continue
        rule = {"file": name}
        if status:
            rule["status"] = status
        if evidence:
            rule["evidence"] = evidence
        rule["citation"] = f"(pack: {pack_id}, {name}{_STATUS_CITATION.get(status, '')})"
        rules.append(rule)
    report = {}
    if rules:
        report["rules"] = rules
    if withheld:
        report["withheld"] = withheld
    return report


# --- entry resolution --------------------------------------------------------

def _entry_label(entry: dict) -> str:
    return f"{entry.get('_origin', 'config')}:{entry.get('_line', '?')}"


def _entry_shape_ok(entry: dict, label: str, errors: list) -> bool:
    """I/O-free checks on one parsed entry: `source:` present, and the scalar
    keys actually scalar. False after appending the error."""
    for key in SCALAR_KEYS:
        val = entry.get(key)
        if val is not None and not isinstance(val, str):
            errors.append(f"{label}: `{key}:` must be a single string (got {val!r})")
            return False
    if not entry.get("source"):
        errors.append(f"{label}: entry has no `source:`")
        return False
    return True


def resolve_entry(entry: dict, repo_root: str, roots: list, warnings: list, errors: list) -> None:
    label = _entry_label(entry)
    if not _entry_shape_ok(entry, label, errors):
        return
    source, ref, sub_path = entry["source"], entry.get("ref"), entry.get("path")

    tree = _TREE_URL_RE.match(source)
    if tree:
        t_ref, t_path = tree.group("ref"), tree.group("path") or ""
        if isinstance(ref, str) and ref != t_ref:
            errors.append(f"{label}: tree URL pins ref `{t_ref}` but entry says `ref: {ref}` -- remove one")
            return
        if isinstance(sub_path, str) and sub_path.strip("/") != t_path.strip("/"):
            errors.append(f"{label}: tree URL path `{t_path}` conflicts with `path: {sub_path}` -- remove one")
            return
        source, ref, sub_path = tree.group("base"), t_ref, t_path or None

    if _is_git_url(source):
        if not isinstance(ref, str) or not ref:
            errors.append(f"{label}: git source `{source}` requires `ref:` (tag, sha, or branch)")
            return
        if ref.startswith("-") or source.startswith("-"):
            errors.append(f"{label}: git source/ref may not begin with `-`")
            return
        checkout = resolve_git_source(source, ref, warnings, label)
        if checkout is None:
            if tree:
                warnings.append(
                    f"{label}: if the branch name contains `/`, tree-URL parsing splits it wrong -- use explicit `ref:` and `path:` fields"
                )
            return
        git_meta = {"url": source, "ref": ref}
        source_root = os.path.join(checkout, sub_path) if sub_path else checkout
        real_root, real_checkout = os.path.realpath(source_root), os.path.realpath(checkout)
        if not _within(real_root, real_checkout):
            errors.append(f"{label}: path `{sub_path}` escapes the source checkout")
            return
        source_root, boundary = real_root, real_checkout
        if not os.path.isdir(source_root):
            errors.append(f"{label}: path `{sub_path}` does not exist in {source}@{ref}")
            return
    else:
        git_meta = None
        if ref is not None:
            errors.append(f"{label}: `ref:` is only valid on git sources; path sources are read live")
            return
        if sub_path is not None:
            errors.append(f"{label}: `path:` is only valid on git sources; point `source:` at the directory instead")
            return
        expanded = os.path.expanduser(source)
        if os.path.isabs(expanded):
            source_root = os.path.realpath(expanded)
            boundary = source_root
        else:
            source_root = os.path.realpath(os.path.join(repo_root, expanded))
            repo_real = os.path.realpath(repo_root)
            if not _within(source_root, repo_real) or _within(source_root, os.path.join(repo_real, ".git")):
                errors.append(f"{label}: repo-relative source `{source}` resolves outside the repository")
                return
            boundary = repo_real
        if not os.path.isdir(source_root):
            errors.append(f"{label}: source directory `{source}` does not exist")
            return

    if git_meta:
        # Display name for a single-pack git source: the path: subfolder's
        # basename, else the URL's last path segment (never the cache key).
        tail = (sub_path or source).rstrip("/").rsplit("/", 1)[-1]
        self_name = re.sub(r"\.git$", "", tail.split(":")[-1]) or None
    else:
        self_name = None
    escaped = []
    published = enumerate_packs(source_root, boundary, escaped, self_name)
    for link in escaped:
        warnings.append(
            f"{label}: skipped `{os.path.relpath(link, source_root)}` in `{source}` -- it links outside the source"
        )
    if not published:
        warnings.append(f"{label}: source `{source}` publishes no packs (no directories with valid knowledge files)")
        # Each child directory is a would-be pack with no top-level rule (one
        # with a rule would have published); say when its rules sit one level
        # too deep, so the author learns why nothing published.
        for name, child in _contained_child_dirs(source_root, boundary, []):
            nested = nested_rules_warning(name, child, boundary)
            if nested:
                warnings.append(f"{label}: {nested}")
        return

    selection = entry.get("pack")
    if selection is None:
        selected = dict(published)
    else:
        wanted = selection if isinstance(selection, list) else [selection]
        if not wanted:
            warnings.append(f"{label}: `pack:` lists no ids; nothing installed from `{source}`")
            return
        missing = [w for w in wanted if w not in published]
        if missing:
            errors.append(
                f"{label}: pack id(s) {', '.join(map(str, missing))} not published by `{source}`"
                f" -- available: {', '.join(sorted(published)) or 'none'}"
            )
            return
        selected = {w: published[w] for w in wanted}

    override = entry.get("id")
    if override is not None:
        if len(selected) != 1:
            errors.append(f"{label}: `id:` override requires the entry to install exactly one pack")
            return
        selected = {str(override): next(iter(selected.values()))}

    for pack_id, pack_dir in selected.items():
        publish_pack(pack_id, pack_dir, boundary, label, git_meta, roots, warnings, errors)


def publish_pack(pack_id: str, pack_dir: str, boundary: str, label: str, git_meta: dict | None,
                 roots: list, warnings: list, errors: list) -> bool:
    """Append one pack's root, or refuse the pack with one error. True when it
    was published. `git_meta` is the `url` and `ref` of a git source."""
    # Consumers list the pack directory themselves, so a link that leaves
    # the source anywhere inside it would let pack content read files off
    # the user's machine: refuse the whole pack. (Top-level escapes were
    # already named as skipped during enumeration.)
    leaks = _escaping_links(pack_dir, boundary)
    if leaks:
        names = ", ".join(f"`{os.path.relpath(p, pack_dir)}`" for p in leaks)
        refusal = f"{label}: pack `{pack_id}` not published -- {names} link(s) outside the source"
        if refusal not in errors:  # one entry can reach a pack by name and through `extends`
            errors.append(refusal)
        return False
    for child in _contained_md_files(pack_dir, boundary, []):
        name = os.path.basename(child)
        if os.path.isfile(child) and not _is_knowledge_file(child):
            warnings.append(
                f"{label}: skipped pack file `{pack_id}/{name}` (missing `title`/`applies_when` frontmatter)"
            )
    # A published pack has a rule at its top level, so rule-shaped files in
    # its subdirectories are storage: counted for the health report, not warned.
    nested_total, _ = nested_rule_shaped(pack_dir, boundary)
    root = {"id": pack_id, "dir": pack_dir, "nested_rule_shaped": nested_total,
            "_label": label, "_boundary": boundary, "_git_meta": git_meta}
    if git_meta:
        root.update(git_meta)
    root.update(rule_report(pack_id, pack_dir, boundary, label, warnings))
    roots.append(root)
    return True


# --- extending a pack --------------------------------------------------------

# A pack id as `extends:` may name it. Only ever compared with a listed name.
# The length is capped because messages repeat it whole.
_PACK_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
# How a consumer reads two packs of which one extends the other; printed in
# `citation_rule` whenever a root carries `extends`. It is fixed text: the ids
# stay in the roots, so no pack-authored text enters a sentence that is followed.
EXTENDS_RULE = (
    "A root's `extends` names the pack it builds on, which may itself build on another."
    " Where a rule of the extending pack and a rule of a pack it builds on both apply to the"
    " work, each by its own `applies_when`, and disagree on a point, follow and cite the"
    " extending pack's rule on that point, whatever the `status` of either, and never report"
    " the work for breaking the other on that point. Everything else still holds, including"
    " the rest of a rule overridden on one point."
)


def _extended_id(root: dict, errors: list) -> str | None:
    """The pack id that `extends:` names in the frontmatter of a pack's README.
    None when the key is absent, and when it names anything but one id, which
    is an error."""
    pack_dir = root["dir"]
    readme = next((name for name in sorted(os.listdir(pack_dir)) if name.lower() == _README), None)
    lines = _frontmatter(os.path.join(pack_dir, readme)) if readme else None
    keys = [_TOP_LEVEL_KEY.match(_strip_comment(line)) for line in lines or ()]
    named = [_text(key.group(2) or "") for key in keys if key and key.group(1) == "extends"]
    if not named:
        return None
    if len(named) == 1 and _PACK_ID.fullmatch(named[0]):
        return named[0]
    errors.append(
        f"{root['_label']}: `extends:` in the README.md of pack `{root['id']}` must name one pack id"
        f" on its line (got `{_one_line(', '.join(named))}`)"
    )
    return None


def _pack_beside(root: dict, pack_id: str) -> str | None:
    """The pack folder named `pack_id` directly beside `root`'s own folder.
    Only a folder inside the source is listed: the one around a source that is
    itself a pack holds whatever else the machine keeps there."""
    home, boundary = os.path.dirname(root["dir"]), root["_boundary"]
    if not _within(os.path.realpath(home), boundary):
        return None
    for name, child in _contained_child_dirs(home, boundary, []):
        if name == pack_id and _has_knowledge_files(child, boundary, []):
            return child
    return None


def follow_extends(roots: list, empty: list, warnings: list, errors: list) -> None:
    """Load the pack each root extends when it lies beside it, then set
    `extends` on the root to the id of the pack it is linked to. Loading comes
    first for every root, so a parent that a later root brings along is found
    too. `empty` names the entries that resolved to no pack this run. A pack
    whose link cannot be followed stays loaded without it, and one message says
    why."""
    def loaded(directory):
        real = os.path.realpath(directory)
        return next((r for r in roots if os.path.realpath(r["dir"]) == real), None)

    declared, wanted = {root["id"] for root in roots}, []
    for root in roots:  # grows: a pack that is brought along is followed in turn
        try:
            pack_id = _extended_id(root, errors)
            if pack_id is None:
                continue
            beside = _pack_beside(root, pack_id)
            if beside and pack_id not in declared and not loaded(beside):
                holder = next((r for r in roots if r["id"] == pack_id), None)
                if holder:  # the app declared neither, so nothing says which one it means
                    errors.append(
                        f"{root['_label']}: pack `{root['id']}` extends `{pack_id}` in {beside}, but another pack"
                        f" is loaded under that id from {holder['dir']} -- declare one of the two with its own `id:`"
                    )
                    continue
                if not publish_pack(pack_id, beside, root["_boundary"], root["_label"],
                                    root["_git_meta"], roots, warnings, errors):
                    continue
                if empty:  # one of those entries may be the app's own choice for this id
                    warnings.append(
                        f"{root['_label']}: pack `{root['id']}` extends `{pack_id}`, loaded from {beside}; no pack came"
                        f" from {', '.join(empty)}, so if that was to give `{pack_id}`, this one stands in for it"
                    )
            wanted.append((root, pack_id, beside))
        except Exception as exc:  # one pack's surprise is that pack's error, not everyone's
            errors.append(f"{root['_label']}: unexpected error following `extends` of pack `{root['id']}`: {exc}")

    by_id = {root["id"]: root for root in roots}
    for root, pack_id, beside in wanted:
        says = f"{root['_label']}: pack `{root['id']}` extends `{pack_id}`"
        parent = loaded(beside) if beside else None
        if parent is None and pack_id in by_id:
            parent = by_id[pack_id]
            if beside:
                warnings.append(
                    f"{says}: the pack loaded under that id from {parent['dir']} is used, not the one beside it"
                    f" in {beside} -- rename the loaded one with `id:` to use the other"
                )
            elif root["_git_meta"] and not parent["_git_meta"]:
                warnings.append(
                    f"{says}, which is your own pack in {parent['dir']}: where the two disagree, the rules of"
                    f" `{root['id']}` win over yours -- give your pack another `id:` if that is not what you want"
                )
        if parent is not None:
            root["extends"] = parent["id"]
        elif empty:
            warnings.append(f"{says}, which is not loaded this run; no pack came from {', '.join(empty)}")
        else:
            errors.append(
                f"{says}, which is neither beside it in its source nor declared -- declare `{pack_id}`"
                f" under `{USES_KEY}:`, or point `source:` at the folder that holds both"
            )
    _drop_circles(roots, errors)


def _drop_circles(roots: list, errors: list) -> None:
    """Unlink every pack of a circle, with one error. None of them is the
    narrower one, so keeping any link would let declaration order pick the pack
    that wins."""
    by_id = {root["id"]: root for root in roots}
    for root in roots:
        circle, above = [root["id"]], root.get("extends")
        while above is not None and above not in circle:
            circle.append(above)
            above = by_id[above].get("extends")
        if above == root["id"]:
            errors.append(
                f"{root['_label']}: packs extend each other in a circle"
                f" ({' -> '.join(f'`{pack_id}`' for pack_id in [*circle, above])}); none of these links is followed"
            )
            for pack_id in circle:
                del by_id[pack_id]["extends"]


def _emit(declared_only: bool, entries: list, roots: list, warnings: list, errors: list,
          declared: bool | None = None) -> int:
    if declared_only:
        print(json.dumps({"declared": declared, "entries": len(entries), "errors": errors}))
    else:
        out = {"roots": [{k: v for k, v in r.items() if not k.startswith("_")} for r in roots]}
        guidance = [CITATION_RULE] if any("rules" in r or "withheld" in r for r in roots) else []
        if any("extends" in r for r in roots):
            guidance.append(EXTENDS_RULE)
        if guidance:
            out["citation_rule"] = " ".join(guidance)
        out.update({"warnings": warnings, "errors": errors, "entries": len(entries)})
        print(json.dumps(out))
    return 0


def _repo_root() -> str | None:
    """The enclosing checkout's top level: git's answer when git is on PATH,
    otherwise the nearest ancestor of the working directory holding a `.git`
    entry (a directory, or the file a worktree or submodule leaves). None when
    the working directory is not inside a checkout."""
    if shutil.which("git") is not None:
        proc = subprocess.run(["git", "rev-parse", "--show-toplevel"],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        return proc.stdout.strip() if proc.returncode == 0 else None
    current = os.getcwd()
    while True:
        if os.path.lexists(os.path.join(current, ".git")):
            return current
        parent = os.path.dirname(current)
        if parent == current:
            return None
        current = parent


def _main(argv: list) -> int:
    parser = argparse.ArgumentParser(description="Resolve the Compound Packs declared in compound.yaml.")
    parser.add_argument(
        "--declared-only", action="store_true",
        help="parse and shape-check the uses: entries only; no git or cache work",
    )
    args = parser.parse_args(argv)
    warnings, errors, roots, entries = [], [], [], []

    repo_root = _repo_root()
    if repo_root is None:
        warnings.append(f"not inside a git repository; no {SHARED_FILE} to read")
        return _emit(args.declared_only, entries, roots, warnings, errors)
    entries.extend(
        e for e in parse_entries_block(os.path.join(repo_root, SHARED_FILE), errors, USES_KEY)
        if not _is_stack_entry(e)
    )
    cfg_dir = os.path.join(repo_root, ".compound-engineering")
    for name in RETIRED_FILES:
        old_errors: list = []
        if parse_entries_block(os.path.join(cfg_dir, name), old_errors, RETIRED_KEY) or old_errors:
            errors.append(
                f".compound-engineering/{name}: `{RETIRED_KEY}:` is no longer read"
                f" -- move its entries to `{USES_KEY}:` in {SHARED_FILE} at the repository root"
            )

    if args.declared_only:
        for entry in entries:
            _entry_shape_ok(entry, _entry_label(entry), errors)
        return _emit(True, entries, roots, warnings, errors, declared=bool(entries or errors))

    empty = []  # entries that resolved to no pack
    for entry in entries:
        before = len(roots)
        try:
            resolve_entry(entry, repo_root, roots, warnings, errors)
        except Exception as exc:  # one entry's surprise is that entry's error, not everyone's
            errors.append(f"{_entry_label(entry)}: unexpected error resolving entry: {exc}")
        if len(roots) == before:
            empty.append(_entry_label(entry))

    by_id = {}
    final = []
    for root in roots:
        prev = by_id.get(root["id"])
        if prev is not None:
            errors.append(
                f"duplicate pack id `{root['id']}`: {root['_label']} ignored, {prev['_label']} kept"
                " -- rename one with `id:`"
            )
            continue
        by_id[root["id"]] = root
        final.append(root)
    follow_extends(final, empty, warnings, errors)
    return _emit(False, entries, final, warnings, errors)


def main() -> int:
    try:
        return _main(sys.argv[1:])
    except Exception as exc:  # never a traceback: consumers need valid JSON
        print(json.dumps({
            "roots": [], "warnings": [], "errors": [f"packs resolver failed unexpectedly: {exc}"], "entries": 0,
        }))
        return 0


if __name__ == "__main__":
    sys.exit(main())
