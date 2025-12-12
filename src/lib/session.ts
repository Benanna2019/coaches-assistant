/**
 * Session utilities for cookie-based auth
 */
import { Effect, Option } from "effect"
import { getCookie, setCookie, deleteCookie } from "@tanstack/react-start/server"
import { AuthService, Database, AppLayer, type User, type Coach } from "@/services"

const SESSION_COOKIE_NAME = "session"
const SESSION_MAX_AGE = 60 * 60 * 24 * 30 // 30 days

/**
 * Get the session token from the request cookies
 */
export const getSessionToken = (): string | undefined => {
  try {
    return getCookie(SESSION_COOKIE_NAME)
  } catch {
    return undefined
  }
}

/**
 * Set the session cookie
 */
export const setSessionCookie = (token: string) => {
  setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  })
}

/**
 * Clear the session cookie
 */
export const clearSessionCookie = () => {
  deleteCookie(SESSION_COOKIE_NAME)
}

/**
 * Get the current user from the session
 * Returns Option.none() if not authenticated
 */
export const getCurrentUser = (): Promise<Option.Option<User>> => {
  const token = getSessionToken()
  if (!token) return Promise.resolve(Option.none())

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      return yield* auth.getUserFromSession(token)
    }).pipe(
      Effect.provide(AppLayer),
      Effect.catchAll(() => Effect.succeed(Option.none()))
    )
  )
}

/**
 * Get current user with coach data
 */
export const getCurrentUserWithCoach = (): Promise<
  Option.Option<{ user: User; coach: Coach | null }>
> => {
  const token = getSessionToken()
  if (!token) return Promise.resolve(Option.none())

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      return yield* auth.getUserWithCoach(token)
    }).pipe(
      Effect.provide(AppLayer),
      Effect.catchAll(() => Effect.succeed(Option.none()))
    )
  )
}

/**
 * Require authentication - throws redirect to login if not authenticated
 */
export const requireAuth = async (): Promise<User> => {
  const token = getSessionToken()
  if (!token) {
    throw new Response(null, {
      status: 302,
      headers: { Location: "/auth/login" },
    })
  }

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      return yield* auth.requireUser(token)
    }).pipe(
      Effect.provide(AppLayer),
      Effect.catchAll(() =>
        Effect.fail(
          new Response(null, {
            status: 302,
            headers: { Location: "/auth/login" },
          })
        )
      ),
      Effect.flatMap((user) => Effect.succeed(user))
    )
  )
}

/**
 * Require coach authentication
 */
export const requireCoach = async (): Promise<{ user: User; coach: Coach }> => {
  const token = getSessionToken()
  if (!token) {
    throw new Response(null, {
      status: 302,
      headers: { Location: "/auth/login" },
    })
  }

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      return yield* auth.requireCoach(token)
    }).pipe(
      Effect.provide(AppLayer),
      Effect.catchAll(() =>
        Effect.fail(
          new Response(null, {
            status: 302,
            headers: { Location: "/auth/login" },
          })
        )
      ),
      Effect.flatMap((data) => Effect.succeed(data))
    )
  )
}

