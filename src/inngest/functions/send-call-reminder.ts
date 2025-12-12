/**
 * Inngest Function: Send Call Reminder
 * 
 * Triggered 1 hour before a scheduled call
 */
import { Effect } from "effect"
import { inngest } from "../client"
import { EmailService, EmailServiceLive } from "@/services/email/resend"

export const sendCallReminder = inngest.createFunction(
  {
    id: "send-call-reminder",
    name: "Send Call Reminder",
    retries: 3,
  },
  { event: "reminder/call.upcoming" },
  async ({ event, step }) => {
    const { scheduledCallId, clientEmail, coachName, scheduledAt } = event.data

    const baseUrl = process.env.VITE_APP_URL ?? "http://localhost:3000"
    const callUrl = `${baseUrl}/call/${scheduledCallId}`

    const result = await step.run("send-reminder-email", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const emailService = yield* EmailService
          return yield* emailService.sendCallReminder({
            to: clientEmail,
            coachName,
            scheduledAt: new Date(scheduledAt),
            callUrl,
          })
        }).pipe(Effect.provide(EmailServiceLive))
      )
    })

    return {
      success: true,
      emailId: result.id,
    }
  }
)

