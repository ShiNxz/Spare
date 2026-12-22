/**
 * The migrations journal as a deploy gate. Drizzle's migrator
 * applies only the migrations whose journal `when` is later than the last one
 * applied and silently skips an older one (drizzle-orm 0.45, pg-core
 * dialect.js), so a rebase that puts an older `when` after a newer one ships a
 * migration that never runs. Parallel agents each generating a migration make
 * that likely, so:
 *
 * - `runMigrations` refuses a journal out of order before it connects, with
 *   nothing applied.
 * - `readMissingMigrations` tells a health check whether every migration a
 *   build carries is applied, not only whether the newest applied one is at
 *   least its last.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface JournalEntry {
	idx: number
	when: number
	tag: string
}

/** The entries of `<folder>/meta/_journal.json` in file order. Throws when there is no readable journal. */
export const readJournal = (folder: string): JournalEntry[] => {
	const journal = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as { entries?: unknown }
	if (!Array.isArray(journal.entries)) throw new Error(`${folder}/meta/_journal.json has no entries`)
	return journal.entries as JournalEntry[]
}

/**
 * Why drizzle would skip an entry, one line each (empty when it wouldn't):
 * `when` must strictly increase in file order. A tie is refused too, since
 * drizzle compares with `<`.
 */
export const journalOrderProblems = (entries: readonly JournalEntry[]): string[] => {
	const problems: string[] = []
	entries.forEach((entry, index) => {
		const previous = entries[index - 1]
		if (previous && !(entry.when > previous.when)) {
			problems.push(`${entry.tag} (when ${entry.when}) comes after ${previous.tag} (when ${previous.when})`)
		}
	})
	return problems
}

/** Throws when drizzle would skip a migration of `folder`'s journal (journalOrderProblems). */
export const assertJournalInOrder = (folder: string): void => {
	const problems = journalOrderProblems(readJournal(folder))
	if (problems.length === 0) return
	throw new Error(
		`The migrations journal is out of order, so drizzle would skip a migration for good: ${problems.join('; ')}. Regenerate the newer migration after the newest one; never hand-edit \`when\`.`,
	)
}

/** Every journal `when` in `folder`, in file order, or null without a readable journal. */
export const readMigrationWhens = (folder: string): number[] | null => {
	try {
		const whens = readJournal(folder).map(entry => entry.when)
		return whens.every(Number.isSafeInteger) ? whens : null
	} catch {
		return null
	}
}

/** The part of a pg client or pool the read needs. */
export interface JournalClient {
	query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>
}

/**
 * How many of `whens` (a build's journal) the database hasn't applied:
 * drizzle stores each applied migration's `when` in
 * drizzle.__drizzle_migrations.created_at. Throws when the database is
 * unreachable or was never migrated (no such table).
 */
export const readMissingMigrations = async (client: JournalClient, whens: readonly number[]): Promise<number> => {
	if (whens.length === 0) return 0
	const { rows } = await client.query(
		`select count(*)::int as missing from unnest($1::bigint[]) as built(created_at)
		 where not exists (select 1 from drizzle.__drizzle_migrations applied where applied.created_at = built.created_at)`,
		[whens.map(String)],
	)
	return Number(rows[0]?.missing ?? 0)
}
