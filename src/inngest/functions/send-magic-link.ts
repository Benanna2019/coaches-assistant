/**
 * Inngest Function: Send Magic Link Email
 * 
 * Triggered when a user requests to sign in
 * Sends the magic link email via Resend
 */
import { Effect } from "effect"
import { inngest } from "../client"
import { EmailService, EmailServiceLive } from "@/services/email/resend"

export const sendMagicLinkEmail = inngest.createFunction(
  {
    id: "send-magic-link-email",
    name: "Send Magic Link Email",
    retries: 3,
  },
  { event: "auth/magic-link.requested" },
  async ({ event, step }) => {
    const { email, magicLinkUrl } = event.data

    // Send the email
    const result = await step.run("send-email", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const emailService = yield* EmailService
          return yield* emailService.sendMagicLink({
            to: email,
            magicLinkUrl,
          })
        }).pipe(Effect.provide(EmailServiceLive))
      )
    })

    return {
      success: true,
      emailId: result.id,
      sentTo: email,
    }
  }
)

