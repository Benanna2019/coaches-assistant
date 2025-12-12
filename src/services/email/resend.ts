/**
 * Email Service - Resend
 * 
 * Handles all email sending via Resend API
 */
import { Resend } from "resend"
import { Context, Effect, Layer } from "effect"

// =============================================================================
// Email Service Definition
// =============================================================================

export interface EmailServiceShape {
  /**
   * Send a magic link email
   */
  sendMagicLink: (params: {
    to: string
    magicLinkUrl: string
  }) => Effect.Effect<{ id: string }, Error>

  /**
   * Send intake confirmation to client
   */
  sendIntakeConfirmation: (params: {
    to: string
    coachName: string
  }) => Effect.Effect<{ id: string }, Error>

  /**
   * Send intake notification to coach
   */
  sendIntakeNotification: (params: {
    to: string
    clientName: string
    clientEmail: string
  }) => Effect.Effect<{ id: string }, Error>

  /**
   * Send call reminder
   */
  sendCallReminder: (params: {
    to: string
    coachName: string
    scheduledAt: Date
    callUrl: string
  }) => Effect.Effect<{ id: string }, Error>

  /**
   * Send program ready notification
   */
  sendProgramReady: (params: {
    to: string
    coachName: string
    paymentLink?: string
  }) => Effect.Effect<{ id: string }, Error>
}

export class EmailService extends Context.Tag("EmailService")<
  EmailService,
  EmailServiceShape
>() {}

// =============================================================================
// Implementation
// =============================================================================

const getResendClient = () => {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    throw new Error("RESEND_API_KEY environment variable is required")
  }
  return new Resend(apiKey)
}

const getFromEmail = () => {
  // Use your verified domain in production
  // For development, use Resend's test domain
  return process.env.EMAIL_FROM ?? "CoachesAssistant <onboarding@resend.dev>"
}

export const EmailServiceLive = Layer.succeed(
  EmailService,
  EmailService.of({
    sendMagicLink: ({ to, magicLinkUrl }) =>
      Effect.tryPromise({
        try: async () => {
          const resend = getResendClient()
          const { data, error } = await resend.emails.send({
            from: getFromEmail(),
            to,
            subject: "Sign in to CoachesAssistant",
            html: `
              <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h1 style="color: #333; font-size: 24px;">Sign in to CoachesAssistant</h1>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Click the button below to sign in. This link expires in 15 minutes.
                </p>
                <a href="${magicLinkUrl}" 
                   style="display: inline-block; background: #2563eb; color: white; 
                          padding: 12px 24px; border-radius: 8px; text-decoration: none;
                          font-weight: 500; margin: 16px 0;">
                  Sign in
                </a>
                <p style="color: #999; font-size: 14px; margin-top: 24px;">
                  If you didn't request this email, you can safely ignore it.
                </p>
                <p style="color: #999; font-size: 12px;">
                  Or copy this link: ${magicLinkUrl}
                </p>
              </div>
            `,
          })

          if (error) throw new Error(error.message)
          return { id: data?.id ?? "unknown" }
        },
        catch: (error) =>
          new Error(`Failed to send magic link: ${error instanceof Error ? error.message : String(error)}`),
      }),

    sendIntakeConfirmation: ({ to, coachName }) =>
      Effect.tryPromise({
        try: async () => {
          const resend = getResendClient()
          const { data, error } = await resend.emails.send({
            from: getFromEmail(),
            to,
            subject: `Thanks for submitting your intake form`,
            html: `
              <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h1 style="color: #333; font-size: 24px;">We got your info!</h1>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Thanks for completing your intake form. ${coachName} will review your 
                  information and reach out soon to schedule your consultation call.
                </p>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Keep an eye on your inbox for next steps.
                </p>
              </div>
            `,
          })

          if (error) throw new Error(error.message)
          return { id: data?.id ?? "unknown" }
        },
        catch: (error) =>
          new Error(`Failed to send intake confirmation: ${error instanceof Error ? error.message : String(error)}`),
      }),

    sendIntakeNotification: ({ to, clientName, clientEmail }) =>
      Effect.tryPromise({
        try: async () => {
          const resend = getResendClient()
          const { data, error } = await resend.emails.send({
            from: getFromEmail(),
            to,
            subject: `New intake form: ${clientName || clientEmail}`,
            html: `
              <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h1 style="color: #333; font-size: 24px;">New Client Intake</h1>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  <strong>${clientName || "A new client"}</strong> (${clientEmail}) 
                  has submitted their intake form.
                </p>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Log in to your dashboard to review their information and schedule a call.
                </p>
              </div>
            `,
          })

          if (error) throw new Error(error.message)
          return { id: data?.id ?? "unknown" }
        },
        catch: (error) =>
          new Error(`Failed to send intake notification: ${error instanceof Error ? error.message : String(error)}`),
      }),

    sendCallReminder: ({ to, coachName, scheduledAt, callUrl }) =>
      Effect.tryPromise({
        try: async () => {
          const resend = getResendClient()
          const formattedDate = scheduledAt.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })

          const { data, error } = await resend.emails.send({
            from: getFromEmail(),
            to,
            subject: `Reminder: Your call with ${coachName} is coming up`,
            html: `
              <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h1 style="color: #333; font-size: 24px;">Call Reminder</h1>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Your consultation call with <strong>${coachName}</strong> is scheduled for:
                </p>
                <p style="color: #333; font-size: 18px; font-weight: 500;">
                  ${formattedDate}
                </p>
                <a href="${callUrl}" 
                   style="display: inline-block; background: #2563eb; color: white; 
                          padding: 12px 24px; border-radius: 8px; text-decoration: none;
                          font-weight: 500; margin: 16px 0;">
                  Join Call
                </a>
                <p style="color: #999; font-size: 14px; margin-top: 24px;">
                  Make sure you're in a quiet place with good internet connection.
                </p>
              </div>
            `,
          })

          if (error) throw new Error(error.message)
          return { id: data?.id ?? "unknown" }
        },
        catch: (error) =>
          new Error(`Failed to send call reminder: ${error instanceof Error ? error.message : String(error)}`),
      }),

    sendProgramReady: ({ to, coachName, paymentLink }) =>
      Effect.tryPromise({
        try: async () => {
          const resend = getResendClient()
          const { data, error } = await resend.emails.send({
            from: getFromEmail(),
            to,
            subject: `Your personalized program from ${coachName} is ready!`,
            html: `
              <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h1 style="color: #333; font-size: 24px;">Your Program is Ready! 🎉</h1>
                <p style="color: #666; font-size: 16px; line-height: 1.5;">
                  Great news! <strong>${coachName}</strong> has finished creating your 
                  personalized program based on your goals and our consultation.
                </p>
                ${paymentLink ? `
                  <p style="color: #666; font-size: 16px; line-height: 1.5;">
                    Complete your purchase to get instant access:
                  </p>
                  <a href="${paymentLink}" 
                     style="display: inline-block; background: #16a34a; color: white; 
                            padding: 12px 24px; border-radius: 8px; text-decoration: none;
                            font-weight: 500; margin: 16px 0;">
                    Get Your Program
                  </a>
                ` : `
                  <p style="color: #666; font-size: 16px; line-height: 1.5;">
                    Your coach will send payment details separately.
                  </p>
                `}
              </div>
            `,
          })

          if (error) throw new Error(error.message)
          return { id: data?.id ?? "unknown" }
        },
        catch: (error) =>
          new Error(`Failed to send program ready email: ${error instanceof Error ? error.message : String(error)}`),
      }),
  })
)

