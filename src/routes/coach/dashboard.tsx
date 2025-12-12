/**
 * Coach Dashboard - Main hub for coaches
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { AuthService, AppLayer, Database, clients, templates } from "@/services"
import { getSessionToken, clearSessionCookie } from "@/lib/session"
import { eq, desc, count } from "drizzle-orm"

// =============================================================================
// Server Functions
// =============================================================================

interface DashboardData {
  user: { id: string; name: string | null; email: string }
  coach: { id: string; businessName: string | null; slug: string }
  stats: { totalClients: number; activeClients: number; pendingReview: number; templateCount: number }
  recentClients: Array<{ id: string; name: string | null; email: string; status: string; createdAt: Date }>
  intakeFormUrl: string
}

type DashboardResult = { success: true; data: DashboardData } | { success: false; error: string }

const getDashboardData = createServerFn({ method: "GET" }).handler(async (): Promise<DashboardResult> => {
  const token = getSessionToken()
  if (!token) {
    return { success: false, error: "Not authenticated" }
  }

  return Effect.runPromise(
    Effect.gen(function* () {
      const auth = yield* AuthService
      const { user, coach } = yield* auth.requireCoach(token)
      const { db } = yield* Database

      // Get client counts by status
      const clientStats = yield* Effect.tryPromise({
        try: () =>
          db
            .select({
              status: clients.status,
              count: count(),
            })
            .from(clients)
            .where(eq(clients.coachId, coach.id))
            .groupBy(clients.status),
        catch: () => new Error("Failed to get client stats"),
      })

      // Get recent clients
      const recentClients = yield* Effect.tryPromise({
        try: () =>
          db
            .select()
            .from(clients)
            .where(eq(clients.coachId, coach.id))
            .orderBy(desc(clients.createdAt))
            .limit(5),
        catch: () => new Error("Failed to get recent clients"),
      })

      // Get template count
      const [templateCount] = yield* Effect.tryPromise({
        try: () =>
          db
            .select({ count: count() })
            .from(templates)
            .where(eq(templates.coachId, coach.id)),
        catch: () => new Error("Failed to get template count"),
      })

      // Calculate totals
      const totalClients = clientStats.reduce((sum, s) => sum + Number(s.count), 0)
      const activeClients = clientStats
        .filter((s) => !["archived", "lead"].includes(s.status))
        .reduce((sum, s) => sum + Number(s.count), 0)
      const pendingReview = clientStats
        .filter((s) => s.status === "program_review")
        .reduce((sum, s) => sum + Number(s.count), 0)

      return {
        success: true as const,
        data: {
          user: { id: user.id, name: user.name, email: user.email },
          coach: { id: coach.id, businessName: coach.businessName, slug: coach.slug },
          stats: {
            totalClients,
            activeClients,
            pendingReview,
            templateCount: templateCount?.count ?? 0,
          },
          recentClients: recentClients.map(c => ({
            id: c.id,
            name: c.name,
            email: c.email,
            status: c.status,
            createdAt: c.createdAt,
          })),
          intakeFormUrl: `/intake/${coach.slug}`,
        },
      }
    }).pipe(
      Effect.provide(AppLayer),
      Effect.tapError((error) => Effect.sync(() => console.error("Dashboard error:", error))),
      Effect.catchAll(() => Effect.succeed({ success: false as const, error: "Failed to load dashboard" }))
    )
  )
})

const logout = createServerFn({ method: "POST" }).handler(async () => {
  const token = getSessionToken()
  if (token) {
    await Effect.runPromise(
      Effect.gen(function* () {
        const auth = yield* AuthService
        yield* auth.logout(token)
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll(() => Effect.succeed(undefined))
      )
    )
  }
  clearSessionCookie()
  return { success: true }
})

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/dashboard")({
  component: DashboardPage,
  loader: async () => await getDashboardData(),
})

// =============================================================================
// Component
// =============================================================================

function DashboardPage() {
  const result = Route.useLoaderData()
  const navigate = useNavigate()

  // Redirect to login if not authenticated
  if (!result.success) {
    navigate({ to: "/auth/login" })
    return null
  }

  const { user, coach, stats, recentClients, intakeFormUrl } = result.data

  const handleLogout = async () => {
    await logout()
    navigate({ to: "/auth/login" })
  }

  const fullIntakeUrl = typeof window !== "undefined" 
    ? `${window.location.origin}${intakeFormUrl}`
    : intakeFormUrl

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-900/50">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">
              {coach.businessName || user.name || "Dashboard"}
            </h1>
            <p className="text-sm text-zinc-400">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="text-sm text-zinc-400 hover:text-white transition-colors"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-8">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <StatCard title="Total Clients" value={stats.totalClients} />
          <StatCard title="Active" value={stats.activeClients} />
          <StatCard title="Pending Review" value={stats.pendingReview} highlight={stats.pendingReview > 0} />
          <StatCard title="Templates" value={stats.templateCount} />
        </div>

        {/* Quick Actions */}
        <div className="grid md:grid-cols-2 gap-6 mb-8">
          {/* Intake Form Link */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
            <h2 className="text-lg font-semibold mb-2">Your Intake Form</h2>
            <p className="text-zinc-400 text-sm mb-4">
              Share this link with potential clients to start the onboarding process.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={fullIntakeUrl}
                readOnly
                className="flex-1 px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-sm text-zinc-300"
              />
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(fullIntakeUrl)}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium transition-colors"
              >
                Copy
              </button>
            </div>
          </div>

          {/* Templates */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
            <h2 className="text-lg font-semibold mb-2">Program Templates</h2>
            <p className="text-zinc-400 text-sm mb-4">
              Upload your workout programs to use as templates for AI generation.
            </p>
            <Link
              to="/coach/templates"
              className="inline-block px-4 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-sm font-medium transition-colors"
            >
              {stats.templateCount > 0 ? "Manage templates" : "Upload templates"}
            </Link>
          </div>
        </div>

        {/* Recent Clients */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl">
          <div className="px-6 py-4 border-b border-zinc-800 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent Clients</h2>
            <Link
              to="/coach/clients"
              className="text-sm text-blue-400 hover:text-blue-300"
            >
              View all
            </Link>
          </div>
          
          {recentClients.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-zinc-400 mb-4">No clients yet</p>
              <p className="text-sm text-zinc-500">
                Share your intake form link to start getting clients.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800">
              {recentClients.map((client) => (
                <Link
                  key={client.id}
                  to="/coach/clients/$clientId"
                  params={{ clientId: client.id }}
                  className="block px-6 py-4 hover:bg-zinc-800/50 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{client.name || client.email}</p>
                      <p className="text-sm text-zinc-400">{client.email}</p>
                    </div>
                    <StatusBadge status={client.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

// =============================================================================
// Sub-components
// =============================================================================

function StatCard({
  title,
  value,
  highlight = false,
}: {
  title: string
  value: number
  highlight?: boolean
}) {
  return (
    <div
      className={`rounded-xl p-4 ${
        highlight
          ? "bg-blue-600/20 border border-blue-500/30"
          : "bg-zinc-900 border border-zinc-800"
      }`}
    >
      <p className="text-sm text-zinc-400 mb-1">{title}</p>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    lead: "bg-zinc-700 text-zinc-300",
    intake_submitted: "bg-yellow-500/20 text-yellow-400",
    call_scheduled: "bg-blue-500/20 text-blue-400",
    call_completed: "bg-purple-500/20 text-purple-400",
    program_generating: "bg-orange-500/20 text-orange-400",
    program_review: "bg-pink-500/20 text-pink-400",
    program_sent: "bg-green-500/20 text-green-400",
    paid: "bg-green-600/20 text-green-400",
    delivered: "bg-emerald-600/20 text-emerald-400",
    archived: "bg-zinc-800 text-zinc-500",
  }

  const labels: Record<string, string> = {
    lead: "Lead",
    intake_submitted: "Intake Done",
    call_scheduled: "Call Scheduled",
    call_completed: "Call Done",
    program_generating: "Generating",
    program_review: "Review",
    program_sent: "Sent",
    paid: "Paid",
    delivered: "Delivered",
    archived: "Archived",
  }

  return (
    <span
      className={`px-2 py-1 rounded-full text-xs font-medium ${styles[status] || styles.lead}`}
    >
      {labels[status] || status}
    </span>
  )
}

