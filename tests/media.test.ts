import { expect, test } from 'claude-code/testing'
import { aheadOf, chunkArgv, chunkOf, clock, expand, fit, frameFile, keyOf, leadFrom, looseName, planVideo, pngDims, pruneNames, sampleRate, shiftTimes } from '../hooks/media'
import { PNG_1X1, PNG_800X480 } from './world'

test('sampleRate keeps a clip under 900 frames at up to 12 fps', () => {
  expect(sampleRate(10)).toBe(12)
  expect(sampleRate(300)).toBe(3)
  expect(sampleRate(0)).toBe(12)
  expect(sampleRate(10000)).toBe(1)
})

test('clock prints m:ss', () => {
  expect(clock(75)).toBe('1:15')
  expect(clock(0)).toBe('0:00')
  expect(clock(-3)).toBe('0:00')
})

test('keyOf is stable and changes with one character', () => {
  expect(keyOf('/a|1|2')).toBe(keyOf('/a|1|2'))
  expect(keyOf('/a|1|2')).not.toBe(keyOf('/a|1|3'))
})

test('expand takes quotes, escaped spaces and ~', () => {
  expect(expand('"~/a b.png"', '/w', '/h')).toBe('/h/a b.png')
  expect(expand('a\\ b.png', '/w', '/h')).toBe('/w/a b.png')
  expect(expand("'/abs/x.png'", '/w', '/h')).toBe('/abs/x.png')
  expect(expand('~', '/w', '/h')).toBe('/h')
})

test('looseName treats a narrow no-break space as a space', () => {
  expect(looseName('Shot 9.41.12 PM.png')).toBe(looseName('Shot 9.41.12 PM.png'))
})

test('pngDims reads a PNG header and refuses anything else', () => {
  expect(pngDims(PNG_800X480)).toEqual({ width: 800, height: 480 })
  expect(pngDims(PNG_1X1)).toEqual({ width: 1, height: 1 })
  expect(pngDims('aGVsbG8gd29ybGQgdGhpcyBpcyBub3QgYSBwbmcgZmlsZQ==')).toBe(null)
})

test('leadFrom finds the first frame that is not a flat page', () => {
  const log = [
    'pts_time:0', 'YLOW=250', 'YHIGH=252',
    'pts_time:0.6', 'YLOW=248', 'YHIGH=253',
    'pts_time:1.2', 'YLOW=20', 'YHIGH=230',
  ].join('\n')
  expect(leadFrom(log, 10)).toBe(1.2)
  expect(leadFrom(log.split('pts_time:1.2')[0]!, 10)).toBe(0)
  expect(leadFrom(log, 1.5)).toBe(0)
})

test('shiftTimes moves timed entries back by the lead, never below 0', () => {
  expect(shiftTimes([{ at: 3 }, { at: 0.5 }, {}], 1)).toEqual([{ at: 2 }, { at: 0 }, {}])
  expect(shiftTimes(undefined, 1)).toBe(undefined)
})

test('fit keeps the aspect in cells twice as tall as wide', () => {
  expect(fit(800, 480, 80, 30)).toEqual({ columns: 80, rows: 24 })
  expect(fit(480, 800, 80, 30).rows).toBe(30)
  expect(fit(480, 800, 80, 30).columns).toBeLessThanOrEqual(80)
  expect(fit(0, 0, 80, 30).columns).toBeGreaterThan(0)
})

test('frameFile is 1-based on disk', () => {
  expect(frameFile({ dir: '/d', count: 3, fps: 12, duration: 1 }, 0)).toBe('/d/f00001.png')
})


test('planVideo samples a known length and falls back for none', () => {
  expect(planVideo('3.0\n')).toEqual({ known: true, probed: 3, fps: 12 })
  expect(planVideo('N/A')).toEqual({ known: false, probed: 0, fps: 12 })
  expect(planVideo('600').fps).toBe(1)
})

test('a later chunk seeks to its first frame and numbers from it', () => {
  const f = { dir: '/d', count: 36, fps: 12, duration: 3, lead: 0.5 }
  const argv = chunkArgv('ffmpeg', f, '/c.mp4', 1)
  expect(argv[argv.indexOf('-ss') + 1]).toBe('2.5')
  expect(argv[argv.indexOf('-start_number') + 1]).toBe('25')
  expect(argv[argv.indexOf('-frames:v') + 1]).toBe('12')
  expect(chunkOf(f, 30)).toBe(1)
  expect(chunkOf(f, 999)).toBe(1)
})

test('pruning keeps the poster and chunks around the playhead', () => {
  const names = Array.from({ length: 200 }, (_, i) => `f${String(i + 1).padStart(5, '0')}.png`).concat('meta.json')
  const gone = pruneNames(names, [4])
  expect(gone).not.toContain('f00001.png')
  expect(gone).not.toContain('meta.json')
  expect(gone).toContain('f00072.png')
  expect(gone).not.toContain('f00073.png')
  expect(gone).not.toContain('f00168.png')
  expect(gone).toContain('f00169.png')
})

test('the next chunk is decoded ahead past the middle of this one', () => {
  const f = { dir: '/d', count: 100, fps: 12, duration: 8.3 }
  expect(aheadOf(f, 5)).toBe(-1)
  expect(aheadOf(f, 12)).toBe(36)
  expect(aheadOf(f, 90)).toBe(-1)
})
