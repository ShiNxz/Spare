import type { ReactNode } from 'react'
import { Disc } from '@/components/art'

/** The drawings settings need and the shared set lacks, in the same flat style. */
const DRAWINGS = {
	bell: [
		'#FFF1D9',
		<>
			<path d="M7 22c2-2 2-5 2-9a7 7 0 0 1 14 0c0 4 0 7 2 9z" fill="#FFC24B" />
			<rect x="5" y="21" width="22" height="3.500" rx="1.750" fill="#E08A1E" />
			<path d="M13 26a3 3 0 0 0 6 0z" fill="#8A4B2A" />
			<circle cx="23" cy="8" r="4" fill="#EF4B5F" />
		</>,
	],
	phone: [
		'#E3F3FB',
		<>
			<rect x="9" y="3" width="14" height="26" rx="3.500" fill="#23304A" />
			<rect x="11" y="6" width="10" height="18" rx="1.500" fill="#7CC7F2" />
			<rect x="12.500" y="10" width="7" height="5" rx="1.200" fill="#fff" />
			<path d="M13.500 19.500l2 2 3.500-4" stroke="#fff" strokeWidth="1.800" fill="none" strokeLinecap="round" />
			<circle cx="16" cy="26.500" r="1.100" fill="#fff" />
		</>,
	],
	lock: [
		'#EFEEFB',
		<>
			<path d="M10 15v-4a6 6 0 0 1 12 0v4" fill="none" stroke="#8F84EC" strokeWidth="3.200" />
			<rect x="6" y="14" width="20" height="14" rx="4" fill="#4B3BD3" />
			<circle cx="16" cy="20" r="2.200" fill="#FFC24B" />
			<rect x="15" y="20.500" width="2" height="4" rx="1" fill="#FFC24B" />
		</>,
	],
	plug: [
		'#DDF5E8',
		<>
			<path d="M12 4v7M20 4v7" stroke="#23304A" strokeWidth="2.800" strokeLinecap="round" />
			<path d="M8 10h16v4a8 8 0 0 1-16 0z" fill="#2FB673" />
			<path d="M16 22v6" stroke="#1F7F51" strokeWidth="3" strokeLinecap="round" />
			<path d="M13.500 14.500h5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
		</>,
	],
	drawer: [
		'#DFEBFF',
		<>
			<path d="M9 4h10l5 5v9H9z" fill="#fff" />
			<path d="M19 4l5 5h-5z" fill="#BFD6FF" />
			<path d="M12 11h8M12 14h6" stroke="#3E8BFF" strokeWidth="1.800" strokeLinecap="round" />
			<path d="M4 17h7l2 3h6l2-3h7v9a2.500 2.500 0 0 1-2.500 2.500h-19A2.500 2.500 0 0 1 4 26z" fill="#3E8BFF" />
		</>,
	],
	log: [
		'#FFE8F1',
		<>
			<circle cx="16" cy="16" r="12" fill="#FF7BA5" />
			<circle cx="16" cy="16" r="8.500" fill="#fff" />
			<path
				d="M16 11v5.500l3.500 2"
				stroke="#4B3BD3"
				strokeWidth="2.200"
				fill="none"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</>,
	],
} satisfies Record<string, [string, ReactNode]>

const SHARED = ['bank', 'spark', 'pig', 'coins', 'card', 'home', 'doc'] as const
export type SettingArt = keyof typeof DRAWINGS | (typeof SHARED)[number]

export const SettingDisc = ({ name, size = 44 }: { name: SettingArt; size?: number }) => {
	if (!(name in DRAWINGS)) return <Disc name={name as (typeof SHARED)[number]} size={size} />
	const [tint, drawing] = DRAWINGS[name as keyof typeof DRAWINGS]
	return (
		<span
			className="flex shrink-0 items-center justify-center rounded-full"
			style={{ width: size, height: size, background: tint }}
		>
			<svg aria-hidden="true" width={Math.round(size * 0.62)} height={Math.round(size * 0.62)} viewBox="0 0 32 32">
				{drawing}
			</svg>
		</span>
	)
}
