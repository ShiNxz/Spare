'use client'

import { type Category, CATEGORIES } from 'core'
import { useState } from 'react'
import { ACCOUNT_ART, CATEGORY_ART, Disc } from '@/components/art'
import { Button, Card, CardHead, Field, Input, Row, Rows, Sheet, Switch } from '@/components/ui'
import { useAct } from '@/lib/client'
import { plural } from '@/lib/format'
import type { Account, House } from './types'

const RulesForm = ({ house, accounts }: { house: House; accounts: Account[] }) => {
	const { act, busy } = useAct()
	const [q, setQ] = useState('')
	const teach = (merchantKey: string, shared: boolean) =>
		act(api => api.household.rules.put({ merchantKey, shared }), {
			done: shared ? 'מעכשיו זה תמיד משותף' : 'זה נשאר פרטי',
		})
	const found = house.shops.filter(shop => shop.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12)
	return (
		<div className="flex flex-col gap-6">
			<section>
				<h3 className="font-bold">חשבון או כרטיס שלם</h3>
				<p className="text-[15px] text-mute">כל הוצאה חדשה ממנו תסומן כמשותפת. מתאים לכרטיס של הבית.</p>
				<div className="divide-y divide-line">
					{accounts.map(account => (
						<Switch
							key={account.id}
							label={account.name}
							hint={account.number ? `מסתיים ב-${account.number.slice(-4)}` : undefined}
							checked={account.autoShare}
							disabled={busy}
							onChange={autoShare =>
								act(api => api.accounts({ id: account.id }).patch({ autoShare }), { done: 'הכלל נשמר' })
							}
						/>
					))}
				</div>
				{accounts.length ? null : <p className="mt-2">עוד אין חשבונות מחוברים.</p>}
			</section>
			{house.rules.length ? (
				<section>
					<h3 className="font-bold">עסקים שכבר נקבע להם כלל</h3>
					<div className="divide-y divide-line">
						{house.rules.map(rule => (
							<Switch
								key={rule.merchantKey}
								label={rule.name}
								hint={rule.shared ? 'תמיד משותף' : 'תמיד פרטי'}
								checked={rule.shared}
								disabled={busy}
								onChange={shared => teach(rule.merchantKey, shared)}
							/>
						))}
					</div>
				</section>
			) : null}
			<section className="flex flex-col gap-2">
				<h3 className="font-bold">להוסיף עסק</h3>
				<Field label="חיפוש" hint="הכלל חל גם על קניות קודמות באותו עסק, חוץ ממה ששינית ידנית">
					{ids => (
						<Input {...ids} type="search" autoComplete="off" value={q} onChange={event => setQ(event.target.value)} />
					)}
				</Field>
				<Rows>
					{found.map(shop => (
						<Row
							key={shop.merchantKey}
							start={<Disc name={CATEGORY_ART[shop.category as Category]} size={40} />}
							title={shop.name}
							sub={`${CATEGORIES[shop.category as Category]}, ${plural(shop.times, 'פעם אחת', 'פעמים')} בשנה`}
							end={
								<Button
									size="sm"
									className="min-h-11"
									disabled={busy}
									aria-label={`תמיד משותף: ${shop.name}`}
									onClick={() => teach(shop.merchantKey, true)}
								>
									לשתף תמיד
								</Button>
							}
						/>
					))}
				</Rows>
				{found.length ? null : <p className="text-mute">לא נמצא עסק כזה בהוצאות שלך מהשנה האחרונה.</p>}
			</section>
		</div>
	)
}

/** What gets marked as shared without being asked. Each person's rules are their own. */
export const Rules = ({ house, accounts }: { house: House; accounts: Account[] }) => {
	const [open, setOpen] = useState(false)
	const cards = accounts.filter(a => a.autoShare)
	const always = house.rules.filter(r => r.shared)
	return (
		<Card>
			<CardHead title="משותף באופן אוטומטי" />
			{cards.length || always.length ? (
				<ul className="flex flex-col gap-2.5">
					{cards.map(a => (
						<li key={a.id} className="flex items-center gap-3">
							<Disc name={ACCOUNT_ART[a.kind]} size={36} />
							<span className="min-w-0 truncate">כל מה שיוצא מ{a.name}</span>
						</li>
					))}
					{always.slice(0, 5).map(r => (
						<li key={r.merchantKey} className="flex items-center gap-3">
							<Disc name={CATEGORY_ART[r.category as Category]} size={36} />
							<span className="min-w-0 truncate">{r.name}</span>
						</li>
					))}
					{always.length > 5 ? (
						<li className="text-mute">{plural(always.length - 5, 'ועוד עסק אחד', 'עסקים נוספים')}</li>
					) : null}
				</ul>
			) : (
				<p className="text-mute">אפשר לקבוע שהסופר או כרטיס הבית יסומנו לבד, ולא לסמן כל קנייה.</p>
			)}
			<Button wide className="mt-4" onClick={() => setOpen(true)}>
				לקבוע כללים
			</Button>
			<Sheet open={open} onClose={() => setOpen(false)} title="מה תמיד משותף">
				<RulesForm house={house} accounts={accounts} />
			</Sheet>
		</Card>
	)
}
