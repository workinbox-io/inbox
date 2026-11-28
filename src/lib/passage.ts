const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
// Between words: spaces, line breaks and the markdown a cleaned excerpt dropped.
const GAP = "[\\s*_#>`|-]+"

/** Where a quoted passage sits in a file's text, matched word by word (excerpts are cleaned of markdown and line
 *  breaks): the whole passage, else its first or last words. [start, end) or null. */
export function findPassage(text: string, passage: string): [number, number] | null {
  const words = passage.trim().split(/\s+/).filter(Boolean)
  if (!words.length || !text) return null
  const find = (w: string[]) => new RegExp(w.map(escape).join(GAP), "i").exec(text)
  const whole = find(words)
  if (whole) return [whole.index, whole.index + whole[0].length]
  if (words.length < 6) return null
  // shortcut: a partial match marks about the passage's length from there, enough to show the reader where it is.
  const head = find(words.slice(0, 6))
  if (head) return [head.index, Math.min(text.length, head.index + passage.length)]
  const tail = find(words.slice(-6))
  if (tail) return [Math.max(0, tail.index + tail[0].length - passage.length), tail.index + tail[0].length]
  return null
}
