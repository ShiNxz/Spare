'use client'

import { useState } from 'react'
import { Art, type ArtName } from '@/components/art'
import { cx, Money } from '@/components/ui'
import { AsTable } from './charts'

export interface FlowNode {
	key: string
	name: string
	color: string
	value: number
	art?: ArtName
	/** A line for the tooltip, without amounts. */
	note?: string
}

const SCALE = 250
const MIN = 34
const GAP = 6
/** Where the middle bar stands, from the right, in percent. */
const MIDDLE = 36

const lay = (nodes: readonly FlowNode[], whole: number) => {
	let y = 0
	return nodes.map(node => {
		const h = Math.max(2, (node.value / whole) * SCALE)
		const slot = Math.max(MIN, h)
		const top = y + (slot - h) / 2
		const out = { ...node, h, slot, slotTop: y, top }
		y += slot + GAP
		return out
	})
}

const ribbon = (x1: number, y1: number, x2: number, y2: number, h: number) => {
	const c = (x1 + x2) / 2
	return `M${x1} ${y1}C${c} ${y1} ${c} ${y2} ${x2} ${y2}V${y2 + h}C${c} ${y2 + h} ${c} ${y1 + h} ${x1} ${y1 + h}Z`
}

/**
 * Money from its sources (right) through one pot to where it went (left). The pot is there because no category is paid
 * from one particular income. Ribbons are an SVG stretched to the width; names are HTML over it, so they never stretch.
 */
export const Sankey = ({
	sources,
	targets,
	label,
	month,
}: {
	sources: readonly FlowNode[]
	targets: readonly FlowNode[]
	label: string
	month: string
}) => {
	const [active, setActive] = useState<string | null>(null)
	const whole = Math.max(
		1,
		sources.reduce((a, s) => a + s.value, 0),
	)
	const right = lay(sources, whole)
	const left = lay(targets, whole)
	const tall = (list: typeof right) => list.reduce((a, n) => a + n.slot + GAP, -GAP)
	const height = Math.max(tall(right), tall(left), SCALE)
	const offRight = (height - tall(right)) / 2
	const offLeft = (height - tall(left)) / 2
	const potTop = (height - SCALE) / 2
	const potX = 100 - MIDDLE
	const flows = (list: typeof right, off: number, side: 'in' | 'out') => {
		let pot = potTop
		return list.map(node => {
			const from = pot
			pot += node.h
			return {
				key: `${side}:${node.key}`,
				color: node.color,
				d:
					side === 'in'
						? ribbon(100, off + node.top, potX, from, node.h)
						: ribbon(potX, from, 0, off + node.top, node.h),
			}
		})
	}
	const all = [...right.map(n => ({ ...n, id: `in:${n.key}` })), ...left.map(n => ({ ...n, id: `out:${n.key}` }))]
	const current = all.find(n => n.id === active)

	return (
		<>
			<div
				role="group"
				aria-label={label}
				className="relative"
				style={{ height }}
				onPointerLeave={() => setActive(null)}
			>
				<svg
					aria-hidden="true"
					viewBox={`0 0 100 ${height}`}
					preserveAspectRatio="none"
					className="absolute inset-0 h-full w-full"
				>
					{[...flows(right, offRight, 'in'), ...flows(left, offLeft, 'out')].map(f => (
						<path
							key={f.key}
							d={f.d}
							fill={f.color}
							opacity={active === null ? 0.2 : active === f.key ? 0.42 : 0.1}
							className="transition-opacity"
						/>
					))}
				</svg>
				<span
					aria-hidden="true"
					className="absolute w-2.5 translate-x-1/2 rounded-[4px] bg-ink"
					style={{ top: potTop, height: SCALE, right: `${MIDDLE}%` }}
				/>
				{(
					[
						['in', right, offRight],
						['out', left, offLeft],
					] as const
				).map(([side, list, off]) =>
					list.map(node => (
						<button
							key={`${side}:${node.key}`}
							type="button"
							aria-label={`${node.name}, ${Math.round((node.value / whole) * 100)} אחוז${node.note ? `. ${node.note}` : ''}`}
							onPointerEnter={e => e.pointerType === 'mouse' && setActive(`${side}:${node.key}`)}
							onFocus={() => setActive(`${side}:${node.key}`)}
							onBlur={() => setActive(null)}
							onClick={() => setActive(`${side}:${node.key}`)}
							className={cx(
								'absolute flex items-center rounded-lg text-start text-[13px] leading-tight sm:text-[14.5px]',
								side === 'in' ? 'right-0 w-[34%]' : 'left-0 w-[62%] sm:w-[56%] justify-end',
							)}
							style={{ top: off + node.slotTop, height: node.slot }}
						>
							{side === 'in' ? <Bar color={node.color} h={node.h} /> : null}
							{side === 'in' ? (
								<span className="min-w-0 ps-2">
									<span className="block">{node.name}</span>
									<Money value={node.value} className="font-bold" />
								</span>
							) : (
								<span className="flex min-w-0 items-center gap-1.5 pe-2">
									{node.art ? <Art name={node.art} size={20} /> : null}
									<span className="truncate">{node.name}</span>
									<Money value={node.value} className="font-bold" />
								</span>
							)}
							{side === 'out' ? <Bar color={node.color} h={node.h} /> : null}
						</button>
					)),
				)}
			</div>
			<p role="status" className="mt-3 min-h-10 text-sm text-mute">
				{current ? (
					<>
						<strong className="text-ink">{current.name}</strong>, {Math.round((current.value / whole) * 100)}% מכל הכסף
						ב{month}
						{current.note ? `. ${current.note}` : ''}
					</>
				) : (
					'לחיצה או מעבר על שורה מראים איזה חלק היא מהכסף.'
				)}
			</p>
			<AsTable
				caption={label}
				head={['', 'סכום', 'חלק']}
				rows={all.map(n => ({
					name: n.id.startsWith('in:') ? `נכנס: ${n.name}` : n.name,
					cells: [n.value, `${Math.round((n.value / whole) * 100)}%`],
				}))}
			/>
		</>
	)
}
const Bar = ({ color, h }: { color: string; h: number }) => (
	<span aria-hidden="true" className="w-2.5 shrink-0 rounded-[4px]" style={{ height: h, background: color }} />
)
