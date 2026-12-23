import type { Limit, RepoInfo, Worktree } from '../types'

export type Tone = 'normal' | 'ok' | 'warn' | 'alert'
export type Row = { label: string; value: string; tone: Tone }

// Theme keys, so the pane follows the app's light and dark theme
export const TONE_COLOR: Record<Tone, string | undefined> = {
  normal: undefined,
  ok: 'success',
  warn: 'warning',
  alert: 'error',
}

// 3K tokens (design-hub 3k-brand/tokens.css): pulse cyan for cache and context,
// signal orange for the usage limits, the 3K state colours as warnings.
export const BRAND = {
  pulse: '#00d4ff',
  signal: '#ff7300',
  warning: '#facc15',
  error: '#ff5c7a',
} as const

// The accents as text on a light ground (--pulse-ink, --signal-ink, AA ≥ 4.5:1)
export const INK: Record<string, string> = {
  [BRAND.pulse]: '#0e7490',
  [BRAND.signal]: '#b34d00',
}

// A light theme gets the ink accents; dark and an unknown theme keep the bright ones
export function forScheme(runs: StreamRun[], scheme: string | null): StreamRun[] {
  return scheme === 'light' ? runs.map(r => ({ ...r, color: INK[r.color] ?? r.color })) : runs
}

export function isGitCommand(cmd: string): boolean {
  return /(^|[\s;&|(])(git|gh)(\s|$)/.test(cmd)
}

// Prompt-cache TTL of this setup (1h; drops to 5 min in usage overage).
export const TTL_MS = 3_600_000

export const STREAM_WIDTH = 6

export type Layout = 'wide' | 'stacked' | 'tight'

// Band width classes from the body columns
export function layoutOf(columns: number): Layout {
  return columns >= 78 ? 'wide' : columns >= 42 ? 'stacked' : 'tight'
}
export const WARN_MS = 30 * 60_000 // yellow in the last 30 min
export const DECAY_MS = 10 * 60_000 // red, and the stream starts to break up, in the last 10 min
const DENSE = ['⣿', '⣷', '⣯', '⣟', '⡿', '⢿', '⣻', '⣽', '⣾']
const SPARSE = ['⠁', '⠂', '⠄', '⡀', '⠈', '⠐']
const REMNANTS = [1, 5, 6, 10] // cells still standing once the stream has dried up

const TRACK = '⣀'

// A run of cells in one colour; 'subtle' is the theme's dimmed track
export type StreamRun = { text: string; color: string }

// Stable pseudo-random 0..1 per integer and salt, so a frame always draws the same
function noise(n: number, salt: number): number {
  return (Math.imul(n ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b) >>> 0) / 4294967296
}

function joinRuns(cells: StreamRun[]): StreamRun[] {
  const runs: StreamRun[] = []
  for (const c of cells) {
    const last = runs[runs.length - 1]
    if (last !== undefined && last.color === c.color) last.text += c.text
    else runs.push({ ...c })
  }
  return runs
}

// Prompt-cache as a braille data stream: calm and green while warm, gaps and flickering
// cells in the last 10 minutes, a few dim remnants once it is gone or before the first turn.
// The stream only fills the share of the TTL still left; the used share is the dim track on the right.
export function cacheStream(leftMs: number | null, frame: number, ttlMs: number, width = STREAM_WIDTH): StreamRun[] {
  if (leftMs === null || leftMs <= 0) {
    return joinRuns(Array.from({ length: width }, (_, i) => ({
      text: REMNANTS.includes(i) ? SPARSE[i % SPARSE.length]! : ' ',
      color: 'subtle',
    })))
  }
  const decay = Math.max(0, 1 - leftMs / DECAY_MS)
  const color = leftMs > WARN_MS ? BRAND.pulse : leftMs > DECAY_MS ? BRAND.warning : BRAND.error
  const live = Math.ceil((Math.min(leftMs, ttlMs) / ttlMs) * width)
  return joinRuns(Array.from({ length: width }, (_, i) => {
    if (i >= live) return { text: TRACK, color: 'subtle' }
    const k = i + frame // the stream moves one cell left per frame
    if (noise(k, 1) < decay * 0.55) return { text: ' ', color }
    if (noise(k * 31 + frame, 2) < decay * 0.3) return { text: SPARSE[Math.floor(noise(k, 3) * SPARSE.length)]!, color: 'subtle' }
    return { text: DENSE[Math.floor(noise(k, 4) * DENSE.length)]!, color }
  }))
}

// Whole minutes of cache left, null while cold
export function cacheLeft(leftMs: number | null): string | null {
  return leftMs === null || leftMs <= 0 ? null : `${Math.ceil(leftMs / 60_000)}m`
}

// Idle time as 6m, 16h 8m or 2d 2h
export function fmtIdle(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return '<1m'
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return min % 60 === 0 ? `${h}h` : `${h}h ${min % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

export function coldLabel(idleMs: number): string {
  return `kalt ${fmtIdle(idleMs)}`
}

export const CONTEXT_WIDTH = 4
const LEVELS = ['⡀', '⣀', '⣄', '⣤', '⣦', '⣶', '⣷', '⣿'] // 1 to 8 dots of a cell

export function fillColor(percent: number): string {
  return percent >= 80 ? BRAND.error : percent >= 50 ? BRAND.warning : BRAND.pulse
}

// Tokens against the window the session really has: the auto-compact window when one is
// set, else the model's. Null before the first response.
export function contextFill(c: { tokens?: number; window: number; breakdown?: { rawMaxTokens: number } }): { tokens: number; window: number; percent: number } | null {
  if (c.tokens === undefined) return null
  const window = c.breakdown?.rawMaxTokens || c.window
  if (window <= 0) return null
  return { tokens: c.tokens, window, percent: Math.min(100, Math.round((c.tokens / window) * 100)) }
}

// Context fill as a braille bar: full cells, a head cell that keeps filling up to its
// level, and a lit dot running ahead along the dim track; only the track before the first reading.
// A narrow band asks for half the width.
export function contextBar(percent: number | null, frame: number, width = CONTEXT_WIDTH): StreamRun[] {
  if (percent === null) return [{ text: TRACK.repeat(width), color: 'subtle' }]
  const steps = Math.round((Math.min(100, Math.max(0, percent)) / 100) * width * 8)
  const full = Math.floor(steps / 8)
  const rem = steps % 8
  const color = fillColor(percent)
  const firstEmpty = full + (rem > 0 ? 1 : 0)
  const empty = width - firstEmpty
  const runner = empty > 0 ? firstEmpty + (frame % empty) : -1
  return joinRuns(Array.from({ length: width }, (_, i) => {
    if (i < full) return { text: '⣿', color }
    if (i === full && rem > 0) return { text: LEVELS[frame % rem]!, color }
    if (i === runner) return { text: TRACK, color }
    return { text: TRACK, color: 'subtle' }
  }))
}

export const LIMIT_DOTS = 5 // 20 % per dot
const DOT = '•'

export function limitName(kind: string): string {
  return kind === 'seven_day' ? '7D' : kind === 'five_hour' ? '5H' : kind
}

// Signal orange while there is room, then the same warnings as the context bar
export function limitColor(percent: number): string {
  return percent >= 80 ? BRAND.error : percent >= 50 ? BRAND.warning : BRAND.signal
}

// A usage window as the fold-out draws it: a row of dots, the used share in the limit colour, the rest dim
export function limitDots(percent: number, n = LIMIT_DOTS): StreamRun[] {
  const pct = Math.min(100, Math.max(0, percent))
  const filled = Math.round((pct / 100) * n)
  const color = limitColor(pct)
  return joinRuns(Array.from({ length: n }, (_, i) => ({ text: DOT, color: i < filled ? color : 'subtle' })))
}

// Whole percent of a window used, for the figure beside the dots
export function limitPercent(percent: number): string {
  return `${Math.round(Math.min(100, Math.max(0, percent)))}%`
}

// A repo count in the band's dot language: dim label, one dot per item in the accent colour
export type Mark = { label: string; count: number; color: string; tone: Tone }
export const MARK_MAX = 5

// The dots of a mark: up to MARK_MAX in its colour; beyond that the figure follows, dim
export function markDots(m: Mark): StreamRun[] {
  return [{ text: DOT.repeat(Math.max(0, Math.min(m.count, MARK_MAX))), color: m.color }]
}

export function markRest(m: Mark): string | null {
  return m.count > MARK_MAX ? String(m.count) : null
}

// Unpushed commits in pulse cyan (an alarm, so narrow bands keep it), branches
// and worktrees beyond the main ones in signal orange
export function repoMarks(i: RepoInfo): Mark[] {
  const marks: Mark[] = []
  if (i.ahead !== null && i.ahead > 0) marks.push({ label: 'Cm', count: i.ahead, color: BRAND.pulse, tone: 'warn' })
  const extraBranches = i.branches === null ? 0 : i.branches - 1
  const extraWorktrees = i.worktrees === null ? 0 : i.worktrees - 1
  if (extraBranches > 0) marks.push({ label: 'Br', count: extraBranches, color: BRAND.signal, tone: 'normal' })
  if (extraWorktrees > 0) marks.push({ label: 'Wt', count: extraWorktrees, color: BRAND.signal, tone: 'normal' })
  return marks
}

// Text rows of what deviates; the counts are marks (repoMarks)
export function repoRows(i: RepoInfo): Row[] {
  const rows: Row[] = []
  if (i.stateAgeDays !== null && i.stateAgeDays >= 3) {
    rows.push({ label: 'STATE.md', value: `${i.stateAgeDays} Tage alt`, tone: 'warn' })
  }
  return rows
}

// Worktrees in `git worktree list --porcelain`, the main one included
export function countWorktrees(porcelain: string): number {
  return (porcelain.match(/^worktree /gm) ?? []).length
}

// Linked worktrees from `git worktree list --porcelain`; the first entry is the main checkout and stays out
export function parseWorktrees(porcelain: string): Worktree[] {
  return porcelain
    .split(/\r?\n\r?\n/)
    .filter(b => b.trim() !== '')
    .slice(1)
    .map(block => {
      const lines = block.split(/\r?\n/)
      const path = (lines.find(l => l.startsWith('worktree ')) ?? '').slice('worktree '.length)
      const ref = lines.find(l => l.startsWith('branch '))
      return {
        dir: path.split(/[\\/]/).filter(Boolean).pop() ?? path,
        branch: ref === undefined ? null : ref.slice('branch '.length).replace(/^refs\/heads\//, ''),
      }
    })
}

// Branches worth naming: everything but the trunk and the one checked out
export function extraBranches(names: string[], current: string | null): string[] {
  return names.filter(n => n !== 'master' && n !== 'main' && n !== current)
}

// The text after "Current focus:" in a STATE.md, null without such a line
export function focusLine(stateMd: string): string | null {
  const m = stateMd.match(/^.*?Current focus:(?:\*\*)?[ \t]*(.*)$/m)
  const text = m?.[1]?.trim()
  return text ? text : null
}

const LIMIT_ORDER = ['seven_day', 'five_hour']

// Rate-limit windows, weekly first, then the five-hour window, then the rest
export function toLimits(list: readonly { kind: string; percentUsed: number; resetsAt?: string }[]): Limit[] {
  const rank = (k: string) => {
    const i = LIMIT_ORDER.indexOf(k)
    return i === -1 ? LIMIT_ORDER.length : i
  }
  return list
    .map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt ?? null }))
    .sort((a, b) => rank(a.kind) - rank(b.kind))
}
