import { expect, test } from 'claude-code/testing'
import { PasteBook, pasteKey } from '../hooks/pasted'
import { world } from './world'

const pic = (png: string) => ({ png, width: 800, height: 480 })

test('paste markers and spacing do not change the key', () => {
  expect(pasteKey('[Image #1] look at this')).toBe('look at this')
  expect(pasteKey('look  at [Image #12]\nthis ')).toBe('look at this')
  expect(pasteKey('[Image #1]')).toBe('')
})

test('a paste binds to the first new row with its text and stays bound', () => {
  const book = new PasteBook()
  book.add('[Image #1] what is this', [pic('A')])
  expect(book.claim('row-1', 'something else')).toBeUndefined()
  expect(book.claim('row-2', 'what is this [Image #1]')?.[0]?.png).toBe('A')
  // Redraws of the bound row keep it; another row with the same text gets nothing.
  expect(book.claim('row-2', 'what is this')?.[0]?.png).toBe('A')
  expect(book.claim('row-3', 'what is this')).toBeUndefined()
})

test('a row drawn before the paste was submitted never claims it', () => {
  const book = new PasteBook()
  expect(book.claim('old', '[Image #1]')).toBeUndefined()
  book.add('[Image #1]', [pic('B')])
  expect(book.claim('old', '[Image #1]')).toBeUndefined()
  expect(book.claim('new', '[Image #1]')?.[0]?.png).toBe('B')
})

test('two bare pastes go to their rows in order', () => {
  const book = new PasteBook()
  book.add('[Image #1]', [pic('first')])
  book.add('[Image #2]', [pic('second')])
  expect(book.claim('r1', '[Image #1]')?.[0]?.png).toBe('first')
  expect(book.claim('r2', '[Image #2]')?.[0]?.png).toBe('second')
})

const rowTarget = (requestId: string, text: string) => ({
  plugin: 'inline-image', surface: 'terminal', component: 'UserMessage', requestId,
  props: { text, origin: { kind: 'composer' }, isExpanded: true },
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

test('a row with no paste draws as the engine does', async ($, on) => {
  world(on)
  const drawn = await (await $.ui.mount(rowTarget('m-2', 'plain words'))).drawn()
  expect(images(drawn).length).toBe(0)
})
