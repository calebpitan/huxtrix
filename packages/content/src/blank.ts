/**
 * Characters that show nothing: whitespace, the default-ignorable code points (zero-width spaces
 * and joiners, the soft hyphen, the Hangul fillers, variation selectors, the byte order mark), and
 * the Braille blank, which draws as an empty cell. One class, matched once per character: linear
 * on any input.
 */
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u

/** Whether `text` leaves a reader nothing to read: empty, or only characters that show nothing. */
export function isBlank(text: string): boolean {
  return BLANK.test(text)
}
