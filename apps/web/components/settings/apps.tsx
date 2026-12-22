'use client'

import { Unplug } from 'lucide-react'
import { useState } from 'react'
import { Avatar } from '@/components/art'
import { Button, Card, CardHead, Chip, Confirm, Empty, Notice, Rows, Segmented } from '@/components/ui'
import { useAct } from '@/lib/client'
import { Ago, CopyLine, SettingsHead, Steps } from './parts'
import { momentText } from './text'

interface App {
	clientId: string
	name: string
	site: string | null
	access: 'read' | 'write'
	connectedAt: string | null
	lastUsedAt: string | null
}

const HOW = [
	{ value: 'claude', label: 'Claude' },
	{ value: 'code', label: 'Claude Code' },
	{ value: 'other', label: 'אחרת' },
] as const

export const AppsSettings = ({ address, apps }: { address: string; apps: App[] }) => {
	const { act, busy } = useAct()
	const [how, setHow] = useState<(typeof HOW)[number]['value']>('claude')
	const [leaving, setLeaving] = useState<App | null>(null)
	const reachable = address.startsWith('https://')
	return (
		<>
			<SettingsHead title="אפליקציות AI" sub="לשאול את Claude או אפליקציה אחרת על הכסף שלך, מתוך האפליקציה שלה" />
			<Card>
				<CardHead title="אפליקציות מחוברות" />
				{apps.length ? (
					<Rows>
						{apps.map(app => (
							<div key={app.clientId} className="flex items-start gap-3 py-3">
								<Avatar name={app.name} size={44} />
								<div className="min-w-0 flex-1">
									<p className="flex flex-wrap items-center gap-2">
										<bdi className="font-semibold break-words">{app.name}</bdi>
										<Chip
											className={app.access === 'write' ? 'bg-warn-soft! shadow-none!' : 'bg-good-soft! shadow-none!'}
										>
											{app.access === 'write' ? 'קוראת ומשנה' : 'קוראת בלבד'}
										</Chip>
									</p>
									<p className="mt-1 text-sm text-mute">
										{app.site ? (
											<>
												<bdi>{app.site}</bdi>,{' '}
											</>
										) : null}
										{app.connectedAt ? `חוברה ${momentText(app.connectedAt)}` : null}
									</p>
									<p className="text-sm text-mute">
										{app.lastUsedAt ? (
											<>
												שימוש אחרון <Ago at={app.lastUsedAt} />
											</>
										) : (
											'עוד לא השתמשה בחיבור'
										)}
									</p>
								</div>
								<Button size="sm" variant="quiet" className="min-h-11 text-bad" onClick={() => setLeaving(app)}>
									<Unplug size={18} aria-hidden="true" />
									ניתוק
								</Button>
							</div>
						))}
					</Rows>
				) : (
					<Empty art="spark" title="אין אפליקציות מחוברות">
						מחברים לפי השלבים כאן. כל חיבור דורש אישור שלך, ואפשר לבחור קריאה בלבד.
					</Empty>
				)}
			</Card>
			<Card>
				<CardHead title="לחבר אפליקציה" />
				<div className="flex flex-col gap-5">
					<CopyLine label="הכתובת לחיבור (MCP)" value={address} />
					{reachable ? null : (
						<Notice tone="warn" title="הכתובת הזו פתוחה רק מהמחשב הזה">
							Claude באינטרנט ובטלפון צריך כתובת שמתחילה ב-https ונגישה מבחוץ. אפליקציה שרצה על אותו מחשב יכולה להתחבר
							גם כך.
						</Notice>
					)}
					<Segmented label="מה מחברים" value={how} onChange={setHow} options={HOW} />
					{how === 'claude' ? (
						<Steps>
							<p>
								ב-<bdi>claude.ai</bdi> או באפליקציה פותחים <bdi className="font-semibold">Settings</bdi> ואז{' '}
								<bdi className="font-semibold">Connectors</bdi>
							</p>
							<p>
								בוחרים <bdi className="font-semibold">Add custom connector</bdi>, נותנים שם ומדביקים את הכתובת
							</p>
							<p>
								לוחצים <bdi className="font-semibold">Connect</bdi>. ייפתח כאן עמוד אישור, ובו בוחרים אם מותר רק לקרוא
								או גם לשנות
							</p>
							<p>אפשר לשאול, למשל: "כמה יישאר לי בסוף החודש?"</p>
						</Steps>
					) : how === 'code' ? (
						<Steps>
							<div className="flex flex-col gap-2">
								<p>מריצים בטרמינל:</p>
								<CopyLine label="פקודה" value={`claude mcp add --transport http spare ${address}`} wrap />
							</div>
							<p>
								בתוך Claude Code כותבים <bdi className="font-semibold">/mcp</bdi>, בוחרים בחיבור ומאשרים בדפדפן
							</p>
						</Steps>
					) : (
						<p>
							כל אפליקציה שתומכת בחיבור MCP מרחוק עם אישור OAuth יכולה להתחבר. מדביקים בה את הכתובת, והיא תפתח כאן את
							עמוד האישור.
						</p>
					)}
				</div>
			</Card>
			<Card>
				<CardHead title="מה אפליקציה מחוברת רואה" />
				<ul className="flex list-disc flex-col gap-1.5 ps-5 marker:text-act-mid">
					<li>תנועות, תשלומים קבועים, יתרות, תקציבים, יעדים ורשימת קניות.</li>
					<li>היא לא רואה פרטי כניסה לבנק ולא חשבונות פרטיים של אחרים בבית.</li>
					<li>היא לא יכולה להעביר כסף או לשלם.</li>
					<li>מה שהיא קוראת עובר לחברה שמפעילה אותה, לפי התנאים של אותה חברה.</li>
				</ul>
			</Card>
			<Confirm
				open={leaving !== null}
				onClose={() => setLeaving(null)}
				title={`לנתק את ${leaving?.name ?? ''}?`}
				yes="לנתק"
				danger
				busy={busy}
				onYes={async () => {
					if (
						leaving &&
						(await act(api => api.me.apps({ clientId: leaving.clientId }).delete(), { done: 'האפליקציה נותקה' }))
					)
						setLeaving(null)
				}}
			>
				הגישה שלה נפסקת מיד. מה שהיא כבר קראה נשאר אצלה, ומה ששינתה כאן נשאר כמו שהוא.
			</Confirm>
		</>
	)
}
