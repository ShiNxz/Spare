import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { cache } from 'react'
import { GroupBalance } from '@/components/groups/balance'
import { Expenses } from '@/components/groups/expenses'
import { GroupSettings, Members } from '@/components/groups/members'
import { PageHead } from '@/components/ui'
import { plural } from '@/lib/format'
import { must, serverApi } from '@/lib/server'

type Props = { params: Promise<{ id: string }> }
const read = cache(async (id: string) => (await serverApi()).groups({ id }).get())

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => ({
	title: (await read((await params).id)).data?.name ?? 'קבוצה',
})

const Page = async ({ params }: Props) => {
	const { id } = await params
	const group = must(await read(id), `/groups/${id}`)
	return (
		<div className="flex flex-col gap-4">
			<div className="flex items-center gap-2">
				<Link
					href="/groups"
					aria-label="חזרה לקבוצות"
					className="-ms-2 flex size-11 shrink-0 items-center justify-center rounded-full text-act hover:bg-act-soft"
				>
					<ArrowRight size={24} />
				</Link>
				<div className="min-w-0 flex-1">
					<PageHead title={group.name} sub={plural(group.members.length, 'אדם אחד', 'אנשים')}>
						<GroupSettings group={group} />
					</PageHead>
				</div>
			</div>
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
				<div className="flex min-w-0 flex-col gap-4 lg:order-2">
					<GroupBalance group={group} />
				</div>
				<div className="flex min-w-0 flex-col gap-4 lg:order-1">
					<Expenses group={group} />
					<Members group={group} />
				</div>
			</div>
		</div>
	)
}
export default Page
