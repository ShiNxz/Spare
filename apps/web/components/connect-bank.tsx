'use client'

import type { Api } from 'backend-api'
import { ChevronLeft, Lock, Search } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, useCallback, useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { clientApi, errorCode, errorFields, errorText } from '@/lib/client'
import { Button, Empty, Field, Input, Notice, PasswordInput, Sheet, Spinner } from './ui'

type Company = NonNullable<Awaited<ReturnType<Api['companies']['get']>>['data']>[number]
type CompanyField = Company['fields'][number]

const OFFLINE = 'אין חיבור לשרת. אפשר לנסות שוב'

/** A bank's or card's first letter on its own colour: no logos, they belong to the banks. */
export const CompanyDisc = ({ name, color, size = 46 }: { name: string; color: string; size?: number }) => (
	<span
		aria-hidden="true"
		className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
		style={{ width: size, height: size, background: color, fontSize: size * 0.42 }}
	>
		{[...name.replace(/^ה(?=.{3})/, '')][0]?.toUpperCase()}
	</span>
)

/** Whether the server still refuses another read of this connection (`waitUntil` of GET /connections). */
export const useWaiting = (waitUntil: string | null): boolean => {
	const [waiting, setWaiting] = useState(waitUntil !== null)
	useEffect(() => {
		setWaiting(waitUntil !== null)
		if (!waitUntil) return
		const timer = setTimeout(() => setWaiting(false), Date.parse(waitUntil) - Date.now())
		return () => clearTimeout(timer)
	}, [waitUntil])
	return waiting
}

/** Other names people type when they look for a company. */
const ALIASES: Record<string, string> = {
	hapoalim: 'פועלים poalim',
	mizrahi: 'tefahot',
	beinleumi: 'בינלאומי fibi',
	oneZero: 'וואן זירו דיגיטלי',
	max: 'מקס לאומי קארד leumi card',
	visaCal: 'cal ויזה visa דיינרס diners',
	isracard: 'מסטרקארד mastercard',
	amex: 'אמקס american express',
}
const matches = (company: Company, query: string) =>
	`${company.name} ${company.id} ${ALIASES[company.id] ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())

const BAD_PHONE = 'צריך מספר טלפון מלא, למשל 050-1234567'
const problemWith = (field: CompanyField, raw: string): string | null => {
	const value = field.secret ? raw : raw.trim()
	if (!value) return 'צריך למלא את זה'
	if (field.key === 'card6Digits' && !/^\d{6}$/.test(value)) return 'צריך בדיוק 6 ספרות'
	if (field.digits && !/^\d{4,10}$/.test(value)) return 'כאן נכנסות רק ספרות'
	if (field.key === 'phoneNumber' && value.replace(/\D/g, '').length < 9) return BAD_PHONE
	return null
}

const Details = ({
	company,
	connectionId,
	onBack,
	onDone,
}: {
	company: Company
	connectionId?: string
	onBack?: () => void
	onDone: () => void
}) => {
	const [values, setValues] = useState<Record<string, string>>({})
	const [problems, setProblems] = useState<Record<string, string | null>>({})
	const [error, setError] = useState<string | null>(null)
	const [busy, setBusy] = useState(false)
	const form = useRef<HTMLFormElement>(null)

	const submit = async (event: FormEvent) => {
		event.preventDefault()
		if (busy) return
		const found = Object.fromEntries(company.fields.map(f => [f.key, problemWith(f, values[f.key] ?? '')]))
		setProblems(found)
		const first = company.fields.findIndex(f => found[f.key])
		if (first >= 0) return form.current?.querySelectorAll('input')[first]?.focus()
		setBusy(true)
		setError(null)
		const credentials = Object.fromEntries(
			company.fields.map(f => [f.key, f.secret ? (values[f.key] ?? '') : (values[f.key] ?? '').trim()]),
		)
		try {
			const api = clientApi()
			const res = connectionId
				? await api.connections({ id: connectionId }).patch({ credentials })
				: await api.connections.post({ company: company.id, credentials })
			if (res.error) {
				setBusy(false)
				const refused = company.fields.filter(f => errorFields(res.error).includes(f.key))
				if (refused.length)
					return setProblems(
						Object.fromEntries(
							refused.map(f => [f.key, f.key === 'phoneNumber' ? BAD_PHONE : 'זה לא התקבל. כדאי לבדוק']),
						),
					)
				return setError(
					errorCode(res.error) === 'CONFLICT' ? 'כבר יש 20 חיבורים. צריך להסיר אחד קודם' : errorText(res.error),
				)
			}
			setValues({})
			onDone()
		} catch {
			setError(OFFLINE)
			setBusy(false)
		}
	}

	return (
		<form ref={form} onSubmit={submit} autoComplete="off" noValidate className="flex flex-col gap-4">
			<div className="flex items-center gap-3">
				<CompanyDisc name={company.name} color={company.color} />
				<div className="min-w-0 flex-1">
					<p className="text-lg font-bold">{company.name}</p>
					<p className="text-sm text-mute">
						{company.kind === 'bank' ? 'אותם פרטים כמו באתר הבנק' : 'אותם פרטים כמו באתר חברת האשראי'}
					</p>
				</div>
				{onBack ? (
					<Button variant="quiet" size="sm" onClick={onBack}>
						החלפה
					</Button>
				) : null}
			</div>
			{company.fields.map(field => (
				<Field key={field.key} label={field.label} error={problems[field.key]}>
					{ids => {
						const shared = {
							...ids,
							value: values[field.key] ?? '',
							autoComplete: 'off',
							maxLength: 200,
							onChange: (event: { target: { value: string } }) => {
								const { value } = event.target
								setValues(all => ({ ...all, [field.key]: value }))
								setProblems(all => ({ ...all, [field.key]: null }))
							},
						}
						return field.secret ? (
							<PasswordInput {...shared} />
						) : (
							<Input
								{...shared}
								dir="ltr"
								inputMode={field.digits ? 'numeric' : field.key === 'phoneNumber' ? 'tel' : undefined}
								autoCapitalize="none"
								autoCorrect="off"
								spellCheck={false}
							/>
						)
					}}
				</Field>
			))}
			{company.otp ? (
				<p className="text-[15px] text-mute">
					בחיבור הראשון יגיע קוד בהודעה, ויהיו כשתי דקות להקליד אותו. כדאי שהטלפון יהיה לידך.
				</p>
			) : null}
			{error ? (
				<p role="alert" className="rounded-2xl bg-bad-soft px-4 py-3 text-[15px] text-bad">
					{error}
				</p>
			) : null}
			<p className="flex gap-2.5 rounded-2xl bg-act-soft px-4 py-3 text-[15px] leading-snug">
				<Lock size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-act" />
				הפרטים נשמרים מוצפנים בשרת הזה ומשמשים רק לקריאת תנועות ויתרות. האפליקציה לא מעבירה כסף.
			</p>
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				{connectionId ? 'לשמור ולנסות שוב' : 'לחבר'}
			</Button>
		</form>
	)
}

const Pick = ({ companies, onPick }: { companies: Company[]; onPick: (company: Company) => void }) => {
	const [query, setQuery] = useState('')
	const heading = useId()
	const found = companies.filter(c => matches(c, query))
	return (
		<div className="flex min-h-[62dvh] flex-col gap-4 sm:min-h-[440px]">
			<div className="relative">
				<Search
					size={20}
					aria-hidden="true"
					className="pointer-events-none absolute inset-y-0 right-4 my-auto text-mute"
				/>
				<Input
					type="search"
					aria-label="חיפוש בנק או כרטיס"
					placeholder="חיפוש"
					autoComplete="off"
					value={query}
					onChange={event => setQuery(event.target.value)}
					className="ps-12"
				/>
			</div>
			{(['bank', 'card'] as const).map(kind => {
				const group = found.filter(c => c.kind === kind)
				return group.length ? (
					<section key={kind} aria-labelledby={`${heading}-${kind}`}>
						<h3 id={`${heading}-${kind}`} className="mb-1 text-[15px] font-semibold text-mute">
							{kind === 'bank' ? 'בנקים' : 'כרטיסי אשראי'}
						</h3>
						<ul className="grid sm:grid-cols-2 sm:gap-x-3">
							{group.map(company => (
								<li key={company.id}>
									<button
										type="button"
										onClick={() => onPick(company)}
										className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl px-1.5 text-start font-semibold transition-colors hover:bg-bg"
									>
										<CompanyDisc name={company.name} color={company.color} size={42} />
										<span className="flex-1">{company.name}</span>
										<ChevronLeft size={18} aria-hidden="true" className="text-mute" />
									</button>
								</li>
							))}
						</ul>
					</section>
				) : null
			})}
			{found.length ? null : (
				<p role="status" className="py-8 text-center text-mute">
					לא מצאנו בנק או כרטיס בשם הזה. אפשר להמשיך בלעדיו ולהוסיף תשלומים ידנית.
				</p>
			)}
		</div>
	)
}

/** Lives only while the sheet is open, so whatever was typed is gone from memory once it closes. */
const Flow = ({
	connectionId,
	company,
	onTitle,
	onDone,
}: {
	connectionId?: string
	company?: string
	onTitle: (name: string | null) => void
	onDone: (name: string) => void
}) => {
	const [companies, setCompanies] = useState<Company[] | null>(null)
	const [error, setError] = useState<string | null>(null)
	const [picked, setPicked] = useState<string | null>(company ?? null)
	const load = useCallback(async () => {
		setError(null)
		try {
			const res = await clientApi().companies.get()
			if (res.error) setError(errorText(res.error))
			else setCompanies(res.data)
		} catch {
			setError(OFFLINE)
		}
	}, [])
	useEffect(() => void load(), [load])
	const chosen = companies?.find(c => c.id === picked)
	useEffect(() => onTitle(chosen?.name ?? null), [chosen, onTitle])

	if (error)
		return (
			<Empty
				art="warn"
				title="הרשימה לא נטענה"
				action={
					<Button variant="primary" onClick={load}>
						לנסות שוב
					</Button>
				}
			>
				{error}
			</Empty>
		)
	if (!companies)
		return (
			<div className="flex h-60 items-center justify-center text-act">
				<Spinner size={32} />
			</div>
		)
	if (chosen)
		return (
			<Details
				key={chosen.id}
				company={chosen}
				connectionId={connectionId}
				onBack={connectionId ? undefined : () => setPicked(null)}
				onDone={() => onDone(chosen.name)}
			/>
		)
	if (connectionId) return <Notice tone="warn">אי אפשר לעדכן את החיבור הזה. אפשר להסיר אותו ולחבר מחדש.</Notice>
	return <Pick companies={companies} onPick={c => setPicked(c.id)} />
}

/**
 * Connects a bank or a card company. With `connectionId` and `company` it replaces the login details of a connection
 * that is already there. Login details live only in this sheet's state and go only to our own API.
 */
export const ConnectBank = ({
	open,
	onClose,
	onConnected,
	connectionId,
	company,
}: {
	open: boolean
	onClose: () => void
	onConnected?: () => void
	connectionId?: string
	company?: string
}) => {
	const router = useRouter()
	const [name, setName] = useState<string | null>(null)
	return (
		<Sheet
			open={open}
			onClose={onClose}
			title={connectionId ? 'עדכון פרטי הכניסה' : name ? 'פרטי הכניסה' : 'איזה בנק או כרטיס?'}
		>
			<Flow
				key={connectionId ?? 'new'}
				connectionId={connectionId}
				company={company}
				onTitle={setName}
				onDone={done => {
					toast.success(connectionId ? `הפרטים של ${done} עודכנו` : `${done} נוסף, מתחילים לקרוא`)
					onClose()
					onConnected?.()
					router.refresh()
				}}
			/>
		</Sheet>
	)
}
