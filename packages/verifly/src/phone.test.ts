import { describe, expect, test } from 'bun:test'
import { normalizeCode } from './input'
import { isValidPhone, maskPhone, phoneCountry, toE164 } from './phone'

// 055-234-5631 is in an allocated Israeli mobile range. 050-1xx is not, so it serves as the "looks fine, is not" number.
const IL_MOBILE = '+972552345631'

describe('toE164', () => {
	test('accepts the ways people actually write a number', () => {
		expect(toE164('+972552345631')).toBe(IL_MOBILE)
		expect(toE164('+972 55 234 5631')).toBe(IL_MOBILE)
		expect(toE164('+972-55-234-5631')).toBe(IL_MOBILE)
		expect(toE164('+972 (55) 234-5631')).toBe(IL_MOBILE)
		expect(toE164('  +972 55 234 5631  ')).toBe(IL_MOBILE)
		expect(toE164('+1 (201) 555-0123')).toBe('+12015550123')
		expect(toE164('+33 6 12 34 56 78')).toBe('+33612345678')
	})

	test('national formats need the default country, and only they use it', () => {
		expect(toE164('055-234-5631')).toBeNull()
		expect(toE164('055-234-5631', 'IL')).toBe(IL_MOBILE)
		expect(toE164('00972552345631', 'IL')).toBe(IL_MOBILE)
		// An explicit + wins over the default.
		expect(toE164('+972552345631', 'US')).toBe(IL_MOBILE)
	})

	test('survives what copy-paste and phone keyboards bring along', () => {
		// LRM and bidi isolates from a Hebrew page.
		expect(toE164('\u200e+972 55 234 5631\u200e')).toBe(IL_MOBILE)
		expect(toE164('\u2066+972552345631\u2069')).toBe(IL_MOBILE)
		// Regression: the Arabic Letter Mark (U+061C) was missing from the hand-picked list.
		expect(toE164('\u061c+972552345631')).toBe(IL_MOBILE)
		expect(toE164('+972552345631\u00ad')).toBe(IL_MOBILE)
		expect(toE164('\u202a+972 55 234 5631\u202c')).toBe(IL_MOBILE)
		// Zero-width space, BOM and non-breaking spaces.
		expect(toE164('\ufeff+972\u200b55\u00a0234\u00a05631')).toBe(IL_MOBILE)
		// Full-width digits and plus sign.
		expect(toE164('＋９７２５５２３４５６３１')).toBe(IL_MOBILE)
		// Arabic-Indic and Persian digits.
		expect(toE164('+٩٧٢٥٥٢٣٤٥٦٣١')).toBe(IL_MOBILE)
		expect(toE164('+۹۷۲۵۵۲۳۴۵۶۳۱')).toBe(IL_MOBILE)
	})

	test('refuses numbers a text cannot reach', () => {
		// Tel Aviv landline.
		expect(toE164('+97236123456')).toBeNull()
		// London landline.
		expect(toE164('+44 20 7946 0958')).toBeNull()
		// Unallocated mobile block: right length, wrong range. min metadata would accept it.
		expect(toE164('+972501234531')).toBeNull()
		// Extensions cannot receive SMS.
		expect(toE164('+972 55 234 5631 ext 5')).toBeNull()
	})

	test('refuses junk without throwing', () => {
		for (const input of ['', '   ', '123', '+', 'hello', '+9725523456311', '+972552345631x', 'tel:+972552345631']) {
			expect(toE164(input)).toBeNull()
		}
		// Text around a number is not a number.
		expect(toE164('call me on +972552345631')).toBeNull()
		// Oversized input is dropped before the parser sees it.
		expect(toE164(`+972552345631${' '.repeat(100)}1`)).toBeNull()
		expect(toE164('9'.repeat(10_000))).toBeNull()
	})

	test('refuses what is not a string, since form and JSON input is not typed', () => {
		for (const input of [undefined, null, 972552345631, {}, ['+972552345631']]) {
			expect(toE164(input)).toBeNull()
		}
	})

	test('ignores an unknown default country instead of throwing', () => {
		expect(toE164('055-234-5631', 'XX' as never)).toBeNull()
		expect(toE164('+972552345631', 'XX' as never)).toBe(IL_MOBILE)
	})

	test('isValidPhone agrees with toE164', () => {
		expect(isValidPhone('+972 55 234 5631')).toBe(true)
		expect(isValidPhone('055-234-5631', 'IL')).toBe(true)
		expect(isValidPhone('+97236123456')).toBe(false)
		expect(isValidPhone(null)).toBe(false)
	})
})

describe('maskPhone', () => {
	test('matches the Auth screen', () => {
		expect(maskPhone(IL_MOBILE)).toBe('+972 5x xxx xx31')
		expect(maskPhone('055-234-5631', 'IL')).toBe('+972 5x xxx xx31')
	})

	test('keeps the country code, the first digit and the last two, nothing else', () => {
		expect(maskPhone('+12015550123')).toBe('+1 2xx xxx xx23')
		expect(maskPhone('+33612345678')).toBe('+33 6 xx xx xx 78')
		for (const masked of [maskPhone(IL_MOBILE), maskPhone('+12015550123'), maskPhone('+4915123456789')]) {
			expect(masked.replace(/\D/g, '').length).toBeLessThanOrEqual(6)
		}
	})

	test('drops an extension', () => {
		expect(maskPhone('+972 55 234 5631 ext 77')).toBe('+972 5x xxx xx31')
	})

	test('masks numbers it cannot validate, since logs see those too', () => {
		// Parseable but not a mobile number: still masked in the same shape.
		expect(maskPhone('+97236123456')).toBe('+972 3 xxx xx56')
		// Unparseable: all but the last two digits.
		expect(maskPhone('0000 12345678')).toBe('xxxxxxxxxx78')
		expect(maskPhone('+999 1234 5678')).toBe('+xxxxxxxxx78')
	})

	test('shows nothing of numbers too short to hide', () => {
		expect(maskPhone('12345')).toBe('xxxxx')
		expect(maskPhone('12')).toBe('xx')
	})

	test('never throws, whatever it is given', () => {
		expect(maskPhone('')).toBe('')
		expect(maskPhone('no digits')).toBe('')
		expect(maskPhone(undefined)).toBe('')
		expect(maskPhone(null)).toBe('')
		expect(maskPhone(42)).toBe('')
		expect(maskPhone({ phone: IL_MOBILE })).toBe('')
	})
})

describe('normalizeCode', () => {
	test('accepts codes as they are typed or pasted', () => {
		expect(normalizeCode('123456')).toBe('123456')
		expect(normalizeCode(' 123 456 ')).toBe('123456')
		expect(normalizeCode('123-456')).toBe('123456')
		expect(normalizeCode('\u200e123456\u200f')).toBe('123456')
		expect(normalizeCode('١٢٣٤٥٦')).toBe('123456')
		expect(normalizeCode('۱۲۳۴۵۶')).toBe('123456')
		expect(normalizeCode('１２３４５６')).toBe('123456')
	})

	test('accepts a code pasted with any kind of dash', () => {
		// Regression: only ASCII '-' was dropped, so the right code with a smart dash was refused as wrong_code.
		for (const dash of ['\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2212', '\ufe63', '\uff0d']) {
			expect({ dash, code: normalizeCode(`123${dash}456`) }).toEqual({ dash, code: '123456' })
		}
		expect(normalizeCode('\u061c123 456')).toBe('123456')
	})

	test('keeps leading zeros', () => {
		expect(normalizeCode('000123')).toBe('000123')
	})

	test('rejects what cannot be a code', () => {
		for (const input of ['', '   ', '123', '12345678901', '12a456', '12.456', '+123456', 'abcdef']) {
			expect(normalizeCode(input)).toBeNull()
		}
		// A number loses its leading zeros on the way, so it is refused rather than guessed at.
		for (const input of [123456, null, undefined, {}]) {
			expect(normalizeCode(input)).toBeNull()
		}
	})

	test('accepts the length boundaries exactly', () => {
		expect(normalizeCode('1234')).toBe('1234')
		expect(normalizeCode('1234567890')).toBe('1234567890')
	})
})

describe('phoneCountry', () => {
	test('names the country of a valid number, US and Canada apart by area code', () => {
		expect(phoneCountry('+1 415 555 0142')).toBe('US')
		expect(phoneCountry('+1 613 555 0142')).toBe('CA')
		expect(phoneCountry('+972552345631')).toBe('IL')
	})

	test('null for anything that is not a valid mobile number', () => {
		for (const input of ['', 'junk', '+972501234567', null, undefined, 14155550142]) {
			expect(phoneCountry(input)).toBeNull()
		}
	})
})
