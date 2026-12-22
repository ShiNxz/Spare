'use client'

import { LocateFixed, MapPin } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/components/me'
import { Button, cx, Field, Input, Sheet } from '@/components/ui'
import { clientApi, errorCode, errorText, useAct } from '@/lib/client'

type Point = { lat: number; lon: number }
type City = Point & { name: string }

const GEO_ERRORS: Record<number, string> = {
	1: 'אין הרשאה למיקום. אפשר לאשר אותה בהגדרות הדפדפן, או לבחור עיר',
	3: 'המיקום לא הגיע בזמן. אפשר לנסות שוב או לבחור עיר',
}
const inIsrael = ({ lat, lon }: Point) => lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36.5

/** Where to compare around: a saved city or address, or this moment's position, which is never saved. */
export const PlaceSheet = ({
	open,
	onClose,
	here,
	onHere,
}: {
	open: boolean
	onClose: () => void
	here: boolean
	onHere: (point: Point | null) => void
}) => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [text, setText] = useState('')
	const [cities, setCities] = useState<{ q: string; list: City[] }>({ q: '', list: [] })
	const [finding, setFinding] = useState(false)
	const [locating, setLocating] = useState(false)
	const [problem, setProblem] = useState<string | null>(null)
	const q = text.trim()

	useEffect(() => {
		if (!q) return
		let current = true
		const timer = setTimeout(async () => {
			const res = await clientApi()
				.shopping.cities.get({ query: { q: q.slice(0, 40) } })
				.catch(() => null)
			if (current) setCities({ q, list: res?.data ?? [] })
		}, 150)
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [q])

	const save = async (home: (Point & { label: string }) | null, done: string) => {
		if (!(await act(api => api.me.patch({ home }), { done }))) return
		onHere(null)
		setText('')
		setProblem(null)
		onClose()
	}
	const findAddress = async () => {
		setFinding(true)
		setProblem(null)
		const res = await clientApi()
			.shopping.geocode.post({ address: q })
			.catch(() => null)
		setFinding(false)
		if (res?.data) return save({ ...res.data, label: q.slice(0, 80) }, 'האזור נשמר')
		setProblem(
			errorCode(res?.error) === 'NOT_FOUND'
				? 'הכתובת לא נמצאה. כדאי לכתוב רחוב, מספר ועיר, או לבחור עיר'
				: errorText(res?.error),
		)
	}
	const locate = () => {
		if (!navigator.geolocation) return toast.error('הדפדפן הזה לא יודע למצוא מיקום. אפשר לבחור עיר')
		setLocating(true)
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				setLocating(false)
				const point = { lat: coords.latitude, lon: coords.longitude }
				if (!inIsrael(point)) return toast.error('המיקום הנוכחי מחוץ לישראל, ואין שם מחירים להשוות')
				onHere(point)
				onClose()
			},
			error => {
				setLocating(false)
				toast.error(GEO_ERRORS[error.code] ?? 'לא הצלחנו למצוא את המיקום. אפשר לבחור עיר')
			},
			{ timeout: 12_000, maximumAge: 60_000 },
		)
	}
	const list = q ? cities.list : []

	return (
		<Sheet open={open} onClose={onClose} title="איפה להשוות">
			<div className="flex flex-col gap-5">
				{me.home ? (
					<button
						type="button"
						onClick={() => {
							onHere(null)
							onClose()
						}}
						aria-pressed={!here}
						className={cx(
							'flex min-h-16 items-center gap-3 rounded-[20px] px-4 text-start',
							here ? 'bg-bg' : 'bg-act-soft',
						)}
					>
						<MapPin size={22} aria-hidden="true" className="shrink-0 text-act" />
						<span className="min-w-0">
							<span className="block truncate font-semibold">{me.home.label}</span>
							<span className="block text-[13.5px] text-mute">
								{me.ownHome ? 'האזור ששמור אצלי' : 'האזור של הבית המשותף'}
							</span>
						</span>
					</button>
				) : null}
				<div>
					<Button wide busy={locating} onClick={locate}>
						<LocateFixed size={20} aria-hidden="true" />
						ליד המיקום שלי עכשיו
					</Button>
					<p className="mt-2 text-sm text-mute">המיקום נשלח רק בשביל ההשוואה הזאת ולא נשמר.</p>
				</div>
				<form
					onSubmit={event => {
						event.preventDefault()
						if (q.length >= 3 && !finding) void findAddress()
					}}
					className="flex flex-col gap-2"
				>
					<Field label="עיר או כתובת לשמירה" error={problem}>
						{ids => (
							<Input
								{...ids}
								value={text}
								maxLength={120}
								autoComplete="off"
								placeholder="רחוב, מספר ועיר, או רק עיר"
								onChange={event => {
									setText(event.target.value)
									setProblem(null)
								}}
							/>
						)}
					</Field>
					{list.length ? (
						<ul
							aria-label="ערים"
							className="divide-y divide-line rounded-[18px] shadow-[inset_0_0_0_1.5px_var(--color-line)]"
						>
							{list.slice(0, 5).map(city => (
								<li key={city.name}>
									<button
										type="button"
										disabled={busy}
										onClick={() => save({ label: city.name, lat: city.lat, lon: city.lon }, 'האזור נשמר')}
										className="flex min-h-12 w-full items-center gap-3 rounded-[18px] px-4 text-start hover:bg-bg"
									>
										<MapPin size={18} aria-hidden="true" className="text-act" />
										{city.name}
									</button>
								</li>
							))}
						</ul>
					) : null}
					{q.length >= 3 && cities.q === q && !list.some(c => c.name === q) ? (
						<>
							<Button type="submit" variant="outline" busy={finding || busy}>
								לחפש את הכתובת הזאת
							</Button>
							<p className="text-sm text-mute">
								הכתובת, בלי שום פרט אחר, נשלחת לשירות המפות OpenStreetMap כדי למצוא איפה היא.
							</p>
						</>
					) : null}
				</form>
				{me.ownHome ? (
					<Button variant="quiet" busy={busy} onClick={() => save(null, 'האזור נמחק')}>
						למחוק את האזור ששמור אצלי
					</Button>
				) : null}
			</div>
		</Sheet>
	)
}
