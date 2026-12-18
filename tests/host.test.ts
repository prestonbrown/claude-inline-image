import { expect, test } from 'claude-code/testing'
import { hostDrawsThumbnails } from '../hooks/host'
import { boot, PNG_1X1 } from './world'

test('the host thumbnails images only in fullscreen, from 2.1.353, unless turned off', () => {
  expect(hostDrawsThumbnails('2.1.353', undefined, true)).toBe(true)
  expect(hostDrawsThumbnails('2.1.400', '1', true)).toBe(true)
  expect(hostDrawsThumbnails('2.2.0', undefined, true)).toBe(true)
  expect(hostDrawsThumbnails('3.0.1', undefined, true)).toBe(true)
  expect(hostDrawsThumbnails('2.1.353-dev', undefined, true)).toBe(true)
  expect(hostDrawsThumbnails('2.1.352', undefined, true)).toBe(false)
  expect(hostDrawsThumbnails('2.0.999', undefined, true)).toBe(false)
  expect(hostDrawsThumbnails('2.1.353', '0', true)).toBe(false)
  expect(hostDrawsThumbnails('2.1.353', 'false', true)).toBe(false)
  expect(hostDrawsThumbnails('2.1.353', undefined, false)).toBe(false)
  expect(hostDrawsThumbnails('2.1.353', undefined, undefined)).toBe(false)
  expect(hostDrawsThumbnails(undefined, undefined, true)).toBe(false)
  expect(hostDrawsThumbnails('garbage', undefined, true)).toBe(false)
})

const readTarget = (id: string, isFullscreen: boolean) => ({
  plugin: 'inline-image', surface: 'terminal', component: 'ToolUse', requestId: id,
  props: {
    tool_use_id: id, tool: 'Read', input: { file_path: '/tmp/a.png' }, isRunning: false,
    output: { type: 'image', file: { base64: PNG_1X1, type: 'image/png', dimensions: { displayWidth: 800, displayHeight: 480 } } },
  },
  viewport: { columns: 120, rows: 40, isFullscreen },
}) as never

const imageCount = (tree: unknown) => {
  let n = 0
  JSON.stringify(tree, (k, v) => {
    if (v && typeof v === 'object' && v.type === 'Image') n++
    return v
  })
  return n
}

const host = (on: any, version: string, thumbnails?: string) => {
  boot(on, { thumbnails })
  on('session.version', () => ({ value: { version, base: version } }) as never)
}

test('a Read image the host already thumbnails is not drawn a second time', async ($, on) => {
  host(on, '2.1.353')
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(imageCount(await (await $.ui.mount(readTarget('full', true))).drawn())).toBe(0)
  expect(imageCount(await (await $.ui.mount(readTarget('main', false))).drawn())).toBe(1)
})

test('a Read image is drawn when the host is older or its thumbnails are off', async ($, on) => {
  host(on, '2.1.352')
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(imageCount(await (await $.ui.mount(readTarget('old', true))).drawn())).toBe(1)
})

test('a Read image is drawn when CLAUDE_CODE_IMAGE_THUMBNAILS is 0', async ($, on) => {
  host(on, '2.1.353', '0')
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  expect(imageCount(await (await $.ui.mount(readTarget('off', true))).drawn())).toBe(1)
})
