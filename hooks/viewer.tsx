import type { Elements, ImageSource, RenderChildren, RenderSurface, Timer } from 'claude-code'

import type { Check, KeyChange, Shown, Summary } from '../types'
import { clock, fit } from './media'
import type { Notice } from './notices'
import { anchors, frameOf } from './sync'

// One picture or player, drawn as a tool's result row or in the /img pane.
// Everything here is pure: register.tsx resolves the files to draw and hands
// in their sources and the button handlers.

export type Ui = Elements['terminal']
// The JSX factory: global only inside the hooks module, so it is handed in.
export type H = typeof h

// Playback and view state per drawn site (a result row's tool_use_id, or the pane).
export type Player = {
  frame: number
  timer?: Timer
  isPlaying?: boolean
  isCompare?: boolean
  // which side a still view shows when not comparing
  side?: 'original' | 'updated'
  // which history entry the compared side shows
  step?: number
  // scrolled out of view since it was last drawn
  wasAway?: boolean
  // back in view: send the frame on screen again after drawing
  resend?: boolean
  hasAutoplayed?: boolean
  stopAudio?: () => void
}
const players = new Map<string, Player>()
export const player = (site: string): Player => {
  let one = players.get(site)
  if (!one) players.set(site, (one = { frame: 0 }))
  return one
}
export const allPlayers = () => players

export const SIDE = 40
export const WIDE_ENOUGH = 110
export const sidebarFits = (columns: number) => columns >= WIDE_ENOUGH
const BAR = 20

export type Layout = { pictures: 1 | 2; columns: number; rows: number; sidebar: boolean; width: number }

const hasReport = (shown: Shown) =>
  !!(shown.changes?.length || shown.checks?.length || shown.summary?.length || shown.history?.length)

// The window's size in cells: never wider than the terminal less a margin,
// the report beside the picture only when there is room for both.
export function layout(shown: Shown, columns: number, rows: number, isCompare: boolean, inPane: boolean): Layout {
  const width = Math.max(20, columns - 4)
  const sidebar = hasReport(shown) && sidebarFits(columns)
  const area = sidebar ? width - SIDE - 1 : width
  const pictures: 1 | 2 = isCompare && shown.compare ? 2 : 1
  const each = pictures === 2 ? Math.floor((area - 1) / 2) : area
  const maxRows = Math.max(4, inPane ? rows - 6 : Math.min(30, rows - 8))
  const box = fit(shown.width, shown.height, each, maxRows)
  return { pictures, columns: box.columns, rows: box.rows, sidebar, width }
}

// The compared side, after a history step.
export function compareOf(shown: Shown, step?: number): Shown | undefined {
  if (!shown.compare) return undefined
  if (!shown.history?.length || step === undefined) return shown.compare
  const h = shown.history[Math.max(0, Math.min(step, shown.history.length - 1))]!
  return { ...shown.compare, path: h.path, source: h.path, note: h.note, title: h.note || shown.compare.title }
}

// The frame the before side shows while the updated side is at i.
export function beforeFrame(before: Shown, updated: Shown, i: number): number {
  if (!before.frames) return 0
  const u = updated.frames
  if (!u) return 0
  const b = before.frames
  return frameOf(anchors(updated.checks, before.checks), i, u.fps, u.duration, b.fps, b.duration, b.count)
}

// One picture to draw: which item, at which frame, under which key.
export type Side = { key: 'view' | 'view-a' | 'view-b'; view: Shown; frame: number }
export type Plan = { layout: Layout; sides: Side[]; before?: Shown }

export function planView(shown: Shown, p: Player, columns: number, rows: number, inPane: boolean): Plan {
  const isCompare = !!(p.isCompare && shown.compare)
  const L = layout(shown, columns, rows, isCompare, inPane)
  const before = compareOf(shown, p.step ?? shown.historyAt)
  const i = shown.frames ? Math.min(p.frame, shown.frames.count - 1) : 0
  if (L.pictures === 2 && before) {
    return { layout: L, before, sides: [{ key: 'view-a', view: before, frame: beforeFrame(before, shown, i) }, { key: 'view-b', view: shown, frame: i }] }
  }
  if (!isCompare && p.side === 'original' && before) {
    return { layout: L, before, sides: [{ key: 'view', view: before, frame: beforeFrame(before, shown, i) }] }
  }
  return { layout: L, before, sides: [{ key: 'view', view: shown, frame: i }] }
}

export type Handlers = {
  toggle: () => void
  seek: (frame: number) => void
  // a tab or history change: the handler sets state, then this redraws
  redraw: () => void
  // both absent when the files are not on the person's machine: they would
  // open on the remote desktop
  open?: () => void
  reveal?: () => void
  // the picture on screen to the clipboard of the terminal the person is at,
  // which over ssh is their own machine's
  copy: () => void
}

export function Viewer(h: H, ui: Ui, shown: Shown, p: Player, plan: Plan, sources: Record<string, ImageSource>, act: Handlers) {
  const { Box, Text, Button, Image } = ui
  const L = plan.layout
  const pics: RenderChildren[] = []
  if (plan.sides.length === 2) {
    const [a, b] = plan.sides as [Side, Side]
    pics.push(
      <Box key="pair" flexDirection="row" gap={1}>
        <Box flexDirection="column">
          <Text dimColor>{a.view.title || 'Original'}</Text>
          <Image key="view-a" source={sources['view-a']!} columns={L.columns} rows={L.rows} alt="(original: terminal cannot draw it)" />
        </Box>
        <Box flexDirection="column">
          <Text dimColor>Updated</Text>
          <Image key="view-b" source={sources['view-b']!} columns={L.columns} rows={L.rows} alt="(updated: terminal cannot draw it)" />
        </Box>
      </Box>,
    )
  } else {
    pics.push(<Image key="view" source={sources['view']!} columns={L.columns} rows={L.rows} alt="(picture: terminal cannot draw it)" />)
  }

  const isCompare = plan.sides.length === 2
  const i = shown.frames ? Math.min(p.frame, shown.frames.count - 1) : 0
  const t = shown.frames ? i / shown.frames.fps : 0
  const controls: RenderChildren[] = []
  if (shown.frames) {
    const f = shown.frames
    const at = Math.min(BAR - 1, Math.floor((i / Math.max(1, f.count - 1)) * (BAR - 1)))
    controls.push(<Button key="play" label={p.isPlaying ? '❚❚' : '▶'} onPress={() => act.toggle()} />)
    controls.push(<Text key="t-now">{` ${clock(t)} `}</Text>)
    for (let k = 0; k < BAR; k++) {
      const target = Math.round((k / (BAR - 1)) * (f.count - 1))
      controls.push(<Button key={`seek-${k}`} plain label={k <= at ? '█' : '░'} onPress={() => act.seek(target)} />)
    }
    controls.push(<Text key="t-end">{` ${clock(f.duration)}`}</Text>)
  }
  if (shown.compare) {
    const tab = (key: string, label: string, on: boolean, apply: () => void) => (
      <Button key={key} label={label} variant={on ? 'primary' : 'secondary'} onPress={() => (apply(), act.redraw())} />
    )
    controls.push(<Text key="gap-tabs"> </Text>)
    controls.push(tab('tab-original', 'Original', !isCompare && p.side === 'original', () => ((p.isCompare = false), (p.side = 'original'))))
    controls.push(tab('tab-updated', 'Updated', !isCompare && p.side !== 'original', () => ((p.isCompare = false), (p.side = 'updated'))))
    controls.push(tab('tab-compare', 'Compare', isCompare, () => (p.isCompare = true)))
  }
  if (shown.history && shown.history.length > 1 && !shown.frames) {
    const n = shown.history.length
    const step = p.step ?? shown.historyAt ?? n - 1
    controls.push(<Text key="gap-hist"> </Text>)
    controls.push(<Button key="hist-prev" label="◀" onPress={() => ((p.step = Math.max(0, step - 1)), (p.isCompare = true), act.redraw())} />)
    controls.push(<Text key="hist-at">{` v${step + 1}/${n + 1} `}</Text>)
    controls.push(<Button key="hist-next" label="▶" onPress={() => ((p.step = Math.min(n - 1, step + 1)), (p.isCompare = true), act.redraw())} />)
  }
  controls.push(<Text key="gap-files"> </Text>)
  controls.push(<Button key="copy" label="Copy" onPress={() => act.copy()} />)
  if (act.open) {
    const open = act.open
    controls.push(<Button key="open" label="Open" onPress={() => open()} />)
  }
  if (act.reveal) {
    const reveal = act.reveal
    controls.push(<Button key="reveal" label="Reveal" onPress={() => reveal()} />)
  }

  const report = Report(h, ui, shown, t, plan.before, L.sidebar ? SIDE : L.width)
  return (
    <Box flexDirection="column" width={L.width}>
      <Box flexDirection="row" gap={1}>
        <Box flexDirection="column">{pics}</Box>
        {L.sidebar && report ? <Box flexDirection="column" width={SIDE}>{report}</Box> : null}
      </Box>
      <Box flexDirection="row" flexWrap="wrap">{controls}</Box>
      {!L.sidebar && report ? <Box flexDirection="column" marginTop={1}>{report}</Box> : null}
    </Box>
  )
}

// What changed, the checks run, the summary and the versions; for a clip,
// the change at the playhead is marked and checks light up as they are reached.
function Report(h: H, ui: Ui, shown: Shown, t: number, before: Shown | undefined, width: number) {
  const { Box, Text } = ui
  const changes: KeyChange[] = shown.changes ?? []
  const checks: Check[] = shown.checks ?? []
  const summary: Summary[] = shown.summary ?? []
  if (!hasReport(shown)) return null
  let nowChange = -1
  if (shown.frames) changes.forEach((c, k) => c.at !== undefined && c.at <= t + 0.01 && (nowChange = k))
  const out: RenderChildren[] = []
  if (changes.length) {
    out.push(<Text key="h-changes" bold>WHAT CHANGED</Text>)
    changes.forEach((c, k) =>
      out.push(
        <Text key={`change-${k}`} wrap="truncate-end" inverse={k === nowChange}>
          {`${c.at !== undefined && shown.frames ? `${clock(c.at)} ` : '• '}${c.title}${c.detail ? `: ${c.detail}` : ''}`}
        </Text>,
      ),
    )
  }
  if (checks.length) {
    out.push(<Text key="h-checks" bold>CHECKS</Text>)
    checks.forEach((c, k) => {
      const reached = !shown.frames || c.at === undefined || c.at <= t + 0.01
      out.push(
        <Text key={`check-${k}`} wrap="truncate-end" color={reached ? (c.ok ? 'green' : 'red') : undefined} dimColor={!reached}>
          {`${c.ok ? '✓' : '✗'} ${c.name}${c.at !== undefined && shown.frames ? ` ${clock(c.at)}` : ''}`}
        </Text>,
      )
    })
  }
  if (summary.length) {
    out.push(<Text key="h-summary" bold>{summary.every(s => s.ok) ? 'All checks passed' : 'Some checks failed'}</Text>)
    summary.forEach((s, k) =>
      out.push(
        <Text key={`sum-${k}`} wrap="truncate-end" color={s.ok ? 'green' : 'red'}>
          {`${s.ok ? '✓' : '✗'} ${s.label}${s.total ? ` ${s.passed ?? 0}/${s.total}` : ''}`}
        </Text>,
      ),
    )
  }
  if (shown.history?.length) {
    out.push(<Text key="h-versions" bold>VERSIONS</Text>)
    shown.history.forEach((v, k) =>
      out.push(<Text key={`ver-${k}`} wrap="truncate-end" dimColor={v.path !== before?.path}>{`v${k + 1} ${v.note ?? ''}`}</Text>),
    )
    out.push(<Text key="ver-now" wrap="truncate-end">{`v${shown.history.length + 1} ${shown.note ?? ''} (now)`}</Text>)
  }
  return <Box flexDirection="column" width={width}>{out}</Box>
}

// A failure, drawn where the picture would be, with the prompt to fix it.
export function NoticeBox(h: H, ui: Ui, width: number, n: Notice, onCopy: (surface: RenderSurface) => void) {
  const { Box, Text, Button } = ui
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="yellow" paddingX={1} width={Math.max(30, Math.min(width, 100))}>
      <Text bold>{n.title}</Text>
      <Text wrap="wrap">{n.text}</Text>
      <Box flexDirection="row" marginTop={1}>
        <Button key="copy-prompt" label="Copy prompt" onPress={press => onCopy(press.surface)} />
      </Box>
    </Box>
  )
}
