import { redirect } from 'next/navigation'

/** The old address of the automatic payments: alerts and notifications already sent still point here. */
const Page = async ({ params }: { params: Promise<{ rest?: string[] }> }) => {
	const id = (await params).rest?.[0]
	redirect(id ? `/recurring/${encodeURIComponent(id)}` : '/recurring')
}
export default Page
