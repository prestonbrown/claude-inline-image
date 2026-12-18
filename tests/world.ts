import type { On } from 'claude-code'

// The machine beneath the plugin, faked: the kit gives tests no real process
// or file system, so every call the mod makes lands here.
export type Run = { exitCode: number; stdout: string; stderr: string }
export type Script = (argv: readonly string[]) => Run | undefined

const ok = (stdout = ''): Run => ({ exitCode: 0, stdout, stderr: '' })
export const fail = (stderr: string, exitCode = 1): Run => ({ exitCode, stdout: '', stderr })
export { ok }

export type World = {
  files: Map<string, string>
  runs: string[][]
  copies: string[]
  blits: { requestId: string; key: string; source: unknown }[]
  toasts: string[]
  opened: { id: string; title?: string }[]
}

// `script` answers process.run by argv; anything it leaves unanswered exits 0
// with no output. Files hold text, or base64 for byte reads.
export function world(on: On, script: Script = () => undefined, files: Record<string, string> = {}): World {
  const w: World = { files: new Map(Object.entries(files)), runs: [], copies: [], blits: [], opened: [], toasts: [] }
  on('process.run', ($, e) => {
    w.runs.push([...e.argv])
    return { value: script(e.argv) ?? ok() } as never
  })
  on('fs.write', ($, e) => {
    w.files.set(e.path, e.text)
    return { value: undefined } as never
  })
  on('fs.read', ($, e) => {
    const text = w.files.get(e.path)
    if (text === undefined) return { deny: `ENOENT: no such file ${e.path}` } as never
    return { value: e.as === 'bytes' ? { base64: text } : text } as never
  })
  on('fs.stat', ($, e) => {
    const text = w.files.get(e.path)
    const isDir = [...w.files.keys()].some(k => k.startsWith(e.path.replace(/\/$/, '') + '/'))
    if (text === undefined && !isDir) return { deny: `ENOENT: no such file ${e.path}` } as never
    return { value: { kind: isDir ? 'dir' : 'file', size: text?.length ?? 0, mtimeMs: 1, isLink: false, realPath: e.path } } as never
  })
  on('fs.list', ($, e) => {
    const dir = e.path.replace(/\/$/, '') + '/'
    const names = [...w.files.keys()].filter(k => k.startsWith(dir) && !k.slice(dir.length).includes('/'))
    return { value: names.map(k => ({ name: k.slice(dir.length), kind: 'file', size: w.files.get(k)!.length })) } as never
  })
  on('ui.copy', ($, e) => {
    w.copies.push(e.text)
    return { value: { isCopied: true } } as never
  })
  on('ui.blit', ($, e) => {
    w.blits.push({ requestId: e.requestId, key: e.key, source: (e as { source?: unknown }).source })
    return { value: {} } as never
  })
  on('ui.open', ($, e) => {
    w.opened.push({ id: e.id, title: e.title })
    return { value: { isPlaced: true } } as never
  })
  // The engine's own drawing of any site, standing in beneath the plugin.
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return h(Text, {}, `engine:${e.component}`) as never
  })
  return w
}

// A 1x1 PNG, and the header of an 800x480 one (enough for pngDims).
export const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
export const PNG_800X480 = 'iVBORw0KGgoAAAANSUhEUgAAAyAAAAHgCAAAAAB4bFYpAAABi0lEQVR42u3BMQEAAADCoPVPbQdvoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOA33isAAdtyXtAAAAAASUVORK5CYII='

// A started session on a fake machine: what session.start asks the shell,
// the frames cache, tmux, ffmpeg and ImageMagick, and the store script.
export type BootOpts = {
  os?: 'Darwin' | 'Linux'
  cwd?: string
  tmux?: 'on' | 'off' | 'none'
  ffmpeg?: boolean
  duration?: string
  audio?: boolean
  // stderr ffmpeg prints when the first cut fails
  cutFails?: string
  // stderr ImageMagick prints when it cannot read a file
  magickFails?: string
  // stderr scripts/copy-picture.py prints when it cannot reach a terminal
  copyFails?: string
  files?: Record<string, string>
  // the address of an SSH-attached tmux client
  remote?: string
  // the test runs mock.clock itself
  ownClock?: boolean
  // what a login profile prints before anything else
  motd?: string
  // scripts/pick-tmp.sh fails
  pickFails?: boolean
  // scripts/store.sh fails (disk full)
  storeFails?: boolean
  // SSH_CONNECTION of a plain ssh login (no tmux)
  sshConnection?: string
  // the client machine cannot be reached over ssh from here
  unreachable?: boolean
  // a reverse tunnel to the client listens on localhost:2222
  tunnel?: boolean
  // CLAUDE_CODE_IMAGE_THUMBNAILS as the session sees it
  thumbnails?: string
}
export const HOME = '/Users/x'
export const TMP = '/t'

export function boot(on: On, o: BootOpts = {}): World {
  const cwd = o.cwd ?? '/w'
  const os = o.os ?? 'Darwin'
  const ff = o.ffmpeg === false ? '' : '/bin/ffmpeg'
  const fp = o.ffmpeg === false ? '' : '/bin/ffprobe'
  on('session.start', () => ({ cwd }) as never)
  on('tool.register', ($, e) => ({ value: { tool: `mcp__inline-image__${(e as { name: string }).name}` } }) as never)
  on('command.register', () => ({ value: {} }) as never)
  on('env.get', ($, e) => {
    const name = (e as { name: string }).name
    if (name === 'TMUX') return { value: o.tmux !== 'none' && o.tmux ? '/tmp/tmux-501/default,1,0' : undefined } as never
    if (name === 'SSH_CONNECTION') return { value: o.sshConnection } as never
    if (name === 'CLAUDE_CODE_IMAGE_THUMBNAILS') return { value: o.thumbnails } as never
    if (name === 'TMUX_PANE') return { value: o.tmux !== 'none' && o.tmux ? '%3' : undefined } as never
    return { value: undefined } as never
  })
  if (!o.ownClock) on('clock.now', () => ({ value: 1_000_000 }) as never)
  const w: World = world(on, argv => {
    const a = argv.join(' ')
    if (argv[0] === 'sh' && argv[1] === '-lc' && a.includes('XDG_CACHE_HOME')) return ok(`${o.motd ? `${o.motd}\n` : ''}home=${HOME}\ncwd=${cwd}\nffmpeg=${ff}\nffprobe=${fp}\nos=${os}\nxdg=\n`)
    if (argv[0] === 'sh' && argv[1] === '-lc' && a.includes('command -v')) return ok(ff ? `${ff}\n${fp}\n` : '')
    if (argv[0] === 'sh' && String(argv[1]).endsWith('/scripts/pick-tmp.sh')) return o.pickFails ? fail('mkdir: Permission denied') : ok(TMP)
    if (argv[0] === 'ssh' && argv.at(-1) === 'true') {
      const viaTunnel = argv.at(-2) === 'localhost'
      if (viaTunnel) return o.tunnel ? ok() : fail('ssh: connect to host localhost port 2222: Connection refused', 255)
      return o.unreachable ? fail('ssh: connect to host port 22: Connection timed out', 255) : ok()
    }
    if (argv[0] === 'tmux') return ok(o.tmux === 'off' ? 'off\n' : 'on\n')
    if (argv[0] === 'python3' && String(argv[2]).endsWith('/scripts/copy-picture.py')) return o.copyFails ? fail(o.copyFails) : ok('sent 4\n')
    if (argv[0] === 'sh' && argv[1] === '-c' && a.includes('list-clients')) return ok(o.remote ? `${o.remote}\n` : '')
    if (argv[0] === 'sh' && String(argv[1]).endsWith('/scripts/store.sh')) {
      if (o.storeFails) return fail('No space left on device')
      const [, , dir, real, id, ext, meta] = argv as string[]
      const content = w.files.get(real!)
      if (content === undefined) return fail('no such file', 1)
      w.files.set(`${dir}/${id}${ext}`, content)
      w.files.set(`${dir}/${id}.json`, meta!)
      return ok()
    }
    if (argv[0] === fp && argv.includes('format=duration')) return ok(`${o.duration ?? '3.0'}\n`)
    if (argv[0] === fp && argv.includes('a')) return ok(o.audio ? '1\n' : '')
    if (argv[0] === ff && argv.includes('null')) return ok()
    if (argv[0] === ff) {
      if (o.cutFails && !argv.includes('-start_number')) return fail(o.cutFails)
      const out = argv.at(-1)!
      const n = Number(argv[argv.indexOf('-frames:v') + 1])
      const start = argv.includes('-start_number') ? Number(argv[argv.indexOf('-start_number') + 1]) : 1
      const max = o.duration && !Number(o.duration) ? 30 : n
      for (let k = 0; k < Math.min(n, max); k++) w.files.set(out.replace('%05d', String(start + k).padStart(5, '0')), PNG_800X480)
      return ok()
    }
    if (argv[0] === 'magick' || argv[0] === 'convert') {
      if (o.magickFails) return fail(o.magickFails)
      w.files.set(argv.at(-1)!, PNG_1X1)
      return ok()
    }
    return undefined
  }, o.files ?? {})
  on('ui.toast', ($, e) => {
    w.toasts.push(String((e as { text?: string }).text ?? JSON.stringify(e)))
    return { value: undefined } as never
  })
  return w
}

// The store folder a session in `cwd` uses on a Mac.
export const storeIn = (files: Map<string, string>) =>
  [...files.keys()].find(k => k.startsWith(`${HOME}/Library/Caches/inline-image/`) && k.endsWith('.json'))?.replace(/\/[^/]+$/, '')
