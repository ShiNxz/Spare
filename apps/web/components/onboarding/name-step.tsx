'use client'

import { Check } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { useAct } from '@/lib/client'
import { Avatar, Disc } from '../art'
import { useMe } from '../me'
import { Button, Card, cx, Field, Input } from '../ui'
import { Frame, stepHref } from './frame'

const POINTS = [
	'זה כלי אישי לניהול תקציב, לא ייעוץ פיננסי.',
	'המספרים הם הערכה. מה שקובע הוא מה שכתוב אצל הבנק.',
	'חיבור לבנק נעשה עם פרטי הכניסה שלך, וייתכן שתנאי הבנק לא מתירים את זה.',
	'השימוש חופשי, באחריות מי שמשתמש, בלי התחייבות שהכול יעבוד תמיד.',
]

export const NameStep = () => {
	const { me } = useMe()
	const router = useRouter()
	const { act, busy } = useAct()
	const [name, setName] = useState(me.name)
	const [agreed, setAgreed] = useState(me.terms)
	const [errors, setErrors] = useState<{ name?: string; terms?: string }>({})
	const field = useRef<HTMLInputElement>(null)
	const box = useRef<HTMLInputElement>(null)

	const go = async () => {
		const clean = name.trim()
		const found = {
			...(clean ? {} : { name: 'צריך לכתוב שם' }),
			...(agreed ? {} : { terms: 'צריך לאשר כדי להמשיך' }),
		}
		setErrors(found)
		if (found.name) return field.current?.focus()
		if (found.terms) return box.current?.focus()
		if (clean !== me.name && !(await act(api => api.me.patch({ name: clean }), { refresh: false }))) return
		if (!me.terms && !(await act(api => api.me.terms.post(), { refresh: false }))) return
		router.push(stepHref(2))
		router.refresh()
	}

	return (
		<form
			noValidate
			onSubmit={event => {
				event.preventDefault()
				void go()
			}}
		>
			<Frame
				step={1}
				flow
				title="איך לקרוא לך?"
				sub="השם יופיע באפליקציה, ואצל מי שמשתפים איתו הוצאות"
				aside={
					<Card>
						<h2 className="font-bold">לפני שמתחילים</h2>
						<ul className="mt-3 flex flex-col gap-2.5 text-[15px] leading-snug">
							{POINTS.map(point => (
								<li key={point} className="flex gap-2.5">
									<span aria-hidden="true" className="mt-[7px] size-1.5 shrink-0 rounded-full bg-act-mid" />
									{point}
								</li>
							))}
						</ul>
						<div className="mt-3 border-t border-line pt-2">
							<label className="flex min-h-12 cursor-pointer items-center gap-3">
								<input
									ref={box}
									type="checkbox"
									checked={agreed}
									aria-invalid={errors.terms ? true : undefined}
									aria-describedby={errors.terms ? 'terms-error' : undefined}
									onChange={event => {
										setAgreed(event.target.checked)
										setErrors(all => ({ ...all, terms: undefined }))
									}}
									className="peer sr-only"
								/>
								<span
									aria-hidden="true"
									className={cx(
										'flex size-7 shrink-0 items-center justify-center rounded-[9px] border-2 text-white peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink',
										agreed
											? 'border-act bg-act'
											: errors.terms
												? 'border-bad-fill bg-white'
												: 'border-act-mid bg-white',
									)}
								>
									{agreed ? <Check size={18} strokeWidth={3} /> : null}
								</span>
								<span className="font-semibold">קראתי, וזה מקובל עליי</span>
							</label>
							{errors.terms ? (
								<p id="terms-error" role="alert" className="text-sm text-bad">
									{errors.terms}
								</p>
							) : null}
							<Link
								href="/terms"
								target="_blank"
								rel="noreferrer"
								className="inline-flex min-h-11 items-center text-[15px] font-semibold text-act hover:underline"
							>
								התנאים המלאים (נפתח בחלון חדש)
							</Link>
						</div>
					</Card>
				}
				footer={
					<Button type="submit" variant="primary" size="lg" wide busy={busy}>
						להמשיך
					</Button>
				}
			>
				<div className="flex justify-center lg:py-6">
					{name.trim() ? <Avatar name={name.trim()} size={92} /> : <Disc name="pig" size={92} />}
				</div>
				<Field label="שם פרטי" error={errors.name}>
					{ids => (
						<Input
							{...ids}
							ref={field}
							autoComplete="given-name"
							maxLength={40}
							value={name}
							onChange={event => {
								setName(event.target.value)
								setErrors(all => ({ ...all, name: undefined }))
							}}
							className="h-[62px] text-xl"
						/>
					)}
				</Field>
			</Frame>
		</form>
	)
}
