/**
 * Database Client - Effect Service
 *
 * Uses libsql (SQLite) with Drizzle ORM
 * Local file for dev, Turso URL for production
 */
import { createClient, type Client as LibSQLClient } from "@libsql/client"
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql"
import { Context, Effect, Layer } from "effect"
import * as schema from "./schema"

// =============================================================================
// Database Service Definition
// =============================================================================

export class Database extends Context.Tag("Database")<
  Database,
  {
    readonly db: LibSQLDatabase<typeof schema>
    readonly client: LibSQLClient
  }
>() {}

// =============================================================================
// Create Database Layer
// =============================================================================

/**
 * Creates a Database layer with the given connection URL
 * - For local dev: "file:./local.db"
 * - For Turso: "libsql://your-db.turso.io" with authToken
 */
export const makeDatabaseLayer = (config: {
  url: string
  authToken?: string
}) =>
  Layer.sync(Database, () => {
    const client = createClient({
      url: config.url,
      authToken: config.authToken,
    })

    const db = drizzle(client, { schema })

    return { db, client }
  })

/**
 * Local development database layer
 * Creates a SQLite file at ./local.db
 */
export const DatabaseLocalLive = makeDatabaseLayer({
  url: "file:./local.db",
})

/**
 * Production database layer (reads from env vars)
 */
export const DatabaseLive = Layer.effect(
  Database,
  Effect.sync(() => {
    const url = process.env.TURSO_DATABASE_URL ?? "file:./local.db"
    const authToken = process.env.TURSO_AUTH_TOKEN

    const client = createClient({ url, authToken })
    const db = drizzle(client, { schema })

    return { db, client }
  })
)

// =============================================================================
// Helper: Run database operations
// =============================================================================

/**
 * Helper to run a database effect
 * Usage:
 *   const result = yield* withDb((db) => db.select().from(users))
 */
export const withDb = <A>(
  fn: (db: LibSQLDatabase<typeof schema>) => A | Promise<A>
): Effect.Effect<Awaited<A>, Error, Database> =>
  Effect.gen(function* () {
    const { db } = yield* Database
    return yield* Effect.tryPromise({
      try: () => Promise.resolve(fn(db)),
      catch: (error) =>
        new Error(`Database error: ${error instanceof Error ? error.message : String(error)}`),
    })
  })

