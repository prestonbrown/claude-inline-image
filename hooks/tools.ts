// The two tools the model calls, as it reads them.
import type { Check, KeyChange, Summary } from "../types"

export const TOOLS = ['show_image', 'show_video'].map(t => `mcp__inline-image__${t}`)
export const TOOL_RE = /^mcp__inline-image__show_(image|video)$/

const CHANGE = {
  type: 'object',
  properties: { title: { type: 'string' }, detail: { type: 'string' }, at: { type: 'number', description: 'second it shows in the clip' } },
  required: ['title'],
}
const CHECK = {
  type: 'object',
  properties: { name: { type: 'string' }, ok: { type: 'boolean' }, at: { type: 'number', description: 'second it happens in the clip' } },
  required: ['name', 'ok'],
}
const SUMMARY = {
  type: 'object',
  properties: { label: { type: 'string' }, ok: { type: 'boolean' }, passed: { type: 'number' }, total: { type: 'number' } },
  required: ['label', 'ok'],
}
const COMMON = {
  path: { type: 'string', description: 'The file to show (absolute, ~ or relative to the working directory).' },
  title: { type: 'string', description: 'Heading; defaults to the file name.' },
  compare: { type: 'string', description: 'The before version of the same view; enables Original / Updated / Compare.' },
  changes: { type: 'array', items: CHANGE, description: 'What changed, a few words each.' },
  summary: { type: 'array', items: SUMMARY, description: 'Only checks you actually ran.' },
  previous: { type: 'string', description: '#id of an earlier show this one revises, to keep one history.' },
}
const IMAGE_INPUT = { type: 'object', properties: COMMON, required: ['path'] }
const VIDEO_INPUT = {
  type: 'object',
  properties: {
    ...COMMON,
    checks: { type: 'array', items: CHECK, description: 'What you tested, each with `at`.' },
    compare_checks: { type: 'array', items: CHECK, description: 'The before run\'s checks, same names, so the two line up.' },
  },
  required: ['path'],
}

export const IMAGE_TOOL = {
  name: 'show_image',
  description:
    'Shows an image file to the user, inline in their terminal: PNG, JPEG, WebP, GIF, TIFF or BMP.\n\n' +
    'Use it without being asked whenever you made or changed something visual, before you say the work is done: a UI screenshot, a chart, a generated image. ' +
    'Do this instead of asking the user to open a file.\n\n' +
    'When it shows work you changed, pass `changes` and `compare` (an image of the same view from before), so the user can switch between Original, Updated and Compare. ' +
    'Pass `summary` only for checks you actually ran. When you show a new version of something shown earlier, pass `previous` with its #id so both stay in one history.\n\n' +
    'The image goes to the user, not to you. Read the file yourself when you need to judge it.',
  inputSchema: IMAGE_INPUT,
  isDeferred: false,
} as const
export const VIDEO_TOOL = {
  name: 'show_video',
  description:
    'Plays a video file to the user, inline in their terminal, starting on its own: MP4, MOV, WebM, MKV or GIF.\n\n' +
    'Use it without being asked to show recordings of a feature or fix working, and animations you made.\n\n' +
    'When it shows work you changed, pass `changes`, each with `at` (the second it appears), and `checks` for what you tested, also with `at`. ' +
    'For a fix, record the same steps on the old version and pass that file as `compare` with its `compare_checks`; the two play side by side, lined up on checks with the same name. ' +
    'Pass `summary` only for checks you actually ran, and `previous` with an earlier #id when this is a new version.\n\n' +
    'Keep clips short: they play as frames, at most 900 at up to 12 per second. You do not see the video.',
  inputSchema: VIDEO_INPUT,
  isDeferred: false,
} as const

export type Input = {
  path?: string; title?: string; compare?: string; changes?: KeyChange[]; summary?: Summary[]; previous?: string
  checks?: Check[]; compare_checks?: Check[]
}

// HOME, the working directory resolved, the tools, the OS and the cache base.
// HOME, the working directory resolved, the tools, the OS and the cache base,
// one key=value per line: a login profile may print a banner first.
export const ENV_SH =
  'printf "home=%s\\ncwd=%s\\nffmpeg=%s\\nffprobe=%s\\nos=%s\\nxdg=%s\\n" "$HOME" "$(cd "$1" 2>/dev/null && pwd -P)" "$(command -v ffmpeg)" "$(command -v ffprobe)" "$(uname -s)" "${XDG_CACHE_HOME:-}"'

// The value of `key=` in ENV_SH's output; the last such line wins.
export function envValue(out: string, key: string): string {
  const lines = out.split('\n').filter(l => l.startsWith(`${key}=`))
  return (lines.at(-1) ?? '').slice(key.length + 1).trim()
}
