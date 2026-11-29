// Pictures pasted into the prompt, drawn under the row of the message that
// carried them. The message row tells no message id, only its text, so a
// paste is matched to its row by text and bound to the first row that claims
// it; a row drawn before the paste was submitted never claims one.

export type PastedPicture = { png: string; width: number; height: number }

// The prompt text with the paste markers the composer inserts stripped, so the
// submitted text and the row's text compare equal however each spells them.
export function pasteKey(text: string): string {
  return text.replace(/\[Image #\d+\]/g, '').replace(/\s+/g, ' ').trim()
}

type Waiting = { key: string; pictures: PastedPicture[]; before: Set<string> }

export class PasteBook {
  private waiting: Waiting[] = []
  private bound = new Map<string, PastedPicture[]>()
  private seen = new Set<string>()

  add(text: string, pictures: PastedPicture[]): void {
    if (pictures.length === 0) return
    this.waiting.push({ key: pasteKey(text), pictures, before: new Set(this.seen) })
  }

  // The pictures a message row draws: those already bound to it, else the
  // oldest waiting paste with its text that it was not drawn before.
  claim(row: string, text: string): PastedPicture[] | undefined {
    const known = this.bound.get(row)
    if (known) return known
    const key = pasteKey(text)
    const at = this.waiting.findIndex(w => w.key === key && !w.before.has(row))
    this.seen.add(row)
    if (at < 0) return undefined
    const [hit] = this.waiting.splice(at, 1)
    this.bound.set(row, hit!.pictures)
    return hit!.pictures
  }
}
