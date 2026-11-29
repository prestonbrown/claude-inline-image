import { expect, test } from 'claude-code/testing'
import { boot, type BootOpts, PNG_800X480 } from './world'

const IMG = 'mcp__inline-image__show_image'
const VID = 'mcp__inline-image__show_video'
const start = ($: { session: { start: (e: never) => Promise<unknown> } }) =>
  $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)

const text = (r: unknown) => JSON.stringify(r)
const resultOf = (r: unknown) => String((r as { result?: unknown; text?: unknown }).result ?? (r as { text?: unknown }).text ?? text(r))

test('show_image without a path is refused', async ($, on) => {
  boot(on)
  await start($ as never)
  const r = await $.tool.call({ tool: IMG } as never)
  expect(text(r)).toContain('A path is needed.')
})

test('show_image on a missing file says there is no file', async ($, on) => {
  boot(on)
  await start($ as never)
  const r = await $.tool.call({ tool: IMG, path: '/s/none.png' } as never)
  expect(text(r)).toContain("There's no file at /s/none.png")
})

test('show_image on a PNG answers with its size and an id', async ($, on) => {
  boot(on, { files: { '/s/a.png': PNG_800X480 } })
  await start($ as never)
  const r = await $.tool.call({ tool: IMG, path: '/s/a.png' } as never)
  expect(resultOf(r)).toMatch(/^Shown: a\.png \(800×480\)\. #[0-9a-f]{6}\.$/)
})

test('a revision names the version it follows', async ($, on) => {
  boot(on, { files: { '/s/a.png': PNG_800X480 } })
  await start($ as never)
  const first = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png' } as never))
  const id = /#([0-9a-f]{6})/.exec(first)![1]!
  const second = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png', previous: `#${id}` } as never))
  expect(second).toContain(`version 2 after #${id}`)
  const third = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png', previous: '#abcdef' } as never))
  expect(third).toContain("#abcdef wasn't found")
})

test('relative and ~ paths and a narrow no-break space all find the file', async ($, on) => {
  boot(on, { files: { '/w/shots/a.png': PNG_800X480, '/Users/x/b.png': PNG_800X480, '/s/Shot 9.41 PM.png': PNG_800X480 } })
  await start($ as never)
  expect(resultOf(await $.tool.call({ tool: IMG, path: 'shots/a.png' } as never))).toContain('Shown: a.png')
  expect(resultOf(await $.tool.call({ tool: IMG, path: '~/b.png' } as never))).toContain('Shown: b.png')
  expect(resultOf(await $.tool.call({ tool: IMG, path: '/s/Shot 9.41 PM.png' } as never))).toContain('Shown: Shot')
})

test('a BMP converts and shows; an unreadable file is not a picture', async ($, on) => {
  const w = boot(on, { files: { '/s/b.bmp': 'Qk0=' } })
  await start($ as never)
  expect(resultOf(await $.tool.call({ tool: IMG, path: '/s/b.bmp' } as never))).toContain('Shown: b.bmp (1×1)')
  expect(w.runs.some(r => r[0] === 'magick')).toBe(true)
})

test('a file ImageMagick cannot read is not a picture', async ($, on) => {
  boot(on, { files: { '/s/a.txt': 'aGk=' }, magickFails: 'magick: no decode delegate for this image format' })
  await start($ as never)
  expect(text(await $.tool.call({ tool: IMG, path: '/s/a.txt' } as never))).toContain("isn't a picture")
})

test('on Linux the converter is convert', async ($, on) => {
  const w = boot(on, { os: 'Linux', files: { '/s/b.bmp': 'Qk0=' } })
  await start($ as never)
  await $.tool.call({ tool: IMG, path: '/s/b.bmp' } as never)
  expect(w.runs.some(r => r[0] === 'convert')).toBe(true)
})

test('show_video decodes only the first chunk of a clip of known length', async ($, on) => {
  const w = boot(on, { files: { '/c/a.mp4': 'x' } })
  await start($ as never)
  const r = resultOf(await $.tool.call({ tool: VID, path: '/c/a.mp4' } as never))
  expect(r).toMatch(/^Shown: a\.mp4 \(video, 0:03\)\. #[0-9a-f]{6}\.$/)
  const frames = [...w.files.keys()].filter(k => /\/v-[^/]+\/f\d+\.png$/.test(k))
  expect(frames.length).toBe(24)
})

test('a clip with no duration is cut whole', async ($, on) => {
  const w = boot(on, { duration: 'N/A', files: { '/c/a.webm': 'x' } })
  await start($ as never)
  await $.tool.call({ tool: VID, path: '/c/a.webm' } as never)
  const cut = w.runs.find(r => r[0] === '/bin/ffmpeg' && r.includes('-frames:v'))!
  expect(cut[cut.indexOf('-frames:v') + 1]).toBe('900')
})

test('a clip with sound but no picture says so', async ($, on) => {
  boot(on, { cutFails: 'Output file does not contain any stream', files: { '/c/a.m4a.mp4': 'x' } })
  await start($ as never)
  expect(text(await $.tool.call({ tool: VID, path: '/c/a.m4a.mp4' } as never))).toContain('no video track')
})

test('without ffmpeg a video asks for it', async ($, on) => {
  boot(on, { ffmpeg: false, files: { '/c/a.mp4': 'x' } })
  await start($ as never)
  expect(text(await $.tool.call({ tool: VID, path: '/c/a.mp4' } as never))).toContain('brew install ffmpeg')
})

test('with tmux passthrough off the tool says it was not shown', async ($, on) => {
  boot(on, { tmux: 'off', files: { '/s/a.png': PNG_800X480 } })
  await start($ as never)
  const r = resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png' } as never))
  expect(r.startsWith('Not shown:')).toBe(true)
  expect(r).toContain("Don't say it was shown")
})

test('the prompt section says pictures draw, or that they do not', async ($, on) => {
  on('prompt.compose', () => ({ sections: [] }) as never)
  boot(on, { tmux: 'off' })
  await start($ as never)
  const r = await $.prompt.compose({ tools: [IMG, VID], promptModel: 'claude-opus-5-5', model: 'claude-opus-5-5', surfaces: ['terminal'], outputStyle: null, traits: [], sections: [] } as never)
  expect(text(r)).toContain('inline-image:cannot-draw')
})

test('the prompt section asks for visual work to be shown when pictures draw', async ($, on) => {
  on('prompt.compose', () => ({ sections: [] }) as never)
  boot(on, { tmux: 'on' })
  await start($ as never)
  const r = await $.prompt.compose({ tools: [IMG], promptModel: 'claude-opus-5-5', model: 'claude-opus-5-5', surfaces: ['terminal'], outputStyle: null, traits: [], sections: [] } as never)
  expect(text(r)).toContain('inline-image:show-visual-work')
  const none = await $.prompt.compose({ tools: ['Read'], promptModel: 'claude-opus-5-5', model: 'claude-opus-5-5', surfaces: ['terminal'], outputStyle: null, traits: [], sections: [] } as never)
  expect(text(none)).not.toContain('inline-image:')
})

test('a show during session start waits for it instead of refusing', async ($, on) => {
  boot(on, { files: { '/s/a.png': PNG_800X480 } })
  const starting = start($ as never)
  const r = $.tool.call({ tool: IMG, path: '/s/a.png' } as never)
  await starting
  expect(resultOf(await r)).toContain('Shown: a.png')
})

test('turning passthrough on mid-session makes the next show draw', async ($, on) => {
  const o: BootOpts = { tmux: 'off', files: { '/s/a.png': PNG_800X480 } }
  boot(on, o)
  await start($ as never)
  expect(resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png' } as never)).startsWith('Not shown:')).toBe(true)
  o.tmux = 'on'
  expect(resultOf(await $.tool.call({ tool: IMG, path: '/s/a.png' } as never)).startsWith('Shown:')).toBe(true)
})

test('over SSH a clip is decoded at 480 px into its own frames', async ($, on) => {
  const w = boot(on, { tmux: 'on', remote: '192.168.1.20', files: { '/c/a.mp4': 'x' } })
  await start($ as never)
  await $.tool.call({ tool: 'mcp__inline-image__show_video', path: '/c/a.mp4' } as never)
  const cut = w.runs.find(r => r[0] === '/bin/ffmpeg' && r.includes('-frames:v'))!
  expect(cut.join(' ')).toContain("scale='min(480,iw)':-2")
  expect(String(cut.at(-1))).toMatch(/\/v-[^/]+-480\/f%05d\.png$/)
})

test('a login profile that prints a banner does not confuse the session', async ($, on) => {
  const w = boot(on, { motd: 'Welcome to myhost!\nLast login: today', files: { '/s/a.png': PNG_800X480 } })
  await start($ as never)
  await $.tool.call({ tool: IMG, path: '/s/a.png' } as never)
  expect([...w.files.keys()].some(k => k.startsWith('/Users/x/Library/Caches/inline-image/') && k.endsWith('.json'))).toBe(true)
})

test('without a private frames cache, frames go under the per-user store, never a shared /tmp', async ($, on) => {
  const w = boot(on, { pickFails: true, files: { '/c/a.mp4': 'x' } })
  await start($ as never)
  await $.tool.call({ tool: 'mcp__inline-image__show_video', path: '/c/a.mp4' } as never)
  const cut = w.runs.find(r => r[0] === '/bin/ffmpeg' && r.includes('-frames:v'))!
  expect(String(cut.at(-1)).startsWith('/Users/x/Library/Caches/inline-image/')).toBe(true)
})
