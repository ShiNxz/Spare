import type { Metadata } from 'next'
import { LockSettings } from '@/components/settings/lock'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'נעילה וכניסות' }

const Page = async () => <LockSettings sessions={must(await (await serverApi()).me.sessions.get(), '/settings/lock')} />
export default Page
