"""One page for the person who decides: what was done, why they are needed, and how to undo it.

Built from the commit, the gate and the receipts. The agent that did the work adds
pictures and nothing else, so it cannot describe its own work.
"""
import argparse
import html
import os
import re

WHY = {"contract-human": "The contract says a person looks at this kind of work.", "hard-limit": "It touches something only a person may land.",
       "major-update": "It is a major update.", "not-listed": "The contract does not list this work.",
       "not-open-to-author": "The contract does not open this work to its author.", "author-not-trusted": "Its author is not on the trusted list.",
       "origin-not-trusted": "AFG could not verify that all input to this work came from trusted sources.", "draft": "It is still a draft.",
       "guard-failed": "It loosens a check.",
       "level-below-merge": "Its level is below merge, so the branch stays unpublished and only a person may land it.",
       "level-pr": "This work stops at an open pull request, and a person merges it.",
       "terms-missing": "Nobody has said yet how this repository lands changes.",
       "landing-rule-missing": "Others work here too, and nobody has said how this repository lands changes.",
       "landing-rule-changed": "The project changed what it says about landing, so a person confirms it again.",
       "target-merge-unpinned": "It lands on the approved branch, which only a person merges: GitHub pins a merge to the head commit, not to the base."}
PARK_WHY = {"authority": "It is parked for a person to decide.",
            "access": "It is parked because it needs access only a person has.",
            "fact": "It is parked because it needs a fact only a person has."}


def review_result(review):
    if not review:
        return "not done on this version"
    if not review.get("ok"):
        return "did not pass"
    count = review.get("finding_count")
    if type(count) is not int or count < 0:
        return "passed"  # Older receipts did not record the number of findings.
    if count == 0:
        return "clean"
    return f"passed with {count} finding{'s' if count != 1 else ''}"


def build(core, repo, policy, rows, number, sha, shots):
    if number is not None:
        reasons, facts = core.gate(repo, policy, rows, number)
        if "head" not in facts:
            return None, reasons
        head, base = facts["head"], facts["base"]
        title = core.gh_json("pr", "view", str(number), "-R", repo.name, "--json", "title")["title"]
        subject, url, promised = f"pr:{number}", facts["url"], facts.get("promised")
        kind, hard, author = facts.get("kind"), facts["hard_limits"], facts["author"]
        by_hand = facts.get("landing_branch") if "target-merge-unpinned" in reasons else None
        below_merge = False
    else:
        head, base, url, author, by_hand = sha, repo.tip(), None, repo.login, None
        row = next((r for r in reversed(rows) if r["event"] == "adopt" and r.get("sha") == sha), None)
        if not row:
            return None, ["not-adopted"]
        job = core.job_of(rows, row["job"])
        reasons, facts = core.direct_gate(argparse.Namespace(sha=sha, job=row["job"]), repo, policy, rows)
        if "head" not in facts:
            return None, reasons
        title, subject, kind = job["what"], f"direct:{sha}", job.get("kind")
        hard, promised = facts["hard_limits"], facts.get("promised")
        below_merge = "level-below-merge" in reasons
    reasons = list(dict.fromkeys(reasons))
    kinds = core.kinds_of(policy, {"kind": kind}, facts.get("motion") or (number is None and job["motion"]))
    mb = core.git("merge-base", base, head).stdout.strip()
    files, add, cut = [], 0, 0
    for line in core.git("diff", "--numstat", "--no-renames", mb, head).stdout.splitlines():
        a, d, name = line.split("\t", 2)
        add, cut = add + (int(a) if a.isdigit() else 0), cut + (int(d) if d.isdigit() else 0)
        files.append(name)
    checks = []
    t = core.receipt(rows, subject, head, base, "test", checks=core.checks_id(policy), **core.ran_for(policy, kinds))
    checks += [(x["run"], "passes" if x["exit"] == 0 else "FAILS") for x in (t or {}).get("ran", [])] or [("Saved checks", "no recorded results on this version")]
    r = core.receipt(rows, subject, head, base, "review") or core.carried_review(rows, subject, head, base)
    checks.append(("Independent review", review_result(r)))
    for text in core.judged(policy, kinds):
        v = core.receipt(rows, subject, head, base, "rule", rule=core.rule_id(text))
        checks.append((text, ("yes: " if v["ok"] else "NO: ") + v.get("why", "") if v else "not confirmed on this version"))
    due = next((x.get("due") for x in reversed(rows) if x["event"] == "park" and x["item"] in (f"pr:{number}", f"commit:{sha}") and x.get("due")), None)
    item = f"pr:{number}" if number is not None else f"commit:{head}"
    parked = core.park_report(rows, item, head, core.park_lookup(rows))
    park_why = PARK_WHY.get(parked["needs"]) if parked else None
    why_you = [WHY[x] for x in reasons if x in WHY] + ([park_why] if park_why else [])
    terms = policy["contract"]["work"].get(kind) if policy.get("contract") and kind else None
    undoable = not any(w in " ".join(hard) for w in ("migration", "data-deletion", "release"))
    return {"title": title, "subject": subject, "url": url, "head": head, "kind": kind, "author": author, "files": files, "added": add, "removed": cut,
            "why_you": why_you,
            "waiting_for": [x for x in reasons if x not in WHY], "checks": checks, "touches": hard, "shots": shots, "due": due, "by_hand": by_hand,
            "below_merge": below_merge,
            "decider": promised and promised["by"], "late": promised and promised["late"], "examples": (terms or {}).get("examples") or "",
            "undo": f"git revert {'-m 1 ' if policy['autonomous_merge_method'] == 'merge' else ''}<the commit it lands as>" if undoable
            else "If this changes data or publishes something, reverting the code does not undo it."}, []


def render(p):
    e = lambda x: html.escape(str(x))
    li = lambda xs: "".join(f"<li>{e(x)}</li>" for x in xs)
    shown = p["files"][:12]
    rows = "".join(f"<tr><td>{e(a)}</td><td>{e(b)}</td></tr>" for a, b in p["checks"])
    shots = "".join(f"<figure><img src='{e(s)}' alt=''><figcaption>{e(n)}</figcaption></figure>" for n, s in p["shots"])
    due = f"<p><b>By {e(p['due'][:10])}</b>{', then ' + e(p['late']) + ' is told' if p['late'] else ''}</p>" if p["due"] else ""
    link = f"<p><a href='{e(p['url'])}'>Open the pull request</a></p>" if p["url"] else ""
    if p.get("by_hand"):
        yes = (f"Yes: check that its base is still {e(p['by_hand'])}, then merge it yourself"
               f"{' once the above is settled' if p['waiting_for'] else ''}. Nothing here merges it for you.")
    elif p.get("below_merge"):
        yes = (f"Yes: the branch stays unpublished, so land it yourself"
               f"{' once the above is settled' if p['waiting_for'] else ''}. "
               "A yes in a session cannot raise a level; nothing here lands it for you.")
    else:
        yes = f"Yes: say so in a session{', and it lands once the above is settled' if p['waiting_for'] else ' and it lands'}."
    return f"""<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>{e(p['title'])}</title>
<style>:root{{color-scheme:light dark}}body{{font:17px/1.5 system-ui,sans-serif;max-width:680px;margin:40px auto;padding:0 20px}}h1{{font-size:27px;line-height:1.25;margin:0}}
h2{{font-size:17px;margin:26px 0 6px}}.why{{background:#9ce5f5;color:#121212;padding:12px 16px;border-radius:8px;margin:18px 0}}.why ul{{margin:4px 0 0;padding-left:20px}}
table{{width:100%;border-collapse:collapse}}td{{padding:6px 0;border-bottom:1px solid #8885;vertical-align:top}}td+td{{text-align:right;padding-left:16px}}
figure{{margin:8px 0}}img{{max-width:100%;border:1px solid #8885;border-radius:8px}}code{{word-break:break-word}}</style>
<h1>{e(p['title'])}</h1><p>{e(p['kind'] or 'Work')}, by {e(p['author'])}. {len(p['files'])} file{'s' if len(p['files']) != 1 else ''}, {p['added']} added, {p['removed']} removed.</p>
<div class="why"><b>Why you</b><ul>{li(p['why_you'] or (['It is not ready yet.'] if p['waiting_for'] else ['Nothing needs you: it can land.']))}</ul></div>{due}
{f"<h2>What good looks like</h2><p>{e(p['examples'])}</p>" if p['examples'] else ""}{f"<h2>Before and after</h2>{shots}" if shots else ""}
<h2>What the repository checked</h2><table>{rows}</table>
<h2>Off limits that it touches</h2><ul>{li(p['touches'] or ['None'])}</ul>
<h2>Files</h2><ul>{li(shown + ([f"and {len(p['files']) - 12} more"] if len(p['files']) > 12 else []))}</ul>
<h2>If you are wrong</h2><p><code>{e(p['undo'])}</code></p>{link}
{f"<h2>Still missing before it can land</h2><ul>{li(p['waiting_for'])}</ul>" if p['waiting_for'] else ""}
<h2>Yes or no</h2><p>{yes} No: name the rule it misses. When no rule says it, write one, and it holds next time.</p>
"""


def write(core, repo, p):
    d = os.path.join(core.store_dir(repo), "pages")
    os.makedirs(d, exist_ok=True)
    path = os.path.join(d, re.sub(r"[^A-Za-z0-9]+", "-", p["subject"])[:60] + ".html")
    with open(path, "w", encoding="utf-8") as f:
        f.write(render(p))
    return path
