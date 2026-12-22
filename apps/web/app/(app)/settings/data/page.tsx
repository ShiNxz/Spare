import type { Metadata } from 'next'
import { DataSettings } from '@/components/settings/data'

export const metadata: Metadata = { title: 'הנתונים שלי' }

const Page = () => <DataSettings />
export default Page
