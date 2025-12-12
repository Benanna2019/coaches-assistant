/**
 * Inngest API Route
 * 
 * Serves Inngest functions via HTTP
 * In development, connects to Inngest Dev Server
 */
import { serve } from "inngest/edge"
import { createFileRoute } from "@tanstack/react-router"
import { inngest } from "@/inngest/client"
import { 
  sendMagicLinkEmail, 
  clientIntakeSubmitted, 
  callScheduled, 
  sendCallReminder,
  createLiveKitRoom,
  generateProgram,
  transcribeRecording,
  notifyProgramReady,
  notifyTranscriptReady,
  notifyClientIntake,
  notifyCallScheduled,
} from "@/inngest/functions"

// All functions to register
const functions = [
  sendMagicLinkEmail,
  clientIntakeSubmitted,
  callScheduled,
  sendCallReminder,
  createLiveKitRoom,
  generateProgram,
  transcribeRecording,
  // Notification handlers
  notifyProgramReady,
  notifyTranscriptReady,
  notifyClientIntake,
  notifyCallScheduled,
]

// Create the serve handler
const handler = serve({
  client: inngest,
  functions,
})

export const Route = createFileRoute("/api/inngest")({
  server: {
    handlers: {
      GET: async ({ request }) => await handler(request),
      POST: async ({ request }) => await handler(request),
      PUT: async ({ request }) => await handler(request),
    },
  },
  // Prevent SSR issues - API routes shouldn't render
  component: () => null,
})

