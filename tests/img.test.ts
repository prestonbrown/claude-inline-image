import { expect, test } from 'claude-code/testing'
import { boot, PNG_800X480 } from './world'

const start = ($: any) => $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true })
const pane = { plugin: 'inline-image', surface: 'terminal', component: 'Pane', requestId: 'inline-image', props: {}, viewport: { columns: 120, rows: 40 } } as never

test('/img with no path prints usage', async ($, on) => {
  boot(on)
  await start($)
  expect(JSON.stringify(await $.command.run({ command: 'img', args: '' } as never))).toContain('Usage: /img <path>')
})

test('/img on a missing file says so', async ($, on) => {
  boot(on)
  await start($)
  expect(JSON.stringify(await $.command.run({ command: 'img', args: '/s/none.png' } as never))).toContain("There's no file at /s/none.png")
})

test('/img opens the picture in its pane', async ($, on) => {
  const w = boot(on, { files: { '/s/a.png': PNG_800X480 } })
  await start($)
  const r = await $.command.run({ command: 'img', args: '/s/a.png' } as never)
  expect(JSON.stringify(r)).toContain('Showing a.png (800×480).')
  expect(w.opened.map(o => o.id)).toContain('inline-image')
  const drawn = JSON.stringify(await (await $.ui.mount(pane)).drawn())
  expect(drawn).toContain('"view"')
  expect(drawn).toContain('/s/a.png')
})

test('the pane before any /img says how to fill it', async ($, on) => {
  boot(on)
  await start($)
  expect(JSON.stringify(await (await $.ui.mount(pane)).drawn())).toContain('Run /img path/to/file')
})

test('/img on a video opens a player', async ($, on) => {
  boot(on, { files: { '/c/a.mp4': 'x' } })
  await start($)
  expect(JSON.stringify(await $.command.run({ command: 'img', args: '/c/a.mp4' } as never))).toContain('Showing a.mp4 (video, 0:03).')
  expect(JSON.stringify(await (await $.ui.mount(pane)).drawn())).toContain('"play"')
})
