import type { Check } from '../types'

// Moments both runs share (a check by the same name), as [updated, original]
// seconds, kept only while both clocks move forward.
export function anchors(updated: Check[] = [], original: Check[] = []): [number, number][] {
  const at = new Map(original.filter(c => c.at !== undefined).map(c => [c.name, c.at!]))
  const pairs = updated
    .filter(c => c.at !== undefined && at.has(c.name))
    .map(c => [c.at!, at.get(c.name)!] as [number, number])
    .sort((a, b) => a[0] - b[0])
  const kept: [number, number][] = []
  for (const p of pairs) {
    const last = kept.at(-1) ?? [0, 0]
    if (p[0] > last[0] + 0.05 && p[1] > last[1] + 0.05) kept.push(p)
  }
  return kept
}

// The original clip's moment for a moment of the updated clip: piecewise
// linear through the anchors, stretched from the last anchor to both ends.
export function mapTime(points: [number, number][], t: number, endU: number, endO: number): number {
  const all: [number, number][] = [[0, 0], ...points, [endU, endO]]
  for (let i = 1; i < all.length; i++) {
    const [a0, b0] = all[i - 1]!
    const [a1, b1] = all[i]!
    if (t <= a1 || i === all.length - 1) {
      const k = a1 > a0 ? (b1 - b0) / (a1 - a0) : 1
      return Math.max(0, Math.min(endO, b0 + (t - a0) * k))
    }
  }
  return t
}

// The original frame shown beside updated frame i. With no shared checks the
// two runs play on one clock, so the shorter one holds its last frame.
export function frameOf(points: [number, number][], i: number, fpsU: number, durU: number, fpsO: number, durO: number, countO: number): number {
  const t = i / fpsU
  const o = points.length ? mapTime(points, t, durU, durO) : Math.max(0, t)
  return Math.max(0, Math.min(countO - 1, Math.round(o * fpsO)))
}
