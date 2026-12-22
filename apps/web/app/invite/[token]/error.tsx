'use client'
import { Button, Empty } from '@/components/ui'

const ErrorPage = ({ retry }: { error: Error; retry: () => void }) => (
	<main className="flex min-h-dvh items-center justify-center">
		<Empty
			art="warn"
			title="ההזמנה לא נטענה"
			action={
				<Button variant="primary" onClick={retry}>
					לנסות שוב
				</Button>
			}
		>
			ההזמנה עצמה בסדר. אפשר לנסות שוב בעוד רגע.
		</Empty>
	</main>
)
export default ErrorPage
