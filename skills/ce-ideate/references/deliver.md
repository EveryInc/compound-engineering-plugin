# Deliver

## Write the file

Write it every run, without asking. The extension follows the format `references/output-mode.md` resolved.

- **Directory.** When the subject is this repository, use `<root>/ideation/` and create it if needed. For any other subject, use that folder only if it already exists; if not, read `references/scratch.md`, write into `<scratch-dir>`, and tell the user the file is temporary. Never write into the user's working directory itself.
- **Name.** `YYYY-MM-DD-<topic>-ideation.<ext>`, or `YYYY-MM-DD-open-ideation.<ext>` when the request had no focus. If that path exists and this run is not continuing it, add a number to the name.
- **Content.** Read `references/ideation-sections.md`, then `references/html-rendering.md` or `references/markdown-rendering.md` to match the format.
- **Continuing an earlier file.** Update it in place (`references/output-mode.md` covers a change of format), and add to its ideas and rejections rather than replacing them.
- **If the write fails,** say so and offer another path. Never lose the survivors.

## Report it

Do not reprint the file in the session. Give:

- the counts and the absolute path, as in `Wrote 6 ranked ideas (38 candidates) -> <path>`
- one numbered line per survivor with its title and its complexity
- your top pick, in a sentence

In an interactive session, open an HTML file in the browser when the host can.

## Offer what comes next

Ask "Your ideation is saved to `<path>`. What next?" through the blocking question tool, as `SKILL.md` describes. Say in the question that the user can also stop here, or say `discard` to delete the file. If the answer does not say which idea, or what to work on, ask.

1. **Open or share the file.** Label it with the destination `references/publishing.md` chooses: **Publish a copy to <destination>**, or **Open in browser** for a local HTML file. Leave this option out for a markdown file with no publisher.
2. **Brainstorm one idea with `ce-brainstorm`.**
3. **Discuss or refine the ideas first.**

After the first or third, offer the menu again.

**Open or share.** Follow `references/publishing.md`. The local file stays the record. Title a published copy `Ideation: <topic>`.

**Brainstorm.** Invoke `ce-brainstorm` with the chosen idea's substance, not the whole file and not only a path: `<title> — <description>. Basis: <basis>. Why it matters: <rationale>. Known tradeoffs: <downsides>. (Seeded from ce-ideate: <path>, idea "<title>")`. In a repository it writes a requirements-only unified plan under `<root>/plans/`, and `ce-plan` works from that, so do not skip to `ce-plan`. The format chosen here does not carry over. Outside a software build, ideation can be the end, and a brainstorm only develops the idea further.

**Discuss or refine.** Work on one idea, several, or the whole set, whichever the user means. Rewrite the file only when an idea's content changes. A merge replaces its source ideas with one entry that carries their strongest evidence, and the list is renumbered. Record in the rejection summary anything of substance the merge left out.

**Stop.** Inside a git repository, offer to commit only the ideation file, without a new branch or a push. End with the path.

**Discard.** Only on request, and only for a file this run created: delete it and confirm. An earlier file this run continued stays.
