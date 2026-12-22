/**
 * Cleanup for what people type or paste into the phone and code fields.
 *
 * Copying a number out of a Hebrew or Arabic page or a chat app brings invisible
 * bidi marks (LRM, RLM, ALM, isolates) along, and phone keyboards produce
 * full-width or Arabic-Indic digits. All of it looks right on screen and fails a
 * strict parser.
 *
 * Every format character (Unicode Cf) goes, not a hand-picked list: the list
 * missed U+061C (Arabic Letter Mark), so a number copied from Arabic text was
 * refused as invalid.
 */
const INVISIBLE = /\p{Cf}/gu

/** NFKC folds full-width digits and the full-width plus sign, and turns NBSP into a space. */
export const cleanInput = (input: string): string => input.normalize('NFKC').replace(INVISIBLE, '').trim()

const EASTERN_DIGITS = /[\u0660-\u0669\u06f0-\u06f9]/g

/** Arabic-Indic (U+0660) and Persian (U+06F0) digits -> ASCII. NFKC leaves both alone. */
const toAsciiDigits = (input: string): string =>
	input.replace(EASTERN_DIGITS, digit => {
		const point = digit.charCodeAt(0)
		return String(point >= 0x06f0 ? point - 0x06f0 : point - 0x0660)
	})

export const CODE_LENGTH = { min: 4, max: 10 } as const

/**
 * Spaces and any dash. NFKC leaves the en dash and U+2212 alone and turns U+2011
 * (non-breaking hyphen) into U+2010, not '-', so an ASCII-only rule refused the
 * right code pasted from text with smart punctuation.
 */
const CODE_SEPARATORS = /[\s\p{Pd}\u2212]+/gu

/**
 * An OTP as the user typed it -> ASCII digits, or null when it cannot possibly be
 * a code. Spaces and dashes are dropped because pasted codes often carry them
 * ("123 456", "123–456"). Rejecting junk here saves a request and, more
 * importantly, one of the user's limited attempts on the real service.
 */
export const normalizeCode = (input: unknown): string | null => {
	if (typeof input !== 'string') return null

	const digits = toAsciiDigits(cleanInput(input)).replace(CODE_SEPARATORS, '')
	const { min, max } = CODE_LENGTH
	return digits.length >= min && digits.length <= max && /^\d+$/.test(digits) ? digits : null
}
