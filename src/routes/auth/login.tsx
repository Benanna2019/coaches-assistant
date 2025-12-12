/**
 * Login Page - Magic Link Authentication
 */
import { useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { AuthService, AppLayer } from "@/services"
import { inngest } from "@/inngest/client"

// =============================================================================
// Server Function: Send Magic Link
// =============================================================================

const sendMagicLink = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string }) => data)
  .handler(async ({ data }) => {
    const { email } = data

    // Basic email validation
    if (!email || !email.includes("@")) {
      return { success: false, error: "Please enter a valid email address" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService
        const token = yield* auth.createMagicLink(email)

        const baseUrl = import.meta.env.VITE_APP_URL ?? "http://localhost:3000"
        console.log('base url: ', baseUrl)
        const magicLinkUrl = `${baseUrl}auth/callback?token=${token}`

        // Send event to Inngest (which will send the email)
        yield* Effect.tryPromise({
          try: () =>
            inngest.send({
              name: "auth/magic-link.requested",
              data: {
                email,
                token,
                magicLinkUrl,
              },
            }),
          catch: (error) =>
            new Error(`Failed to queue email: ${error instanceof Error ? error.message : String(error)}`),
        })

        // Also log in dev for debugging
        if (process.env.NODE_ENV !== "production") {
          console.log("\n📧 Magic Link (dev):", magicLinkUrl, "\n")
        }

        return { success: true as const, error: null }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) =>
          Effect.succeed({
            success: false as const,
            error: error instanceof Error ? error.message : "Failed to send magic link",
          })
        )
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/auth/login")({
  component: LoginPage,
})

// =============================================================================
// Component
// =============================================================================

function LoginPage() {
  const [email, setEmail] = useState("")
  const [status, setStatus] = useState<"idle" | "loading" | "sent" | "error">("idle")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setStatus("loading")
    setError(null)

    const result = await sendMagicLink({ data: { email } })

    if (result.success) {
      setStatus("sent")
    } else {
      setStatus("error")
      setError(result.error ?? "Something went wrong")
    }
  }

  if (status === "sent") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
        <div className="w-full max-w-md text-center">
          <div className="mb-6 text-6xl">📧</div>
          <h1 className="text-2xl font-bold mb-4">Check your email</h1>
          <p className="text-zinc-400 mb-6">
            We sent a magic link to <span className="text-white font-medium">{email}</span>
          </p>
          <p className="text-zinc-500 text-sm">
            Click the link in the email to sign in. The link expires in 15 minutes.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatus("idle")
              setEmail("")
            }}
            className="mt-6 text-blue-400 hover:text-blue-300 text-sm"
          >
            Use a different email
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold mb-2">CoachesAssistant</h1>
          <p className="text-zinc-400">Sign in to your account</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-zinc-300 mb-2">
              Email address
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-4 py-3 rounded-lg bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              disabled={status === "loading"}
              required
            />
          </div>

          {error && (
            <div className="text-red-400 text-sm bg-red-400/10 border border-red-400/20 rounded-lg p-3">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={status === "loading" || !email}
            className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 disabled:cursor-not-allowed text-white font-medium transition-colors"
          >
            {status === "loading" ? "Sending..." : "Send magic link"}
          </button>
        </form>

        <p className="mt-6 text-center text-zinc-500 text-sm">
          No password needed. We'll send you a magic link to sign in.
        </p>
      </div>
    </div>
  )
}

