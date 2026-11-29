import { expect, mock, test } from 'claude-code/testing'
import { boot } from './world'

const VID = 'mcp__inline-image__show_video'
const start = ($: any) => $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })
const resultOf = (r: unknown) => String((r as { result?: unknown }).result ?? JSON.stringify(r))
const target = (id: string, output: string, onScreen?: unknown) => ({
  plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: id,
  props: { tool_use_id: id, tool: VID, output, isErrored: false, ...(onScreen === undefined ? {} : { onScreen }) },
  viewport: { columns: 120, rows: 50 },
}) as never

async function shownClip($: any, on: any, id: string, extra: Record<string, unknown> = {}, files: Record<string, string> = { '/c/a.mp4': 'x' }, audio = false) {
  const clock = mock.clock(on)
  const w = boot(on, { files, ownClock: true, audio })
  await start($)
  const output = resultOf(await $.tool.call({ tool: VID, tool_use_id: id, path: '/c/a.mp4', ...extra }))
  return { clock, w, output }
}

// 12 fps: one frame every 83.3 ms.
const FRAME = 1000 / 12

test('a fresh show_video starts playing on its own', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v1')
  await $.ui.mount(target('v1', output))
  await clock.advance(FRAME * 3 + 1)
  const blits = w.blits.filter(b => b.requestId === 'v1' && b.key === 'view')
  expect(blits.length).toBeGreaterThanOrEqual(2)
  expect(JSON.stringify(blits.at(-1)!.source)).toMatch(/f0000[3-4]\.png/)
})

test('a row from before this load does not autoplay', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v2')
  await start($)
  await $.ui.mount(target('v2', output))
  await clock.advance(FRAME * 3 + 1)
  expect(w.blits.filter(b => b.requestId === 'v2').length).toBe(0)
})

test('scrolling a playing row out of view stops it', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v3')
  const mounted = await $.ui.mount(target('v3', output))
  await clock.advance(FRAME * 2 + 1)
  await mounted.unmount()
  await $.ui.mount(target('v3', output, null))
  const before = w.blits.length
  await clock.advance(FRAME * 6)
  expect(w.blits.length).toBe(before)
})

test('a reload stops every player', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v4')
  await $.ui.mount(target('v4', output))
  await clock.advance(FRAME * 2 + 1)
  await start($)
  const before = w.blits.length
  await clock.advance(FRAME * 6)
  expect(w.blits.length).toBe(before)
})

test('the play button pauses and resumes', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v5')
  const mounted = await $.ui.mount(target('v5', output))
  await clock.advance(FRAME * 2 + 1)
  await mounted.press({ key: 'play' })
  const paused = w.blits.length
  await clock.advance(FRAME * 4)
  expect(w.blits.length).toBe(paused)
  await mounted.press({ key: 'play' })
  await clock.advance(FRAME * 2 + 1)
  expect(w.blits.length).toBeGreaterThan(paused)
})

test('a compare plays both sides, the before side on its own clock', async ($, on) => {
  const { clock, w, output } = await shownClip($, on, 'v6', { compare: '/c/old.mp4' }, { '/c/a.mp4': 'x', '/c/old.mp4': 'y' })
  const mounted = await $.ui.mount(target('v6', output))
  await mounted.press({ key: 'tab-compare' })
  await clock.advance(FRAME * 3 + 1)
  const keys = new Set(w.blits.filter(b => b.requestId === 'v6').map(b => b.key))
  expect(keys.has('view-a')).toBe(true)
  expect(keys.has('view-b')).toBe(true)
})

for (const audio of [true, false]) {
  test(`a clip ${audio ? 'with' : 'without'} sound ${audio ? 'starts' : 'does not start'} a soundtrack`, async ($, on) => {
    const spawned: string[][] = []
    on('process.spawn', async function* ($, e) {
      spawned.push([...(e as { argv: string[] }).argv])
      return { value: { exitCode: 0 } } as never
    })
    const { clock, output } = await shownClip($, on, `s-${audio}`, {}, { '/c/a.mp4': 'x' }, audio)
    await $.ui.mount(target(`s-${audio}`, output))
    await clock.advance(FRAME + 1)
    expect(spawned.length).toBe(audio ? 1 : 0)
    if (audio) expect(spawned[0]!.slice(0, 2)).toEqual(['ffplay', '-nodisp'])
  })
}

test('sound follows the playhead through pause, resume and a seek', async ($, on) => {
  const spawned: string[][] = []
  on('process.spawn', async function* ($, e) {
    spawned.push([...(e as { argv: string[] }).argv])
    return { value: { exitCode: 0 } } as never
  })
  const { clock, output } = await shownClip($, on, 'sf', {}, { '/c/a.mp4': 'x' }, true)
  const mounted = await $.ui.mount(target('sf', output))
  await clock.advance(FRAME * 12 + 1)
  await mounted.press({ key: 'play' })
  await mounted.press({ key: 'play' })
  await clock.settle()
  expect(spawned.length).toBe(2)
  const at = Number(spawned[1]![spawned[1]!.indexOf('-ss') + 1])
  expect(at).toBeGreaterThan(0.9)
  expect(at).toBeLessThan(1.2)
  await mounted.press({ key: 'seek-0' })
  await clock.settle()
  expect(spawned.length).toBe(3)
  expect(spawned[2]![spawned[2]!.indexOf('-ss') + 1]).toBe('0')
})

test('/clear stops every player and its sound', async ($, on) => {
  on('session.end', () => ({ sessionId: 's' }) as never)
  const { clock, w, output } = await shownClip($, on, 'c1')
  await $.ui.mount(target('c1', output))
  await clock.advance(FRAME * 2 + 1)
  await $.session.end({ reason: 'clear' } as never)
  const before = w.blits.length
  await clock.advance(FRAME * 6)
  expect(w.blits.length).toBe(before)
})

test('over SSH, pausing stops the sound on the client', async ($, on) => {
  on('process.spawn', async function* () {
    return { value: { exitCode: 0 } } as never
  })
  const clock = mock.clock(on)
  const w = boot(on, { files: { '/c/a.mp4': 'x' }, ownClock: true, audio: true, tmux: 'on', remote: '10.0.0.2' })
  await start($)
  const output = resultOf(await $.tool.call({ tool: VID, tool_use_id: 'rs', path: '/c/a.mp4' } as never))
  const mounted = await $.ui.mount(target('rs', output))
  await clock.advance(FRAME * 3 + 1)
  await mounted.press({ key: 'play' })
  await clock.settle()
  const stop = w.runs.find(r => String(r[1]).endsWith('/scripts/remote-stop.sh'))
  expect(stop?.slice(2)).toEqual(['10.0.0.2', 'rs', ''])
})

test('an autoplaying row shows the pause button, not play', async ($, on) => {
  const { output } = await shownClip($, on, 'pb')
  const mounted = await $.ui.mount(target('pb', output))
  const play = JSON.stringify(await mounted.drawn()).match(/"key":"play"[^}]*"label":"([^"]+)"|"label":"([^"]+)"[^}]*"key":"play"/)
  expect(play?.[1] ?? play?.[2]).toBe('❚❚')
})

test('over SSH with the client unreachable, the clip plays silent and says why once', async ($, on) => {
  const spawned: string[][] = []
  on('process.spawn', async function* ($, e) {
    spawned.push([...(e as { argv: string[] }).argv])
    return { value: { exitCode: 0 } } as never
  })
  const clock = mock.clock(on)
  const w = boot(on, { files: { '/c/a.mp4': 'x' }, ownClock: true, audio: true, sshConnection: '192.168.10.4 5 1 22', unreachable: true })
  await start($)
  const output = resultOf(await $.tool.call({ tool: VID, tool_use_id: 'un', path: '/c/a.mp4' } as never))
  const mounted = await $.ui.mount(target('un', output))
  await clock.advance(FRAME * 2 + 1)
  await mounted.press({ key: 'play' })
  await mounted.press({ key: 'play' })
  await clock.settle()
  expect(spawned.length).toBe(0)
  expect(w.toasts.length).toBe(1)
  expect(w.toasts[0]).toContain('192.168.10.4')
  expect(w.blits.filter(b => b.requestId === 'un').length).toBeGreaterThan(0)
})

test('over SSH a reverse tunnel carries the sound when the client is unreachable', async ($, on) => {
  const spawned: string[][] = []
  on('process.spawn', async function* ($, e) {
    spawned.push([...(e as { argv: string[] }).argv])
    return { value: { exitCode: 0 } } as never
  })
  const clock = mock.clock(on)
  const w = boot(on, { files: { '/c/a.mp4': 'x' }, ownClock: true, audio: true, sshConnection: '192.168.10.4 5 1 22', unreachable: true, tunnel: true })
  await start($)
  const output = resultOf(await $.tool.call({ tool: VID, tool_use_id: 'tn', path: '/c/a.mp4' } as never))
  const mounted = await $.ui.mount(target('tn', output))
  await clock.advance(FRAME + 1)
  await clock.settle()
  expect(spawned.length).toBe(1)
  expect(spawned[0]!.slice(3)).toEqual(['localhost', '0', 'tn', '2222'])
  expect(w.toasts.length).toBe(0)
  await mounted.press({ key: 'play' })
  await clock.settle()
  const stop = w.runs.find(r => String(r[1]).endsWith('/scripts/remote-stop.sh'))
  expect(stop?.slice(2)).toEqual(['localhost', 'tn', '2222'])
})
