'use client'

import { ArrowRight, Check, Copy } from 'lucide-react'
import Link from 'next/link'
import { type ReactNode, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { signOut } from '@/components/app-lock'
import { Button, Confirm, cx, IconButton } from '@/components/ui'
import { ago } from '@/lib/format'

/** The title of a settings page, with the way back to the list on a phone. */
export const SettingsHead = ({ title, sub }: { title: string; sub?: ReactNode }) => (
	<header className="flex items-start gap-1">
		<Link
			href="/settings"
			aria-label="חזרה להגדרות"
			className="-ms-2.5 -mt-1.5 flex size-11 shrink-0 items-center justify-center rounded-full text-act hover:bg-act-soft lg:hidden"
		>
			<ArrowRight size={24} />
		</Link>
		<div className="min-w-0">
			<h1 className="text-[25px] leading-tight font-bold">{title}</h1>
			{sub ? <p className="mt-1 text-[15px] text-mute">{sub}</p> : null}
		</div>
	</header>
)

/** "לפני 5 דקות", kept right while the page stays open. */
export const Ago = ({ at }: { at: string }) => {
	const [, tick] = useState(0)
	useEffect(() => {
		const timer = setInterval(() => tick(n => n + 1), 30_000)
		return () => clearInterval(timer)
	}, [])
	return <span suppressHydrationWarning>{ago(at)}</span>
}

const useCopy = () => {
	const [copied, setCopied] = useState(false)
	useEffect(() => {
		if (!copied) return
		const timer = setTimeout(() => setCopied(false), 2_000)
		return () => clearTimeout(timer)
	}, [copied])
	const copy = async (text: string) => {
		try {
			await navigator.clipboard.writeText(text)
			setCopied(true)
			toast.success('הועתק')
		} catch {
			toast.error('ההעתקה לא הצליחה. אפשר לסמן את הטקסט ולהעתיק')
		}
	}
	return { copied, copy }
}

/** A value to take elsewhere: selectable, with a copy button. */
export const CopyLine = ({ label, value, wrap }: { label: string; value: string; wrap?: boolean }) => {
	const { copied, copy } = useCopy()
	return (
		<div>
			<p className="mb-1 text-sm font-medium text-mute">{label}</p>
			<div className="flex items-center gap-1 rounded-[18px] bg-bg py-1 ps-4 pe-1">
				<code
					dir="ltr"
					className={cx(
						'min-w-0 flex-1 text-start font-sans text-[15px] select-all',
						wrap ? 'break-all py-2' : 'overflow-x-auto whitespace-nowrap',
					)}
				>
					{value}
				</code>
				<IconButton label={`להעתיק: ${label}`} onClick={() => void copy(value)} className="bg-transparent">
					{copied ? <Check size={20} className="text-good" /> : <Copy size={20} />}
				</IconButton>
			</div>
		</div>
	)
}

/** Numbered instructions. */
export const Steps = ({ children }: { children: ReactNode[] }) => (
	<ol className="flex flex-col gap-4">
		{children.map((step, i) => (
			<li key={i} className="flex gap-3">
				<span
					aria-hidden="true"
					className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-act-soft font-bold text-act"
				>
					{i + 1}
				</span>
				<div className="min-w-0 flex-1 pt-1">{step}</div>
			</li>
		))}
	</ol>
)

export const SignOutButton = ({ wide }: { wide?: boolean }) => {
	const [asking, setAsking] = useState(false)
	const [busy, setBusy] = useState(false)
	return (
		<>
			<Button variant="soft" wide={wide ?? false} onClick={() => setAsking(true)}>
				יציאה מהחשבון
			</Button>
			<Confirm
				open={asking}
				onClose={() => setAsking(false)}
				title="לצאת מהחשבון?"
				yes="לצאת"
				busy={busy}
				onYes={async () => {
					setBusy(true)
					if (await signOut()) return
					setBusy(false)
					toast.error('אין חיבור לשרת. אפשר לנסות שוב')
				}}
			>
				הנתונים נשארים שמורים. במכשיר הזה ייפסקו ההתראות והנעילה, והכניסה הבאה תהיה עם קוד לטלפון.
			</Confirm>
		</>
	)
}
