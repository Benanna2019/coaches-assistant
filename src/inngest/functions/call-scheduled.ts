/**
 * Inngest Function: Call Scheduled
 * 
 * Triggered when a client books a call
 * - Sends confirmation to client
 * - Notifies coach
 * - Schedules reminder
 */
import { Effect } from "effect"
import { inngest } from "../client"
import { EmailService, EmailServiceLive } from "@/services/email/resend"
import { Database, AppLayer, coaches, users, clients, scheduledCalls } from "@/services"
import { eq } from "drizzle-orm"

export const callScheduled = inngest.createFunction(
  {
    id: "call-scheduled",
    name: "Process Scheduled Call",
    retries: 3,
  },
  { event: "client/call.scheduled" },
  async ({ event, step }) => {
    const { clientId, coachId, scheduledCallId, scheduledAt } = event.data

    // Get all the data we need
    const data = await step.run("get-call-data", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          const call = yield* Effect.tryPromise({
            try: () =>
              db.select().from(scheduledCalls).where(eq(scheduledCalls.id, scheduledCallId)).get(),
            catch: () => new Error("Failed to get call"),
          })

          const client = yield* Effect.tryPromise({
            try: () =>
              db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => new Error("Failed to get client"),
          })

          const coach = yield* Effect.tryPromise({
            try: () =>
              db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => new Error("Failed to get coach"),
          })

          const coachUser = coach
            ? yield* Effect.tryPromise({
                try: () =>
                  db.select().from(users).where(eq(users.id, coach.userId)).get(),
                catch: () => new Error("Failed to get coach user"),
              })
            : null

          return {
            call,
            client,
            coach,
            coachName: coach?.businessName || coachUser?.name || "Your coach",
            coachEmail: coachUser?.email,
            clientEmail: client?.email,
            clientName: client?.name,
          }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    if (!data.clientEmail) {
      return { success: false, reason: "No client email" }
    }

    // Generate call URL (will be updated when 100ms room is created)
    const baseUrl = process.env.VITE_APP_URL ?? "http://localhost:3000"
    const callUrl = `${baseUrl}/call/${scheduledCallId}`

    // Send confirmation to client
    const clientEmailResult = await step.run("send-client-confirmation", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const emailService = yield* EmailService
          return yield* emailService.sendCallReminder({
            to: data.clientEmail!,
            coachName: data.coachName,
            scheduledAt: new Date(scheduledAt),
            callUrl,
          })
        }).pipe(Effect.provide(EmailServiceLive))
      )
    })

    // Send notification to coach
    let coachEmailResult = null
    if (data.coachEmail) {
      coachEmailResult = await step.run("notify-coach", async () => {
        return Effect.runPromise(
          Effect.gen(function* () {
            const emailService = yield* EmailService
            // Using intake notification template for now
            return yield* emailService.sendIntakeNotification({
              to: data.coachEmail!,
              clientName: data.clientName || "A client",
              clientEmail: data.clientEmail!,
            })
          }).pipe(Effect.provide(EmailServiceLive))
        )
      })
    }

    // Schedule a reminder 1 hour before the call
    const reminderTime = new Date(new Date(scheduledAt).getTime() - 60 * 60 * 1000)
    
    if (reminderTime > new Date()) {
      await step.sendEvent("schedule-reminder", {
        name: "reminder/call.upcoming",
        data: {
          scheduledCallId,
          clientEmail: data.clientEmail,
          coachName: data.coachName,
          scheduledAt,
        },
        // Run at the reminder time
        ts: reminderTime.getTime(),
      })
    }

    return {
      success: true,
      clientEmailId: clientEmailResult.id,
      coachEmailId: coachEmailResult?.id,
    }
  }
)

