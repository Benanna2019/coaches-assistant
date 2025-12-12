/**
 * Auth Service - Magic Link Authentication
 *
 * Flow:
 * 1. User enters email
 * 2. Generate magic link token, store in DB, send email
 * 3. User clicks link, we verify and create session
 * 4. Session stored as httpOnly cookie
 */
import { Context, Effect, Layer, Option } from "effect"
import { eq, and, gt } from "drizzle-orm"
import { Database, withDb } from "../db/client"
import {
  users,
  sessions,
  magicLinks,
  coaches,
  generateId,
  type User,
  type Coach,
  type Session,
} from "../db/schema"

// =============================================================================
// Auth Errors
// =============================================================================

export class AuthError extends Error {
  readonly _tag = "AuthError"
  constructor(
    message: string,
    readonly code:
      | "INVALID_TOKEN"
      | "EXPIRED_TOKEN"
      | "USER_NOT_FOUND"
      | "SESSION_EXPIRED"
      | "UNAUTHORIZED"
      | "NOT_A_COACH"
  ) {
    super(message)
    this.name = "AuthError"
  }
}

// =============================================================================
// Auth Service Definition
// =============================================================================

export interface AuthServiceShape {
  /**
   * Create a magic link for the given email
   * Returns the token (you'll need to send it via email)
   */
  createMagicLink: (email: string) => Effect.Effect<string, Error, Database>

  /**
   * Verify a magic link token and create a session
   * Returns the session token (store in cookie)
   */
  verifyMagicLink: (
    token: string
  ) => Effect.Effect<{ user: User; sessionToken: string }, AuthError, Database>

  /**
   * Get the current user from a session token
   */
  getUserFromSession: (
    sessionToken: string
  ) => Effect.Effect<Option.Option<User>, Error, Database>

  /**
   * Get user with coach data (if they are a coach)
   */
  getUserWithCoach: (
    sessionToken: string
  ) => Effect.Effect<Option.Option<{ user: User; coach: Coach | null }>, Error, Database>

  /**
   * Require a valid session, throw if not authenticated
   */
  requireUser: (
    sessionToken: string
  ) => Effect.Effect<User, AuthError, Database>

  /**
   * Require the user to be a coach
   */
  requireCoach: (
    sessionToken: string
  ) => Effect.Effect<{ user: User; coach: Coach }, AuthError, Database>

  /**
   * Create a new coach account
   */
  createCoach: (params: {
    userId: string
    slug: string
    businessName?: string
  }) => Effect.Effect<Coach, Error, Database>

  /**
   * Invalidate a session
   */
  logout: (sessionToken: string) => Effect.Effect<void, Error, Database>
}

export class AuthService extends Context.Tag("AuthService")<
  AuthService,
  AuthServiceShape
>() {}

// =============================================================================
// Helper Functions
// =============================================================================

const generateToken = () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  let token = ""
  for (let i = 0; i < 64; i++) {
    token += chars[Math.floor(Math.random() * chars.length)]
  }
  return token
}

const MAGIC_LINK_EXPIRY_MINUTES = 15
const SESSION_EXPIRY_DAYS = 30

// =============================================================================
// Auth Service Implementation
// =============================================================================

export const AuthServiceLive = Layer.effect(
  AuthService,
  Effect.gen(function* () {
    const createMagicLink: AuthServiceShape["createMagicLink"] = (email) =>
      Effect.gen(function* () {
        const token = generateToken()
        const expiresAt = new Date(
          Date.now() + MAGIC_LINK_EXPIRY_MINUTES * 60 * 1000
        )

        yield* withDb((db) =>
          db.insert(magicLinks).values({
            email: email.toLowerCase().trim(),
            token,
            expiresAt,
          })
        )

        return token
      })

    const verifyMagicLink: AuthServiceShape["verifyMagicLink"] = (token) =>
      Effect.gen(function* () {
        const { db } = yield* Database

        // Find the magic link
        const link = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(magicLinks)
              .where(
                and(
                  eq(magicLinks.token, token),
                  gt(magicLinks.expiresAt, new Date())
                )
              )
              .get(),
          catch: () => new AuthError("Failed to verify token", "INVALID_TOKEN"),
        })

        if (!link) {
          return yield* Effect.fail(
            new AuthError("Invalid or expired magic link", "INVALID_TOKEN")
          )
        }

        if (link.usedAt) {
          return yield* Effect.fail(
            new AuthError("Magic link already used", "EXPIRED_TOKEN")
          )
        }

        // Mark as used
        yield* Effect.tryPromise({
          try: () =>
            db
              .update(magicLinks)
              .set({ usedAt: new Date() })
              .where(eq(magicLinks.id, link.id)),
          catch: () => new AuthError("Failed to update token", "INVALID_TOKEN"),
        })

        // Find or create user
        let user = yield* Effect.tryPromise({
          try: () =>
            db.select().from(users).where(eq(users.email, link.email)).get(),
          catch: () => new AuthError("Database error", "INVALID_TOKEN"),
        })

        if (!user) {
          const [newUser] = yield* Effect.tryPromise({
            try: () =>
              db
                .insert(users)
                .values({
                  email: link.email,
                  emailVerifiedAt: new Date(),
                })
                .returning(),
            catch: () => new AuthError("Failed to create user", "INVALID_TOKEN"),
          })
          user = newUser
        } else if (!user.emailVerifiedAt) {
          // Mark email as verified
          yield* Effect.tryPromise({
            try: () =>
              db
                .update(users)
                .set({ emailVerifiedAt: new Date() })
                .where(eq(users.id, user!.id)),
            catch: () => new AuthError("Failed to update user", "INVALID_TOKEN"),
          })
        }

        // Create session
        const sessionToken = generateToken()
        const expiresAt = new Date(
          Date.now() + SESSION_EXPIRY_DAYS * 24 * 60 * 60 * 1000
        )

        yield* Effect.tryPromise({
          try: () =>
            db.insert(sessions).values({
              userId: user!.id,
              token: sessionToken,
              expiresAt,
            }),
          catch: () => new AuthError("Failed to create session", "INVALID_TOKEN"),
        })

        return { user: user!, sessionToken }
      })

    const getUserFromSession: AuthServiceShape["getUserFromSession"] = (
      sessionToken
    ) =>
      Effect.gen(function* () {
        const { db } = yield* Database

        const session = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(sessions)
              .where(
                and(
                  eq(sessions.token, sessionToken),
                  gt(sessions.expiresAt, new Date())
                )
              )
              .get(),
          catch: () => new Error("Failed to get session"),
        })

        if (!session) {
          return Option.none()
        }

        const user = yield* Effect.tryPromise({
          try: () =>
            db.select().from(users).where(eq(users.id, session.userId)).get(),
          catch: () => new Error("Failed to get user"),
        })

        return user ? Option.some(user) : Option.none()
      })

    const getUserWithCoach: AuthServiceShape["getUserWithCoach"] = (
      sessionToken
    ) =>
      Effect.gen(function* () {
        const { db } = yield* Database

        const userOpt = yield* getUserFromSession(sessionToken)

        if (Option.isNone(userOpt)) {
          return Option.none()
        }

        const user = userOpt.value

        const coach = yield* Effect.tryPromise({
          try: () =>
            db.select().from(coaches).where(eq(coaches.userId, user.id)).get(),
          catch: () => new Error("Failed to get coach"),
        })

        return Option.some({ user, coach: coach ?? null })
      })

    const requireUser: AuthServiceShape["requireUser"] = (sessionToken) =>
      Effect.gen(function* () {
        const userOpt = yield* getUserFromSession(sessionToken).pipe(
          Effect.mapError(() => new AuthError("Session error", "UNAUTHORIZED"))
        )

        if (Option.isNone(userOpt)) {
          return yield* Effect.fail(
            new AuthError("Not authenticated", "UNAUTHORIZED")
          )
        }

        return userOpt.value
      })

    const requireCoach: AuthServiceShape["requireCoach"] = (sessionToken) =>
      Effect.gen(function* () {
        const dataOpt = yield* getUserWithCoach(sessionToken).pipe(
          Effect.mapError(() => new AuthError("Session error", "UNAUTHORIZED"))
        )

        if (Option.isNone(dataOpt)) {
          return yield* Effect.fail(
            new AuthError("Not authenticated", "UNAUTHORIZED")
          )
        }

        const { user, coach } = dataOpt.value

        if (!coach) {
          return yield* Effect.fail(
            new AuthError("User is not a coach", "NOT_A_COACH")
          )
        }

        return { user, coach }
      })

    const createCoach: AuthServiceShape["createCoach"] = (params) =>
      Effect.gen(function* () {
        const { db } = yield* Database

        // Update user role
        yield* Effect.tryPromise({
          try: () =>
            db
              .update(users)
              .set({ role: "coach" })
              .where(eq(users.id, params.userId)),
          catch: () => new Error("Failed to update user role"),
        })

        // Create coach record
        const [coach] = yield* Effect.tryPromise({
          try: () =>
            db
              .insert(coaches)
              .values({
                userId: params.userId,
                slug: params.slug,
                businessName: params.businessName,
              })
              .returning(),
          catch: () => new Error("Failed to create coach"),
        })

        return coach
      })

    const logout: AuthServiceShape["logout"] = (sessionToken) =>
      Effect.gen(function* () {
        const { db } = yield* Database

        yield* Effect.tryPromise({
          try: () =>
            db.delete(sessions).where(eq(sessions.token, sessionToken)),
          catch: () => new Error("Failed to delete session"),
        })
      })

    return {
      createMagicLink,
      verifyMagicLink,
      getUserFromSession,
      getUserWithCoach,
      requireUser,
      requireCoach,
      createCoach,
      logout,
    }
  })
)

