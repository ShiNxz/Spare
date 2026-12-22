import { type ChainSource, type Fetch, readFile, readText } from './feeds'
import { branchCode, ONLINE_ONLY, type ParsedStore } from './parse'

/**
 * The chains' own branch files, as the Open Israeli Supermarkets project collects them every night into a public
 * dataset (no key; CC BY-NC-SA). For the days a chain's file is missing from its portal: the portals keep a file for
 * two or three days only, this keeps every version.
 */
const DATASET = 'https://www.kaggle.com/api/v1/datasets'
const NAME = 'erlichsefi/israeli-supermarkets-2024'
/** A version is a day. A list older than this is not worth looking for. */
const VERSIONS_BACK = 21

/** Rows of a CSV with quoted fields, which may hold commas, line breaks and doubled quotes. */
export const parseCsv = (text: string): string[][] => {
	const rows: string[][] = []
	let row: string[] = []
	let field = ''
	let quoted = false
	for (let i = 0; i < text.length; i++) {
		const char = text[i] as string
		if (quoted) {
			if (char !== '"') field += char
			else if (text[i + 1] === '"') {
				field += '"'
				i++
			} else quoted = false
		} else if (char === '"') quoted = true
		else if (char === ',') {
			row.push(field)
			field = ''
		} else if (char === '\n') {
			row.push(field)
			rows.push(row)
			row = []
			field = ''
		} else if (char !== '\r') field += char
	}
	if (field || row.length) rows.push([...row, field])
	return rows
}

/**
 * The dataset leaves a field empty when it repeats the row above, and writes '' where it was really empty.
 * A version may hold two days: the newer one counts. Rows of another chain are left out.
 */
export const parseArchivedStores = (csv: string, chainId: string): ParsedStore[] => {
	const [head = [], ...rows] = parseCsv(csv)
	const files = new Map<string, Map<string, ParsedStore>>()
	const last = new Map<string, string>()
	for (const row of rows) {
		if (row.length < head.length) continue
		head.forEach((name, i) => {
			if (row[i]) last.set(name.trim().toLowerCase(), (row[i] as string).replace(/\s+/g, ' ').trim())
		})
		const value = (name: string) => (last.get(name) ?? '').replace(/^''$/, '')
		const code = branchCode(value('subchainid'), value('storeid'))
		if (!code || value('chainid') !== chainId || value('storetype') === ONLINE_ONLY) continue
		const file = value('file_name')
		const stores = files.get(file) ?? new Map<string, ParsedStore>()
		stores.set(code, { code, name: value('storename'), address: value('address'), city: value('city') })
		files.set(file, stores)
	}
	const newest = [...files.keys()].sort().at(-1)
	return newest === undefined ? [] : [...(files.get(newest) as Map<string, ParsedStore>).values()]
}

/** The last branch list the chain published, or none. */
export const archivedStores = async (chain: ChainSource, fetcher: Fetch = fetch): Promise<ParsedStore[]> => {
	const about = JSON.parse(await readFile(fetcher, `${DATASET}/view/${NAME}`)) as { currentVersionNumber?: number }
	const current = about.currentVersionNumber
	if (!Number.isInteger(current)) throw new Error('the archive has no version number')
	for (let version = current as number; version > 0 && version > (current as number) - VERSIONS_BACK; version--) {
		const url = `${DATASET}/download/${NAME}/${encodeURIComponent(chain.archive)}?datasetVersionNumber=${version}`
		const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) })
		if (response.status === 404) {
			await response.body?.cancel()
			continue
		}
		if (!response.ok) throw new Error(`HTTP ${response.status}`)
		const stores = parseArchivedStores(await readText(response), chain.id)
		if (stores.length) return stores
	}
	return []
}
