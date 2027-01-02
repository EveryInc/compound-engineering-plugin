"""Where a repository's run history is.

History is `ledger.jsonl` or `state.json`. It stays where it was begun, whatever the settings become later.
"""
import os
import unicodedata

CHECKOUT = ".context/compound-engineering/afg"
SHARED = "compound-engineering/afg"
HISTORY = ("ledger.jsonl", "state.json")


class TwoHistories(OSError):
    pass


def opens_as(name):
    """What a file system that folds names would open it as."""
    return unicodedata.normalize("NFKC", unicodedata.normalize("NFKC", name).casefold())


def places(main, common):
    """(in the main checkout, in the git common directory). A bare repository has no checkout."""
    return tuple(os.path.join(root, *at.split("/")) if root else None for root, at in ((main, CHECKOUT), (common, SHARED)))


def held(path):
    return bool(path) and any(os.path.lexists(os.path.join(path, n)) for n in HISTORY)


def find(main, common):
    """The folder that holds this repository's history, or None when there is none yet."""
    found = [p for p in places(main, common) if held(p)]
    if len(found) > 1:
        raise TwoHistories(f"run history is in two places, {found[0]} and {found[1]}; a person must keep one")
    return found[0] if found else None


def allowance(main, common):
    """What an allocator writes, in the same place wherever the history is."""
    return os.path.join(places(main, common)[0 if main else 1], "allowance.json")
