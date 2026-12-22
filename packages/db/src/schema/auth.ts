import { type InferSelectModel, sql } from 'drizzle-orm'
import { boolean, check, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { createdAt, E164_PATTERN, matches, timestamptz, updatedAt } from './columns'

/**
 * Better Auth's tables (phone-number plugin) and the MCP server's OAuth tables (oauth-provider through
 * @better-auth/mcp). Its Drizzle adapter reads and writes by the JS property key, so the keys
 * are exactly its field names (camelCase) while the columns stay snake_case: renaming a key breaks sign-in with no
 * type error. Columns Better Auth never writes are nullable or have a default.
 */
export const users = pgTable(
	'users',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		/** A placeholder (`<digits>@phone.invalid`) for phone-only people: Better Auth requires a unique email. */
		email: text('email').notNull().unique(),
		emailVerified: boolean('email_verified').notNull().default(false),
		image: text('image'),
		/** E.164, as Verifly's toE164 writes it. Sign-in is by this number only. */
		phoneNumber: text('phone_number').unique(),
		phoneNumberVerified: boolean('phone_number_verified').notNull().default(false),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [check('users_phone_check', matches(t.phoneNumber, E164_PATTERN))],
)

export const sessions = pgTable(
	'sessions',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		token: text('token').notNull().unique(),
		expiresAt: timestamptz('expires_at').notNull(),
		ipAddress: text('ip_address'),
		userAgent: text('user_agent'),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [index('sessions_user_id_idx').on(t.userId)],
)

export const accounts = pgTable(
	'accounts',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		accountId: text('account_id').notNull(),
		providerId: text('provider_id').notNull(),
		accessToken: text('access_token'),
		refreshToken: text('refresh_token'),
		idToken: text('id_token'),
		accessTokenExpiresAt: timestamptz('access_token_expires_at'),
		refreshTokenExpiresAt: timestamptz('refresh_token_expires_at'),
		scope: text('scope'),
		password: text('password'),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [index('accounts_user_id_idx').on(t.userId)],
)

export const verifications = pgTable(
	'verifications',
	{
		id: text('id').primaryKey(),
		identifier: text('identifier').notNull(),
		value: text('value').notNull(),
		expiresAt: timestamptz('expires_at').notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [index('verifications_identifier_idx').on(t.identifier)],
)

/** An AI app connected to the MCP server: registered by itself (dynamic client registration). */
export const oauthClients = pgTable(
	'oauth_clients',
	{
		id: text('id').primaryKey(),
		clientId: text('client_id').notNull().unique(),
		clientSecret: text('client_secret'),
		clientDiscoveryId: text('client_discovery_id'),
		disabled: boolean('disabled').default(false),
		skipConsent: boolean('skip_consent'),
		enableEndSession: boolean('enable_end_session'),
		subjectType: text('subject_type'),
		scopes: text('scopes').array(),
		clientCredentialsScopes: text('client_credentials_scopes').array().default(sql`'{}'::text[]`),
		userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
		createdAt: timestamptz('created_at'),
		updatedAt: timestamptz('updated_at'),
		name: text('name'),
		uri: text('uri'),
		icon: text('icon'),
		contacts: text('contacts').array(),
		tos: text('tos'),
		policy: text('policy'),
		softwareId: text('software_id'),
		softwareVersion: text('software_version'),
		softwareStatement: text('software_statement'),
		redirectUris: text('redirect_uris').array().notNull(),
		postLogoutRedirectUris: text('post_logout_redirect_uris').array(),
		backchannelLogoutUri: text('backchannel_logout_uri'),
		backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
		tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
		applicationType: text('application_type'),
		jwks: text('jwks'),
		jwksUri: text('jwks_uri'),
		grantTypes: text('grant_types').array(),
		responseTypes: text('response_types').array(),
		requirePKCE: boolean('require_pkce'),
		dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
		referenceId: text('reference_id'),
		metadata: jsonb('metadata'),
	},
	t => [index('oauth_clients_user_id_idx').on(t.userId)],
)

export const oauthResources = pgTable('oauth_resources', {
	id: text('id').primaryKey(),
	identifier: text('identifier').notNull().unique(),
	name: text('name').notNull(),
	accessTokenTtl: integer('access_token_ttl'),
	refreshTokenTtl: integer('refresh_token_ttl'),
	signingAlgorithm: text('signing_algorithm'),
	signingKeyId: text('signing_key_id'),
	allowedScopes: text('allowed_scopes').array(),
	customClaims: jsonb('custom_claims'),
	dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required').default(false),
	disabled: boolean('disabled').default(false),
	createdAt: timestamptz('created_at'),
	updatedAt: timestamptz('updated_at'),
	policyVersion: integer('policy_version').default(1),
	metadata: jsonb('metadata'),
})

export const oauthClientResources = pgTable(
	'oauth_client_resources',
	{
		id: text('id').primaryKey(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		resourceId: text('resource_id')
			.notNull()
			.references(() => oauthResources.identifier, { onDelete: 'cascade' }),
		metadata: jsonb('metadata'),
		createdAt: timestamptz('created_at'),
	},
	t => [uniqueIndex('oauth_client_resources_pair_idx').on(t.clientId, t.resourceId)],
)

export const oauthRefreshTokens = pgTable(
	'oauth_refresh_tokens',
	{
		id: text('id').primaryKey(),
		token: text('token').notNull().unique(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
		userId: text('user_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		authorizationCodeId: text('authorization_code_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		expiresAt: timestamptz('expires_at'),
		createdAt: timestamptz('created_at'),
		revoked: timestamptz('revoked'),
		rotatedAt: timestamptz('rotated_at'),
		rotationReplayResponse: text('rotation_replay_response'),
		rotationReplayExpiresAt: timestamptz('rotation_replay_expires_at'),
		authTime: timestamptz('auth_time'),
		confirmation: jsonb('confirmation'),
		scopes: text('scopes').array().notNull(),
	},
	t => [index('oauth_refresh_tokens_user_idx').on(t.userId)],
)

export const oauthAccessTokens = pgTable(
	'oauth_access_tokens',
	{
		id: text('id').primaryKey(),
		token: text('token').notNull().unique(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		authorizationCodeId: text('authorization_code_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		refreshId: text('refresh_id').references(() => oauthRefreshTokens.id, { onDelete: 'cascade' }),
		expiresAt: timestamptz('expires_at'),
		createdAt: timestamptz('created_at'),
		revoked: timestamptz('revoked'),
		confirmation: jsonb('confirmation'),
		scopes: text('scopes').array().notNull(),
	},
	t => [index('oauth_access_tokens_user_idx').on(t.userId)],
)

export const oauthConsents = pgTable(
	'oauth_consents',
	{
		id: text('id').primaryKey(),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClients.clientId, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
		referenceId: text('reference_id'),
		resources: text('resources').array(),
		requestedUserInfoClaims: text('requested_user_info_claims').array(),
		scopes: text('scopes').array().notNull(),
		createdAt: timestamptz('created_at'),
		updatedAt: timestamptz('updated_at'),
		/** Ours, not the plugin's: the last MCP call through this connection. */
		lastUsedAt: timestamptz('last_used_at'),
	},
	t => [index('oauth_consents_user_idx').on(t.userId, t.clientId)],
)

export const oauthClientAssertions = pgTable('oauth_client_assertions', {
	id: text('id').primaryKey(),
	expiresAt: timestamptz('expires_at').notNull(),
})

export type User = InferSelectModel<typeof users>
