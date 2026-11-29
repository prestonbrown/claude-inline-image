import type { KeyChange } from '../types'
import { keyOf } from './media'

// Every shown file is kept as a version in a per-user cache, one folder per
// project, so old rows keep their picture and history survives restarts.
// Each version gets a short handle; a revision names its parent's handle as
// `previous`, so history is a chain of explicit links, never a guess from
// file names.

export type Version = { id: string; parent?: string; note?: string; ext: string; title?: string; origin?: string }
export type Kept = { real: string; copy: string; id: string; chain: { path: string; note?: string; id: string }[]; missing?: string }

export const storeRoot = (mac: boolean, home: string, xdgCache?: string) =>
  mac ? `${home}/Library/Caches/inline-image` : `${xdgCache || `${home}/.cache`}/inline-image`

export const projectKey = (cwdReal: string) => (keyOf(cwdReal) + keyOf(`${cwdReal}#`)).slice(0, 12)

export const handleOf = (value: unknown) =>
  (typeof value === 'string' ? value.trim().replace(/^#/, '').toLowerCase() : '') || undefined

// The line a version is listed by: what changed in it.
export function noteOf(changes: KeyChange[] | undefined, change: string | undefined, title: string | undefined): string {
  const titles = (changes ?? []).map(c => c.title)
  return (titles.length ? titles.join(', ') : change ?? title ?? '').slice(0, 200)
}

// A tool result's text, whether it came as a string or as content blocks.
export function textOf(output: unknown): string {
  if (typeof output === 'string') return output
  if (Array.isArray(output)) return output.map(b => (b && typeof b === 'object' && 'text' in b ? String(b.text) : '')).join('\n')
  return ''
}

// The shown item's id: the first #handle in the result line.
export const idOf = (output: unknown) => /#([0-9a-f]{6})\b/.exec(textOf(output))?.[1]

export const STORE_CAP_KB = 200_000

// The hash's low 24 bits: they change with every character, where its high
// bits barely move when only the end of the text differs.
export const newId = (real: string, now: number, salt: number) => keyOf(`${real}|${now}|${salt}`).slice(2, 8)
export const extOf = (real: string) => real.match(/\.[^./]+$/)?.[0] ?? ''

// scripts/store.sh keeps the copy and its record and applies the caps.
export const storeArgv = (root: string, store: string, real: string, v: Version) =>
  ['sh', `${root}/scripts/store.sh`, store, real, v.id, v.ext, JSON.stringify(v), String(STORE_CAP_KB)]

export const isHandle = (id: string) => /^[0-9a-f]{4,12}$/.test(id)
