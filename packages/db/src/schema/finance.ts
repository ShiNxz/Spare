import {
	ACCOUNT_KINDS,
	ALERT_KINDS,
	CADENCE_KEYS,
	type AccountKind,
	type AlertKind,
	type Cadence,
	type Category,
	type ConnectionStatus,
	CONNECTION_STATUSES,
	type IncomeKind,
	INCOME_KIND_KEYS,
	type RecurringStatus,
	RECURRING_STATUSES,
	type SplitMode,
	SPLIT_MODES,
	TX_KINDS,
	type TxKind,
	VISIBILITIES,
	type Visibility,
} from 'core'
import type { InferSelectModel } from 'drizzle-orm'
import {
	bigint,
	boolean,
	check,
	date,
	doublePrecision,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	uniqueIndex,
} from 'drizzle-orm/pg-core'
import { users } from './auth'
import { createdAt, id, oneOf, timestamptz, updatedAt } from './columns'

const day = (name: string) => date(name, { mode: 'string' })
const agorot = (name: string) => bigint(name, { mode: 'number' })
const userId = () =>
	text('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' })

export const households = pgTable(
	'households',
	{
		id: id('household'),
		name: text('name').notNull(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => users.id, { onDelete: 'cascade' }),
		splitMode: text('split_mode').$type<SplitMode>().notNull().default('equal'),
		homeLabel: text('home_label'),
		homeLat: doublePrecision('home_lat'),
		homeLon: doublePrecision('home_lon'),
		/** Who was here and left, by user id: whoever comes back starts from a clean page. */
		former: jsonb('former').$type<string[]>().notNull().default([]),
		createdAt: createdAt(),
	},
	t => [check('households_split_check', oneOf(t.splitMode, SPLIT_MODES))],
)

/** One household per person: `user_id` is the key. */
export const householdMembers = pgTable(
	'household_members',
	{
		userId: text('user_id')
			.primaryKey()
			.references(() => users.id, { onDelete: 'cascade' }),
		householdId: text('household_id')
			.notNull()
			.references(() => households.id, { onDelete: 'cascade' }),
		/** Used by `custom`; `income` computes its own. */
		weight: integer('weight').notNull().default(50),
		/** Agreed that the split may follow income, which lets the others work out roughly what this person earns. */
		incomeOk: boolean('income_ok').notNull().default(false),
		joinedAt: createdAt(),
	},
	t => [index('household_members_household_idx').on(t.householdId)],
)

/** What the app keeps about a person beside Better Auth's user. */
export const profiles = pgTable('profiles', {
	userId: text('user_id')
		.primaryKey()
		.references(() => users.id, { onDelete: 'cascade' }),
	/** The day the budget month starts; `salary` follows the day the salary usually lands. */
	monthStart: text('month_start').$type<'fixed' | 'salary'>().notNull().default('fixed'),
	monthStartDay: integer('month_start_day').notNull().default(1),
	homeLabel: text('home_label'),
	homeLat: doublePrecision('home_lat'),
	homeLon: doublePrecision('home_lon'),
	hideAmounts: boolean('hide_amounts').notNull().default(false),
	floor: agorot('floor').notNull().default(0),
	emergencyMonths: integer('emergency_months').notNull().default(3),
	weeklyDigest: boolean('weekly_digest').notNull().default(true),
	/** The person agreed that their transactions go to Anthropic's API for the money manager. */
	aiEnabled: boolean('ai_enabled').notNull().default(false),
	aiReviewedAt: timestamptz('ai_reviewed_at'),
	/** SHA-256 of the token the iPhone automation sends. */
	intakeHash: text('intake_hash').unique(),
	demo: boolean('demo').notNull().default(false),
	termsAt: timestamptz('terms_at'),
	onboardedAt: timestamptz('onboarded_at'),
	createdAt: createdAt(),
})

export const invites = pgTable('invites', {
	id: id('invite'),
	tokenHash: text('token_hash').notNull().unique(),
	householdId: text('household_id').references(() => households.id, { onDelete: 'cascade' }),
	groupMemberId: text('group_member_id'),
	createdBy: text('created_by')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	expiresAt: timestamptz('expires_at').notNull(),
	usedAt: timestamptz('used_at'),
	createdAt: createdAt(),
})

/** A bank or card login. The details are sealed (core/crypto) with the row's id, never returned by any route. */
export const connections = pgTable(
	'connections',
	{
		id: id('connection'),
		userId: userId(),
		company: text('company').notNull(),
		sealed: text('sealed').notNull(),
		status: text('status').$type<ConnectionStatus>().notNull().default('queued'),
		error: text('error'),
		/** A one-time code the person typed, sealed, taken once by the running sync. */
		otpSealed: text('otp_sealed'),
		lastSyncAt: timestamptz('last_sync_at'),
		startedAt: timestamptz('started_at'),
		nextSyncAt: timestamptz('next_sync_at'),
		failures: integer('failures').notNull().default(0),
		createdAt: createdAt(),
	},
	t => [
		index('connections_user_idx').on(t.userId),
		check('connections_status_check', oneOf(t.status, CONNECTION_STATUSES)),
	],
)

export const bankAccounts = pgTable(
	'bank_accounts',
	{
		id: id('bankAccount'),
		userId: userId(),
		connectionId: text('connection_id').references(() => connections.id, { onDelete: 'cascade' }),
		kind: text('kind').$type<AccountKind>().notNull(),
		company: text('company'),
		name: text('name').notNull(),
		/** The last digits only. */
		number: text('number').notNull().default(''),
		/** SHA-256 of company and full number, to find the account again. */
		externalKey: text('external_key'),
		currency: text('currency').notNull().default('ILS'),
		balance: agorot('balance'),
		balanceAt: timestamptz('balance_at'),
		visibility: text('visibility').$type<Visibility>().notNull().default('private'),
		/** New purchases here are marked shared. */
		autoShare: boolean('auto_share').notNull().default(false),
		createdAt: createdAt(),
	},
	t => [
		index('bank_accounts_user_idx').on(t.userId),
		uniqueIndex('bank_accounts_external_idx').on(t.userId, t.externalKey),
		check('bank_accounts_kind_check', oneOf(t.kind, ACCOUNT_KINDS)),
		check('bank_accounts_visibility_check', oneOf(t.visibility, VISIBILITIES)),
	],
)

/** Values one row took from another when they were said to be one payment: what was there, and what was put. */
export interface Moved {
	at: string
	before: Record<string, unknown>
	after: Record<string, unknown>
}

/** A bank line the person said is another payment. A pending line comes back under a new id: then the facts tell. */
export interface RefusedLine {
	id: string
	on: string
	amount: number
	/** Its `merchantKey`. */
	name: string
}

export const transactions = pgTable(
	'transactions',
	{
		id: id('transaction'),
		userId: userId(),
		accountId: text('account_id')
			.notNull()
			.references(() => bankAccounts.id, { onDelete: 'cascade' }),
		externalKey: text('external_key').notNull(),
		bookedOn: day('booked_on').notNull(),
		chargedOn: day('charged_on').notNull(),
		/** Shekels, as everywhere. 0 while they are not known: an Apple Pay note in another currency. */
		amount: agorot('amount').notNull(),
		originalAmount: agorot('original_amount'),
		originalCurrency: text('original_currency'),
		description: text('description').notNull(),
		merchantKey: text('merchant_key').notNull(),
		memo: text('memo'),
		note: text('note'),
		pending: boolean('pending').notNull().default(false),
		installmentNumber: integer('installment_number'),
		installmentTotal: integer('installment_total'),
		category: text('category').$type<Category>().notNull(),
		categoryBy: text('category_by').$type<'auto' | 'rule' | 'user' | 'ai'>().notNull().default('auto'),
		kind: text('kind').$type<TxKind>().notNull(),
		kindBy: text('kind_by').$type<'auto' | 'user'>().notNull().default('auto'),
		incomeKind: text('income_kind').$type<IncomeKind>(),
		shared: boolean('shared').notNull().default(false),
		sharedBy: text('shared_by').$type<'auto' | 'user'>().notNull().default('auto'),
		/** Exact parts by user id, when a shared expense is not split by the household's rule. */
		parts: jsonb('parts').$type<Record<string, number>>(),
		source: text('source').$type<'bank' | 'manual' | 'apple_pay' | 'demo'>().notNull().default('bank'),
		/** The bank's line for this Apple Pay note, or for this typed payment once the person said so: kept, never counted. */
		matchedId: text('matched_id'),
		/** Bank lines the person said are other payments: not matched with these, and not asked about them again. */
		refused: jsonb('refused').$type<RefusedLine[]>().notNull().default([]),
		/** What the bank's line took from this row when it was attached, to give back. */
		moved: jsonb('moved').$type<Moved>(),
		refundExpected: agorot('refund_expected'),
		refundSince: day('refund_since'),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [
		uniqueIndex('transactions_external_idx').on(t.accountId, t.externalKey),
		index('transactions_user_day_idx').on(t.userId, t.bookedOn),
		index('transactions_user_merchant_idx').on(t.userId, t.merchantKey),
		check('transactions_kind_check', oneOf(t.kind, TX_KINDS)),
		check('transactions_income_check', oneOf(t.incomeKind, INCOME_KIND_KEYS)),
	],
)

/** What a person decided about a merchant or payer, applied to every later transaction. */
export const merchantRules = pgTable(
	'merchant_rules',
	{
		id: id('rule'),
		userId: userId(),
		merchantKey: text('merchant_key').notNull(),
		category: text('category').$type<Category>(),
		incomeKind: text('income_kind').$type<IncomeKind>(),
		shared: boolean('shared'),
		createdAt: createdAt(),
	},
	t => [uniqueIndex('merchant_rules_idx').on(t.userId, t.merchantKey)],
)

export const recurrings = pgTable(
	'recurrings',
	{
		id: id('recurring'),
		userId: userId(),
		key: text('key').notNull(),
		name: text('name').notNull(),
		merchantKey: text('merchant_key').notNull(),
		accountId: text('account_id').references(() => bankAccounts.id, { onDelete: 'cascade' }),
		accountKind: text('account_kind').$type<AccountKind>(),
		category: text('category').$type<Category>().notNull(),
		cadence: text('cadence').$type<Cadence>().notNull(),
		amount: agorot('amount').notNull(),
		minAmount: agorot('min_amount').notNull(),
		maxAmount: agorot('max_amount').notNull(),
		variable: boolean('variable').notNull().default(false),
		dayOfMonth: integer('day_of_month').notNull(),
		firstOn: day('first_on').notNull(),
		lastOn: day('last_on').notNull(),
		nextOn: day('next_on').notNull(),
		endsOn: day('ends_on'),
		seen: integer('seen').notNull(),
		confidence: doublePrecision('confidence').notNull(),
		incomeKind: text('income_kind').$type<IncomeKind>(),
		status: text('status').$type<RecurringStatus>().notNull().default('suggested'),
		/** The person answered: detection may update the numbers, never the status. */
		decided: boolean('decided').notNull().default(false),
		/** Typed in by hand: detection never touches it. */
		manual: boolean('manual').notNull().default(false),
		setAside: boolean('set_aside').notNull().default(false),
		shared: boolean('shared').notNull().default(false),
		/** Which of these the person set by hand, by column name. */
		chosen: jsonb('chosen').$type<string[]>().notNull().default([]),
		/** The bank's item for this typed one, once the person said they are the same: kept, never counted. */
		matchedId: text('matched_id'),
		/** Keys of the bank's items the person said are other payments: not asked about again. */
		refused: jsonb('refused').$type<string[]>().notNull().default([]),
		moved: jsonb('moved').$type<Moved>(),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	t => [
		uniqueIndex('recurrings_key_idx').on(t.userId, t.key),
		check('recurrings_cadence_check', oneOf(t.cadence, CADENCE_KEYS)),
		check('recurrings_status_check', oneOf(t.status, RECURRING_STATUSES)),
	],
)

export const budgets = pgTable(
	'budgets',
	{
		id: id('budget'),
		userId: userId(),
		category: text('category').$type<Category>().notNull(),
		amount: agorot('amount').notNull(),
		rollover: boolean('rollover').notNull().default(false),
		createdAt: createdAt(),
	},
	t => [uniqueIndex('budgets_idx').on(t.userId, t.category)],
)

export const goals = pgTable(
	'goals',
	{
		id: id('goal'),
		userId: userId(),
		householdId: text('household_id').references(() => households.id, { onDelete: 'set null' }),
		kind: text('kind').$type<'goal' | 'emergency'>().notNull().default('goal'),
		name: text('name').notNull(),
		icon: text('icon').notNull().default('star'),
		target: agorot('target').notNull(),
		monthly: agorot('monthly').notNull().default(0),
		dueOn: day('due_on'),
		createdAt: createdAt(),
	},
	t => [index('goals_user_idx').on(t.userId), index('goals_household_idx').on(t.householdId)],
)

export const goalDeposits = pgTable(
	'goal_deposits',
	{
		id: id('deposit'),
		goalId: text('goal_id')
			.notNull()
			.references(() => goals.id, { onDelete: 'cascade' }),
		userId: userId(),
		amount: agorot('amount').notNull(),
		on: day('on').notNull(),
		createdAt: createdAt(),
	},
	t => [index('goal_deposits_goal_idx').on(t.goalId)],
)

export const comments = pgTable(
	'comments',
	{
		id: id('comment'),
		transactionId: text('transaction_id')
			.notNull()
			.references(() => transactions.id, { onDelete: 'cascade' }),
		userId: userId(),
		text: text('text').notNull(),
		createdAt: createdAt(),
	},
	t => [index('comments_transaction_idx').on(t.transactionId)],
)

export const alerts = pgTable(
	'alerts',
	{
		id: id('alert'),
		userId: userId(),
		kind: text('kind').$type<AlertKind>().notNull(),
		key: text('key').notNull(),
		title: text('title').notNull(),
		body: text('body').notNull(),
		url: text('url').notNull().default('/alerts'),
		level: text('level').$type<'high' | 'low'>().notNull().default('low'),
		readAt: timestamptz('read_at'),
		/** The person answered what it asks. Read alone does not close a question. */
		handledAt: timestamptz('handled_at'),
		pushedAt: timestamptz('pushed_at'),
		createdAt: createdAt(),
	},
	t => [uniqueIndex('alerts_key_idx').on(t.userId, t.key), check('alerts_kind_check', oneOf(t.kind, ALERT_KINDS))],
)

/** Money that passed between two people of a household or a group to settle up. */
export const settlements = pgTable(
	'settlements',
	{
		id: id('settlement'),
		householdId: text('household_id').references(() => households.id, { onDelete: 'cascade' }),
		groupId: text('group_id').references(() => groups.id, { onDelete: 'cascade' }),
		/** User ids in a household, member ids in a group. */
		fromId: text('from_id').notNull(),
		toId: text('to_id').notNull(),
		amount: agorot('amount').notNull(),
		/** Set by the app when this person left the home: the money between the other two had passed through them. */
		throughId: text('through_id'),
		on: day('on').notNull(),
		createdAt: createdAt(),
	},
	t => [index('settlements_household_idx').on(t.householdId), index('settlements_group_idx').on(t.groupId)],
)

export const groups = pgTable('groups', {
	id: id('group'),
	name: text('name').notNull(),
	ownerId: text('owner_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' }),
	createdAt: createdAt(),
})

/** A person in a group; `user_id` once they joined with their own phone. */
export const groupMembers = pgTable(
	'group_members',
	{
		id: id('member'),
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
		name: text('name').notNull(),
	},
	t => [index('group_members_group_idx').on(t.groupId), index('group_members_user_idx').on(t.userId)],
)

export const groupExpenses = pgTable(
	'group_expenses',
	{
		id: id('expense'),
		groupId: text('group_id')
			.notNull()
			.references(() => groups.id, { onDelete: 'cascade' }),
		payerId: text('payer_id')
			.notNull()
			.references(() => groupMembers.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		amount: agorot('amount').notNull(),
		on: day('on').notNull(),
		parts: jsonb('parts').$type<Record<string, number>>().notNull(),
		items: jsonb('items').$type<{ name: string; price: number; who: string[] }[]>(),
		createdAt: createdAt(),
	},
	t => [index('group_expenses_group_idx').on(t.groupId)],
)

/** The shopping list: the household's when there is one, else the person's own. */
export const listItems = pgTable(
	'list_items',
	{
		id: id('listItem'),
		userId: userId(),
		householdId: text('household_id').references(() => households.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		barcode: text('barcode'),
		qty: integer('qty').notNull().default(1),
		done: boolean('done').notNull().default(false),
		createdAt: createdAt(),
	},
	t => [index('list_items_user_idx').on(t.userId), index('list_items_household_idx').on(t.householdId)],
)

export const aiMessages = pgTable(
	'ai_messages',
	{
		id: id('message'),
		userId: userId(),
		/** One conversation with the API: it only ever grows, and a new one starts after a pause. */
		threadId: text('thread_id').notNull(),
		role: text('role').$type<'user' | 'assistant'>().notNull(),
		/** The API's content blocks, unchanged: thinking blocks must go back exactly as they came. */
		content: jsonb('content').$type<unknown>().notNull(),
		/** What the screen shows; null for tool traffic. */
		text: text('text'),
		createdAt: timestamptz('created_at').notNull(),
	},
	t => [index('ai_messages_user_idx').on(t.userId, t.createdAt)],
)

/** Who looked at or changed what: the person, their partner, the money manager, an AI app, a sync. */
export const accessLog = pgTable(
	'access_log',
	{
		id: id('access'),
		userId: userId(),
		actor: text('actor').notNull(),
		action: text('action').notNull(),
		createdAt: createdAt(),
	},
	t => [index('access_log_user_idx').on(t.userId, t.createdAt)],
)

export const pushDevices = pgTable(
	'push_devices',
	{
		id: id('pushDevice'),
		userId: userId(),
		endpoint: text('endpoint').notNull().unique(),
		p256dh: text('p256dh').notNull(),
		auth: text('auth').notNull(),
		label: text('label'),
		failures: integer('failures').notNull().default(0),
		lastSentAt: timestamptz('last_sent_at'),
		createdAt: createdAt(),
	},
	t => [index('push_devices_user_idx').on(t.userId)],
)

export const superChains = pgTable('super_chains', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	storesAt: timestamptz('stores_at'),
	error: text('error'),
})

export const superStores = pgTable(
	'super_stores',
	{
		id: text('id').primaryKey(),
		chainId: text('chain_id')
			.notNull()
			.references(() => superChains.id, { onDelete: 'cascade' }),
		/** As the price files name it: `001-034`. */
		code: text('code').notNull(),
		name: text('name').notNull(),
		address: text('address').notNull().default(''),
		city: text('city').notNull().default(''),
		lat: doublePrecision('lat'),
		lon: doublePrecision('lon'),
		/** `street` when found by address, `city` when only the city's center is known. */
		precision: text('precision').$type<'street' | 'city'>(),
		pricesAt: timestamptz('prices_at'),
		error: text('error'),
	},
	t => [index('super_stores_chain_idx').on(t.chainId)],
)

export const superProducts = pgTable('super_products', {
	barcode: text('barcode').primaryKey(),
	name: text('name').notNull(),
	maker: text('maker').notNull().default(''),
	size: text('size').notNull().default(''),
	/** In how many branches it was seen: orders search results. */
	stores: integer('stores').notNull().default(1),
})

export const superPrices = pgTable(
	'super_prices',
	{
		storeId: text('store_id')
			.notNull()
			.references(() => superStores.id, { onDelete: 'cascade' }),
		barcode: text('barcode').notNull(),
		price: integer('price').notNull(),
	},
	t => [primaryKey({ columns: [t.storeId, t.barcode] }), index('super_prices_barcode_idx').on(t.barcode)],
)

export type Household = InferSelectModel<typeof households>
export type Profile = InferSelectModel<typeof profiles>
export type Connection = InferSelectModel<typeof connections>
export type BankAccount = InferSelectModel<typeof bankAccounts>
export type TransactionRow = InferSelectModel<typeof transactions>
export type RecurringRow = InferSelectModel<typeof recurrings>
export type Goal = InferSelectModel<typeof goals>
export type Alert = InferSelectModel<typeof alerts>
export type PushDevice = InferSelectModel<typeof pushDevices>
export type SuperStore = InferSelectModel<typeof superStores>

/**
 * How much of something was used in one window: codes sent to a number, tries at a bank login, AI tokens. In the
 * database, not in memory, so a restart or a second process does not hand out a fresh allowance. Phone numbers and
 * bank usernames go into the key hashed.
 */
export const usageCounters = pgTable(
	'usage_counters',
	{
		key: text('key').notNull(),
		windowStart: timestamptz('window_start').notNull(),
		used: bigint('used', { mode: 'number' }).notNull().default(0),
	},
	t => [primaryKey({ columns: [t.key, t.windowStart] }), index('usage_counters_window_idx').on(t.windowStart)],
)
