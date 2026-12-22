/**
 * Shared by drizzle.config.ts and the runtime drizzle() call. When the two
 * disagree, drizzle-kit writes one set of column names and the app queries
 * another, and every query fails with "column does not exist".
 */
export const DB_CASING = 'snake_case' as const
