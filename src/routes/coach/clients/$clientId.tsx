/**
 * Single Client View
 * 
 * Shows client details, intake form, calls, and programs
 */
import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { eq, desc } from "drizzle-orm"
import { useState } from "react"
import { 
  Database, 
  AuthService, 
  AppLayer, 
  clients, 
  intakeForms,
  scheduledCalls,
  programs,
  type Client,
} from "@/services"
import { inngest } from "@/inngest/client"
import { getSessionToken } from "@/lib/session"

// =============================================================================
// Server Functions
// =============================================================================

const getClientData = createServerFn({ method: "GET" })
  .inputValidator((clientId: string) => clientId)
  .handler(async ({ data: clientId }) => {
    const token = getSessionToken()
    if (!token) {
      return { success: false as const, error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { success: false as const, error: "Not a coach" }
        }
        
        const { coach } = dataOpt.value

        const { db } = yield* Database

        // Get client
        const client = yield* Effect.tryPromise({
          try: () =>
            db.select().from(clients).where(eq(clients.id, clientId)).get(),
          catch: () => new Error("Failed to get client"),
        })

        if (!client || client.coachId !== coach.id) {
          return { success: false as const, error: "Client not found" }
        }

        // Get intake form
        const intakeForm = yield* Effect.tryPromise({
          try: () =>
            db.select().from(intakeForms).where(eq(intakeForms.clientId, clientId)).get(),
          catch: () => null,
        })

        // Get calls
        const clientCalls = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(scheduledCalls)
              .where(eq(scheduledCalls.clientId, clientId))
              .orderBy(desc(scheduledCalls.scheduledAt))
              .all(),
          catch: () => [] as typeof scheduledCalls.$inferSelect[],
        })

        // Get programs
        const clientPrograms = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(programs)
              .where(eq(programs.clientId, clientId))
              .orderBy(desc(programs.createdAt))
              .all(),
          catch: () => [] as typeof programs.$inferSelect[],
        })

        return {
          success: true as const,
          client: {
            id: client.id,
            name: client.name,
            email: client.email,
            phone: client.phone,
            status: client.status,
            paidAt: client.paidAt,
            paymentAmount: client.paymentAmount,
            createdAt: client.createdAt,
          },
          coach: {
            id: coach.id,
            slug: coach.slug,
            businessName: coach.businessName,
          },
          intakeForm: intakeForm ? {
            id: intakeForm.id,
            responses: intakeForm.responses as Record<string, string | number | boolean | null> | null,
            submittedAt: intakeForm.submittedAt,
            createdAt: intakeForm.createdAt,
          } : null,
          calls: clientCalls.map(call => ({
            id: call.id,
            scheduledAt: call.scheduledAt,
            durationMinutes: call.durationMinutes,
            status: call.status,
            hmsRoomId: call.hmsRoomId,
          })),
          programs: clientPrograms.map(program => ({
            id: program.id,
            title: program.title,
            status: program.status,
            createdAt: program.createdAt,
          })),
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ 
          success: false as const, 
          error: e instanceof Error ? e.message : "Unknown error" 
        }))
      )
    )
  })

const triggerProgramGeneration = createServerFn({ method: "POST" })
  .inputValidator((data: { clientId: string; coachId: string; intakeFormId: string }) => data)
  .handler(async ({ data }) => {
    // Send event to Inngest to generate program
    await inngest.send({
      name: "program/generation.requested",
      data: {
        clientId: data.clientId,
        coachId: data.coachId,
        intakeFormId: data.intakeFormId,
        templateIds: [], // Use all templates
      },
    })

    return { success: true }
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/clients/$clientId")({
  loader: async ({ params }) => {
    const result = await getClientData({ data: params.clientId })
    
    if (!result.success) {
      throw redirect({ to: "/coach/clients" })
    }
    
    return result
  },
  component: ClientDetailPage,
})

// =============================================================================
// Component
// =============================================================================

function ClientDetailPage() {
  const data = Route.useLoaderData()
  const [generating, setGenerating] = useState(false)

  // Type guard - should always be true after loader
  if (!data.success) return null

  const handleGenerateProgram = async () => {
    if (!data.intakeForm) return
    
    setGenerating(true)
    try {
      await triggerProgramGeneration({
        data: {
          clientId: data.client.id,
          coachId: data.coach.id,
          intakeFormId: data.intakeForm.id,
        },
      })
      // Refresh page to see updated status
      window.location.reload()
    } catch (e) {
      console.error("Failed to trigger program generation:", e)
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div>
            <Link
              to="/coach/clients"
              className="text-zinc-400 hover:text-white text-sm transition-colors mb-2 inline-block"
            >
              ← Back to Clients
            </Link>
            <h1 className="text-xl font-semibold">{data.client.name ?? "Client"}</h1>
            <p className="text-zinc-400 text-sm">{data.client.email}</p>
          </div>
          
          <StatusBadge status={data.client.status} />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-8 space-y-8">
        {/* Quick actions */}
        <div className="flex gap-3">
          {data.intakeForm && data.client.status === "call_completed" && (
            <button
              onClick={handleGenerateProgram}
              disabled={generating}
              className="bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-500/50 text-white px-4 py-2 rounded-lg font-medium transition-colors"
            >
              {generating ? "Generating..." : "Generate Program"}
            </button>
          )}
          
          {data.calls.some((c) => c.status === "scheduled") && (
            <Link
              to="/call/$callId"
              params={{ callId: data.calls.find((c) => c.status === "scheduled")!.id }}
              search={{ start: true }}
              className="bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg font-medium transition-colors"
            >
              Join Call
            </Link>
          )}
        </div>

        {/* Intake Form */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Intake Form</h2>
          
          {data.intakeForm ? (
            <div className="space-y-4">
              <p className="text-sm text-zinc-400">
                Submitted {new Date(data.intakeForm.submittedAt ?? data.intakeForm.createdAt).toLocaleDateString()}
              </p>
              
              <div className="bg-zinc-800/50 rounded-lg p-4 space-y-3">
                {Object.entries(data.intakeForm.responses ?? {}).map(([key, value]) => (
                  <div key={key}>
                    <dt className="text-sm text-zinc-400 capitalize">{key.replace(/_/g, " ")}</dt>
                    <dd className="text-white mt-1">{String(value)}</dd>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-zinc-400">No intake form submitted yet.</p>
          )}
        </section>

        {/* Scheduled Calls */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Calls</h2>
          
          {data.calls.length === 0 ? (
            <p className="text-zinc-400">No calls scheduled.</p>
          ) : (
            <div className="space-y-3">
              {data.calls.map((call) => (
                <div
                  key={call.id}
                  className="flex items-center justify-between bg-zinc-800/50 rounded-lg p-4"
                >
                  <div>
                    <p className="font-medium">
                      {new Date(call.scheduledAt).toLocaleDateString("en-US", {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                      })}
                    </p>
                    <p className="text-sm text-zinc-400">
                      {new Date(call.scheduledAt).toLocaleTimeString("en-US", {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                      {" · "}
                      {call.durationMinutes} min
                    </p>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <span className={`text-xs px-2 py-1 rounded-full ${
                      call.status === "scheduled" ? "bg-blue-500/20 text-blue-400" :
                      call.status === "completed" ? "bg-green-500/20 text-green-400" :
                      call.status === "in_progress" ? "bg-purple-500/20 text-purple-400" :
                      "bg-zinc-500/20 text-zinc-400"
                    }`}>
                      {call.status}
                    </span>
                    
                    {call.status === "scheduled" && call.hmsRoomId && (
                      <Link
                        to="/call/$callId"
                        params={{ callId: call.id }}
                        search={{ start: true }}
                        className="text-sm text-emerald-400 hover:text-emerald-300"
                      >
                        Join →
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Programs */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Programs</h2>
          
          {data.programs.length === 0 ? (
            <p className="text-zinc-400">No programs generated yet.</p>
          ) : (
            <div className="space-y-3">
              {data.programs.map((program) => (
                <div
                  key={program.id}
                  className="flex items-center justify-between bg-zinc-800/50 rounded-lg p-4"
                >
                  <div>
                    <p className="font-medium">{program.title}</p>
                    <p className="text-sm text-zinc-400">
                      Created {new Date(program.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    <span className={`text-xs px-2 py-1 rounded-full ${
                      program.status === "generating" ? "bg-amber-500/20 text-amber-400" :
                      program.status === "draft" ? "bg-zinc-500/20 text-zinc-400" :
                      program.status === "coach_review" ? "bg-orange-500/20 text-orange-400" :
                      program.status === "approved" ? "bg-emerald-500/20 text-emerald-400" :
                      "bg-green-500/20 text-green-400"
                    }`}>
                      {program.status.replace("_", " ")}
                    </span>
                    
                    {/* Program view link - TODO: create /coach/programs/$programId route */}
                    <span className="text-sm text-zinc-500">
                      View →
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Client info */}
        <section className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-6">
          <h2 className="text-lg font-semibold mb-4">Client Details</h2>
          
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-zinc-400">Email</dt>
              <dd className="text-white mt-1">{data.client.email}</dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-400">Phone</dt>
              <dd className="text-white mt-1">{data.client.phone ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-400">Status</dt>
              <dd className="text-white mt-1 capitalize">{data.client.status.replace(/_/g, " ")}</dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-400">Added</dt>
              <dd className="text-white mt-1">{new Date(data.client.createdAt).toLocaleDateString()}</dd>
            </div>
            {data.client.paidAt && (
              <>
                <div>
                  <dt className="text-sm text-zinc-400">Paid</dt>
                  <dd className="text-white mt-1">{new Date(data.client.paidAt).toLocaleDateString()}</dd>
                </div>
                <div>
                  <dt className="text-sm text-zinc-400">Amount</dt>
                  <dd className="text-white mt-1">
                    ${((data.client.paymentAmount ?? 0) / 100).toFixed(2)}
                  </dd>
                </div>
              </>
            )}
          </dl>
        </section>
      </main>
    </div>
  )
}

// Status badge component
type ClientStatus = Client["status"]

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
    <span className={`${c.bg} ${c.text} text-sm px-3 py-1 rounded-full`}>
      {c.label}
    </span>
  )
}
