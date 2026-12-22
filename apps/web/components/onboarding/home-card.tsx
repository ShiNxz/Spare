'use client'

import { LocateFixed, MapPin, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { clientApi, errorCode, errorText, useAct } from '@/lib/client'
import { Disc } from '../art'
import { useMe } from '../me'
import { Button, Card, Field, Input, Row, Spinner } from '../ui'

type Place = { name: string; lat: number; lon: number }

/** About a hundred metres: enough to sort shops by distance without keeping the exact house. */
const rough = (n: number) => Math.round(n * 1000) / 1000
const inIsrael = (p: { lat: number; lon: number }) => p.lat >= 29 && p.lat <= 34 && p.lon >= 34 && p.lon <= 36.5

/** The home area, for comparing supermarket prices nearby. A city is enough; a street address is optional. */
export const HomeCard = () => {
	const { me } = useMe()
	const { act, busy } = useAct()
	const [editing, setEditing] = useState(false)
	const [query, setQuery] = useState('')
	const [places, setPlaces] = useState<Place[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [waiting, setWaiting] = useState<'place' | 'address' | null>(null)
	const text = query.trim()

	useEffect(() => {
		setPlaces(null)
		if (!text || text.length > 40) return
		let gone = false
		const timer = setTimeout(async () => {
			try {
				const res = await clientApi().shopping.cities.get({ query: { q: text } })
				if (gone) return
				if (res.error) setError(errorText(res.error))
				else setPlaces(res.data)
			} catch {
				if (!gone) setError('אין חיבור לשרת. אפשר לנסות שוב')
			}
		}, 250)
		return () => {
			gone = true
			clearTimeout(timer)
		}
	}, [text])

	const save = async (place: Place) => {
		const home = { label: place.name.slice(0, 80), lat: rough(place.lat), lon: rough(place.lon) }
		if (!(await act(api => api.me.patch({ home }), { done: 'האזור נשמר' }))) return
		setQuery('')
		setEditing(false)
	}
	const locate = () => {
		if (!('geolocation' in navigator)) return setError('הדפדפן לא יודע למצוא מיקום. אפשר לחפש עיר')
		setError(null)
		setWaiting('place')
		navigator.geolocation.getCurrentPosition(
			({ coords }) => {
				setWaiting(null)
				const here = { name: 'המיקום שלי', lat: coords.latitude, lon: coords.longitude }
				if (inIsrael(here)) void save(here)
				else setError('המיקום מחוץ לישראל. אפשר לחפש עיר')
			},
			reason => {
				setWaiting(null)
				setError(
					reason.code === reason.PERMISSION_DENIED
						? 'אין הרשאה למיקום. אפשר לחפש עיר'
						: 'המיקום לא נמצא. אפשר לחפש עיר',
				)
			},
			{ timeout: 15_000, maximumAge: 600_000 },
		)
	}
	const findAddress = async () => {
		setError(null)
		setWaiting('address')
		try {
			const res = await clientApi().shopping.geocode.post({ address: text })
			if (res.data) return await save({ name: text, ...res.data })
			setError(
				errorCode(res.error) === 'NOT_FOUND'
					? 'הכתובת לא נמצאה. אפשר לנסות רחוב ועיר, או רק עיר'
					: errorText(res.error),
			)
		} catch {
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		} finally {
			setWaiting(null)
		}
	}

	if (me.home && !editing)
		return (
			<Card>
				<Row
					start={<Disc name="cart" />}
					title={me.home.label}
					sub="כאן נשווה מחירים בסופרים"
					end={
						<span className="flex">
							<Button size="sm" variant="quiet" onClick={() => setEditing(true)}>
								לשנות
							</Button>
							{me.ownHome ? (
								<Button
									size="sm"
									variant="quiet"
									disabled={busy}
									onClick={() => act(api => api.me.patch({ home: null }), { done: 'האזור נמחק' })}
								>
									למחוק
								</Button>
							) : null}
						</span>
					}
				/>
			</Card>
		)
	return (
		<Card>
			<div className="mb-3 flex items-center gap-3">
				<Disc name="cart" />
				<div>
					<h2 className="text-lg leading-tight font-bold">איפה עושים קניות?</h2>
					<p className="text-[15px] text-mute">לא חובה. כך נשווה מחירים בסופרים קרובים</p>
				</div>
			</div>
			<form
				onSubmit={event => {
					event.preventDefault()
					const first = places?.[0]
					if (first && !busy) void save(first)
				}}
			>
				<Field label="עיר או כתובת" error={error}>
					{ids => (
						<div className="relative">
							<Search
								size={20}
								aria-hidden="true"
								className="pointer-events-none absolute inset-y-0 right-4 my-auto text-mute"
							/>
							<Input
								{...ids}
								type="search"
								autoComplete="off"
								maxLength={120}
								value={query}
								onChange={event => {
									setQuery(event.target.value)
									setError(null)
								}}
								className="ps-12"
							/>
						</div>
					)}
				</Field>
			</form>
			{text ? (
				<ul className="mt-2" aria-label="תוצאות">
					{places?.slice(0, 5).map(place => (
						<li key={`${place.name}${place.lat}`}>
							<button
								type="button"
								disabled={busy}
								onClick={() => void save(place)}
								className="flex min-h-12 w-full items-center gap-2.5 rounded-2xl px-2 text-start font-medium hover:bg-bg"
							>
								<MapPin size={18} aria-hidden="true" className="text-act" />
								{place.name}
							</button>
						</li>
					))}
					{places && !places.length ? (
						<li className="px-2 py-2 text-[15px] text-mute">אין עיר או יישוב בשם הזה</li>
					) : null}
					{places && text.length >= 3 && (!places.length || /\d/.test(text)) ? (
						<li>
							<Button size="sm" className="mt-1" busy={waiting === 'address'} disabled={busy} onClick={findAddress}>
								לחפש ככתובת
							</Button>
							<p className="mt-1.5 text-sm text-mute">הכתובת תישלח לחיפוש של OpenStreetMap, בלי שום פרט אחר</p>
						</li>
					) : null}
				</ul>
			) : null}
			<div className="mt-3 flex flex-wrap gap-2">
				<Button size="sm" disabled={busy || waiting !== null} onClick={locate}>
					{waiting === 'place' ? <Spinner size={18} /> : <LocateFixed size={18} aria-hidden="true" />}
					לפי המיקום שלי
				</Button>
				{editing ? (
					<Button size="sm" variant="quiet" onClick={() => setEditing(false)}>
						ביטול
					</Button>
				) : null}
			</div>
		</Card>
	)
}
