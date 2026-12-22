'use client'

import { Plus, UserPlus, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useRef, useState } from 'react'
import { JoinByLink } from '@/components/house/join'
import { useMe } from '@/components/me'
import { Button, Field, IconButton, Input, Sheet } from '@/components/ui'
import { useAct } from '@/lib/client'

const NewGroupForm = () => {
	const { me } = useMe()
	const router = useRouter()
	const { act, busy } = useAct()
	const [name, setName] = useState('')
	const [people, setPeople] = useState<string[]>([])
	const [person, setPerson] = useState('')
	const [error, setError] = useState<string | null>(null)
	const field = useRef<HTMLInputElement>(null)
	const add = () => {
		const next = person.trim()
		if (!next) return people
		if (next === me.name || people.includes(next)) {
			setError('השם כבר ברשימה. אפשר להוסיף שם משפחה כדי להבדיל')
			return null
		}
		const all = [...people, next]
		setPeople(all)
		setPerson('')
		setError(null)
		field.current?.focus()
		return all
	}
	const create = async (event: FormEvent) => {
		event.preventDefault()
		// A name typed but not added yet counts too.
		const all = add()
		if (!all) return
		if (!all.length) return setError('צריך להוסיף לפחות אדם אחד')
		const made = await act(api => api.groups.post({ name: name.trim(), people: all }), {
			done: 'הקבוצה נפתחה',
			refresh: false,
		})
		if (made) router.push(`/groups/${made.id}`)
	}
	return (
		<form onSubmit={create} className="flex flex-col gap-5">
			<Field label="שם הקבוצה" hint="למשל: טיול לצפון, הדירה, יום הולדת לרון">
				{ids => <Input {...ids} maxLength={80} value={name} onChange={event => setName(event.target.value)} />}
			</Field>
			<div className="flex flex-col gap-2">
				<Field label="מי משתתף" hint="מספיק שם, לא צריך שיהיה להם חשבון כאן" error={error}>
					{ids => (
						<div className="flex gap-2">
							<Input
								{...ids}
								ref={field}
								maxLength={80}
								value={person}
								enterKeyHint="done"
								onChange={event => {
									setPerson(event.target.value)
									setError(null)
								}}
								onKeyDown={event => {
									if (event.key !== 'Enter' || !person.trim()) return
									event.preventDefault()
									add()
								}}
							/>
							<Button onClick={add} disabled={!person.trim()} className="min-h-[54px]">
								<Plus size={19} aria-hidden="true" />
								להוסיף
							</Button>
						</div>
					)}
				</Field>
				<ul className="flex flex-wrap gap-2">
					<li className="flex min-h-11 items-center rounded-full bg-act-soft px-4 font-medium">{me.name} (אני)</li>
					{people.map(p => (
						<li key={p} className="flex min-h-11 items-center rounded-full bg-act-soft ps-4 font-medium">
							{p}
							<button
								type="button"
								aria-label={`להסיר את ${p}`}
								onClick={() => setPeople(now => now.filter(n => n !== p))}
								className="flex size-11 items-center justify-center rounded-full text-mute hover:text-ink"
							>
								<X size={17} />
							</button>
						</li>
					))}
				</ul>
			</div>
			<Button type="submit" variant="primary" size="lg" busy={busy} disabled={!name.trim()}>
				לפתוח קבוצה
			</Button>
		</form>
	)
}

export const NewGroup = ({ big }: { big?: boolean }) => {
	const [open, setOpen] = useState<'new' | 'join' | null>(null)
	return (
		<>
			{big ? (
				<div className="flex flex-wrap justify-center gap-3">
					<Button variant="primary" onClick={() => setOpen('new')}>
						<Plus size={20} aria-hidden="true" />
						לפתוח קבוצה
					</Button>
					<Button variant="outline" onClick={() => setOpen('join')}>
						קיבלתי קישור
					</Button>
				</div>
			) : (
				<>
					<IconButton label="להצטרף עם קישור" onClick={() => setOpen('join')}>
						<UserPlus size={22} />
					</IconButton>
					<Button variant="primary" onClick={() => setOpen('new')}>
						<Plus size={20} aria-hidden="true" />
						קבוצה
					</Button>
				</>
			)}
			<Sheet open={open === 'new'} onClose={() => setOpen(null)} title="קבוצה חדשה">
				<NewGroupForm />
			</Sheet>
			<Sheet open={open === 'join'} onClose={() => setOpen(null)} title="להצטרף עם קישור">
				<JoinByLink />
			</Sheet>
		</>
	)
}
