import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { RepoInfo } from '../types'
import { detailSvg, schemeOf, sectionsOf } from './detail'
import type { DetailData, Scheme } from './detail'
import { cacheLeft, cacheStream, coldLabel, CONTEXT_WIDTH, contextBar, contextFill, countWorktrees, extraBranches, focusLine, forScheme, isGitCommand, layoutOf, limitDots, limitName, limitPercent, markDots, markRest, parseWorktrees, repoMarks, repoRows, STREAM_WIDTH, toLimits, TONE_COLOR, TTL_MS } from './logic'

const TICK_MS = 15 * 1000
// Frame of the cache stream; frames only run while the cache is warm.
const FRAME_MS = 300

const lastHitAt = atom({ plugin: 'lage', key: 'lastHitAt' } as const, null)
const now = atom({ plugin: 'lage', key: 'now' } as const, null)
const info = atom({ plugin: 'lage', key: 'info' } as const, null)
const context = atom({ plugin: 'lage', key: 'context' } as const, null)
const limits = atom({ plugin: 'lage', key: 'limits' } as const, [])
const tokens = atom({ plugin: 'lage', key: 'tokens' } as const, null)
const focus = atom({ plugin: 'lage', key: 'focus' } as const, null)
const model = atom({ plugin: 'lage', key: 'model' } as const, null)
// Whether the detail fold-out is open; survives reloads, never opens by itself
const open = atom({ plugin: 'lage', key: 'open' } as const, false)
// The app theme for the drawing's palette, null until first read
const scheme = atom({ plugin: 'lage', key: 'scheme' } as const, null)

// stdout of a successful command, null on failure or when it cannot start
async function out($: EngineInterface, argv: string[]): Promise<string | null> {
  try {
    const r = await $.process.run(argv, { timeoutMs: 5000 })
    if (r.exitCode !== 0) return null
    return r.stdout.trim()
  } catch {
    return null
  }
}

async function collect($: EngineInterface): Promise<RepoInfo | null> {
  if ((await out($, ['git', 'rev-parse', '--is-inside-work-tree'])) === null) return null

  const ahead = await out($, ['git', 'rev-list', '--count', '@{u}..HEAD'])
  const heads = await out($, ['git', 'for-each-ref', '--format=x', 'refs/heads'])
  const worktrees = await out($, ['git', 'worktree', 'list', '--porcelain'])

  const names = await out($, ['git', 'for-each-ref', '--format=%(refname:short)', 'refs/heads'])
  const current = await out($, ['git', 'branch', '--show-current'])
  const subjects = await out($, ['git', 'log', '@{u}..HEAD', '--format=%s', '-n', '5'])

  let stateAgeDays: number | null = null
  try {
    const stat = await $.fs.stat('.planning/STATE.md')
    stateAgeDays = Math.max(0, Math.floor(((await $.clock.now()) - stat.mtimeMs) / 86_400_000))
  } catch {
    stateAgeDays = null
  }

  return {
    ahead: ahead === null ? null : Number(ahead),
    stateAgeDays,
    branches: heads === null ? null : heads.split('\n').filter(Boolean).length,
    worktrees: worktrees === null ? null : countWorktrees(worktrees),
    branchNames: names === null ? [] : extraBranches(names.split('\n').filter(Boolean), current || null),
    worktreeList: worktrees === null ? [] : parseWorktrees(worktrees),
    unpushed: subjects === null ? [] : subjects.split('\n').filter(Boolean),
  }
}

// The focus line of .planning/STATE.md, null when the file or the line is missing
async function readFocus($: EngineInterface): Promise<string | null> {
  try {
    return focusLine(await $.fs.read('.planning/STATE.md'))
  } catch {
    return null
  }
}

async function tick($: EngineInterface) {
  const t = await $.clock.now()
  await update($, now, () => t)
}

// Moves the stream on while the cache is warm, plus the one frame that shows it gone
async function frame($: EngineInterface) {
  const hit = await read($, lastHitAt)
  if (hit === null) return
  const t = await $.clock.now()
  const shown = (await read($, now)) ?? 0
  if (shown < hit + TTL_MS) await update($, now, () => t)
}

// The plain figures measure against the model's window; only the breakdown knows a smaller
// auto-compact window, so ask for it (estimated locally, no API call)
async function refreshContext($: EngineInterface) {
  try {
    const u = await $.session.usage({ breakdown: 'summary' })
    const next = contextFill(u.context)
    await update($, context, () => next?.percent ?? null)
    await update($, limits, () => toLimits(u.rateLimits))
    await update($, tokens, () => (next === null ? null : { tokens: next.tokens, window: next.window }))
  } catch {
    // no usage, no context figure
  }
}

async function refreshModel($: EngineInterface) {
  try {
    const m = await $.session.model()
    await update($, model, () => m)
  } catch {
    // no model name, no model line
  }
}

// The Svg does not follow the app theme, so read the theme row; auto when that fails
async function refreshScheme($: EngineInterface) {
  let next: Scheme = 'auto'
  try {
    const v = (await $.config.list()).find(r => r.key === 'theme')?.value
    next = schemeOf(typeof v === 'string' ? v : null)
  } catch {
    // no config, auto
  }
  await update($, scheme, () => next)
}

async function refreshRepo($: EngineInterface) {
  try {
    const next = await collect($)
    const line = await readFocus($)
    await update($, info, () => next)
    await update($, focus, () => line)
  } catch {
    // failure means no repo data, never a crash
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    $.clock.every(TICK_MS, () => {
      void tick($).catch(() => undefined)
    })
    $.clock.every(FRAME_MS, () => {
      void frame($).catch(() => undefined)
    })
    void refreshRepo($)
    void refreshContext($)
    void refreshModel($)
    void refreshScheme($).catch(() => undefined)

    return next(e)
  })

  on('config.set', { key: 'theme' }, async ($, e, next) => {
    const r = await next(e)
    void refreshScheme($).catch(() => undefined)

    return r
  })

  // The auto-compact window lives in the settings and can change mid-session
  on('classic.ConfigChange', async ($, e, next) => {
    const r = await next(e)
    void refreshContext($)

    return r
  }).catch(($, e, next) => next(e))

  // One row above the prompt: cache, repo deviations, context. Desktop only, yields to a survey.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop' || e.props.hasSurvey) return next(e)
    const { Box, Text, Button, Svg } = $.ui.resolve(e)

    const hit = await read($, lastHitAt)
    const t = (await read($, now)) ?? (await $.clock.now())
    const repo = await read($, info)
    const fill = await read($, context)
    const tok = await read($, tokens)

    const f = Math.floor(t / FRAME_MS)
    const left = hit === null ? null : hit + TTL_MS - t
    const columns = e.props.bodyColumns ?? 100
    const layout = layoutOf(columns)
    const cold = left !== null && left <= 0
    const theme = await read($, scheme)
    const stream = forScheme(cacheStream(left, f, TTL_MS, layout === 'wide' ? STREAM_WIDTH : STREAM_WIDTH / 2), theme)
    const minutes = cacheLeft(left)
    const bar = forScheme(contextBar(fill, f, layout === 'wide' ? CONTEXT_WIDTH : CONTEXT_WIDTH / 2), theme)
    // Narrow bands keep the alarms and drop the plain Br/Wt counts
    const marks = (repo === null ? [] : repoMarks(repo)).filter(m => layout === 'wide' || m.tone !== 'normal')
    const items = (repo === null ? [] : repoRows(repo)).filter(r => layout === 'wide' || r.tone !== 'normal')

    // What the fold-out draws; lists default to empty for an info stored before 0.8
    const data: DetailData = {
      cache: hit === null || left === null ? null : { idleMs: t - hit, leftMs: left, tokens: tok?.tokens ?? null, window: tok?.window ?? null },
      limits: await read($, limits),
      repo: repo === null ? null : { branches: repo.branchNames ?? [], worktrees: repo.worktreeList ?? [], unpushed: repo.unpushed ?? [] },
      focus: await read($, focus),
      model: await read($, model),
    }
    const hasDetail = sectionsOf(data).length > 0
    const isOpen = hasDetail && (await read($, open))
    const detail = isOpen ? detailSvg(data, columns, theme ?? 'auto', t) : null

    // The cache as a draining braille stream (one Text per colour run),
    // repo deviations; the context bar and the fold arrow sit flush right, the drawing below
    return (
      <Box key="lage-band" flexDirection="column" flexGrow={1}>
        <Box key="lage" gap={2}>
          <Box key="cache" gap={1} flexShrink={0}>
            {cold && <Text key="cache-cold" dimColor>{coldLabel(-left)}</Text>}
            {!cold && (
              <Box key="cache-stream">
                {stream.map((r, i) => <Text key={`cache-${i}`} color={r.color}>{r.text}</Text>)}
              </Box>
            )}
            {!cold && minutes !== null && <Text key="cache-left" dimColor>{minutes}</Text>}
          </Box>
          {data.limits.map(l => (
            <Box key={`limit-${l.kind}`} gap={1} flexShrink={0}>
              <Text dimColor>{limitName(l.kind)}</Text>
              <Box key={`limit-${l.kind}-dots`}>
                {forScheme(limitDots(l.percentUsed), theme).map((r, i) => <Text key={`limit-${l.kind}-${i}`} color={r.color}>{r.text}</Text>)}
              </Box>
              <Text key={`limit-${l.kind}-percent`} dimColor>{limitPercent(l.percentUsed)}</Text>
            </Box>
          ))}
          {marks.map(m => (
            <Box key={`mark-${m.label}`} gap={1} flexShrink={0}>
              <Text dimColor>{m.label}</Text>
              {forScheme(markDots(m), theme).map((r, i) => <Text key={`mark-${m.label}-${i}`} color={r.color}>{r.text}</Text>)}
              {markRest(m) !== null && <Text key={`mark-${m.label}-rest`} dimColor>{markRest(m)}</Text>}
            </Box>
          ))}
          {items.map(r => (
            <Box key={r.label} gap={1} flexShrink={0}>
              <Text dimColor>{r.label}</Text>
              <Text color={TONE_COLOR[r.tone]}>{r.value}</Text>
            </Box>
          ))}
          <Box key="spacer" flexGrow={1} />
          <Box key="context" gap={1} flexShrink={0}>
            <Box key="context-bar">
              {bar.map((r, i) => <Text key={`context-${i}`} color={r.color}>{r.text}</Text>)}
            </Box>
            {fill !== null && <Text key="context-percent" dimColor>{`${Math.round(fill)}%`}</Text>}
          </Box>
          {hasDetail && <Button key="lage-fold" plain dimColor label={isOpen ? '▴' : '▾'} onPress={() => update($, open, o => !o)} />}
        </Box>
        {detail !== null && <Svg key="lage-detail" source={detail.source} alt={detail.alt} width={detail.w} height={detail.h} />}
      </Box>
    )
  })

  // The engine pushes the context fill whenever it moves
  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('context')) {
      // The pushed percent is against the model's window, see refreshContext
      await refreshContext($)
    }
    if (e.changed.includes('rateLimits')) {
      await update($, limits, () => toLimits(e.rateLimits))
    }
    return next(e)
  })

  // A resumed or forked session knows how long it was away; clear and compact empty the cache.
  on('classic.SessionStart', async ($, e, next) => {
    const r = await next(e)
    if (e.source === 'clear' || e.source === 'compact') {
      await update($, lastHitAt, () => null)
    } else if ((e.source === 'resume' || e.source === 'fork') && typeof e.seconds_since_last_response === 'number') {
      const t = await $.clock.now()
      const away = e.seconds_since_last_response * 1000
      await update($, lastHitAt, () => t - away)
      await update($, now, () => t)
    }
    return r
  }).catch(($, e, next) => next(e)) // a band that fails to seed never holds up the session

  // Every main-thread request reads the cached prefix and resets its TTL.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const t = await $.clock.now()
      await update($, lastHitAt, () => t)
      await update($, now, () => t)
    }

    return yield* next(e)
  })

  // The model can change between turns (/model), so read it again at each main-thread end
  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined) {
      void refreshModel($)
      void refreshContext($)
    }

    return r
  })

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    if (isGitCommand(e.command)) void refreshRepo($)

    return ran
  })
}
