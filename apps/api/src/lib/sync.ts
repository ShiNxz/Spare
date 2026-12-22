/** Reads one bank or card login and saves what it found. Runs in the jobs process only. */
import { isDeepStrictEqual } from 'node:util'
import { COMPANIES, companyOf, scrape, type ScrapedAccount, type ScrapeResult } from 'banks'
import { addDays, daysBetween, israelDay, splitByWeights, toAgorot, today } from 'core'
import {
	and,
	asc,
	type BankAccount,
	bankAccounts,
	type Connection,
	connections,
	type Database,
	eq,
	type Executor,
	inArray,
	isNotNull,
	isNull,
	lt,
	lte,
	notInArray,
	or,
	sql,
	type TransactionRow,
	transactions,
} from 'db'
import type { Logger } from './logger'
import { addAlerts, closeSettled, nameMatcher, type RawTx, refreshPerson, saveTransactions } from './finance'
import { logAccess } from './log'
import { AAD, type Secrets, sha256 } from './secrets'
import { DAY, record, reserve } from './usage'

/** The first read goes back over a year, so yearly payments show at least once. */
const FIRST_DAYS = 395
const AGAIN_DAYS = 45

const dropPending = (db: Executor, accountId: string) =>
	db
		.delete(transactions)
		.where(
			and(
				eq(transactions.accountId, accountId),
				eq(transactions.pending, true),
				eq(transactions.source, 'bank'),
				sql`not exists (select 1 from comments where comments.transaction_id = transactions.id)`,
			),
		)
		.returning()

/**
 * The exact parts of a pending line go to the one that replaced it. Without them it would be divided again, among
 * whoever is in the home now, and someone who already paid their part would owe more. What came from a payment typed
 * by hand is left to that payment, which is matched to the new line again and can still take it back.
 */
const keepParts = async (db: Executor, account: BankAccount, dropped: readonly TransactionRow[]) => {
	const split = dropped.filter(row => row.shared && Object.keys(row.parts ?? {}).length)
	if (!split.length) return
	const notes = await db
		.select()
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, account.userId),
				inArray(
					transactions.matchedId,
					split.map(row => row.id),
				),
			),
		)
	const lent = new Map(notes.flatMap(n => (n.moved?.after.shared === true ? [[n.matchedId, n.moved.after]] : [])))
	// Written by this same database transaction, so by this read.
	const fresh = await db
		.select()
		.from(transactions)
		.where(and(eq(transactions.accountId, account.id), eq(transactions.createdAt, sql`now()`)))
	const similar = nameMatcher()
	const far = (a: TransactionRow, b: TransactionRow) => Math.abs(daysBetween(a.bookedOn, b.bookedOn))
	const pairs = split
		.flatMap(old =>
			fresh
				.filter(
					line =>
						line.externalKey === old.externalKey ||
						(line.amount * old.amount > 0 &&
							Math.abs(line.amount - old.amount) <= Math.abs(old.amount) * 0.3 &&
							far(line, old) <= 3 &&
							similar(line.merchantKey, old.merchantKey)),
				)
				.map(line => ({
					old,
					line,
					rank: line.externalKey === old.externalKey ? 0 : (line.amount === old.amount ? 1 : 10) + far(line, old),
				})),
		)
		.sort((a, b) => a.rank - b.rank)
	const used = new Set<string>()
	for (const { old, line } of pairs) {
		if (used.has(old.id) || used.has(line.id)) continue
		used.add(old.id).add(line.id)
		const from = lent.get(old.id)
		if (from && isDeepStrictEqual(from.parts, old.parts)) continue
		const ids = Object.keys(old.parts ?? {})
		const scaled = splitByWeights(
			-line.amount,
			ids.map(id => Math.abs(old.parts?.[id] ?? 0)),
		)
		await db
			.update(transactions)
			.set({
				shared: true,
				sharedBy: from ? 'auto' : old.sharedBy,
				parts: line.amount === old.amount ? old.parts : Object.fromEntries(ids.map((id, i) => [id, scaled[i] ?? 0])),
			})
			.where(eq(transactions.id, line.id))
	}
}

export const rawTxs = (account: ScrapedAccount): RawTx[] => {
	const seen = new Map<string, number>()
	return account.txns
		.filter(tx => Number.isFinite(tx.chargedAmount) && tx.chargedAmount !== 0)
		.map(tx => {
			const bookedOn = israelDay(new Date(tx.date))
			const chargedOn = tx.processedDate ? israelDay(new Date(tx.processedDate)) : bookedOn
			// Two equal coffees on one day have the same facts: a counter tells them apart, the same way every read.
			const facts = [
				tx.identifier ?? '',
				bookedOn,
				toAgorot(tx.originalAmount ?? tx.chargedAmount),
				tx.originalCurrency,
				tx.description.trim(),
				tx.installments?.number ?? '',
			].join('|')
			const nth = seen.get(facts) ?? 0
			seen.set(facts, nth + 1)
			return {
				externalKey: sha256(`${facts}|${nth}`).slice(0, 40),
				bookedOn,
				chargedOn,
				amount: toAgorot(tx.chargedAmount),
				description: tx.description.trim() || 'ללא תיאור',
				memo: tx.memo?.trim() || null,
				pending: tx.status === 'pending',
				originalAmount:
					tx.originalCurrency && !['ILS', '₪', 'NIS'].includes(tx.originalCurrency)
						? toAgorot(tx.originalAmount)
						: null,
				originalCurrency:
					tx.originalCurrency && !['ILS', '₪', 'NIS'].includes(tx.originalCurrency) ? tx.originalCurrency : null,
				installmentNumber: tx.installments?.number ?? null,
				installmentTotal: tx.installments?.total ?? null,
				source: 'bank' as const,
			}
		})
}

/** A pending line is replaced by the final one under other facts: each read drops the old pending lines first. */
export const saveScrape = async (db: Database, connection: Connection, result: ScrapeResult): Promise<number> => {
	const company = companyOf(connection.company)
	let added = 0
	for (const found of result.accounts) {
		const externalKey = sha256(`${connection.company}:${found.accountNumber}`)
		const kind = found.savingsAccount ? 'savings' : (company?.kind ?? 'bank')
		const number = found.accountNumber.replace(/\D/g, '').slice(-4)
		const balance = found.balance === undefined || kind === 'card' ? null : toAgorot(found.balance)
		const [account] = await db
			.insert(bankAccounts)
			.values({
				userId: connection.userId,
				connectionId: connection.id,
				kind,
				company: connection.company,
				name: company?.name ?? connection.company,
				number,
				externalKey,
				currency: found.currency === 'USD' || found.currency === 'EUR' ? found.currency : 'ILS',
				balance,
				balanceAt: balance === null ? null : new Date(),
			})
			.onConflictDoUpdate({
				target: [bankAccounts.userId, bankAccounts.externalKey],
				set: { connectionId: connection.id, ...(balance === null ? {} : { balance, balanceAt: new Date() }) },
			})
			.returning()
		if (!account) continue
		await db.transaction(async tx => {
			const dropped = await dropPending(tx, account.id)
			added += await saveTransactions(tx, account, rawTxs(found))
			await keepParts(tx, account, dropped)
		})
	}
	return added
}

const ERRORS: Record<string, { status: Connection['status']; error: string }> = {
	INVALID_PASSWORD: { status: 'bad_credentials', error: 'הבנק לא קיבל את פרטי הכניסה' },
	ACCOUNT_BLOCKED: { status: 'bad_credentials', error: 'הבנק חסם את הכניסה. צריך לשחרר אותה באתר הבנק' },
	CHANGE_PASSWORD: { status: 'change_password', error: 'הבנק מבקש להחליף סיסמה באתר שלו' },
	NO_CODE: { status: 'needs_otp', error: 'לא הוקלד קוד בזמן, והקריאה נעצרה' },
	BAD_CODE: { status: 'needs_otp', error: 'הקוד לא התקבל, צריך קוד חדש' },
	TIMEOUT: { status: 'error', error: 'האתר של הבנק לא ענה בזמן' },
}

const REFUSED = 'הכניסה לא הושלמה. כדאי לבדוק את פרטי הכניסה לפני ניסיון נוסף'
/** The day's logins are used up. The screens say when it opens again, so the text has no day in it. */
export const TOO_MANY = 'היו יותר מדי ניסיונות כניסה ביום אחד, והקריאה נעצרה'

const CUT = 'הקריאה נעצרה באמצע. כדי להמשיך צריך קוד חדש'

/**
 * Kept inside the seal beside the details once the bank accepted them, so new details always start without it.
 * `doubt`: a later login failed and the bank did not say why.
 */
const PROVEN = '_proven'
type Proof = 'yes' | 'doubt' | undefined
/** How long a sync waits for the one-time code to be typed. */
const CODE_WAIT_MS = 150_000

/** One spelling per login, so `0123`, `123` and `123 ` count as the same one. */
const loginOf = (company: string, credentials: Record<string, string>) => {
	const key = companyOf(company)?.fields[0]?.key ?? ''
	return (credentials[key] ?? '')
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '')
		.replace(/^0+(?=\d)/, '')
}

/**
 * Takes one login attempt from the day's allowance, or says no. Anyone can type someone else's user name or phone
 * here, and a few wrong tries lock that login at its bank. The counters outlive the connection, so deleting it or
 * typing new details changes nothing. Details the bank already accepted are not limited: otherwise a stranger could
 * use up the owner's tries and stop their syncs. In doubt, only the owner's own tries count, for the same reason.
 */
const takeAttempt = async (
	{ db, secrets }: { db: Database; secrets: Secrets },
	connection: Connection,
	credentials: Record<string, string>,
	options: { proof: Proof; sendsCode: boolean },
) => {
	const { company, userId } = connection
	const now = Date.now()
	const limits: { key: string; max: number; refund: boolean }[] = []
	// The bank sends the code before it checks anything, so every start counts.
	if (options.sendsCode)
		limits.push({ key: `bank:sms:${secrets.tag(`phone/${credentials.phoneNumber}`)}`, max: 3, refund: false })
	if (options.proof !== 'yes')
		limits.push(
			{ key: `bank:starts:${userId}`, max: 30, refund: false },
			{ key: `bank:user:${userId}:${company}`, max: 3, refund: true },
		)
	if (!options.proof)
		limits.push({
			key: `bank:login:${secrets.tag(`${company}/${loginOf(company, credentials)}`)}`,
			max: 3,
			refund: true,
		})
	const giveBack = async (list: typeof limits) => {
		for (const { key } of list) await record(db, key, DAY, -1, now)
	}
	for (const [i, { key, max }] of limits.entries())
		if (!(await reserve(db, key, { windowMs: DAY, max }, 1, now))) {
			await giveBack(limits.slice(0, i))
			return null
		}
	/** The details never reached the bank, or were right. */
	return { refund: () => giveBack(limits.filter(l => l.refund)) }
}

export interface SyncDeps {
	db: Database
	secrets: Secrets
	logger: Logger
	scrape?: typeof scrape
	codeWaitMs?: number
}

const openDetails = async (secrets: Secrets, { id, company, sealed }: Connection) => {
	const { [PROVEN]: mark, ...credentials } = JSON.parse(await secrets.open(sealed, AAD.connection(id))) as Record<
		string,
		string
	>
	return {
		credentials,
		proof: (mark === undefined ? undefined : mark === 'doubt' ? 'doubt' : 'yes') as Proof,
		/** This login makes the bank send a code to a phone, so it starts only when the person asks for it. */
		sendsCode: companyOf(company)?.otp === true && !credentials.otpLongTermToken,
	}
}

/**
 * Tells the person that a connection waits for them: nothing more happens there by itself. The same stop again on one
 * day is one alert; another reason, or a stop after a read that worked, is a new one.
 */
const needsPerson = (db: Database, connection: Connection, reason: string, body: string) =>
	addAlerts(db, connection.userId, [
		{
			kind: 'connection',
			key: `con:${connection.id}:${today()}:${reason}:${connection.lastSyncAt?.getTime() ?? 0}`,
			level: 'high',
			url: '/settings/accounts',
			title: `החיבור ל${companyOf(connection.company)?.name ?? 'בנק'} דורש טיפול`,
			body,
		},
	])

export const runSync = async (deps: SyncDeps, connection: Connection): Promise<void> => {
	const { db, secrets, logger } = deps
	const company = companyOf(connection.company)
	const failures = connection.failures + 1
	let sealed = connection.sealed
	/** False, and nothing written, once the connection was removed or its details replaced: this run is about old ones. */
	const set = async (values: Partial<typeof connections.$inferInsert>) => {
		const rows = await db
			.update(connections)
			.set(values)
			.where(and(eq(connections.id, connection.id), eq(connections.sealed, sealed)))
			.returning({ id: connections.id })
		if (rows.length && values.sealed) sealed = values.sealed
		return rows.length > 0
	}
	let login: NonNullable<ScrapeResult['login']> = 'unsent'
	let needsCode = company?.otp === true
	/** The one place that decides about another try, for an answer from the bank and for a crash of our own alike. */
	const failed = async (type?: string) => {
		const known = ERRORS[type ?? '']
		const status = known?.status ?? 'error'
		const refused = status === 'error' && login === 'refused'
		const error = refused ? REFUSED : (known?.error ?? 'הקריאה מהבנק נכשלה')
		// Details the bank may have refused are never sent again on their own: a few wrong tries lock the account there.
		// Neither is a login that makes the bank send a code to a phone.
		const retry = status === 'error' && !refused && !needsCode && failures < 6
		const written = await set({
			status,
			error,
			failures,
			otpSealed: null,
			nextSyncAt: retry ? new Date(Date.now() + Math.min(12, 2 ** failures) * 3_600_000) : null,
		})
		if (written && (!retry || failures === 3))
			await needsPerson(
				db,
				connection,
				refused ? 'REFUSED' : known ? (type ?? '') : 'FAILED',
				refused || known ? error : 'הסנכרון נכשל כמה פעמים ברצף',
			)
	}
	let type: string | undefined
	try {
		if (!(await set({ status: 'syncing', startedAt: new Date(), error: null, otpSealed: null }))) return
		const { credentials, proof, sendsCode } = await openDetails(secrets, connection)
		needsCode = sendsCode
		const attempt = await takeAttempt(deps, connection, credentials, { proof, sendsCode })
		if (!attempt) {
			logger.warn('sync refused: too many logins today', { connectionId: connection.id, company: connection.company })
			if (await set({ status: 'error', error: TOO_MANY, nextSyncAt: null }))
				await needsPerson(db, connection, 'TOO_MANY', TOO_MANY)
			return
		}
		let noCode = false
		let codeTyped = false
		const result = await (deps.scrape ?? scrape)({
			company: connection.company,
			credentials,
			from: addDays(today(), -(connection.lastSyncAt ? AGAIN_DAYS : FIRST_DAYS)),
			onOtp: async () => {
				if (!(await set({ status: 'needs_otp' }))) throw new Error('connection changed')
				for (const until = Date.now() + (deps.codeWaitMs ?? CODE_WAIT_MS); Date.now() < until; ) {
					await Bun.sleep(Math.min(2_000, until - Date.now()))
					const [row] = await db.select().from(connections).where(eq(connections.id, connection.id))
					if (row?.sealed !== sealed) throw new Error('connection changed')
					if (row.otpSealed) {
						await set({ status: 'syncing', otpSealed: null })
						codeTyped = true
						return secrets.open(row.otpSealed, AAD.connection(connection.id))
					}
				}
				noCode = true
				throw new Error('no code was typed in time')
			},
		})
		// The code comes before the password, so without one the bank never saw the details.
		login = result.success ? 'accepted' : noCode ? 'unsent' : (result.login ?? 'refused')
		// Stopped after the code was typed and before the details went out: it was the code, and it cannot be used again.
		type = noCode ? 'NO_CODE' : codeTyped && login === 'unsent' ? 'BAD_CODE' : result.errorType
		if (login !== 'refused') await attempt.refund()
		// What was learned about the details is kept with them. Only a clear refusal takes the proof away.
		const token = result.otpLongTermToken || credentials.otpLongTermToken
		const clear = (ERRORS[type ?? '']?.status ?? 'error') !== 'error'
		const nowProof: Proof =
			login === 'accepted' ? 'yes' : login === 'unsent' ? proof : proof && !clear ? 'doubt' : undefined
		const next =
			nowProof !== proof || token !== credentials.otpLongTermToken
				? await secrets.seal(
						JSON.stringify({
							...credentials,
							...(token ? { otpLongTermToken: token } : {}),
							...(nowProof ? { [PROVEN]: nowProof } : {}),
						}),
						AAD.connection(connection.id),
					)
				: sealed
		if (!(await set({ sealed: next }))) return
		needsCode = company?.otp === true && !token
		if (!result.success) {
			logger.warn('sync failed', {
				connectionId: connection.id,
				company: connection.company,
				type,
				login,
			})
			return await failed(type)
		}
		const added = await saveScrape(db, connection, result)
		await refreshPerson(db, connection.userId)
		await logAccess(db, connection.userId, 'sync', `${company?.name ?? connection.company}: ${added} תנועות חדשות`)
		// Last, so whoever sees it done also sees the automatic payments found in it.
		const done = await set({
			status: 'ok',
			lastSyncAt: new Date(),
			failures: 0,
			// Twice a day, spread out: banks see a normal person, not a clock. Never when it would send a code by itself.
			nextSyncAt: needsCode ? null : new Date(Date.now() + (10 + Math.random() * 4) * 3_600_000),
		})
		// The refresh above ran before this read counted, so what asked for care here is closed now.
		if (done) await closeSettled(db, connection.userId)
	} catch (error) {
		logger.error('sync crashed', { connectionId: connection.id, error })
		await failed(type)
	}
}

/**
 * A sync cut by a restart is put back in line, unless that would send another code to a phone: then the person is
 * asked to start it.
 */
export const resumeCut = async ({ db, secrets }: SyncDeps) => {
	const cut = await db
		.select()
		.from(connections)
		.where(
			and(
				inArray(connections.status, ['syncing', 'needs_otp']),
				isNotNull(connections.startedAt),
				lt(connections.startedAt, new Date(Date.now() - 15 * 60_000)),
				isNull(connections.error),
			),
		)
	for (const row of cut) {
		const asks = await openDetails(secrets, row).then(
			d => d.sendsCode,
			() => false,
		)
		const written = await db
			.update(connections)
			.set({
				otpSealed: null,
				...(asks ? { status: 'needs_otp', error: CUT, nextSyncAt: null } : { status: 'queued' }),
			})
			.where(and(eq(connections.id, row.id), eq(connections.sealed, row.sealed), eq(connections.status, row.status)))
			.returning({ id: connections.id })
		if (asks && written.length) await needsPerson(db, row, 'CUT', CUT)
	}
}

/** Banks that may stop to wait for a typed code have a slot of their own, so the wait never holds the others. */
export type SyncSlot = 'banks' | 'codes'
const CODE_COMPANIES = COMPANIES.filter(c => c.otp).map(c => c.id)

/** When a person was last served. Not on the connection: removing it and adding a new one would be a new first turn. */
const turnKey = (userId: string) => `bank:turn:${userId}`

/**
 * The next connection to read. People take turns: whoever was served longest ago goes first, however many connections
 * they have in line, and only then what that person asked for before what is scheduled.
 */
export const nextConnection = async (db: Database, slot: SyncSlot): Promise<Connection | undefined> => {
	const [next] = await db
		.select()
		.from(connections)
		.where(
			and(
				slot === 'codes'
					? inArray(connections.company, CODE_COMPANIES)
					: notInArray(connections.company, CODE_COMPANIES),
				or(
					eq(connections.status, 'queued'),
					and(inArray(connections.status, ['ok', 'error']), lte(connections.nextSyncAt, new Date())),
				),
			),
		)
		.orderBy(
			sql`(select max(u.window_start) from usage_counters u where u.key = ${turnKey('')} || ${connections.userId}) asc nulls first`,
			sql`${connections.status} = 'queued' desc`,
			asc(connections.nextSyncAt),
			asc(connections.createdAt),
		)
		.limit(1)
	return next
}

export const syncNext = async (deps: SyncDeps, slot: SyncSlot): Promise<void> => {
	const next = await nextConnection(deps.db, slot)
	if (!next) return
	await record(deps.db, turnKey(next.userId), 1, 1)
	await runSync(deps, next)
}

/**
 * After SEAL_KEYS was rotated: moves the saved logins to the newest key, so the old one can be removed. A connection
 * being read right now is left for the next round, and details typed meanwhile are never overwritten.
 */
export const resealConnections = async ({ db, secrets, logger }: SyncDeps) => {
	const rows = await db.select({ id: connections.id, sealed: connections.sealed }).from(connections)
	const done = { moved: 0, left: 0, unreadable: 0 }
	for (const row of rows) {
		try {
			const sealed = await secrets.reseal(row.sealed, AAD.connection(row.id))
			if (!sealed) continue
			const moved = await db
				.update(connections)
				.set({ sealed })
				.where(
					and(
						eq(connections.id, row.id),
						eq(connections.sealed, row.sealed),
						notInArray(connections.status, ['syncing', 'needs_otp']),
					),
				)
				.returning({ id: connections.id })
			if (moved.length) done.moved++
			else done.left++
		} catch {
			done.unreadable++
		}
	}
	logger.info('bank logins on an old seal key', done)
	return done
}
