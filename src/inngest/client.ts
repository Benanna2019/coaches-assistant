/**
 * Inngest Client
 * 
 * Central client for all background jobs
 */
import { Inngest, EventSchemas } from "inngest"

// =============================================================================
// Event Types
// =============================================================================

type Events = {
  // Auth events
  "auth/magic-link.requested": {
    data: {
      email: string
      token: string
      magicLinkUrl: string
    }
  }

  // Client events  
  "client/intake.submitted": {
    data: {
      clientId: string
      coachId: string
      email: string
    }
  }

  "client/call.scheduled": {
    data: {
      clientId: string
      coachId: string
      scheduledCallId: string
      scheduledAt: string // ISO date
    }
  }

  "client/call.completed": {
    data: {
      clientId: string
      coachId: string
      scheduledCallId: string
      recordingId?: string | undefined
    }
  }

  // Recording events
  "recording/completed": {
    data: {
      roomName: string
      egressId: string
      fileUrl: string
      duration: number
    }
  }

  "recording/transcription.completed": {
    data: {
      scheduledCallId: string
      transcriptText: string
      transcriptUrl?: string | undefined
    }
  }

  // Program events
  "program/generation.requested": {
    data: {
      clientId: string
      coachId: string
      intakeFormId: string
      callRecordingId?: string
      templateIds: string[]
    }
  }

  "program/review.completed": {
    data: {
      programId: string
      clientId: string
      coachId: string
    }
  }

  // Reminder events
  "reminder/call.upcoming": {
    data: {
      scheduledCallId: string
      clientEmail: string
      coachName: string
      scheduledAt: string
    }
  }
}

// =============================================================================
// Inngest Client
// =============================================================================

export const inngest = new Inngest({
  id: "coaches-assistant",
  schemas: new EventSchemas().fromRecord<Events>(),
})

// Export event types for type safety
export type { Events }

