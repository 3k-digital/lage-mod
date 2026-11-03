export type Worktree = { dir: string; branch: string | null }
export type Limit = { kind: string; percentUsed: number; resetsAt: string | null }

export type RepoInfo = {
  ahead: number | null
  stateAgeDays: number | null
  branches: number | null
  worktrees: number | null
  branchNames: string[]
  worktreeList: Worktree[]
  unpushed: string[]
}

declare module 'claude-code' {
  interface PluginState {
    lage: {
      lastHitAt: number | null
      now: number | null
      info: RepoInfo | null
      context: number | null
      limits: Limit[]
      tokens: { tokens: number; window: number } | null
      focus: string | null
      model: string | null
      open: boolean
      scheme: 'light' | 'dark' | 'auto' | null
    }
  }
}
