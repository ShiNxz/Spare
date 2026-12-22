'use client'

import { forwardRef, useState } from 'react'
import { cx } from './ui'

/**
 * A one-time code as separate boxes. One real input sits over them, so the phone's "from
 * Messages" suggestion, paste and password managers all work; the boxes only draw what it holds.
 */
export const OtpInput = forwardRef<
	HTMLInputElement,
	{
		id?: string
		value: string
		onChange: (value: string) => void
		length?: number
		disabled?: boolean
		invalid?: boolean
		'aria-label'?: string
	}
>(({ id, value, onChange, length = 6, disabled, invalid, ...rest }, ref) => {
	const [focused, setFocused] = useState(false)
	const digits = value.replace(/\D/g, '').slice(0, length)
	const at = Math.min(digits.length, length - 1)
	return (
		<div dir="ltr" className={cx('relative', invalid && '[animation:shake_120ms_ease-in-out]')}>
			<div className="flex items-center justify-between gap-2" aria-hidden="true">
				{Array.from({ length }, (_, i) => {
					const char = digits[i]
					const active = focused && i === at && !disabled
					return (
						<span
							key={i}
							className={cx(
								'num relative flex h-[62px] flex-1 items-center justify-center rounded-[18px] bg-white text-[28px] font-bold transition-[box-shadow] duration-150',
								active
									? 'shadow-[inset_0_0_0_2px_var(--color-act)]'
									: invalid
										? 'shadow-[inset_0_0_0_2px_var(--color-bad-fill)]'
										: char
											? 'shadow-[inset_0_0_0_2px_var(--color-act-mid)]'
											: 'shadow-[inset_0_0_0_2px_var(--color-act-pale)]',
								i === Math.floor(length / 2) - 1 && length === 6 && 'me-2',
							)}
						>
							{char ?? ''}
							{active && !char ? <span className="h-7 w-0.5 animate-pulse rounded-full bg-act" /> : null}
						</span>
					)
				})}
			</div>
			<input
				ref={ref}
				id={id}
				aria-label={rest['aria-label']}
				inputMode="numeric"
				autoComplete="one-time-code"
				pattern="[0-9]*"
				maxLength={length + 4}
				disabled={disabled}
				value={digits}
				onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, length))}
				onFocus={() => setFocused(true)}
				onBlur={() => setFocused(false)}
				className="absolute inset-0 h-full w-full cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent"
			/>
		</div>
	)
})
OtpInput.displayName = 'OtpInput'
