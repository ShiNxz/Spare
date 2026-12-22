/**
 * The project-local Postgres 18 for the agent stack and tests:
 *
 *   bun infra:up       start it (initializes on the first run), idempotent
 *   bun infra:down     stop it
 *   bun infra:status   print it; exits 1 unless it is up
 *
 * Homebrew's binaries (postgres, initdb, pg_ctl, psql, createdb), with every
 * byte of data under .data/ (gitignored), so the owner sets nothing up.
 * Postgres listens on 127.0.0.1:5470 only, with its socket inside .data/pg,
 * superuser `yitra` and trust auth for local connections. `yitra_agent` is the
 * agent stack's database (`bun dev:agent`); tests create and drop their own.
 * The owner's `bun dev` never uses it: that runs on the remote dev database.
 *
 * It never touches Homebrew's own services or another project's ports: 5433
 * and 5434 belong to the owner's other projects. The port is a constant on
 * purpose, and down only stops a server proven to be ours (through its data
 * directory).
 */
import { existsSync, mkdirSync, readFileSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { createConnection } from 'node:net'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dir, '..')
const DATA = join(ROOT, '.data')
const LOCK = join(DATA, '.infra-lock')

const PG = {
	data: join(DATA, 'pg'),
	log: join(DATA, 'pg.log'),
	host: '127.0.0.1',
	port: 5470,
	user: 'yitra',
	major: 18,
	// The agent stack's database (bun dev:agent, bun db:migrate:agent). Tests make their own yitra_t_* ones.
	databases: ['yitra', 'yitra_agent'],
} as const

/** Homebrew's prefixes after the caller's PATH, so a shell without them still finds the binaries. */
const SEARCH_PATH = [process.env.PATH ?? '', '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':')

const bin = (name: string): string => {
	const found = Bun.which(name, { PATH: SEARCH_PATH })
	if (!found) fail(`${name} was not found on PATH or in Homebrew's bin. Install it: brew install postgresql@18`)
	return found
}

interface RunResult {
	ok: boolean
	code: number
	out: string
	err: string
}

/**
 * The caller's environment without PG* variables (a PGOPTIONS or PGDATABASE in the shell would change what
 * the commands below do) and with a valid locale: on macOS the postmaster aborts with "became multithreaded
 * during startup" when LC_ALL is unset or invalid.
 */
const childEnv = (): Record<string, string> => {
	const env: Record<string, string> = {}
	for (const [key, value] of Object.entries(process.env)) {
		if (value !== undefined && !key.startsWith('PG')) env[key] = value
	}
	env.LC_ALL = 'en_US.UTF-8'
	env.LANG = 'en_US.UTF-8'
	return env
}

/** Arguments as an array, never a shell string: paths are passed as they are. */
const run = (cmd: string[]): RunResult => {
	const result = Bun.spawnSync({ cmd, env: childEnv(), stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
	return {
		ok: result.exitCode === 0,
		code: result.exitCode,
		out: result.stdout.toString().trim(),
		err: result.stderr.toString().trim(),
	}
}

let lockHeld = false

function fail(message: string): never {
	console.error(`infra: ${message}`)
	if (lockHeld) rmdirSync(LOCK)
	process.exit(1)
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

/** True when anything accepts a TCP connection on 127.0.0.1:port. */
const portTaken = (port: number): Promise<boolean> =>
	new Promise(done => {
		const socket = createConnection({ host: '127.0.0.1', port })
		const finish = (taken: boolean) => {
			socket.destroy()
			done(taken)
		}
		socket.setTimeout(1_000, () => finish(false))
		socket.once('connect', () => finish(true))
		socket.once('error', () => finish(false))
	})

/**
 * Two agents may run infra:up at the same moment; initdb on one directory twice
 * corrupts it. A directory lock (mkdir is atomic), taken over when older than two
 * minutes because a killed run never releases it.
 */
const withLock = async <T>(work: () => Promise<T>): Promise<T> => {
	mkdirSync(DATA, { recursive: true, mode: 0o700 })
	const deadline = Date.now() + 90_000
	for (;;) {
		try {
			mkdirSync(LOCK)
			lockHeld = true
			break
		} catch {
			const age = existsSync(LOCK) ? Date.now() - statSync(LOCK).mtimeMs : 0
			if (age > 120_000) {
				rmdirSync(LOCK)
				continue
			}
			if (Date.now() > deadline) fail(`another infra command holds ${LOCK}; remove it if no infra command is running`)
			await sleep(500)
		}
	}
	try {
		return await work()
	} finally {
		lockHeld = false
		rmdirSync(LOCK)
	}
}

const psql = (database: string, sql: string): RunResult =>
	run([
		bin('psql'),
		'-X',
		'-h',
		PG.host,
		'-p',
		String(PG.port),
		'-U',
		PG.user,
		'-d',
		database,
		'-v',
		'ON_ERROR_STOP=1',
		'-tAc',
		sql,
	])

const pgRunning = (): boolean =>
	existsSync(join(PG.data, 'PG_VERSION')) && run([bin('pg_ctl'), 'status', '-D', PG.data]).ok

const checkPostgresVersion = () => {
	const version = run([bin('postgres'), '--version'])
	const major = Number(version.out.match(/\(PostgreSQL\) (\d+)/)?.[1])
	if (major !== PG.major)
		fail(`expected PostgreSQL ${PG.major}, found "${version.out}". brew install postgresql@${PG.major}`)
	const versionFile = join(PG.data, 'PG_VERSION')
	if (existsSync(versionFile)) {
		const dataMajor = Number(readFileSync(versionFile, 'utf8').trim())
		if (dataMajor !== PG.major) fail(`${PG.data} was made by PostgreSQL ${dataMajor}, not ${PG.major}`)
	}
}

const initPostgres = () => {
	console.log(`postgres: initializing ${PG.data}`)
	const init = run([
		bin('initdb'),
		'-D',
		PG.data,
		'-U',
		PG.user,
		'--auth=trust',
		'--encoding=UTF8',
		// The common production images run en_US.utf8; matching it keeps sorting and lower() the same.
		'--locale=en_US.UTF-8',
		'--no-instructions',
	])
	if (!init.ok) fail(`initdb failed:\n${init.err || init.out}`)

	// Appended, so these win over initdb's defaults (the last setting in the file counts).
	// The socket directory is relative to the data directory, so a moved checkout still works.
	const conf = join(PG.data, 'postgresql.conf')
	writeFileSync(
		conf,
		`${readFileSync(conf, 'utf8')}
# --- Yitra project-local settings (tools/infra.ts) ---
listen_addresses = '${PG.host}'
port = ${PG.port}
unix_socket_directories = '.'
# The agent api's pool, drizzle-kit studio and parallel test databases share one server.
max_connections = 200
`,
	)

	// Replaces initdb's file: trust for local connections only, nothing for other hosts.
	writeFileSync(
		join(PG.data, 'pg_hba.conf'),
		`# Yitra project-local cluster (tools/infra.ts). Trust, local connections only.
# TYPE  DATABASE  USER  ADDRESS       METHOD
local   all       all                 trust
host    all       all   127.0.0.1/32  trust
`,
	)
}

const ensureDatabases = () => {
	for (const name of PG.databases) {
		const exists = psql('postgres', `select 1 from pg_database where datname = '${name}'`)
		if (!exists.ok) fail(`postgres answers but the database check failed:\n${exists.err}`)
		if (exists.out === '1') continue
		const created = run([bin('createdb'), '-h', PG.host, '-p', String(PG.port), '-U', PG.user, name])
		if (!created.ok) fail(`createdb ${name} failed:\n${created.err}`)
		console.log(`postgres: created database ${name}`)
	}
}

const upPostgres = async () => {
	checkPostgresVersion()
	if (!existsSync(join(PG.data, 'PG_VERSION'))) initPostgres()

	if (pgRunning()) {
		console.log(`postgres: already running on ${PG.host}:${PG.port}`)
	} else {
		if (await portTaken(PG.port)) fail(`port ${PG.port} is taken by another process; not starting Postgres`)
		const started = run([bin('pg_ctl'), 'start', '-D', PG.data, '-l', PG.log, '-w', '-t', '30'])
		if (!started.ok) fail(`pg_ctl start failed (see ${PG.log}):\n${started.err || started.out}`)
		console.log(`postgres: started on ${PG.host}:${PG.port}`)
	}
	ensureDatabases()
}

const downPostgres = () => {
	if (!pgRunning()) {
		console.log('postgres: not running')
		return
	}
	const stopped = run([bin('pg_ctl'), 'stop', '-D', PG.data, '-m', 'fast', '-w', '-t', '60'])
	if (!stopped.ok) fail(`pg_ctl stop failed:\n${stopped.err || stopped.out}`)
	console.log('postgres: stopped')
}

const statusPostgres = (): boolean => {
	if (!existsSync(join(PG.data, 'PG_VERSION'))) {
		console.log('postgres: not initialized (run bun infra:up)')
		return false
	}
	if (!pgRunning()) {
		console.log(`postgres: stopped (data in ${PG.data})`)
		return false
	}
	const version = psql('postgres', 'show server_version')
	const databases = psql('postgres', 'select datname from pg_database where not datistemplate order by 1')
	if (!version.ok || !databases.ok) {
		console.log(`postgres: running but not answering on ${PG.host}:${PG.port}`)
		return false
	}
	console.log(`postgres: up, ${version.out} on ${PG.host}:${PG.port}, user ${PG.user}, data ${PG.data}`)
	console.log(`  databases: ${databases.out.split('\n').join(', ')}`)
	console.log(`  connect:   psql -h ${PG.host} -p ${PG.port} -U ${PG.user} -d yitra_agent`)
	return true
}

const command = process.argv[2]

switch (command) {
	case 'up':
		await withLock(upPostgres)
		break
	case 'down':
		await withLock(async () => downPostgres())
		break
	case 'status':
		process.exit(statusPostgres() ? 0 : 1)
		break
	default:
		console.error('usage: bun tools/infra.ts <up|down|status>')
		process.exit(2)
}
