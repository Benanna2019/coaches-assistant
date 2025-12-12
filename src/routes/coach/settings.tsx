/**
 * Coach Settings
 * 
 * Manage profile, intake form URL slug, and preferences
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { eq } from "drizzle-orm"
import { useState } from "react"
import { 
  Database, 
  AuthService, 
  AppLayer, 
  coaches,
  users,
} from "@/services"
import { getSessionToken } from "@/lib/session"

// =============================================================================
// Types
// =============================================================================

interface SettingsData {
  user: {
    id: string
    email: string
    name: string | null
  }
  coach: {
    id: string
    slug: string
    businessName: string | null
    bio: string | null
    intakeFormEnabled: boolean
    schedulingEnabled: boolean
  }
}

// =============================================================================
// Server Functions
// =============================================================================

const getSettingsData = createServerFn({ method: "GET" })
  .handler(async (): Promise<SettingsData | { error: string }> => {
    const token = getSessionToken()
    if (!token) {
      return { error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { error: "Not a coach" }
        }

        const { user, coach } = dataOpt.value
        return {
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
          },
          coach: {
            id: coach.id,
            slug: coach.slug,
            businessName: coach.businessName,
            bio: coach.bio,
            intakeFormEnabled: coach.intakeFormEnabled,
            schedulingEnabled: coach.schedulingEnabled,
          },
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ error: e instanceof Error ? e.message : "Unknown error" }))
      )
    )
  })

const updateSettings = createServerFn({ method: "POST" })
  .inputValidator((data: { 
    name?: string
    slug?: string
    businessName?: string
    bio?: string
    intakeFormEnabled?: boolean
    schedulingEnabled?: boolean
  }) => data)
  .handler(async ({ data }) => {
    const token = getSessionToken()
    if (!token) {
      return { success: false, error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { success: false, error: "Not a coach" }
        }
        
        const { user, coach } = dataOpt.value

        const { db } = yield* Database

        // Update user name if provided
        if (data.name !== undefined) {
          yield* Effect.tryPromise({
            try: () =>
              db
                .update(users)
                .set({ name: data.name, updatedAt: new Date() })
                .where(eq(users.id, user.id))
                .run(),
            catch: () => new Error("Failed to update user"),
          })
        }

        // Check if slug is available (if changing)
        if (data.slug && data.slug !== coach.slug) {
          const existing = yield* Effect.tryPromise({
            try: () =>
              db.select().from(coaches).where(eq(coaches.slug, data.slug!)).get(),
            catch: () => null,
          })

          if (existing) {
            return { success: false, error: "This URL is already taken" }
          }
        }

        // Update coach settings
        const updates: Record<string, unknown> = { updatedAt: new Date() }
        
        if (data.slug !== undefined) updates.slug = data.slug
        if (data.businessName !== undefined) updates.businessName = data.businessName
        if (data.bio !== undefined) updates.bio = data.bio
        if (data.intakeFormEnabled !== undefined) updates.intakeFormEnabled = data.intakeFormEnabled
        if (data.schedulingEnabled !== undefined) updates.schedulingEnabled = data.schedulingEnabled

        yield* Effect.tryPromise({
          try: () =>
            db
              .update(coaches)
              .set(updates)
              .where(eq(coaches.id, coach.id))
              .run(),
          catch: () => new Error("Failed to update coach"),
        })

        return { success: true }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ success: false, error: e instanceof Error ? e.message : "Unknown error" }))
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/settings")({
  loader: async () => {
    return await getSettingsData()
  },
  component: SettingsPage,
})

// =============================================================================
// Component
// =============================================================================

function SettingsPage() {
  const data = Route.useLoaderData()
  const navigate = useNavigate()
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null)
  
  // Redirect to login if not authenticated
  if ("error" in data) {
    navigate({ to: "/auth/login" })
    return null
  }
  
  const [formData, setFormData] = useState({
    name: data.user.name ?? "",
    slug: data.coach.slug,
    businessName: data.coach.businessName ?? "",
    bio: data.coach.bio ?? "",
    intakeFormEnabled: data.coach.intakeFormEnabled,
    schedulingEnabled: data.coach.schedulingEnabled,
  })

  const handleSave = async () => {
    setSaving(true)
    setMessage(null)

    try {
      const result = await updateSettings({
        data: {
          ...(formData.name ? { name: formData.name } : {}),
          slug: formData.slug,
          ...(formData.businessName ? { businessName: formData.businessName } : {}),
          ...(formData.bio ? { bio: formData.bio } : {}),
          intakeFormEnabled: formData.intakeFormEnabled,
          schedulingEnabled: formData.schedulingEnabled,
        },
      })

      if (result.success) {
        setMessage({ type: "success", text: "Settings saved!" })
      } else {
        setMessage({ type: "error", text: result.error ?? "Failed to save" })
      }
    } catch (e) {
      setMessage({ type: "error", text: "Something went wrong" })
    } finally {
      setSaving(false)
    }
  }

  const baseUrl = typeof window !== "undefined" ? window.location.origin : ""
  const intakeUrl = `${baseUrl}/intake/${formData.slug}`
  const scheduleUrl = `${baseUrl}/schedule/${formData.slug}`

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <h1 className="text-xl font-semibold">Settings</h1>
          <Link
            to="/coach/dashboard"
            className="text-zinc-400 hover:text-white transition-colors"
          >
            ← Dashboard
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-6 py-8 space-y-8">
        {/* Status message */}
        {message && (
          <div className={`p-4 rounded-lg ${
            message.type === "success" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"
          }`}>
            {message.text}
          </div>
        )}

        {/* Profile */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Profile</h2>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-zinc-400 mb-1">Your Name</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Your name"
                className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500"
              />
            </div>

            <div>
              <label className="block text-sm text-zinc-400 mb-1">Business Name</label>
              <input
                type="text"
                value={formData.businessName}
                onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
                placeholder="Your fitness business name"
                className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500"
              />
            </div>

            <div>
              <label className="block text-sm text-zinc-400 mb-1">Bio</label>
              <textarea
                value={formData.bio}
                onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                placeholder="Tell clients about yourself and your coaching style..."
                rows={4}
                className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500 resize-none"
              />
            </div>
          </div>
        </section>

        {/* URL Settings */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Public URLs</h2>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-zinc-400 mb-1">Custom URL Slug</label>
              <div className="flex items-center gap-2">
                <span className="text-zinc-500 text-sm">{baseUrl}/intake/</span>
                <input
                  type="text"
                  value={formData.slug}
                  onChange={(e) => setFormData({ 
                    ...formData, 
                    slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-")
                  })}
                  placeholder="your-name"
                  className="flex-1 bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500"
                />
              </div>
              <p className="text-xs text-zinc-500 mt-1">
                Only lowercase letters, numbers, and hyphens
              </p>
            </div>

            <div className="bg-zinc-800/50 rounded-lg p-4 space-y-3">
              <div>
                <p className="text-sm text-zinc-400">Intake Form URL</p>
                <p className="text-emerald-400 text-sm font-mono">{intakeUrl}</p>
              </div>
              <div>
                <p className="text-sm text-zinc-400">Scheduling URL</p>
                <p className="text-emerald-400 text-sm font-mono">{scheduleUrl}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Features</h2>
          
          <div className="space-y-4">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.intakeFormEnabled}
                onChange={(e) => setFormData({ ...formData, intakeFormEnabled: e.target.checked })}
                className="w-5 h-5 rounded border-zinc-600 bg-zinc-800 text-emerald-500 focus:ring-emerald-500"
              />
              <div>
                <p className="font-medium">Intake Form</p>
                <p className="text-sm text-zinc-400">Allow new clients to submit intake forms</p>
              </div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={formData.schedulingEnabled}
                onChange={(e) => setFormData({ ...formData, schedulingEnabled: e.target.checked })}
                className="w-5 h-5 rounded border-zinc-600 bg-zinc-800 text-emerald-500 focus:ring-emerald-500"
              />
              <div>
                <p className="font-medium">Scheduling</p>
                <p className="text-sm text-zinc-400">Allow clients to book calls</p>
              </div>
            </label>
          </div>
        </section>

        {/* Account Info */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Account</h2>
          
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-zinc-400">Email</span>
              <span>{data.user.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Coach ID</span>
              <span className="font-mono text-zinc-500">{data.coach.id}</span>
            </div>
          </div>
        </section>

        {/* Save button */}
        <div className="flex justify-end">
          <button
            onClick={handleSave}
            disabled={saving}
            className="bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-500/50 text-white px-6 py-2 rounded-lg font-medium transition-colors"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </main>
    </div>
  )
}

