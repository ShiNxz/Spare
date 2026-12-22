/**
 * The contract apps/api codes against. Verifly implements it in production and
 * the console sender in development; another provider only has to do the same.
 * The provider generates and checks the code itself (like Twilio Verify), so no
 * code is ever stored on our side.
 *
 * Failures reject with a VeriflyError whatever the provider, so the API maps one
 * set of codes. A TypeError means a bug in the caller (a malformed template), not
 * something a user did.
 */
export interface OtpSender {
	/** For logs and for refusing the console sender where it must not run. */
	readonly provider: string
	/** Texts a code to `phone`. Rejects with `invalid_phone` before any request when the number cannot receive one. */
	start(phone: string, options?: StartOptions): Promise<StartResult>
	/** Resolves only when the provider positively confirmed the code; anything else rejects. */
	verify(phone: string, code: string): Promise<VerifyResult>
}

export interface StartOptions {
	/**
	 * SMS text for this send, with `{{code}}` where the code goes. Per call so a
	 * Hebrew user gets Hebrew text. Falls back to the sender's default template,
	 * then to the provider's own.
	 */
	template?: string
}

export interface StartResult {
	/** Where the code went, in E.164. Verify and store this, not the raw input. */
	phone: string
}

export interface VerifyResult {
	/** The verified number, in E.164. */
	phone: string
}

/** Verifly's limits, as verifly-js 1.3.0 enforced them. Checked here so a bad template fails in dev, not on the wire. */
export const TEMPLATE_CODE = '{{code}}'
export const TEMPLATE_LENGTH = { min: 3, max: 150 } as const
/** Verifly's own rule since it moved off verifly-js: a carrier's alphanumeric sender id. Another name is a 400. */
export const SENDER_NAME_LENGTH = { min: 3, max: 11 } as const
const SENDER_NAME = /^(?=.*[A-Za-z])[A-Za-z0-9 ]+$/

const within = (value: string, range: { min: number; max: number }) =>
	value.length >= range.min && value.length <= range.max

export const assertTemplate = (template: unknown, where: string): string => {
	if (typeof template !== 'string' || !within(template, TEMPLATE_LENGTH)) {
		throw new TypeError(`${where}: template must be ${TEMPLATE_LENGTH.min}-${TEMPLATE_LENGTH.max} characters`)
	}
	if (!template.includes(TEMPLATE_CODE)) throw new TypeError(`${where}: template must include ${TEMPLATE_CODE}`)
	return template
}

export const assertSenderName = (name: unknown, where: string): string => {
	if (typeof name !== 'string' || !within(name, SENDER_NAME_LENGTH)) {
		throw new TypeError(`${where}: senderName must be ${SENDER_NAME_LENGTH.min}-${SENDER_NAME_LENGTH.max} characters`)
	}
	if (!SENDER_NAME.test(name)) throw new TypeError(`${where}: senderName must be Latin letters, digits and spaces`)
	return name
}

export const renderTemplate = (template: string, code: string): string => template.replaceAll(TEMPLATE_CODE, code)
