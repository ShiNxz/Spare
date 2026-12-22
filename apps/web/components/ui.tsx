'use client'

import { Eye, EyeOff, X } from 'lucide-react'
import {
	type ButtonHTMLAttributes,
	Children,
	createContext,
	type InputHTMLAttributes,
	type ReactNode,
	type Ref,
	type SelectHTMLAttributes,
	useContext,
	useEffect,
	useId,
	useRef,
	useState,
} from 'react'
import { formatIls } from 'core'
import Link from 'next/link'
import { Art, type ArtName } from './art'

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ')

/** Money from agorot. `exact` shows agorot when there are any; `sign` adds a plus to money coming in. Blurs when amounts are hidden. */
export const Money = ({
	value,
	exact,
	sign,
	className,
}: {
	value: number
	exact?: boolean
	sign?: boolean
	className?: string
}) => (
	<span className={cx('num amount', className)}>
		{sign && value > 0 ? '+' : ''}
		{formatIls(value, exact)}
	</span>
)

export const Card = ({
	children,
	className,
	as: As = 'section',
	label,
}: {
	children: ReactNode
	className?: string
	as?: 'section' | 'div' | 'article' | 'li'
	label?: string
}) => (
	<As aria-label={label} className={cx('card p-4 sm:p-5', className)}>
		{children}
	</As>
)

/** A card's heading, with something at its end (a link, a sum). */
export const CardHead = ({ title, children }: { title: ReactNode; children?: ReactNode }) => (
	<div className="mb-3 flex items-baseline justify-between gap-3">
		<h2 className="text-lg font-bold">{title}</h2>
		{children}
	</div>
)

/** The page's title row, with its actions at the end. */
export const PageHead = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
	<header className="flex items-center justify-between gap-3">
		<div className="min-w-0">
			<h1 className="text-[25px] font-bold leading-tight">{title}</h1>
			{sub ? <p className="mt-0.5 text-[15px] text-mute">{sub}</p> : null}
		</div>
		{children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
	</header>
)

export const Spinner = ({ size = 20 }: { size?: number }) => (
	<svg role="status" aria-label="טוען" width={size} height={size} viewBox="0 0 24 24" className="animate-spin">
		<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
		<path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
	</svg>
)

const VARIANTS = {
	primary: 'bg-act text-white hover:bg-act-deep',
	soft: 'bg-act-soft text-act hover:bg-track',
	outline: 'bg-white text-act shadow-[inset_0_0_0_2px_var(--color-act)] hover:bg-act-soft',
	quiet: 'bg-transparent text-act hover:bg-act-soft',
	danger: 'bg-bad text-white hover:brightness-110',
	dangerSoft: 'bg-bad-soft text-bad hover:brightness-95',
}
const SIZES = {
	sm: 'min-h-10 px-3.5 text-[15px] rounded-[14px]',
	md: 'min-h-12 px-5 text-base rounded-2xl',
	lg: 'min-h-[58px] px-6 text-lg rounded-[20px]',
}
type Look = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; wide?: boolean }
const look = ({ variant = 'soft', size = 'md', wide }: Look, className?: string) =>
	cx(
		'inline-flex items-center justify-center gap-2 font-semibold transition-[background,filter,transform] duration-150 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-55',
		VARIANTS[variant],
		SIZES[size],
		wide && 'w-full',
		className,
	)

export const Button = ({
	variant,
	size,
	wide,
	busy,
	className,
	children,
	disabled,
	type = 'button',
	...rest
}: Look & { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) => (
	<button
		{...rest}
		type={type}
		disabled={disabled || busy}
		aria-busy={busy || undefined}
		className={look({ variant, size, wide }, className)}
	>
		{busy ? <Spinner size={18} /> : null}
		{children}
	</button>
)
export const ButtonLink = ({
	href,
	variant,
	size,
	wide,
	className,
	children,
}: Look & { href: string; className?: string; children: ReactNode }) => (
	<Link href={href} className={look({ variant, size, wide }, className)}>
		{children}
	</Link>
)

/** A round icon button; `label` is what it does. */
export const IconButton = ({
	label,
	className,
	children,
	...rest
}: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) => (
	<button
		type="button"
		aria-label={label}
		title={label}
		{...rest}
		className={cx(
			'flex size-[46px] shrink-0 items-center justify-center rounded-full bg-white text-act transition-colors hover:bg-act-soft disabled:opacity-50',
			className,
		)}
	>
		{children}
	</button>
)

/** A text link in the action colour, with a comfortable tap area. */
export const TextLink = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
	<Link href={href} className={cx('-my-3 py-3 text-[15px] font-semibold text-act hover:underline', className)}>
		{children}
	</Link>
)

const FIELD =
	'w-full rounded-[18px] border-2 border-act-pale bg-white px-4 text-ink outline-none transition-colors placeholder:text-mute/70 focus:border-act disabled:opacity-60 aria-invalid:border-bad-fill'

/** A label over its field, with a hint or an error under it. The field goes in as a function that takes the ids. */
export const Field = ({
	label,
	hint,
	error,
	children,
}: {
	label: string
	hint?: ReactNode
	error?: string | null
	children: (ids: {
		id: string
		'aria-describedby': string | undefined
		'aria-invalid': boolean | undefined
	}) => ReactNode
}) => {
	const id = useId()
	const note = error || hint
	return (
		<div className="flex flex-col gap-1.5">
			<label htmlFor={id} className="font-semibold">
				{label}
			</label>
			{children({ id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
			{note ? (
				<p
					id={`${id}-note`}
					role={error ? 'alert' : undefined}
					className={cx('text-sm', error ? 'text-bad' : 'text-mute')}
				>
					{note}
				</p>
			) : null}
		</div>
	)
}
export const Input = ({
	className,
	ref,
	...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => (
	<input ref={ref} {...rest} className={cx(FIELD, 'h-[54px]', className)} />
)
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => (
	<select {...rest} className={cx(FIELD, 'select-arrow h-[54px] appearance-none pe-12', className)} />
)

export const PasswordInput = (props: InputHTMLAttributes<HTMLInputElement>) => {
	const [shown, setShown] = useState(false)
	return (
		<div className="relative">
			<Input
				{...props}
				type={shown ? 'text' : 'password'}
				dir="ltr"
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				className="pe-14"
			/>
			<button
				type="button"
				aria-label={shown ? 'הסתרה' : 'הצגה'}
				onClick={() => setShown(v => !v)}
				className="absolute inset-y-0 left-1 flex w-12 items-center justify-center text-mute"
			>
				{shown ? <EyeOff size={20} /> : <Eye size={20} />}
			</button>
		</div>
	)
}

/** Shekels typed by a person, as agorot (null while empty or not a number). */
export const AmountInput = ({
	value,
	onChange,
	className,
	...rest
}: { value: number | null; onChange: (agorot: number | null) => void } & Omit<
	InputHTMLAttributes<HTMLInputElement>,
	'value' | 'onChange'
>) => {
	const [text, setText] = useState(value === null ? '' : String(value / 100))
	const sent = useRef(value)
	useEffect(() => {
		if (value === sent.current) return
		sent.current = value
		setText(value === null ? '' : String(value / 100))
	}, [value])
	return (
		<div className="relative" dir="ltr">
			<span aria-hidden="true" className="absolute inset-y-0 left-4 flex items-center text-mute">
				₪
			</span>
			<Input
				{...rest}
				inputMode="decimal"
				autoComplete="off"
				value={text}
				onChange={event => {
					const next = event.target.value
						.replace(/[^\d.]/g, '')
						.replace(/(\..*)\./g, '$1')
						.replace(/(\.\d\d)\d+/, '$1')
					setText(next)
					const number = next === '' || next === '.' ? null : Math.round(Number(next) * 100)
					sent.current = number
					onChange(number)
				}}
				className={cx('num pl-10 font-semibold', className)}
			/>
		</div>
	)
}

/** One choice of a few, side by side. */
export const Segmented = <T extends string>({
	label,
	value,
	options,
	onChange,
	className,
}: {
	label: string
	value: T
	options: readonly { value: T; label: string }[]
	onChange: (value: T) => void
	className?: string
}) => (
	<div role="group" aria-label={label} className={cx('flex gap-1 rounded-[20px] bg-track p-[5px]', className)}>
		{options.map(option => (
			<button
				key={option.value}
				type="button"
				aria-pressed={option.value === value}
				onClick={() => onChange(option.value)}
				className={cx(
					'min-h-[44px] flex-1 rounded-2xl px-2 text-[15px] font-semibold transition-colors',
					option.value === value ? 'bg-act text-white' : 'text-ink hover:bg-white/60',
				)}
			>
				{option.label}
			</button>
		))}
	</div>
)

export const Switch = ({
	checked,
	onChange,
	label,
	hint,
	disabled,
}: {
	checked: boolean
	onChange: (checked: boolean) => void
	label: string
	hint?: ReactNode
	disabled?: boolean
}) => (
	<label className={cx('flex min-h-14 items-center gap-4', disabled ? 'opacity-55' : 'cursor-pointer')}>
		<span className="flex-1">
			<span className="block font-semibold">{label}</span>
			{hint ? <span className="block text-sm text-mute">{hint}</span> : null}
		</span>
		<input
			type="checkbox"
			role="switch"
			aria-checked={checked}
			checked={checked}
			disabled={disabled}
			onChange={event => onChange(event.target.checked)}
			className="peer sr-only"
		/>
		<span
			aria-hidden="true"
			className="relative h-8 w-[52px] shrink-0 rounded-full bg-act-pale transition-colors after:absolute after:top-1 after:right-1 after:size-6 after:rounded-full after:bg-white after:transition-transform after:content-[''] peer-checked:bg-act peer-checked:after:-translate-x-5 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink"
		/>
	</label>
)

/** A small pill: a filter that is on or off, or plain text. */
export const Chip = ({
	children,
	on,
	onClick,
	className,
}: {
	children: ReactNode
	on?: boolean
	onClick?: () => void
	className?: string
}) => {
	const style = cx(
		'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[15px] font-medium',
		on ? 'bg-act text-white' : 'bg-white text-ink shadow-[inset_0_0_0_1.5px_var(--color-act-pale)]',
		className,
	)
	return onClick ? (
		<button type="button" aria-pressed={on ?? false} onClick={onClick} className={cx(style, 'min-h-11')}>
			{children}
		</button>
	) : (
		<span className={cx(style, 'min-h-8 text-sm')}>{children}</span>
	)
}

const TONES = { info: 'bg-act-soft', good: 'bg-good-soft', warn: 'bg-warn-soft', bad: 'bg-bad-soft' }
/** A tinted note inside a page. */
export const Notice = ({
	tone = 'info',
	art,
	title,
	children,
	action,
}: {
	tone?: keyof typeof TONES
	art?: ArtName
	title?: string
	children?: ReactNode
	action?: ReactNode
}) => (
	<div className={cx('flex items-center gap-3 rounded-[22px] p-4', TONES[tone])}>
		{art ? <Art name={art} size={38} /> : null}
		<div className="min-w-0 flex-1 text-[15.5px] leading-snug">
			{title ? <p className="font-bold">{title}</p> : null}
			{children}
		</div>
		{action}
	</div>
)

/** Nothing here yet: what this place is for, and the one thing to do. */
export const Empty = ({
	art,
	title,
	children,
	action,
}: {
	art: ArtName
	title: string
	children?: ReactNode
	action?: ReactNode
}) => (
	<div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
		<span className="flex size-24 items-center justify-center rounded-full bg-act-soft">
			<Art name={art} size={56} />
		</span>
		<p className="text-lg font-bold">{title}</p>
		{children ? <div className="max-w-sm text-mute">{children}</div> : null}
		{action}
	</div>
)

/** One line of a list: a picture, a name with a small line under it, and something at the end. Links when `href` is given. */
export const Row = ({
	start,
	title,
	sub,
	end,
	href,
	onClick,
	tone,
}: {
	start?: ReactNode
	title: ReactNode
	sub?: ReactNode
	end?: ReactNode
	href?: string
	onClick?: () => void
	tone?: 'bad'
}) => {
	const inner = (
		<>
			{start}
			<span className="min-w-0 flex-1">
				<span className="block truncate font-semibold">{title}</span>
				{sub ? (
					<span className={cx('block text-[13.5px]', tone === 'bad' ? 'text-bad' : 'text-mute')}>{sub}</span>
				) : null}
			</span>
			{end ? <span className="shrink-0 text-end">{end}</span> : null}
		</>
	)
	const style = 'flex min-h-16 items-center gap-3 py-2 text-start'
	// The plain box around it keeps the hairlines of <Rows> straight: a border on a rounded box curves.
	const tap = '-mx-2 w-[calc(100%+1rem)] rounded-2xl px-2 transition-colors hover:bg-bg'
	if (href)
		return (
			<div>
				<Link href={href} className={cx(style, tap)}>
					{inner}
				</Link>
			</div>
		)
	if (onClick)
		return (
			<div>
				<button type="button" onClick={onClick} className={cx(style, tap)}>
					{inner}
				</button>
			</div>
		)
	return <div className={style}>{inner}</div>
}
/** Rows with hairlines between them. */
export const Rows = ({ children, className }: { children: ReactNode; className?: string }) => (
	<div className={cx('divide-y divide-line', className)}>
		{/* Wrapped, so the line stays straight above a row with round corners. */}
		{Children.map(children, child => (child ? <div>{child}</div> : null))}
	</div>
)

/** A progress circle with something inside. Over 100 it turns red, near it orange. */
export const Ring = ({
	percent,
	size = 68,
	stroke = 6,
	color,
	label,
	children,
}: {
	percent: number
	size?: number
	stroke?: number
	color?: string
	label: string
	children?: ReactNode
}) => {
	const r = (size - stroke) / 2
	const length = 2 * Math.PI * r
	const tone =
		color ??
		(percent > 100 ? 'var(--color-bad-fill)' : percent >= 90 ? 'var(--color-warn-fill)' : 'var(--color-good-fill)')
	return (
		<span
			role="img"
			aria-label={label}
			className="relative inline-flex shrink-0 items-center justify-center"
			style={{ width: size, height: size }}
		>
			<svg
				aria-hidden="true"
				width={size}
				height={size}
				viewBox={`0 0 ${size} ${size}`}
				className="absolute inset-0 -rotate-90"
			>
				<circle cx={size / 2} cy={size / 2} r={r} fill="#fff" stroke="var(--color-track)" strokeWidth={stroke} />
				{percent > 0 ? (
					<circle
						cx={size / 2}
						cy={size / 2}
						r={r}
						fill="none"
						stroke={tone}
						strokeWidth={stroke}
						strokeLinecap="round"
						strokeDasharray={`${(Math.min(percent, 100) / 100) * length} ${length}`}
						className="transition-[stroke-dasharray] duration-500"
					/>
				) : null}
			</svg>
			<span className="relative">{children}</span>
		</span>
	)
}

/** A bar cut into coloured parts. Parts of zero or less are left out. */
export const StackBar = ({
	parts,
	label,
	height = 30,
}: {
	parts: readonly { value: number; color: string }[]
	label: string
	height?: number
}) => (
	<div
		role="img"
		aria-label={label}
		className="flex origin-right gap-[3px] overflow-hidden rounded-xl [animation:grow_.5s_ease-out]"
		style={{ height }}
	>
		{parts
			.filter(part => part.value > 0)
			.map((part, i) => (
				<span
					key={i}
					className="min-w-1.5 rounded-[4px]"
					style={{ flex: `${part.value} 1 0`, background: part.color }}
				/>
			))}
	</div>
)
export const Progress = ({
	percent,
	label,
	color = 'var(--color-act)',
}: {
	percent: number
	label: string
	color?: string
}) => (
	<div
		role="progressbar"
		aria-label={label}
		aria-valuenow={Math.round(Math.min(100, Math.max(0, percent)))}
		aria-valuemin={0}
		aria-valuemax={100}
		className="h-3 overflow-hidden rounded-full bg-track"
	>
		<div
			className="h-full rounded-full transition-[width] duration-500"
			style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: color }}
		/>
	</div>
)

const SheetContext = createContext<() => void>(() => undefined)
/** Closes the sheet this is inside of. */
export const useCloseSheet = () => useContext(SheetContext)

/** A dialog: slides up from the bottom on a phone, a centred box on a computer. Built on <dialog>, so focus and Escape work. */
export const Sheet = ({
	open,
	onClose,
	title,
	children,
	wide,
}: {
	open: boolean
	onClose: () => void
	title: string
	children: ReactNode
	wide?: boolean
}) => {
	const ref = useRef<HTMLDialogElement>(null)
	const id = useId()
	// The browser says 'close' for our own close() too: only one the person made counts, or swapping sheets shuts both.
	const shown = useRef(open)
	useEffect(() => {
		shown.current = open
		const dialog = ref.current
		if (!dialog) return
		if (open && !dialog.open) dialog.showModal()
		if (!open && dialog.open) dialog.close()
	}, [open])
	useEffect(() => {
		if (!open) return
		const { overflow } = document.body.style
		document.body.style.overflow = 'hidden'
		return () => {
			document.body.style.overflow = overflow
		}
	}, [open])
	return (
		<dialog
			ref={ref}
			aria-labelledby={id}
			onClose={() => shown.current && onClose()}
			onClick={event => event.target === ref.current && onClose()}
			className={cx(
				'fixed inset-x-0 top-auto bottom-0 max-h-[92dvh] w-full overflow-hidden rounded-t-[30px] bg-white shadow-sheet backdrop:bg-ink/40 sm:inset-0 sm:m-auto sm:h-fit sm:rounded-[30px]',
				wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
				open && '[animation:sheet-up_.22s_ease-out]',
			)}
		>
			{open ? (
				<div className="flex max-h-[92dvh] flex-col">
					<div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2">
						<h2 id={id} className="text-xl font-bold">
							{title}
						</h2>
						<IconButton label="סגירה" onClick={onClose} className="-me-2">
							<X size={22} />
						</IconButton>
					</div>
					<div className="overflow-y-auto overscroll-contain px-5 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
						<SheetContext value={onClose}>{children}</SheetContext>
					</div>
				</div>
			) : null}
		</dialog>
	)
}

/** Asks before something that cannot be undone. */
export const Confirm = ({
	open,
	onClose,
	onYes,
	title,
	children,
	yes,
	busy,
	danger,
}: {
	open: boolean
	onClose: () => void
	onYes: () => void
	title: string
	children?: ReactNode
	yes: string
	busy?: boolean
	danger?: boolean
}) => (
	<Sheet open={open} onClose={onClose} title={title}>
		<div className="flex flex-col gap-5">
			{children ? <div className="text-mute">{children}</div> : null}
			<div className="flex gap-3">
				<Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onYes} className="flex-1">
					{yes}
				</Button>
				<Button variant="soft" onClick={onClose} className="flex-1">
					ביטול
				</Button>
			</div>
		</div>
	</Sheet>
)
