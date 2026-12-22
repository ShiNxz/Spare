import type { Metadata } from 'next'
import { ButtonLink, Empty } from '@/components/ui'
import { OAuthConsent } from '@/components/oauth-consent'
import { requireMe, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'חיבור אפליקציה' }

/** Better Auth sends the browser here with its signed query; the API checks the signature before we show anything. */
const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const params = new URLSearchParams()
	for (const [name, value] of Object.entries(await searchParams))
		for (const v of [value].flat()) if (v !== undefined) params.append(name, v)
	const q = params.toString()
	await requireMe(`/oauth/consent?${q}`)
	const { data } = await (await serverApi()).oauth.request.get({ query: { q } })
	return (
		<main className="mx-auto flex min-h-dvh max-w-[480px] items-center px-[18px] py-8">
			{data ? (
				<OAuthConsent q={q} data={data} />
			) : (
				<Empty art="warn" title="הבקשה הזאת כבר לא תקפה" action={<ButtonLink href="/">לעמוד הבית</ButtonLink>}>
					צריך להתחיל את החיבור שוב מתוך האפליקציה.
				</Empty>
			)}
		</main>
	)
}
export default Page
