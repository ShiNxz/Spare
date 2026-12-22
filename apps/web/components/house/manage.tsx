'use client'

import { Settings2, UserPlus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Avatar } from '@/components/art'
import { Button, Confirm, Field, IconButton, Input, PageHead, Row, Rows, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'
import { plural } from '@/lib/format'
import { ShareLink, untilDay } from './share-link'
import type { House } from './types'

const InviteForm = ({ house }: { house: House }) => {
	const { act, busy } = useAct()
	const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null)
	return (
		<div className="flex flex-col gap-4">
			<p className="text-mute">
				שולחים קישור למי שגר איתך. מי שמצטרף רואה רק הוצאות שסומנו כמשותפות וחשבונות שנפתחו, ואותו הדבר בכיוון ההפוך.
			</p>
			{link ? (
				<ShareLink {...link} text={`הזמנה לבית המשותף: ${house.name}`} />
			) : (
				<Button
					variant="primary"
					size="lg"
					busy={busy}
					onClick={async () => setLink(await act(api => api.household.invite.post()))}
				>
					ליצור קישור הזמנה
				</Button>
			)}
			{house.invite ? (
				<div className="flex items-center gap-3 border-t border-line pt-4">
					<p className="flex-1 text-[15px]">
						{plural(house.invite.count, 'קישור אחד פתוח', 'קישורים פתוחים')}
						<span className="block text-sm text-mute">עד {untilDay(house.invite.expiresAt)}</span>
					</p>
					<Button
						variant="dangerSoft"
						size="sm"
						className="min-h-11"
						busy={busy}
						onClick={async () => {
							if (await act(api => api.household.invite.delete(), { done: 'הקישורים בוטלו' })) setLink(null)
						}}
					>
						לבטל
					</Button>
				</div>
			) : null}
		</div>
	)
}
export const InviteSheet = ({ open, onClose, house }: { open: boolean; onClose: () => void; house: House }) => (
	<Sheet open={open} onClose={onClose} title="הזמנה לבית">
		<InviteForm house={house} />
	</Sheet>
)

const ManageForm = ({ house, close, invite }: { house: House; close: () => void; invite: () => void }) => {
	const { act, busy } = useAct()
	const [name, setName] = useState(house.name)
	const [leaving, setLeaving] = useState(false)
	const [removing, setRemoving] = useState<House['members'][number] | null>(null)
	const alone = house.members.length === 1
	const rename = async (event: FormEvent) => {
		event.preventDefault()
		if (await act(api => api.household.patch({ name: name.trim() }), { done: 'השם נשמר' })) close()
	}
	return (
		<div className="flex flex-col gap-6">
			<form onSubmit={rename} className="flex flex-col gap-3">
				<Field label="שם הבית">
					{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
				</Field>
				<Button type="submit" variant="primary" busy={busy} disabled={!name.trim() || name.trim() === house.name}>
					לשמור
				</Button>
			</form>
			<section>
				<h3 className="font-bold">מי בבית</h3>
				<Rows>
					{house.members.map((m, i) => (
						<Row
							key={m.id}
							start={<Avatar name={m.name} index={i} size={40} />}
							title={m.name}
							sub={m.me ? 'זה החשבון שלך' : undefined}
							end={
								house.mine && !m.me ? (
									<Button variant="quiet" size="sm" className="min-h-11" onClick={() => setRemoving(m)}>
										להסיר
									</Button>
								) : null
							}
						/>
					))}
				</Rows>
				<Button wide onClick={invite}>
					<UserPlus size={19} aria-hidden="true" />
					להזמין לבית
				</Button>
			</section>
			<Confirm
				open={removing !== null}
				onClose={() => setRemoving(null)}
				title={`להסיר את ${removing?.name ?? ''} מהבית`}
				yes="להסיר"
				danger
				busy={busy}
				onYes={async () => {
					const gone =
						removing &&
						(await act(api => api.household.members({ userId: removing.id }).delete(), { done: 'הוסר מהבית' }))
					if (gone) setRemoving(null)
				}}
			>
				כל השיתופים של {removing?.name} עם הבית מתבטלים: ההוצאות והחשבונות לא יופיעו יותר כאן, וגם לא חשבון שנשאר פתוח
				ביניכם. כדאי לסגור אותו קודם. גם קישורי הזמנה שעוד לא השתמשו בהם נסגרים.
			</Confirm>
			<Button variant="dangerSoft" onClick={() => setLeaving(true)}>
				לצאת מהבית
			</Button>
			<Confirm
				open={leaving}
				onClose={() => setLeaving(false)}
				title={`לצאת מ${house.name}`}
				yes="לצאת מהבית"
				danger
				busy={busy}
				onYes={() => act(api => api.household.leave.post(), { done: 'יצאת מהבית' })}
			>
				<ul className="flex list-disc flex-col gap-1.5 ps-5">
					{alone ? (
						<li>אין כאן עוד אף אחד, אז הבית יימחק יחד עם רישומי ההעברות. רשימת הקניות נשארת שלך.</li>
					) : (
						<>
							<li>ההוצאות שלך לא יופיעו יותר אצל השאר, ושלהם לא אצלך.</li>
							<li>חשבון שנשאר פתוח ביניכם לא יופיע יותר. כדאי לסגור אותו קודם.</li>
							<li>רשימת הקניות המשותפת נשארת אצל מי שבבית.</li>
							<li>כדי לחזור צריך הזמנה חדשה.</li>
						</>
					)}
					<li>כל מה ששיתפת חוזר להיות פרטי: חשבונות, הוצאות, תשלומים קבועים וכללים. שום דבר מזה לא נמחק.</li>
					<li>יעדים משותפים שפתחת נשארים שלך.</li>
				</ul>
			</Confirm>
		</div>
	)
}

export const HouseHead = ({ house }: { house: House }) => {
	const [open, setOpen] = useState<'invite' | 'manage' | null>(null)
	// A sheet that gives way to another still reports its own closing, which must not close the other.
	const close = (which: 'invite' | 'manage') => setOpen(now => (now === which ? null : now))
	return (
		<>
			<PageHead title={house.name} sub={`${plural(house.members.length, 'אדם אחד', 'אנשים')} בבית`}>
				<IconButton label="להזמין לבית" onClick={() => setOpen('invite')}>
					<UserPlus size={22} />
				</IconButton>
				<IconButton label="הגדרות הבית" onClick={() => setOpen('manage')}>
					<Settings2 size={22} />
				</IconButton>
			</PageHead>
			<InviteSheet open={open === 'invite'} onClose={() => close('invite')} house={house} />
			<Sheet open={open === 'manage'} onClose={() => close('manage')} title="הגדרות הבית">
				<ManageForm house={house} close={() => close('manage')} invite={() => setOpen('invite')} />
			</Sheet>
		</>
	)
}
