# Output format, artifact root, and recent work

Read this before any grounding. It settles the format of this run's ideation file, where it goes, and whether the run continues an earlier one.

## Resolve the format

A run writes HTML (`.html`) or markdown (`.md`), never both. The first of these that names a format decides `OUTPUT_FORMAT`, and a headless run resolves it the same way:

1. **This request.** Either the `output:` shorthand or plain words ("give me this as markdown", "I want a webpage"), matched case-insensitively. It has to be about this document: "ideate on an HTML export feature" names the subject. A value that is neither format, such as `output:pdf`, is ignored, and the final report says `Ignored unknown output: value '<value>', using <resolved_format> instead.` with the format actually resolved.
2. **A preference the user already stated,** earlier in the session, in memory, or in the active instructions, when it is already in your context. Do not open or search instruction files for one. It overrides the config, which is edited less often.
3. **Config.** The first active `ideate_output:` value of `md` or `html`, read as the block below says. A line starting with `#` is a comment, and the shipped template carries a commented `# ideate_output: md` that sets nothing.
4. **Default.** `OUTPUT_FORMAT=html`, because people read these files to choose a direction.

Strip only the literal-prefix tokens `output:` and `mode:` from the request. Any other `<word>:<word>`, such as `feat:`, is part of the subject.

<!-- ce-config-layers:start -->
**Resolve ordinary CE yaml keys from the two repo files.**

- **Read** `<repo-root>/.compound-engineering/config.local.yaml`, then `config.yaml` (`<repo-root>` = `git rev-parse --show-toplevel`). Missing files are skipped. Gitignore does not change resolution.
- **Win** with the first active (non-commented) value. For scalars, empty is unset; an invalid value continues to the next layer, then the skill default. For lists and maps, a present key — including an empty list or map — replaces the whole key.
- **Do not** use this rule for `docs_root` — that key is `config.yaml` only.
<!-- ce-config-layers:end -->

Do not load the rendering references yet; `references/deliver.md` names them when the file is written.

## Resolve the artifact root

Ideation files go under `<root>/ideation/`, and learnings are read from `<root>/solutions/`. Outside a repository there is no `<root>`; skip this section and the next.

<!-- ce-docs-root:start -->
**Resolve the CE artifact root `<root>` before composing any artifact path.**

- **Read** `docs_root` from `<repo-root>/.compound-engineering/config.yaml` only (`<repo-root>` = `git rev-parse --show-toplevel`). Do not read it from `config.local.yaml`. Unset -> `<root>` is `docs`, exactly as before.
- **Validate** a set value: a repo-relative directory whose real, symlink-resolved path stays inside the repo and is neither the repo root nor under `.git/`. Otherwise stop with an error naming `docs_root` and the value -- never fall back to `docs`.
- **Use** `<root>` as the sole artifact location: create it if absent, compose each path as `<root>/<subdir>` with this skill's own subdirectory, and never also read `docs`.
<!-- ce-docs-root:end -->

## Continue recent work

When the subject is this repository, look in `<root>/ideation/` for `*.md` or `*.html` files from the last 30 days whose topic overlaps this request, or, for an open-ended request, one obvious recent file. A file built from tracker issues and one that was not are different topics.

If one fits, ask whether to continue it or start fresh. With nobody to ask, start fresh. To continue, read it, say briefly what it already covers, and update that file, keeping its ideas and rejections. Keep the existing file's format unless this request names another one; then write a new file in that format that carries the earlier ideas and rejections over, and leave the old one in place.
