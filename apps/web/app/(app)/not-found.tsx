import { ButtonLink, Card, Empty } from '@/components/ui'

/** Inside the app's frame: an id that is wrong, deleted, or belongs to someone else looks the same. */
const NotFound = () => (
	<Card>
		<Empty
			art="box"
			title="לא מצאנו את זה"
			action={
				<ButtonLink href="/" variant="primary">
					לעמוד הבית
				</ButtonLink>
			}
		>
			יכול להיות שזה נמחק, שהקישור לא נכון, או שזה כבר לא משותף איתך.
		</Empty>
	</Card>
)
export default NotFound
