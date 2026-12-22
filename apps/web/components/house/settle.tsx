'use client'

import { formatIls } from 'core'
import { ArrowLeft, Copy, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/art'
import {
	AmountInput,
	Button,
	Confirm,
	Field,
	IconButton,
	Money,
	Notice,
	Row,
	Rows,
	Select,
	Sheet,
} from '@/components/ui'
import type { useAct } from '@/lib/client'
import { relativeDay } from '@/lib/format'
import { copyText } from './share-link'
import { nameOf, type Person } from './types'

export interface Payment {
	from: string
	to: string
	amount: number
}
type Act = ReturnType<typeof useAct>['act']

const Face = ({ person, size = 40 }: { person: Person | undefined; size?: number }) => (
	<Avatar name={person?.name ?? '?'} index={person?.index} size={size} />
)

/** Who gives whom how much, in words: neutral to anyone's gender. */
export const transferLine = (people: readonly Person[], { from, to }: { from: string; to: string }) => {
	const giver = people.find(p => p.id === from)
	const taker = people.find(p => p.id === to)
	if (taker?.me) return `מגיע לך מ${giver?.name ?? 'מישהו'}`
	if (giver?.me) return `נשאר לך להעביר ל${taker?.name ?? 'מישהו'}`
	return `${giver?.name ?? 'מישהו'} צריך להעביר ל${taker?.name ?? 'מישהו'}`
}

const SettleForm = ({
	people,
	start,
	where,
	save,
	busy,
}: {
	people: readonly Person[]
	start: Payment
	where: string
	save: (payment: Payment) => void
	busy: boolean
}) => {
	const [from, setFrom] = useState(start.from)
	const [to, setTo] = useState(start.to)
	const [amount, setAmount] = useState<number | null>(start.amount || null)
	const giver = people.find(p => p.id === from)
	const taker = people.find(p => p.id === to)
	const same = from === to
	const other = giver?.me ? taker : giver
	const note = amount
		? giver?.me
			? `היי ${other?.name ?? ''}, העברתי לך ${formatIls(amount, true)} עבור ${where}.`
			: `היי ${other?.name ?? ''}, לפי החשבון של ${where} נשאר להעביר ${taker?.me ? 'לי' : `ל${taker?.name ?? ''}`} ${formatIls(amount, true)}. אפשר בביט או בפייבוקס, תודה.`
		: ''
	const options = people.map(p => (
		<option key={p.id} value={p.id}>
			{p.me ? `${p.name} (אני)` : p.name}
		</option>
	))
	return (
		<form
			className="flex flex-col gap-4"
			onSubmit={event => {
				event.preventDefault()
				if (amount && !same) save({ from, to, amount })
			}}
		>
			<div aria-hidden="true" className="flex items-center justify-center gap-4 py-1">
				<Face person={giver} size={64} />
				<ArrowLeft className="text-act" size={28} />
				<Face person={taker} size={64} />
			</div>
			<div className="grid grid-cols-2 gap-3">
				<Field label="מי העביר">
					{ids => (
						<Select {...ids} value={from} onChange={event => setFrom(event.target.value)}>
							{options}
						</Select>
					)}
				</Field>
				<Field label="למי" error={same ? 'צריך לבחור אדם אחר' : null}>
					{ids => (
						<Select {...ids} value={to} onChange={event => setTo(event.target.value)}>
							{options}
						</Select>
					)}
				</Field>
			</div>
			<Field label="כמה" hint="אפשר לרשום גם העברה חלקית, השאר יישאר פתוח">
				{ids => <AmountInput {...ids} value={amount} onChange={setAmount} />}
			</Field>
			<Notice art="swap">
				כאן רק רושמים שהכסף עבר. האפליקציה לא מעבירה כסף, את ההעברה עצמה עושים בביט, בפייבוקס או בבנק.
			</Notice>
			<Button type="submit" variant="primary" size="lg" busy={busy} disabled={!amount || same}>
				לרשום שהכסף עבר
			</Button>
			{note && !same && (giver?.me || taker?.me) ? (
				<Button variant="quiet" onClick={() => copyText(note, 'ההודעה הועתקה')}>
					<Copy size={18} aria-hidden="true" />
					להעתיק הודעה ל{other?.name}
				</Button>
			) : null}
		</form>
	)
}

/** Writes down that money passed between two people. */
export const SettleSheet = ({
	start,
	onClose,
	...form
}: {
	start: Payment | null
	onClose: () => void
	people: readonly Person[]
	where: string
	save: (payment: Payment) => void
	busy: boolean
}) => (
	<Sheet open={start !== null} onClose={onClose} title="סגירת חשבון">
		{start ? <SettleForm start={start} {...form} /> : null}
	</Sheet>
)

export interface Settled {
	id: string
	fromId: string
	toId: string
	amount: number
	on: string
	/** False: from before one of the two left, so it no longer changes the balance. */
	counts?: boolean
	/** Written by the app: the money had passed through someone who left. */
	through?: boolean
}
const FIRST = 5

/** What was already passed, newest first. A mistake can be taken back, which opens the debt again. */
export const SettleHistory = ({
	list,
	people,
	remove,
	act,
	busy,
}: {
	list: readonly Settled[]
	people: readonly Person[]
	remove: (id: string) => Parameters<Act>[0]
	act: Act
	busy: boolean
}) => {
	const [all, setAll] = useState(false)
	const [going, setGoing] = useState<Settled | null>(null)
	const find = (id: string) => people.find(p => p.id === id)
	return (
		<>
			<Rows>
				{(all ? list : list.slice(0, FIRST)).map(item => (
					<Row
						key={item.id}
						start={
							<span aria-hidden="true" className="flex">
								<Face person={find(item.fromId)} size={34} />
								<span className="-ms-2.5">
									<Face person={find(item.toId)} size={34} />
								</span>
							</span>
						}
						title={`${nameOf(people, item.fromId)} ל${find(item.toId)?.me ? 'י' : nameOf(people, item.toId)}`}
						sub={`${relativeDay(item.on)}${item.through ? ', עבר דרך מי שיצא מהבית' : ''}${item.counts === false ? ', מלפני יציאה מהבית ולכן לא נספר' : ''}`}
						end={
							<span className="flex items-center gap-1">
								<Money value={item.amount} exact className="font-bold" />
								<IconButton label="לבטל את הרישום" className="-me-2.5 text-mute" onClick={() => setGoing(item)}>
									<Trash2 size={18} />
								</IconButton>
							</span>
						}
					/>
				))}
			</Rows>
			{list.length > FIRST && !all ? (
				<Button variant="quiet" wide onClick={() => setAll(true)}>
					להציג את כל {list.length} ההעברות
				</Button>
			) : null}
			<Confirm
				open={going !== null}
				onClose={() => setGoing(null)}
				title="לבטל את הרישום"
				yes="לבטל את הרישום"
				danger
				busy={busy}
				onYes={async () => {
					if (going && (await act(remove(going.id), { done: 'הרישום בוטל' }))) setGoing(null)
				}}
			>
				{going?.counts === false
					? 'הרישום יימחק מהרשימה. החשבון ביניכם לא ישתנה.'
					: 'הסכום יחזור להיות פתוח ביניכם. שום כסף לא זז.'}
			</Confirm>
		</>
	)
}
