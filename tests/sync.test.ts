import { expect, test } from 'claude-code/testing'
import { anchors, frameOf, mapTime } from '../hooks/sync'

const c = (name: string, at?: number) => ({ name, ok: true, at })

test('anchors keep shared names while both clocks move forward', () => {
  expect(anchors([c('a', 1), c('b', 2), c('c', 3)], [c('a', 2), c('c', 1), c('b', 4)])).toEqual([[1, 2], [2, 4]])
  expect(anchors([c('a', 1), c('x')], [c('a')])).toEqual([])
  expect(anchors(undefined, undefined)).toEqual([])
})

test('mapTime is piecewise linear between anchors and clamped', () => {
  expect(mapTime([], 5, 10, 20)).toBe(10)
  expect(mapTime([[2, 4]], 1, 10, 20)).toBe(2)
  expect(mapTime([[2, 4]], 6, 10, 20)).toBe(12)
  expect(mapTime([], 50, 10, 20)).toBe(20)
  expect(mapTime([], -1, 10, 20)).toBe(0)
})

test('frameOf without anchors follows time and clamps to the last frame', () => {
  expect(frameOf([], 30, 12, 5, 12, 3, 36)).toBe(30)
  expect(frameOf([], 50, 12, 5, 12, 3, 36)).toBe(35)
  expect(frameOf([], 0, 12, 5, 6, 3, 18)).toBe(0)
  expect(frameOf([], 24, 12, 5, 6, 3, 18)).toBe(12)
})

test('frameOf with anchors lands the shared moment on the same step', () => {
  expect(frameOf([[2, 1]], 24, 12, 4, 12, 4, 48)).toBe(12)
})
