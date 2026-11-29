import { expect, test } from 'claude-code/testing'
import { noDraw, noFfmpeg, noticeOf } from '../hooks/notices'

const HOME = '/Users/x'

test('a missing file names the path with ~', () => {
  const n = noticeOf(new Error('ENOENT: no such file'), `${HOME}/shots/a.png`, HOME)
  expect(n.kind).toBe('missing')
  expect(n.text).toContain('~/shots/a.png')
  expect(n.message).toContain('~/shots/a.png')
  expect(n.prompt).toContain('~/shots/a.png')
})

test('each tool failure maps to its kind', () => {
  const cases: [string, string][] = [
    ['Output file is empty, nothing was encoded', 'no_picture'],
    ['Stream map matches no streams', 'no_picture'],
    ['moov atom not found', 'broken_video'],
    ['ffmpeg could not read /a.mp4: Invalid data found', 'broken_video'],
    ['not an image: /a.txt', 'not_image'],
    ['something else entirely', 'other'],
  ]
  for (const [raw, kind] of cases) expect(noticeOf(new Error(raw), '/a.mp4').kind).toBe(kind)
})

test('missing ffmpeg gives the install line for the platform', () => {
  const mac = noticeOf(new Error(noFfmpeg(true)), '/a.mp4', '', true)
  expect(mac.kind).toBe('no_ffmpeg')
  expect(mac.prompt).toContain('brew install ffmpeg')
  const linux = noticeOf(new Error(noFfmpeg(false)), '/a.mp4', '', false)
  expect(linux.kind).toBe('no_ffmpeg')
  expect(linux.prompt).toContain('apt')
})

test('tmux passthrough off is a no_draw notice with the fix', () => {
  const n = noticeOf(new Error(noDraw('tmux')), '/a.png')
  expect(n.kind).toBe('no_draw')
  expect(n.prompt).toContain('allow-passthrough on')
  expect(n.text).toContain('passthrough')
  const t = noticeOf(new Error(noDraw('terminal')), '/a.png')
  expect(t.kind).toBe('no_draw')
  expect(t.text).toContain('kitty')
})

test("the mod's own copies are never named", () => {
  const n = noticeOf(new Error('weird /private/tmp/inline-image-501/v-abc/f00001.png boom'), '/a.mp4')
  expect(n.kind).toBe('other')
  expect(n.text).not.toContain('inline-image-501')
  const s = noticeOf(new Error('cp failed /Users/x/Library/Caches/inline-image/abc123/9f9f9f.png'), '/a.png')
  expect(s.message).not.toContain('Caches/inline-image')
})

test('a non-Error value still yields a notice', () => {
  expect(noticeOf('ENOENT', '/a.png').kind).toBe('missing')
  expect(noticeOf(undefined, '/a.png').kind).toBe('other')
})
