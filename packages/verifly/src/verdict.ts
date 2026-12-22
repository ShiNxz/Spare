import { classifyBody, isRecord, type VeriflyErrorCode } from './errors'

export type Verdict = 'approved' | 'rejected' | 'unclear'

/*
 * Verifly's contract, recorded against the live API in SANDBOX mode on
 * 2026-09-23 (fixtures in verifly-contract.test.ts):
 *   POST /start  {phone, mode, name}  -> 200 {"success":true}
 *   POST /verify {phone, code}        -> 400 {"success":false,"message":"Invalid code"}
 *                                        400 {"success":false,"message":"No pending message"}
 *   bad phone                         -> 400 {"success":false,"message":"Invalid phone number"}
 *   bad token                         -> 401 {"success":false,"error":"authorization failed"}
 * Every failure is a 4xx with success:false, so a 2xx with success:true is the
 * approval. SANDBOX never reveals its code, so the success body itself was not
 * observed; it is assumed to follow /start's shape.
 */

/** Booleans that answer "did the code match?". true is a yes, false a no, any other value unreadable. */
const YES_FLAGS: ReadonlySet<string> = new Set(['success', 'valid', 'verified', 'approved', 'isValid'])
/** `status` values that mean the code matched. Compared trimmed and lowercased. */
const YES_STATUSES: ReadonlySet<string> = new Set(['approved', 'verified', 'valid'])

/**
 * Booleans that answer "did the request work?". true says nothing about the code
 * (so it is not a yes), false is a no, any other value unreadable.
 */
const REQUEST_FLAGS: ReadonlySet<string> = new Set(['ok'])
/** `status` values about the request, not the code. Neither yes nor no. */
const REQUEST_STATUSES: ReadonlySet<string> = new Set(['success', 'ok'])
/** `status` values that mean the code did not pass. Twilio Verify reports a wrong code as `pending`. */
const NO_STATUSES: ReadonlySet<string> = new Set([
	'pending',
	'failed',
	'rejected',
	'denied',
	'invalid',
	'expired',
	'canceled',
	'cancelled',
])

/** Fields that describe a failure. Set to anything on a 2xx, they make the body unreadable. */
const ERROR_FIELDS: ReadonlySet<string> = new Set(['error', 'errors', 'error_code', 'errorCode', 'error_description'])
/** Prose that may sit next to a verdict. Harmless, unless it sounds like a no. */
const MESSAGE_FIELDS: ReadonlySet<string> = new Set(['message', 'detail', 'reason', 'description'])
const NEGATIVE_WORDS =
	/\b(no|not|fail\w*|invalid|incorrect|wrong|reject\w*|denied|declined|errors?|expired?|mismatch\w*|unverified|unsuccessful|cancel+ed)\b/i

/** Failures that mean "this code did not pass", as opposed to the request failing. */
const CHECK_FAILURES: ReadonlySet<VeriflyErrorCode> = new Set(['wrong_code', 'expired', 'rate_limited'])

/** What one field says about the code. null: nothing either way. */
type Signal = 'yes' | 'no' | 'unclear' | null

const readField = (key: string, value: unknown): Signal => {
	if (YES_FLAGS.has(key)) return value === true ? 'yes' : value === false ? 'no' : 'unclear'
	if (REQUEST_FLAGS.has(key)) return value === true ? null : value === false ? 'no' : 'unclear'

	if (key === 'status') {
		if (typeof value !== 'string') return 'unclear'
		const status = value.trim().toLowerCase()
		if (YES_STATUSES.has(status)) return 'yes'
		if (NO_STATUSES.has(status)) return 'no'
		return REQUEST_STATUSES.has(status) ? null : 'unclear'
	}

	if (ERROR_FIELDS.has(key)) return value === null || value === false || value === '' ? null : 'unclear'
	if (MESSAGE_FIELDS.has(key)) return typeof value === 'string' && NEGATIVE_WORDS.test(value) ? 'unclear' : null

	// A field we do not know. A false under any name may be the real verdict: { success: true, result: false }.
	return value === false || value === 'false' ? 'unclear' : null
}

/**
 * THE decision on whether a 2xx from /verify logs someone in. Nothing else in
 * this package can approve a code.
 *
 * Verifly's bodies are not documented anywhere we can read (verifly-js handed
 * them back untouched, and the verifly.cc docs need a login), so this fails
 * closed. A body approves only when it carries an explicit, code-level yes and
 * no field says no or says something we cannot read. 'rejected' becomes a
 * wrong_code/expired/rate_limited error; 'unclear' becomes `unknown`. Neither is
 * ever a login.
 *
 * Approved, and nothing else:
 *   true
 *   { success: true } | { valid: true } | { verified: true } | { approved: true } | { isValid: true }
 *   { status: 'approved' | 'verified' | 'valid' }   (any case)
 *   any of those one level down, in `data`: { success: true, data: { verified: true } }
 * Extra fields are allowed next to the yes, unless they are one of: a false
 * `success`/`ok`, another status, a set error field, a message with negative
 * wording, or `false` under a name we do not know.
 *
 * `success: true` IS a yes: Verifly reports every failed check as a 4xx with
 * success:false (see the contract above). Still not a yes: `ok: true`,
 * `status: 'success'`, `data: true`, and `{ success: true, data: false }` or
 * `{ success: true, message: 'Invalid code' }`, which read as a wrong code.
 */
export const verifyVerdict = (body: unknown): Verdict => {
	if (body === true) return 'approved'
	if (body === false) return 'rejected'
	if (!isRecord(body)) return 'unclear'

	// The body's own words first: { success: true, message: 'Invalid code' } is a wrong code.
	const said = classifyBody('verify', body)
	if (said) return CHECK_FAILURES.has(said) ? 'rejected' : 'unclear'

	const signals: Signal[] = []
	for (const [key, value] of Object.entries(body)) {
		if (key !== 'data') {
			signals.push(readField(key, value))
		} else if (isRecord(value)) {
			for (const [inner, innerValue] of Object.entries(value)) signals.push(readField(inner, innerValue))
		} else {
			// No payload says nothing; false is a no; any other non-object is a verdict we cannot read.
			signals.push(value === null ? null : value === false ? 'no' : 'unclear')
		}
	}

	if (signals.includes('no')) return 'rejected'
	if (signals.includes('unclear')) return 'unclear'
	return signals.includes('yes') ? 'approved' : 'unclear'
}
