import type { Api } from 'backend-api'

type Data<T extends (...args: never[]) => Promise<{ data: unknown }>> = NonNullable<Awaited<ReturnType<T>>['data']>
export type GroupLine = Data<Api['groups']['get']>[number]
export type Group = Data<ReturnType<Api['groups']>['get']>
export type GroupMember = Group['members'][number]
export type Expense = Group['expenses'][number]
