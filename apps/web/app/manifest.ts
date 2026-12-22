import { BRAND_NAME } from 'core'
import type { MetadataRoute } from 'next'

const manifest = (): MetadataRoute.Manifest => ({
	id: '/',
	name: BRAND_NAME,
	short_name: BRAND_NAME,
	description: 'התשלומים הקבועים שלך, ומה יישאר בסוף החודש',
	lang: 'he',
	dir: 'rtl',
	start_url: '/',
	scope: '/',
	display: 'standalone',
	background_color: '#f7f7fc',
	theme_color: '#f7f7fc',
	icons: [
		{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
		{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
		{ src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
	],
	shortcuts: [
		{ name: 'הוספת הוצאה', url: '/transactions?add=1' },
		{ name: 'רשימת קניות', url: '/shopping' },
	],
})
export default manifest
