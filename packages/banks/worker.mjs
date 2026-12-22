/**
 * One login, one read, on Node (the scraper drives Chromium through puppeteer, which needs Node). The job writes one
 * JSON line to stdin (never argv: a process list would show the password) and reads JSON lines from stdout:
 * {type:'progress',step}, {type:'otp'} (then a second stdin line carries the code), {type:'done',result}.
 */
import { createInterface } from 'node:readline'
import { createScraper } from 'israeli-bank-scrapers'

// The scraper's own debug output goes to stderr; stdout carries only our lines.
console.log = (...args) => console.error(...args)
const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const next = async () => {
	const { value, done } = await lines.next()
	if (done) throw new Error('stdin closed')
	return JSON.parse(value)
}

/** What the login gave to skip the code next time. The scraper returns it from login() and drops it from scrape(). */
let otpLongTermToken = null

try {
	const input = await next()
	const scraper = createScraper({
		companyId: input.company,
		startDate: new Date(input.from),
		combineInstallments: false,
		futureMonthsToScrape: 2,
		showBrowser: false,
		verbose: false,
		defaultTimeout: 60_000,
		timeout: 60_000,
		navigationRetryCount: 1,
		...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
		args: ['--no-sandbox', '--disable-dev-shm-usage'],
	})
	scraper.onProgress((_company, payload) => send({ type: 'progress', step: payload.type }))
	// ONE ZERO's scraper reports no login steps, and a refusal there is only a crash: tell where it stopped.
	if (input.company === 'oneZero') {
		const login = scraper.login.bind(scraper)
		const verifyCode = scraper.getLongTermTwoFactorToken.bind(scraper)
		// The email and the password go out only after the code was accepted, and the token it gave is good from then on.
		scraper.getLongTermTwoFactorToken = async code => {
			const result = await verifyCode(code)
			if (result.success) {
				otpLongTermToken = result.longTermTwoFactorAuthToken ?? null
				send({ type: 'progress', step: 'LOGGING_IN' })
			}
			return result
		}
		scraper.login = async credentials => {
			if (credentials.otpLongTermToken) send({ type: 'progress', step: 'LOGGING_IN' })
			const result = await login(credentials)
			if (result.success) send({ type: 'progress', step: 'LOGIN_SUCCESS' })
			return result
		}
	}
	// The scraper reports LOGGING_IN only after the submit step came back, and max sends the whole login inside that
	// step. The details can be at the bank from the moment the form is filled, so tell it then.
	if (scraper.fillInputs) {
		const fill = scraper.fillInputs.bind(scraper)
		scraper.fillInputs = async (...args) => {
			await fill(...args)
			send({ type: 'progress', step: 'LOGGING_IN' })
		}
	}
	const credentials = { ...input.credentials }
	if (input.company === 'oneZero' && !credentials.otpLongTermToken) {
		credentials.otpCodeRetriever = async () => {
			send({ type: 'otp' })
			return (await next()).code
		}
	}
	const result = await scraper.scrape(credentials)
	const accounts = (result.accounts ?? []).map(account => ({
		accountNumber: account.accountNumber,
		balance: account.balance,
		currency: account.currency,
		savingsAccount: account.savingsAccount,
		txns: account.txns.map(({ rawTransaction: _raw, ...tx }) => tx),
	}))
	send({
		type: 'done',
		result: {
			success: result.success,
			errorType: result.errorType,
			accounts,
			otpLongTermToken,
		},
	})
	process.exit(0)
} catch (error) {
	// The message only: a stack or the error's fields could carry what was typed.
	send({
		type: 'done',
		result: {
			success: false,
			errorType: 'GENERIC',
			message: String(error?.message ?? 'failed').slice(0, 200),
			accounts: [],
			otpLongTermToken,
		},
	})
	process.exit(0)
}
