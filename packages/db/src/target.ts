/**
 * Where a connection string really points, read with pg's own parser. Shared
 * by every guard that keeps a run off the owner's remote database: migrate.ts
 * without --shared and tools/test-setup.ts for integration tests (imported by
 * path there, so this file must stay free of other workspace imports).
 *
 * Not `new URL(url).hostname`: pg lets a `?host=` param override the host in
 * the URL, so `postgres://u:p@127.0.0.1/spare?host=db.remote.example.com`
 * looked local to the URL check and connected to the remote host. pg also
 * falls back to PGHOST and then localhost when the URL names no host. Asking
 * pg's parser gives the host it will dial, whatever the spelling.
 */
import pg from 'pg'

/** The hosts that are this machine. */
export const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

export interface ConnectionTarget {
	/** What pg dials: a hostname, an address, or a socket directory. */
	host: string
	port: number
	database: string | null
}

/** The host, port and database pg would use for `connectionString`, without connecting. Null when pg refuses it. */
export const connectionTarget = (connectionString: string): ConnectionTarget | null => {
	try {
		// The constructor only parses (pg-connection-string plus the PG* fallbacks); nothing connects until connect().
		const client = new pg.Client({ connectionString })
		return { host: String(client.host ?? ''), port: Number(client.port), database: client.database ?? null }
	} catch {
		return null
	}
}

/** Whether pg would connect to this machine. Empty or unparseable counts as remote (fails closed). */
export const isLoopbackDatabaseUrl = (connectionString: string | null | undefined): boolean => {
	if (!connectionString) return false
	const target = connectionTarget(connectionString)
	return target !== null && LOOPBACK_HOSTS.has(target.host)
}

/** Where a connection string points, without credentials: `spare_agent on 127.0.0.1:5470`. */
export const describeTarget = (connectionString: string): { local: boolean; label: string } => {
	const target = connectionTarget(connectionString)
	if (!target) return { local: false, label: '(unparseable DATABASE_URL)' }
	const host = target.host.includes(':') && !target.host.startsWith('[') ? `[${target.host}]` : target.host
	return {
		local: LOOPBACK_HOSTS.has(target.host),
		label: `${target.database ?? '(unnamed)'} on ${host}:${target.port}`,
	}
}
