import { test, expect } from 'claude-code/testing'

import { detailSvg, esc, fmtReset, schemeOf, sectionsOf } from './detail'
import type { DetailData } from './detail'

const MIN = 60_000
const NOW = 1_000_000_000_000
const at = (ms: number) => new Date(NOW + ms).toISOString()

const EMPTY: DetailData = { cache: null, limits: [], repo: null, focus: null, model: null }

const FULL: DetailData = {
  cache: { idleMs: 12 * MIN, leftMs: 48 * MIN, tokens: 245_000, window: 1_000_000 },
  limits: [
    { kind: 'seven_day', percentUsed: 40, resetsAt: at((3 * 24 + 9) * 60 * MIN) },
    { kind: 'five_hour', percentUsed: 87, resetsAt: at(125 * MIN) },
  ],
  repo: { branches: ['feat&x', 'fix/y'], worktrees: [{ dir: 'lage-x', branch: 'feat&x' }], unpushed: ['feat: a', 'fix: b'] },
  focus: 'Task 4 der lage-Klappe',
  model: 'claude-opus-5-5',
}

test('esc escapes the five markup characters', () => {
  expect(esc('a&b<c>"\'')).toBe('a&amp;b&lt;c&gt;&quot;&#39;')
})

test('fmtReset writes the time to a reset', () => {
  expect(fmtReset(at((3 * 24 + 9) * 60 * MIN), NOW)).toBe('3d 9h')
  expect(fmtReset(at(125 * MIN), NOW)).toBe('2h 5m')
  expect(fmtReset(at(12 * MIN), NOW)).toBe('12m')
  expect(fmtReset(at(-MIN), NOW)).toBe('gleich')
  expect(fmtReset(null, NOW)).toBe('')
})

test('schemeOf reads the theme name', () => {
  expect(schemeOf('dark-daltonized')).toBe('dark')
  expect(schemeOf('light')).toBe('light')
  expect(schemeOf(null)).toBe('auto')
})

test('sectionsOf leaves out every section without data', () => {
  expect(sectionsOf({ ...EMPTY, model: 'm' })).toEqual(['session'])
  expect(sectionsOf({ ...FULL, limits: [] })).not.toContain('limits')
  expect(sectionsOf(EMPTY)).toEqual([])
  expect(sectionsOf(FULL)).toEqual(['cache', 'limits', 'repo', 'project', 'session'])
})

test('detailSvg escapes, stays under the size cap and draws no background', () => {
  const svg = detailSvg(FULL, 100, 'dark', NOW)
  expect(svg.source).toContain('feat&amp;x')
  expect(svg.source).not.toContain('feat&x')
  expect(svg.source).not.toContain('$')
  expect(svg.source).not.toMatch(/<rect[^>]*width="(100%|1260)"/)
  expect(svg.w).toBe(1260)
  expect(svg.h).toBeGreaterThan(0)

  const big = detailSvg({
    ...FULL,
    focus: 'x'.repeat(400),
    repo: { ...FULL.repo!, branches: Array.from({ length: 50 }, (_, i) => `feat/b-${i}`) },
  }, 100, 'dark', NOW)
  expect(big.source.length).toBeLessThanOrEqual(131072)
  expect(big.source).toContain('+45')
})

test('detailSvg follows the scheme', () => {
  expect(detailSvg(FULL, 100, 'auto', NOW).source).toContain('prefers-color-scheme')
  expect(detailSvg(FULL, 100, 'dark', NOW).source).not.toContain('prefers-color-scheme')
})

test('detailSvg alt sums up each drawn section', () => {
  const { alt } = detailSvg(FULL, 100, 'dark', NOW)
  expect(alt).toContain('Cache')
  expect(alt).toContain('Limits')
  expect(alt).toContain('Repo')
  expect(alt).toContain('Fokus')
  expect(alt).toContain('Modell')
  expect(detailSvg({ ...EMPTY, model: 'm' }, 100, 'dark', NOW).alt).toBe('Modell: m.')
})

test('detailSvg stacks the sections on narrow bands', () => {
  const wide = detailSvg(FULL, 100, 'dark', NOW)
  const stacked = detailSvg(FULL, 60, 'dark', NOW)
  const tight = detailSvg(FULL, 30, 'dark', NOW)
  expect(stacked.w).toBe(780)
  expect(stacked.h).toBeGreaterThan(wide.h)
  expect(tight.h).toBeGreaterThan(stacked.h)
})

test('a cold cache draws kalt seit', () => {
  const cold = detailSvg({ ...EMPTY, cache: { idleMs: 3 * 60 * MIN, leftMs: -2 * 60 * MIN, tokens: null, window: null } }, 100, 'light', NOW)
  expect(cold.source).toContain('kalt seit 2h')
  expect(detailSvg(FULL, 100, 'dark', NOW).source).toContain('kalt in 48m')
})

test('limits draw in signal orange, light themes use the ink accents, caps are spaced 0.18em', () => {
  const dark = detailSvg(FULL, 100, 'dark', NOW).source
  expect(dark).toContain('--signal:#ff7300')
  expect(dark).toContain('letter-spacing:0.18em')
  const light = detailSvg(FULL, 100, 'light', NOW).source
  expect(light).toContain('--pulse:#0e7490')
  expect(light).toContain('--signal:#b34d00')
  expect(detailSvg(FULL, 100, 'auto', NOW).source).toContain('--signal:#b34d00')
})
