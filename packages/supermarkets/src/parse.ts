/** Reads the chains' XML. Tag names differ in case between chains; a missing field is empty, never a crash. */
const ENTITIES: Record<string, string> = {
	'&amp;': '&',
	'&lt;': '<',
	'&gt;': '>',
	'&quot;': '"',
	'&apos;': "'",
	'&#39;': "'",
}
const text = (raw: string) =>
	raw
		.replace(/&(amp|lt|gt|quot|apos|#39);/g, m => ENTITIES[m] ?? m)
		.replace(/&#x0*[ad];|&#1[03];/gi, ' ')
		.replace(/\s+/g, ' ')
		.trim()
const field = (block: string, name: string): string => {
	const match = new RegExp(`<${name}>([^<]*)</${name}>`, 'i').exec(block)
	return match ? text(match[1] as string) : ''
}

/**
 * What is inside each `<Tag>...</Tag>`. One walk forward that ends at the first tag nobody closed: a lazy pattern
 * would search to the end again from every open tag, which a hostile file turns into hours.
 */
function* blocks(xml: string, tags: string): Generator<string> {
	const open = new RegExp(`<(${tags})>`, 'gi')
	for (let start = open.exec(xml); start; start = open.exec(xml)) {
		const close = new RegExp(`</${start[1]}>`, 'gi')
		close.lastIndex = open.lastIndex
		const end = close.exec(xml)
		if (!end) return
		yield xml.slice(open.lastIndex, end.index)
		open.lastIndex = close.lastIndex
	}
}

/** The StoreType of an online-only branch: nowhere to drive to. */
export const ONLINE_ONLY = '2'

/** `001-034`, or null when either part is not a short number: the code is searched for in file names. */
export const branchCode = (sub: string, id: string): string | null =>
	/^\d{0,4}$/.test(sub) && /^\d{1,4}$/.test(id) ? `${sub.padStart(3, '0')}-${id.padStart(3, '0')}` : null

export interface ParsedStore {
	/** `001-034`: the sub-chain and branch, as price file names carry them. */
	code: string
	name: string
	address: string
	/** The CBS settlement code or a name: chains send either. */
	city: string
}

export const parseStores = (xml: string): ParsedStore[] => {
	const out: ParsedStore[] = []
	const subs = [...blocks(xml, 'SubChain')]
	for (const sub of subs.length ? subs : [xml]) {
		const subId = field(sub, 'SubChainID')
		for (const block of blocks(sub, 'Store')) {
			const code = branchCode(subId, field(block, 'StoreID'))
			if (!code) continue
			if (field(block, 'StoreType') === ONLINE_ONLY) continue
			out.push({
				code,
				name: field(block, 'StoreName'),
				address: field(block, 'Address'),
				city: field(block, 'City'),
			})
		}
	}
	return out
}

export interface ParsedPrice {
	barcode: string
	name: string
	maker: string
	size: string
	/** agorot */
	price: number
}

export const parsePrices = (xml: string): ParsedPrice[] => {
	const out = new Map<string, ParsedPrice>()
	for (const block of blocks(xml, 'Item|Product')) {
		const barcode = field(block, 'ItemCode').replace(/^0+/, '')
		const price = Math.round(Number(field(block, 'ItemPrice')) * 100)
		// Codes under 8 digits are a chain's own (loose produce, deli): the same number is another item elsewhere.
		if (!/^\d{8,14}$/.test(barcode) || !Number.isFinite(price) || price <= 0) continue
		const quantity = Number(field(block, 'Quantity'))
		const unit = field(block, 'UnitQty')
		out.set(barcode, {
			barcode,
			name: (field(block, 'ItemName') || field(block, 'ItemNm')).slice(0, 120),
			maker: field(block, 'ManufactureName')
				.replace(/^לא ידוע$/, '')
				.slice(0, 60),
			size:
				quantity > 0 && unit && unit !== 'לא ידוע'
					? `${Number.isInteger(quantity) ? quantity : quantity.toFixed(1)} ${unit}`.slice(0, 30)
					: '',
			price,
		})
	}
	return [...out.values()]
}
