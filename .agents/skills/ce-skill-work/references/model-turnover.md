# When a model ships or the supported models change

Skills are written for the models in `tests/skill-eval-cell/models.ts`. That table has one entry per model family, as its host CLI names it, with two models: the **frontier**, which skills are tuned on, and the **floor**, the least capable model people are expected to run a session on, which every skill must still work on. A cheaper model that a skill only delegates to or falls back on is not a floor, however often it is used. A model release matters to skill prose only when it changes an entry. This procedure works out which entry a release would change, and says what to run once the maintainer has decided it changes.

**Outcome:** the table names the models people actually run the plugin on; every skill still holds on each floor; prose that worked against a new frontier is removed or restated wherever the floors allow it; lines that only compensated for a model no longer supported are gone; and every model id pinned in a script or config is one its CLI still offers.

**Done:** the report names the release, the entry that changed or the reason none did, each batch with its hosts, models, and results, and the edits that followed. "No skill changed" is a complete result and the usual one.

A release is never a reason to add a model's name, or a branch for one model, to a skill. What differs by model goes where the model is chosen: the calling script, a `.compound-engineering/config.yaml` key, or the harness's own settings.

## Decide which entry changes

The maintainer decides whether an entry changes. The evidence is what people run, such as the harness's default model and the vendor's deprecation notice. A release date alone changes nothing. When the maintainer has not said the supported models changed, report the entry you would change and the evidence, do "Pinned ids", and stop there. When they have, their word settles which case below applies.

| The release | Table change | Then |
|---|---|---|
| A stronger model becomes the one a family's users commonly run | That family's `frontier` | "Frontier changed" |
| The least capable model people run the family's sessions on is replaced, or its generation falls out of common use | That family's `floor` | "Floor changed" |
| A model people do not commonly run yet, a model between the two, a cheaper model used only for delegated or fallback work, a variant, or a price change | None | Nothing more |
| A new family or harness joins the supported set | A new entry | The "Frontier changed" batch on both of its models |

Every release also gets "Pinned ids", whichever case it matches.

Once the change is decided, edit the table first, because `--tier` reads it. Ship that edit in the same PR as the batch results. When a family's frontier and floor are the same model, one run covers both.

Three facts about the pack shape every command below:

- It takes one selector per run, so several skills or scenarios are several runs.
- With no `--hosts` it runs the other harnesses and skips the one it was started from. Pass `--hosts claude,codex,agy` whenever a step says every family, and say in the report which host could not run and why.
- `--tier` and `--model` cannot be combined. Each scenario is billed once per host for each arm, and the default arm runs two.

## Frontier changed

The risk is prose written for earlier models that now works against the new one: steps a stronger model no longer needs, stacked cautions that make it stop, absolutes it applies more broadly than intended, verification it already does.

1. Read the vendor's guide for the model. Compare it with the list of rules the vendors share in the standard (`docs/solutions/skill-design/portable-agent-skill-authoring.md`, "Every instruction must earn its cost"). Change that list only when a rule on it is no longer shared by every family, or a rule off it now is.
2. Run the cheap decision set on the new model: `bun run test:skill-eval-pack -- --wave1 --arm post --tier frontier --hosts <host>`. Then run `--skill <name>` the same way for each core workflow skill (`ce-plan`, `ce-work`, `ce-code-review`, `ce-debug`) and any other the maintainer names. `--list` with the same selector shows the scenarios; say the count before starting a batch larger than the decision set.
3. A scenario that fails is a finding only if the previous frontier passes it. Check each failure on the previous model: `--id <scenario> --arm post --hosts <host> --model <host>=<previous id>`, run alongside the step 2 runs so both results come from the same day. Fix a finding in edit mode by removing or restating what works against the model. Then rerun that scenario with `--arm post --tier frontier` and with `--arm post --tier floor --hosts claude,codex,agy`. The first shows the fix holds on the model that failed. The second shows no floor needed the old text. When a floor did need it, the standard's ordered steps for a line that helps one model and works against another decide what stays. A scenario that passes needs nothing.

## Floor changed

Every floor change gets the first check below. Only a floor that moved to a stronger model gets the second, where lines kept as insurance for the old floor are retired in bulk. A floor that moved to a weaker model retires nothing.

First confirm the skills hold on the new floor: run the step 2 batch above with `--tier floor`. Check each failure on the previous floor, as "Frontier changed" step 3 does for a frontier. A scenario that fails on both was not passing on that host before the change, so it is a finding about the scenario or the runner and not about the new floor. A scenario only the new floor fails is an ordinary finding: fix it in edit mode. Read a failing answer before calling it either, because an answer that makes the right decision in a form the grader does not read is a grader finding.

Then, when the floor moved to a stronger model, look for lines it no longer needs. A catalog scenario with its own `baseline_ref` is the record of a fix: its `pre` arm runs the skill as it stood before the fix. When the `pre` arm passes on the new floor, the model now does unprompted what the fix was added to make it do, and the fix has stopped earning its place.

1. Run the `pre` arm on the new floor for each core workflow skill and any other the maintainer names: `bun run test:skill-eval-pack -- --skill <name> --arm pre --tier floor --hosts <host>`. Most `pre` arms fail on any model, because the fix changed what the skill is asked to do, which no model does unprompted. Nothing more is needed for those. Only a scenario with its own `baseline_ref` in the catalog counts: without one, the `pre` arm is skipped or runs the skill as it stood before the size rewrite, and a pass there says nothing about a line.
2. A `pre` arm that passes is a candidate. Run that scenario three more times on every family's floor (`--id <scenario> --arm pre --tier floor --hosts claude,codex,agy`), since the line may be what another family's floor still needs. It is confirmed only when it passes every run on every floor.
3. Batch the confirmed candidates by skill and remove what each fix added, in edit mode. `git log` on the skill from the scenario's `baseline_ref` shows what that was. The provenance for the removal is the scenario and the floors its `pre` arm passed on. Run the scenario with `--arm post --tier floor --hosts claude,codex,agy` afterward, and keep it in the catalog: its `post` arm now guards the behavior without the line.
4. Lines with no scenario are not found this way. They wait for a measured `ce-retune` pass with the new floor as the weakest model. `ce-retune` is user-invoked and needs its benchmark set up, so say in the report that the core workflow skills have not had that pass instead of starting it.

## Pinned ids

Some scripts and configuration name model ids: the cross-model peer scripts under `skills/*/scripts/`, the review subagent default in `skills/ce-code-review/references/subagent-model.md`, and the config template's examples in `skills/ce-setup/references/`. The supported-models table is not in this list; only the maintainer's decision above changes it. For any release in a family, search those places for that family's ids and confirm the CLI still offers each one. `bash skills/ce-work/scripts/cross-model-work.sh --check-model antigravity <id>` answers for an Antigravity id. For the others, a one-line prompt run with the CLI's `--model <id>` answers it.

Replace an id that is no longer offered, or that the vendor has announced it will retire, with the vendor's direct replacement for that model, so the script keeps working, and say in the report that the replacement was not benchmarked. When the vendor names no direct replacement, report the pin and leave the choice to the maintainer. Moving a reviewing role to a different class of model or a different family is a different change: make it only from a benchmark (`docs/solutions/skill-design/benchmark-review-peer-model-and-reasoning-tier.md`), never from release notes.

## Reading the results

- A pass on a frontier model says nothing about its floor, and the reverse.
- A result names the model it ran on. `--tier` and `--model` record the requested model; a run without either used the host's default and does not count here.
- One trial is a signal. A removal rests on the repeated runs in "Floor changed" step 2.
