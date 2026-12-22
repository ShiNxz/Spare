'use client'

import type { Cycle } from 'core'
import { MapPin, Minus, Plus, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useMe } from '@/components/me'
import {
	AmountInput,
	Button,
	Card,
	CardHead,
	Field,
	IconButton,
	Input,
	Segmented,
	Select,
	Spinner,
	Switch,
} from '@/components/ui'
import { clientApi, errorCode, errorText, useAct } from '@/lib/client'
import { dayMonth, plural } from '@/lib/format'
import { SettingsHead } from './parts'
import { phoneText } from './text'

const NameCard = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [name, setName] = useState(me.name)
	const clean = name.trim()
	return (
		<Card>
			<CardHead title="מי אני" />
			<form
				className="flex flex-col gap-4"
				onSubmit={event => {
					event.preventDefault()
					if (clean) void act(api => api.me.patch({ name: clean }), { done: 'השם נשמר' })
				}}
			>
				<Field label="שם" hint="כך רואים אותך בבית המשותף ובקבוצות">
					{ids => (
						<Input
							{...ids}
							value={name}
							maxLength={80}
							autoComplete="given-name"
							onChange={event => setName(event.target.value)}
						/>
					)}
				</Field>
				{me.phone ? (
					<div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 rounded-[18px] bg-bg px-4 py-2.5">
						<span className="font-semibold">טלפון</span>
						<span className="num">{phoneText(me.phone)}</span>
						<span className="w-full text-sm text-mute">זה המספר שנכנסים איתו. אי אפשר להחליף אותו.</span>
					</div>
				) : null}
				{clean && clean !== me.name ? (
					<Button type="submit" variant="primary" busy={busy}>
						לשמור
					</Button>
				) : null}
			</form>
		</Card>
	)
}

const MonthCard = ({ startDay, cycle }: { startDay: number; cycle: Cycle }) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const { settings } = me
	const [start, setStart] = useState(settings.monthStart)
	const [day, setDay] = useState(settings.monthStartDay)
	const changed = start !== settings.monthStart || day !== settings.monthStartDay
	return (
		<Card>
			<CardHead title="מתי מתחיל החודש" />
			<div className="flex flex-col gap-4">
				<Segmented
					label="מתי מתחיל החודש"
					value={start}
					onChange={setStart}
					options={[
						{ value: 'fixed', label: 'ביום קבוע' },
						{ value: 'salary', label: 'עם המשכורת' },
					]}
				/>
				<Field
					label={start === 'fixed' ? 'היום בחודש' : 'עד שנזהה משכורת'}
					hint={
						start === 'fixed'
							? 'תקציבים, סיכומים ו"כמה יישאר" נספרים מהיום הזה'
							: 'היום שבו המשכורת בדרך כלל נכנסת נקבע לבד לפי התנועות. עד שיש משכורת קבועה, משתמשים ביום הזה'
					}
				>
					{ids => (
						<Select {...ids} value={day} onChange={event => setDay(Number(event.target.value))}>
							{Array.from({ length: 28 }, (_, i) => (
								<option key={i} value={i + 1}>
									{i + 1} לחודש
								</option>
							))}
						</Select>
					)}
				</Field>
				<p className="rounded-[18px] bg-act-soft px-4 py-3 text-[15px]">
					{settings.monthStart === 'salary' ? `לפי המשכורת, החודש מתחיל ב-${startDay}. ` : ''}
					החודש הנוכחי: {dayMonth(cycle.start)} עד {dayMonth(cycle.end)}
				</p>
				{changed ? (
					<Button
						variant="primary"
						busy={busy}
						onClick={() =>
							void act(api => api.me.patch({ monthStart: start, monthStartDay: day }), { done: 'תחילת החודש נשמרה' })
						}
					>
						לשמור
					</Button>
				) : null}
			</div>
		</Card>
	)
}

type FloorMode = 'zero' | 'above' | 'below'
const modeOf = (floor: number): FloorMode => (floor === 0 ? 'zero' : floor > 0 ? 'above' : 'below')

const FloorCard = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const { floor, emergencyMonths } = me.settings
	const [mode, setMode] = useState<FloorMode>(modeOf(floor))
	const [amount, setAmount] = useState<number | null>(floor ? Math.abs(floor) : null)
	const [months, setMonths] = useState(emergencyMonths)
	const next = mode === 'zero' ? 0 : amount === null ? null : mode === 'above' ? amount : -amount
	const changed = next !== floor || months !== emergencyMonths
	const missing = mode !== 'zero' && !amount
	return (
		<Card>
			<CardHead title="מרווח ביטחון" />
			<div className="flex flex-col gap-5">
				<div className="flex flex-col gap-3">
					<p>
						<span className="block font-semibold">מתי להתריע על היתרה בבנק</span>
						<span className="text-sm text-mute">לפי התחזית, עוד לפני שזה קורה</span>
					</p>
					<Segmented
						label="מתי להתריע על היתרה בבנק"
						value={mode}
						onChange={setMode}
						options={[
							{ value: 'above', label: 'נשאר מעט' },
							{ value: 'zero', label: 'במינוס' },
							{ value: 'below', label: 'מינוס גדול' },
						]}
					/>
					{mode === 'zero' ? (
						<p className="text-[15px] text-mute">נתריע כשהיתרה צפויה לרדת מתחת לאפס.</p>
					) : (
						<Field
							label={mode === 'above' ? 'להתריע כשיישאר פחות מ-' : 'להתריע כשהמינוס יעבור את'}
							hint={mode === 'above' ? undefined : 'מתאים כשיש מסגרת אשראי ומינוס קטן הוא רגיל'}
						>
							{ids => <AmountInput {...ids} value={amount} onChange={setAmount} placeholder="1000" />}
						</Field>
					)}
				</div>
				<div className="h-px bg-line" />
				<div className="flex items-center gap-3">
					<div className="flex-1">
						<p className="font-semibold">קרן חירום</p>
						<p className="text-sm text-mute">
							{`יעד של ${plural(months, 'חודש אחד', 'חודשים')} של הוצאות. לפי זה נציע כמה לשים בצד.`}
						</p>
					</div>
					<div role="group" aria-label="חודשים בקרן החירום" className="flex items-center gap-1">
						<IconButton
							label="חודש פחות"
							disabled={months <= 1}
							onClick={() => setMonths(m => m - 1)}
							className="bg-act-soft"
						>
							<Minus size={20} />
						</IconButton>
						<output className="num w-9 text-center text-xl font-bold" aria-live="polite">
							{months}
						</output>
						<IconButton
							label="עוד חודש"
							disabled={months >= 24}
							onClick={() => setMonths(m => m + 1)}
							className="bg-act-soft"
						>
							<Plus size={20} />
						</IconButton>
					</div>
				</div>
				{changed ? (
					<Button
						variant="primary"
						busy={busy}
						disabled={missing}
						onClick={() =>
							next !== null && void act(api => api.me.patch({ floor: next, emergencyMonths: months }), { done: 'נשמר' })
						}
					>
						לשמור
					</Button>
				) : null}
			</div>
		</Card>
	)
}

type Place = { name: string; lat: number; lon: number }

const HomeCard = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [query, setQuery] = useState('')
	const [found, setFound] = useState<Place[] | null>(null)
	const [searching, setSearching] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const last = useRef('')
	const [editing, setEditing] = useState(!me.home)

	useEffect(() => {
		const q = query.trim()
		last.current = q
		setError(null)
		if (!q) return setFound(null)
		const timer = setTimeout(async () => {
			const res = await clientApi()
				.shopping.cities.get({ query: { q: q.slice(0, 40) } })
				.catch(() => null)
			if (last.current === q) setFound(res?.data ?? [])
		}, 200)
		return () => clearTimeout(timer)
	}, [query])

	const save = async (home: { label: string; lat: number; lon: number } | null) => {
		const done = await act(api => api.me.patch({ home }), { done: home ? 'האזור נשמר' : 'האזור נמחק' })
		if (!done) return
		setQuery('')
		setEditing(home === null)
	}
	const findAddress = async () => {
		const address = query.trim()
		setSearching(true)
		setError(null)
		try {
			const res = await clientApi().shopping.geocode.post({ address })
			if (res.error)
				setError(errorCode(res.error) === 'NOT_FOUND' ? 'לא מצאנו את הכתובת. אפשר לבחור רק עיר' : errorText(res.error))
			else await save({ label: address.slice(0, 80), lat: res.data.lat, lon: res.data.lon })
		} catch {
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		} finally {
			setSearching(false)
		}
	}

	return (
		<Card>
			<CardHead title="אזור לקניות בסופר" />
			<p className="-mt-1 mb-4 text-[15px] text-mute">
				לפי האזור הזה משווים מחירים של רשימת הקניות בסניפים קרובים, עד 15 ק״מ.
			</p>
			{me.home ? (
				<div className="flex items-center gap-2 rounded-[18px] bg-act-soft py-1.5 ps-4 pe-2">
					<MapPin size={20} aria-hidden="true" className="shrink-0 text-act" />
					<div className="min-w-0 flex-1 py-1">
						<p className="truncate font-semibold">{me.home.label}</p>
						{me.ownHome ? null : <p className="text-sm text-mute">לפי הבית המשותף</p>}
					</div>
					{editing ? null : (
						<Button size="sm" variant="quiet" onClick={() => setEditing(true)}>
							לשנות
						</Button>
					)}
					{me.ownHome ? (
						<IconButton
							label="למחוק את האזור"
							disabled={busy}
							onClick={() => void save(null)}
							className="bg-transparent"
						>
							<X size={20} />
						</IconButton>
					) : null}
				</div>
			) : null}
			{editing ? (
				<div className="mt-3 flex flex-col gap-2">
					<Field label="עיר או כתובת" error={error}>
						{ids => (
							<Input
								{...ids}
								type="search"
								autoComplete="off"
								placeholder="למשל: רמת גן"
								maxLength={120}
								value={query}
								onChange={event => setQuery(event.target.value)}
							/>
						)}
					</Field>
					{found?.length ? (
						<ul className="flex flex-col">
							{found.map(place => (
								<li key={`${place.name}${place.lat}`}>
									<button
										type="button"
										disabled={busy}
										onClick={() => void save({ label: place.name, lat: place.lat, lon: place.lon })}
										className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-start font-medium hover:bg-bg"
									>
										<MapPin size={18} aria-hidden="true" className="text-act" />
										{place.name}
									</button>
								</li>
							))}
						</ul>
					) : null}
					{query.trim().length >= 3 && found && !found.some(p => p.name === query.trim()) ? (
						<>
							<Button onClick={() => void findAddress()} disabled={searching || busy}>
								{searching ? <Spinner size={18} /> : <Search size={18} aria-hidden="true" />}
								לחפש כתובת מדויקת
							</Button>
							<p className="text-sm text-mute">חיפוש כתובת נשלח ל-OpenStreetMap, בלי השם ובלי שום פרט אחר.</p>
						</>
					) : null}
				</div>
			) : null}
		</Card>
	)
}

const HideCard = () => {
	const { hidden, toggleHidden } = useMe()
	return (
		<Card>
			<Switch
				checked={hidden}
				onChange={toggleHidden}
				label="להסתיר סכומים"
				hint="הסכומים מטושטשים בכל המסכים, עד שמציגים אותם שוב. נוח כשמישהו מסתכל מהצד."
			/>
		</Card>
	)
}

export const ProfileSettings = (props: { startDay: number; cycle: Cycle }) => (
	<>
		<SettingsHead title="פרופיל והחודש שלי" />
		<NameCard />
		<MonthCard {...props} />
		<FloorCard />
		<HomeCard />
		<HideCard />
	</>
)
