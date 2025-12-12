/**
 * Inngest Functions: Create Notifications
 * 
 * Listens to various events and creates in-app notifications for coaches
 * All operations wrapped in steps for durability
 */
import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { inngest } from "../client"
import { Database, AppLayer, notifications, clients, coaches, scheduledCalls } from "@/services"

// =============================================================================
// Notification: Program Ready for Review
// =============================================================================

export const notifyProgramReady = inngest.createFunction(
  {
    id: "notify-program-ready",
    name: "Notify Coach: Program Ready for Review",
  },
  { event: "program/review.completed" },
  async ({ event, step }) => {
    const { programId, clientId, coachId } = event.data

    // Step 1: Get coach user ID
    const userId = await step.run("get-coach-user-id", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => null,
          })
          return coach?.userId ?? null
        }).pipe(Effect.provide(AppLayer))
      )
    })

    if (!userId) {
      console.log("[Notification] Coach user not found:", coachId)
      return { success: false, error: "Coach not found" }
    }

    // Step 2: Get client name
    const clientName = await step.run("get-client-name", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => null,
          })
          return client?.name ?? client?.email ?? "A client"
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 3: Create notification
    await step.run("create-notification", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          yield* Effect.tryPromise({
            try: () =>
              db.insert(notifications).values({
                userId,
                type: "program_ready",
                title: "Program Ready for Review",
                message: `${clientName}'s personalized program has been generated and is ready for your review.`,
                actionUrl: `/coach/clients/${clientId}`,
                clientId,
                programId,
              }).run(),
            catch: (e) => new Error(`Failed to create notification: ${e}`),
          })
          console.log(`[Notification] Created: Program Ready for user ${userId}`)
          return { success: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    return { success: true }
  }
)

// =============================================================================
// Notification: Transcript Ready
// =============================================================================

export const notifyTranscriptReady = inngest.createFunction(
  {
    id: "notify-transcript-ready",
    name: "Notify Coach: Call Transcript Ready",
  },
  { event: "recording/transcription.completed" },
  async ({ event, step }) => {
    const { scheduledCallId } = event.data

    // Step 1: Get call data with coach and client
    const callData = await step.run("get-call-data", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          
          const call = yield* Effect.tryPromise({
            try: () => db.select().from(scheduledCalls).where(eq(scheduledCalls.id, scheduledCallId)).get(),
            catch: () => null,
          })
          
          if (!call) return null

          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, call.clientId)).get(),
            catch: () => null,
          })

          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, call.coachId)).get(),
            catch: () => null,
          })

          return { 
            coachUserId: coach?.userId ?? null,
            clientId: client?.id ?? null,
            clientName: client?.name ?? client?.email ?? "A client",
          }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    if (!callData?.coachUserId) {
      console.log("[Notification] Coach not found for call:", scheduledCallId)
      return { success: false, error: "Coach not found" }
    }

    // Step 2: Create notification
    await step.run("create-notification", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          yield* Effect.tryPromise({
            try: () =>
              db.insert(notifications).values({
                userId: callData.coachUserId!,
                type: "transcript_ready",
                title: "Call Transcript Ready",
                message: `The transcript from your call with ${callData.clientName} is now available.`,
                ...(callData.clientId ? { 
                  actionUrl: `/coach/clients/${callData.clientId}`,
                  clientId: callData.clientId,
                } : {}),
              }).run(),
            catch: (e) => new Error(`Failed to create notification: ${e}`),
          })
          console.log(`[Notification] Created: Transcript Ready for user ${callData.coachUserId}`)
          return { success: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    return { success: true }
  }
)

// =============================================================================
// Notification: Client Submitted Intake Form
// =============================================================================

export const notifyClientIntake = inngest.createFunction(
  {
    id: "notify-client-intake",
    name: "Notify Coach: Client Submitted Intake",
  },
  { event: "client/intake.submitted" },
  async ({ event, step }) => {
    const { clientId, coachId, email } = event.data

    // Step 1: Get coach user ID
    const userId = await step.run("get-coach-user-id", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => null,
          })
          return coach?.userId ?? null
        }).pipe(Effect.provide(AppLayer))
      )
    })

    if (!userId) {
      console.log("[Notification] Coach user not found:", coachId)
      return { success: false, error: "Coach not found" }
    }

    // Step 2: Get client name
    const clientName = await step.run("get-client-name", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => null,
          })
          return client?.name ?? email
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 3: Create notification
    await step.run("create-notification", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          yield* Effect.tryPromise({
            try: () =>
              db.insert(notifications).values({
                userId,
                type: "client_intake",
                title: "New Client Intake",
                message: `${clientName} has submitted their intake form and is ready to schedule a call.`,
                actionUrl: `/coach/clients/${clientId}`,
                clientId,
              }).run(),
            catch: (e) => new Error(`Failed to create notification: ${e}`),
          })
          console.log(`[Notification] Created: Client Intake for user ${userId}`)
          return { success: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    return { success: true }
  }
)

// =============================================================================
// Notification: Call Scheduled
// =============================================================================

export const notifyCallScheduled = inngest.createFunction(
  {
    id: "notify-call-scheduled",
    name: "Notify Coach: Call Scheduled",
  },
  { event: "client/call.scheduled" },
  async ({ event, step }) => {
    const { clientId, coachId, scheduledCallId, scheduledAt } = event.data

    // Step 1: Get coach user ID
    const userId = await step.run("get-coach-user-id", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => null,
          })
          return coach?.userId ?? null
        }).pipe(Effect.provide(AppLayer))
      )
    })

    if (!userId) {
      console.log("[Notification] Coach user not found:", coachId)
      return { success: false, error: "Coach not found" }
    }

    // Step 2: Get client name
    const clientName = await step.run("get-client-name", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => null,
          })
          return client?.name ?? client?.email ?? "A client"
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 3: Create notification
    await step.run("create-notification", async () => {
      const date = new Date(scheduledAt)
      const formattedDate = date.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })

      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          yield* Effect.tryPromise({
            try: () =>
              db.insert(notifications).values({
                userId,
                type: "call_scheduled",
                title: "Call Scheduled",
                message: `${clientName} has scheduled a call for ${formattedDate}.`,
                actionUrl: `/call/${scheduledCallId}`,
                clientId,
              }).run(),
            catch: (e) => new Error(`Failed to create notification: ${e}`),
          })
          console.log(`[Notification] Created: Call Scheduled for user ${userId}`)
          return { success: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    return { success: true }
  }
)
