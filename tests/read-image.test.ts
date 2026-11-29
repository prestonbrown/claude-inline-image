import { expect, test } from 'claude-code/testing'
import { PNG_1X1, world } from './world'

const readTarget = (id: string, dims: { displayWidth: number; displayHeight: number }) => ({
  plugin: 'inline-image', surface: 'terminal', component: 'ToolUse', requestId: id,
  props: {
    tool_use_id: id, tool: 'Read', input: { file_path: '/tmp/a.png' }, isRunning: false,
    output: { type: 'image', file: { base64: PNG_1X1, type: 'image/png', dimensions: dims } },
  },
  viewport: { columns: 120, rows: 40 },
}) as never

const images = (tree: unknown): { columns: number; rows: number }[] => {
  const out: { columns: number; rows: number }[] = []
  JSON.stringify(tree, (k, v) => {
    if (v && typeof v === 'object' && v.type === 'Image') out.push(v.props)
    return v
  })
  return out
}

test('an image Read draws inline, fitted to 80x30 cells', async ($, on) => {
  world(on)
  for (const [w, h] of [[800, 480], [480, 800], [4000, 100]] as const) {
    const mounted = await $.ui.mount(readTarget(`r-${w}`, { displayWidth: w, displayHeight: h }))
    const drawn = images(await mounted.drawn())
    expect(drawn.length).toBe(1)
    expect(drawn[0]!.columns).toBeLessThanOrEqual(80)
    expect(drawn[0]!.rows).toBeLessThanOrEqual(30)
  }
})

test('a Read that is not an image draws as the engine does', async ($, on) => {
  world(on)
  const target = {
    plugin: 'inline-image', surface: 'terminal', component: 'ToolUse', requestId: 't-1',
    props: { tool_use_id: 't-1', tool: 'Read', input: { file_path: '/tmp/a.txt' }, isRunning: false, output: { type: 'text' } },
    viewport: { columns: 120, rows: 40 },
  } as never
  const mounted = await $.ui.mount(target)
  expect(images(await mounted.drawn()).length).toBe(0)
})

test('a tool group holding an image Read is drawn unfolded', async ($, on) => {
  let expanded: unknown
  on('ui.render', { component: 'ToolGroup' }, ($, e) => {
    expanded = (e.props as { isExpanded?: boolean }).isExpanded
    const { Text } = $.ui.resolve(e)
    return h(Text, {}, 'group') as never
  })
  world(on)
  const target = (file: string) => ({
    plugin: 'inline-image', surface: 'terminal', component: 'ToolGroup', requestId: `g-${file}`,
    props: { calls: [{ tool: 'Read', input: { file_path: file } }], isExpanded: false },
    viewport: { columns: 120, rows: 40 },
  }) as never
  await $.ui.mount(target('/tmp/a.png'))
  expect(expanded).toBe(true)
  await $.ui.mount(target('/tmp/a.txt'))
  expect(expanded).toBe(false)
})
