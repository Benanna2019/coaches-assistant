/**
 * Auth Callback - Verify Magic Link
 */
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { AuthService, AppLayer, coaches } from "@/services"
import { setSessionCookie } from "@/lib/session"
import { useEffect, useState } from "react"

// =============================================================================
// Server Function: Verify Magic Link
// =============================================================================

const verifyMagicLink = createServerFn({ method: "POST" })
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data }) => {
    const { token } = data

    if (!token) {
      return { success: false, error: "Missing token", redirectTo: "/auth/login" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService
        const { user, sessionToken } = yield* auth.verifyMagicLink(token)

        // Set the session cookie
        setSessionCookie(sessionToken)

        // Check if user has a coach profile
        const coachData = yield* auth.getUserWithCoach(sessionToken)
        const hasCoachProfile = coachData._tag === "Some" && coachData.value.coach !== null

        // Redirect based on whether they have a coach profile
        const redirectTo = hasCoachProfile ? "/coach/dashboard" : "/coach/onboarding"

        return {
          success: true as const,
          error: null,
          redirectTo,
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
          },
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) => {
          const message = error instanceof Error ? error.message : "Invalid or expired link"
          return Effect.succeed({
            success: false as const,
            error: message,
            redirectTo: "/auth/login",
            user: null,
          })
        })
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/auth/callback")({
  component: CallbackPage,
  validateSearch: (search: Record<string, unknown>) => ({
    token: (search.token as string) || "",
  }),
})

// =============================================================================
// Component
// =============================================================================

function CallbackPage() {
  const { token } = Route.useSearch()
  const navigate = useNavigate()
  const [status, setStatus] = useState<"verifying" | "success" | "error">("verifying")
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!token) {
      setStatus("error")
      setError("Missing token")
      return
    }

    const verify = async () => {
      const result = await verifyMagicLink({ data: { token } })

      if (result.success) {
        setStatus("success")
        // Redirect after a short delay to show success message
        setTimeout(() => {
          navigate({ to: result.redirectTo })
        }, 1000)
      } else {
        setStatus("error")
        setError(result.error ?? "Verification failed")
      }
    }

    verify()
  }, [token, navigate])

  if (status === "verifying") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4" />
          <p className="text-zinc-400">Verifying your magic link...</p>
        </div>
      </div>
    )
  }

  if (status === "success") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white">
        <div className="text-center">
          <div className="text-6xl mb-4">✓</div>
          <h1 className="text-2xl font-bold mb-2">You're in!</h1>
          <p className="text-zinc-400">Redirecting you now...</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
      <div className="text-center max-w-md">
        <div className="text-6xl mb-4">❌</div>
        <h1 className="text-2xl font-bold mb-2">Link expired or invalid</h1>
        <p className="text-zinc-400 mb-6">
          {error || "This magic link has expired or has already been used."}
        </p>
        <a
          href="/auth/login"
          className="inline-block py-3 px-6 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
        >
          Try again
        </a>
      </div>
    </div>
  )
}
