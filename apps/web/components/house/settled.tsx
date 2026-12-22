'use client'

import { Card, CardHead } from '@/components/ui'
import { useAct } from '@/lib/client'
import { SettleHistory } from './settle'
import type { House, Person } from './types'

export const HouseSettled = ({ house, people }: { house: House; people: Person[] }) => {
	const { act, busy } = useAct()
	if (!house.settlements.length) return null
	return (
		<Card>
			<CardHead title="העברות שכבר נרשמו" />
			<SettleHistory
				list={house.settlements}
				people={people}
				act={act}
				busy={busy}
				remove={id => api => api.household.settlements({ id }).delete()}
			/>
		</Card>
	)
}
