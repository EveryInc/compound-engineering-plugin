# Instruction audit

**Result:** a verdict for every rule in the instruction file being audited, from the sessions in scope and the repo's own checks, and a candidate for each rule worth removing, correcting, or turning into a check. Placement, approval, the ledger, and the report then run as for any other candidate.

A rule that quietly does nothing never causes friction, so a retro that starts from the sessions never finds it, while every future session keeps paying to read it. This audit starts from the file instead. Session evidence shows whether a rule mattered.

## The file and its rules

Audit the project's root instruction file, the one the harness loads at session start. When it is a symlink or only includes another file, audit the file that holds the rules. When the user named a different instruction file or one rule, audit that. A file outside the repo, such as the user's global instruction file, follows the rules for files outside the repo in `references/approval-and-apply.md`.

List the rules: each instruction, prohibition, or pointer an agent is expected to act on, numbered, with its section and line. Headings, explanation that asks for no action, and examples are not rules. Run `git log` on the file to date each rule: a session that ran before a rule was added says nothing about it. When a rule's date is unclear, such as after the file was reformatted, take the later date.

## Evidence from the sessions

Pass the numbered rule list to each miner with its batch, as `references/candidates-and-proof.md` describes for dispatch. Miners report, per rule, the sessions where the agent followed it (its actions conform, whether or not it said so), needed it (it would have gone wrong without it, or the user or a check corrected it toward the rule), where the rule itself caused friction, and where the work entered the rule's area at all. Combine those reports across batches the way that reference combines friction.

When the user asked only for the audit, tell the miners to look only at the rules, and skip the open search for friction. When they also asked for a retro, do both.

## Evidence from the repo's checks

For each rule, look for a test, lint rule, hook, or CI step that already enforces the same condition. Read the check to confirm it does; a similar name is not evidence. A check that covers only part of a rule enforces only that part; the rest of the rule is graded on its own. Note when it fires: a check that runs before the work lands, such as a pre-commit hook or a CI step that blocks a merge, covers the rule, and one that a person must remember to run does not.

Check each fact a rule states against the current tree, such as a path, a command, or a file it says exists.

## Verdicts

Give each rule one verdict:

- **Mattered:** a session followed it, needed it, or was corrected toward it. It stays in the file unless a check could hold it instead, as the last candidate below describes.
- **Enforced by a check:** a check that fires before the work lands enforces the same condition. Name the check. This verdict holds even when a session was corrected toward the rule, because a correction the check made shows the check working, not the rule.
- **Wrong on the current tree:** a path, command, or fact it states is not true now.
- **No sign it mattered:** sessions in scope worked in the rule's area after it was added, and none followed, needed, or was corrected toward it.
- **Not gradable:** no session in scope reached the rule's area after it was added.

A rule that guards against a harm that reaches beyond the session, such as lost data, an exposed secret, or a change published or force-pushed by mistake, is never proposed for removal because sessions show no sign it mattered. Such harm is rare, so no evidence in a few weeks of sessions does not show the rule is idle. Give it the verdict its evidence supports and keep it.

## Candidates

These verdicts become candidates. Each goes through the bar in SKILL.md and the rest of `references/candidates-and-proof.md` like any other, including the ledger's earlier decisions and the history of deliberate removals:

- **Enforced by a check:** remove the rule, and name the check as what now holds it.
- **Wrong on the current tree:** correct the rule, or remove it when nothing in the repo needs it.
- **No sign it mattered:** remove the rule.
- **Mattered, with a fixed shape a tool can detect:** add the check, then remove the rule, as one item.

For a rule, the cost of keeping it is what every session pays to read it, and removing it is nearly free. The check that could defeat a removal is a session that shows the rule mattered: search the sessions in scope for it before proposing. The success signal for a removal is that later sessions do not show the mistake the rule was there to prevent.

Proposing nothing is a complete audit. The report still gives every rule's verdict, so the user can see what was looked at.
