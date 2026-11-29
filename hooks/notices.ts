// A failure as the user and the model see it: a box in place of the picture
// (title, text), one plain line for the model (message), and a prompt Copy
// prompt puts on the clipboard. Never raw tool output, never the mod's own
// copy of a file.

export type NoticeKind = 'missing' | 'not_image' | 'broken_video' | 'no_picture' | 'no_ffmpeg' | 'no_draw' | 'other'
export type Notice = { kind: NoticeKind; title: string; text: string; message: string; prompt: string }

const NO_FFMPEG_MAC =
  "videos need ffmpeg, and it isn't installed. Pictures still work. Install it with `brew install ffmpeg`, then show it again."
const NO_FFMPEG_LINUX =
  "videos and pictures other than PNG need ffmpeg, and it isn't installed. Install it with the package manager, for example `sudo apt install ffmpeg`, then show it again."

export const noFfmpeg = (mac: boolean) => (mac ? NO_FFMPEG_MAC : NO_FFMPEG_LINUX)

const NO_DRAW_TMUX = "pictures can't draw here: tmux passthrough is off."
const NO_DRAW_TERMINAL = "pictures can't draw here: this terminal has no kitty graphics."

export const noDraw = (cause: 'tmux' | 'terminal') => (cause === 'tmux' ? NO_DRAW_TMUX : NO_DRAW_TERMINAL)

// The mod's frames cache and store, which a message must not leak.
const INTERNAL = /\/(?:private\/)?\S*inline-image-\d+\/\S*|\S*\/inline-image\/[0-9a-f]+\/\S*/g

export function noticeOf(err: unknown, path: string, home = '', mac = true): Notice {
  const raw = String((err as Error)?.message ?? err ?? '')
  const shown = home && path.startsWith(home + '/') ? '~' + path.slice(home.length) : path
  const name = path.split('/').pop() || path
  if (raw.includes(NO_FFMPEG_LINUX) || (raw.includes(NO_FFMPEG_MAC) && !mac)) return {
    kind: 'no_ffmpeg', title: 'This needs ffmpeg', message: NO_FFMPEG_LINUX,
    text: "ffmpeg isn't installed, so videos and pictures other than PNG can't show here. Copy the prompt to have Claude install it, or run `sudo apt install ffmpeg`.",
    prompt: "Install ffmpeg for me with this machine's package manager (for example `sudo apt install ffmpeg`). Then show it again.",
  }
  if (raw.includes(NO_FFMPEG_MAC)) return {
    kind: 'no_ffmpeg', title: 'Videos need ffmpeg', message: NO_FFMPEG_MAC,
    text: "ffmpeg isn't installed, so this video can't play here. Copy the prompt to have Claude install it, or run `brew install ffmpeg`.",
    prompt: 'Install ffmpeg for me with `brew install ffmpeg`, then show the video again.',
  }
  if (raw.includes(NO_DRAW_TMUX)) return {
    kind: 'no_draw', title: "Pictures can't draw here",
    text: "tmux passthrough is off, so the terminal never receives the picture. Copy the prompt to have Claude turn it on, or run `tmux set -g allow-passthrough on`.",
    message: `${NO_DRAW_TMUX} The user saw a notice, not ${shown}.`,
    prompt: 'Turn on tmux passthrough for me: tmux set -g allow-passthrough on, and add it to ~/.tmux.conf before the tpm run line. Then show it again.',
  }
  if (raw.includes(NO_DRAW_TERMINAL)) return {
    kind: 'no_draw', title: "Pictures can't draw here",
    text: 'This terminal has no kitty graphics, so pictures and videos cannot draw. Ghostty and kitty can.',
    message: `${NO_DRAW_TERMINAL} The user saw a notice, not ${shown}.`,
    prompt: `Pictures can't draw in this terminal. Open ${shown} for me with the desktop's default app instead.`,
  }
  if (/does not contain any stream|matches no streams|no frames in|Output file is empty/i.test(raw)) return {
    kind: 'no_picture', title: 'This video has no picture',
    text: `${name} has sound but no picture, so there's nothing to play.`,
    message: `${shown} has no video track (sound only), so there's nothing to play. Don't retry it; show a file with a picture instead.`,
    prompt: `${shown} has no picture, only sound. Find the right video and show it to me again.`,
  }
  if (/ffmpeg could not read|Invalid data|moov atom|could not find codec|Error opening input/i.test(raw)) return {
    kind: 'broken_video', title: "This video can't be read",
    text: `${name} couldn't be opened as a video. It may be cut off, still being written, or not really a video.`,
    message: `${shown} couldn't be read as a video: it's damaged, unfinished, or not a video. Re-export or re-record it, then show it again.`,
    prompt: `${shown} couldn't be read as a video. Check it, re-export or re-record it if it's broken, then show it to me again.`,
  }
  if (/could not convert|not an image|no decode delegate|improper image header/i.test(raw)) return {
    kind: 'not_image', title: "This isn't a picture",
    text: `${name} isn't a picture, so it can't be shown. Pictures can be PNG, JPEG, WebP, GIF, TIFF or BMP.`,
    message: `${shown} isn't a picture (show_image opens PNG, JPEG, WebP, GIF, TIFF and BMP). Show an image file, or use show_video for a video.`,
    prompt: `${shown} isn't a picture. Show me the right file instead.`,
  }
  if (/ENOENT|no such file|not found/i.test(raw)) return {
    kind: 'missing', title: 'File not found',
    text: `There's no file at ${shown}.`,
    message: `There's no file at ${shown}. Check the path (it may have moved or not been saved yet), then show it again.`,
    prompt: `There's no file at ${shown}. Find the right file and show it to me again.`,
  }
  const detail = (raw.split('\n')[0] ?? '').replace(INTERNAL, name).slice(0, 160)
  return {
    kind: 'other', title: "Couldn't show it",
    text: `${name} couldn't be shown: ${detail}`,
    message: `${shown} couldn't be shown: ${detail}`,
    prompt: `${shown} couldn't be shown (${detail}). Look into it and show it to me again.`,
  }
}
