'use client'

import { homeParts, settle, type SplitMode, splitByWeights, sumOf } from 'core'
import { useState } from 'react'
import { Avatar } from '@/components/art'
import { Button, Card, Field, Input, Money, Segmented } from '@/components/ui'
import { useAct } from '@/lib/client'
import { dayMonth } from '@/lib/format'
import { transferLine } from './settle'
import { type House, type Person, tintOf } from './types'

const MODES = [
	{ value: 'equal', label: 'שווה בשווה' },
	{ value: 'income', label: 'לפי הכנסה' },
	{ value: 'custom', label: 'לפי אחוזים' },
] as const satisfies readonly { value: SplitMode; label: string }[]

/** How the home splits, with what each choice would mean before it is saved. */
export const Split = ({ house, people, month }: { house: House; people: Person[]; month: string }) => {
	const { act, busy } = useAct()
	const saved = splitByWeights(
		100,
		house.members.map(m => m.weight),
	)
	const [mode, setMode] = useState<SplitMode>(house.splitMode)
	const [custom, setCustom] = useState<number[]>(saved)
	const { members, incomeShares } = house

	const known = mode !== 'income' || incomeShares !== null
	const weights = members.map((m, i) => ({
		id: m.id,
		weight:
			mode === 'custom'
				? (custom[i] ?? 0)
				: mode === 'income' && incomeShares
					? (incomeShares.find(s => s.id === m.id)?.share ?? 0)
					: 1,
	}))
	const total = sumOf(weights.map(w => w.weight))
	const adds = mode !== 'custom' || total === 100
	const changed = mode !== house.splitMode || (mode === 'custom' && custom.some((n, i) => n !== saved[i]))

	const within = (ids: readonly string[]) => weights.filter(w => ids.includes(w.id))
	const share: Record<string, number> = Object.fromEntries(members.map(m => [m.id, 0]))
	for (const row of house.month) {
		const parts = homeParts({ payer: row.userId, amount: -row.amount, parts: row.parts, among: row.among }, weights)
		for (const [id, part] of Object.entries(parts)) share[id] = (share[id] ?? 0) + part
	}
	const net = { ...house.open.base }
	for (const { ids, amount } of [{ ids: members.map(m => m.id), amount: house.open.pool }, ...house.open.earlier]) {
		const some = within(ids)
		const parts = splitByWeights(
			amount,
			some.map(w => w.weight),
		)
		for (const [i, w] of some.entries()) net[w.id] = (net[w.id] ?? 0) - (parts[i] ?? 0)
	}
	const after = settle(net)

	const setPart = (i: number, value: number) => {
		const next = Math.min(100, Math.max(0, Math.round(value) || 0))
		setCustom(now =>
			now.length === 2 ? now.map((_n, j) => (j === i ? next : 100 - next)) : now.map((n, j) => (j === i ? next : n)),
		)
	}
	const mine = members.find(m => m.me)
	const waiting = members.filter(m => !m.incomeOk)
	const others = waiting.filter(m => !m.me)
	const agree = (incomeOk: boolean) =>
		act(api => api.household.patch({ incomeOk }), { done: incomeOk ? 'האישור נשמר' : 'האישור בוטל' })
	const save = () =>
		act(
			api =>
				api.household.patch({
					splitMode: mode,
					...(mode === 'income' ? { incomeOk: true } : {}),
					...(mode === 'custom' ? { weights: Object.fromEntries(members.map((m, i) => [m.id, custom[i] ?? 0])) } : {}),
				}),
			{ done: 'החלוקה נשמרה' },
		)

	return (
		<Card className="relative mx-2 -mt-16 sm:mx-4" label="איך מחלקים">
			<Segmented label="איך מחלקים" value={mode} options={MODES} onChange={setMode} />
			{mode === 'custom' && members.length === 2 ? (
				<label className="mt-4 block">
					<span className="sr-only">כמה אחוזים על {members[0]?.name}</span>
					<input
						type="range"
						min={0}
						max={100}
						value={custom[0] ?? 50}
						aria-valuetext={`${members[0]?.name} ${custom[0]} אחוז, ${members[1]?.name} ${custom[1]} אחוז`}
						onChange={event => setPart(0, Number(event.target.value))}
						className="h-11 w-full cursor-pointer accent-act"
					/>
				</label>
			) : null}
			{mode === 'custom' && members.length > 2 ? (
				<div className="mt-4 grid grid-cols-2 gap-3">
					{members.map((m, i) => (
						<Field key={m.id} label={`${m.name}, באחוזים`}>
							{ids => (
								<Input
									{...ids}
									inputMode="numeric"
									value={String(custom[i] ?? 0)}
									onChange={event => setPart(i, Number(event.target.value.replace(/\D/g, '')))}
								/>
							)}
						</Field>
					))}
				</div>
			) : null}
			<p className="mt-4 text-[15px] text-mute">מה שהוצאתם יחד, {month}</p>
			<ul className="mt-2 grid grid-cols-2 gap-3">
				{members.map((m, i) => (
					<li key={m.id} className="rounded-[20px] p-3.5" style={{ background: tintOf(i) }}>
						<p className="flex items-center gap-2 font-bold">
							<Avatar name={m.name} index={i} size={28} />
							<span className="truncate">{m.name}</span>
						</p>
						<p className="mt-2 text-[26px] font-extrabold leading-tight">
							<span className="num">{Math.round(((weights[i]?.weight ?? 0) / (total || 1)) * 100)}%</span>
						</p>
						<dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 text-sm">
							<dt>החלק</dt>
							<dd className="text-end font-semibold">
								<Money value={share[m.id] ?? 0} />
							</dd>
							<dt>שולם</dt>
							<dd className="text-end font-semibold">
								<Money value={m.paid} />
							</dd>
						</dl>
					</li>
				))}
			</ul>
			{mode === 'income' ? (
				<div className="mt-3 flex flex-col gap-2 text-[15px]">
					{waiting.length ? (
						<p role="status">
							מהאחוזים אפשר להעריך כמה כל אחד מרוויח, לכן זה מתחיל רק אחרי שכולם מאשרים. עד אז החלוקה שווה.
							{others.length ? ` עוד לא אישרו: ${others.map(m => m.name).join(', ')}.` : ''}
						</p>
					) : known ? (
						<p className="text-mute">מחושב מההכנסה החודשית הרגילה. הסכומים עצמם לא מוצגים.</p>
					) : (
						<p role="status" className="text-warn">
							עוד לא ידועה ההכנסה של כולם, אז בינתיים החלוקה שווה. היא תתעדכן לבד כשתזוהה הכנסה לכל אחד.
						</p>
					)}
					{changed ? null : (
						<Button size="sm" className="min-h-11" busy={busy} onClick={() => agree(!mine?.incomeOk)}>
							{mine?.incomeOk ? 'לבטל את האישור שלי' : 'לאשר חלוקה לפי הכנסה'}
						</Button>
					)}
				</div>
			) : null}
			{changed ? (
				<div className="mt-4 flex flex-col gap-3 rounded-[20px] bg-act-soft p-4" aria-live="polite">
					{adds ? (
						<p className="text-[15px]">
							<strong>אם שומרים: </strong>
							{!known ? (
								<span>החישוב יתעדכן ברגע שאפשר לחשב אחוזים לכולם.</span>
							) : after[0] ? (
								after.map((item, i) => (
									<span key={`${item.from}${item.to}`}>
										{i ? ', ' : ''}
										{transferLine(people, item)} <Money value={item.amount} className="font-bold" />
									</span>
								))
							) : (
								<span>אף אחד לא חייב כלום</span>
							)}
							<span className="mt-1 block text-sm text-mute">
								השינוי חל על כל ההוצאות המשותפות מ-{dayMonth(house.since)}, גם על מה שכבר סגרתם, חוץ מהוצאות שיש להן
								חלוקה משלהן. רואים אותו כולם.
							</span>
						</p>
					) : (
						<p role="alert" className="text-[15px] text-bad">
							{total < 100 ? `חסרים ${100 - total}% עד 100%` : `יש ${total - 100}% יותר מדי`}
						</p>
					)}
					<div className="flex gap-2">
						<Button variant="primary" size="sm" className="flex-1" busy={busy} disabled={!adds} onClick={save}>
							{mode === 'income' ? 'לאשר ולשמור' : 'לשמור'}
						</Button>
						<Button
							variant="quiet"
							size="sm"
							onClick={() => {
								setMode(house.splitMode)
								setCustom(saved)
							}}
						>
							להחזיר
						</Button>
					</div>
				</div>
			) : null}
		</Card>
	)
}
