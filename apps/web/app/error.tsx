'use client'
import { Button, Empty } from '@/components/ui'

/** For what the pages' own error screens do not catch: the signed-in layout itself, sign-in and the consent page. */
const ErrorPage = ({ retry }: { error: Error; retry: () => void }) => (
	<main className="flex min-h-dvh items-center justify-center">
		<Empty
			art="warn"
			title="האפליקציה לא נטענה"
			action={
				<Button variant="primary" onClick={retry}>
					לנסות שוב
				</Button>
			}
		>
			הנתונים שלך בסדר. אפשר לנסות שוב בעוד רגע.
		</Empty>
	</main>
)
export default ErrorPage
