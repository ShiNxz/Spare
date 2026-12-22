/** The app's drawings: one small colourful picture per category and thing (from the approved design), and two faces. */
import type { AccountKind, Category, IncomeKind } from 'core'
import type { ReactNode } from 'react'

const DRAWINGS = {
	home: (
		<>
			<path d="M4 15L16 5l12 10v12H4z" fill="#FFC24B" />
			<path
				d="M2 16L16 4l14 12"
				fill="none"
				stroke="#E5533D"
				strokeWidth="4"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
			<rect x="13" y="18" width="7" height="9" rx="1" fill="#8A4B2A" />
		</>
	),
	cart: (
		<>
			<path d="M6 12h20l-2 16H8z" fill="#37B679" />
			<path d="M11 14V9a5 5 0 0 1 10 0v5" fill="none" stroke="#1F7F51" strokeWidth="2.500" strokeLinecap="round" />
			<path d="M14 20c1.500 2 3.500 2 5 0" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
		</>
	),
	food: (
		<>
			<path d="M5 14C5 8 10 5 16 5s11 3 11 9z" fill="#F2A03D" />
			<path d="M4 17c2-2 4 1.500 6 0s4 1.500 6 0 4 1.500 6 0 4 1.500 6 0v2H4z" fill="#5DBB4A" />
			<rect x="4" y="18.500" width="24" height="4" rx="2" fill="#7A3B22" />
			<path d="M5 23.500h22c0 3-2 4.500-4 4.500H9c-2 0-4-1.500-4-4.500z" fill="#F2A03D" />
			<g fill="#fff">
				<circle cx="12" cy="9.500" r=".9" />
				<circle cx="17" cy="8.500" r=".9" />
				<circle cx="21" cy="11" r=".9" />
			</g>
		</>
	),
	car: (
		<>
			<path d="M3 19c0-3 2-4 4-4l3-6c.5-1 1.500-2 3-2h7c1.500 0 2.500 1 3 2l2 6c3 .5 4 2 4 4v5H3z" fill="#3E8BFF" />
			<path d="M11 14l2-4h3v4zM18 10h2.500l1.500 4h-4z" fill="#DDEEFF" />
			<circle cx="9.500" cy="24" r="3.500" fill="#23304A" />
			<circle cx="22.500" cy="24" r="3.500" fill="#23304A" />
			<g fill="#fff">
				<circle cx="9.500" cy="24" r="1.200" />
				<circle cx="22.500" cy="24" r="1.200" />
			</g>
		</>
	),
	shirt: (
		<>
			<path d="M11 5l-8 5 3 6 3-1.500V28h14V14.500l3 1.500 3-6-8-5c-1.500 3-8.500 3-10 0z" fill="#FF7BA5" />
			<path d="M12 18h8M12 22h8" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
		</>
	),
	umb: (
		<>
			<path d="M3 16C3 9 9 4 16 4s13 5 13 12c-3-2-6-2-8.500 0-3-2-6-2-9 0C9 14 6 14 3 16z" fill="#9B6BFF" />
			<path d="M16 15v10a3 3 0 0 0 6 0" fill="none" stroke="#5E3BB8" strokeWidth="2.500" strokeLinecap="round" />
		</>
	),
	tv: (
		<>
			<rect x="3" y="7" width="26" height="17" rx="4" fill="#FF6B57" />
			<path d="M13 11.500l7 4-7 4z" fill="#fff" />
			<path d="M11 28h10" stroke="#B53B2B" strokeWidth="2.500" strokeLinecap="round" />
		</>
	),
	cup: (
		<>
			<path d="M6 11h17v9a7 7 0 0 1-7 7h-3a7 7 0 0 1-7-7z" fill="#FFB84D" />
			<path d="M23 14h2a3.500 3.500 0 0 1 0 7h-2" fill="none" stroke="#FFB84D" strokeWidth="3" />
			<path d="M6 11h17v3H6z" fill="#7A4326" />
			<path
				d="M12 7c-1-1.500 1-2 0-4M17 7c-1-1.500 1-2 0-4"
				stroke="#C9A98F"
				strokeWidth="1.800"
				fill="none"
				strokeLinecap="round"
			/>
		</>
	),
	bolt: (
		<>
			<circle cx="16" cy="16" r="12" fill="#FFE27A" />
			<path d="M18 6l-9 12h6l-1 8 9-12h-6z" fill="#F08A00" />
		</>
	),
	wifi: (
		<>
			<circle cx="16" cy="16" r="12" fill="#CFE6FF" />
			<path
				d="M9 14a10 10 0 0 1 14 0M12 18a6 6 0 0 1 8 0"
				stroke="#2F6FDE"
				strokeWidth="2.600"
				fill="none"
				strokeLinecap="round"
			/>
			<circle cx="16" cy="22" r="1.900" fill="#2F6FDE" />
		</>
	),
	doc: (
		<>
			<path d="M7 4h13l6 6v18H7z" fill="#A9D8C2" />
			<path d="M20 4v6h6" fill="#6FB899" />
			<path d="M11 15h10M11 19h10M11 23h6" stroke="#2F7D5B" strokeWidth="2" strokeLinecap="round" />
		</>
	),
	plane: (
		<>
			<path d="M3 18l25-12-7 21-6-7z" fill="#3E8BFF" />
			<path d="M15 20l13-14-10 17z" fill="#1F5FCC" />
		</>
	),
	gym: (
		<>
			<rect x="9" y="14" width="14" height="4" fill="#23304A" />
			<rect x="5" y="8" width="5" height="16" rx="2" fill="#FF7A59" />
			<rect x="22" y="8" width="5" height="16" rx="2" fill="#FF7A59" />
			<rect x="2" y="12" width="3" height="8" rx="1.500" fill="#C74D30" />
			<rect x="27" y="12" width="3" height="8" rx="1.500" fill="#C74D30" />
		</>
	),
	tel: (
		<>
			<rect x="9" y="3" width="14" height="26" rx="4" fill="#23304A" />
			<rect x="11" y="6.500" width="10" height="17" rx="1" fill="#7FD3F7" />
			<circle cx="16" cy="26.300" r="1.200" fill="#fff" />
		</>
	),
	pig: (
		<>
			<ellipse cx="16" cy="18" rx="11" ry="8.500" fill="#FF9EC4" />
			<path d="M8 24v4h4v-3M20 25v3h4v-4" fill="#E8739F" />
			<path d="M8 12l-1-5 6 3z" fill="#E8739F" />
			<rect x="3" y="16" width="5" height="6" rx="2" fill="#E8739F" />
			<circle cx="10.500" cy="16" r="1.200" fill="#5B1636" />
			<circle cx="18" cy="6" r="4" fill="#FFC24B" />
		</>
	),
	heart: (
		<>
			<path
				d="M16 28C4 19 4 6 11.500 6c2.500 0 4 1.500 4.500 3 .5-1.500 2-3 4.500-3C28 6 28 19 16 28z"
				fill="#EF4B5F"
			/>
			<path
				d="M9 16h4l2-4 3 7 2-3h4"
				fill="none"
				stroke="#fff"
				strokeWidth="1.800"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</>
	),
	bank: (
		<>
			<path d="M3 12L16 4l13 8z" fill="#4B3BD3" />
			<path d="M6 13h4v10H6zM14 13h4v10h-4zM22 13h4v10h-4z" fill="#8F84EC" />
			<rect x="4" y="24" width="24" height="4" rx="1.500" fill="#4B3BD3" />
		</>
	),
	card: (
		<>
			<rect x="3" y="7" width="26" height="18" rx="4" fill="#37B679" />
			<path d="M3 12h26v4H3z" fill="#1B6B43" />
			<rect x="6" y="19" width="8" height="2.500" rx="1" fill="#fff" />
		</>
	),
	coins: (
		<>
			<ellipse cx="13" cy="22" rx="9" ry="4" fill="#D98A00" />
			<path d="M4 18v4c0 2 4 4 9 4s9-2 9-4v-4z" fill="#F0A21A" />
			<ellipse cx="13" cy="18" rx="9" ry="4" fill="#FFD166" />
			<path d="M11 11v3c0 2 4 4 9 4s9-2 9-4v-3z" fill="#F0A21A" />
			<ellipse cx="20" cy="11" rx="9" ry="4" fill="#FFD166" />
		</>
	),
	bear: (
		<>
			<circle cx="8" cy="9" r="4.500" fill="#A9683A" />
			<circle cx="24" cy="9" r="4.500" fill="#A9683A" />
			<circle cx="16" cy="17" r="11" fill="#C98450" />
			<ellipse cx="16" cy="21" rx="5" ry="4" fill="#F6DDC4" />
			<circle cx="12" cy="15" r="1.500" fill="#2A1A14" />
			<circle cx="20" cy="15" r="1.500" fill="#2A1A14" />
			<circle cx="16" cy="19.500" r="1.600" fill="#2A1A14" />
		</>
	),
	gift: (
		<>
			<rect x="5" y="14" width="22" height="14" rx="2" fill="#FF7BA5" />
			<rect x="3" y="9" width="26" height="6" rx="2" fill="#FF9EC4" />
			<path d="M14 9h4v19h-4z" fill="#FFD166" />
			<path
				d="M16 9c-2-6-9-6-8-2 .5 2 4 2 8 2zM16 9c2-6 9-6 8-2-.5 2-4 2-8 2z"
				fill="none"
				stroke="#F0A21A"
				strokeWidth="2.200"
			/>
		</>
	),
	case: (
		<>
			<path d="M12 10V7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v3" fill="none" stroke="#5B3A1E" strokeWidth="2.500" />
			<rect x="3" y="9.500" width="26" height="17" rx="4" fill="#B97A45" />
			<path d="M3 16h26v3H3z" fill="#8F5A2E" />
			<rect x="14" y="15" width="4" height="5" rx="1" fill="#FFD166" />
		</>
	),
	laptop: (
		<>
			<rect x="6" y="6" width="20" height="14" rx="2.500" fill="#23304A" />
			<rect x="8" y="8" width="16" height="10" rx="1" fill="#8FD0FF" />
			<path d="M3 22h26l-2 4H5z" fill="#A9B4C8" />
			<path
				d="M11 15l3-3 2 2 4-4"
				fill="none"
				stroke="#2F6FDE"
				strokeWidth="1.800"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</>
	),
	box: (
		<>
			<path d="M4 11l12-6 12 6v12l-12 6-12-6z" fill="#E0A965" />
			<path d="M4 11l12 6 12-6-12-6z" fill="#F3C88B" />
			<path d="M16 17v12L4 23V11z" fill="#C98A45" />
			<path d="M10 8l12 6v4" fill="none" stroke="#fff" strokeWidth="2" />
		</>
	),
	spark: (
		<>
			<path d="M16 3l3.500 9.500L29 16l-9.500 3.500L16 29l-3.500-9.500L3 16l9.500-3.500z" fill="#4B3BD3" />
			<path
				d="M26 3l1.200 3.300L30.500 7.500l-3.300 1.200L26 12l-1.200-3.300-3.300-1.200 3.300-1.200z"
				fill="#FFC24B"
			/>
		</>
	),
	warn: (
		<>
			<path d="M16 4l13 23H3z" fill="#FFC24B" stroke="#FFC24B" strokeWidth="3" strokeLinejoin="round" />
			<path d="M16 12v7" stroke="#6B3E00" strokeWidth="3" strokeLinecap="round" />
			<circle cx="16" cy="23.500" r="1.800" fill="#6B3E00" />
		</>
	),
	swap: (
		<>
			<circle cx="16" cy="16" r="12" fill="#DDE4F5" />
			<path
				d="M10 13h11l-3-3M22 19H11l3 3"
				fill="none"
				stroke="#4A5A85"
				strokeWidth="2.400"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</>
	),
} satisfies Record<string, ReactNode>
export type ArtName = keyof typeof DRAWINGS

export const TINTS: Record<ArtName, string> = {
	home: '#FFF1D9',
	cart: '#DDF5E8',
	food: '#FFEBD6',
	car: '#DFEBFF',
	shirt: '#FFE8F1',
	umb: '#EFE8FF',
	tv: '#FFE6E2',
	cup: '#FFF1D9',
	bolt: '#FFF6D2',
	wifi: '#E6F1FF',
	doc: '#E2F3EB',
	plane: '#DFEBFF',
	gym: '#FFE9E2',
	tel: '#E3F3FB',
	pig: '#FFE8F1',
	heart: '#FFE6E9',
	bank: '#EFEEFB',
	card: '#DDF5E8',
	coins: '#FFF6D2',
	bear: '#FBEBDD',
	gift: '#FFE8F1',
	case: '#F8E9DA',
	laptop: '#E6F1FF',
	box: '#FBEEDB',
	spark: '#EFEEFB',
	warn: '#FFF6D2',
	swap: '#EEF1F9',
}

export const CATEGORY_ART: Record<Category, ArtName> = {
	groceries: 'cart',
	eating: 'food',
	transport: 'car',
	home: 'home',
	bills: 'bolt',
	communication: 'tel',
	insurance: 'umb',
	health: 'heart',
	kids: 'bear',
	shopping: 'shirt',
	leisure: 'gym',
	subscriptions: 'tv',
	travel: 'plane',
	fees: 'bank',
	loans: 'coins',
	taxes: 'doc',
	donations: 'gift',
	cash: 'coins',
	other: 'box',
	income: 'coins',
}
export const INCOME_ART: Record<IncomeKind, ArtName> = {
	salary: 'case',
	self_employed: 'laptop',
	allowance: 'bear',
	other: 'coins',
}
export const ACCOUNT_ART: Record<AccountKind, ArtName> = { bank: 'bank', card: 'card', savings: 'pig', cash: 'coins' }

export const Art = ({ name, size = 26 }: { name: ArtName; size?: number }) => (
	<svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" className="shrink-0">
		{DRAWINGS[name]}
	</svg>
)

/** A drawing on its own soft circle. */
export const Disc = ({ name, size = 44 }: { name: ArtName; size?: number }) => (
	<span
		className="flex shrink-0 items-center justify-center rounded-full"
		style={{ width: size, height: size, background: TINTS[name] }}
	>
		<Art name={name} size={Math.round(size * 0.62)} />
	</span>
)

const FACES = [
	<>
		<rect width="40" height="40" fill="#BFE3FF" />
		<path d="M6 42c1-9 7-12 14-12s13 3 14 12z" fill="#2F6FDE" />
		<rect x="16.500" y="25" width="7" height="8" fill="#D99A6C" />
		<circle cx="20" cy="19" r="9.500" fill="#E9B083" />
		<path
			d="M10.500 19c0 9 5 11.500 9.500 11.500S29.500 28 29.500 19c-1 3-2.500 4.500-4 4.500h-11c-1.500 0-3-1.500-4-4.500z"
			fill="#4A2C1E"
		/>
		<path
			d="M9.800 18C8.500 9 14 6.500 20 6.500S31.500 9 30.200 18c-1.500-4-3.200-5.500-5.200-6-4 1.500-9 1-11 0-2 1-3 3-4.200 6z"
			fill="#4A2C1E"
		/>
		<path d="M17 25.500c1.800 1.600 4.200 1.600 6 0z" fill="#fff" />
	</>,
	<>
		<rect width="40" height="40" fill="#FFD9C9" />
		<path d="M8 34C4 20 9 6 20 6s16 14 12 28z" fill="#A5432A" />
		<path d="M7 42c1-8 6-11 13-11s12 3 13 11z" fill="#F7B733" />
		<rect x="16.800" y="25" width="6.400" height="8" fill="#E8B08E" />
		<circle cx="20" cy="19.500" r="8.800" fill="#F6C7A6" />
		<path
			d="M11 19c0-8 5-10.500 10-10.500S29.500 12 29 19c-3-1.500-6-3.500-7.500-6.500C19 16 15 18 11 19z"
			fill="#A5432A"
		/>
		<path d="M16.500 23.500c2 2.300 5 2.300 7 0z" fill="#fff" />
		<circle cx="14" cy="22.500" r="1.500" fill="#F2A08A" />
		<circle cx="26" cy="22.500" r="1.500" fill="#F2A08A" />
	</>,
]
const HUES = ['#4B3BD3', '#0F7A47', '#B4233A', '#8A5300', '#1F5FCC', '#8B3FA8']

/**
 * A person. `index` is their place in the household (0 and 1 get the two drawn faces); without it, their initial on a
 * colour that stays the same for the same name.
 */
export const Avatar = ({
	name,
	index,
	size = 40,
	ring = '#fff',
}: {
	name: string
	index?: number
	size?: number
	ring?: string
}) => {
	const face = index === undefined ? undefined : FACES[index]
	if (!face) {
		const hue = HUES[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % HUES.length]
		return (
			<span
				role="img"
				aria-label={name}
				className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
				style={{ width: size, height: size, background: hue, fontSize: size * 0.42, boxShadow: `0 0 0 2.5px ${ring}` }}
			>
				{[...name.trim()][0] ?? '?'}
			</span>
		)
	}
	return (
		<svg
			role="img"
			aria-label={name}
			width={size}
			height={size}
			viewBox="0 0 40 40"
			className="shrink-0 rounded-full"
			style={{ boxShadow: `0 0 0 2.5px ${ring}` }}
		>
			{face}
			<circle cx="16.500" cy="19.500" r="1.200" fill="#2A1A14" />
			<circle cx="23.500" cy="19.500" r="1.200" fill="#2A1A14" />
		</svg>
	)
}
