/**
 * Inngest Function: Client Intake Submitted
 * 
 * Triggered when a client submits their intake form
 * - Sends confirmation email to client
 * - Sends notification email to coach
 */
import { Effect } from "effect"
import { inngest } from "../client"
import { EmailService, EmailServiceLive } from "@/services/email/resend"
import { Database, AppLayer, coaches, users, clients } from "@/services"
import { eq } from "drizzle-orm"

export const clientIntakeSubmitted = inngest.createFunction(
  {
    id: "client-intake-submitted",
    name: "Process Client Intake Submission",
    retries: 3,
  },
  { event: "client/intake.submitted" },
  async ({ event, step }) => {
    const { clientId, coachId, email } = event.data

    // Get coach info
    const coachInfo = await step.run("get-coach-info", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          
          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => new Error("Failed to get coach"),
          })

          if (!coach) throw new Error("Coach not found")

          const user = yield* Effect.tryPromise({
            try: () => db.select().from(users).where(eq(users.id, coach.userId)).get(),
            catch: () => new Error("Failed to get user"),
          })

          return {
            coachName: coach.businessName || user?.name || "Your coach",
            coachEmail: user?.email,
          }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Get client name
    const clientInfo = await step.run("get-client-info", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database
          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => new Error("Failed to get client"),
          })
          return { clientName: client?.name || email }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Send confirmation to client
    const clientEmailResult = await step.run("send-client-confirmation", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const emailService = yield* EmailService
          return yield* emailService.sendIntakeConfirmation({
            to: email,
            coachName: coachInfo.coachName,
          })
        }).pipe(Effect.provide(EmailServiceLive))
      )
    })

    // Send notification to coach
    let coachEmailResult = null
    if (coachInfo.coachEmail) {
      coachEmailResult = await step.run("send-coach-notification", async () => {
        return Effect.runPromise(
          Effect.gen(function* () {
            const emailService = yield* EmailService
            return yield* emailService.sendIntakeNotification({
              to: coachInfo.coachEmail!,
              clientName: clientInfo.clientName,
              clientEmail: email,
            })
          }).pipe(Effect.provide(EmailServiceLive))
        )
      })
    }

    return {
      success: true,
      clientEmailId: clientEmailResult.id,
      coachEmailId: coachEmailResult?.id,
    }
  }
)

