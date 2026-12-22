/**
 * apps/api depends on `OtpSender`, not on either implementation. At boot it calls
 * pickOtpSender with VERIFLY_TOKEN and the environment from loadEnv: the real
 * client when there is a token, the console sender only in development and test,
 * and a boot failure in production without one. A later provider only has to
 * satisfy the same interface.
 */
export type { OtpSender, StartOptions, StartResult, VerifyResult } from './sender'
export { SENDER_NAME_LENGTH, TEMPLATE_CODE, TEMPLATE_LENGTH } from './sender'

export {
	createVerifly,
	DEFAULT_TIMEOUT_MS,
	type FetchLike,
	VERIFLY_BASE_URL,
	VERIFLY_MODES,
	VERIFY_TIMEOUT_SECONDS,
	type VeriflyClient,
	type VeriflyConfig,
	type VeriflyMode,
} from './client'
export {
	type ConsoleOtp,
	type ConsoleOtpConfig,
	createConsoleOtp,
	DEV_OTP_CODE,
	OTP_ENVIRONMENTS,
	type OtpEnvironment,
} from './console'
export {
	isVeriflyError,
	VERIFLY_ERROR_CODES,
	VeriflyError,
	type VeriflyErrorCode,
	type VeriflyOperation,
} from './errors'
export { CODE_LENGTH, normalizeCode } from './input'
export { type CountryCode, isCountry, isValidPhone, maskPhone, phoneCountry, toE164 } from './phone'
export { type PickOtpSenderOptions, pickOtpSender } from './pick'
