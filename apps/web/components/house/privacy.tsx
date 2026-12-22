import type { Visibility } from 'core'
import { ACCOUNT_ART, Avatar, Disc } from '@/components/art'
import { Card, CardHead, Money, Row, Rows, TextLink } from '@/components/ui'
import { ago } from '@/lib/format'
import type { Account, House } from './types'

const SEES: Record<Visibility, string> = {
	private: 'פרטי, רואים רק הוצאות שסימנת',
	balance: 'רואים את היתרה בלבד',
	shared: 'פתוח לבית, יתרה ותנועות',
}

/** What the others can see of the viewer's accounts, and what they opened in return. */
export const Privacy = ({ house, accounts }: { house: House; accounts: Account[] }) => (
	<Card>
		<CardHead title="מה רואים בבית">
			<TextLink href="/settings/accounts">לשנות</TextLink>
		</CardHead>
		<h3 className="text-[15px] font-semibold text-mute">החשבונות שלי</h3>
		{accounts.length ? (
			<Rows>
				{accounts.map(a => (
					<Row
						key={a.id}
						start={<Disc name={ACCOUNT_ART[a.kind]} size={38} />}
						title={a.name}
						sub={SEES[a.visibility]}
					/>
				))}
			</Rows>
		) : (
			<p className="py-3">עוד אין חשבונות.</p>
		)}
		{house.members.length > 1 ? (
			<>
				<h3 className="mt-3 text-[15px] font-semibold text-mute">מה פתחו לי</h3>
				{house.accounts.length ? (
					<Rows>
						{house.accounts.map(a => {
							const i = house.members.findIndex(m => m.id === a.userId)
							return (
								<Row
									key={a.id}
									start={<Avatar name={house.members[i]?.name ?? ''} index={i} size={34} />}
									title={a.name}
									sub={house.members[i]?.name}
									end={a.balance === null ? null : <Money value={a.balance} className="font-bold" />}
								/>
							)
						})}
					</Rows>
				) : (
					<p className="py-2 text-[15px]">אף אחד עוד לא פתח חשבון. רואים רק הוצאות שסומנו כמשותפות.</p>
				)}
			</>
		) : null}
	</Card>
)

/** The last things written on shared expenses. */
export const Comments = ({ house }: { house: House }) =>
	house.comments.length ? (
		<Card>
			<CardHead title="מה נכתב על הוצאות" />
			<Rows>
				{house.comments.map(c => {
					const i = house.members.findIndex(m => m.id === c.userId)
					return (
						<Row
							key={c.id}
							href={`/transactions/${c.transactionId}`}
							start={<Avatar name={house.members[i]?.name ?? ''} index={i} size={36} />}
							title={c.text}
							sub={`${c.name}, ${ago(c.at)}`}
						/>
					)
				})}
			</Rows>
		</Card>
	) : null
