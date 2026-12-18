// Claude Code draws its own thumbnails of pasted and Read images in the
// fullscreen transcript from 2.1.353, unless CLAUDE_CODE_IMAGE_THUMBNAILS is 0.
const THUMBNAILS_SINCE = [2, 1, 353]

const atLeast = (version: string, min: number[]): boolean => {
  const parts = version.split(/[.-]/).slice(0, min.length).map(Number)
  if (parts.length < min.length || parts.some(Number.isNaN)) return false
  for (let i = 0; i < min.length; i++) {
    if (parts[i]! !== min[i]!) return parts[i]! > min[i]!
  }
  return true
}

const isOff = (setting: string | undefined) => /^(0|false|no|off)$/i.test(setting?.trim() ?? '')

/**
 * Whether the host draws its own thumbnail of an image row, so the mod's
 * picture would be a second copy. `version` is the engine's release base.
 */
export function hostDrawsThumbnails(version: string | undefined, setting: string | undefined, isFullscreen: boolean | undefined): boolean {
  return isFullscreen === true && !!version && atLeast(version, THUMBNAILS_SINCE) && !isOff(setting)
}
