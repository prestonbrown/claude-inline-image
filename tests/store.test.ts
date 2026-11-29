import { expect, test } from 'claude-code/testing'
import { handleOf, idOf, newId, noteOf, projectKey, storeRoot, textOf } from '../hooks/store'

test('the store lives in the per-user cache, never a project', () => {
  expect(storeRoot(true, '/U')).toBe('/U/Library/Caches/inline-image')
  expect(storeRoot(false, '/h')).toBe('/h/.cache/inline-image')
  expect(storeRoot(false, '/h', '/x')).toBe('/x/inline-image')
  expect(storeRoot(false, '/h', '')).toBe('/h/.cache/inline-image')
})

test('two projects get two stores', () => {
  expect(projectKey('/Users/p/code/helixscreen')).not.toBe(projectKey('/Users/p/code/other'))
  expect(projectKey('/a')).toMatch(/^[0-9a-f]{12}$/)
})

test('handles take #, case and blanks', () => {
  expect(handleOf('#A1B2C3')).toBe('a1b2c3')
  expect(handleOf(' a1b2c3 ')).toBe('a1b2c3')
  expect(handleOf('')).toBe(undefined)
  expect(handleOf(7)).toBe(undefined)
})

test('a version is listed by what changed in it', () => {
  expect(noteOf([{ title: 'A' }, { title: 'B' }], undefined, 'T')).toBe('A, B')
  expect(noteOf(undefined, undefined, 'T')).toBe('T')
  expect(noteOf(undefined, undefined, undefined)).toBe('')
})

test('the shown id is read back from the tool result text', () => {
  expect(idOf('Shown: a.png (800×480). #a1b2c3')).toBe('a1b2c3')
  expect(idOf([{ type: 'text', text: 'Shown: a.png (800×480). #a1b2c3, version 2 after #000111.' }])).toBe('a1b2c3')
  expect(idOf('Not shown: x. #ffee00')).toBe('ffee00')
  expect(idOf('nothing here')).toBe(undefined)
  expect(textOf(undefined)).toBe('')
})

test('ids for one file shown again in the same millisecond differ', () => {
  const ids = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => newId('/s/a.png', 1_000_000, n)))
  expect(ids.size).toBe(10)
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{6}$/)
})
