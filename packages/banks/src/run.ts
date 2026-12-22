import { fileURLToPath } from 'node:url'

export interface ScrapedTx {
	type: 'normal' | 'installments'
	identifier?: string | number
	date: string
	processedDate: string
	originalAmount: number
	originalCurrency: string
	chargedAmount: number
	chargedCurrency?: string
	description: string
	memo?: string
	status: 'completed' | 'pending'
	installments?: { number: number; total: number }
}
export interface ScrapedAccount {
	accountNumber: string
	balance?: number
	currency?: string
	savingsAccount?: boolean
	txns: ScrapedTx[]
}
export interface ScrapeResult {
	success: boolean
	errorType?: string
	message?: string
	/** How far the login got. `refused`: the details were sent and the bank did not let us in, whatever it called it. */
	login?: 'unsent' | 'refused' | 'accepted'
	accounts: ScrapedAccount[]
	otpLongTermToken?: string | null
}

export interface ScrapeInput {
	company: string
	credentials: Record<string, string>
	from: string
	/** Called when the bank sent a code; resolves with what the person typed. */
	onOtp: () => Promise<string>
	timeoutMs?: number
}

const WORKER = fileURLToPath(new URL('../worker.mjs', import.meta.url))

/** Runs the worker in its own Node process: a browser that hangs or leaks dies with it. */
export const scrape = async (input: ScrapeInput, worker = WORKER): Promise<ScrapeResult> => {
	let login: NonNullable<ScrapeResult['login']> = 'unsent'
	const child = Bun.spawn(['node', worker], {
		stdin: 'pipe',
		stdout: 'pipe',
		stderr: 'ignore',
		// The worker gets what a browser needs and none of our secrets.
		env: {
			PATH: process.env.PATH ?? '',
			HOME: process.env.HOME ?? '/tmp',
			TZ: 'Asia/Jerusalem',
			CHROMIUM_PATH: process.env.CHROMIUM_PATH ?? '',
		},
	})
	const write = (value: unknown) => {
		child.stdin.write(`${JSON.stringify(value)}\n`)
		child.stdin.flush()
	}
	const timer = setTimeout(() => child.kill('SIGKILL'), input.timeoutMs ?? 6 * 60_000)
	try {
		write({ company: input.company, credentials: input.credentials, from: input.from })
		const decoder = new TextDecoder()
		let buffer = ''
		for await (const chunk of child.stdout) {
			buffer += decoder.decode(chunk, { stream: true })
			let end = buffer.indexOf('\n')
			while (end >= 0) {
				const line = buffer.slice(0, end)
				buffer = buffer.slice(end + 1)
				end = buffer.indexOf('\n')
				if (!line.startsWith('{')) continue
				const message = JSON.parse(line) as { type: string; step?: string; result?: ScrapeResult }
				if (message.step === 'LOGGING_IN') login = 'refused'
				if (message.step === 'LOGIN_SUCCESS') login = 'accepted'
				if (message.type === 'otp') write({ code: await input.onOtp() })
				if (message.type === 'done' && message.result) return { ...message.result, login }
			}
		}
		return { success: false, errorType: 'TIMEOUT', login, accounts: [] }
	} catch (error) {
		return {
			success: false,
			errorType: 'GENERIC',
			login,
			message: error instanceof Error ? error.message.slice(0, 200) : undefined,
			accounts: [],
		}
	} finally {
		clearTimeout(timer)
		child.kill()
	}
}
