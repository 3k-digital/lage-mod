import type { Limit, Worktree } from '../types'
import { BRAND, DECAY_MS, fillColor, fmtIdle, INK, layoutOf, limitColor, limitName, TTL_MS, WARN_MS } from './logic'

// The fold-out under the band: one flat Svg, sections with small caps headings,
// no card and no background (layout idea from robonuggets/ribbon, MIT).

export type Scheme = 'light' | 'dark' | 'auto'
export type Section = 'cache' | 'limits' | 'repo' | 'project' | 'session'
export type DetailData = {
  cache: { idleMs: number; leftMs: number; tokens: number | null; window: number | null } | null
  limits: Limit[]
  repo: { branches: string[]; worktrees: Worktree[]; unpushed: string[] } | null
  focus: string | null
  model: string | null
}

const MIN = 60_000
const GAP = 28 // between columns
const ROW_GAP = 22 // between rows of sections
const LINE = 18 // a 13 px text line
const TOP = 34 // heading to first value line
const CHAR = 7.5 // rough width of a 13 px character; the mod cannot measure text
const LIST_MAX = 5

// 3K tokens (design-hub 3k-brand/tokens.css): text, captions and the dim track per theme
const DARK = '--ink:#f1f5f9;--muted:#94a3b8;--track:#334155'
const LIGHT = '--ink:#12161d;--muted:#5b6675;--track:#d9dee6'
const ACCENTS = `--pulse:${BRAND.pulse};--signal:${BRAND.signal};--warning:${BRAND.warning};--error:${BRAND.error}`
// On a light ground cyan and orange switch to their ink variants
const LIGHT_ACCENTS = `--pulse:${INK[BRAND.pulse]};--signal:${INK[BRAND.signal]}`
// Section labels in caps, spaced as 3K sets caps (--tracking-caps: 0.18em)
const CLASSES =
  "text{font-family:system-ui,'Segoe UI',sans-serif;font-size:13px;fill:var(--ink)}" +
  '.h{font-size:11px;letter-spacing:0.18em;fill:var(--muted)}.n{font-size:28px;font-weight:600}' +
  '.m{fill:var(--muted)}.t{fill:var(--track)}.p{fill:var(--pulse)}.s{fill:var(--signal)}.w{fill:var(--warning)}.e{fill:var(--error)}'

// Accent hex to its class, so the palette stays in the style block
const ACCENT_CLASS: Record<string, string> = { [BRAND.pulse]: 'p', [BRAND.signal]: 's', [BRAND.warning]: 'w', [BRAND.error]: 'e' }

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

// Time until a rate-limit reset as 3d 9h, 2h 5m or 12m; empty without a reset
export function fmtReset(iso: string | null, now: number): string {
  if (iso === null) return ''
  const at = Date.parse(iso)
  if (Number.isNaN(at)) return ''
  if (at <= now) return 'gleich'
  const min = Math.ceil((at - now) / MIN)
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return min % 60 === 0 ? `${h}h` : `${h}h ${min % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

export function schemeOf(theme: string | null): Scheme {
  if (theme === null) return 'auto'
  return theme.includes('light') ? 'light' : theme.includes('dark') ? 'dark' : 'auto'
}

function hasRepo(r: DetailData['repo']): boolean {
  return r !== null && (r.branches.length > 0 || r.worktrees.length > 0 || r.unpushed.length > 0)
}

// The sections that have something to show, in drawing order
export function sectionsOf(d: DetailData): Section[] {
  const out: Section[] = []
  if (d.cache !== null) out.push('cache')
  if (d.limits.length > 0) out.push('limits')
  if (hasRepo(d.repo)) out.push('repo')
  if (d.focus !== null && d.focus !== '') out.push('project')
  if (d.model !== null && d.model !== '') out.push('session')
  return out
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1)).trimEnd()}…`
}

// Greedy word wrap into at most `rows` lines, the last one cut with … when more is left
function wrap(s: string, max: number, rows: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line === '' ? word : `${line} ${word}`
    if (next.length <= max) {
      line = next
      continue
    }
    if (line !== '') lines.push(line)
    line = word
    while (line.length > max) {
      lines.push(line.slice(0, max))
      line = line.slice(max)
    }
  }
  if (line !== '') lines.push(line)
  if (lines.length <= rows) return lines
  const kept = lines.slice(0, rows)
  const last = kept[rows - 1]!
  kept[rows - 1] = last.length < max ? `${last}…` : clip(last, max)
  return kept
}

const tok = (n: number) => (n >= 1e6 ? `${Number((n / 1e6).toFixed(1))}M` : `${Math.round(n / 1000)}k`)
const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`)

function text(x: number, y: number, s: string, cls = '', end = false): string {
  const c = cls === '' ? '' : ` class="${cls}"`
  return `<text x="${Math.round(x)}" y="${Math.round(y)}"${c}${end ? ' text-anchor="end"' : ''}>${esc(s)}</text>`
}

// A row of n dots, the first `filled` in the accent class, the rest on the track
function dots(x: number, cy: number, n: number, filled: number, cls: string, step = 8, r = 2.5): string {
  const at = (i: number) => `<circle cx="${Math.round(x + i * step + r)}" cy="${Math.round(cy)}" r="${r}"/>`
  const all = Array.from({ length: n }, (_, i) => i)
  const on = all.filter(i => i < filled).map(at).join('')
  const off = all.filter(i => i >= filled).map(at).join('')
  return (on === '' ? '' : `<g class="${cls}">${on}</g>`) + (off === '' ? '' : `<g class="t">${off}</g>`)
}

type Drawn = { body: string; h: number }

// Idle time big, a 0 to 60 min timeline in the cache colour, then the tokens the next request re-sends
function cacheSection(c: NonNullable<DetailData['cache']>, x: number, y: number, w: number): Drawn {
  const cold = c.leftMs <= 0
  const cls = cold ? 'm' : c.leftMs > WARN_MS ? 'p' : c.leftMs > DECAY_MS ? 'w' : 'e'
  const n = Math.max(6, Math.min(30, Math.floor((w - 130) / 7)))
  const filled = cold ? n : Math.round((Math.min(c.idleMs, TTL_MS) / TTL_MS) * n)
  const until = cold ? `kalt seit ${fmtIdle(-c.leftMs)}` : `kalt in ${Math.ceil(c.leftMs / MIN)}m`
  let body =
    text(x, y + 11, 'CACHE', 'h') +
    text(x, y + 45, fmtIdle(c.idleMs), 'n') +
    text(x, y + 63, 'seit der letzten Antwort', 'm') +
    dots(x, y + 82, n, filled, cls, 7, 2.2) +
    text(x + w, y + 86, until, 'm', true)
  if (c.tokens === null) return { body, h: 92 }
  body += text(x, y + 130, tok(c.tokens), 'n')
  if (c.window !== null && c.window > 0) body += text(x, y + 148, `${Math.round((c.tokens / c.window) * 100)} % des Kontexts`, 'm')
  return { body, h: 154 }
}

// Per window: name, ten dots of use, percent with LOW from 85, time to reset flush right
function limitsSection(limits: Limit[], now: number, x: number, y: number, w: number): Drawn {
  let body = text(x, y + 11, 'LIMITS', 'h')
  limits.forEach((l, i) => {
    const ly = y + TOP + i * 24
    const pct = Math.round(Math.min(100, Math.max(0, l.percentUsed)))
    const low = pct >= 85 ? '<tspan class="e"> LOW</tspan>' : ''
    body +=
      text(x, ly, limitName(l.kind), 'm') +
      dots(x + 34, ly - 4.5, 10, Math.round(pct / 10), ACCENT_CLASS[limitColor(pct)] ?? 's') +
      `<text x="${Math.round(x + 124)}" y="${ly}">${pct} %${low}</text>` +
      text(x + w, ly, fmtReset(l.resetsAt, now), 'm', true)
  })
  return { body, h: TOP + (limits.length - 1) * 24 + 6 }
}

// Lines of a list: the label dim, five entries, then +N for the rest
function list(label: string, items: string[]): Array<{ s: string; cls: string }> {
  if (items.length === 0) return []
  const rows = [{ s: label, cls: 'm' }, ...items.slice(0, LIST_MAX).map(s => ({ s, cls: '' }))]
  if (items.length > LIST_MAX) rows.push({ s: `+${items.length - LIST_MAX}`, cls: 'm' })
  return rows
}

function repoSection(r: NonNullable<DetailData['repo']>, x: number, y: number, w: number): Drawn {
  const max = Math.floor(w / CHAR)
  const lines = [
    ...list('Branches', r.branches),
    ...list('Worktrees', r.worktrees.map(t => (t.branch === null ? t.dir : `${t.dir} · ${t.branch}`))),
    ...list('Ungepusht', r.unpushed),
  ]
  const body = text(x, y + 11, 'REPO', 'h') + lines.map((l, i) => text(x, y + TOP + i * LINE, clip(l.s, max), l.cls)).join('')
  return { body, h: TOP + (lines.length - 1) * LINE + 6 }
}

function projectSection(focus: string, x: number, y: number, w: number): Drawn {
  const lines = wrap(clip(focus, 160), Math.floor(w / CHAR), 2)
  const body = text(x, y + 11, 'PROJEKT', 'h') + lines.map((l, i) => text(x, y + TOP + i * LINE, l)).join('')
  return { body, h: TOP + (lines.length - 1) * LINE + 6 }
}

function sessionSection(model: string, x: number, y: number, w: number): Drawn {
  return { body: text(x, y + 11, 'SESSION', 'h') + text(x, y + TOP, clip(model, Math.floor(w / CHAR))), h: TOP + 6 }
}

function draw(s: Section, d: DetailData, now: number, x: number, y: number, w: number): Drawn {
  if (s === 'cache') return cacheSection(d.cache!, x, y, w)
  if (s === 'limits') return limitsSection(d.limits, now, x, y, w)
  if (s === 'repo') return repoSection(d.repo!, x, y, w)
  if (s === 'project') return projectSection(d.focus!, x, y, w)
  return sessionSection(d.model!, x, y, w)
}

// One sentence per drawn section, for a reader that cannot see the drawing
function altOf(s: Section, d: DetailData, now: number): string {
  if (s === 'cache') {
    const c = d.cache!
    const state = c.leftMs <= 0 ? `kalt seit ${fmtIdle(-c.leftMs)}` : `kalt in ${Math.ceil(c.leftMs / MIN)}m`
    const tokens = c.tokens === null ? '' : `, ${tok(c.tokens)} Tokens im Kontext` + (c.window ? ` (${Math.round((c.tokens / c.window) * 100)} %)` : '')
    return `Cache: letzte Antwort vor ${fmtIdle(c.idleMs)}, ${state}${tokens}.`
  }
  if (s === 'limits') {
    const parts = d.limits.map(l => {
      const pct = Math.round(l.percentUsed)
      const reset = fmtReset(l.resetsAt, now)
      return `${limitName(l.kind)} ${pct} %${pct >= 85 ? ' LOW' : ''}${reset === '' ? '' : ` (Reset in ${reset})`}`
    })
    return `Limits: ${parts.join(', ')}.`
  }
  if (s === 'repo') {
    const r = d.repo!
    const parts: string[] = []
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
    if (r.branches.length > 0) parts.push(count(r.branches.length, 'Branch', 'Branches'))
    if (r.worktrees.length > 0) parts.push(count(r.worktrees.length, 'Worktree', 'Worktrees'))
    if (r.unpushed.length > 0) parts.push(count(r.unpushed.length, 'ungepushter Commit', 'ungepushte Commits'))
    return `Repo: ${parts.join(', ')}.`
  }
  if (s === 'project') return sentence(`Fokus: ${clip(d.focus!, 160)}`)
  return sentence(`Modell: ${d.model!}`)
}

export function detailSvg(d: DetailData, columns: number, scheme: Scheme, now: number): { source: string; alt: string; w: number; h: number } {
  // The band's pixel width: the engine keeps 5 cells, a cell is 12 px (ribbon bandPx, MIT)
  const w = (columns + 5) * 12
  const names = sectionsOf(d)
  const layout = layoutOf(columns)
  const per = Math.max(1, layout === 'wide' ? names.length : layout === 'stacked' ? 2 : 1)
  const colW = Math.floor((w - GAP * (per - 1)) / per)

  let body = ''
  let y = 6
  for (let i = 0; i < names.length; i += per) {
    const row = names.slice(i, i + per).map((s, k) => draw(s, d, now, k * (colW + GAP), y, colW))
    body += row.map(r => r.body).join('')
    y += Math.max(...row.map(r => r.h)) + ROW_GAP
  }
  const h = Math.max(1, y - ROW_GAP + 6)

  const palette =
    scheme === 'light'
      ? `svg{${LIGHT};${ACCENTS};${LIGHT_ACCENTS}}`
      : scheme === 'dark'
        ? `svg{${DARK};${ACCENTS}}`
        : `svg{${DARK};${ACCENTS}}@media (prefers-color-scheme: light){svg{${LIGHT};${LIGHT_ACCENTS}}}`
  const source =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<style>${palette}${CLASSES}</style>${body}</svg>`
  return { source, alt: names.map(s => altOf(s, d, now)).join(' '), w, h }
}
