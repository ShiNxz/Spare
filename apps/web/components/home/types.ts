import type { Api } from 'backend-api'

type Data<T> = T extends (...args: never[]) => Promise<{ data: infer D }> ? NonNullable<D> : never
export type Overview = Data<Api['overview']['get']>
export type RecurringList = Data<Api['recurring']['get']>
export type RecurringItem = RecurringList['items'][number]
export type SamePayment = Data<Api['same']['get']>[number]
export type Account = Data<Api['accounts']['get']>[number]
export type Connection = Data<Api['connections']['get']>[number]
export type BudgetLine = Data<Api['budgets']['get']>['lines'][number]
export type Goal = Data<Api['goals']['get']>['goals'][number]
export type Household = Data<Api['household']['get']>['household']
export type Transaction = Data<Api['transactions']['get']>['rows'][number]
export type Month = Data<Api['trends']['get']>[number]
export type Alert = Data<Api['alerts']['get']>[number]
export type Calendar = Data<Api['calendar']['get']>
