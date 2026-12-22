import type { Api } from 'backend-api'

type Data<T extends (...args: never[]) => Promise<{ data: unknown }>> = NonNullable<Awaited<ReturnType<T>>['data']>

export type Connection = Data<Api['connections']['get']>[number]
export type RecurringData = Data<Api['recurring']['get']>
export type Item = RecurringData['items'][number]
export type Payer = RecurringData['payers'][number]
export type Overview = Data<Api['overview']['get']>
