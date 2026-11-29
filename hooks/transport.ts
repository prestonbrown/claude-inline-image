import type { ImageSource } from 'claude-code'

// Where the terminal is, and so how a frame and a soundtrack reach it.
//
// Locally a frame goes to kitty as a file path and kitty reads it itself.
// When a tmux client is attached over SSH, the terminal is on another machine
// and cannot read this machine's files, so frames go as bytes through the
// terminal stream, smaller and slower to fit the link, and the soundtrack is
// sent to that machine and played with afplay (macOS) by scripts/remote-audio.sh.

export const LOCAL = { fps: 24, width: 640 }
export const REMOTE = { fps: 12, width: 320 }
// Viewer frames over SSH: wide enough that UI text stays readable.
export const REMOTE_VIEW_WIDTH = 480

// The address of the first tmux client of this pane's session that came in
// over SSH, from that client's own environment; empty when all are local.
export const FIND_SSH_CLIENT = `
s=$(tmux display -p -t "$TMUX_PANE" '#{session_id}') || exit 0
for p in $(tmux list-clients -t "$s" -F '#{client_pid}'); do
  tr '\\0' '\\n' < /proc/$p/environ 2>/dev/null | sed -n 's/^SSH_CONNECTION=\\([^ ]*\\).*/\\1/p'
done | head -n 1`

// The client's address from SSH_CONNECTION ("client port server port"), set
// by sshd for a plain ssh login with no tmux in between.
export const sshClientOf = (conn?: string) => conn?.trim().split(/\s+/)[0] || undefined

export const isRemote = (forced: boolean, remoteHost?: string) => forced || !!remoteHost

export const sourceFor = (file: string, remote: boolean, bytes?: string): ImageSource =>
  remote ? { png: bytes ?? '' } : { file, format: 'png' }

// Where a remote soundtrack goes: the client's machine directly, or a reverse
// tunnel the person opened with `ssh -R 2222:localhost:22`, which reaches the
// Mac through the connection already open when nothing else can (a VPN that
// carries no connections back to its clients).
export type Route = { host: string; port?: number }
export const TUNNEL_PORT = 2222

export const soundRoutes = (remoteHost: string, tunnelPort?: number): Route[] =>
  [{ host: 'localhost', port: tunnelPort ?? TUNNEL_PORT }, { host: remoteHost }]

// A tunnel's far end is the Mac, not this machine: it gets a host key alias of
// its own so it never collides with this machine's localhost key.
const sshOptions = (r: Route) => [
  '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=3',
  ...(r.port ? ['-p', String(r.port), '-o', `HostKeyAlias=inline-image-tunnel-${r.port}`, '-o', 'StrictHostKeyChecking=accept-new'] : []),
]

export const reachArgv = (r: Route) => ['ssh', ...sshOptions(r), r.host, 'true']

export const unreachableText = (remoteHost: string, tunnelPort = TUNNEL_PORT) =>
  `No sound: this machine can't reach ${remoteHost} over ssh, and no tunnel answers on localhost:${tunnelPort}. ` +
  `Connect with ssh -R ${tunnelPort}:localhost:22 (Remote Login on on the Mac) for sound; clips play silent until then.`

// The soundtrack from second `at` on: ffplay here, or scripts/remote-audio.sh
// along a route to the SSH client's machine, where `token` names the player.
export type Sound = { path: string; root: string; route?: Route; at?: number; token?: string }
export const audioArgv = (o: Sound): string[] =>
  o.route
    ? ['sh', `${o.root}/scripts/remote-audio.sh`, o.path, o.route.host, String(o.at ?? 0), o.token ?? 'play', String(o.route.port ?? '')]
    : ['ffplay', '-nodisp', '-autoexit', '-loglevel', 'warning', ...(o.at === undefined ? [] : ['-ss', String(o.at)]), o.path]

// Ends a remote player; a local one ends with its process.
export const stopArgv = (root: string, route: Route, token: string) =>
  ['sh', `${root}/scripts/remote-stop.sh`, route.host, token, String(route.port ?? '')]

// A player token from a site id: only what the remote scripts accept.
export const tokenOf = (site: string) => (site.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(-24) || 'play')

// `tmux show -gv allow-passthrough` printing off means pictures never reach
// the terminal.
export const passthroughOff = (out: string, exitCode: number) => exitCode === 0 && /^off$/i.test(out.trim())
