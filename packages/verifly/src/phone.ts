/**
 * Phone numbers for SMS OTP.
 *
 * Validation uses libphonenumber's `mobile` metadata: full per-country number
 * ranges, keeping only the ones that can receive a text. Landlines, toll-free,
 * premium-rate and unallocated ranges are rejected before they cost an SMS, which
 * the default `min` metadata (length checks only) would let through. It is also
 * why +972 50-1xx is refused: that block is not allocated.
 */
import {
	type CountryCode,
	isSupportedCountry,
	type PhoneNumber,
	parsePhoneNumberFromString,
} from 'libphonenumber-js/mobile'
import { cleanInput } from './input'

export type { CountryCode }

/** A country code libphonenumber knows (`IL`), for lists that come from the environment. */
export const isCountry = (value: string): value is CountryCode => isSupportedCountry(value)

/** E.164 is at most 16 characters; this leaves room for formatting and nothing more. */
const MAX_INPUT_LENGTH = 40

const parse = (input: unknown, defaultCountry?: string): PhoneNumber | undefined => {
	if (typeof input !== 'string') return undefined

	const text = cleanInput(input)
	if (text.length === 0 || text.length > MAX_INPUT_LENGTH) return undefined

	// The country usually comes from env or a form; an unknown one is ignored rather than trusted.
	const country = defaultCountry && isSupportedCountry(defaultCountry) ? defaultCountry : undefined

	try {
		// `extract: false`: the whole input must be the number, not "call me on +972...".
		return parsePhoneNumberFromString(text, { defaultCountry: country, extract: false })
	} catch {
		return undefined
	}
}

/**
 * Anything a user typed -> `+972552345631`, or null when it is not a mobile number.
 * `defaultCountry` applies only to input without a `+` or international prefix.
 * Numbers with an extension are refused: a text cannot be sent to one.
 */
export const toE164 = (input: unknown, defaultCountry?: CountryCode): string | null => {
	const phone = parse(input, defaultCountry)
	if (!phone || phone.ext || !phone.isValid()) return null
	return phone.number
}

export const isValidPhone = (input: unknown, defaultCountry?: CountryCode): boolean =>
	toE164(input, defaultCountry) !== null

/**
 * The country a valid mobile number belongs to (`US`, `IL`), or null. A +1
 * number is `US` or `CA` by its area code, which is what the ByteDance default
 * needs: BytePlus' clause names the United States, not the +1 zone
 * (models-design 4.3).
 */
export const phoneCountry = (input: unknown): CountryCode | null => {
	const phone = parse(input)
	return phone?.isValid() && phone.country ? phone.country : null
}

/** Digits of the national number shown at the start and at the end. */
const KEEP_HEAD = 1
const KEEP_TAIL = 2

const maskDigits = (text: string, head: number, tail: number): string => {
	const total = text.replace(/\D/g, '').length
	let seen = 0
	return text.replace(/\d/g, digit => {
		const index = seen++
		return index < head || index >= total - tail ? digit : 'x'
	})
}

/**
 * `+972 5x xxx xx31`, as on the Auth screen: enough for people to recognise their
 * own number, too little to identify anyone in a log. Keeps the country code, the
 * first national digit and the last two. Never throws, whatever it is given.
 */
export const maskPhone = (input: unknown, defaultCountry?: CountryCode): string => {
	const parsed = parse(input, defaultCountry)
	// Re-parsed from E.164 so an extension never reaches the output.
	const phone = parsed?.number ? parse(parsed.number) : undefined

	if (phone) {
		const prefix = `+${phone.countryCallingCode}`
		const formatted = phone.formatInternational()
		if (formatted.startsWith(prefix)) {
			const national = formatted.slice(prefix.length)
			const digits = national.replace(/\D/g, '').length
			// Short national numbers would show half their digits; keep only the tail.
			return prefix + maskDigits(national, digits >= 7 ? KEEP_HEAD : 0, KEEP_TAIL)
		}
	}

	// Unparseable: mask all but the last two digits, and everything when there are too few to hide.
	const digits = typeof input === 'string' ? cleanInput(input).replace(/\D/g, '') : ''
	if (digits.length === 0) return ''
	const plus = typeof input === 'string' && cleanInput(input).startsWith('+') ? '+' : ''
	return plus + maskDigits(digits, 0, digits.length >= 6 ? KEEP_TAIL : 0)
}
