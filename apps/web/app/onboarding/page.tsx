import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { MeProvider } from '@/components/me'
import { BankStep } from '@/components/onboarding/bank-step'
import { FoundStep } from '@/components/onboarding/found-step'
import { stepHref } from '@/components/onboarding/frame'
import { NameStep } from '@/components/onboarding/name-step'
import { ResultStep } from '@/components/onboarding/result-step'
import { ScanStep } from '@/components/onboarding/scan-step'
import { must, one, requireMe, type Search, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'התחלה' }

/** A read that ended this recently may still be having its automatic payments looked for. */
const FRESH_MS = 45_000

const StepBody = async ({ step, demo }: { step: number; demo: boolean }) => {
	const api = await serverApi()
	if (step === 1) return <NameStep />
	const connections = must(await api.connections.get(), '/onboarding')
	if (step === 2) return <BankStep connections={connections} />
	if (step === 3) {
		if (!connections.length) redirect(stepHref(2))
		const { items } = must(await api.recurring.get(), '/onboarding')
		return <ScanStep connections={connections} items={items} />
	}
	if (step === 4) {
		const [recurring, overview] = await Promise.all([api.recurring.get(), api.overview.get()])
		const { items, payers } = must(recurring, '/onboarding')
		const reading = connections.some(
			c =>
				c.status === 'syncing' ||
				(c.status === 'ok' && c.lastSyncAt && Date.now() - Date.parse(c.lastSyncAt) < FRESH_MS),
		)
		return (
			<FoundStep
				items={items}
				payers={payers}
				startDay={must(overview, '/onboarding').startDay}
				connected={connections.length > 0}
				searched={connections.length > 0 || demo}
				reading={reading}
			/>
		)
	}
	return <ResultStep overview={must(await api.overview.get(), '/onboarding')} />
}

const Page = async ({ searchParams }: { searchParams: Promise<Search> }) => {
	const raw = one((await searchParams).step)
	const step = raw && /^[1-5]$/.test(raw) ? Number(raw) : null
	const me = await requireMe(step ? stepHref(step) : '/onboarding')
	if (me.onboarded && !step) redirect('/')
	const introduced = !!me.name && me.terms
	if (!step) redirect(stepHref(!introduced ? 1 : me.connections ? 3 : 2))
	// Nothing is connected or read before the terms are agreed to.
	if (step > 1 && !introduced && !me.onboarded) redirect(stepHref(1))
	return (
		<MeProvider me={me}>
			<StepBody step={step} demo={me.demo} />
		</MeProvider>
	)
}
export default Page
