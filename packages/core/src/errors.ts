/**
 * Every error the API answers: `{ error: { code, message, params? } }` with the status here. The web app maps
 * `code` to its own Hebrew line; `message` is English, for logs.
 */
export const ERROR_CODES = {
	UNAUTHORIZED: { status: 401, message: 'Sign in first' },
	FORBIDDEN: { status: 403, message: 'You cannot do this' },
	NOT_FOUND: { status: 404, message: 'Not found' },
	INVALID: { status: 422, message: 'Some fields are not valid' },
	CONFLICT: { status: 409, message: 'This conflicts with the current state' },
	RATE_LIMITED: { status: 429, message: 'Too many requests. Wait a little and try again' },
	INTERNAL: { status: 500, message: 'Something went wrong on our side' },
	NOT_CONFIGURED: { status: 503, message: 'This server is not set up for that yet' },
	/** The bank said the login is wrong. Never retried on its own: repeated tries lock the account at the bank. */
	BAD_CREDENTIALS: { status: 422, message: 'The bank did not accept these login details' },
	ALREADY_IN_HOUSEHOLD: { status: 409, message: 'You already share a household. Leave it first' },
	INVITE_INVALID: { status: 404, message: 'This invitation expired or was already used' },
	AI_OFF: { status: 409, message: 'The money manager is off' },
	AI_UNAVAILABLE: { status: 502, message: 'Claude did not answer. Try again in a minute' },
	PUSH_UNSUPPORTED: { status: 422, message: "This browser's push service is not one we send to" },
} as const

export type ErrorCode = keyof typeof ERROR_CODES

export interface ErrorBody {
	error: { code: ErrorCode; message: string; params?: Record<string, string | number | boolean | null | string[]> }
}

export const errorBody = (code: ErrorCode, message?: string, params?: ErrorBody['error']['params']): ErrorBody => ({
	error: { code, message: message ?? ERROR_CODES[code].message, ...(params ? { params } : {}) },
})

/** Thrown by route code; the errors plugin answers it with its status and body. */
export class AppError extends Error {
	readonly code: ErrorCode
	readonly status: number
	readonly params: ErrorBody['error']['params'] | undefined
	constructor(code: ErrorCode, message?: string, params?: ErrorBody['error']['params']) {
		super(message ?? ERROR_CODES[code].message)
		this.name = 'AppError'
		this.code = code
		this.status = ERROR_CODES[code].status
		this.params = params
	}
	body(): ErrorBody {
		return errorBody(this.code, this.message, this.params)
	}
}

export const isAppError = (error: unknown): error is AppError => error instanceof AppError
