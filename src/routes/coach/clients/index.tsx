/**
 * Coach Clients List
 * 
 * Shows all clients for a coach with filtering and search
 */
import { createFileRoute, Link, useLocation, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { eq, desc } from "drizzle-orm"
import { 
  Database, 
  AuthService, 
  AppLayer, 
  clients,  
  scheduledCalls 
} from "@/services"
import { getSessionToken } from "@/lib/session"

// =============================================================================
// Types
// =============================================================================

type ClientStatus = typeof clients.$inferSelect["status"]

interface ClientWithCall {
  id: string
  name: string | null
  email: string
  status: ClientStatus
  createdAt: Date
  upcomingCall?: {
    id: string
    scheduledAt: Date
  } | null
}

interface ClientsData {
  clients: ClientWithCall[]
  coach: {
    id: string
    businessName: string | null
    slug: string
  }
}

// =============================================================================
// Server Functions
// =============================================================================

const getClientsData = createServerFn({ method: "GET" })
  .handler(async (): Promise<ClientsData> => {
    const token = getSessionToken()
    if (!token) {
      return { clients: [], coach: { id: "", businessName: null, slug: "" } }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return yield* Effect.fail(new Error("Not a coach"))
        }
        
        const { coach } = dataOpt.value

        const { db } = yield* Database

        // Get all clients for this coach
        const coachClients = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(clients)
              .where(eq(clients.coachId, coach.id))
              .orderBy(desc(clients.createdAt))
              .all(),
          catch: () => new Error("Failed to get clients"),
        })

        // Get upcoming calls for each client
        const now = new Date()
        const clientsWithCalls = yield* Effect.all(
          coachClients.map((client) =>
            Effect.tryPromise({
              try: async () => {
                const upcomingCall = await db
                  .select()
                  .from(scheduledCalls)
                  .where(eq(scheduledCalls.clientId, client.id))
                  .orderBy(scheduledCalls.scheduledAt)
                  .get()

                return {
                  id: client.id,
                  name: client.name,
                  email: client.email,
                  status: client.status,
                  createdAt: client.createdAt,
                  upcomingCall:
                    upcomingCall && upcomingCall.scheduledAt > now
                      ? { id: upcomingCall.id, scheduledAt: upcomingCall.scheduledAt }
                      : null,
                }
              },
              catch: () => ({
                id: client.id,
                name: client.name,
                email: client.email,
                status: client.status,
                createdAt: client.createdAt,
                upcomingCall: null,
              }),
            })
          )
        )

        return {
          clients: clientsWithCalls,
          coach: {
            id: coach.id,
            businessName: coach.businessName,
            slug: coach.slug,
          },
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll(() => Effect.succeed({ 
          clients: [], 
          coach: { id: "", businessName: null, slug: "" } 
        }))
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/clients/")({
  loader: async () => {
    const data = await getClientsData()
    return data
  },
  component: ClientsPage,
})

// =============================================================================
// Status Badge Component
// =============================================================================

function StatusBadge({ status }: { status: ClientStatus }) {
  const config: Record<ClientStatus, { bg: string; text: string; label: string }> = {
    lead: { bg: "bg-zinc-500/20", text: "text-zinc-400", label: "Lead" },
    intake_submitted: { bg: "bg-blue-500/20", text: "text-blue-400", label: "Intake Done" },
    call_scheduled: { bg: "bg-purple-500/20", text: "text-purple-400", label: "Call Scheduled" },
    call_completed: { bg: "bg-indigo-500/20", text: "text-indigo-400", label: "Call Done" },
    program_generating: { bg: "bg-amber-500/20", text: "text-amber-400", label: "Generating..." },
    program_review: { bg: "bg-orange-500/20", text: "text-orange-400", label: "Needs Review" },
    program_sent: { bg: "bg-teal-500/20", text: "text-teal-400", label: "Program Sent" },
    paid: { bg: "bg-emerald-500/20", text: "text-emerald-400", label: "Paid" },
    delivered: { bg: "bg-green-500/20", text: "text-green-400", label: "Delivered" },
    archived: { bg: "bg-zinc-500/20", text: "text-zinc-500", label: "Archived" },
  }

  const c = config[status]

  return (
    <span className={`${c.bg} ${c.text} text-xs px-2 py-1 rounded-full`}>
      {c.label}
    </span>
  )
}

// =============================================================================
// Component
// =============================================================================

function ClientsPage() {
  const data = Route.useLoaderData()
  const location = useLocation()
  const navigate = useNavigate()
  const url = new URL(location.url)

  // Redirect to login if not authenticated
  if (!data.coach.id) {
    navigate({ to: "/auth/login" })
    return null
  }

  const intakeUrl = `${url.origin}/intake/${data.coach.slug}`
  const scheduleUrl = `${url.origin}/schedule/${data.coach.slug}`

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">Clients</h1>
            <p className="text-zinc-400 text-sm mt-1">
              {data.clients.length} total clients
            </p>
          </div>
          
          <Link
            to="/coach/dashboard"
            className="text-zinc-400 hover:text-white transition-colors"
          >
            ← Back to Dashboard
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {/* Share links */}
        <div className="grid md:grid-cols-2 gap-4 mb-8">
          <div className="bg-zinc-900/50 rounded-xl p-4 border border-zinc-800">
            <h3 className="text-sm font-medium text-zinc-400 mb-2">Intake Form Link</h3>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={intakeUrl}
                className="flex-1 bg-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-300"
              />
              <button
                onClick={() => navigator.clipboard.writeText(intakeUrl)}
                className="bg-zinc-800 hover:bg-zinc-700 rounded-lg px-3 py-2 text-sm transition-colors"
              >
                Copy
              </button>
            </div>
          </div>

          <div className="bg-zinc-900/50 rounded-xl p-4 border border-zinc-800">
            <h3 className="text-sm font-medium text-zinc-400 mb-2">Scheduling Link</h3>
            <div className="flex gap-2">
              <input
                type="text"
                readOnly
                value={scheduleUrl}
                className="flex-1 bg-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-300"
              />
              <button
                onClick={() => navigator.clipboard.writeText(scheduleUrl)}
                className="bg-zinc-800 hover:bg-zinc-700 rounded-lg px-3 py-2 text-sm transition-colors"
              >
                Copy
              </button>
            </div>
          </div>
        </div>

        {/* Clients list */}
        {data.clients.length === 0 ? (
          <div className="text-center py-20 bg-zinc-900/30 rounded-xl border border-zinc-800">
            <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </div>
            <h2 className="text-xl font-semibold mb-2">No clients yet</h2>
            <p className="text-zinc-400 max-w-md mx-auto mb-6">
              Share your intake form link to start receiving client applications.
            </p>
          </div>
        ) : (
          <div className="bg-zinc-900/30 rounded-xl border border-zinc-800 overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="border-b border-zinc-800">
                  <th className="text-left px-6 py-4 text-sm font-medium text-zinc-400">Name</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-zinc-400">Email</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-zinc-400">Status</th>
                  <th className="text-left px-6 py-4 text-sm font-medium text-zinc-400">Next Call</th>
                  <th className="text-right px-6 py-4 text-sm font-medium text-zinc-400">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {data.clients.map((client) => (
                  <tr key={client.id} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="px-6 py-4">
                      <Link 
                        to="/coach/clients/$clientId"
                        params={{ clientId: client.id }}
                        className="font-medium hover:text-emerald-400 transition-colors"
                      >
                        {client.name ?? "Unnamed"}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-zinc-400">
                      {client.email}
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={client.status} />
                    </td>
                    <td className="px-6 py-4 text-zinc-400">
                      {client.upcomingCall ? (
                        <Link
                          to="/call/$callId"
                          params={{ callId: client.upcomingCall.id }}
                          search={{ start: false }}
                          className="text-emerald-400 hover:text-emerald-300 transition-colors"
                        >
                          {new Date(client.upcomingCall.scheduledAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <Link
                        to="/coach/clients/$clientId"
                        params={{ clientId: client.id }}
                        className="text-sm text-zinc-400 hover:text-white transition-colors"
                      >
                        View →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  )
}

