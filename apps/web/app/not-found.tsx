import { ButtonLink, Empty } from '@/components/ui'

const NotFound = () => (
	<main className="flex min-h-dvh items-center justify-center">
		<Empty
			art="box"
			title="אין כאן כלום"
			action={
				<ButtonLink href="/" variant="primary">
					לעמוד הבית
				</ButtonLink>
			}
		>
			הקישור לא נכון, או שזה כבר נמחק.
		</Empty>
	</main>
)
export default NotFound
