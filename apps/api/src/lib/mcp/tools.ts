/**
 * The tools of the money manager and of AI apps over MCP: one list for both. They read this person's own money and
 * change things inside the app (goals, budgets, categories, the shopping list). None of them moves money, reads bank
 * login details, or reaches a partner's private accounts.
 */
import {
	AppError,
	CADENCES,
	CATEGORIES,
	type Category,
	CATEGORY_KEYS,
	INCOME_KIND_KEYS,
	type IncomeKind,
	isDay,
	SPEND_CATEGORIES,
	today,
} from 'core'
import {
	alerts,
	and,
	type Database,
	desc,
	eq,
	gte,
	ilike,
	inArray,
	isNull,
	lte,
	or,
	profiles,
	sql,
	transactions,
	type User,
} from 'db'
import {
	addManual,
	addRecurring,
	addToList,
	cashAccount,
	changeTransaction,
	createGoal,
	decideRecurring,
	depositToGoal,
	setBudget,
} from '../actions'
import {
	budgetsOf,
	forecastOf,
	goalsOf,
	householdOf,
	loadBook,
	overviewOf,
	teachMerchant,
	trendsOf,
	unclearPayers,
	wouldShow,
} from '../finance'
import { compareList } from '../market'

export class ToolError extends Error {}

export interface ToolContext {
	db: Database
	user: User
	/** Who acts: a category the money manager picked is marked as its own. */
	by: 'user' | 'ai'
	/** Running on its own, with nobody asking: what the person decided stays as it is. */
	unattended?: boolean
}

type JsonSchema = {
	type: 'object'
	properties: Record<string, Record<string, unknown>>
	required: string[]
	additionalProperties: false
}

export interface Tool {
	name: string
	title: string
	description: string
	access: 'read' | 'write'
	input: JsonSchema
	run(ctx: ToolContext, args: Record<string, unknown>): Promise<unknown>
}

const schema = (properties: JsonSchema['properties'], required: string[] = []): JsonSchema => ({
	type: 'object',
	properties,
	required,
	additionalProperties: false,
})
const str = (description: string, maxLength = 200) => ({ type: 'string', description, maxLength })
const day = (description: string) => ({ type: 'string', description: `${description} (YYYY-MM-DD)`, maxLength: 10 })
const money = (description: string) => ({
	type: 'number',
	description: `${description}, in shekels`,
	minimum: -10_000_000,
	maximum: 10_000_000,
})
const bool = (description: string) => ({ type: 'boolean', description })
const pick = (description: string, values: readonly string[]) => ({ type: 'string', enum: [...values], description })
const CATEGORY = pick(`Category: ${CATEGORY_KEYS.map(k => `${k}=${CATEGORIES[k]}`).join(', ')}`, SPEND_CATEGORIES)

const toAgorot = (value: unknown) => Math.round(Number(value) * 100)
const positive = (value: unknown, name: string) => {
	const amount = toAgorot(value)
	if (!(amount > 0)) throw new ToolError(`${name} must be above zero.`)
	return amount
}
/** Money leaves the tools in shekels: models misread agorot. */
const ils = (agorot: number | null) => (agorot === null ? null : agorot / 100)
const dueView = (d: { name: string; on: string; amount: number }) => ({ name: d.name, on: d.on, amount: ils(d.amount) })

export const TOOLS: Tool[] = [
	{
		name: 'get_overview',
		title: 'This month',
		access: 'read',
		input: schema({}),
		description:
			'The current budget month: money in and out so far, what is still expected, what is left at the end, what is free to spend per day, the balance forecast and its lowest day.',
		run: async ({ db, user }) => {
			const o = await overviewOf(db, user.id)
			return {
				today: o.today,
				month: o.cycle,
				balance: ils(o.balance),
				received: ils(o.received),
				spent: ils(o.spent),
				expectedIncome: o.expectedIncome.map(dueView),
				expectedBills: o.expectedBills.map(dueView),
				everydayEstimate: ils(o.everyday),
				promisedToSavings: ils(o.promised),
				leftAtEnd: ils(o.left),
				freeToSpend: ils(o.free),
				freePerDay: ils(o.perDay),
				daysLeft: o.daysLeft,
				lowestBalance: o.lowest && { on: o.lowest.on, balance: ils(o.lowest.balance) },
				cardBills: o.cardBills.map(b => ({ on: b.on, amount: ils(b.amount) })),
				fixedPerMonth: ils(o.fixedPerMonth),
				usualIncome: { typical: ils(o.income.typical), lowestMonth: ils(o.income.low), months: o.income.months },
				incomeByKind: o.incomeByKind.map(i => ({ kind: i.kind, amount: ils(i.amount) })),
				byCategory: o.byCategory.map(c => ({ category: c.category, amount: ils(c.amount) })),
			}
		},
	},
	{
		name: 'list_transactions',
		title: 'Transactions',
		access: 'read',
		description:
			'Transactions, newest first. Negative amounts are spending. kind card_payment and transfer are not spending: they repeat or move money. At most 200 rows; narrow the dates for more.',
		input: schema({
			from: day('First day'),
			to: day('Last day'),
			search: str('Text in the merchant name'),
			category: CATEGORY,
			min_amount: money('Smallest absolute amount'),
		}),
		run: async ({ db, user }, args) => {
			for (const key of ['from', 'to'])
				if (args[key] !== undefined && !isDay(String(args[key]))) throw new ToolError(`${key} is not a day.`)
			const rows = await db
				.select()
				.from(transactions)
				.where(
					and(
						eq(transactions.userId, user.id),
						isNull(transactions.matchedId),
						args.from ? gte(transactions.bookedOn, String(args.from)) : undefined,
						args.to ? lte(transactions.bookedOn, String(args.to)) : undefined,
						args.category ? eq(transactions.category, args.category as Category) : undefined,
						args.search
							? or(
									ilike(transactions.description, `%${String(args.search).replace(/[\\%_]/g, '\\$&')}%`),
									ilike(transactions.note, `%${String(args.search).replace(/[\\%_]/g, '\\$&')}%`),
								)
							: undefined,
						args.min_amount ? sql`abs(${transactions.amount}) >= ${toAgorot(args.min_amount)}` : undefined,
					),
				)
				.orderBy(desc(transactions.bookedOn))
				.limit(200)
			const spending = rows.filter(r => r.kind === 'expense' || r.kind === 'refund')
			return {
				count: rows.length,
				spendingTotal: ils(-spending.reduce((a, r) => a + r.amount, 0)),
				rows: rows.map(r => ({
					id: r.id,
					on: r.bookedOn,
					name: r.description,
					merchant_key: r.merchantKey,
					amount: ils(r.amount),
					...(r.amount === 0 && r.originalAmount !== null
						? {
								not_counted_yet: `${ils(r.originalAmount)} ${r.originalCurrency}, shekels unknown until the card reports it`,
							}
						: {}),
					category: r.category,
					kind: r.kind,
					...(r.incomeKind ? { income_kind: r.incomeKind } : {}),
					...(r.installmentTotal ? { installment: `${r.installmentNumber}/${r.installmentTotal}` } : {}),
					...(r.shared ? { shared: true } : {}),
					...(r.note ? { note: r.note } : {}),
				})),
			}
		},
	},
	{
		name: 'list_recurring',
		title: 'Automatic payments',
		access: 'read',
		input: schema({ include_ended: bool('Also the ones that ended') }),
		description:
			'Automatic payments and regular income the app found: how much, how often, the next day, when installments end, and how sure the app is.',
		run: async ({ db, user }, args) => {
			const book = await loadBook(db, user.id)
			return book.recurring
				.filter(r => r.status !== 'dismissed' && (args.include_ended || r.status !== 'ended'))
				.map(r => ({
					id: r.id,
					name: r.name,
					amount: ils(r.amount),
					varies: r.variable ? `${ils(r.minAmount)}-${ils(r.maxAmount)}` : false,
					cadence: r.cadence,
					next: r.nextOn,
					last: r.lastOn,
					since: r.firstOn,
					ends: r.endsOn,
					category: r.category,
					status: r.status,
					confidence: r.confidence,
					shared: r.shared,
				}))
		},
	},
	{
		name: 'list_accounts',
		title: 'Accounts',
		access: 'read',
		input: schema({}),
		description: 'Bank accounts, cards and savings with their balances.',
		run: async ({ db, user }) =>
			(await loadBook(db, user.id)).accounts.map(a => ({
				name: a.name,
				kind: a.kind,
				last_digits: a.number,
				balance: ils(a.balance),
				currency: a.currency,
				visibility: a.visibility,
			})),
	},
	{
		name: 'get_trends',
		title: 'Months side by side',
		access: 'read',
		input: schema({ months: { type: 'integer', minimum: 2, maximum: 13, description: 'How many months back' } }),
		description:
			'Income (salary and self-employed apart), spending, fixed costs, categories and top merchants per month.',
		run: async ({ db, user }, args) =>
			(await trendsOf(db, user.id, Number(args.months ?? 6))).map(m => ({
				month: m.cycle,
				income: ils(m.income),
				salary: ils(m.salary),
				self_employed: ils(m.selfEmployed),
				spent: ils(m.spent),
				fixed: ils(m.fixed),
				categories: m.categories.map(c => ({ category: c.category, amount: ils(c.amount) })),
				top: m.merchants.slice(0, 5).map(x => ({ name: x.name, amount: ils(x.amount) })),
			})),
	},
	{
		name: 'get_budgets',
		title: 'Budgets',
		access: 'read',
		input: schema({}),
		description: 'Monthly limits per category, what was spent, and where this pace ends.',
		run: async ({ db, user }) => {
			const book = await loadBook(db, user.id)
			return (await budgetsOf(db, user.id, book)).map(b => ({
				category: b.category,
				limit: ils(b.limit),
				spent: ils(b.spent),
				carried_from_last_month: ils(b.carried),
				projected: ils(b.projected),
				state: b.state,
			}))
		},
	},
	{
		name: 'list_goals',
		title: 'Goals',
		access: 'read',
		input: schema({}),
		description: 'Savings goals with what is saved, the monthly plan and when each one is ready.',
		run: async ({ db, user, by }) => {
			const all = await goalsOf(db, user.id, { today: today() })
			// Nothing of a person who has not turned the manager on goes to Claude, a goal they share included.
			const agreed =
				by === 'ai'
					? new Set(
							(
								await db
									.select({ id: profiles.userId })
									.from(profiles)
									.where(
										and(
											inArray(
												profiles.userId,
												all.map(g => g.userId),
											),
											eq(profiles.aiEnabled, true),
										),
									)
							).map(p => p.id),
						)
					: null
			return all
				.filter(g => g.mine || !agreed || agreed.has(g.userId))
				.map(g => ({
					id: g.id,
					name: g.name,
					kind: g.kind,
					target: ils(g.target),
					saved: ils(g.saved),
					monthly: ils(g.monthly),
					due: g.dueOn,
					ready_on: g.plan.readyOn,
					needed_monthly: ils(g.plan.neededMonthly),
					shared: g.householdId !== null,
				}))
		},
	},
	{
		name: 'what_if',
		title: 'What if',
		access: 'read',
		input: schema(
			{ amount: money('The one-time change; negative is a purchase'), on: day('When; today when left out') },
			['amount'],
		),
		description:
			'What a one-time purchase or income would do to the end of this month and to the lowest balance. Changes nothing.',
		run: async ({ db, user }, args) => {
			const book = await loadBook(db, user.id)
			const on = args.on ? String(args.on) : book.today
			if (!isDay(on)) throw new ToolError('on is not a day.')
			const before = forecastOf(book)
			const after = forecastOf(book, [{ on, amount: toAgorot(args.amount) }])
			const view = (f: typeof before) => ({
				leftAtEnd: ils(f.left),
				lowest: f.lowest && { on: f.lowest.on, balance: ils(f.lowest.balance) },
			})
			return { before: view(before), after: view(after) }
		},
	},
	{
		name: 'list_alerts',
		title: 'Alerts',
		access: 'read',
		input: schema({}),
		description:
			'The last alerts the person got, so the same thing is not said twice. What a comment says is not shown here.',
		run: async ({ db, user }) =>
			(await db.select().from(alerts).where(eq(alerts.userId, user.id)).orderBy(desc(alerts.createdAt)).limit(30)).map(
				a => ({
					on: a.createdAt.toISOString().slice(0, 10),
					// Someone else wrote a comment, and picks their own name: both could be written for the model.
					...(a.kind === 'comment'
						? { title: 'New comment on a shared transaction' }
						: a.kind === 'household'
							? { title: 'Something changed in the household' }
							: { title: a.title, body: a.body }),
					read: a.readAt !== null,
				}),
			),
	},
	{
		name: 'compare_shopping',
		title: 'Where the shopping list is cheapest',
		access: 'read',
		input: schema({}),
		description:
			'The shopping list priced at supermarket branches near home, from the official price files: cheapest, nearest and recommended.',
		run: async ({ db, user }) => {
			const r = await compareList(db, user.id)
			if (!r.home) return { problem: 'No home location is set. The person sets it in the shopping screen.' }
			return {
				items: r.items,
				priced: r.priced,
				stores: r.quotes.slice(0, 8).map(q => ({
					store: `${q.chain} ${q.name}`,
					km: q.km,
					total: ils(q.total),
					found: q.found,
					missing: q.missing.length,
					comparable_total: ils(q.comparable),
					role: [
						q.storeId === r.cheapest && 'cheapest',
						q.storeId === r.nearest && 'nearest',
						q.storeId === r.recommended && 'recommended',
					].filter(Boolean),
				})),
			}
		},
	},
	{
		name: 'set_category',
		title: 'Change a category',
		access: 'write',
		input: schema(
			{
				transaction_id: str('Transaction id'),
				category: CATEGORY,
				always: bool('Also for every past and future charge of this merchant'),
			},
			['transaction_id', 'category'],
		),
		description: 'Moves a transaction to another category.',
		run: async ({ db, user, by, unattended }, args) => {
			if (unattended) {
				const [row] = await db
					.select({ by: transactions.categoryBy })
					.from(transactions)
					.where(and(eq(transactions.id, String(args.transaction_id)), eq(transactions.userId, user.id)))
				if (row?.by === 'user' || row?.by === 'rule') throw new ToolError('The person chose this category. Leave it.')
			}
			await changeTransaction(
				db,
				user.id,
				String(args.transaction_id),
				{ category: args.category as Category, always: args.always === true },
				by,
			)
			return { done: true }
		},
	},
	{
		name: 'classify_income',
		title: 'Classify income',
		access: 'write',
		input: schema(
			{
				merchant_key: str('The payer, as list_transactions gives it in merchant_key'),
				kind: pick(
					'salary: from an employer; self_employed: business income; allowance: state benefits; other',
					INCOME_KIND_KEYS,
				),
			},
			['merchant_key', 'kind'],
		),
		description: 'Says what kind of income a payer is, for all its past and future payments.',
		run: async ({ db, user, by }, args) => {
			await teachMerchant(db, user.id, String(args.merchant_key), { incomeKind: args.kind as IncomeKind }, by)
			return { done: true, still_unclear: unclearPayers(await loadBook(db, user.id)).map(p => p.name) }
		},
	},
	{
		name: 'create_goal',
		title: 'Create a goal',
		access: 'write',
		input: schema(
			{
				name: str('Short name', 60),
				target: money('How much is needed'),
				monthly: money('How much to put aside each month'),
				due: day('When it is needed'),
				emergency: bool('An emergency fund'),
				shared: bool('Shared with the household'),
			},
			['name', 'target'],
		),
		description: 'Creates a savings goal. It only plans: no money moves.',
		run: async ({ db, user }, args) => {
			const goal = await createGoal(db, user.id, {
				name: String(args.name),
				target: positive(args.target, 'target'),
				...(args.monthly ? { monthly: positive(args.monthly, 'monthly') } : {}),
				dueOn: args.due ? String(args.due) : null,
				kind: args.emergency ? 'emergency' : 'goal',
				shared: args.shared === true,
			})
			return { id: goal.id, name: goal.name }
		},
	},
	{
		name: 'record_goal_deposit',
		title: 'Record saving to a goal',
		access: 'write',
		input: schema({ goal_id: str('Goal id'), amount: money('Added to the goal; negative takes out') }, [
			'goal_id',
			'amount',
		]),
		description:
			'Records that the person put money aside for a goal. The app does not move it: the person does that at the bank.',
		run: async ({ db, user }, args) => ({
			saved: ils((await depositToGoal(db, user.id, String(args.goal_id), toAgorot(args.amount))).saved),
		}),
	},
	{
		name: 'set_budget',
		title: 'Set a budget',
		access: 'write',
		input: schema(
			{
				category: CATEGORY,
				amount: money('Monthly limit; 0 removes it'),
				rollover: bool('What is left moves to the next month'),
			},
			['category', 'amount'],
		),
		description: 'Sets the monthly limit of a category.',
		run: async ({ db, user }, args) => {
			if (Number(args.amount) < 0) throw new ToolError('amount cannot be negative.')
			await setBudget(
				db,
				user.id,
				args.category as Category,
				toAgorot(args.amount),
				args.rollover as boolean | undefined,
			)
			return { done: true }
		},
	},
	{
		name: 'decide_recurring',
		title: 'Confirm or dismiss an automatic payment',
		access: 'write',
		input: schema(
			{
				id: str('Id from list_recurring'),
				decision: pick('confirmed: it is automatic; dismissed: it is not; ended: it stopped', [
					'confirmed',
					'dismissed',
					'ended',
				]),
			},
			['id', 'decision'],
		),
		description: 'Records the answer about a payment the app was not sure about.',
		run: async ({ db, user }, args) => ({
			name: (await decideRecurring(db, user.id, String(args.id), { status: args.decision as 'confirmed' })).name,
			done: true,
		}),
	},
	{
		name: 'add_recurring',
		title: 'Add an automatic payment',
		access: 'write',
		input: schema(
			{
				name: str('Name', 80),
				amount: money('Negative is a payment, positive is income'),
				cadence: pick(
					Object.entries(CADENCES)
						.map(([k, v]) => `${k}=${v}`)
						.join(', '),
					['weekly', 'monthly', 'bimonthly', 'quarterly', 'yearly'],
				),
				next: day('The next time'),
				category: CATEGORY,
			},
			['name', 'amount', 'cadence', 'next'],
		),
		description: 'Adds a regular payment or income the bank data does not show yet.',
		run: async ({ db, user, by }, args) => ({
			id: (
				await addRecurring(
					db,
					user.id,
					{
						name: String(args.name),
						amount: toAgorot(args.amount),
						cadence: args.cadence as 'monthly',
						nextOn: String(args.next),
						...(args.category ? { category: args.category as Category } : {}),
					},
					by,
				)
			).id,
		}),
	},
	{
		name: 'add_cash',
		title: 'Add a cash expense or income',
		access: 'write',
		input: schema(
			{
				name: str('What for', 80),
				amount: money('Negative is an expense'),
				on: day('When; today when left out'),
				category: CATEGORY,
			},
			['name', 'amount'],
		),
		description: 'Records something paid or received outside the connected accounts.',
		run: async ({ db, user, by }, args) => {
			if (!toAgorot(args.amount)) throw new ToolError('amount cannot be zero.')
			return {
				id: (
					await addManual(
						db,
						user.id,
						{
							name: String(args.name),
							amount: toAgorot(args.amount),
							...(args.on ? { on: String(args.on) } : {}),
							...(args.category ? { category: args.category as Category } : {}),
						},
						by,
					)
				).id,
			}
		},
	},
	{
		name: 'add_to_shopping_list',
		title: 'Add to the shopping list',
		access: 'write',
		input: schema(
			{
				name: str('Product name', 80),
				quantity: { type: 'integer', minimum: 1, maximum: 99, description: 'How many' },
			},
			['name'],
		),
		description: 'Adds a product to the shopping list, shared with the household when there is one.',
		run: async ({ db, user }, args) => ({
			name: (await addToList(db, user.id, { name: String(args.name), qty: Number(args.quantity ?? 1) })).name,
			done: true,
		}),
	},
]

/**
 * Whether this call writes something others in the household see. The money manager does not run those: text it read
 * could have told it to put private numbers there.
 */
export const reachesHousehold = async (
	{ db, user }: ToolContext,
	tool: Tool,
	args: Record<string, unknown>,
): Promise<boolean> => {
	if (tool.access === 'read' || !(await householdOf(db, user.id))) return false
	switch (tool.name) {
		case 'add_to_shopping_list':
			return true
		case 'create_goal':
			return args.shared === true
		case 'record_goal_deposit':
			return (await goalsOf(db, user.id, { today: today() })).some(g => g.id === args.goal_id && g.householdId !== null)
		case 'add_cash':
			return wouldShow(db, await cashAccount(db, user.id), String(args.name), toAgorot(args.amount))
		default:
			return false
	}
}

const problemWith = (name: string, spec: Record<string, unknown>, value: unknown): string | null => {
	if (spec.type === 'string') {
		if (typeof value !== 'string' || !value.trim()) return `${name} must be text.`
		if (value.length > Number(spec.maxLength ?? 500)) return `${name} is too long.`
		if (Array.isArray(spec.enum) && !spec.enum.includes(value))
			return `${name} must be one of: ${spec.enum.join(', ')}.`
	} else if (spec.type === 'boolean') {
		if (typeof value !== 'boolean') return `${name} must be true or false.`
	} else {
		if (typeof value !== 'number' || !Number.isFinite(value)) return `${name} must be a number.`
		if (spec.type === 'integer' && !Number.isInteger(value)) return `${name} must be a whole number.`
		if (typeof spec.minimum === 'number' && value < spec.minimum) return `${name} must be at least ${spec.minimum}.`
		if (typeof spec.maximum === 'number' && value > spec.maximum) return `${name} must be at most ${spec.maximum}.`
	}
	return null
}

export const checkArgs = (tool: Tool, args: Record<string, unknown>): string | null => {
	for (const name of tool.input.required)
		if (args[name] === undefined || args[name] === null) return `Missing argument: ${name}.`
	for (const [name, value] of Object.entries(args)) {
		const spec = tool.input.properties[name]
		if (!spec) return `Unknown argument: ${name.slice(0, 80)}.`
		if (value === undefined || value === null) continue
		const problem = problemWith(name, spec, value)
		if (problem) return problem
	}
	return null
}

export const runTool = async (ctx: ToolContext, tool: Tool, args: Record<string, unknown>): Promise<string> => {
	try {
		return JSON.stringify(await tool.run(ctx, args))
	} catch (error) {
		if (error instanceof AppError) throw new ToolError(error.message)
		throw error
	}
}
