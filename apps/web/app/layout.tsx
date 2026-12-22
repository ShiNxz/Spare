import { BRAND_NAME } from 'core'
import type { Metadata, Viewport } from 'next'
import { Rubik } from 'next/font/google'
import type { ReactNode } from 'react'
import { PwaRuntime } from '@/components/pwa'
import { Toasts } from '@/components/toasts'
import './globals.css'

const rubik = Rubik({ subsets: ['hebrew', 'latin'], variable: '--font-rubik', display: 'swap' })

export const metadata: Metadata = {
	title: { default: BRAND_NAME, template: `%s | ${BRAND_NAME}` },
	description: 'התשלומים הקבועים שלך, ומה יישאר בסוף החודש',
	applicationName: BRAND_NAME,
	appleWebApp: { capable: true, title: BRAND_NAME, statusBarStyle: 'default' },
	formatDetection: { telephone: false },
	robots: { index: false, follow: false },
}
export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: '#f7f7fc',
}

const Layout = ({ children }: { children: ReactNode }) => (
	<html lang="he" dir="rtl" className={rubik.variable} suppressHydrationWarning>
		<body>
			{children}
			<Toasts />
			<PwaRuntime />
		</body>
	</html>
)
export default Layout
