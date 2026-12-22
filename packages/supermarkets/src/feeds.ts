import { gunzipSync } from 'node:zlib'

/**
 * The price files every large food chain must publish (the Food Law's price transparency rules): a list of branches,
 * and a full price list per branch, as XML. Each portal is different; this reads the three that answer today.
 */
export interface ChainSource {
	id: string
	name: string
	portal: 'cerberus' | 'shufersal' | 'carrefour'
	/** The public user name of the shared portal. No password: the chains publish it for everyone. */
	user?: string
	/** Its branch list in the archive (see archive.ts). */
	archive: string
}

/** The chain's id is its GS1 number, as the files carry it. */
export const CHAINS: ChainSource[] = [
	{ id: '7290027600007', name: 'שופרסל', portal: 'shufersal', archive: 'shufersal/store_file_shufersal.csv' },
	{
		id: '7290058140886',
		name: 'רמי לוי',
		portal: 'cerberus',
		user: 'RamiLevi',
		archive: 'ramilevy/store_file_rami_levy.csv',
	},
	{
		id: '7290803800003',
		name: 'יוחננוף',
		portal: 'cerberus',
		user: 'yohananof',
		archive: 'yohananof/store_file_yohananof.csv',
	},
	{
		id: '7290055700007',
		name: 'קרפור',
		portal: 'carrefour',
		archive: 'yaynotbitanandcarrefour/store_file_yayno_bitan_and_carrefour.csv',
	},
	{
		id: '7290103152017',
		name: 'אושר עד',
		portal: 'cerberus',
		user: 'osherad',
		archive: 'osherad/store_file_osher_ad.csv',
	},
	{
		id: '7290873255550',
		name: 'טיב טעם',
		portal: 'cerberus',
		user: 'TivTaam',
		archive: 'tivtaam/store_file_tiv_taam.csv',
	},
	{
		id: '7290785400000',
		name: 'קשת טעמים',
		portal: 'cerberus',
		user: 'Keshet',
		archive: 'keshet/store_file_keshet.csv',
	},
]

/** Some chains list a branch under sub-chain 1 and name its price file with 000: the branch number decides. */
const isPriceOf = (code: string) => {
	const branch = code.split('-')[1] ?? ''
	if (!/^\d+$/.test(branch)) return () => false
	const pattern = new RegExp(`^PriceFull\\d+-(\\d{3}-)?${branch}-\\d{8}`)
	return (name: string) => pattern.test(name)
}

const AGENT = 'Mozilla/5.0 (compatible; price-compare/1.0)'
const CERBERUS = 'https://url.publishedprices.co.il'
const SHUFERSAL = 'https://prices.shufersal.co.il'
const CARREFOUR = 'https://prices.carrefour.co.il'
const MAX_FILE = 80 * 1024 * 1024
/** What a file may weigh on the way here, when zipped: the largest real ones are a few megabytes. */
const MAX_ZIPPED = 20 * 1024 * 1024

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

export interface Portal {
	/** The newest file of a kind, for one branch or for the whole chain (`Stores`). */
	stores(): Promise<string | null>
	prices(code: string): Promise<string | null>
}

/** The timestamp a file name ends with sorts as text: the largest is the newest. */
const newest = (names: readonly string[]): string | null => {
	const stamp = (name: string) =>
		name
			.replace(/\.(gz|xml|zip)$/i, '')
			.split('-')
			.slice(-2)
			.join('')
	return names.length ? names.reduce((a, b) => (stamp(b) > stamp(a) ? b : a)) : null
}

export const decode = (bytes: Uint8Array): string => {
	const data = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes, { maxOutputLength: MAX_FILE }) : bytes
	if (data.length > MAX_FILE) throw new Error('file too large')
	if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
	return new TextDecoder().decode(data)
}

/** Reads a body piece by piece and stops at the limit: a broken or hostile portal must not fill the memory. */
const readBody = async (response: Response): Promise<Uint8Array> => {
	const chunks: Uint8Array[] = []
	let size = 0
	let max = MAX_FILE
	for await (const chunk of response.body ?? []) {
		if (!size && chunk[0] === 0x1f && (chunk.length < 2 || chunk[1] === 0x8b)) max = MAX_ZIPPED
		size += chunk.length
		if (size > max) throw new Error('file too large')
		chunks.push(chunk)
	}
	return Buffer.concat(chunks)
}

/** A body as text, zipped or not, within the size limits. */
export const readText = async (response: Response): Promise<string> => decode(await readBody(response))

export const readFile = async (fetcher: Fetch, url: string, headers: Record<string, string> = {}): Promise<string> => {
	const response = await fetcher(url, {
		headers: { 'user-agent': AGENT, ...headers },
		signal: AbortSignal.timeout(120_000),
	})
	if (!response.ok) throw new Error(`HTTP ${response.status}`)
	return readText(response)
}
const readPage = async (fetcher: Fetch, url: string): Promise<string> => readFile(fetcher, url)

const shufersal = (fetcher: Fetch): Portal => {
	const find = async (category: number, store: number, prefix: string) => {
		const html = await readPage(fetcher, `${SHUFERSAL}/FileObject/UpdateCategory?catID=${category}&storeId=${store}`)
		const links = [...html.matchAll(/href="(https:\/\/[^"]+)"/g)].map(m => (m[1] as string).replaceAll('&amp;', '&'))
		const byName = new Map(
			links.filter(l => l.includes(`/${prefix}`)).map(l => [new URL(l).pathname.split('/').pop() ?? '', l]),
		)
		const name = newest([...byName.keys()])
		return name ? readFile(fetcher, byName.get(name) as string) : null
	}
	return { stores: () => find(5, 0, 'Stores'), prices: code => find(2, Number(code.split('-')[1]), 'PriceFull') }
}

const carrefour = (fetcher: Fetch): Portal => {
	let page: Promise<{ path: string; names: string[] }> | null = null
	const list = () => {
		page ??= readPage(fetcher, `${CARREFOUR}/`).then(html => ({
			path: /const path = '(\d{8})'/.exec(html)?.[1] ?? '',
			names: [...html.matchAll(/"name":"([A-Za-z0-9_.-]+)"/g)].map(m => m[1] as string),
		}))
		return page
	}
	const find = async (test: (name: string) => boolean) => {
		const { path, names } = await list()
		const name = newest(names.filter(test))
		return name && path ? readFile(fetcher, `${CARREFOUR}/${path}/${name}`) : null
	}
	return { stores: () => find(n => n.startsWith('Stores')), prices: code => find(isPriceOf(code)) }
}

const cerberus = (fetcher: Fetch, user: string): Portal => {
	let session: Promise<{ cookie: string; token: string }> | null = null
	const tokenIn = (html: string) => /name="csrftoken" content="([^"]+)"/.exec(html)?.[1] ?? ''
	const cookieOf = (response: Response, before = '') => {
		const jar = new Map(
			before
				.split('; ')
				.filter(Boolean)
				.map(c => [c.split('=')[0] as string, c]),
		)
		for (const line of response.headers.getSetCookie()) {
			const pair = line.split(';')[0] as string
			jar.set(pair.split('=')[0] as string, pair)
		}
		return [...jar.values()].join('; ')
	}
	const open = async () => {
		const first = await fetcher(`${CERBERUS}/login`, {
			headers: { 'user-agent': AGENT },
			signal: AbortSignal.timeout(30_000),
		})
		let cookie = cookieOf(first)
		const login = await fetcher(`${CERBERUS}/login/user`, {
			method: 'POST',
			redirect: 'manual',
			headers: { 'user-agent': AGENT, cookie, 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				r: '',
				username: user,
				password: '',
				Submit: 'Sign in',
				csrftoken: tokenIn(decode(await readBody(first))),
			}).toString(),
			signal: AbortSignal.timeout(30_000),
		})
		if (!/\/file/.test(login.headers.get('location') ?? '')) throw new Error('the price portal refused the sign-in')
		cookie = cookieOf(login, cookie)
		const files = await fetcher(`${CERBERUS}/file`, {
			headers: { 'user-agent': AGENT, cookie },
			signal: AbortSignal.timeout(30_000),
		})
		cookie = cookieOf(files, cookie)
		return { cookie, token: tokenIn(decode(await readBody(files))) }
	}
	const find = async (search: string, test: (name: string) => boolean) => {
		session ??= open()
		const { cookie, token } = await session
		const response = await fetcher(`${CERBERUS}/file/json/dir`, {
			method: 'POST',
			headers: { 'user-agent': AGENT, cookie, 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				sEcho: '1',
				iColumns: '5',
				iDisplayStart: '0',
				iDisplayLength: '1000',
				sSearch: search,
				cd: '/',
				csrftoken: token,
			}).toString(),
			signal: AbortSignal.timeout(60_000),
		})
		if (!response.ok) throw new Error(`HTTP ${response.status}`)
		const body = JSON.parse(decode(await readBody(response))) as { aaData?: { fname?: string }[] }
		const name = newest((body.aaData ?? []).map(row => row.fname ?? '').filter(test))
		return name ? readFile(fetcher, `${CERBERUS}/file/d/${encodeURIComponent(name)}`, { cookie }) : null
	}
	return {
		stores: () => find('Stores', n => /^Stores/i.test(n)),
		prices: code => find('PriceFull', isPriceOf(code)),
	}
}

export const portalOf = (chain: ChainSource, fetcher: Fetch = fetch): Portal =>
	chain.portal === 'shufersal'
		? shufersal(fetcher)
		: chain.portal === 'carrefour'
			? carrefour(fetcher)
			: cerberus(fetcher, chain.user ?? '')
