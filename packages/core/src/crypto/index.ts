/**
 * Server-only crypto (`core/crypto`): sealing secrets at rest (terminal MPLs, saved cards' buyer keys, webhook signing
 * secrets). Kept out of core's barrel so a browser bundle never carries it.
 */
export {
	needsReseal,
	openSecret,
	parseSealed,
	parseSealKeys,
	SEAL_VERSION,
	SealError,
	type SealErrorCode,
	type SealKey,
	type SealOptions,
	sealedKeyId,
	sealSecret,
} from './seal'
