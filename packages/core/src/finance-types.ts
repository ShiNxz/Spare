import type { Day } from './dates'
import type { Cadence, Category, IncomeKind, RecurringStatus, TxKind } from './vocab'

/** A transaction as the pure rules see it. */
export interface Tx {
	id: string
	accountId: string
	/** `card` purchases reach the bank on `chargedOn`; everything else moves on `bookedOn`. */
	accountKind: 'bank' | 'card' | 'savings' | 'cash'
	bookedOn: Day
	chargedOn: Day
	amount: number
	description: string
	merchantKey: string
	category: Category
	kind: TxKind
	incomeKind: IncomeKind | null
	installmentNumber: number | null
	installmentTotal: number | null
	pending?: boolean
}

export interface Recurring {
	key: string
	name: string
	merchantKey: string
	accountId: string | null
	accountKind: Tx['accountKind'] | null
	category: Category
	cadence: Cadence
	/** Signed, like a transaction: the typical amount. */
	amount: number
	minAmount: number
	maxAmount: number
	variable: boolean
	dayOfMonth: number
	firstOn: Day
	lastOn: Day
	nextOn: Day
	/** The last charge's day when it is known (installments). */
	endsOn: Day | null
	seen: number
	/** 0 to 1. Under ASK_BELOW the app asks instead of deciding. */
	confidence: number
	incomeKind: IncomeKind | null
	status?: RecurringStatus
}
