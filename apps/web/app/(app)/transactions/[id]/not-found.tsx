import { ButtonLink, Card, Empty } from '@/components/ui'

const NotFound = () => (
	<Card>
		<Empty
			art="box"
			title="התנועה לא נמצאה"
			action={
				<ButtonLink href="/transactions" variant="primary">
					לכל התנועות
				</ButtonLink>
			}
		>
			יכול להיות שהיא נמחקה, או שכבר לא משתפים אותה עם הבית.
		</Empty>
	</Card>
)
export default NotFound
