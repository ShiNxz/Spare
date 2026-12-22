import type { Metadata } from 'next'
import { AppsSettings } from '@/components/settings/apps'
import { must, serverApi } from '@/lib/server'

export const metadata: Metadata = { title: 'אפליקציות AI' }

const Page = async () => <AppsSettings {...must(await (await serverApi()).me.apps.get(), '/settings/apps')} />
export default Page
