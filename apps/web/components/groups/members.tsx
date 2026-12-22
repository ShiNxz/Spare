'use client'

import type { Api } from 'backend-api'
import { Settings2, UserPlus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useState } from 'react'
import { Avatar } from '@/components/art'
import { ShareLink } from '@/components/house/share-link'
import { Button, Card, CardHead, Confirm, Field, IconButton, Input, Money, Row, Rows, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'
import type { Group, GroupMember } from './types'

const AddMember = ({ group, close }: { group: Group; close: () => void }) => {
	const { act, busy } = useAct()
	const [name, setName] = useState('')
	const taken = group.members.some(m => m.name === name.trim())
	const add = async (event: FormEvent) => {
		event.preventDefault()
		if (!name.trim() || taken) return
		if (await act(api => api.groups({ id: group.id }).members.post({ name: name.trim() }), { done: 'נוסף לקבוצה' }))
			close()
	}
	return (
		<form onSubmit={add} className="flex flex-col gap-4">
			<Field
				label="שם"
				hint="הוצאות שכבר נרשמו לא משתנות. אפשר לערוך אותן ולצרף אליהן"
				error={taken ? 'השם כבר בקבוצה' : null}
			>
				{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
			</Field>
			<Button type="submit" variant="primary" busy={busy} disabled={!name.trim() || taken}>
				להוסיף
			</Button>
		</form>
	)
}

const EditMember = ({ group, member, close }: { group: Group; member: GroupMember; close: () => void }) => {
	const { act, busy } = useAct()
	const [name, setName] = useState(member.name)
	const [link, setLink] = useState<{ url: string; expiresAt: string } | null>(null)
	const [asking, setAsking] = useState(false)
	const taken = group.members.some(m => m.id !== member.id && m.name === name.trim())
	const place = (api: Api) => api.groups({ id: group.id }).members({ memberId: member.id })
	const used =
		group.expenses.some(e => e.payerId === member.id || member.id in e.parts) ||
		group.settlements.some(s => s.fromId === member.id || s.toId === member.id)
	const rename = async (event: FormEvent) => {
		event.preventDefault()
		if (await act(api => place(api).patch({ name: name.trim() }), { done: 'השם נשמר' })) close()
	}
	return (
		<div className="flex flex-col gap-6">
			<form onSubmit={rename} className="flex flex-col gap-3">
				<Field label="שם בקבוצה" error={taken ? 'השם כבר בקבוצה' : null}>
					{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
				</Field>
				<Button type="submit" busy={busy} disabled={!name.trim() || taken || name.trim() === member.name}>
					לשמור את השם
				</Button>
			</form>
			{member.joined ? null : (
				<>
					<section className="flex flex-col gap-3">
						<h3 className="font-bold">להזמין את {member.name}</h3>
						<p className="text-[15px] text-mute">
							לא חובה. מי שמצטרף רואה את הקבוצה הזאת בטלפון שלו ויכול להוסיף הוצאות. שום דבר אחר שלך לא נחשף.
						</p>
						{link ? (
							<ShareLink {...link} text={`הזמנה לקבוצה ${group.name}`} />
						) : (
							<Button
								variant="primary"
								busy={busy}
								onClick={async () => setLink(await act(api => place(api).invite.post(), { refresh: false }))}
							>
								ליצור קישור הזמנה
							</Button>
						)}
					</section>
					{used ? (
						<p className="text-sm text-mute">אי אפשר להסיר מישהו שמופיע בהוצאה או בהעברה, כי החשבון של האחרים ישתנה.</p>
					) : (
						<Button variant="dangerSoft" onClick={() => setAsking(true)}>
							להסיר מהקבוצה
						</Button>
					)}
				</>
			)}
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title={`להסיר את ${member.name}`}
				yes="להסיר"
				danger
				busy={busy}
				onYes={async () => {
					if (await act(api => place(api).delete(), { done: 'הוסר מהקבוצה' })) close()
				}}
			>
				השם לא מופיע באף הוצאה, אז החשבון לא משתנה.
			</Confirm>
		</div>
	)
}

export const Members = ({ group }: { group: Group }) => {
	const [open, setOpen] = useState<'add' | { id: string } | null>(null)
	const close = () => setOpen(null)
	const member = open && open !== 'add' ? group.members.find(m => m.id === open.id) : undefined
	const top = Math.max(1, ...group.members.map(m => Math.abs(m.net)))
	return (
		<Card>
			<CardHead title="מי בקבוצה" />
			<Rows>
				{[...group.members]
					.sort((a, b) => Number(b.me) - Number(a.me))
					.map(m => (
						<Row
							key={m.id}
							onClick={() => setOpen({ id: m.id })}
							start={<Avatar name={m.name} size={42} />}
							title={m.me ? `${m.name} (אני)` : m.name}
							sub={m.joined ? 'רואה את הקבוצה' : <span className="font-semibold text-act">רק שם, אפשר להזמין</span>}
							end={
								<span className="block w-[104px]">
									<span className={`block text-[13px] ${m.net > 0 ? 'text-good' : 'text-mute'}`}>
										{m.net > 0 ? 'מגיע ' : m.net < 0 ? 'נשאר להעביר ' : 'סגור'}
									</span>
									{m.net ? (
										<span className="block">
											<Money value={Math.abs(m.net)} exact className="font-bold" />
										</span>
									) : null}
									{m.net ? (
										<span aria-hidden="true" className="mt-1 flex h-1.5 rounded-full bg-track">
											<span
												className={`h-full rounded-full ${m.net > 0 ? 'bg-good-fill' : 'bg-act-mid'}`}
												style={{ width: `${(Math.abs(m.net) / top) * 100}%` }}
											/>
										</span>
									) : null}
								</span>
							}
						/>
					))}
			</Rows>
			<Button wide className="mt-2" onClick={() => setOpen('add')} disabled={group.members.length >= 40}>
				<UserPlus size={19} aria-hidden="true" />
				להוסיף מישהו
			</Button>
			<Sheet open={open === 'add'} onClose={close} title="להוסיף לקבוצה">
				<AddMember group={group} close={close} />
			</Sheet>
			<Sheet open={!!member} onClose={close} title={member?.name ?? ''}>
				{member ? <EditMember group={group} member={member} close={close} /> : null}
			</Sheet>
		</Card>
	)
}

const Manage = ({ group, close }: { group: Group; close: () => void }) => {
	const router = useRouter()
	const { act, busy } = useAct()
	const [name, setName] = useState(group.name)
	const [asking, setAsking] = useState(false)
	const open = group.transfers.length > 0
	const rename = async (event: FormEvent) => {
		event.preventDefault()
		if (await act(api => api.groups({ id: group.id }).patch({ name: name.trim() }), { done: 'השם נשמר' })) close()
	}
	const go = async () => {
		const gone = group.mine
			? await act(api => api.groups({ id: group.id }).delete(), { done: 'הקבוצה נמחקה', refresh: false })
			: await act(api => api.groups({ id: group.id }).leave.post(), { done: 'יצאת מהקבוצה', refresh: false })
		if (gone) router.replace('/groups')
	}
	return (
		<div className="flex flex-col gap-6">
			<form onSubmit={rename} className="flex flex-col gap-3">
				<Field label="שם הקבוצה">
					{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
				</Field>
				<Button type="submit" variant="primary" busy={busy} disabled={!name.trim() || name.trim() === group.name}>
					לשמור
				</Button>
			</form>
			<Button variant="dangerSoft" onClick={() => setAsking(true)}>
				{group.mine ? 'למחוק את הקבוצה' : 'לצאת מהקבוצה'}
			</Button>
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title={group.mine ? `למחוק את ${group.name}` : `לצאת מ${group.name}`}
				yes={group.mine ? 'למחוק לכולם' : 'לצאת'}
				danger
				busy={busy}
				onYes={go}
			>
				{open ? <p className="mb-2 font-semibold text-bad">יש כאן עוד חשבון פתוח. כדאי לסגור אותו קודם.</p> : null}
				{group.mine
					? 'הקבוצה, ההוצאות והיסטוריית ההעברות יימחקו אצל כולם. אי אפשר לשחזר.'
					: 'הקבוצה תיעלם מהרשימה שלך. השם שלך והחשבון שלו נשארים אצל האחרים, וכדי לחזור צריך הזמנה.'}
			</Confirm>
		</div>
	)
}

export const GroupSettings = ({ group }: { group: Group }) => {
	const [open, setOpen] = useState(false)
	return (
		<>
			<IconButton label="הגדרות הקבוצה" onClick={() => setOpen(true)}>
				<Settings2 size={22} />
			</IconButton>
			<Sheet open={open} onClose={() => setOpen(false)} title="הגדרות הקבוצה">
				<Manage group={group} close={() => setOpen(false)} />
			</Sheet>
		</>
	)
}
