import { expect, test } from 'claude-code/testing'
import { layout } from '../hooks/viewer'
import { boot, PNG_800X480 } from './world'

const IMG = 'mcp__inline-image__show_image'
const start = ($: { session: { start: (e: never) => Promise<unknown> } }) =>
  $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
const resultOf = (r: unknown) => String((r as { result?: unknown }).result ?? JSON.stringify(r))

type Node = { type?: string; key?: string; children?: unknown; props?: Record<string, unknown> & { children?: unknown } }
const walk = (tree: unknown, out: Node[] = []): Node[] => {
  if (Array.isArray(tree)) tree.forEach(t => walk(t, out))
  else if (tree && typeof tree === 'object') {
    out.push(tree as Node)
    walk((tree as Node).children, out)
    walk((tree as Node).props?.children, out)
  }
  return out
}
const keyOf = (n: Node) => n.key ?? (n.props?.key as string | undefined)
const images = (tree: unknown) => walk(tree).filter(n => n.type === 'Image')
const keys = (tree: unknown) => walk(tree).map(keyOf).filter(Boolean) as string[]

async function shownRow($: any, on: any, columns: number, input: Record<string, unknown>, files: Record<string, string>, extra: { tmux?: 'on' | 'off'; remote?: string; sshConnection?: string; copyFails?: string; os?: 'Darwin' | 'Linux' } = {}) {
  const w = boot(on, { files, ...extra })
  await start($)
  const id = `tu-${columns}-${Math.round(Math.random() * 1e9)}`
  const r = await $.tool.call({ tool: IMG, tool_use_id: id, ...input })
  const target = {
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: id,
    props: { tool_use_id: id, tool: IMG, output: resultOf(r), isErrored: !!(r as { deny?: string }).deny },
    viewport: { columns, rows: 50 },
  }
  const mounted = await $.ui.mount(target)
  return { w, mounted, id, result: r }
}

for (const columns of [80, 140]) {
  test(`one picture draws keyed view inside ${columns} columns`, async ($, on) => {
    const { mounted } = await shownRow($, on, columns, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 })
    const pics = images(await mounted.drawn())
    expect(pics.length).toBe(1)
    expect(keyOf(pics[0]!)).toBe('view')
    expect(Number(pics[0]!.props!.columns)).toBeLessThanOrEqual(columns - 4)
  })

  test(`compare at ${columns} columns draws both sides within the width`, async ($, on) => {
    const { mounted } = await shownRow($, on, columns, { path: '/s/new.png', compare: '/s/old.png' }, { '/s/new.png': PNG_800X480, '/s/old.png': PNG_800X480 })
    expect(keys(await mounted.drawn())).toContain('tab-compare')
    await mounted.press({ key: 'tab-compare' })
    const pics = images(await mounted.drawn())
    expect(pics.map(keyOf).sort()).toEqual(['view-a', 'view-b'])
    const total = pics.reduce((n, p) => n + Number(p.props!.columns), 0)
    expect(total).toBeLessThanOrEqual(columns - 4)
  })
}

test('the report sits beside the picture only when there is room', async ($, on) => {
  const report = { changes: [{ title: 'Moved the fan card' }], summary: [{ label: 'Layout', ok: true, passed: 4, total: 4 }] }
  const wide = await shownRow($, on, 140, { path: '/s/a.png', ...report }, { '/s/a.png': PNG_800X480 })
  const tree = JSON.stringify(await wide.mounted.drawn())
  expect(tree).toContain('WHAT CHANGED')
  expect(tree).toContain('All checks passed')
  const shown = { kind: 'image', path: '/a', width: 800, height: 480, title: 'a', generation: 1, ...report } as never
  expect(layout(shown, 140, 50, false, false).sidebar).toBe(true)
  expect(layout(shown, 80, 50, false, false).sidebar).toBe(false)
})

test('Original and Updated switch which picture is drawn', async ($, on) => {
  const { mounted } = await shownRow($, on, 120, { path: '/s/new.png', compare: '/s/old.png' }, { '/s/new.png': PNG_800X480, '/s/old.png': PNG_800X480 })
  const fileOf = async () => JSON.stringify(images(await mounted.drawn())[0]!.props!.source)
  expect(await fileOf()).toContain('/Library/Caches/inline-image/')
  await mounted.press({ key: 'tab-original' })
  expect(await fileOf()).toContain('/s/old.png')
})

test('history steps the compared side back through earlier versions', async ($, on) => {
  const files = { '/s/a.png': PNG_800X480 }
  const w = boot(on, { files })
  await start($ as never)
  const first = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png', changes: [{ title: 'v1' }] } as never))
  const id1 = /#([0-9a-f]{6})/.exec(first)![1]
  const second = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png', previous: `#${id1}`, changes: [{ title: 'v2' }] } as never))
  const id2 = /#([0-9a-f]{6})/.exec(second)![1]
  const third = resultOf(await $.tool.call({ tool: IMG, tool_use_id: 'h3', path: '/s/a.png', previous: `#${id2}`, changes: [{ title: 'v3' }] } as never))
  expect(third).toContain('version 3')
  const mounted = await $.ui.mount({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: 'h3',
    props: { tool_use_id: 'h3', tool: IMG, output: third, isErrored: false }, viewport: { columns: 140, rows: 50 },
  } as never)
  expect(keys(await mounted.drawn())).toContain('hist-prev')
  const sideA = async () => JSON.stringify(images(await mounted.drawn()).find(p => keyOf(p) === 'view-a')?.props?.source ?? null)
  await mounted.press({ key: 'tab-compare' })
  const before = await sideA()
  await mounted.press({ key: 'hist-prev' })
  const after = await sideA()
  expect(before).not.toBe(after)
  expect(after).toContain(`${id1}.png`)
  void w
})

test('Reveal is offered only when the files are on this machine', async ($, on) => {
  const { mounted } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 })
  expect(keys(await mounted.drawn())).toContain('reveal')
  expect(keys(await mounted.drawn())).toContain('open')
})

test('over SSH the picture travels as bytes and Open and Reveal are not offered', async ($, on) => {
  const { mounted } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'on', remote: '192.168.1.20' })
  const drawn = await mounted.drawn()
  expect(keys(drawn)).not.toContain('reveal')
  expect(JSON.stringify(images(drawn)[0]!.props!.source)).toContain('"png":"iVBOR')
})

test('a failed show draws a notice whose button copies the fix prompt', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/none.png' }, {})
  const tree = JSON.stringify(await mounted.drawn())
  expect(tree).toContain('File not found')
  await mounted.press({ key: 'copy-prompt' })
  expect(w.copies.length).toBe(1)
  expect(w.copies[0]).toContain("There's no file at /s/none.png")
})

test('with passthrough off the row is a notice, not a blank picture', async ($, on) => {
  const { mounted } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'off' })
  const drawn = await mounted.drawn()
  expect(images(drawn).length).toBe(0)
  expect(JSON.stringify(drawn)).toContain('allow-passthrough')
})

test('Open and Reveal run the platform command on the original file', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 })
  await mounted.press({ key: 'open' })
  await mounted.press({ key: 'reveal' })
  const ran = w.runs.filter(r => r[0] === 'open').map(r => r.join(' '))
  expect(ran).toEqual(['open /s/a.png', 'open -R /s/a.png'])
})

test('on Linux Open and Reveal hand the file and its folder to the desktop opener', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { os: 'Linux' })
  await mounted.press({ key: 'open' })
  await mounted.press({ key: 'reveal' })
  const ran = w.runs.filter(r => String(r[1]).endsWith('/scripts/desktop-open.sh')).map(r => r[2])
  expect(ran).toEqual(['/s/a.png', '/s'])
})

const copyRuns = (w: { runs: string[][] }) => w.runs.filter(r => r[0] === 'python3' && String(r[2]).endsWith('/scripts/copy-picture.py'))

test('Copy sends the picture on screen through the tmux pane to the clipboard', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'on' })
  await mounted.press({ key: 'copy' })
  const [run] = copyRuns(w)
  expect(run).toBeTruthy()
  expect(run![1]).toBe('-I')
  expect(run![3]).toMatch(/\.png$/)
  expect(run![4]).toBe('%3')
  expect(w.toasts.at(-1)).toBe("Picture sent to your terminal's clipboard")
})

test('over SSH Copy is still offered and names the machine it lands on', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'on', remote: '192.168.1.20' })
  const drawn = await mounted.drawn()
  expect(keys(drawn)).toContain('copy')
  expect(keys(drawn)).not.toContain('open')
  await mounted.press({ key: 'copy' })
  expect(copyRuns(w).length).toBe(1)
  expect(w.toasts.at(-1)).toBe("Picture sent to your terminal's clipboard on 192.168.1.20")
})

test('a Copy that cannot reach a terminal says why', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'on', copyFails: 'no terminal to send it to' })
  await mounted.press({ key: 'copy' })
  expect(w.toasts.at(-1)).toBe("Couldn't copy the picture: no terminal to send it to")
})

test('over SSH a picture is sent as a 480 px copy', async ($, on) => {
  const { mounted, w } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { tmux: 'on', remote: '192.168.1.20' })
  await mounted.drawn()
  const resize = w.runs.find(r => r[0] === 'magick' && r.includes('480x>'))
  expect(resize).toBeTruthy()
  expect(resize![1]).toMatch(/\/Library\/Caches\/inline-image\/[0-9a-f]+\/[0-9a-f]{6}\.png\[0\]$/)
})

test('an old row keeps its own picture when the same path is shown again', async ($, on) => {
  const w = boot(on, { files: { '/s/a.png': PNG_800X480 } })
  await start($)
  const first = resultOf(await $.tool.call({ tool: IMG, tool_use_id: 'k1', path: '/s/a.png' } as never))
  w.files.set('/s/a.png', PNG_800X480 + '')
  await $.tool.call({ tool: IMG, tool_use_id: 'k2', path: '/s/a.png' } as never)
  const mounted = await $.ui.mount({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: 'k1',
    props: { tool_use_id: 'k1', tool: IMG, output: first, isErrored: false }, viewport: { columns: 120, rows: 50 },
  } as never)
  const file = String((images(await mounted.drawn())[0]!.props!.source as { file?: string }).file)
  expect(file).toContain('/Library/Caches/inline-image/')
  expect(file).not.toBe('/s/a.png')
})

test('a converted picture cleaned from the cache is made again for its row', async ($, on) => {
  const w = boot(on, { files: { '/s/b.bmp': 'Qk0=' } })
  await start($)
  const out = resultOf(await $.tool.call({ tool: IMG, tool_use_id: 'b1', path: '/s/b.bmp' } as never))
  for (const k of [...w.files.keys()]) if (/\/t\/p-[^/]+\.png$/.test(k)) w.files.delete(k)
  const converts = () => w.runs.filter(r => r[0] === 'magick').length
  const before = converts()
  const mounted = await $.ui.mount({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: 'b1',
    props: { tool_use_id: 'b1', tool: IMG, output: out, isErrored: false }, viewport: { columns: 120, rows: 50 },
  } as never)
  expect(images(await mounted.drawn()).length).toBe(1)
  expect(converts()).toBe(before + 1)
})

test('when the store cannot write, the row still draws and the result says it was not kept', async ($, on) => {
  boot(on, { storeFails: true, files: { '/s/a.png': PNG_800X480 } })
  await start($)
  const out = resultOf(await $.tool.call({ tool: IMG, tool_use_id: 'sf1', path: '/s/a.png' } as never))
  expect(out).toMatch(/#[0-9a-f]{6}/)
  expect(out).toContain('not kept')
  const mounted = await $.ui.mount({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: 'sf1',
    props: { tool_use_id: 'sf1', tool: IMG, output: out, isErrored: false }, viewport: { columns: 120, rows: 50 },
  } as never)
  expect(images(await mounted.drawn()).length).toBe(1)
})

for (const where of ['local', 'over SSH'] as const) test(`${where}, a row whose files vanished falls back to the engine drawing, not an error`, async ($, on) => {
  const w = boot(on, { tmux: 'on', ...(where === 'over SSH' ? { remote: '10.0.0.9' } : {}), files: { '/s/a.png': PNG_800X480 } })
  await start($)
  const out = resultOf(await $.tool.call({ tool: IMG, tool_use_id: 'gone', path: '/s/a.png' } as never))
  for (const k of [...w.files.keys()]) if (k.endsWith('.png') || k.endsWith('.bmp')) w.files.delete(k)
  const mounted = await $.ui.mount({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolResult', requestId: 'gone',
    props: { tool_use_id: 'gone', tool: IMG, output: out, isErrored: false }, viewport: { columns: 120, rows: 50 },
  } as never)
  expect(JSON.stringify(await mounted.drawn())).toContain('engine:ToolResult')
})

test('a plain ssh login without tmux sends the picture as bytes, with no Open or Reveal', async ($, on) => {
  const { mounted } = await shownRow($, on, 120, { path: '/s/a.png' }, { '/s/a.png': PNG_800X480 }, { sshConnection: '192.168.1.20 51234 192.168.1.10 22' } as never)
  const drawn = await mounted.drawn()
  expect(keys(drawn)).not.toContain('reveal')
  expect(keys(drawn)).not.toContain('open')
  expect(JSON.stringify(images(drawn)[0]!.props!.source)).toContain('"png":"')
})
