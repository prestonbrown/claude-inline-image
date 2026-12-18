import { atom, read, update } from 'claude-code'
import type { EngineInterface, ImageSource, Register, RenderSurface } from 'claude-code'

import type { Frames, Shown } from '../types'
import {
  aheadOf, audioArgvProbe, chunkArgv, chunkOf, clock, convertArgv, type Ctx, cutArgv, durationArgv, expand, fit,
  FRAMES_CAP_KB, frameFile, identity, narrowArgv, isPng, leadArgv, leadFrom, looseName, newCtx, pictureCopy, planVideo, pngDims, pruneNames,
  shiftTimes, tooBig, totalFrames, VIDEO,
} from './media'
import { hostDrawsThumbnails } from './host'
import { noDraw, noFfmpeg, type Notice, noticeOf } from './notices'
import { PasteBook, type PastedPicture } from './pasted'
import {
  extOf, handleOf, idOf, isHandle, type Kept, newId, noteOf, projectKey, storeArgv, storeRoot, type Version,
} from './store'
import { ENV_SH, envValue, IMAGE_TOOL, type Input, TOOL_RE, TOOLS, VIDEO_TOOL } from './tools'
import { audioArgv, FIND_SSH_CLIENT, isRemote, LOCAL, passthroughOff, REMOTE, reachArgv, REMOTE_VIEW_WIDTH, type Route, soundRoutes, sourceFor, sshClientOf, stopArgv, tokenOf, unreachableText } from './transport'
import { allPlayers, NoticeBox, planView, player, type Ui, Viewer } from './viewer'

type ReadImage = {
  type?: string
  file?: { base64: string; type: string; dimensions?: { displayWidth?: number; displayHeight?: number } }
}

const MAX_COLUMNS = 80
const MAX_ROWS = 30

// The Image element takes only PNG or raw pixels; other formats go through
// ImageMagick (a GIF shows its first frame).
const TO_PNG = ['sh', '-c', 'base64 -d | convert "-[0]" -resize "1600x1600>" png:- | base64 -w0']

// Pictures pasted into the prompt, waiting for or bound to their message row.
const pasted = new PasteBook()

// One pasted item's bytes as the engine will send them, as a PNG with its
// size; undefined for anything that is not a readable image.
async function pastedPicture($: EngineInterface, id: string): Promise<PastedPicture | undefined> {
  let base64 = ''
  let mediaType = ''
  for (let offset: number | undefined = 0; offset !== undefined; ) {
    const slice = await $.prompt.media({ id, offset })
    if (slice.type !== 'image') return undefined
    base64 += slice.base64
    mediaType = slice.mediaType
    offset = slice.next
  }
  let png: string | undefined = base64
  if (mediaType !== 'image/png') {
    const r = await $.process.run(TO_PNG, { stdin: base64, timeoutMs: 10000 }).catch(() => null)
    png = r?.exitCode === 0 && r.stdout ? r.stdout : undefined
  }
  const dims = png ? pngDims(png) : null
  return png && dims ? { png, ...dims } : undefined
}

const isImagePath = (input: unknown) =>
  /\.(png|jpe?g|gif|webp)$/i.test(String((input as { file_path?: string })?.file_path ?? ''))

// /play <video>: ffmpeg decodes the clip to PNG frames, a pane shows them as
// one keyed Image, and a timer swaps its source frame by frame.
// `/play --remote <video>` forces the remote form (transport.ts) for testing.
const PANE = 'inline-video'
const MAX_SECONDS = 60
const VIDEO_COLUMNS = 64
// Resolved per machine at play time (the mod sandbox has no Node globals):
// $XDG_RUNTIME_DIR on Linux, $TMPDIR on macOS. The frames dir is recreated
// per play, so both can be a plain tmpfs subdirectory.
let framesDir = ''
let tracePath = ''

const frame = (n: number) => `${framesDir}/f-${String(n).padStart(5, '0')}.png`

// `started` stays set once a clip plays, so a redraw after it stops or its
// pane closes never plays it again.
type Clip = { path: string; count: number; columns: number; rows: number; fps: number; remoteHost?: string; asBytes: boolean; started: boolean }

// ---- show_image / show_video: the machine side ----------------------------
// The engine follows $ only into functions declared in this file, so every
// helper that touches files or processes lives here; the decisions they act
// on are pure functions in the other modules.

type Session = {
  ctx: Ctx
  store: string
  canDraw: { ok: boolean; cause?: 'tmux' | 'terminal' }
  remoteHost?: string
  // INLINE_IMAGE_TUNNEL_PORT, else TUNNEL_PORT
  tunnelPort?: number
}
let session: Session | null = null
// session.start in flight: a show that arrives meanwhile waits for it.
let starting: Promise<Session> | null = null
const ready = async () => session ?? (starting ? await starting.catch(() => null) : null)

// Tests set this; a session sets it from tmux at start.
export function setCanDraw(ok: boolean, cause?: 'tmux' | 'terminal') {
  if (session) session.canDraw = ok ? { ok } : { ok, cause }
}

// What the /img pane shows.
const IMG_PANE = 'inline-image'
const current = atom({ plugin: 'inline-image', key: 'current' } as const, null)

// Calls made since this load: only these autoplay, not every row a reload redraws.
const freshCalls = new Set<string>()
// Each failed show's notice, by tool call, for the box drawn in its place.
const notices = new Map<string, Notice>()
// A drawn row is kept and handed back while nothing about it changed.
let version = 0
// What the host says about its own image thumbnails, read at session start.
let host: { version?: string; thumbnails?: string } = {}
const versions = new Map<string, number>()
const drawn = new Map<string, { key: string; tree: unknown }>()
const shownById = new Map<string, Shown>()

function redraw($: EngineInterface, site?: string) {
  if (site) versions.set(site, (versions.get(site) ?? 0) + 1)
  else version += 1
  $.ui.invalidate('ui.render')
}

const exists = ($: EngineInterface, file: string) => $.fs.stat(file).then(() => true, () => false)

async function startSession($: EngineInterface, cwd: string): Promise<Session> {
  const env = await $.process.run(['sh', '-lc', ENV_SH, 'sh', cwd])
  const get = (k: string) => envValue(env.stdout, k)
  const [home, real, ff, fp, os, xdg] = ['home', 'cwd', 'ffmpeg', 'ffprobe', 'os', 'xdg'].map(get) as [string, string, string, string, string, string]
  const mac = os !== 'Linux'
  const root = $.plugin.root
  const picked = await $.process.run(['sh', `${root}/scripts/pick-tmp.sh`]).catch(() => null)
  const store = `${storeRoot(mac, home, xdg)}/${projectKey(real || cwd)}`
  // Without a private runtime folder the frames go beside the store, which is
  // this user's own, never into a shared /tmp another user could prepare.
  const tmp = picked && picked.exitCode === 0 && picked.stdout.trim().startsWith('/') ? picked.stdout.trim() : `${storeRoot(mac, home, xdg)}/frames`
  const ctx = newCtx({ tmp, cwd: real || cwd, home, mac, ffmpeg: ff.trim(), ffprobe: fp.trim(), root })
  await $.process.run(['mkdir', '-p', store, tmp]).catch(() => undefined)
  const port = Number(await $.env.get('INLINE_IMAGE_TUNNEL_PORT').catch(() => undefined))
  const s: Session = { ctx, store, canDraw: { ok: true }, ...(Number.isInteger(port) && port > 0 ? { tunnelPort: port } : {}) }
  await checkTerminal($, s)
  session = s
  return s
}

// Whether pictures reach the terminal, and whether it is across SSH: looked
// up again on every show, since passthrough can be turned on and a client
// can attach from another machine mid-session. A change redraws every row.
async function checkTerminal($: EngineInterface, s: Session) {
  const was = `${s.canDraw.ok}|${s.remoteHost ?? ''}`
  s.canDraw = { ok: true }
  s.remoteHost = undefined
  if (await $.env.get('TMUX').catch(() => undefined)) {
    const pass = await $.process.run(['tmux', 'show', '-gv', 'allow-passthrough']).catch(() => null)
    if (pass && passthroughOff(pass.stdout, pass.exitCode)) s.canDraw = { ok: false, cause: 'tmux' }
    s.remoteHost = (await $.process.run(['sh', '-c', FIND_SSH_CLIENT]).catch(() => null))?.stdout.trim() || undefined
  } else {
    s.remoteHost = sshClientOf(await $.env.get('SSH_CONNECTION').catch(() => undefined))
  }
  if (session === s && was !== `${s.canDraw.ok}|${s.remoteHost ?? ''}`) redraw($)
}

// The file a path means: as given when it exists, else the one entry in its
// folder whose name matches once spaces are made plain.
async function locate($: EngineInterface, ctx: Ctx, raw: string): Promise<string> {
  const path = expand(raw, ctx.cwd, ctx.home)
  if (await exists($, path)) return path
  const cut = path.lastIndexOf('/')
  const dir = path.slice(0, cut) || '/'
  const want = looseName(path.slice(cut + 1))
  const hit = (await $.fs.list(dir).catch(() => [])).find(f => looseName(f.name) === want)
  return hit ? `${dir.replace(/\/$/, '')}/${hit.name}` : path
}

async function dimsOf($: EngineInterface, png: string): Promise<{ width: number; height: number }> {
  const bytes = (await $.fs.read(png, { as: 'bytes' })) as unknown as { base64: string }
  const d = pngDims(String(bytes.base64 ?? ''))
  if (!d || !d.width || !d.height) throw new Error(`not an image: ${png}`)
  return d
}

async function prepareImage($: EngineInterface, ctx: Ctx, path: string, title?: string): Promise<Shown> {
  const st = await $.fs.stat(path, { resolve: true })
  const real = st.realPath ?? path
  let png = real
  if (!isPng(real)) {
    png = pictureCopy(ctx.tmp, 'p', real, st.size, st.mtimeMs)
    if (!(await exists($, png))) {
      const conv = await $.process.run(convertArgv(ctx.mac, real, png))
      if (conv.exitCode !== 0) throw new Error(`could not convert ${real}: ${conv.stderr.trim()}`)
    }
  } else if (tooBig(st.size)) {
    const small = pictureCopy(ctx.tmp, 's', real, st.size, st.mtimeMs)
    if ((await exists($, small)) || (await $.process.run(convertArgv(ctx.mac, real, small))).exitCode === 0) png = small
  }
  ctx.generation += 1
  return { kind: 'image', path: png, source: real, ...(await dimsOf($, png)), title: title ?? real.split('/').pop()!, generation: ctx.generation }
}

// ffmpeg and ffprobe as session.start found them; looked for again while
// missing, so installing them mid-session works.
async function videoTools($: EngineInterface, ctx: Ctx) {
  if (ctx.ffmpeg && ctx.ffprobe) return
  const r = await $.process.run(['sh', '-lc', 'command -v ffmpeg; command -v ffprobe']).catch(() => null)
  const [ff, fp] = (r?.stdout ?? '').trim().split('\n')
  if (!ff || !fp) throw new Error(noFfmpeg(ctx.mac))
  ctx.ffmpeg = ff
  ctx.ffprobe = fp
}

async function prepareVideo($: EngineInterface, ctx: Ctx, path: string, title: string, width?: number): Promise<Shown> {
  await videoTools($, ctx)
  const st = await $.fs.stat(path, { resolve: true })
  const real = st.realPath ?? path
  const dir = `${ctx.tmp}/v-${identity(real, st.size, st.mtimeMs)}${width ? `-${width}` : ''}`
  type Meta = { frames: Omit<Frames, 'dir'>; width: number; height: number }
  const metaText = await $.fs.read(`${dir}/meta.json`).catch(() => null)
  let meta: Meta | null = null
  try {
    meta = typeof metaText === 'string' ? (JSON.parse(metaText) as Meta) : null
  } catch {
    meta = null
  }
  ctx.generation += 1
  if (meta) {
    const frames = { ...meta.frames, dir }
    await $.process.run(['touch', dir]).catch(() => undefined)
    await ensureChunk($, ctx, frames, real, 0)
    return { kind: 'video', path: frameFile(frames, 0), source: real, width: meta.width, height: meta.height, title, generation: ctx.generation, frames }
  }
  const plan = planVideo((await $.process.run(durationArgv(ctx.ffprobe, real))).stdout)
  await $.process.run(['mkdir', '-p', dir])
  const leadRun = await $.process.run(leadArgv(ctx.ffmpeg, real)).catch(() => null)
  const lead = leadRun ? leadFrom(leadRun.stderr, plan.probed) : 0
  const total = plan.known ? totalFrames(plan.probed, lead, plan.fps) : 0
  const cut = await $.process.run(cutArgv(ctx.ffmpeg, real, plan.fps, lead, plan.known, total, dir, width))
  if (cut.exitCode !== 0) throw new Error(`ffmpeg could not read ${real}: ${cut.stderr.trim().slice(0, 200)}`)
  const made = (await $.fs.list(dir).catch(() => [])).filter(f => /^f\d+\.png$/.test(f.name)).length
  if (!made) throw new Error(`no frames in ${real}`)
  const count = plan.known ? Math.max(made, total) : made
  const frames: Frames = { dir, count, fps: plan.fps, duration: count / plan.fps, ...(lead ? { lead } : {}), ...(width ? { width } : {}) }
  const size = await dimsOf($, frameFile(frames, 0))
  const { dir: _, ...kept } = frames
  await $.fs.write(`${dir}/meta.json`, JSON.stringify({ frames: kept, ...size })).catch(() => undefined)
  return { kind: 'video', path: frameFile(frames, 0), source: real, ...size, title, generation: ctx.generation, frames }
}

// Frames for an SSH client are decoded narrower, into their own folder.
const prepare = ($: EngineInterface, s: Session, path: string, title?: string) =>
  VIDEO.test(path)
    ? prepareVideo($, s.ctx, path, title ?? path.split('/').pop()!, s.remoteHost ? REMOTE_VIEW_WIDTH : undefined)
    : prepareImage($, s.ctx, path, title)

// Frames are decoded from the clip as it plays, a chunk at a time; a frame
// asked for again (a seek, a row scrolled back to) is decoded again.
function ensureChunk($: EngineInterface, ctx: Ctx, f: Frames, source: string | undefined, i: number): Promise<void> {
  const c = chunkOf(f, i)
  const key = `${f.dir}#${c}`
  const running = ctx.decoding.get(key)
  if (running) return running
  const job = (async () => {
    if (await exists($, frameFile(f, Math.max(0, Math.min(i, f.count - 1))))) return
    if (!source) return
    await $.process.run(['mkdir', '-p', f.dir])
    await $.process.run(chunkArgv(ctx.ffmpeg, f, source, c))
    const keep = [c, ...(ctx.watching.get(f.dir)?.values() ?? [])]
    const gone = pruneNames((await $.fs.list(f.dir).catch(() => [])).map(e => e.name), keep)
    if (gone.length) await $.process.run(['rm', '-f', ...gone.map(n => `${f.dir}/${n}`)]).catch(() => undefined)
  })()
    .catch(() => undefined)
    .finally(() => ctx.decoding.delete(key))
  ctx.decoding.set(key, job)
  return job
}

// The frame a side shows, decoded if it has to be, the next chunk started early.
async function frameReady($: EngineInterface, ctx: Ctx, shown: Shown, i: number, site?: string): Promise<string> {
  const f = shown.frames
  if (!f) return shown.path
  if (site) {
    let at = ctx.watching.get(f.dir)
    if (!at) ctx.watching.set(f.dir, (at = new Map()))
    at.set(site, chunkOf(f, i))
  }
  await ensureChunk($, ctx, f, shown.source, i)
  const ahead = aheadOf(f, i)
  if (ahead >= 0) void ensureChunk($, ctx, f, shown.source, ahead)
  return frameFile(f, i)
}

// What the Image draws: the file's path locally; across SSH its bytes, a
// picture narrowed first (frames were decoded narrow already).
async function sourceOf($: EngineInterface, ctx: Ctx, file: string, remote: boolean, isPicture: boolean) {
  if (!remote) return sourceFor(file, false)
  let send = file
  if (isPicture) {
    const st = await $.fs.stat(file, { resolve: true })
    const narrow = `${ctx.tmp}/r-${identity(st.realPath ?? file, st.size, st.mtimeMs)}.png`
    if ((await exists($, narrow)) || (await $.process.run(narrowArgv(ctx.mac, file, narrow, REMOTE_VIEW_WIDTH))).exitCode === 0) send = narrow
  }
  const bytes = (await $.fs.read(send, { as: 'bytes' })) as unknown as { base64: string }
  return sourceFor(send, true, bytes.base64)
}

async function storeVersion($: EngineInterface, s: Session, real: string, note: string, title?: string, parent?: string): Promise<Kept> {
  const v: Version = { id: newId(real, await $.clock.now(), s.ctx.generation++), ...(parent ? { parent } : {}), note, ext: extOf(real), title, origin: real }
  const r = await $.process.run(storeArgv(s.ctx.root, s.store, real, v)).catch(() => null)
  if (!r || r.exitCode !== 0) return { real, copy: real, id: '', chain: [] }
  // Follow the links back, oldest first.
  const chain: Kept['chain'] = []
  let at = parent
  let missing: string | undefined
  const seen = new Set([v.id])
  for (let n = 0; at && n < 30 && !seen.has(at); n++) {
    seen.add(at)
    const text = isHandle(at) ? await $.fs.read(`${s.store}/${at}.json`).catch(() => null) : null
    let prev: Version | null = null
    try {
      prev = typeof text === 'string' ? (JSON.parse(text) as Version) : null
    } catch {
      prev = null
    }
    if (!prev) {
      if (n === 0) missing = at
      break
    }
    chain.unshift({ path: `${s.store}/${prev.id}${prev.ext}`, note: prev.note, id: prev.id })
    at = prev.parent
  }
  return { real, copy: `${s.store}/${v.id}${v.ext}`, id: v.id, chain, missing }
}

async function loadShown($: EngineInterface, store: string, id: string): Promise<Shown | null> {
  const known = shownById.get(id)
  if (known) return known
  const text = await $.fs.read(`${store}/${id}.shown`).catch(() => null)
  try {
    const shown = typeof text === 'string' ? (JSON.parse(text) as Shown) : null
    if (shown) shownById.set(id, shown)
    return shown
  } catch {
    return null
  }
}

async function show($: EngineInterface, s: Session, input: Input): Promise<string> {
  const { ctx } = s
  await checkTerminal($, s)
  const path = await locate($, ctx, input.path!)
  const st = await $.fs.stat(path, { resolve: true })
  const real = st.realPath ?? path
  const note = noteOf(input.changes, undefined, input.title)
  const kept = await storeVersion($, s, real, note, input.title, handleOf(input.previous))
  // Drawn from the stored copy, so this row keeps its picture when the same
  // path is overwritten and shown again; Open and Reveal use the original.
  const from = kept.id ? kept.copy : real
  const shown: Shown = {
    ...(await prepare($, s, from, input.title ?? real.split('/').pop())),
    origin: real,
    changes: input.changes,
    summary: input.summary,
    checks: input.checks,
    note,
  }
  const lead = shown.frames?.lead ?? 0
  shown.checks = shiftTimes(shown.checks, lead)
  shown.changes = shiftTimes(shown.changes, lead)
  const earlier = kept.chain
  const comparePath = input.compare ? await locate($, ctx, input.compare) : earlier.at(-1)?.path
  if (comparePath) {
    const before = await prepare($, s, comparePath, input.compare ? 'Original' : earlier.at(-1)?.note || 'Original')
    shown.compare = { ...before, checks: shiftTimes(input.compare_checks, before.frames?.lead ?? 0) }
    // Pictures step back through every earlier version; a clip has only
    // Original and Updated.
    if (!shown.frames && earlier.length > 0) {
      const history = await Promise.all(
        earlier.map(async v => ({ path: (await prepareImage($, ctx, v.path).catch(() => null))?.path ?? v.path, note: v.note })),
      )
      if (input.compare) history.push({ path: before.path, note: 'Original' })
      shown.history = history
      shown.historyAt = history.length - 1
    }
  }
  const what = shown.frames ? `video, ${clock(shown.frames.duration)}` : `${shown.width}×${shown.height}`
  // A store that could not write still gets the row drawn, from memory, and
  // the model is told this version is not in the history.
  const id = kept.id || newId(real, await $.clock.now(), s.ctx.generation++)
  const handle = kept.id
    ? ` #${id}${earlier.length ? `, version ${earlier.length + 1} after #${earlier.at(-1)!.id}` : ''}.`
    : ` #${id}, not kept in history (the store could not write).`
  const missing = kept.missing ? ` #${kept.missing} wasn't found, so this has no history.` : ''
  shownById.set(id, shown)
  if (kept.id) await $.fs.write(`${s.store}/${id}.shown`, JSON.stringify(shown)).catch(() => undefined)
  if (!s.canDraw.ok) return `Not shown: ${noDraw(s.canDraw.cause ?? 'terminal')} Don't say it was shown.${handle}${missing}`
  return `Shown: ${shown.title} (${what}).${handle}${missing}`
}

// The drawing for one site: the files resolved to sources, then the tree.
async function drawViewer($: EngineInterface, ui: Ui, s: Session, shown: Shown, site: string, inPane: boolean, viewport: { columns: number; rows: number }) {
  const p = player(site)
  const plan = planView(shown, p, viewport.columns, viewport.rows, inPane)
  const remote = !!s.remoteHost
  const sources: Record<string, ImageSource> = {}
  // A converted picture lives in the frames cache, which a week or a reboot
  // empties: make it again from the stored copy. With that gone too there is
  // nothing to draw, and the caller decides what stands in.
  for (const side of plan.sides) {
    if (side.view.frames || (await exists($, side.view.path))) continue
    const from = side.view.source
    if (!from || from === side.view.path || !(await exists($, from))) return null
    side.view.path = (await prepareImage($, s.ctx, from, side.view.title)).path
  }
  for (const side of plan.sides) sources[side.key] = await sourceOf($, s.ctx, await frameReady($, s.ctx, side.view, side.frame, site), remote, !side.view.frames)
  const source = shown.origin ?? shown.source ?? shown.path
  // The desktop's opener; on Linux through desktop-open.sh, since xdg-open can
  // hold the viewer in the foreground until run() times out and kills it.
  const desktop = (target: string) => s.ctx.mac ? ['open', target] : ['sh', `${s.ctx.root}/scripts/desktop-open.sh`, target]
  const reveal = s.ctx.mac ? ['open', '-R', source] : desktop(source.replace(/\/[^/]*$/, '') || '/')
  // Copy takes the right-hand picture (Updated in Compare); a playing video's
  // frame is read at the press, since frames swap without a redraw.
  const main = plan.sides[plan.sides.length - 1]!
  const copyFrame = () => (main.view.frames && main.view === shown ? player(site).frame : main.frame)
  return Viewer(h, ui, shown, p, plan, sources, {
    copy: () => void copyPicture($, s, site, main.view, copyFrame()),
    toggle: () => togglePlay($, s, site, shown, inPane),
    seek: f => seekTo($, s, site, shown, f),
    redraw: () => redraw($, site),
    open: remote ? undefined : () => void $.process.run(desktop(source)).catch(() => undefined),
    reveal: remote ? undefined : () => void $.process.run(reveal).catch(() => undefined),
  })
}

// The kitty clipboard protocol, written to the session's tty by
// scripts/copy-picture.py: no engine call puts a picture on a clipboard.
async function copyPicture($: EngineInterface, s: Session, site: string, view: Shown, frame: number) {
  const file = view.frames ? await frameReady($, s.ctx, view, frame, site) : view.path
  const pane = (await $.env.get('TMUX_PANE').catch(() => undefined)) ?? ''
  const r = await $.process.run(['python3', '-I', `${s.ctx.root}/scripts/copy-picture.py`, file, ...(pane ? [pane] : [])]).catch(err => ({ exitCode: 1, stdout: '', stderr: String(err) }))
  const where = s.remoteHost ? ` on ${s.remoteHost}` : ''
  $.ui.toast(r.exitCode === 0 ? `Picture sent to your terminal's clipboard${where}` : `Couldn't copy the picture: ${r.stderr.trim() || 'unknown'}`)
}

function copyPrompt($: EngineInterface, n: Notice, surface: RenderSurface) {
  void $.ui.copy({ text: n.prompt, surface })
    .then(r => $.ui.toast(r.isCopied ? 'Copied: paste it to Claude' : `Couldn't copy: ${'reason' in r ? r.reason : 'unknown'}`))
    .catch(() => undefined)
}

// ---- playback --------------------------------------------------------------

function stopPlayback(site: string) {
  const p = player(site)
  p.timer?.cancel()
  p.timer = undefined
  p.stopAudio?.()
  p.stopAudio = undefined
  p.isPlaying = false
  session?.ctx && unwatchSite(session.ctx, site)
}

function unwatchSite(ctx: Ctx, site: string) {
  for (const at of ctx.watching.values()) at.delete(site)
}

function stopAll() {
  for (const site of allPlayers().keys()) stopPlayback(site)
  freshCalls.clear()
}

function togglePlay($: EngineInterface, s: Session, site: string, shown: Shown, inPane: boolean) {
  const p = player(site)
  if (p.isPlaying) stopPlayback(site)
  else startPlayback($, s, site, shown, inPane)
  redraw($, site)
}

function seekTo($: EngineInterface, s: Session, site: string, shown: Shown, frame: number) {
  const p = player(site)
  p.frame = Math.max(0, Math.min(frame, (shown.frames?.count ?? 1) - 1))
  if (p.isPlaying) startSound($, s, site, shown)
  redraw($, site)
}

// The first route to the SSH client that answers ssh, tunnel first, asked once
// per route per session; none at all says why once, in a toast.
const reach = new Map<string, Promise<boolean>>()
const toldSilent = new Set<string>()
async function soundRoute($: EngineInterface, host: string, tunnelPort?: number): Promise<Route | undefined> {
  for (const r of soundRoutes(host, tunnelPort)) {
    const key = `${r.host}:${r.port ?? ''}`
    let known = reach.get(key)
    if (!known) {
      known = $.process.run(reachArgv(r)).then(x => x.exitCode === 0, () => false)
      reach.set(key, known)
    }
    if (await known) return r
  }
  if (!toldSilent.has(host)) {
    toldSilent.add(host)
    $.ui.toast(unreachableText(host, tunnelPort))
  }
  return undefined
}

// The soundtrack from the playhead on, replacing any already playing; a
// clip without an audio stream starts nothing.
function startSound($: EngineInterface, s: Session, site: string, shown: Shown) {
  const f = shown.frames
  const src = shown.source
  if (!f || !src) return
  const p = player(site)
  p.stopAudio?.()
  p.stopAudio = undefined
  const at = +((f.lead ?? 0) + p.frame / f.fps).toFixed(2)
  const host = s.remoteHost
  void hasAudio($, s.ctx, src).then(async yes => {
    if (!yes || !p.isPlaying) return
    const route = host ? await soundRoute($, host, s.tunnelPort) : undefined
    if ((host && !route) || !p.isPlaying) return
    p.stopAudio?.()
    const token = tokenOf(site)
    const audio = $.process.spawn({ argv: audioArgv({ path: src, root: s.ctx.root, route, at, token }) })
    void (async () => {
      for await (const _ of audio) void _
    })().catch(() => undefined)
    p.stopAudio = () => {
      void audio.return?.(undefined as never)
      if (route) void $.process.run(stopArgv(s.ctx.root, route, token)).catch(() => undefined)
    }
  })
}

function startPlayback($: EngineInterface, s: Session, site: string, shown: Shown, inPane: boolean) {
  const f = shown.frames
  if (!f) return
  const p = player(site)
  stopPlayback(site)
  if (p.frame >= f.count - 1) p.frame = 0
  p.isPlaying = true
  startSound($, s, site, shown)
  let inFlight = false
  const timer = $.clock.every(1000 / f.fps, () => {
    if (inFlight) return
    if (p.frame >= f.count - 1) {
      stopPlayback(site)
      redraw($, site)
      return
    }
    p.frame += 1
    const cell = (k: number) => Math.floor((k / Math.max(1, f.count - 1)) * 19)
    if (cell(p.frame) !== cell(p.frame - 1)) redraw($, site)
    inFlight = true
    const plan = planView(shown, p, 200, 60, inPane)
    void Promise.all(plan.sides.map(async side => {
      const file = await frameReady($, s.ctx, side.view, side.frame, site)
      await $.ui.blit({ requestId: site, key: side.key, source: await sourceOf($, s.ctx, file, !!s.remoteHost, !side.view.frames) })
    }))
      .catch(() => undefined)
      .finally(() => {
        inFlight = false
      })
  })
  p.timer = timer
}

async function hasAudio($: EngineInterface, ctx: Ctx, path: string): Promise<boolean> {
  if (!ctx.ffprobe) return false
  const r = await $.process.run(audioArgvProbe(ctx.ffprobe, path)).catch(() => null)
  return !!r && r.exitCode === 0 && r.stdout.trim() !== ''
}

// Draws images the model Reads inline under the Read row, plays /play
// videos, and serves show_image / show_video.
export const register: Register = on => {
  let clip: Clip | undefined
  let stopTimer: (() => void) | undefined
  let stopAudio: (() => void) | undefined
  const lines: string[] = []

  const stop = () => {
    stopTimer?.()
    stopAudio?.()
    stopTimer = stopAudio = undefined
  }

  on('session.start', async ($, e, next) => {
    stopAll()
    reach.clear()
    toldSilent.clear()
    const pending = next(e)
    const hostRead = Promise.all([
      $.session.version().then(v => v.base ?? v.version).catch(() => undefined),
      $.env.get('CLAUDE_CODE_IMAGE_THUMBNAILS').catch(() => undefined),
    ]).then(([v, t]) => {
      host = { version: v, thumbnails: t }
    })
    starting = pending.then(st => startSession($, st.cwd)).then(async s => (await hostRead, s))
    const started = await pending
    const s = await starting
    // Frames a week old go, then the cache is trimmed to its cap; a row that
    // scrolls back into view decodes its frames again.
    void $.process.run(['sh', `${s.ctx.root}/scripts/clean.sh`, s.ctx.tmp])
      .then(() => {
        const inUse = [...s.ctx.watching.entries()].filter(([, at]) => at.size).map(([d]) => d.split('/').pop()!).join(' ')
        return $.process.run(['sh', `${s.ctx.root}/scripts/trim.sh`, s.ctx.tmp, String(FRAMES_CAP_KB), inUse])
      })
      .catch(() => undefined)
    await $.command.register({
      name: 'play',
      description: 'Play a video inline: /play [--remote] <path>',
      argumentHint: '[--remote] <path to video>',
    })
    await $.command.register({ name: 'img', description: 'Show an image or video in a pane: /img <path>', argumentHint: '<path>' })
    await $.tool.register(IMAGE_TOOL)
    await $.tool.register(VIDEO_TOOL)
    return started
  })

  // /clear ends the conversation without a new session.start: players and
  // their sound stop with it.
  on('session.end', ($, e, next) => {
    try {
      stopAll()
      notices.clear()
      drawn.clear()
    } catch {
      // ending must never fail
    }
    return next(e)
  })

  on('command.run', { command: 'img' }, async ($, e) => {
    const arg = e.args.trim()
    if (!arg) return { text: 'Usage: /img <path>' }
    const s = await ready()
    if (!s) return { text: 'inline-image: the session is still starting; try again.' }
    try {
      await checkTerminal($, s)
      const path = await locate($, s.ctx, arg)
      const shown = await prepare($, s, path)
      stopPlayback(IMG_PANE)
      Object.assign(player(IMG_PANE), { frame: 0, isCompare: false, side: undefined })
      await update($, current, () => shown)
      await $.ui.open({ id: IMG_PANE, title: shown.title, closeOnEscape: true })
      redraw($, IMG_PANE)
      const what = shown.frames ? `video, ${clock(shown.frames.duration)}` : `${shown.width}×${shown.height}`
      return { text: `Showing ${shown.title} (${what}). Esc closes the pane.` }
    } catch (err) {
      return { text: noticeOf(err, expand(arg, s.ctx.cwd, s.ctx.home), s.ctx.home, s.ctx.mac).message }
    }
  })

  on('ui.render', { component: 'Pane', requestId: IMG_PANE }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const ui = $.ui.resolve(e) as Ui
    const shown = await read($, current)
    const s = session
    if (!shown || !s) return <ui.Text dimColor>Nothing to show yet. Run /img path/to/file</ui.Text>
    const tree = await drawViewer($, ui, s, shown, IMG_PANE, true, { columns: e.viewport?.columns ?? 100, rows: e.viewport?.rows ?? 40 })
    return tree ?? <ui.Text dimColor>{`${shown.title} is no longer on disk.`}</ui.Text>
  })

  on('ui.close', { id: IMG_PANE }, ($, e, next) => {
    try {
      stopPlayback(IMG_PANE)
    } catch {
      // closing must never fail
    }
    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (!session || !e.tools.some(t => TOOLS.includes(t))) return composed
    const ok = session.canDraw.ok
    const text = ok
      ? 'This terminal shows pictures and videos inline. After visual work, screenshot or record it and show it with show_image or show_video before you say you are done, instead of telling the user to open a file. For a UI fix, show before and after (compare). The picture goes to the user, not to you: Read the file too when judging the pixels matters.'
      : `inline-image: pictures and videos cannot draw in this session (${noDraw(session.canDraw.cause ?? 'terminal')}) Anything shown with show_image or show_video was not seen; never say it was.`
    return { sections: [...composed.sections, { id: ok ? 'inline-image:show-visual-work' : 'inline-image:cannot-draw', scope: 'session', text }] }
  })

  on('tool.call', { tool: TOOL_RE }, async ($, e) => {
    freshCalls.add(e.tool_use_id)
    const input = { ...(e as unknown as { input?: Input }).input, ...(e as unknown as Input) } as Input
    if (!input.path) return { deny: 'A path is needed.' }
    const s = await ready()
    if (!s) return { deny: 'inline-image: the session is still starting; show it again.' }
    try {
      return { result: await show($, s, input) }
    } catch (err) {
      const n = noticeOf(err, expand(input.path, s.ctx.cwd, s.ctx.home), s.ctx.home, s.ctx.mac)
      notices.set(e.tool_use_id, n)
      return { deny: `inline-image: ${n.message}` }
    }
  }).catch(() => ({ deny: 'inline-image: it could not be shown.' }))

  // The call's own row: one short line, not the whole input.
  on('ui.render', { component: 'ToolUse' }, ($, e, next) => {
    const props = e.props as { tool: string; input: unknown; isRunning: boolean }
    if (!TOOLS.includes(props.tool)) return next(e)
    const { Text } = $.ui.resolve(e)
    const input = (props.input ?? {}) as Input
    const name = input.title ?? String(input.path ?? '').split('/').pop()
    return <Text>{`${props.isRunning ? 'Showing' : 'Showed'} ${name}${input.compare ? ' (with before)' : ''}${props.isRunning ? '…' : ''}`}</Text>
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const props = e.props as { tool: string; tool_use_id: string; output: unknown; isErrored: boolean; onScreen?: unknown }
    if (!TOOLS.includes(props.tool) || e.surface !== 'terminal') return next(e)
    const s = session
    const ui = $.ui.resolve(e) as Ui
    const width = (e.viewport?.columns ?? 100) - 4
    if (props.isErrored) {
      const n = notices.get(props.tool_use_id)
      return n ? NoticeBox(h, ui, width, n, surface => copyPrompt($, n, surface)) : next(e)
    }
    if (!s) return next(e)
    if (!s.canDraw.ok) {
      const n = noticeOf(new Error(noDraw(s.canDraw.cause ?? 'terminal')), '', s.ctx.home, s.ctx.mac)
      return NoticeBox(h, ui, width, n, surface => copyPrompt($, n, surface))
    }
    const site = e.requestId
    const one = player(site)
    if (props.onScreen === null) {
      if (one.isPlaying) stopPlayback(site)
      one.hasAutoplayed = true
      one.wasAway = true
    } else if (one.wasAway && props.onScreen) {
      one.wasAway = false
      one.resend = true
      versions.set(site, (versions.get(site) ?? 0) + 1)
    }
    const key = `${version}|${versions.get(site) ?? 0}|${e.viewport?.columns ?? 0}|${e.viewport?.rows ?? 0}`
    const kept = drawn.get(site)
    if (kept?.key === key) return kept.tree as never
    const id = idOf(props.output)
    const shown = id ? await loadShown($, s.store, id) : null
    if (!shown) return next(e)
    // Playback starts before the drawing, so the row draws its pause button.
    if (shown.frames && freshCalls.has(site) && !one.hasAutoplayed && props.onScreen !== null) {
      one.hasAutoplayed = true
      startPlayback($, s, site, shown, false)
    }
    const tree = await drawViewer($, ui, s, shown, site, false, { columns: e.viewport?.columns ?? 100, rows: e.viewport?.rows ?? 40 })
    if (!tree) return next(e)
    drawn.set(site, { key, tree })
    if (one.resend) {
      one.resend = false
      void $.clock.sleep(120).then(() => redraw($, site)).catch(() => undefined)
    }
    return tree as never
  })

  on('command.run', { command: 'play' }, async ($, e) => {
    let args = e.args.trim()
    const forceRemote = args.startsWith('--remote ')
    if (forceRemote) args = args.slice('--remote '.length).trim()
    // HOME and a per-user runtime dir, both machine-portable: line 1 is $HOME,
    // line 2 is $XDG_RUNTIME_DIR (Linux) or $TMPDIR (macOS).
    const shell = await $.process.run(['sh', '-c', 'printf \'%s\\n%s\\n\' "$HOME" "${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}}"'])
    const [home, runtime] = shell.stdout.trim().split('\n')
    framesDir = `${runtime ?? '/tmp'}/inline-video`
    tracePath = `${runtime ?? '/tmp'}/inline-video.log`
    // The sandbox forbids passing $.fs as a value, so each scope writes through
    // its own $ at the call site.
    const log = (line: string) => {
      if (lines.length >= 200) return
      lines.push(`${new Date().toISOString()} ${line}`)
      void $.fs.write(tracePath, lines.join('\n') + '\n')
    }
    log(`play: args="${args}" remote=${forceRemote} home=${home} runtime=${runtime}`)
    const path = args.replace(/^~(?=\/)/, home ?? '')
    if (!path) return { text: 'Usage: /play [--remote] <path to video>' }
    stop()
    const probe = await $.process.run([
      'ffprobe', '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path,
    ])
    const [w, h] = probe.stdout.trim().split(',').map(Number)
    log(`play: probe ${w}x${h} exit=${probe.exitCode}`)
    if (probe.exitCode !== 0 || !w || !h) return { text: `Cannot read a video stream from ${path}` }
    const found = await $.process.run(['sh', '-c', FIND_SSH_CLIENT]).catch(() => undefined)
    const remoteHost = found?.stdout.trim() || sshClientOf(await $.env.get('SSH_CONNECTION').catch(() => undefined))
    const asBytes = isRemote(forceRemote, remoteHost)
    const mode = asBytes ? REMOTE : LOCAL
    log(`play: remoteHost=${remoteHost ?? '-'} asBytes=${asBytes} fps=${mode.fps}`)
    const decoded = await $.process.run(
      ['sh', '-c', 'rm -rf "$1" && mkdir -p "$1" && ffmpeg -v error -t "$3" -i "$2" -vf "fps=$4,scale=$5:-2" "$1/f-%05d.png" && ls "$1" | wc -l',
        'sh', framesDir, path, String(MAX_SECONDS), String(mode.fps), String(mode.width)],
      { timeoutMs: 120000 },
    )
    const count = Number(decoded.stdout.trim())
    log(`play: decoded ${count} frames -> ${framesDir} exit=${decoded.exitCode}`)
    if (decoded.exitCode !== 0 || !count) return { text: `ffmpeg failed: ${decoded.stderr.slice(0, 300)}` }
    const columns = VIDEO_COLUMNS
    clip = { path, count, columns, rows: Math.max(1, Math.round((columns * h) / w / 2)), fps: mode.fps, remoteHost, asBytes, started: false }
    // Reuse the pane instead of close+open: opening an id that is already open
    // only retitles it, which draws nothing, so the render (and with it the
    // audio and the frame timer) would never run. open() resizes an open id,
    // and invalidate() forces the redraw for the new clip.
    const opened = await $.ui.open({ id: PANE, title: path.split('/').pop(), rows: clip.rows + 2, closeOnEscape: true })
    $.ui.invalidate('ui.render')
    log(`play: open -> ${JSON.stringify(opened)}`)
    const where = remoteHost ? `, sound on ${remoteHost}` : asBytes ? ', frames as bytes, sound here' : ''
    const placed = opened.isPlaced ? '' : ` Pane NOT placed: ${'reason' in opened ? opened.reason : 'unknown'}.`
    return { text: `Playing ${count} frames at ${mode.fps} fps${where}.${placed} Esc closes the pane.` }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const trace = (line: string) => {
      if (lines.length >= 200) return
      lines.push(`${new Date().toISOString()} ${line}`)
      void $.fs.write(tracePath, lines.join('\n') + '\n')
    }
    trace(`render: surface=${e.surface} clip=${clip ? `started=${clip.started}` : 'none'}`)
    if (e.surface !== 'terminal') return next(e)
    const { Box, Image, Text } = $.ui.resolve(e)
    if (!clip) return <Text dimColor>Nothing to play.</Text>
    const c = clip
    const sourceOf = async (n: number) =>
      sourceFor(frame(n), c.asBytes, c.asBytes ? (await $.fs.read(frame(n), { as: 'bytes' })).base64 : undefined)
    if (!c.started) {
      c.started = true
      let n = 1
      let inFlight = false
      try {
        // Sound goes along the first route that answers; none plays silent.
        void (async () => {
          const route = c.remoteHost ? await soundRoute($, c.remoteHost, session?.tunnelPort) : undefined
          if (c.remoteHost && !route) return
          const audio = $.process.spawn({ argv: audioArgv({ path: c.path, root: $.plugin.root, route }) })
          trace(`audio: ${route ? `to ${route.host}${route.port ? `:${route.port}` : ''}` : 'local ffplay'} for ${c.path}`)
          stopAudio = () => {
            void audio.return?.(undefined as never)
            if (route) void $.process.run(stopArgv($.plugin.root, route, 'play')).catch(() => undefined)
          }
          for await (const piece of audio) trace(`audio ${piece.stream}: ${piece.text.trim()}`)
          trace('audio: stream ended')
        })().catch(err => trace(`audio: failed ${String(err)}`))
        const timer = $.clock.every(1000 / c.fps, () => {
          // A frame still on its way is not queued behind: the next tick skips it.
          if (inFlight) return
          n += 1
          if (n > c.count) {
            timer.cancel()
            return
          }
          inFlight = true
          void sourceOf(n)
            .then(source => $.ui.blit({ requestId: PANE, key: 'video', source }))
            .then(r => {
              if (r.deny) trace(`frame ${n}: ${r.deny}`)
              else if (n <= 3) trace(`frame ${n}: ok`)
            })
            .catch(err => trace(`frame ${n}: ${String(err)}`))
            .finally(() => {
              inFlight = false
            })
        })
        stopTimer = timer.cancel
      } catch (err) {
        trace(`started: threw ${String(err)}`)
      }
    }
    return (
      <Box flexDirection="column">
        <Image key="video" source={await sourceOf(1)} columns={c.columns} rows={c.rows} alt="(video: terminal cannot draw it)" />
      </Box>
    )
  })

  on('ui.close', { id: PANE }, ($, e, next) => {
    // A hook that answers without next keeps the pane open, so stop() must
    // never be allowed to throw its way out of here.
    try {
      stop()
    } catch (err) {
      if (lines.length < 200) {
        lines.push(`${new Date().toISOString()} close: stop() threw ${String(err)} origin=${String(e.origin)}`)
        void $.fs.write(tracePath, lines.join('\n') + '\n')
      }
    }
    return next(e)
  })

  // Rows redraw often, so each conversion is kept per tool call.
  const converted = new Map<string, Promise<string | undefined>>()

  // The bytes are only readable while the submission is in flight, so they
  // are read before it goes on; a failed read leaves the prompt untouched.
  on('prompt.submit', async ($, e, next) => {
    const ids = (e.attachments ?? []).filter(a => a.type === 'image' && a.id).map(a => a.id!)
    if (ids.length > 0) {
      const pictures = await Promise.all(ids.map(id => pastedPicture($, id).catch(() => undefined)))
      pasted.add(e.text, pictures.filter((p): p is PastedPicture => !!p))
    }
    return next(e)
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const pictures = pasted.claim(e.requestId, e.props.text)
    if (!pictures?.length) return next(e)
    if (hostDrawsThumbnails(host.version, host.thumbnails, e.viewport?.isFullscreen)) return next(e)
    const own = await next(e)
    const { Box, Image } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {own}
        {pictures.map((p, i) => {
          const { columns, rows } = fit(p.width, p.height, MAX_COLUMNS, MAX_ROWS)
          return <Image key={`paste-${i}`} source={{ png: p.png }} columns={columns} rows={rows} alt="(pasted image: terminal cannot draw it)" />
        })}
      </Box>
    )
  })

  // A folded group never draws its rows, so unfold any group holding an image Read.
  on('ui.render', { component: 'ToolGroup' }, ($, e, next) => {
    const hasImage = e.props.calls.some(c => c.tool === 'Read' && isImagePath(c.input))
    return hasImage ? next({ ...e, props: { ...e.props, isExpanded: true } }) : next(e)
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const out = e.props.output as ReadImage | undefined
    if (e.props.tool !== 'Read' || out?.type !== 'image' || !out.file) {
      return next(e)
    }
    if (e.surface === 'terminal' && hostDrawsThumbnails(host.version, host.thumbnails, e.viewport?.isFullscreen)) return next(e)
    let png: string | undefined = out.file.base64
    if (out.file.type !== 'image/png') {
      let pending = converted.get(e.props.tool_use_id)
      if (!pending) {
        pending = $.process
          .run(TO_PNG, { stdin: out.file.base64, timeoutMs: 10000 })
          .then(r => (r.exitCode === 0 && r.stdout ? r.stdout : undefined))
          .catch(() => undefined)
        converted.set(e.props.tool_use_id, pending)
      }
      png = await pending
      if (!png) return next(e)
    }
    if (e.surface !== 'terminal') return next(e)
    const own = await next(e)
    const { Box, Image } = $.ui.resolve(e)
    const dims = out.file.dimensions
    const { columns, rows } = fit(dims?.displayWidth ?? 0, dims?.displayHeight ?? 0, MAX_COLUMNS, MAX_ROWS)
    return (
      <Box flexDirection="column">
        {own}
        <Image source={{ png }} columns={columns} rows={rows} alt="(image: terminal cannot draw it)" />
      </Box>
    )
  })
}
