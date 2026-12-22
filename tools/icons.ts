/** bun tools/icons.ts: draws the app's icons (the pig on indigo) into apps/web. Uses the sharp that Next brings. */
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const store = join(root, 'node_modules/.bun')
const folder = readdirSync(store).find(name => name.startsWith('sharp@'))
if (!folder) throw new Error('sharp is not installed')
const { default: sharp } = await import(join(store, folder, 'node_modules/sharp'))

const pig = (body: string, dark: string, coin: string, eye: string) =>
	`<ellipse cx="16" cy="18" rx="11" ry="8.5" fill="${body}"/><path d="M8 24v4h4v-3M20 25v3h4v-4" fill="${dark}"/><path d="M8 12l-1-5 6 3z" fill="${dark}"/><rect x="3" y="16" width="5" height="6" rx="2" fill="${dark}"/><circle cx="10.500" cy="16" r="1.200" fill="${eye}"/><circle cx="18" cy="6" r="4" fill="${coin}"/>`
const color = pig('#FF9EC4', '#E8739F', '#FFC24B', '#5B1636')
const svg = (inner: string, scale: number, back: string) => {
	const move = (32 - 32 * scale) / 2
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${back}<g transform="translate(${move} ${move + 0.3}) scale(${scale})">${inner}</g></svg>`
}
const indigo = (rx: number) =>
	`<rect width="32" height="32" rx="${rx}" fill="#4B3BD3"/><circle cx="16" cy="16" r="12.500" fill="#fff"/>`
const png = (source: string, size: number, path: string) =>
	sharp(Buffer.from(source), { density: 1200 })
		.resize(size, size)
		.png()
		.toFile(join(root, 'apps/web', path))

const rounded = svg(color, 0.6, indigo(7))
const square = svg(color, 0.56, indigo(0))
writeFileSync(join(root, 'apps/web/app/icon.svg'), rounded)
await Promise.all([
	png(rounded, 192, 'public/icons/icon-192.png'),
	png(rounded, 512, 'public/icons/icon-512.png'),
	png(
		svg(color, 0.5, '<rect width="32" height="32" fill="#4B3BD3"/><circle cx="16" cy="16" r="10.800" fill="#fff"/>'),
		512,
		'public/icons/maskable-512.png',
	),
	png(square, 180, 'app/apple-icon.png'),
	png(svg(pig('#fff', '#fff', '#fff', '#fff'), 1, ''), 96, 'public/icons/badge-96.png'),
])
console.log('icons: written')
