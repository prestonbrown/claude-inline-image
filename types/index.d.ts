// `width`: the most pixels wide frames are decoded at (smaller for an SSH client).
export type Frames = { dir: string; count: number; fps: number; duration: number; lead?: number; width?: number }

// One check that was run: its name, whether it passed, and when it happens in a clip.
export type Check = { name: string; ok: boolean; at?: number }

// One change to review, optionally when it shows in the clip.
export type KeyChange = { title: string; detail?: string; at?: number }

// One line of the summary: a group of checks, whether it passed, and how many did.
export type Summary = { label: string; ok: boolean; passed?: number; total?: number }

export type Shown = {
  kind?: 'image' | 'video'
  // the PNG the terminal draws (a video's first frame)
  path: string
  // the file as shown, for Open and Reveal and for decoding video chunks
  source?: string
  // the file as the person knows it (source may be the stored copy)
  origin?: string
  width: number
  height: number
  title: string
  generation: number
  frames?: Frames
  checks?: Check[]
  changes?: KeyChange[]
  summary?: Summary[]
  // the before side of a compare
  compare?: Shown
  // earlier stored versions of the same work, oldest first; compare is one of them
  history?: { path: string; note?: string }[]
  // which entry of history the compared side starts on
  historyAt?: number
  // one line on this version, for the history list
  note?: string
}

declare module 'claude-code' {
  interface PluginState {
    'inline-image': { current: Shown | null }
  }
}
