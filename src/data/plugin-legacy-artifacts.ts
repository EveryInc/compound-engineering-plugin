import { commandNameToRelativePath, sanitizePathName } from "../utils/files"

type LegacyPluginArtifacts = {
  skills?: string[]
  agents?: string[]
  commands?: string[]
}

const EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN: Record<string, LegacyPluginArtifacts> = {
  "compound-engineering": {
    // Historical CE artifacts derived from git history. Keep these explicit so
    // cleanup can remove stale flat installs without touching unrelated skills.
    skills: [
      "agent-browser",
      "agent-native-architecture",
      "agent-native-audit",
      "andrew-kane-gem-writer",
      "brainstorming",
      "ce-andrew-kane-gem-writer",
      "ce-changelog",
      "ce-deploy-docs",
      "ce-dspy-ruby",
      "ce-every-style-editor",
      "ce-onboarding",
      "ce:brainstorm",
      "ce:compound",
      "ce:compound-refresh",
      "ce:ideate",
      "ce:plan",
      "ce:plan-beta",
      "ce:polish-beta",
      "ce:release-notes",
      "ce:review",
      "ce:review-beta",
      "ce:work",
      "ce:work-beta",
      "ce-agent-native-architecture",
      "ce-agent-native-audit",
      "ce-audit",
      "ce-clean-gone-branches",
      "ce-claude-permissions-optimizer",
      "ce-demo-reel",
      "ce-design",
      "ce-dhh-rails-style",
      "ce-doctor",
      "ce-document-review",
      "ce-dogfood-beta",
      "ce-frontend-design",
      "ce-gemini-imagegen",
      "ce-feature-video",
      "ce-orchestrating-swarms",
      "ce-plan-beta",
      "ce-polish-beta",
      "ce-pr-description",
      "ce-pr-stack",
      "ce-release-notes",
      "ce-report-bug",
      "ce-reproduce-bug",
      "ce-review",
      "ce-review-beta",
      "ce-sessions",
      "ce-slack-research",
      "ce-session-extract",
      "ce-session-inventory",
      "ce-update",
      "ce-work-beta",
      "ce-compound-refresh",
      "ce-promote",
      "ce-test-xcode",
      "ce-commit",
      "ce-worktree",
      "changelog",
      "claude-permissions-optimizer",
      "compound-docs",
      "compound-foundations",
      "create-agent-skill",
      "create-agent-skills",
      "creating-agent-skills",
      "deepen-plan",
      "deepen-plan-beta",
      "demo-reel",
      "deploy-docs",
      "dhh-rails-style",
      "dhh-ruby-style",
      "doctor",
      "document-review",
      "dspy-ruby",
      "every-style-editor",
      "evidence-capture",
      "feature-video",
      "file-todos",
      "frontend-design",
      "gemini-imagegen",
      "generate_command",
      "git-clean-gone-branches",
      "git-commit",
      "git-commit-push-pr",
      "git-stack",
      "git-worktree",
      "heal-skill",
      "onboarding",
      "orchestrating-swarms",
      "pr-resolve-feedback",
      "proof",
      "proofread",
      "rclone",
      "report-bug",
      "report-bug-ce",
      "reproduce-bug",
      "resolve-pr-feedback",
      "resolve-pr-parallel",
      "resolve-todo-parallel",
      "resolve_parallel",
      "resolve_pr_parallel",
      "resolve_todo_parallel",
      "setup",
      "skill-creator",
      "slfg",
      "test-browser",
      "test-xcode",
      "todo-create",
      "todo-resolve",
      "todo-triage",
      "triage",
      "workflows-brainstorm",
      "workflows:brainstorm",
      "workflows-compound",
      "workflows:compound",
      "workflows-plan",
      "workflows:plan",
      "workflows-review",
      "workflows:review",
      "workflows-work",
      "workflows:work",
    ],
    agents: [
      "ce-adversarial-document-reviewer",
      "ce-adversarial-reviewer",
      "ce-agent-native-reviewer",
      "ce-ankane-readme-writer",
      "ce-api-contract-reviewer",
      "ce-architecture-strategist",
      "ce-best-practices-researcher",
      "ce-code-simplicity-reviewer",
      "ce-coherence-reviewer",
      "ce-correctness-reviewer",
      "ce-data-integrity-guardian",
      "ce-data-migration-reviewer",
      "ce-deployment-verification-agent",
      "ce-design-implementation-reviewer",
      "ce-design-iterator",
      "ce-design-lens-reviewer",
      "ce-feasibility-reviewer",
      "ce-figma-design-sync",
      "ce-framework-docs-researcher",
      "ce-git-history-analyzer",
      "ce-issue-intelligence-analyst",
      "ce-julik-frontend-races-reviewer",
      "ce-learnings-researcher",
      "ce-maintainability-reviewer",
      "ce-pattern-recognition-specialist",
      "ce-performance-oracle",
      "ce-performance-reviewer",
      "ce-previous-comments-reviewer",
      "ce-pr-comment-resolver",
      "ce-product-lens-reviewer",
      "ce-project-standards-reviewer",
      "ce-reliability-reviewer",
      "ce-repo-research-analyst",
      "ce-scope-guardian-reviewer",
      "ce-security-lens-reviewer",
      "ce-security-reviewer",
      "ce-security-sentinel",
      "ce-session-historian",
      "ce-slack-researcher",
      "ce-spec-flow-analyzer",
      "ce-swift-ios-reviewer",
      "ce-testing-reviewer",
      "ce-web-researcher",
      "adversarial-document-reviewer",
      "adversarial-reviewer",
      "agent-native-reviewer",
      "ankane-readme-writer",
      "api-contract-reviewer",
      "architecture-strategist",
      "best-practices-researcher",
      "bug-reproduction-validator",
      "ce-bug-reproduction-validator",
      "ce-cli-agent-readiness-reviewer",
      "ce-cli-readiness-reviewer",
      "ce-lint",
      "cli-agent-readiness-reviewer",
      "cli-readiness-reviewer",
      "code-simplicity-reviewer",
      "coherence-reviewer",
      "correctness-reviewer",
      "data-integrity-guardian",
      "ce-data-migration-expert",
      "ce-data-migrations-reviewer",
      "data-migration-expert",
      "data-migrations-reviewer",
      "deployment-verification-agent",
      "design-implementation-reviewer",
      "design-iterator",
      "design-lens-reviewer",
      "ce-dhh-rails-reviewer",
      "dhh-rails-reviewer",
      "every-style-editor",
      "feasibility-reviewer",
      "figma-design-sync",
      "framework-docs-researcher",
      "git-history-analyzer",
      "issue-intelligence-analyst",
      "julik-frontend-races-reviewer",
      "ce-kieran-python-reviewer",
      "ce-kieran-rails-reviewer",
      "ce-kieran-typescript-reviewer",
      "kieran-python-reviewer",
      "kieran-rails-reviewer",
      "kieran-typescript-reviewer",
      "learnings-researcher",
      "lint",
      "maintainability-reviewer",
      "pattern-recognition-specialist",
      "performance-oracle",
      "performance-reviewer",
      "pr-comment-resolver",
      "pr-reviewability-analyst",
      "previous-comments-reviewer",
      "product-lens-reviewer",
      "project-standards-reviewer",
      "reliability-reviewer",
      "repo-research-analyst",
      "ce-schema-drift-detector",
      "schema-drift-detector",
      "scope-guardian-reviewer",
      "security-lens-reviewer",
      "security-reviewer",
      "security-sentinel",
      "session-historian",
      "session-history-researcher",
      "slack-researcher",
      "spec-flow-analyzer",
      "testing-reviewer",
      "web-researcher",
    ],
    commands: [
      "agent-native-audit",
      "build-website",
      "ce:brainstorm",
      "ce:compound",
      "ce:plan",
      "ce:review",
      "ce:work",
      "ce:work-beta",
      "changelog",
      "codify",
      "compound",
      "compound:codify",
      "compound:plan",
      "compound:review",
      "compound:work",
      "ce-dogfood-beta",
      "ce-polish-beta",
      "create-agent-skill",
      "deepen-plan",
      "deprecated:deepen-plan",
      "deprecated:plan-review",
      "deprecated:workflows-plan",
      "deploy-docs",
      "feature-video",
      "generate_command",
      "heal-skill",
      "lfg",
      "plan",
      "plan_review",
      "playwright-test",
      "prime",
      "release-docs",
      "report-bug",
      "reproduce-bug",
      "review",
      "resolve_parallel",
      "resolve_pr_parallel",
      "resolve_todo_parallel",
      "setup",
      "slfg",
      "swarm-status",
      "technical_review",
      "test-browser",
      "test-xcode",
      "triage",
      "work",
      "workflows:brainstorm",
      "workflows:codify",
      "workflows:compound",
      "workflows:plan",
      "workflows:review",
      "workflows:work",
      "xcode-test",
    ],
  },
}

/**
 * The skill names the plugin ships today. The retired Bun installer copied
 * current skills into each target's flat skills directory, so a name on the
 * historical list that still ships is not stale there.
 *
 * The plugin ships skills only. The agents, commands, and prompts the retired
 * converters once derived from its `agents/` and `commands/` directories no
 * longer exist, so every historical agent and prompt name is stale. The one
 * converter output that came from skills is OpenCode's: a `commands/<name>.md`
 * stub for each skill a user may invoke.
 */
export type CurrentPluginSkills = {
  pluginName: string
  skills: string[]
  /** The skills that do not set `user-invocable: false`. */
  userInvocableSkills: string[]
}

export type LegacyTargetArtifacts = {
  skills: string[]
  prompts: string[]
  agents?: string[]
}

export type LegacyDroidArtifacts = {
  skills: string[]
  commands: string[]
  droids: string[]
}

export type LegacyOpenCodeArtifacts = {
  skills: string[]
  commands: string[]
  agents: string[]
}

export type LegacyKiroArtifacts = {
  skills: string[]
  agents: string[]
}

export type LegacyCopilotArtifacts = {
  skills: string[]
  agents: string[]
}

export type LegacyWindsurfArtifacts = {
  skills: string[]
  workflows: string[]
}

export function getLegacyPluginArtifacts(pluginName?: string): LegacyPluginArtifacts {
  if (!pluginName) return {}
  return EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN[pluginName] ?? {}
}

export function getLegacyCodexArtifacts(pluginName: string): LegacyTargetArtifacts {
  // IMPORTANT: legacy detection for the flat `~/.codex/skills/<name>` and
  // `~/.codex/prompts/<name>.md` paths must be driven exclusively by the
  // explicit historical allow-list in `EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN`.
  //
  // Earlier versions of this function also seeded candidates from the skills
  // and agents the plugin shipped at the time. That was unsafe: on a first
  // install, any user-authored skill at a flat `~/.codex/skills/<name>` path
  // that happened to share a name with a current CE skill or agent would be
  // swept into `compound-engineering/legacy-backup` even though it was never
  // part of CE.
  //
  // The historical allow-list already enumerates every skill/agent/command name
  // CE has ever shipped (including names that are still current), so restricting
  // detection to that list still cleans up real legacy installs without
  // touching unrelated user skills.
  const skills = new Set<string>()
  const prompts = new Set<string>()
  const agents = new Set<string>()

  const extras = getLegacyPluginArtifacts(pluginName)
  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { includeRawColon: true })
  }
  for (const name of extras.agents ?? []) {
    const normalized = normalizeLegacyName(name)
    skills.add(normalized)
    agents.add(`${normalized}.toml`)
  }
  for (const name of extras.commands ?? []) {
    const normalized = normalizeLegacyName(name)
    skills.add(normalized)
    prompts.add(`${normalized}.md`)
  }

  return {
    skills: [...skills].sort(),
    prompts: [...prompts].sort(),
    agents: [...agents].sort(),
  }
}

export function getLegacyPiArtifacts(current: CurrentPluginSkills): LegacyTargetArtifacts {
  const skills = new Set<string>()
  const prompts = new Set<string>()
  const agents = new Set<string>()
  const currentSkills = new Set<string>(current.skills.map(normalizeLegacyName))

  const extras = getLegacyPluginArtifacts(current.pluginName)
  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { currentSkills })
  }
  for (const name of extras.agents ?? []) {
    const skillName = normalizeLegacyName(name)
    if (!currentSkills.has(skillName)) {
      skills.add(skillName)
    }
    agents.add(`${sanitizePathName(name)}.md`)
  }
  for (const name of extras.commands ?? []) {
    prompts.add(`${normalizeLegacyName(name)}.md`)
  }

  return {
    skills: [...skills].sort(),
    prompts: [...prompts].sort(),
    agents: [...agents].sort(),
  }
}

export function getLegacyDroidArtifacts(current: CurrentPluginSkills): LegacyDroidArtifacts {
  const skills = new Set<string>()
  const commands = new Set<string>()
  const droids = new Set<string>()
  const currentSkills = new Set<string>(current.skills.map(sanitizePathName))
  const extras = getLegacyPluginArtifacts(current.pluginName)

  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { currentSkills })
  }
  for (const name of extras.agents ?? []) {
    droids.add(`${normalizeLegacyName(name)}.md`)
  }
  for (const name of extras.commands ?? []) {
    commands.add(`${flattenLegacyCommandName(name)}.md`)
  }

  return {
    skills: [...skills].sort(),
    commands: [...commands].sort(),
    droids: [...droids].sort(),
  }
}

export function getLegacyOpenCodeArtifacts(current: CurrentPluginSkills): LegacyOpenCodeArtifacts {
  const skills = new Set<string>()
  const commands = new Set<string>()
  const agents = new Set<string>()
  const currentSkills = new Set<string>(current.skills.map(sanitizePathName))
  const currentCommands = new Set<string>(current.userInvocableSkills.map((name) => `${commandNameToRelativePath(name)}.md`))
  const extras = getLegacyPluginArtifacts(current.pluginName)

  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { currentSkills })
  }
  for (const name of extras.agents ?? []) {
    agents.add(`${sanitizePathName(name)}.md`)
  }
  for (const name of extras.commands ?? []) {
    const commandPath = `${commandNameToRelativePath(name)}.md`
    if (!currentCommands.has(commandPath)) {
      commands.add(commandPath)
    }
  }

  return {
    skills: [...skills].sort(),
    commands: [...commands].sort(),
    agents: [...agents].sort(),
  }
}

export function getLegacyKiroArtifacts(current: CurrentPluginSkills): LegacyKiroArtifacts {
  const skills = new Set<string>()
  const agents = new Set<string>()
  const currentSkills = new Set<string>(current.skills.map(sanitizePathName))
  const extras = getLegacyPluginArtifacts(current.pluginName)

  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { currentSkills })
  }
  for (const name of extras.agents ?? []) {
    const agentName = normalizeLegacyName(name)
    if (!currentSkills.has(agentName)) {
      skills.add(agentName)
    }
    agents.add(agentName)
  }
  for (const name of extras.commands ?? []) {
    for (const skillName of legacyCommandSkillNames(name)) {
      if (!currentSkills.has(skillName)) {
        skills.add(skillName)
      }
    }
  }

  return {
    skills: [...skills].sort(),
    agents: [...agents].sort(),
  }
}

export function getLegacyCopilotArtifacts(current: CurrentPluginSkills): LegacyCopilotArtifacts {
  const skills = new Set<string>()
  const agents = new Set<string>()
  const currentSkills = new Set<string>(current.skills.map(sanitizePathName))
  const extras = getLegacyPluginArtifacts(current.pluginName)

  for (const name of extras.skills ?? []) {
    addLegacySkillVariants(skills, name, { currentSkills })
  }
  for (const name of extras.agents ?? []) {
    agents.add(`${normalizeLegacyName(name)}.agent.md`)
  }
  for (const name of extras.commands ?? []) {
    for (const skillName of legacyCommandSkillNames(name)) {
      if (!currentSkills.has(skillName)) {
        skills.add(skillName)
      }
    }
  }

  return {
    skills: [...skills].sort(),
    agents: [...agents].sort(),
  }
}

export function getLegacyWindsurfArtifacts(pluginName: string): LegacyWindsurfArtifacts {
  // IMPORTANT: legacy detection for Windsurf roots must be driven exclusively
  // by the explicit historical allow-list in `EXTRA_LEGACY_ARTIFACTS_BY_PLUGIN`.
  //
  // Earlier versions of this function also seeded candidates from the skills,
  // agents, and commands the plugin shipped at the time. That was unsafe: the
  // Windsurf writer has since been removed, so the only purpose of this
  // cleanup is backing up stale files from past installs. Any user-authored
  // skill/workflow at a flat Windsurf path that happened to share a name with
  // a current CE skill (e.g. `skills/ce-debug` or `global_workflows/ce-plan.md`)
  // would otherwise be swept into `compound-engineering/legacy-backup` even
  // though it was never installed by CE.
  //
  // The historical allow-list already enumerates every skill/agent/command
  // name CE has ever shipped (including names that are still current), so
  // restricting detection to that list still cleans up real legacy installs
  // without touching unrelated user content. If the allow-list is empty for
  // this plugin, Windsurf cleanup is a no-op — the correct safety default.
  const skills = new Set<string>()
  const workflows = new Set<string>()
  const extras = getLegacyPluginArtifacts(pluginName)

  for (const name of extras.skills ?? []) {
    skills.add(sanitizePathName(name))
  }
  for (const name of extras.agents ?? []) {
    skills.add(normalizeLegacyName(name))
  }
  for (const name of extras.commands ?? []) {
    workflows.add(`${normalizeLegacyName(name)}.md`)
  }

  return {
    skills: [...skills].sort(),
    workflows: [...workflows].sort(),
  }
}

function addLegacySkillVariants(
  skills: Set<string>,
  name: string,
  options: { currentSkills?: Set<string>; includeRawColon?: boolean } = {},
): void {
  const { currentSkills, includeRawColon = false } = options
  const sanitized = sanitizePathName(name)
  if (!currentSkills?.has(sanitized)) {
    skills.add(sanitized)
  }

  // Codex historically accepted raw colon directory names on macOS
  // (for example ~/.codex/skills/ce:plan). Other targets generally sanitized
  // these names, so raw-colon probing is target-specific.
  if (includeRawColon && name.includes(":") && !currentSkills?.has(name)) {
    skills.add(name)
  }
}

/**
 * The name the retired Codex, Pi, Kiro, Copilot, Droid, and Windsurf
 * converters wrote for an agent or command: lowercase, with path separators,
 * colons, whitespace, and anything outside `[a-z0-9_-]` collapsed to a hyphen.
 */
export function normalizeLegacyName(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return "item"
  const normalized = trimmed
    .toLowerCase()
    .replace(/[\\/]+/g, "-")
    .replace(/[:\s]+/g, "-")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
  return normalized || "item"
}

function flattenLegacyCommandName(value: string): string {
  const finalSegment = value.includes(":") ? value.split(":").pop()! : value
  return normalizeLegacyName(finalSegment)
}

function legacyCommandSkillNames(value: string): string[] {
  return [...new Set([normalizeLegacyName(value), flattenLegacyCommandName(value)])]
}
