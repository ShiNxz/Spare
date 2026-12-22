'use client'

import { israelDay } from 'core'
import { RefreshCw, User } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Art } from '@/components/art'
import { Button, Card, cx, Empty, Rows } from '@/components/ui'
import { relativeDay } from '@/lib/format'
import { SettingsHead } from './parts'
import { type ActorKind, type LogLine, timeOf } from './text'

const FILTERS: { value: ActorKind | null; label: string }[] = [
	{ value: null, label: 'הכל' },
	{ value: 'me', label: 'הפעולות שלי' },
	{ value: 'person', label: 'אנשים בבית' },
	{ value: 'app', label: 'אפליקציות AI' },
	{ value: 'manager', label: 'מנהל הכספים' },
	{ value: 'sync', label: 'עדכונים מהבנק' },
]
const STEP = 40

const Face = ({ who }: { who: ActorKind }) => (
	<span
		aria-hidden="true"
		className={cx(
			'flex size-10 shrink-0 items-center justify-center rounded-full text-act',
			who === 'person' ? 'bg-warn-soft text-warn' : who === 'sync' ? 'bg-good-soft text-good' : 'bg-act-soft',
		)}
	>
		{who === 'sync' ? (
			<RefreshCw size={19} />
		) : who === 'me' || who === 'person' ? (
			<User size={20} />
		) : (
			<Art name="spark" size={24} />
		)}
	</span>
)

export const ActivityLog = ({ lines, who }: { lines: LogLine[]; who: ActorKind | null }) => {
	const [shown, setShown] = useState(STEP)
	const kinds = new Set(lines.map(line => line.who))
	const list = who ? lines.filter(line => line.who === who) : lines
	const days = new Map<string, LogLine[]>()
	for (const line of list.slice(0, shown)) {
		const day = israelDay(new Date(line.at))
		days.set(day, [...(days.get(day) ?? []), line])
	}
	return (
		<>
			<SettingsHead
				title="יומן פעילות"
				sub="מי ראה את הנתונים שלך ומי שינה אותם, בחצי השנה האחרונה. מוצגות עד 200 הפעולות האחרונות."
			/>
			{kinds.size > 1 ? (
				<nav
					aria-label="סינון היומן"
					className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] py-1 lg:mx-0 lg:flex-wrap lg:px-0"
				>
					{FILTERS.filter(f => f.value === null || kinds.has(f.value) || f.value === who).map(filter => (
						<Link
							key={filter.label}
							href={filter.value ? `/settings/activity?who=${filter.value}` : '/settings/activity'}
							replace
							scroll={false}
							aria-current={filter.value === who ? 'true' : undefined}
							className={cx(
								'flex min-h-11 items-center rounded-full px-4 text-[15px] font-medium whitespace-nowrap',
								filter.value === who
									? 'bg-act text-white'
									: 'bg-white shadow-[inset_0_0_0_1.5px_var(--color-act-pale)]',
							)}
						>
							{filter.label}
						</Link>
					))}
				</nav>
			) : null}
			{list.length ? (
				[...days].map(([day, items]) => (
					<Card key={day} className="py-3!">
						<h2 className="pt-1 pb-1 font-bold">{relativeDay(day)}</h2>
						<Rows>
							{items.map(line => (
								<div key={line.id} className="flex min-h-15 items-center gap-3 py-2">
									<Face who={line.who} />
									<div className="min-w-0 flex-1">
										<p className="font-medium break-words">
											<bdi>{line.text}</bdi>
										</p>
										<p className="text-[13.5px] text-mute">
											<bdi>{line.actor}</bdi>
											{line.changed ? <span className="font-medium text-warn">, שינוי</span> : null}
										</p>
									</div>
									<time dateTime={line.at} className="num text-sm text-mute">
										{timeOf(line.at)}
									</time>
								</div>
							))}
						</Rows>
					</Card>
				))
			) : (
				<Card>
					<Empty art="doc" title={who ? 'אין פעולות כאלה' : 'היומן עוד ריק'}>
						כאן יופיעו עדכונים מהבנק, צפיות של אנשים מהבית, פעולות של אפליקציות AI והורדות של הנתונים.
					</Empty>
				</Card>
			)}
			{list.length > shown ? <Button onClick={() => setShown(n => n + STEP)}>להציג עוד</Button> : null}
		</>
	)
}
