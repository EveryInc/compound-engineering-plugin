# Choosing the model for a spawned subagent

This decides the model and reasoning effort for every subagent this skill sends. Read it before the first one.

**Default tier.** The step that sends a subagent says whether it runs on your own model or a cheaper one.

- **Codex** (the subagent tool is `spawn_agent`): every subagent runs on `gpt-6.1-terra` with reasoning effort `high`, passed as `model` and `reasoning_effort`, whatever the step says.
- **Claude Code:** own model means no override. Cheaper means Sonnet, and only when you are a larger Claude model.
- **Antigravity** (the subagent tool is `invoke_subagent`): pass `Model` as `inherit` for own model and `flash` for cheaper, never `flash_lite` for a review. It takes no effort.
- **Any other host:** own model, unless its tool offers a model you recognize as cheaper.

If the user's or project's active instructions or the live prompt name a model for this subagent, use that model instead of the default tier above. They can name it by the subagent's tier, by its prompt-asset name, or for the subagents being dispatched. Without such an instruction, a model configured for this subagent's role takes precedence over the default tier.

**Configured model.** That configured model is `review_subagents` in CE config. Read it under this rule:

<!-- ce-config-layers:start -->
**Resolve ordinary CE yaml keys from the two repo files.**

- **Read** `<repo-root>/.compound-engineering/config.local.yaml`, then `config.yaml` (`<repo-root>` = `git rev-parse --show-toplevel`). Missing files are skipped. Gitignore does not change resolution.
- **Win** with the first active (non-commented) value. For scalars, empty is unset; an invalid value continues to the next layer, then the skill default. For lists and maps, a present key — including an empty list or map — replaces the whole key.
- **Do not** use this rule for `docs_root` — that key is `config.yaml` only.
<!-- ce-config-layers:end -->

It maps a harness name (`codex`, `claude`, `grok`, `cursor`, `opencode`, `antigravity`) to an optional `model` and an optional `effort`. Only the current harness's entry applies, to every subagent this skill sends. A field left out, or one that is not a string, keeps the default. Where the host accepts only fixed tiers, the value must be one of them. If the spawn tool takes no effort, say in Coverage that the configured effort was not applied.

**Refused model.** If the host refuses a model or effort as unavailable, send that subagent once more with no override, so it inherits the session model, and try no other. Coverage names the refused model and any the host said it offers. A refusal because the host is at its limit of running agents is not this case.
