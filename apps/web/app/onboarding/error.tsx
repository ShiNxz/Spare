'use client'
import { Button, Empty } from '@/components/ui'

const ErrorPage = ({ retry }: { error: Error; retry: () => void }) => (
	<main className="flex min-h-dvh items-center justify-center">
		<Empty
			art="warn"
			title="השלב לא נטען"
			action={
				<Button variant="primary" onClick={retry}>
					לנסות שוב
				</Button>
			}
		>
			מה שכבר מילאת נשמר. אפשר לנסות שוב בעוד רגע.
		</Empty>
	</main>
)
export default ErrorPage
