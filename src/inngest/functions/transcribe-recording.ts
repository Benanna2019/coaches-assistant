/**
 * Inngest Function: Transcribe Recording
 * 
 * Triggered when a LiveKit recording completes
 * 1. Generates a presigned URL for the recording
 * 2. Sends URL to Deepgram for transcription
 * 3. Saves transcript to database
 * 4. Deletes the original MP4 from R2
 */
import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { S3Client, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { inngest } from "../client"
import { Database, AppLayer, scheduledCalls, callRecordings, clients, intakeForms, templates } from "@/services"

// Helper to get S3 client for R2
function getR2Client() {
  const endpoint = process.env.LIVEKIT_S3_ENDPOINT
  const accessKeyId = process.env.LIVEKIT_S3_ACCESS_KEY
  const secretAccessKey = process.env.LIVEKIT_S3_SECRET
  const region = process.env.LIVEKIT_S3_REGION ?? "auto"

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new Error("R2 credentials not configured")
  }

  return new S3Client({
    region,
    endpoint,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
    forcePathStyle: true,
  })
}

// Parse R2 URL to get bucket and key
function parseR2Url(url: string): { bucket: string; key: string } {
  // Handle s3:// URLs
  if (url.startsWith("s3://")) {
    const parts = url.replace("s3://", "").split("/")
    const bucket = parts[0]
    const key = parts.slice(1).join("/")
    return { bucket, key }
  }

  // Handle https:// URLs
  const urlObj = new URL(url)
  const pathParts = urlObj.pathname.split("/").filter(Boolean)
  
  // First part is bucket, rest is key
  const bucket = pathParts[0]
  const key = pathParts.slice(1).join("/")
  
  return { bucket, key }
}

export const transcribeRecording = inngest.createFunction(
  {
    id: "transcribe-recording",
    name: "Transcribe Call Recording",
    retries: 2,
    timeouts: {
      finish: "30m",
    },
  },
  { event: "recording/completed" },
  async ({ event, step }) => {
    const { roomName, egressId, fileUrl, duration } = event.data

    // Extract call ID from room name (format: call-{callId})
    const callId = roomName.replace("call-", "")
    
    console.log("[Transcribe] Starting transcription for call:", callId)
    console.log("[Transcribe] Recording URL:", fileUrl)
    console.log("[Transcribe] Duration:", duration, "seconds")

    // Step 1: Get the scheduled call and create recording record
    const callData = await step.run("get-call-data", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          const call = yield* Effect.tryPromise({
            try: () =>
              db.select().from(scheduledCalls).where(eq(scheduledCalls.id, callId)).get(),
            catch: () => new Error("Failed to get call"),
          })

          if (!call) {
            throw new Error(`Call not found: ${callId}`)
          }

          // Create or update recording record
          const existingRecording = yield* Effect.tryPromise({
            try: () =>
              db.select().from(callRecordings).where(eq(callRecordings.scheduledCallId, callId)).get(),
            catch: () => null,
          })

          if (existingRecording) {
            yield* Effect.tryPromise({
              try: () =>
                db
                  .update(callRecordings)
                  .set({
                    hmsRecordingId: egressId,
                    recordingUrl: fileUrl,
                    durationSeconds: Math.round(duration),
                  })
                  .where(eq(callRecordings.id, existingRecording.id))
                  .run(),
              catch: () => new Error("Failed to update recording"),
            })
            return { 
              callId: call.id, 
              clientId: call.clientId, 
              recordingId: existingRecording.id 
            }
          } else {
            const [newRecording] = yield* Effect.tryPromise({
              try: () =>
                db
                  .insert(callRecordings)
                  .values({
                    scheduledCallId: callId,
                    hmsRecordingId: egressId,
                    recordingUrl: fileUrl,
                    durationSeconds: Math.round(duration),
                  })
                  .returning(),
              catch: () => new Error("Failed to create recording"),
            })
            return { 
              callId: call.id, 
              clientId: call.clientId, 
              recordingId: newRecording.id 
            }
          }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 2: Generate presigned URL for Deepgram to access
    const presignedUrl = await step.run("generate-presigned-url", async () => {
      console.log("[Transcribe] Generating presigned URL for:", fileUrl)
      
      const r2Client = getR2Client()
      const { bucket, key } = parseR2Url(fileUrl)
      
      console.log("[Transcribe] Parsed - Bucket:", bucket, "Key:", key)
      
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: key,
      })
      
      // Generate a URL valid for 1 hour
      const url = await getSignedUrl(r2Client, command, { expiresIn: 3600 })
      
      console.log("[Transcribe] Presigned URL generated")
      return url
    })

    // Step 3: Transcribe using Deepgram
    const transcript = await step.run("transcribe-audio", async () => {
      const deepgramKey = process.env.DEEPGRAM_API_KEY

      if (!deepgramKey) {
        throw new Error("DEEPGRAM_API_KEY not configured")
      }

      console.log("[Transcribe] Sending to Deepgram:", presignedUrl.substring(0, 100) + "...")
      
      const response = await fetch(
        "https://api.deepgram.com/v1/listen?model=nova-2&smart_format=true&diarize=true&punctuate=true",
        {
          method: "POST",
          headers: {
            Authorization: `Token ${deepgramKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ url: presignedUrl }),
        }
      )

      if (!response.ok) {
        const error = await response.text()
        console.error("[Transcribe] Deepgram error:", error)
        throw new Error(`Deepgram error: ${error}`)
      }

      const result = await response.json()
      const transcriptText = result.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? ""
      
      console.log("[Transcribe] Deepgram transcription complete, length:", transcriptText.length)
      return transcriptText
    })

    console.log("[Transcribe] Transcript length:", transcript.length)

    // Step 4: Save transcript to database
    await step.run("save-transcript", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          yield* Effect.tryPromise({
            try: () =>
              db
                .update(callRecordings)
                .set({
                  transcriptText: transcript,
                  recordingUrl: null, // Clear the URL since we're deleting the file
                })
                .where(eq(callRecordings.id, callData.recordingId))
                .run(),
            catch: () => new Error("Failed to save transcript"),
          })

          yield* Effect.tryPromise({
            try: () =>
              db
                .update(scheduledCalls)
                .set({ status: "completed" })
                .where(eq(scheduledCalls.id, callId))
                .run(),
            catch: () => new Error("Failed to update call status"),
          })

          return { saved: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 5: Delete the original MP4 from R2
    await step.run("delete-mp4-from-r2", async () => {
      console.log("[Transcribe] Deleting MP4 from R2:", fileUrl)
      
      try {
        const r2Client = getR2Client()
        const { bucket, key } = parseR2Url(fileUrl)
        
        const command = new DeleteObjectCommand({
          Bucket: bucket,
          Key: key,
        })
        
        await r2Client.send(command)
        console.log("[Transcribe] MP4 deleted successfully")
        return { deleted: true }
      } catch (error) {
        // Don't fail the whole job if deletion fails
        console.error("[Transcribe] Failed to delete MP4:", error)
        return { deleted: false, error: String(error) }
      }
    })

    // Step 6: Get program generation context and update client status
    const programData = await step.run("prepare-program-generation", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          // Get client
          const client = yield* Effect.tryPromise({
            try: () =>
              db.select().from(clients).where(eq(clients.id, callData.clientId)).get(),
            catch: () => null,
          })

          if (!client) {
            console.log("[Transcribe] Client not found, skipping program generation")
            return null
          }

          // Update client status
          yield* Effect.tryPromise({
            try: () =>
              db
                .update(clients)
                .set({ status: "program_generating" })
                .where(eq(clients.id, client.id))
                .run(),
            catch: () => new Error("Failed to update client status"),
          })

          // Get intake form
          const intakeForm = yield* Effect.tryPromise({
            try: () =>
              db.select().from(intakeForms).where(eq(intakeForms.clientId, client.id)).get(),
            catch: () => null,
          })

          // Get coach's templates
          const coachTemplates = yield* Effect.tryPromise({
            try: () =>
              db.select().from(templates).where(eq(templates.coachId, client.coachId)).all(),
            catch: () => [],
          })

          return {
            clientId: client.id,
            coachId: client.coachId,
            intakeFormId: intakeForm?.id ?? null,
            templateIds: coachTemplates.map(t => t.id),
            recordingId: callData.recordingId,
          }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 7: Trigger program generation
    if (programData && programData.intakeFormId) {
      await step.sendEvent("trigger-program-generation", {
        name: "program/generation.requested",
        data: {
          clientId: programData.clientId,
          coachId: programData.coachId,
          intakeFormId: programData.intakeFormId,
          callRecordingId: programData.recordingId,
          templateIds: programData.templateIds,
        },
      })
      console.log("[Transcribe] Triggered program generation for client:", programData.clientId)
    } else {
      console.log("[Transcribe] Skipping program generation - missing intake form or client data")
      
      // Still emit transcript completed event
      await step.sendEvent("transcript-completed", {
        name: "recording/transcription.completed",
        data: {
          scheduledCallId: callId,
          transcriptText: transcript,
        },
      })
    }

    return {
      success: true,
      callId,
      recordingId: callData.recordingId,
      transcriptLength: transcript.length,
      clientId: programData?.clientId ?? null,
      programGenerationTriggered: !!programData?.intakeFormId,
    }
  }
)
