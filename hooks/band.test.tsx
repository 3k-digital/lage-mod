import { test, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { cacheStream } from './logic'

const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

// Answers the mod's state from beneath, as if earlier hooks had written it
function given(on: On, values: Record<string, unknown>) {
  on('state.get', async (_$, e, next) =>
    e.plugin === 'lage' && e.key in values ? { value: { value: values[e.key], version: 1 } } : next(e),
  )
}

test('the desktop band shows the cache in one row and hides a clean repo', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect(await ui.find({ key: 'lage' })).toBeDefined()
  // cold: only the dim remnants of the stream
  expect((await ui.find({ type: 'Text', text: cacheStream(null, 0, 3_600_000)[0]!.text }))?.props.color).toBe('subtle')
  expect(await ui.find({ type: 'Text', text: 'Ungepusht' })).toBeUndefined()
  await ui.unmount()
})

test('repo deviations join the row, in theme colours', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, {
    lastHitAt: 1_000_000 - 5 * 60_000,
    info: { ahead: 3, stateAgeDays: 1, branches: 3, worktrees: 2, branchNames: [], worktreeList: [], unpushed: [] },
    context: 40,
  })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  // 55 of 60 min left: six calm green braille cells (the band is six wide), minutes left
  expect((await ui.find({ type: 'Text', text: /^[⣿⣷⣯⣟⡿⢿⣻⣽⣾]{6}$/ }))?.props.color).toBe('#00d4ff')
  expect((await ui.find({ type: 'Text', text: '⣀' }))?.props.color).toBe('subtle')
  expect(await ui.find({ type: 'Text', text: '55m' })).toBeDefined()
  expect(await ui.find({ key: 'context-bar' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '40%' })).toBeDefined()
  // Cm as a dim label and three cyan dots, no chip, no background, no figure
  expect((await ui.find({ type: 'Text', text: 'Cm' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^•{3}$/ }))?.props.color).toBe('#00d4ff')
  expect((await ui.find({ key: 'mark-Cm' }))?.props.backgroundColor).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Cm 3' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '3' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Ungepusht' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /gh-Account|erwartet/ })).toBeUndefined()
  // Br and Wt as orange dots, two and one
  expect((await ui.find({ type: 'Text', text: 'Br' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: /^•{2}$/ }))?.props.color).toBe('#ff7300')
  expect((await ui.find({ type: 'Text', text: /^•$/ }))?.props.color).toBe('#ff7300')
  expect(await ui.find({ type: 'Text', text: 'Br 2 · Wt 1' })).toBeUndefined()
  expect(await ui.find({ key: 'skills-hub' })).toBeUndefined()
  expect(await ui.find({ key: 'ops-hub' })).toBeUndefined()
  await ui.unmount()
})

test('a smaller auto-compact window sets the percent, after a measurement and after a settings change', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  let rawMaxTokens = 400_000
  const context = { tokens: 200_000, window: 1_000_000, percent: 20 }
  on('session.usage', () => ({
    value: { startedAt: 0, context: { ...context, breakdown: { rawMaxTokens } }, rateLimits: [] } as never,
  }))
  on('classic.ConfigChange', () => ({}))
  on('session.measure', (_$, e) => ({ changed: e.changed }))
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await $.session.measure({ context, rateLimits: [], changed: ['context'] })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '50%' })).toBeDefined()
  rawMaxTokens = 500_000
  await $.classic.ConfigChange({ source: 'user_settings' })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '40%' })).toBeDefined()
  await ui.unmount()
})

test('a narrow band halves the stream to three cells and the context bar to two', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, { lastHitAt: 1_000_000 - 10 * 60_000, context: 100 })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND, props: { ...BAND.props, bodyColumns: 60 } })
  await ui.redraw()
  // 50 of 60 min left: three live cells
  expect((await ui.find({ type: 'Text', text: /^[⣿⣷⣯⣟⡿⢿⣻⣽⣾]{3}$/ }))?.props.color).toBe('#00d4ff')
  // a full context is two red cells, not four
  expect((await ui.find({ type: 'Text', text: '⣿⣿' }))?.props.color).toBe('#ff5c7a')
  expect(await ui.find({ type: 'Text', text: '⣿⣿⣿⣿' })).toBeUndefined()
  await ui.unmount()
})

test('7D and 5H sit in the row as dots with a percent, and the row never grows in height', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, {
    lastHitAt: 1_000_000 - 10 * 60_000,
    limits: [{ kind: 'seven_day', percentUsed: 40, resetsAt: null }, { kind: 'five_hour', percentUsed: 87, resetsAt: null }],
  })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '7D' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '5H' })).toBeDefined()
  // five dots, 20 % each: two orange and three dim for 40, four red for 87
  expect((await ui.find({ type: 'Text', text: '••' }))?.props.color).toBe('#ff7300')
  expect((await ui.find({ type: 'Text', text: '•••' }))?.props.color).toBe('subtle')
  expect((await ui.find({ type: 'Text', text: '••••' }))?.props.color).toBe('#ff5c7a')
  expect((await ui.find({ type: 'Text', text: '40%' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: '87%' }))?.props.dimColor).toBe(true)
  // a growing row would stretch down the column band
  expect((await ui.find({ key: 'lage' }))?.props.flexGrow).toBeUndefined()
  await ui.unmount()
})

test('a narrow band keeps five limit dots', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, { limits: [{ kind: 'seven_day', percentUsed: 40, resetsAt: null }] })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND, props: { ...BAND.props, bodyColumns: 60 } })
  await ui.redraw()
  expect((await ui.find({ type: 'Text', text: '••' }))?.props.color).toBe('#ff7300')
  expect((await ui.find({ type: 'Text', text: '•••' }))?.props.color).toBe('subtle')
  expect(await ui.find({ type: 'Text', text: '••••' })).toBeUndefined()
  await ui.unmount()
})

test('the band stays out of the terminal and out of a survey', async ($, on) => {
  // the engine's own band, answering whatever lage passes on
  on('ui.render', { component: 'AbovePrompt' }, async ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text key="engine">engine</Text>
  })

  const terminal = await $.ui.mount({ plugin: 'lage', surface: 'terminal', ...BAND })
  expect(await terminal.find({ key: 'lage' })).toBeUndefined()
  await terminal.unmount()

  const survey = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND, props: { ...BAND.props, hasSurvey: true } })
  expect(await survey.find({ key: 'lage' })).toBeUndefined()
  await survey.unmount()
})

test('a cache gone cold shows how long, dim, and no countdown', async ($, on) => {
  const H = 3_600_000
  mock.clock(on, { now: 100 * H })
  given(on, { lastHitAt: 100 * H - 17 * H })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect((await ui.find({ type: 'Text', text: 'kalt 16h' }))?.props.dimColor).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^\d+m$/ })).toBeUndefined()
  await ui.unmount()
})

test('without a first hit there is neither kalt nor a countdown', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: /^kalt/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^\d+m$/ })).toBeUndefined()
  await ui.unmount()
})

async function seeded($: any, on: On, event: Record<string, unknown>) {
  mock.store(on)
  mock.clock(on, { now: 10_000_000 })
  on('classic.SessionStart', () => ({}))
  await $.classic.SessionStart(event)
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  return ui
}

test('resume seeds the cache from the idle time', async ($, on) => {
  const ui = await seeded($, on, { source: 'resume', seconds_since_last_response: 600 })
  // hit at 9_400_000, so 50 of 60 min are left
  expect(await ui.find({ type: 'Text', text: '50m' })).toBeDefined()
  await ui.unmount()
})

test('fork seeds the cache too', async ($, on) => {
  const ui = await seeded($, on, { source: 'fork', seconds_since_last_response: 600 })
  expect(await ui.find({ type: 'Text', text: '50m' })).toBeDefined()
  await ui.unmount()
})

test('a resume after more than the TTL lands directly on kalt', async ($, on) => {
  const ui = await seeded($, on, { source: 'resume', seconds_since_last_response: 7200 })
  expect(await ui.find({ type: 'Text', text: 'kalt 1h' })).toBeDefined()
  await ui.unmount()
})

test('clear drops a warm cache', async ($, on) => {
  mock.store(on)
  mock.clock(on, { now: 10_000_000 })
  on('classic.SessionStart', () => ({}))
  await $.classic.SessionStart({ source: 'resume', seconds_since_last_response: 600 })
  await $.classic.SessionStart({ source: 'clear' })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: '50m' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^kalt/ })).toBeUndefined()
  await ui.unmount()
})

test('the arrow folds the detail drawing out and back in', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, { model: 'claude-opus-5-5' })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect((await ui.find({ key: 'lage-fold' }))?.props.label).toBe('▾')
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.press({ key: 'lage-fold' })
  await ui.redraw()
  expect((await ui.find({ key: 'lage-fold' }))?.props.label).toBe('▴')
  expect(String((await ui.find({ type: 'Svg' }))?.props.alt)).toContain('Modell')
  await ui.press({ key: 'lage-fold' })
  await ui.redraw()
  expect(await ui.find({ type: 'Svg' })).toBeUndefined()
  await ui.unmount()
})

test('without any data there is no arrow', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
  await ui.redraw()
  expect(await ui.find({ key: 'lage-fold' })).toBeUndefined()
  await ui.unmount()
})

test('an open fold-out stays open across a remount', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  given(on, { model: 'claude-opus-5-5', open: true })
  for (let i = 0; i < 2; i++) {
    const ui = await $.ui.mount({ plugin: 'lage', surface: 'desktop', ...BAND })
    await ui.redraw()
    expect((await ui.find({ key: 'lage-fold' }))?.props.label).toBe('▴')
    expect(await ui.find({ type: 'Svg' })).toBeDefined()
    await ui.unmount()
  }
})
