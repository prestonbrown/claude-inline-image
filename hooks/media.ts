import type { Frames, Shown } from '../types'

// Everything a show needs from the machine, resolved once per session in
// session.start and passed explicitly so tests can build one.
export type Ctx = {
  // the frames cache (scripts/pick-tmp.sh)
  tmp: string
  cwd: string
  home: string
  mac: boolean
  ffmpeg: string
  ffprobe: string
  // the mod's own folder, for scripts/
  root: string
  // where each player is in each frames folder, as a chunk number
  watching: Map<string, Map<string, number>>
  decoding: Map<string, Promise<void>>
  generation: number
}

export const newCtx = (c: Omit<Ctx, 'watching' | 'decoding' | 'generation'>): Ctx =>
  ({ ...c, watching: new Map(), decoding: new Map(), generation: 0 })

export const VIDEO = /\.(mp4|mov|m4v|webm|mkv|avi|gif)$/i
// Frames a clip is cut into at most, and the rate it plays at below that.
const MAX_FRAMES = 900
const MAX_FPS = 12
const MAX_WIDTH = 960
// Frames are decoded two seconds at a time at the top rate.
export const CHUNK = 24
// A picture over this many bytes is shrunk before it is drawn.
const MAX_PICTURE_BYTES = 1_800_000

export const sampleRate = (duration: number) =>
  Math.max(1, Math.min(MAX_FPS, Math.floor(MAX_FRAMES / Math.max(duration, 0.1))))

export const clock = (s: number) =>
  `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`

export function keyOf(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0
  return h.toString(16).padStart(8, '0') + text.length.toString(16)
}

// A typed or dragged-in path: quotes, backslash-escaped spaces and ~ allowed.
export function expand(path: string, base: string, home: string): string {
  let p = path.trim().replace(/^(['"])(.*)\1$/, '$2').replace(/\\(.)/g, '$1')
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1)
  if (p.startsWith('/')) return p
  return `${base.replace(/\/$/, '')}/${p}`
}

// A name with its look-alike spaces made plain: macOS writes a narrow
// no-break space before AM/PM in screenshot names, which a typed path lacks.
export const looseName = (name: string) =>
  name.normalize('NFC').replace(/[  -​  　]/g, ' ')

// A PNG's size from its header (bytes 16 to 24).
export function pngDims(base64: string): { width: number; height: number } | null {
  let raw: string
  try {
    raw = atob(base64.slice(0, 32))
  } catch {
    return null
  }
  const b = Uint8Array.from(raw, c => c.charCodeAt(0))
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null
  const at = (i: number) => (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0
  return { width: at(16), height: at(20) }
}

// The blank opening in a signalstats log: the time of the first frame whose
// 10th to 90th percentile brightness spreads wider than a flat page does, if
// that leaves something after it.
export function leadFrom(log: string, duration: number): number {
  let t = 0
  let low = -1
  for (const line of log.split('\n')) {
    const pts = line.match(/pts_time:([\d.]+)/)
    if (pts) {
      t = Number(pts[1])
      low = -1
      continue
    }
    const lo = line.match(/YLOW=([\d.]+)/)
    if (lo) {
      low = Number(lo[1])
      continue
    }
    const hi = line.match(/YHIGH=([\d.]+)/)
    if (hi && low >= 0) {
      if (Number(hi[1]) - low > 24) {
        const lead = Math.round(t * 100) / 100
        return lead > 0 && (!(duration > 0) || lead < duration - 0.5) ? lead : 0
      }
      low = -1
    }
  }
  return 0
}

// Times given on the clip as it was, moved to the frames after its blank opening.
export function shiftTimes<T extends { at?: number }>(list: T[] | undefined, lead: number): T[] | undefined {
  if (!list || !lead) return list
  return list.map(c => (c.at === undefined ? c : { ...c, at: Math.max(0, +(c.at - lead).toFixed(2)) }))
}

// The cell box for a w x h picture inside maxCols x maxRows; terminal cells
// are about twice as tall as wide, so rows = columns * h / w / 2.
export function fit(w: number, h: number, maxCols: number, maxRows: number): { columns: number; rows: number } {
  const W = w > 0 ? w : 4
  const H = h > 0 ? h : 3
  let columns = maxCols
  let rows = Math.round((columns * H) / W / 2)
  if (rows > maxRows) {
    rows = maxRows
    columns = Math.min(maxCols, Math.round((rows * 2 * W) / H))
  }
  return { columns: Math.max(1, columns), rows: Math.max(1, rows) }
}

export const frameFile = (frames: Frames, i: number) => `${frames.dir}/f${String(i + 1).padStart(5, '0')}.png`

// ImageMagick 7 is `magick` (Homebrew); ImageMagick 6 (most Linux distros) is `convert`.
const magick = (mac: boolean) => (mac ? 'magick' : 'convert')

// The first frame of any picture ImageMagick reads, as a PNG at most 1800 px.
export const convertArgv = (mac: boolean, input: string, out: string) =>
  [magick(mac), `${input}[0]`, '-resize', '1800x1800>', out]

// A picture for an SSH client: its first frame, at most `width` pixels wide.
export const narrowArgv = (mac: boolean, input: string, out: string, width: number) =>
  [magick(mac), `${input}[0]`, '-resize', `${width}x>`, out]

export const isPng = (path: string) => /\.png$/i.test(path)
export const tooBig = (bytes: number) => bytes > MAX_PICTURE_BYTES
// The converted or shrunk copy of a picture, named by the file as it is now.
export const pictureCopy = (tmp: string, prefix: 'p' | 's', real: string, size: number, mtimeMs: number) =>
  `${tmp}/${prefix}-${keyOf(`${real}|${size}|${mtimeMs}`)}.png`
export const identity = (real: string, size: number, mtimeMs: number) => keyOf(`${real}|${size}|${mtimeMs}`)

export const durationArgv = (ffprobe: string, real: string) =>
  [ffprobe, '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', real]
export const audioArgvProbe = (ffprobe: string, path: string) =>
  [ffprobe, '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path]
// Brightness spread per frame over the first 8 s, for leadFrom.
export const leadArgv = (ffmpeg: string, real: string) =>
  [ffmpeg, '-v', 'info', '-t', '8', '-i', real,
    '-vf', 'fps=10,scale=160:-2,signalstats,metadata=print:key=lavfi.signalstats.YLOW:key=lavfi.signalstats.YHIGH',
    '-an', '-f', 'null', '-']

const scale = (width = MAX_WIDTH) => `scale='min(${width},iw)':-2`

// How a clip is sampled: its length when the container says (MediaRecorder
// webm often does not), and the rate that keeps it under MAX_FRAMES.
export function planVideo(probeStdout: string): { known: boolean; probed: number; fps: number } {
  const probed = Number(probeStdout.trim())
  const known = Number.isFinite(probed) && probed > 0
  return { known, probed: known ? probed : 0, fps: sampleRate(known ? probed : 1) }
}

export const totalFrames = (probed: number, lead: number, fps: number) =>
  Math.max(1, Math.min(MAX_FRAMES, Math.floor((probed - lead) * fps)))

// The first decode: one chunk of a clip of known length, all of one without.
export const cutArgv = (ffmpeg: string, real: string, fps: number, lead: number, known: boolean, total: number, dir: string, width?: number) => [
  ffmpeg, '-v', 'error', ...(lead ? ['-ss', String(lead)] : []), '-i', real,
  '-vf', `fps=${fps},${scale(width)}`,
  '-frames:v', String(known ? Math.min(CHUNK, total) : MAX_FRAMES), '-compression_level', '1', `${dir}/f%05d.png`,
]

export const chunkOf = (f: Frames, i: number) => Math.floor(Math.max(0, Math.min(i, f.count - 1)) / CHUNK)

export const chunkArgv = (ffmpeg: string, f: Frames, source: string, c: number) => {
  const first = c * CHUNK
  return [
    ffmpeg, '-v', 'error', '-ss', String(+((f.lead ?? 0) + first / f.fps).toFixed(3)), '-i', source,
    '-vf', `fps=${f.fps},${scale(f.width)}`, '-frames:v', String(Math.min(CHUNK, f.count - first)),
    '-start_number', String(first + 1), '-compression_level', '1', `${f.dir}/f%05d.png`,
  ]
}

// Frame files to delete: everything outside chunks k-1..k+2 for each kept
// chunk k, never the poster.
export function pruneNames(names: string[], keep: number[]): string[] {
  return names.filter(name => {
    const m = /^f(\d+)\.png$/.exec(name)
    if (!m) return false
    const i = Number(m[1]) - 1
    return i > 0 && !keep.some(k => i >= (k - 1) * CHUNK && i < (k + 3) * CHUNK)
  })
}

// Past the middle of a chunk the next one is decoded ahead.
export const aheadOf = (f: Frames, i: number) => (i % CHUNK >= CHUNK / 2 && i + CHUNK < f.count ? i + CHUNK : -1)

export const FRAMES_CAP_KB = 500_000
