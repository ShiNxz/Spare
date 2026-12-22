'use client'
import { Button, Empty } from '@/components/ui'

const ErrorPage = ({ retry }: { error: Error; retry: () => void }) => (
	<Empty
		art="warn"
		title="העמוד לא נטען"
		action={
			<Button variant="primary" onClick={retry}>
				לנסות שוב
			</Button>
		}
	>
		הנתונים שלך בסדר, רק הטעינה נכשלה.
	</Empty>
)
export default ErrorPage
