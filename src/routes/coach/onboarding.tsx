/**
 * Coach Onboarding - Setup profile and get started
 */
import { useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { AuthService, AppLayer, coaches } from "@/services"
import { getSessionToken, getCurrentUser } from "@/lib/session"

// =============================================================================
// Server Functions
// =============================================================================

const getOnboardingData = createServerFn({ method: "GET" }).handler(async () => {
  const token = getSessionToken()
  if (!token) {
    throw new Response(null, { status: 302, headers: { Location: "/auth/login" } })
  }

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      const dataOpt = yield* auth.getUserWithCoach(token)

      if (Option.isNone(dataOpt)) {
        return { user: null, coach: null, needsOnboarding: true }
      }

      const { user, coach } = dataOpt.value

      // If already a coach, redirect to dashboard
      if (coach) {
        return { user, coach, needsOnboarding: false }
      }

      return { user, coach: null, needsOnboarding: true }
    }).pipe(
      Effect.provide(AppLayer),
      Effect.catchAll(() =>
        Effect.succeed({ user: null, coach: null, needsOnboarding: true })
      )
    )
  )
})

const createCoachProfile = createServerFn({ method: "POST" })
  .inputValidator((data: { slug: string; businessName: string; name: string }) => data)
  .handler(async ({ data }) => {
    const token = getSessionToken()
    if (!token) {
      return { success: false, error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService
        const user = yield* auth.requireUser(token)

        // Validate slug
        const slugRegex = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/
        if (!slugRegex.test(data.slug) || data.slug.length < 3) {
          return {
            success: false as const,
            error: "URL must be 3+ characters, lowercase letters, numbers, and hyphens only",
          }
        }

        // Create coach profile
        const coach = yield* auth.createCoach({
          userId: user.id,
          slug: data.slug,
          ...(data.businessName ? { businessName: data.businessName } : {}),
        })

        return { success: true, error: null, coach }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) => {
          const message = error instanceof Error ? error.message : "Failed to create profile"
          // Check for unique constraint violation
          if (message.includes("UNIQUE") || message.includes("slug")) {
            return Effect.succeed({
              success: false,
              error: "This URL is already taken. Please choose another.",
              coach: null,
            })
          }
          return Effect.succeed({ success: false, error: message, coach: null })
        })
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/onboarding")({
  component: OnboardingPage,
  loader: () => getOnboardingData(),
})

// =============================================================================
// Component
// =============================================================================

function OnboardingPage() {
  const { user, coach, needsOnboarding } = Route.useLoaderData()
  const navigate = useNavigate()

  const [formData, setFormData] = useState({
    name: user?.name ?? "",
    businessName: "",
    slug: "",
  })
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle")
  const [error, setError] = useState<string | null>(null)

  // If already onboarded, redirect
  if (!needsOnboarding && coach) {
    navigate({ to: "/coach/dashboard" })
    return null
  }

  // If not authenticated
  if (!user) {
    navigate({ to: "/auth/login" })
    return null
  }

  const handleSlugChange = (value: string) => {
    // Auto-format slug: lowercase, replace spaces with hyphens
    const formatted = value
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "")
    setFormData((prev) => ({ ...prev, slug: formatted }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setStatus("loading")
    setError(null)

    const result = await createCoachProfile({ data: formData })

    if (result.success) {
      navigate({ to: "/coach/dashboard" })
    } else {
      setStatus("error")
      setError(result.error ?? "Something went wrong")
    }
  }

  const previewUrl = formData.slug
    ? `${typeof window !== "undefined" ? window.location.origin : ""}/intake/${formData.slug}`
    : null

  return (
    <div className="min-h-screen bg-zinc-950 text-white p-4">
      <div className="max-w-xl mx-auto py-12">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold mb-2">Welcome to CoachesAssistant</h1>
          <p className="text-zinc-400">Let's set up your coaching profile</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Name */}
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-zinc-300 mb-2">
              Your name
            </label>
            <input
              id="name"
              type="text"
              value={formData.name}
              onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="John Smith"
              className="w-full px-4 py-3 rounded-lg bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              required
            />
          </div>

          {/* Business Name */}
          <div>
            <label htmlFor="businessName" className="block text-sm font-medium text-zinc-300 mb-2">
              Business name <span className="text-zinc-500">(optional)</span>
            </label>
            <input
              id="businessName"
              type="text"
              value={formData.businessName}
              onChange={(e) => setFormData((prev) => ({ ...prev, businessName: e.target.value }))}
              placeholder="Smith Fitness"
              className="w-full px-4 py-3 rounded-lg bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {/* URL Slug */}
          <div>
            <label htmlFor="slug" className="block text-sm font-medium text-zinc-300 mb-2">
              Your intake form URL
            </label>
            <div className="flex items-center">
              <span className="px-4 py-3 rounded-l-lg bg-zinc-800 border border-r-0 border-zinc-700 text-zinc-400 text-sm">
                /intake/
              </span>
              <input
                id="slug"
                type="text"
                value={formData.slug}
                onChange={(e) => handleSlugChange(e.target.value)}
                placeholder="john-smith"
                className="flex-1 px-4 py-3 rounded-r-lg bg-zinc-900 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
                minLength={3}
              />
            </div>
            {previewUrl && (
              <p className="mt-2 text-sm text-zinc-500">
                Clients will access your intake form at:{" "}
                <span className="text-blue-400">{previewUrl}</span>
              </p>
            )}
          </div>

          {error && (
            <div className="text-red-400 text-sm bg-red-400/10 border border-red-400/20 rounded-lg p-3">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={status === "loading" || !formData.name || !formData.slug}
            className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 disabled:cursor-not-allowed text-white font-medium transition-colors"
          >
            {status === "loading" ? "Creating profile..." : "Continue"}
          </button>
        </form>
      </div>
    </div>
  )
}

