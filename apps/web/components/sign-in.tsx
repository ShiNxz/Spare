'use client'

import { BRAND_NAME } from 'core'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { momentText } from '@/lib/format'
import { goNext } from '@/lib/next-path'
import { OtpInput } from './otp-input'
import { Button, Field, Input } from './ui'

const RESEND_SECONDS = 30

/** What people type, as E.164. A number without a country code is read as Israeli. The server checks it properly. */
export const toE164 = (raw: string): string | null => {
	let v = raw.replace(/[^\d+]/g, '')
	if (v.startsWith('00')) v = `+${v.slice(2)}`
	if (v.startsWith('+')) return /^\+[1-9]\d{7,14}$/.test(v) ? v : null
	if (/^0\d{8,9}$/.test(v)) return `+972${v.slice(1)}`
	if (/^972\d{8,9}$/.test(v)) return `+${v}`
	return null
}
/** +972552345631 -> 055-234-5631, how people write it here. */
export const prettyPhone = (phone: string) =>
	/^\+9725\d{8}$/.test(phone) ? `0${phone.slice(4, 6)}-${phone.slice(6, 9)}-${phone.slice(9)}` : phone

const post = (path: string, body: unknown) =>
	fetch(`/api/auth/${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})

const ERRORS: Record<string, string> = {
	INVALID_OTP: 'הקוד לא נכון. אפשר לנסות שוב',
	OTP_EXPIRED: 'הקוד פג. צריך לבקש קוד חדש',
	INVALID_PHONE_NUMBER: 'זה לא נראה כמו מספר נייד',
	TOO_MANY_ATTEMPTS: 'יותר מדי ניסיונות. צריך לבקש קוד חדש',
	SMS_UNAVAILABLE: 'ההודעה לא נשלחה. אפשר לנסות שוב בעוד דקה',
	FORBIDDEN: 'ההרשמה לא פתוחה למספרים מהמדינה הזאת. אפשר לנסות עם מספר אחר',
}
/** Why no code was sent, by the reason the API gives. The time it works again comes after. */
const SMS_LIMITS: Record<string, string> = {
	sms_number: 'נשלחו יותר מדי קודים למספר הזה. אפשר לבקש קוד חדש',
	sms_address: 'נשלחו יותר מדי קודים מהרשת הזאת. אפשר לנסות מרשת אחרת, או מכאן',
	sms_total: 'ההרשמה סגורה להיום. אפשר לנסות שוב',
}
const failure = async (res: Response, fallback: string, sending = false) => {
	const data = (await res.json().catch(() => null)) as {
		code?: string
		params?: { reason?: string; retryAt?: string }
	} | null
	const limit = SMS_LIMITS[data?.params?.reason ?? '']
	if (limit) return `${limit} ${data?.params?.retryAt ? momentText(data.params.retryAt) : 'מחר'}`
	if (sending && data?.code === 'TOO_MANY_ATTEMPTS') return 'נשלחו יותר מדי קודים למספר הזה. צריך לחכות כמה דקות'
	if (data?.code && ERRORS[data.code]) return ERRORS[data.code] as string
	return res.status === 429 ? 'יותר מדי ניסיונות. צריך לחכות דקה' : fallback
}

/** Phone, then the 6-digit SMS code. A number we do not know becomes a new person: there is no separate sign-up. */
export const SignIn = ({ next }: { next: string }) => {
	const router = useRouter()
	const [step, setStep] = useState<'phone' | 'code'>('phone')
	const [raw, setRaw] = useState('')
	const [phone, setPhone] = useState('')
	const [code, setCode] = useState('')
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState<string | null>(null)
	const [wait, setWait] = useState(0)
	const codeInput = useRef<HTMLInputElement>(null)

	useEffect(() => {
		if (wait <= 0) return
		const timer = setTimeout(() => setWait(w => w - 1), 1000)
		return () => clearTimeout(timer)
	}, [wait])
	useEffect(() => {
		if (step === 'code' && !busy) codeInput.current?.focus()
	}, [step, busy])

	const send = async (to: string) => {
		setBusy(true)
		setError(null)
		try {
			const res = await post('phone-number/send-otp', { phoneNumber: to })
			if (!res.ok) return setError(await failure(res, 'הקוד לא נשלח. אפשר לנסות שוב', true))
			setPhone(to)
			setCode('')
			setStep('code')
			setWait(RESEND_SECONDS)
		} catch {
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		} finally {
			setBusy(false)
		}
	}
	const verify = async (value: string) => {
		if (value.length !== 6 || busy) return
		setBusy(true)
		setError(null)
		try {
			const res = await post('phone-number/verify', { phoneNumber: phone, code: value })
			if (res.ok) return goNext(next, router)
			setCode('')
			setError(await failure(res, 'לא הצלחנו לבדוק את הקוד. אפשר לנסות שוב'))
			setBusy(false)
		} catch {
			setBusy(false)
			setError('אין חיבור לשרת. אפשר לנסות שוב')
		}
	}

	return (
		<form
			className="flex flex-col gap-6"
			onSubmit={event => {
				event.preventDefault()
				if (step === 'code') return void verify(code)
				const to = toE164(raw)
				if (to) void send(to)
				else setError(ERRORS.INVALID_PHONE_NUMBER as string)
			}}
		>
			<div>
				<p className="mb-1 font-semibold text-act">{BRAND_NAME}</p>
				<h1 className="text-[29px] leading-tight font-bold">
					{step === 'phone' ? 'כמה באמת יישאר לך החודש' : 'מה הקוד שקיבלת?'}
				</h1>
				<p className="mt-2 text-mute">
					{step === 'phone' ? (
						'נכנסים או נרשמים עם הטלפון. אין סיסמה.'
					) : (
						<>
							שלחנו הודעה ל-<span className="num">{prettyPhone(phone)}</span>
						</>
					)}
				</p>
			</div>
			{step === 'phone' ? (
				<Field label="מספר טלפון" error={error}>
					{ids => (
						<Input
							{...ids}
							type="tel"
							dir="ltr"
							inputMode="tel"
							autoComplete="tel"
							autoFocus
							placeholder="050-000-0000"
							value={raw}
							onChange={event => {
								setRaw(event.target.value)
								setError(null)
							}}
							className="h-[62px] text-[22px]"
						/>
					)}
				</Field>
			) : (
				<div className="flex flex-col gap-3">
					<OtpInput
						ref={codeInput}
						id="code"
						aria-label="קוד אימות"
						value={code}
						disabled={busy}
						invalid={!!error}
						onChange={value => {
							setCode(value)
							if (value) setError(null)
							if (value.length === 6) void verify(value)
						}}
					/>
					{error ? (
						<p role="alert" className="text-sm text-bad">
							{error}
						</p>
					) : null}
					<div className="flex justify-between">
						<Button
							variant="quiet"
							size="sm"
							onClick={() => {
								setError(null)
								setStep('phone')
							}}
						>
							החלפת מספר
						</Button>
						<Button variant="quiet" size="sm" disabled={wait > 0 || busy} onClick={() => void send(phone)}>
							{wait > 0 ? <span className="tabular-nums">קוד חדש בעוד {wait} שניות</span> : 'לשלוח קוד חדש'}
						</Button>
					</div>
				</div>
			)}
			<Button type="submit" variant="primary" size="lg" wide busy={busy}>
				{step === 'phone' ? 'לשלוח לי קוד' : 'כניסה'}
			</Button>
		</form>
	)
}
