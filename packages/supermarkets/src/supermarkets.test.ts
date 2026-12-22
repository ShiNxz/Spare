import { describe, expect, test } from 'bun:test'
import {
	CHAINS,
	cityOf,
	cityOfStore,
	decode,
	knownStores,
	parsePrices,
	parseStores,
	portalOf,
	searchCities,
} from './index'

describe('files', () => {
	test('branches: padded codes, online ones left out', () => {
		const xml =
			'<Chain><SubChains><SubChain><SubChainID>1</SubChainID><Stores><Store><StoreID>34</StoreID><StoreType>1</StoreType><StoreName>א &amp; ב</StoreName><Address>הבנים 46</Address><City>6400</City></Store><Store><StoreID>9</StoreID><StoreType>2</StoreType></Store></Stores></SubChain></SubChains></Chain>'
		expect(parseStores(xml)).toEqual([{ code: '001-034', name: 'א & ב', address: 'הבנים 46', city: '6400' }])
	})
	test('the lists that ship: every branch is in a known city', () => {
		const lists = CHAINS.map(chain => knownStores(chain.id)).filter(list => list.length)
		expect(lists.map(list => list.length)).toEqual([98, 24])
		for (const store of lists.flat()) {
			expect(store.code).toMatch(/^\d{3}-\d{3}$/)
			expect(store.name).not.toBe('')
			expect(cityOfStore(store)).not.toBeNull()
		}
		expect(new Set(lists.flat().map(store => store.code + store.name)).size).toBe(122)
	})
	test('prices: agorot, real barcodes only', () => {
		const item = (code: string, price: string) =>
			`<Item><ItemCode>${code}</ItemCode><ItemName>גבינה</ItemName><UnitQty>גרם</UnitQty><Quantity>225.00</Quantity><ItemPrice>${price}</ItemPrice></Item>`
		expect(
			parsePrices(`<Items>${item('7290004129101', '15.90')}${item('12', '4')}${item('7290004129102', 'x')}</Items>`),
		).toEqual([{ barcode: '7290004129101', name: 'גבינה', maker: '', size: '225 גרם', price: 1590 }])
	})
	test('gzip', () => expect(decode(Bun.gzipSync('שלום'))).toBe('שלום'))
})

describe('hostile files', () => {
	const MB = 1024 * 1024
	test('a small gzip that expands past the limit is stopped while it expands', () => {
		const bomb = Bun.gzipSync(new Uint8Array(100 * MB))
		expect(bomb.length).toBeLessThan(MB)
		// zlib's own refusal: the whole file was never in memory.
		expect(() => decode(bomb)).toThrow(expect.objectContaining({ code: 'ERR_BUFFER_TOO_LARGE' }))
	})
	test('an endless download is cut, zipped or not', async () => {
		const carrefour = CHAINS.find(c => c.portal === 'carrefour')
		if (!carrefour) throw new Error('no such chain')
		for (const [first, limit] of [
			[new Uint8Array([0x1f, 0x8b]), 20],
			[new Uint8Array([60, 60]), 80],
		] as const) {
			let sent = 0
			let cancelled = false
			const endless = new ReadableStream<Uint8Array>({
				start: c => c.enqueue(first),
				pull(c) {
					// Ends in the end, so a reader with no limit fails the test and does not hang it.
					if (sent >= 120 * MB) return c.close()
					sent += MB
					c.enqueue(new Uint8Array(MB))
				},
				cancel() {
					cancelled = true
				},
			})
			const page = `const path = '20260101'; [{"name":"Stores7290055700007-202601010000.gz"}]`
			const portal = portalOf(carrefour, async url => new Response(url.endsWith('/') ? page : endless))
			await expect(portal.stores()).rejects.toThrow('file too large')
			expect(cancelled).toBe(true)
			expect(sent).toBeLessThan((limit + 3) * MB)
		}
	})
	test('tags that never close do not take quadratic time', () => {
		const started = performance.now()
		expect(parsePrices('<Item>'.repeat(200_000))).toEqual([])
		expect(parseStores('<SubChain>'.repeat(200_000))).toEqual([])
		expect(parseStores('<Store>'.repeat(200_000))).toEqual([])
		expect(performance.now() - started).toBeLessThan(2_000)
	})
	test('what came before a tag that never closes is kept', () => {
		const item = '<ITEM><ItemCode>7290004129101</ItemCode><ItemPrice>5</ItemPrice></item>'
		expect(parsePrices(`<Items>${item}${item.replaceAll('9101', '9102')}<Item><ItemCode>1`).length).toBe(2)
	})
})

describe('places', () => {
	test('a CBS code and a name', () => {
		const herzliya = cityOf('6400')
		expect(herzliya?.name).toContain('הרצל')
		expect(Math.abs((herzliya?.lat ?? 0) - 32.166)).toBeLessThan(0.03)
		expect(cityOf('תל אביב')?.name).toContain('תל אביב')
		expect(cityOf('')).toBeNull()
		expect(cityOf('הרצליה')?.lat).toBe(herzliya?.lat)
	})
	test('a branch with no city field', () => {
		expect(cityOfStore({ name: 'אשדוד', address: 'זבוטינסקי 27, סטאר סנטר', city: '0' })?.name).toBe('אשדוד')
	})
	test('search puts the big ones first', () => expect(searchCities('ירוש')[0]?.name).toBe('ירושלים'))
})
