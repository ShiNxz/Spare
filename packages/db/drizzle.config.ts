import { defineConfig } from 'drizzle-kit'
import { DB_CASING } from './src/casing'

/**
 * Schema changes are generated, never hand-written: edit src/schema, run
 * `bun db:generate` (under the install lock when other agents are working),
 * review and commit the file that appears in drizzle/. Never edit a migration
 * after it was applied anywhere.
 *
 * `generate` needs no database. `studio` does, through DATABASE_URL.
 * Migrations are applied by src/migrate.ts, not by drizzle-kit, because that
 * one takes an advisory lock first and refuses a non-local database without
 * --shared.
 */
export default defineConfig({
	dialect: 'postgresql',
	schema: './src/schema/index.ts',
	out: './drizzle',
	casing: DB_CASING,
	dbCredentials: { url: process.env.DATABASE_URL ?? '' },
	strict: true,
	verbose: true,
})
