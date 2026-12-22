/** Households and groups: who shares what, who owes whom. */
import {
	AppError,
	addDays,
	balances,
	type Cycle,
	homeParts,
	inCycle,
	israelDay,
	netSpend,
	settle,
	sumOf,
	today,
	type Transfer,
} from 'core'
import {
	and,
	type BankAccount,
	bankAccounts,
	type Database,
	desc,
	eq,
	type Executor,
	goals,
	groupExpenses,
	groupMembers,
	groups,
	householdMembers,
	households,
	inArray,
	invites,
	isNotNull,
	isNull,
	listItems,
	merchantRules,
	ne,
	or,
	recurrings,
	settlements,
	sql,
	transactions,
	type TransactionRow,
	users,
} from 'db'
import { addAlerts, householdOf, overviewOf, toTx } from './finance'
import { logAccess } from './log'
import { sha256 } from './secrets'

export const membersOf = async (db: Executor, householdId: string) =>
	db
		.select({
			id: users.id,
			name: users.name,
			weight: householdMembers.weight,
			incomeOk: householdMembers.incomeOk,
			joinedAt: householdMembers.joinedAt,
		})
		.from(householdMembers)
		.innerJoin(users, eq(users.id, householdMembers.userId))
		.where(eq(householdMembers.householdId, householdId))
		.orderBy(householdMembers.joinedAt)

type Member = Awaited<ReturnType<typeof membersOf>>[number]

type Settlement = typeof settlements.$inferSelect

type Home = NonNullable<Awaited<ReturnType<typeof householdOf>>>

type Purchase = Pick<typeof transactions.$inferSelect, 'userId' | 'amount' | 'parts' | 'bookedOn' | 'createdAt'>

/** Members who were here before and came back start from a clean page; the first time there is a month of grace. */
const presence = (household: Home, members: readonly Member[]) => {
	const starts = members.map(m => {
		const day = israelDay(m.joinedAt)
		const back = household.former.includes(m.id)
		return { id: m.id, from: back ? day : addDays(day, -31), after: back ? m.joinedAt : null }
	})
	/**
	 * Whose parts of a purchase count: the members who have been here without a break since, or joined for the first
	 * time up to a month later. Nobody when the one who paid was not: a purchase from before joining is not a debt.
	 */
	return (row: Pick<Purchase, 'userId' | 'bookedOn' | 'createdAt'>): string[] => {
		const ids = starts.filter(m => m.from <= row.bookedOn && (!m.after || m.after <= row.createdAt)).map(m => m.id)
		return ids.includes(row.userId) ? ids : []
	}
}

/** What counts between the members of a home: one place, so the balance and its preview cannot differ. */
export const countedIn = (household: Home, members: readonly Member[], paid: readonly Settlement[]) => {
	const joined = new Map(members.map(m => [m.id, m.joinedAt]))
	return {
		sharers: presence(household, members),
		/** Settlements between two members, both here since. One from before a return paid for what no longer counts. */
		settled: paid.filter(p =>
			[p.fromId, p.toId].every(id => p.createdAt >= (joined.get(id) ?? new Date(Number.POSITIVE_INFINITY))),
		),
	}
}

/** Whose parts of this transaction count in its owner's home. Null without a home. */
export const amongIn = async (
	db: Executor,
	row: Pick<Purchase, 'userId' | 'bookedOn' | 'createdAt'>,
): Promise<string[] | null> => {
	const household = await householdOf(db, row.userId)
	return household && presence(household, await membersOf(db, household.id))(row)
}

/**
 * Who a purchase is between and its exact parts, as this person may see them. The parts written when someone left a
 * home that splits by income tell what the others earn, and whoever came later is not named in them: they have no
 * share in it, and see that and no more.
 */
export const splitFor = (viewerId: string, payerId: string, among: string[], parts: Purchase['parts']) =>
	viewerId === payerId || !Object.keys(parts ?? {}).length
		? { among, parts }
		: among.includes(viewerId) && viewerId in (parts ?? {})
			? { among, parts }
			: { among: among.filter(id => id !== viewerId), parts: null }

/** Whose agreement a split by income still waits for. One person's share gives away what the other earns. */
export const incomeWaiting = (splitMode: string, members: readonly Member[]) =>
	splitMode === 'income' ? members.filter(m => !m.incomeOk).map(m => ({ id: m.id, name: m.name })) : []

/** Everyone this person may see shared things of, themselves included. */
export const circleOf = async (
	db: Executor,
	userId: string,
): Promise<{ householdId: string | null; ids: string[] }> => {
	const household = await householdOf(db, userId)
	if (!household) return { householdId: null, ids: [userId] }
	return { householdId: household.id, ids: (await membersOf(db, household.id)).map(m => m.id) }
}

/** A transaction this person may open: their own, one marked shared, or any in an account opened to the household. */
export const visibleTransaction = async (
	db: Executor,
	userId: string,
	id: string,
): Promise<{ tx: TransactionRow; account: BankAccount }> => {
	const circle = await circleOf(db, userId)
	const [row] = await db
		.select({ tx: transactions, account: bankAccounts })
		.from(transactions)
		.innerJoin(bankAccounts, eq(bankAccounts.id, transactions.accountId))
		.where(and(eq(transactions.id, id), inArray(transactions.userId, circle.ids)))
	// To the others an attached note is the bank's line it stands behind, as far as that one is open to them.
	if (row?.tx.matchedId && row.tx.userId !== userId) return visibleTransaction(db, userId, row.tx.matchedId)
	if (!row || (row.tx.userId !== userId && !row.tx.shared && row.account.visibility !== 'shared'))
		throw new AppError('NOT_FOUND')
	return row
}

/** Everything shared in a home, how it is split now, and what each purchase that counts is to each member. */
const ledgerOf = async (db: Executor, household: Home, members: readonly Member[]) => {
	const ids = members.map(m => m.id)
	let weights = members.map(m => ({ id: m.id, weight: household.splitMode === 'custom' ? m.weight : 1 }))
	if (household.splitMode === 'income' && members.every(m => m.incomeOk)) {
		const incomes: number[] = []
		for (const id of ids) incomes.push((await overviewOf(db, id)).income.typical)
		if (incomes.every(income => income > 0)) weights = ids.map((id, i) => ({ id, weight: incomes[i] as number }))
	}
	const rows = await db
		.select()
		.from(transactions)
		.where(
			and(
				inArray(transactions.userId, ids),
				eq(transactions.shared, true),
				isNull(transactions.matchedId),
				// A foreign note shows up here once its shekels are known.
				ne(transactions.amount, 0),
				inArray(transactions.kind, ['expense', 'refund']),
			),
		)
		.orderBy(desc(transactions.bookedOn))
	const paid = await db
		.select()
		.from(settlements)
		.where(eq(settlements.householdId, household.id))
		.orderBy(desc(settlements.on), desc(settlements.createdAt))
	const { sharers, settled } = countedIn(household, members, paid)
	// Sharing starts when the household does: earlier purchases are not a debt.
	const from = addDays(household.createdAt.toISOString().slice(0, 10), -31)
	const counted = rows
		.filter(row => row.bookedOn >= from && row.bookedOn <= today())
		.flatMap(row => {
			const among = sharers(row)
			if (!among.length) return []
			const parts = homeParts({ payer: row.userId, amount: -row.amount, parts: row.parts, among }, weights)
			return [{ row, parts }]
		})
	return { weights, rows, paid, sharers, settled, counted }
}

export const householdView = async (db: Database, userId: string, cycle: Cycle) => {
	const household = await householdOf(db, userId)
	if (!household) return null
	const members = await membersOf(db, household.id)
	const ids = members.map(m => m.id)
	const waiting = incomeWaiting(household.splitMode, members)
	const { weights, rows, paid, sharers, settled, counted } = await ledgerOf(db, household, members)
	const total = sumOf(weights.map(w => w.weight))
	const accounts = new Map(
		(await db.select().from(bankAccounts).where(inArray(bankAccounts.userId, ids))).map(a => [a.id, a]),
	)
	const net = balances(
		weights,
		counted.map(({ row, parts }) => ({ payer: row.userId, amount: -row.amount, parts })),
		settled.map((p): Transfer => ({ from: p.fromId, to: p.toId, amount: p.amount })),
	)
	const counts = new Set(settled.map(p => p.id))
	const here = rows.filter(row => inCycle(row.bookedOn, cycle))
	const bills = await db
		.select()
		.from(recurrings)
		.where(
			and(
				inArray(recurrings.userId, ids),
				eq(recurrings.shared, true),
				isNull(recurrings.matchedId),
				inArray(recurrings.status, ['confirmed', 'suggested']),
			),
		)
		.orderBy(recurrings.nextOn)
	const open = [...accounts.values()].filter(a => a.userId !== userId && a.visibility !== 'private')
	const name = members.find(m => m.id === userId)?.name ?? ''
	for (const member of members)
		if (member.id !== userId && (here.some(r => r.userId === member.id) || open.some(a => a.userId === member.id)))
			await logAccess(db, member.id, name, 'צפייה במה ששיתפת עם הבית', 720)
	return {
		id: household.id,
		name: household.name,
		splitMode: household.splitMode,
		/** Not empty: the home chose to split by income, and splits equally until these members agree. */
		incomeWaiting: waiting,
		mine: household.ownerId === userId,
		home:
			household.homeLat === null
				? null
				: { label: household.homeLabel, lat: household.homeLat, lon: household.homeLon },
		members: members.map((m, i) => ({
			id: m.id,
			name: m.name,
			me: m.id === userId,
			weight: m.weight,
			/** Agreed to a split by income. */
			incomeOk: m.incomeOk,
			/** Shares only: a partner's income itself is never shown. */
			percent: Math.round(((weights[i]?.weight ?? 0) / (total || 1)) * 100),
			paid: -netSpend(here.filter(r => r.userId === m.id).map(r => toTx(r, accounts))),
			net: net[m.id] ?? 0,
		})),
		spent: -netSpend(here.map(r => toTx(r, accounts))),
		transfers: settle(net),
		recent: here.slice(0, 60).map(r => ({
			id: r.id,
			userId: r.userId,
			name: r.description,
			amount: r.amount,
			on: r.bookedOn,
			category: r.category,
			parts: splitFor(userId, r.userId, sharers(r), r.parts).parts,
		})),
		bills: bills.map(b => ({
			id: b.id,
			userId: b.userId,
			name: b.name,
			amount: b.amount,
			nextOn: b.nextOn,
			cadence: b.cadence,
			category: b.category,
			variable: b.variable,
		})),
		accounts: open.map(a => ({
			id: a.id,
			userId: a.userId,
			name: a.name,
			number: a.number,
			kind: a.kind,
			balance: a.balance,
			visibility: a.visibility,
		})),
		settlements: paid.slice(0, 20).map(p => ({
			id: p.id,
			fromId: p.fromId,
			toId: p.toId,
			amount: p.amount,
			on: p.on,
			/** False once one of the two left, also after they came back. */
			counts: counts.has(p.id),
			/** Not typed in by anyone: this money had passed through someone who left. */
			through: p.throughId !== null,
		})),
	}
}

export const newInvite = async (
	db: Executor,
	createdBy: string,
	target: { householdId?: string; groupMemberId?: string },
): Promise<string> => {
	const token = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url')
	await db
		.insert(invites)
		.values({ tokenHash: sha256(token), createdBy, ...target, expiresAt: new Date(Date.now() + 7 * 86_400_000) })
	return token
}

const openInvite = async (db: Executor, token: string) => {
	const [invite] = await db
		.select()
		.from(invites)
		.where(and(eq(invites.tokenHash, sha256(token)), isNull(invites.usedAt)))
	if (!invite || invite.expiresAt < new Date()) throw new AppError('INVITE_INVALID')
	// An invitation is worth what its maker can still open: someone who left lets nobody in.
	if (invite.householdId) {
		if ((await householdOf(db, invite.createdBy))?.id !== invite.householdId) throw new AppError('INVITE_INVALID')
	} else {
		const [place] = await db
			.select({ groupId: groupMembers.groupId })
			.from(groupMembers)
			.where(eq(groupMembers.id, invite.groupMemberId ?? ''))
		if (!place) throw new AppError('INVITE_INVALID')
		await groupFor(db, invite.createdBy, place.groupId).catch(() => {
			throw new AppError('INVITE_INVALID')
		})
	}
	return invite
}

export const readInvite = async (db: Executor, token: string) => {
	const invite = await openInvite(db, token)
	const [from] = await db.select({ name: users.name }).from(users).where(eq(users.id, invite.createdBy))
	if (invite.householdId) {
		const [household] = await db
			.select({ name: households.name })
			.from(households)
			.where(eq(households.id, invite.householdId))
		return { kind: 'household' as const, from: from?.name ?? '', name: household?.name ?? '' }
	}
	const [member] = await db
		.select({ group: groups.name })
		.from(groupMembers)
		.innerJoin(groups, eq(groups.id, groupMembers.groupId))
		.where(eq(groupMembers.id, invite.groupMemberId ?? ''))
	return { kind: 'group' as const, from: from?.name ?? '', name: member?.group ?? '' }
}

export const acceptInvite = async (db: Database, userId: string, token: string) =>
	db.transaction(async tx => {
		const invite = await openInvite(tx, token)
		if (invite.createdBy === userId) throw new AppError('INVALID', 'You made this invitation')
		// One coming or going at a time, or the parts written for a leaver would miss whoever is coming.
		if (invite.householdId) await lockHome(tx, invite.householdId)
		const used = await tx
			.update(invites)
			.set({ usedAt: new Date() })
			.where(and(eq(invites.id, invite.id), isNull(invites.usedAt)))
			.returning({ id: invites.id })
		if (!used.length) throw new AppError('INVITE_INVALID')
		if (invite.householdId) {
			const [current] = await tx.select().from(householdMembers).where(eq(householdMembers.userId, userId))
			if (current) throw new AppError('ALREADY_IN_HOUSEHOLD')
			// What was marked shared before is not opened to these people without being asked.
			await stopSharing(tx, userId)
			// Whoever agreed to show their share of the incomes agreed to the people who were here then.
			await tx
				.update(householdMembers)
				.set({ incomeOk: false })
				.where(eq(householdMembers.householdId, invite.householdId))
			const [home] = await tx.select().from(households).where(eq(households.id, invite.householdId))
			await tx.insert(householdMembers).values({ userId, householdId: invite.householdId })
			const members = await membersOf(tx, invite.householdId)
			const name = members.find(m => m.id === userId)?.name || 'מישהו'
			for (const member of members.filter(m => m.id !== userId))
				await addAlerts(tx, member.id, [
					{
						kind: 'household',
						key: `joined:${invite.id}`,
						level: 'high',
						url: '/house',
						title: `הצטרפות לבית: ${name}`,
						body: `מעכשיו כל מה ששיתפת עם הבית פתוח גם שם. לא ציפית לזה? אפשר לבדוק מי בבית.${
							home?.splitMode === 'income' ? ' חלוקה לפי הכנסה צריכה אישור מחדש מכולם, ועד אז החלוקה שווה.' : ''
						}`,
					},
				])
			return { url: '/house' }
		}
		// One person, one place in the group.
		const [place] = await tx
			.select()
			.from(groupMembers)
			.where(eq(groupMembers.id, invite.groupMemberId ?? ''))
		if (!place) throw new AppError('INVITE_INVALID')
		const [already] = await tx
			.select({ id: groupMembers.id })
			.from(groupMembers)
			.where(and(eq(groupMembers.groupId, place.groupId), eq(groupMembers.userId, userId)))
		if (already) throw new AppError('CONFLICT', 'Already in this group')
		const [member] = await tx
			.update(groupMembers)
			.set({ userId })
			.where(and(eq(groupMembers.id, invite.groupMemberId ?? ''), isNull(groupMembers.userId)))
			.returning()
		if (!member) throw new AppError('INVITE_INVALID')
		return { url: `/groups/${member.groupId}` }
	})

export const groupFor = async (db: Executor, userId: string, groupId: string) => {
	const [group] = await db.select().from(groups).where(eq(groups.id, groupId))
	const members = await db
		.select()
		.from(groupMembers)
		.where(eq(groupMembers.groupId, groupId))
		.orderBy(groupMembers.name, groupMembers.id)
	if (!group || (group.ownerId !== userId && !members.some(m => m.userId === userId))) throw new AppError('NOT_FOUND')
	return { group, members }
}

export const groupView = async (db: Executor, userId: string, groupId: string) => {
	const { group, members } = await groupFor(db, userId, groupId)
	const expenses = await db
		.select()
		.from(groupExpenses)
		.where(eq(groupExpenses.groupId, groupId))
		.orderBy(desc(groupExpenses.on), desc(groupExpenses.createdAt))
	const paid = await db
		.select()
		.from(settlements)
		.where(eq(settlements.groupId, groupId))
		.orderBy(desc(settlements.on), desc(settlements.createdAt))
	const net = balances(
		members.map(m => ({ id: m.id, weight: 1 })),
		expenses.map(e => ({ payer: e.payerId, amount: e.amount, parts: e.parts })),
		paid.map(p => ({ from: p.fromId, to: p.toId, amount: p.amount })),
	)
	return {
		id: group.id,
		name: group.name,
		mine: group.ownerId === userId,
		members: members.map(m => ({
			id: m.id,
			name: m.name,
			me: m.userId === userId,
			joined: m.userId !== null,
			net: net[m.id] ?? 0,
		})),
		total: sumOf(expenses.map(e => e.amount)),
		transfers: settle(net),
		expenses: expenses.map(e => ({
			id: e.id,
			name: e.name,
			amount: e.amount,
			on: e.on,
			payerId: e.payerId,
			parts: e.parts,
			items: e.items,
		})),
		settlements: paid.map(p => ({ id: p.id, fromId: p.fromId, toId: p.toId, amount: p.amount, on: p.on })),
	}
}

export const groupsOf = async (db: Executor, userId: string) => {
	const mine = await db
		.selectDistinct({ id: groups.id, createdAt: groups.createdAt })
		.from(groups)
		.leftJoin(groupMembers, eq(groupMembers.groupId, groups.id))
		.where(or(eq(groups.ownerId, userId), eq(groupMembers.userId, userId)))
		.orderBy(desc(groups.createdAt))
	return Promise.all(
		mine.map(async g => {
			const view = await groupView(db, userId, g.id)
			return {
				id: view.id,
				name: view.name,
				people: view.members.length,
				total: view.total,
				net: view.members.find(m => m.me)?.net ?? 0,
			}
		}),
	)
}

/** Everything of this person's goes back to private. What they chose never to share stays that way. */
const stopSharing = async (db: Executor, userId: string) => {
	await db.update(bankAccounts).set({ visibility: 'private', autoShare: false }).where(eq(bankAccounts.userId, userId))
	await db
		.update(transactions)
		.set({ shared: false, sharedBy: 'auto' })
		.where(and(eq(transactions.userId, userId), eq(transactions.shared, true)))
	await db
		.update(transactions)
		.set({ parts: null })
		.where(and(eq(transactions.userId, userId), isNotNull(transactions.parts)))
	await db
		.update(recurrings)
		.set({ shared: false })
		.where(and(eq(recurrings.userId, userId), eq(recurrings.shared, true)))
	await db
		.update(merchantRules)
		.set({ shared: null })
		.where(and(eq(merchantRules.userId, userId), eq(merchantRules.shared, true)))
}

const lockHome = async (db: Executor, householdId: string): Promise<Home | null> =>
	(await db.select().from(households).where(eq(households.id, householdId)).for('update'))[0] ?? null

/**
 * What the others owe each other must not move when someone leaves. Shared purchases keep the split they had, the
 * leaver's part included (from now on it is closed). And a debt among the others that was settled through the leaver,
 * because the app suggests the fewest payments, is written as settled between them: as far as money really passed to
 * or from the leaver, or, once the home settles at all, as far as it cancels what those two owe the other way.
 */
const freezeSplit = async (db: Executor, household: Home, leaverId: string) => {
	const { counted, settled } = await ledgerOf(db, household, await membersOf(db, household.id))
	const open = counted.filter(({ row }) => row.userId !== leaverId && !Object.keys(row.parts ?? {}).length)
	for (let i = 0; i < open.length; i += 1000)
		await db.execute(sql`
			update transactions set parts = frozen.parts
			from jsonb_to_recordset(${JSON.stringify(open.slice(i, i + 1000).map(({ row, parts }) => ({ id: row.id, parts })))}::jsonb)
				as frozen(id text, parts jsonb)
			where transactions.id = frozen.id`)
	// Per person: what they passed to the leaver beyond what the two of them owed each other. Negative: still short.
	const extra: Record<string, number> = {}
	const add = (id: string, amount: number) => {
		if (id !== leaverId) extra[id] = (extra[id] ?? 0) + amount
	}
	for (const { row, parts } of counted)
		if (row.userId === leaverId) for (const [id, part] of Object.entries(parts)) add(id, -part)
		else add(row.userId, parts[leaverId] ?? 0)
	const passed: Record<string, number> = {}
	for (const p of settled) {
		const [id, amount] = p.toId === leaverId ? [p.fromId, p.amount] : [p.toId, p.fromId === leaverId ? -p.amount : 0]
		add(id, amount)
		passed[id] = (passed[id] ?? 0) + amount
	}
	const moved: Transfer[] = []
	// First what was really paid to the leaver for someone else, then what the leaver really paid for someone else.
	for (const side of [1, -1]) {
		const net = Object.entries(extra).map(([id, amount]) => {
			const most = amount * side > 0 ? Math.max(0, (passed[id] ?? 0) * side) : Number.POSITIVE_INFINITY
			return [id, -Math.sign(amount) * Math.min(Math.abs(amount), most)] as const
		})
		for (const transfer of settle(Object.fromEntries(net))) {
			add(transfer.from, -transfer.amount)
			add(transfer.to, transfer.amount)
			moved.push(transfer)
		}
	}
	// The fewest payments often skip the leaver: C pays B, which covers what C owed A and A owed B. Without A, B would
	// look overpaid and C would be owed money back.
	if (settled.length) {
		const among: Record<string, number> = {}
		const between = (creditor: string, debtor: string, amount: number) => {
			if (creditor === leaverId || debtor === leaverId || creditor === debtor) return
			among[creditor] = (among[creditor] ?? 0) + amount
			among[debtor] = (among[debtor] ?? 0) - amount
		}
		for (const { row, parts } of counted) for (const [id, part] of Object.entries(parts)) between(row.userId, id, part)
		for (const p of settled) between(p.fromId, p.toId, p.amount)
		for (const { from, to, amount } of moved) between(from, to, amount)
		const net = Object.entries(among).map(([id, amount]) => {
			const left = extra[id] ?? 0
			return [id, amount * left < 0 ? Math.sign(amount) * Math.min(Math.abs(amount), Math.abs(left)) : 0] as const
		})
		moved.push(...settle(Object.fromEntries(net)))
	}
	if (moved.length)
		await db.insert(settlements).values(
			moved.map(({ from, to, amount }) => ({
				householdId: household.id,
				fromId: from,
				toId: to,
				amount,
				on: today(),
				throughId: leaverId,
			})),
		)
}

/** Out of the household. What they shared, their goals and their open invitations go with them; a household with nobody left is deleted, else another member owns it. */
export const leaveHousehold = async (db: Executor, userId: string, householdId: string) => {
	const household = await lockHome(db, householdId)
	if (!household || (await householdOf(db, userId))?.id !== householdId) throw new AppError('NOT_FOUND')
	await freezeSplit(db, household, userId)
	await db
		.update(households)
		.set({ former: [...new Set([...household.former, userId])] })
		.where(eq(households.id, householdId))
	const gone = await db
		.delete(householdMembers)
		.where(and(eq(householdMembers.userId, userId), eq(householdMembers.householdId, householdId)))
		.returning({ id: householdMembers.userId })
	if (!gone.length) throw new AppError('NOT_FOUND')
	await stopSharing(db, userId)
	await db
		.delete(invites)
		.where(and(eq(invites.householdId, householdId), eq(invites.createdBy, userId), isNull(invites.usedAt)))
	await db
		.update(goals)
		.set({ householdId: null })
		.where(and(eq(goals.userId, userId), eq(goals.householdId, householdId)))
	const [next] = await db
		.select()
		.from(householdMembers)
		.where(eq(householdMembers.householdId, householdId))
		.orderBy(householdMembers.joinedAt)
		.limit(1)
	if (!next) {
		// The shopping list goes back to the last one out, instead of being deleted with the home.
		await db.update(listItems).set({ householdId: null }).where(eq(listItems.householdId, householdId))
		await db.delete(households).where(eq(households.id, householdId))
	} else
		await db
			.update(households)
			.set({ ownerId: next.userId })
			.where(and(eq(households.id, householdId), eq(households.ownerId, userId)))
}

/** Deletes a person and all that is theirs. What others share with them (a household, groups) stays with the others. */
export const deletePerson = async (db: Database, userId: string) => {
	await db.transaction(async tx => {
		const household = await householdOf(tx, userId)
		if (household) await leaveHousehold(tx, userId, household.id)
		for (const group of await tx.select().from(groups).where(eq(groups.ownerId, userId))) {
			const others = (await tx.select().from(groupMembers).where(eq(groupMembers.groupId, group.id))).filter(
				m => m.userId && m.userId !== userId,
			)
			if (others[0]?.userId) await tx.update(groups).set({ ownerId: others[0].userId }).where(eq(groups.id, group.id))
		}
		// What they put into someone else's goal, and wrote in the home's list, belongs to those who stay.
		await tx.execute(sql`
			update goal_deposits d set user_id = g.user_id from goals g
			where g.id = d.goal_id and d.user_id = ${userId} and g.user_id <> ${userId}`)
		await tx.execute(sql`
				update list_items l set user_id = h.owner_id from households h
				where h.id = l.household_id and l.user_id = ${userId} and h.owner_id <> ${userId}`)
		// The alerts that quote their comments go with the comments.
		await tx.execute(sql`
			delete from alerts a using comments c where c.user_id = ${userId} and a.key = 'cmt:' || c.id`)
		await tx.delete(users).where(eq(users.id, userId))
	})
}
