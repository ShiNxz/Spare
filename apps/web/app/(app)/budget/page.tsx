import { redirect } from 'next/navigation'

/** The old address of the budgets: alerts and notifications already sent still point here. */
const Page = () => redirect('/budgets')
export default Page
