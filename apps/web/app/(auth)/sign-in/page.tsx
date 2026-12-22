import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Art, type ArtName, Disc } from '@/components/art'
import { SignIn } from '@/components/sign-in'
import { nextPath } from '@/lib/next-path'
import { getMe, one, type Search } from '@/lib/server'

export const metadata: Metadata = { title: 'כניסה' }

const AROUND: [ArtName, string][] = [
	['home', 'top-[12%] right-[10%]'],
	['tv', 'top-[16%] left-[12%]'],
	['bolt', 'top-[56%] right-[7%]'],
	['tel', 'top-[58%] left-[8%]'],
	['car', 'top-[78%] right-[26%]'],
	['gym', 'top-[79%] left-[26%]'],
]

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const next = nextPath(one((await searchParams).next))
	if (await getMe()) redirect(next)
	return (
		<main className="min-h-dvh lg:grid lg:grid-cols-2">
			<div
				aria-hidden="true"
				className="relative h-[38dvh] max-h-[330px] overflow-hidden rounded-b-[40px] bg-act lg:order-2 lg:h-auto lg:max-h-none lg:rounded-none"
			>
				<div className="absolute inset-0 mx-auto max-w-[480px] lg:my-auto lg:h-[420px]">
					<span className="absolute top-1/2 left-1/2 flex size-36 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white">
						<Art name="pig" size={104} />
					</span>
					{AROUND.map(([name, place]) => (
						<span key={name} className={`absolute flex rounded-full bg-white ${place}`}>
							<Disc name={name} size={56} />
						</span>
					))}
				</div>
			</div>
			<div className="mx-auto flex w-full max-w-[440px] flex-col justify-center px-[22px] py-8">
				<SignIn next={next} />
			</div>
		</main>
	)
}
export default Page
