/**
 * bun tools/dev-session.ts <phone> [demo|onboarded]: signs in on the local stack with the fixed development code and
 * prints the cookie, for trying pages with curl. Local only.
 */
const [phone = '+972552345631', mode] = process.argv.slice(2)
const web = 'http://localhost:4600'
const send = (path: string, body: unknown, cookie = '', method = 'POST') =>
	fetch(`${web}/api${path}`, {
		method,
		headers: { 'content-type': 'application/json', origin: web, cookie },
		body: JSON.stringify(body),
	})
const sent = await send('/auth/phone-number/send-otp', { phoneNumber: phone })
if (!sent.ok) throw new Error(`no code: ${sent.status} ${await sent.text()}`)
const signed = await send('/auth/phone-number/verify', { phoneNumber: phone, code: '123456' })
if (!signed.ok) throw new Error(`sign-in failed: ${signed.status} ${await signed.text()}`)
const cookie = signed.headers
	.getSetCookie()
	.map(value => value.split(';')[0])
	.join('; ')
if (mode) {
	await send('/me', { name: 'נועה' }, cookie, 'PATCH')
	await send('/me/onboarded', {}, cookie)
	if (mode === 'demo') console.error('demo:', (await send('/me/demo', {}, cookie)).status)
}
console.log(cookie)
