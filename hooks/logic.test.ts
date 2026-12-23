import { test, expect } from 'claude-code/testing'
import { cacheLeft, coldLabel, cacheStream, contextBar, contextFill, countWorktrees, extraBranches, fmtIdle, focusLine, forScheme, isGitCommand, layoutOf, limitDots, limitName, limitPercent, markDots, markRest, parseWorktrees, repoMarks, repoRows, toLimits } from './logic'

const base = { ahead: 0, stateAgeDays: 1, branches: null, worktrees: null, branchNames: [], worktreeList: [], unpushed: [] }

test('isGitCommand matches git and gh commands only', () => {
  expect(isGitCommand('git status')).toBe(true)
  expect(isGitCommand('cd x && git -C y push')).toBe(true)
  expect(isGitCommand('gh auth switch -u a')).toBe(true)
  expect(isGitCommand('ls digit/')).toBe(false)
})

test('repoRows: nothing when everything matches', () => {
  expect(repoRows(base)).toEqual([])
  expect(repoRows({ ahead: null, stateAgeDays: null, branches: null, worktrees: null, branchNames: [], worktreeList: [], unpushed: [] })).toEqual([])
})

test('repoRows: a stale STATE.md is the one text row, the counts are marks', () => {
  const info = { ahead: 2, stateAgeDays: 3, branches: null, worktrees: null, branchNames: [], worktreeList: [], unpushed: [] }
  expect(repoRows(info)).toEqual([{ label: 'STATE.md', value: '3 Tage alt', tone: 'warn' }])
  expect(repoMarks(info)).toEqual([{ label: 'Cm', count: 2, color: '#00d4ff', tone: 'warn' }])
})

test('repoMarks: only branches and worktrees beyond the main ones, in signal orange', () => {
  expect(repoMarks({ ...base, branches: 4, worktrees: 3 })).toEqual([
    { label: 'Br', count: 3, color: '#ff7300', tone: 'normal' },
    { label: 'Wt', count: 2, color: '#ff7300', tone: 'normal' },
  ])
  expect(repoMarks({ ...base, branches: 2, worktrees: 1 }).map(m => m.label)).toEqual(['Br'])
  expect(repoMarks({ ...base, branches: 1, worktrees: 1 })).toEqual([])
  expect(repoMarks({ ...base, branches: null, worktrees: null })).toEqual([])
})

test('markDots: one dot per item up to five, then the figure follows dim', () => {
  const mark = (count: number) => ({ label: 'Br', count, color: '#ff7300', tone: 'normal' as const })
  expect(markDots(mark(1))).toEqual([{ text: '•', color: '#ff7300' }])
  expect(markDots(mark(5))).toEqual([{ text: '•••••', color: '#ff7300' }])
  expect(markDots(mark(8))).toEqual([{ text: '•••••', color: '#ff7300' }])
  expect(markRest(mark(5))).toBeNull()
  expect(markRest(mark(8))).toBe('8')
})

test('countWorktrees counts porcelain entries', () => {
  expect(countWorktrees('worktree C:/a\nHEAD 1\nbranch refs/heads/master\n\nworktree C:/b\nHEAD 2\ndetached\n')).toBe(2)
  expect(countWorktrees('')).toBe(0)
})

const text = (runs: { text: string }[]) => runs.map(r => r.text).join('')

const H = 60 * 60_000

test('cacheStream: a full hour is one dense green run that moves on each frame', () => {
  const a = cacheStream(H, 0, H, 12)
  expect(a).toHaveLength(1)
  expect(a[0]!.color).toBe('#00d4ff')
  expect(text(a)).toMatch(/^[⣿⣷⣯⣟⡿⢿⣻⣽⣾]{12}$/)
  // shifted one cell left
  expect(text(cacheStream(H, 1, H, 12)).slice(0, 11)).toBe(text(a).slice(1))
  expect(cacheStream(H, 7, H, 12)).toEqual(cacheStream(H, 7, H, 12))
})

test('cacheStream: the used share of the hour drains into the dim track on the right', () => {
  // 45 of 60 min left: 9 live cells, 3 track cells
  const runs = cacheStream(45 * 60_000, 0, H, 12)
  expect(text(runs)).toMatch(/^[⣿⣷⣯⣟⡿⢿⣻⣽⣾]{9}⣀{3}$/)
  expect(runs[runs.length - 1]).toEqual({ text: '⣀⣀⣀', color: 'subtle' })
  // 20 min left: 4 live cells
  expect(text(cacheStream(20 * 60_000, 0, H, 12))).toMatch(/^[⣿⣷⣯⣟⡿⢿⣻⣽⣾]{4}⣀{8}$/)
})

test('cacheStream: near expiry the stream gets gaps and flickers, yellow from 30 min, red from 10 min', () => {
  // a TTL equal to what is left keeps every cell live, so only the decay shows
  let gaps = 0
  let flicker = 0
  for (let f = 0; f < 50; f++) {
    const runs = cacheStream(60_000, f, 60_000, 12)
    expect(text(runs)).toHaveLength(12)
    gaps += (text(runs).match(/ /g) ?? []).length
    flicker += runs.filter(r => r.color === 'subtle').length
  }
  expect(gaps).toBeGreaterThan(100)
  expect(flicker).toBeGreaterThan(10)
  expect(cacheStream(31 * 60_000, 0, H, 12)[0]!.color).toBe('#00d4ff')
  expect(cacheStream(20 * 60_000, 0, H, 12)[0]!.color).toBe('#facc15')
  expect(cacheStream(9 * 60_000, 0, 9 * 60_000, 12).some(r => r.color === '#ff5c7a')).toBe(true)
  expect(cacheStream(60_000, 0, 60_000, 12).every(r => r.color === '#ff5c7a' || r.color === 'subtle')).toBe(true)
})

test('cacheLeft: whole minutes left, nothing while cold', () => {
  expect(cacheLeft(42 * 60_000 + 1)).toBe('43m')
  expect(cacheLeft(30_000)).toBe('1m')
  expect(cacheLeft(0)).toBeNull()
  expect(cacheLeft(null)).toBeNull()
})

test('cacheStream: expired or cold leaves the same few dim remnants', () => {
  const gone = cacheStream(0, 3, H, 12)
  expect(gone).toEqual([{ text: ' ⠂   ⠐⠁   ⠈ ', color: 'subtle' }])
  expect(cacheStream(-5, 99, H, 12)).toEqual(gone)
  expect(cacheStream(null, 0, H, 12)).toEqual(gone)
})

test('contextFill measures against the auto-compact window, else the model window', () => {
  expect(contextFill({ tokens: 200_000, window: 1_000_000, breakdown: { rawMaxTokens: 400_000 } })).toEqual({ tokens: 200_000, window: 400_000, percent: 50 })
  expect(contextFill({ tokens: 200_000, window: 1_000_000, breakdown: { rawMaxTokens: 500_000 } })?.percent).toBe(40)
  expect(contextFill({ tokens: 200_000, window: 1_000_000 })?.percent).toBe(20)
  expect(contextFill({ tokens: 450_000, window: 1_000_000, breakdown: { rawMaxTokens: 400_000 } })?.percent).toBe(100)
  expect(contextFill({ window: 1_000_000 })).toBeNull()
})

test('contextBar: only the dim track before the first reading', () => {
  expect(contextBar(null, 5, 8)).toEqual([{ text: '⣀⣀⣀⣀⣀⣀⣀⣀', color: 'subtle' }])
})

test('contextBar: full cells, a filling head and a dot running ahead', () => {
  // 40 % of 64 steps = 26: three full cells, head of 2 dots
  const a = contextBar(40, 0, 8)
  expect(text(a)).toBe('⣿⣿⣿⡀⣀⣀⣀⣀')
  expect(a[0]).toEqual({ text: '⣿⣿⣿⡀⣀', color: '#00d4ff' })
  expect(text(contextBar(40, 1, 8))).toBe('⣿⣿⣿⣀⣀⣀⣀⣀')
  // the lit dot moves one cell on per frame and wraps
  expect(contextBar(40, 1, 8)).toContainEqual({ text: '⣀', color: 'subtle' })
  expect(contextBar(40, 4, 8)[0]).toEqual({ text: '⣿⣿⣿⡀⣀', color: '#00d4ff' })
  expect(contextBar(40, 3, 8).at(-1)).toEqual({ text: '⣀', color: '#00d4ff' })
})

test('contextBar: four cells by default', () => {
  expect(text(contextBar(0, 0))).toHaveLength(4)
})

test('contextBar: colour by fill, full bar without track', () => {
  expect(contextBar(60, 0, 8)[0]!.color).toBe('#facc15')
  expect(contextBar(100, 7, 8)).toEqual([{ text: '⣿⣿⣿⣿⣿⣿⣿⣿', color: '#ff5c7a' }])
  expect(text(contextBar(0, 2, 8))).toHaveLength(8)
  // a narrow band asks for four cells: 50 % is two full cells, then the track
  expect(text(contextBar(50, 1, 4))).toBe('⣿⣿⣀⣀')
  expect(contextBar(null, 0, 4)).toEqual([{ text: '⣀⣀⣀⣀', color: 'subtle' }])
})

test('cacheStream: a narrower width gives fewer cells, 6 stays the default', () => {
  expect(text(cacheStream(H, 0, H, 3))).toHaveLength(3)
  expect(text(cacheStream(H, 0, H))).toHaveLength(6)
  expect(text(cacheStream(null, 0, H, 3))).toHaveLength(3)
})

test('layoutOf: wide from 78 columns, stacked from 42, else tight', () => {
  expect(layoutOf(100)).toBe('wide')
  expect(layoutOf(78)).toBe('wide')
  expect(layoutOf(77)).toBe('stacked')
  expect(layoutOf(42)).toBe('stacked')
  expect(layoutOf(41)).toBe('tight')
})

test('fmtIdle picks the coarsest useful units', () => {
  const H = 3_600_000
  expect(fmtIdle(30_000)).toBe('<1m')
  expect(fmtIdle(6 * 60_000)).toBe('6m')
  expect(fmtIdle(16 * H)).toBe('16h')
  expect(fmtIdle(16 * H + 8 * 60_000)).toBe('16h 8m')
  expect(fmtIdle(50 * H)).toBe('2d 2h')
  expect(coldLabel(16 * H)).toBe('kalt 16h')
})

test('parseWorktrees drops the main checkout and reads dir and branch', () => {
  const porcelain = 'worktree C:/a\nHEAD 1\nbranch refs/heads/master\n\nworktree C:/x/lage-fix\nHEAD 2\nbranch refs/heads/feat/x\n\nworktree C:/y/z\nHEAD 3\ndetached\n'
  expect(parseWorktrees(porcelain)).toEqual([{ dir: 'lage-fix', branch: 'feat/x' }, { dir: 'z', branch: null }])
  expect(parseWorktrees('')).toEqual([])
  // a Windows path with backslashes
  expect(parseWorktrees('worktree C:/a\n\nworktree C:\\dev\\wt\\lage-x\nbranch refs/heads/x\n')).toEqual([{ dir: 'lage-x', branch: 'x' }])
})

test('extraBranches leaves out master, main and the current branch', () => {
  expect(extraBranches(['master', 'feat/a', 'feat/b'], 'feat/b')).toEqual(['feat/a'])
  expect(extraBranches(['main', 'x'], null)).toEqual(['x'])
})

test('focusLine reads the Current focus line', () => {
  expect(focusLine('# State\n**Current focus:** Kein aktiver Task.\n')).toBe('Kein aktiver Task.')
  expect(focusLine('Current focus: Foo\n')).toBe('Foo')
  expect(focusLine('# State\n')).toBe(null)
})

test('toLimits orders seven_day, five_hour, rest', () => {
  expect(toLimits([{ kind: 'five_hour', percentUsed: 4 }, { kind: 'seven_day', percentUsed: 59, resetsAt: 'X' }])).toEqual([
    { kind: 'seven_day', percentUsed: 59, resetsAt: 'X' },
    { kind: 'five_hour', percentUsed: 4, resetsAt: null },
  ])
  expect(toLimits([{ kind: 'spend_limit', percentUsed: 1 }, { kind: 'five_hour', percentUsed: 2 }]).map(l => l.kind)).toEqual(['five_hour', 'spend_limit'])
})

test('limitDots: dots by usage like the fold-out, coloured by how scarce, the rest dim', () => {
  expect(limitDots(40, 10)).toEqual([{ text: '••••', color: '#ff7300' }, { text: '••••••', color: 'subtle' }])
  expect(limitDots(60, 10)[0]!.color).toBe('#facc15')
  expect(limitDots(87, 10)).toEqual([{ text: '•••••••••', color: '#ff5c7a' }, { text: '•', color: 'subtle' }])
  expect(limitDots(0, 10)).toEqual([{ text: '••••••••••', color: 'subtle' }])
  expect(limitDots(130, 10)).toEqual([{ text: '••••••••••', color: '#ff5c7a' }])
  // the band default is five, 20 % per dot
  expect(limitDots(40)).toEqual([{ text: '••', color: '#ff7300' }, { text: '•••', color: 'subtle' }])
})

test('limitPercent rounds and clamps', () => {
  expect(limitPercent(40.4)).toBe('40%')
  expect(limitPercent(86.6)).toBe('87%')
  expect(limitPercent(130)).toBe('100%')
  expect(limitPercent(-3)).toBe('0%')
})

test('limitName shortens the two known windows only', () => {
  expect(limitName('seven_day')).toBe('7D')
  expect(limitName('five_hour')).toBe('5H')
  expect(limitName('spend_limit')).toBe('spend_limit')
})

test('forScheme: a light theme swaps cyan and orange for their ink, leaves the rest', () => {
  const runs = [{ text: 'a', color: '#00d4ff' }, { text: 'b', color: '#ff7300' }, { text: 'c', color: '#ff5c7a' }, { text: 'd', color: 'subtle' }]
  expect(forScheme(runs, 'light').map(r => r.color)).toEqual(['#0e7490', '#b34d00', '#ff5c7a', 'subtle'])
  expect(forScheme(runs, 'dark')).toEqual(runs)
  expect(forScheme(runs, null)).toEqual(runs)
})
