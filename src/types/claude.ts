export type ClaudeMcpServer = {
  type?: string
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
}

export type ClaudeManifest = {
  name: string
  version: string
  description?: string
  author?: {
    name?: string
    email?: string
    url?: string
  }
  keywords?: string[]
  agents?: string | string[]
  commands?: string | string[]
  skills?: string | string[]
  hooks?: string | ClaudeInlineHooks | Array<string | ClaudeInlineHooks>
  mcpServers?: Record<string, ClaudeMcpServer> | string | string[]
}

export type ClaudeAgent = {
  name: string
  description?: string
  capabilities?: string[]
  model?: string
  body: string
  sourcePath: string
}

export type ClaudeCommand = {
  name: string
  description?: string
  argumentHint?: string
  model?: string
  allowedTools?: string[]
  disableModelInvocation?: boolean
  body: string
  sourcePath: string
}

export type ClaudeSkill = {
  name: string
  description?: string
  argumentHint?: string
  disableModelInvocation?: boolean
  userInvocable?: boolean
  ce_platforms?: string[]
  sourceDir: string
  skillPath: string
}

/**
 * Filter skills to those available on a given platform.
 * Skills without a `platforms` field are available everywhere.
 */
export function filterSkillsByPlatform(skills: ClaudeSkill[], platform: string): ClaudeSkill[] {
  return skills.filter((skill) => !skill.ce_platforms || skill.ce_platforms.includes(platform))
}

export type ClaudePlugin = {
  root: string
  manifest: ClaudeManifest
  agents: ClaudeAgent[]
  commands: ClaudeCommand[]
  skills: ClaudeSkill[]
  hooks?: ClaudeHooks
  mcpServers?: Record<string, ClaudeMcpServer>
}

export type ClaudeHookCommand = {
  type: "command"
  command: string
  timeout?: number
}

export type ClaudeHookPrompt = {
  type: "prompt"
  prompt: string
}

export type ClaudeHookAgent = {
  type: "agent"
  agent: string
}

export type ClaudeHookEntry = ClaudeHookCommand | ClaudeHookPrompt | ClaudeHookAgent

export type ClaudeHookMatcher = {
  matcher?: string
  hooks: ClaudeHookEntry[]
}

export type ClaudeHooks = {
  hooks: Record<string, ClaudeHookMatcher[]>
}

export type ClaudeInlineHooks = ClaudeHooks | ClaudeHooks["hooks"]
