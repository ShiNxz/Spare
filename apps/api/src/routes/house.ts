/** The household, invitations, and groups that split expenses. */
import {
	addDays,
	AppError,
	type Cycle,
	cycleOf,
	homeParts,
	isDay,
	previousCycle,
	splitReceipt,
	sumOf,
	today,
} from 'core'
import {
	and,
	comments,
	type Database,
	desc,
	eq,
	gt,
	gte,
	groupExpenses,
	groupMembers,
	groups,
	householdMembers,
	households,
	inArray,
	invites,
	isNull,
	listItems,
	lte,
	merchantRules,
	ne,
	or,
	settlements,
	sql,
	transactions,
} from 'db'
import { Elysia, t } from 'elysia'
import { authPlugin } from '../auth'
import type { Deps } from '../deps'
import { householdOf, loadBook, overviewOf, teachMerchant } from '../lib/finance'
import {
	acceptInvite,
	countedIn,
	groupFor,
	groupsOf,
	groupView,
	householdView,
	incomeWaiting,
	leaveHousehold,
	membersOf,
	newInvite,
	splitFor,
	readInvite,
} from '../lib/people'
import { DayT, IdT, LatT, LonT, NameT, NumbersT, PositiveT, SplitModeT } from './schemas'

const ok = { ok: true as const }
const IdParams = t.Object({ id: IdT })
const TokenT = t.String({ minLength: 20, maxLength: 60, pattern: '^[A-Za-z0-9_-]+$' })

/** An invitation is open for a week (lib/people newInvite). */
const inviteEnds = () => new Date(Date.now() + 7 * 86_400_000).toISOString()

/**
 * What the home's page needs beside `householdView`: every shared expense of the month shown, what each way of
 * splitting would do to the open balance, comments, open invitations, and the viewer's own sharing rules.
 */
const houseDetails = async (
	db: Database,
	userId: string,
	household: NonNullable<Awaited<ReturnType<typeof householdOf>>>,
	cycle: Cycle,
) => {
	const members = await membersOf(db, household.id)
	const ids = members.map(m => m.id)
	const since = addDays(household.createdAt.toISOString().slice(0, 10), -31)
	const spending = and(
		inArray(transactions.userId, ids),
		eq(transactions.shared, true),
		isNull(transactions.matchedId),
		ne(transactions.amount, 0),
		inArray(transactions.kind, ['expense', 'refund']),
	)
	// Shares give away incomes, so they are worked out only once everyone agreed.
	const agreed = members.every(m => m.incomeOk)
	const [incomes, counted, month, paid, notes, open, rules, mine] = await Promise.all([
		agreed ? Promise.all(ids.map(async id => (await overviewOf(db, id)).income.typical)) : [],
		db
			.select({
				userId: transactions.userId,
				amount: transactions.amount,
				parts: transactions.parts,
				bookedOn: transactions.bookedOn,
				createdAt: transactions.createdAt,
			})
			.from(transactions)
			.where(and(spending, gte(transactions.bookedOn, since), lte(transactions.bookedOn, today()))),
		db
			.select({
				id: transactions.id,
				userId: transactions.userId,
				name: transactions.description,
				amount: transactions.amount,
				on: transactions.bookedOn,
				createdAt: transactions.createdAt,
				category: transactions.category,
				parts: transactions.parts,
			})
			.from(transactions)
			.where(and(spending, gte(transactions.bookedOn, cycle.start), lte(transactions.bookedOn, cycle.end)))
			.orderBy(desc(transactions.bookedOn), desc(transactions.id)),
		db.select().from(settlements).where(eq(settlements.householdId, household.id)),
		db
			.select({
				id: comments.id,
				text: comments.text,
				at: comments.createdAt,
				userId: comments.userId,
				transactionId: transactions.id,
				name: transactions.description,
			})
			.from(comments)
			// What was said on a note that was attached to the bank's line is said on that line.
			.innerJoin(
				transactions,
				sql`${transactions.id} = (select coalesce(note.matched_id, note.id) from transactions note where note.id = ${comments.transactionId})`,
			)
			.where(and(spending, inArray(comments.userId, ids), gte(transactions.bookedOn, since)))
			.orderBy(desc(comments.createdAt))
			.limit(6),
		db
			.select({ expiresAt: invites.expiresAt })
			.from(invites)
			.where(and(eq(invites.householdId, household.id), isNull(invites.usedAt), gt(invites.expiresAt, new Date())))
			.orderBy(desc(invites.expiresAt)),
		db.select().from(merchantRules).where(eq(merchantRules.userId, userId)),
		db
			.select({
				merchantKey: transactions.merchantKey,
				name: transactions.description,
				amount: transactions.amount,
				category: transactions.category,
				on: transactions.bookedOn,
			})
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					eq(transactions.kind, 'expense'),
					isNull(transactions.matchedId),
					gte(transactions.bookedOn, addDays(today(), -365)),
				),
			)
			.orderBy(desc(transactions.bookedOn)),
	])
	const all = sumOf(incomes)
	const base: Record<string, number> = Object.fromEntries(ids.map(id => [id, 0]))
	const add = (id: string, amount: number) => {
		base[id] = (base[id] ?? 0) + amount
	}
	const { sharers, settled } = countedIn(household, members, paid)
	let pool = 0
	const earlier = new Map<string, { ids: string[]; amount: number }>()
	for (const row of counted) {
		const among = sharers(row)
		if (!among.length) continue
		add(row.userId, -row.amount)
		if (Object.keys(row.parts ?? {}).length) {
			const parts = homeParts({ payer: row.userId, amount: -row.amount, parts: row.parts, among }, [])
			for (const [id, part] of Object.entries(parts)) add(id, -part)
		} else if (among.length === ids.length) pool -= row.amount
		else {
			const part = earlier.get(among.join()) ?? { ids: among, amount: 0 }
			part.amount -= row.amount
			earlier.set(among.join(), part)
		}
	}
	for (const p of settled) {
		add(p.fromId, p.amount)
		add(p.toId, -p.amount)
	}
	const shops = new Map<
		string,
		{ merchantKey: string; name: string; category: (typeof mine)[number]['category']; times: number; last: string }
	>()
	for (const row of mine) {
		const shop = shops.get(row.merchantKey)
		if (shop) shop.times++
		else
			shops.set(row.merchantKey, {
				merchantKey: row.merchantKey,
				name: row.name,
				category: row.category,
				times: 1,
				last: row.on,
			})
	}
	const decided = rules.filter(r => r.shared !== null)
	const taken = new Set(decided.map(r => r.merchantKey))
	return {
		since,
		/** `among`: whose parts of a purchase count (core homeParts). Empty when it is from before its payer joined. */
		month: month.map(({ createdAt, ...row }) => {
			const among = sharers({ userId: row.userId, bookedOn: row.on, createdAt })
			return { ...row, ...splitFor(userId, row.userId, among, row.parts) }
		}),
		/** In ten-thousandths. Null until every member agreed, and while someone's income is unknown. */
		incomeShares:
			agreed && incomes.every(income => income > 0)
				? ids.map((id, i) => ({ id, share: Math.round(((incomes[i] as number) / all) * 10_000) }))
				: null,
		/**
		 * The open balance before the common split: `base` less a member's share of `pool`, and of each part of
		 * `earlier` that names them (purchases from before someone joined), is what they are owed.
		 */
		open: { base, pool, earlier: [...earlier.values()] },
		comments: notes.map(n => ({ ...n, at: n.at.toISOString() })),
		invite: open[0] ? { count: open.length, expiresAt: open[0].expiresAt.toISOString() } : null,
		rules: decided.map(r => ({
			merchantKey: r.merchantKey,
			name: shops.get(r.merchantKey)?.name ?? r.merchantKey,
			category: shops.get(r.merchantKey)?.category ?? r.category ?? ('other' as const),
			times: shops.get(r.merchantKey)?.times ?? 0,
			shared: r.shared === true,
		})),
		/** The viewer's own regular shops that have no rule yet. */
		shops: [...shops.values()]
			.filter(s => !taken.has(s.merchantKey))
			.sort((x, y) => y.times - x.times)
			.slice(0, 60),
	}
}

const ExpenseT = t.Object({
	name: NameT,
	amount: PositiveT,
	on: t.Optional(DayT),
	payerId: IdT,
	who: t.Array(IdT, { maxItems: 40 }),
	items: t.Optional(
		t.Array(t.Object({ name: NameT, price: PositiveT, who: t.Array(IdT, { maxItems: 40 }) }), {
			minItems: 1,
			maxItems: 100,
		}),
	),
})
/** A group's expense as its columns, once everyone named in it is known to be in the group. */
const expenseValues = (members: readonly { id: string }[], body: typeof ExpenseT.static) => {
	const ids = new Set(members.map(m => m.id))
	const who = body.items ? body.items.flatMap(i => i.who) : body.who
	if (!ids.has(body.payerId) || !who.length || who.some(w => !ids.has(w)))
		throw new AppError('INVALID', 'Not a member of this group')
	if (body.items?.some(i => !i.who.length)) throw new AppError('INVALID', 'Every item needs someone')
	if (body.on && !isDay(body.on)) throw new AppError('INVALID', 'Not a day')
	return {
		payerId: body.payerId,
		name: body.name,
		amount: body.amount,
		on: body.on ?? today(),
		parts: splitReceipt(body.amount, body.items ?? [{ price: body.amount, who: body.who }]),
		items: body.items ?? null,
	}
}

export const houseRoutes = (deps: Deps) => {
	const { db, env, turns } = deps
	const mine = async (userId: string) => {
		const household = await householdOf(db, userId)
		if (!household) throw new AppError('NOT_FOUND')
		return household
	}
	const link = (token: string) => `${env.webUrl}/invite/${token}`
	return (
		new Elysia()
			.use(authPlugin(deps))
			.get(
				'/household',
				async ({ viewer: { user }, query }) =>
					turns(user.id, async () => {
						if (query.on && !isDay(query.on)) throw new AppError('INVALID', 'Not a day')
						const book = await loadBook(db, user.id)
						const household = await householdOf(db, user.id)
						// Not past today, and not before the home: older shared marks are nobody else's business.
						const first = household ? household.createdAt.toISOString().slice(0, 10) : book.today
						const wanted = query.on ?? book.today
						const day = wanted > book.today ? book.today : wanted
						const oldest = cycleOf(addDays(first, -31), book.startDay)
						const cycle = day < oldest.start ? oldest : cycleOf(day, book.startDay)
						const view = household ? await householdView(db, user.id, cycle) : null
						return {
							household: household && view ? { ...view, ...(await houseDetails(db, user.id, household, cycle)) } : null,
							cycle,
							previous: cycle.start > oldest.start ? previousCycle(cycle, book.startDay).start : null,
							next: cycle.end < book.today ? addDays(cycle.end, 1) : null,
						}
					}),
				{ auth: true, query: t.Object({ on: t.Optional(DayT) }) },
			)
			/** The viewer's own rule for a shop: always shared, or never. Applied to what is already there too. */
			.put(
				'/household/rules',
				async ({ viewer: { user }, body }) => {
					await mine(user.id)
					const [known] = await db
						.select({ id: transactions.id })
						.from(transactions)
						.where(and(eq(transactions.userId, user.id), eq(transactions.merchantKey, body.merchantKey)))
						.limit(1)
					if (!known) throw new AppError('NOT_FOUND')
					await teachMerchant(db, user.id, body.merchantKey, { shared: body.shared })
					return ok
				},
				{
					auth: true,
					body: t.Object({ merchantKey: t.String({ minLength: 1, maxLength: 200 }), shared: t.Boolean() }),
				},
			)
			.post(
				'/household',
				async ({ viewer: { user }, body }) => {
					if (await householdOf(db, user.id)) throw new AppError('ALREADY_IN_HOUSEHOLD')
					await db.transaction(async tx => {
						const [household] = await tx.insert(households).values({ name: body.name, ownerId: user.id }).returning()
						await tx.insert(householdMembers).values({ userId: user.id, householdId: household?.id ?? '' })
						await tx
							.update(listItems)
							.set({ householdId: household?.id ?? null })
							.where(and(eq(listItems.userId, user.id), isNull(listItems.householdId)))
					})
					return ok
				},
				{ auth: true, body: t.Object({ name: NameT }) },
			)
			.patch(
				'/household',
				async ({ viewer: { user }, body }) => {
					const household = await mine(user.id)
					const { weights, home, incomeOk, ...rest } = body
					// Only ever one's own agreement.
					if (incomeOk !== undefined)
						await db.update(householdMembers).set({ incomeOk }).where(eq(householdMembers.userId, user.id))
					if (weights) {
						const members = await membersOf(db, household.id)
						if (
							members.some(m => weights[m.id] === undefined) ||
							Object.keys(weights).length !== members.length ||
							Object.values(weights).some(w => w < 0) ||
							sumOf(Object.values(weights)) !== 100
						)
							throw new AppError('INVALID', 'The shares must add up to 100')
						for (const m of members)
							await db
								.update(householdMembers)
								.set({ weight: weights[m.id] ?? 0 })
								.where(eq(householdMembers.userId, m.id))
					}
					await db
						.update(households)
						.set({
							name: household.name,
							...rest,
							...(home === undefined
								? {}
								: { homeLabel: home?.label ?? null, homeLat: home?.lat ?? null, homeLon: home?.lon ?? null }),
						})
						.where(eq(households.id, household.id))
					const members = await membersOf(db, household.id)
					return { ...ok, incomeWaiting: incomeWaiting(rest.splitMode ?? household.splitMode, members) }
				},
				{
					auth: true,
					body: t.Object({
						name: t.Optional(NameT),
						splitMode: t.Optional(SplitModeT),
						weights: t.Optional(NumbersT),
						/** The caller agrees, or no longer agrees, to a split by income. */
						incomeOk: t.Optional(t.Boolean()),
						home: t.Optional(t.Nullable(t.Object({ label: NameT, lat: LatT, lon: LonT }))),
					}),
				},
			)
			.post(
				'/household/invite',
				async ({ viewer: { user } }) => ({
					url: link(await newInvite(db, user.id, { householdId: (await mine(user.id)).id })),
					expiresAt: inviteEnds(),
				}),
				{ auth: true },
			)
			/** Closes every link to the home that nobody used yet. */
			.delete(
				'/household/invite',
				async ({ viewer: { user } }) => {
					const household = await mine(user.id)
					await db.delete(invites).where(and(eq(invites.householdId, household.id), isNull(invites.usedAt)))
					return ok
				},
				{ auth: true },
			)
			.post(
				'/household/leave',
				async ({ viewer: { user } }) => {
					const household = await mine(user.id)
					await db.transaction(tx => leaveHousehold(tx, user.id, household.id))
					return ok
				},
				{ auth: true },
			)
			/**
			 * Only the household's owner, and never themselves: they leave instead. Every open link closes too: whoever is
			 * removed may have seen another one.
			 */
			.delete(
				'/household/members/:userId',
				async ({ viewer: { user }, params }) => {
					const household = await mine(user.id)
					if (household.ownerId !== user.id) throw new AppError('FORBIDDEN')
					if (params.userId === user.id) throw new AppError('CONFLICT', 'Leave the household instead')
					await db.transaction(async tx => {
						await leaveHousehold(tx, params.userId, household.id)
						await tx.delete(invites).where(and(eq(invites.householdId, household.id), isNull(invites.usedAt)))
					})
					return ok
				},
				{ auth: true, params: t.Object({ userId: IdT }) },
			)
			/** Writes down that money passed between two people. The app moves none. */
			.post(
				'/household/settle',
				async ({ viewer: { user }, body }) => {
					const household = await mine(user.id)
					const ids = (await membersOf(db, household.id)).map(m => m.id)
					if (!ids.includes(body.fromId) || !ids.includes(body.toId) || body.fromId === body.toId)
						throw new AppError('INVALID', 'Not two members')
					await db.insert(settlements).values({
						householdId: household.id,
						fromId: body.fromId,
						toId: body.toId,
						amount: body.amount,
						on: today(),
					})
					return ok
				},
				{ auth: true, body: t.Object({ fromId: IdT, toId: IdT, amount: PositiveT }) },
			)
			.delete(
				'/household/settlements/:id',
				async ({ viewer: { user }, params }) => {
					const household = await mine(user.id)
					const gone = await db
						.delete(settlements)
						.where(and(eq(settlements.id, params.id), eq(settlements.householdId, household.id)))
						.returning({ id: settlements.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.get('/invites/:token', async ({ params }) => readInvite(db, params.token), {
				params: t.Object({ token: TokenT }),
			})
			.post('/invites/:token/accept', async ({ viewer: { user }, params }) => acceptInvite(db, user.id, params.token), {
				auth: true,
				params: t.Object({ token: TokenT }),
			})
			.get('/groups', async ({ viewer: { user } }) => groupsOf(db, user.id), { auth: true })
			.post(
				'/groups',
				async ({ viewer: { user }, body }) => {
					const id = await db.transaction(async tx => {
						const [group] = await tx.insert(groups).values({ name: body.name, ownerId: user.id }).returning()
						await tx
							.insert(groupMembers)
							.values([
								{ groupId: group?.id ?? '', userId: user.id, name: user.name || 'אני' },
								...body.people.map(name => ({ groupId: group?.id ?? '', name })),
							])
						return group?.id ?? ''
					})
					return { id }
				},
				{ auth: true, body: t.Object({ name: NameT, people: t.Array(NameT, { minItems: 1, maxItems: 30 }) }) },
			)
			.get('/groups/:id', async ({ viewer: { user }, params }) => groupView(db, user.id, params.id), {
				auth: true,
				params: IdParams,
			})
			.post(
				'/groups/:id/members',
				async ({ viewer: { user }, params, body }) => {
					const { members } = await groupFor(db, user.id, params.id)
					if (members.length >= 40) throw new AppError('CONFLICT', 'The group is full')
					await db.insert(groupMembers).values({ groupId: params.id, name: body.name })
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ name: NameT }) },
			)
			.post(
				'/groups/:id/members/:memberId/invite',
				async ({ viewer: { user }, params }) => {
					const { members } = await groupFor(db, user.id, params.id)
					const member = members.find(m => m.id === params.memberId)
					if (!member || member.userId) throw new AppError('NOT_FOUND')
					return { url: link(await newInvite(db, user.id, { groupMemberId: member.id })), expiresAt: inviteEnds() }
				},
				{ auth: true, params: t.Object({ id: IdT, memberId: IdT }) },
			)
			.post(
				'/groups/:id/expenses',
				async ({ viewer: { user }, params, body }) => {
					const { members } = await groupFor(db, user.id, params.id)
					await db.insert(groupExpenses).values({ groupId: params.id, ...expenseValues(members, body) })
					return ok
				},
				{ auth: true, params: IdParams, body: ExpenseT },
			)
			.put(
				'/groups/:id/expenses/:expenseId',
				async ({ viewer: { user }, params, body }) => {
					const { members } = await groupFor(db, user.id, params.id)
					const [row] = await db
						.update(groupExpenses)
						.set(expenseValues(members, body))
						.where(and(eq(groupExpenses.id, params.expenseId), eq(groupExpenses.groupId, params.id)))
						.returning({ id: groupExpenses.id })
					if (!row) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, expenseId: IdT }), body: ExpenseT },
			)
			.delete(
				'/groups/:id/expenses/:expenseId',
				async ({ viewer: { user }, params }) => {
					await groupFor(db, user.id, params.id)
					const gone = await db
						.delete(groupExpenses)
						.where(and(eq(groupExpenses.id, params.expenseId), eq(groupExpenses.groupId, params.id)))
						.returning({ id: groupExpenses.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, expenseId: IdT }) },
			)
			.post(
				'/groups/:id/settle',
				async ({ viewer: { user }, params, body }) => {
					const { members } = await groupFor(db, user.id, params.id)
					if (![body.fromId, body.toId].every(id => members.some(m => m.id === id)) || body.fromId === body.toId)
						throw new AppError('INVALID', 'Not two members')
					await db
						.insert(settlements)
						.values({ groupId: params.id, fromId: body.fromId, toId: body.toId, amount: body.amount, on: today() })
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ fromId: IdT, toId: IdT, amount: PositiveT }) },
			)
			.delete(
				'/groups/:id/settlements/:settlementId',
				async ({ viewer: { user }, params }) => {
					await groupFor(db, user.id, params.id)
					const gone = await db
						.delete(settlements)
						.where(and(eq(settlements.id, params.settlementId), eq(settlements.groupId, params.id)))
						.returning({ id: settlements.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, settlementId: IdT }) },
			)
			.patch(
				'/groups/:id',
				async ({ viewer: { user }, params, body }) => {
					await groupFor(db, user.id, params.id)
					await db.update(groups).set({ name: body.name }).where(eq(groups.id, params.id))
					return ok
				},
				{ auth: true, params: IdParams, body: t.Object({ name: NameT }) },
			)
			.patch(
				'/groups/:id/members/:memberId',
				async ({ viewer: { user }, params, body }) => {
					const { members } = await groupFor(db, user.id, params.id)
					if (!members.some(m => m.id === params.memberId)) throw new AppError('NOT_FOUND')
					await db.update(groupMembers).set({ name: body.name }).where(eq(groupMembers.id, params.memberId))
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, memberId: IdT }), body: t.Object({ name: NameT }) },
			)
			/** Only a name that nothing hangs on: removing anyone else would change what the others owe. */
			.delete(
				'/groups/:id/members/:memberId',
				async ({ viewer: { user }, params }) => {
					const { members } = await groupFor(db, user.id, params.id)
					const member = members.find(m => m.id === params.memberId)
					if (!member) throw new AppError('NOT_FOUND')
					const spent = await db.select().from(groupExpenses).where(eq(groupExpenses.groupId, params.id))
					const [paid] = await db
						.select({ id: settlements.id })
						.from(settlements)
						.where(
							and(
								eq(settlements.groupId, params.id),
								or(eq(settlements.fromId, member.id), eq(settlements.toId, member.id)),
							),
						)
						.limit(1)
					if (member.userId || paid || spent.some(e => e.payerId === member.id || member.id in e.parts))
						throw new AppError('CONFLICT', 'This member is part of the group’s accounts')
					await db.delete(groupMembers).where(eq(groupMembers.id, member.id))
					return ok
				},
				{ auth: true, params: t.Object({ id: IdT, memberId: IdT }) },
			)
			/** The person goes, their name and what it owes stay for the others. */
			.post(
				'/groups/:id/leave',
				async ({ viewer: { user }, params }) => {
					const { group, members } = await groupFor(db, user.id, params.id)
					if (group.ownerId === user.id) throw new AppError('CONFLICT', 'The owner deletes the group instead')
					const places = members.map(m => m.id)
					await db.transaction(async tx => {
						await tx
							.update(groupMembers)
							.set({ userId: null })
							.where(and(eq(groupMembers.groupId, params.id), eq(groupMembers.userId, user.id)))
						await tx
							.delete(invites)
							.where(
								and(inArray(invites.groupMemberId, places), eq(invites.createdBy, user.id), isNull(invites.usedAt)),
							)
					})
					return ok
				},
				{ auth: true, params: IdParams },
			)
			.delete(
				'/groups/:id',
				async ({ viewer: { user }, params }) => {
					const gone = await db
						.delete(groups)
						.where(and(eq(groups.id, params.id), eq(groups.ownerId, user.id)))
						.returning({ id: groups.id })
					if (!gone.length) throw new AppError('NOT_FOUND')
					return ok
				},
				{ auth: true, params: IdParams },
			)
	)
}
