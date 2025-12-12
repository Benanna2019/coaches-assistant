/**
 * Video Call Page
 * 
 * Uses LiveKit for video conferencing
 */
import { createFileRoute, redirect } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { useState } from "react"
import { 
  Database, 
  AppLayer, 
  scheduledCalls, 
  clients, 
  coaches, 
  users 
} from "@/services"
import { LiveKitService, LiveKitServiceLive } from "@/services/livekit/client"
import { getCurrentUserWithCoach } from "@/lib/session"
import "@livekit/components-styles"
import {
  LiveKitRoom,
  VideoConference,
  RoomAudioRenderer,
} from "@livekit/components-react"

// =============================================================================
// Types
// =============================================================================

interface CallData {
  call: {
    id: string
    scheduledAt: Date
    status: string
    livekitRoomName: string | null
  }
  client: {
    id: string
    name: string | null
    email: string
  }
  coach: {
    id: string
    businessName: string | null
  }
  token: string | null
  livekitUrl: string | null
  isCoach: boolean
  currentUserId: string | null
  userName: string
}

// =============================================================================
// Server Functions
// =============================================================================

const getCallData = createServerFn({ method: "GET" })
  .inputValidator((callId: string) => callId)
  .handler(async ({ data: callId }): Promise<CallData | { error: string }> => {
    // Get current user from session
    const userWithCoach = await getCurrentUserWithCoach()
    const currentUserId = userWithCoach._tag === "Some" ? userWithCoach.value.user.id : null

    return Effect.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database

        // Get the scheduled call
        const call = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(scheduledCalls)
              .where(eq(scheduledCalls.id, callId))
              .get(),
          catch: () => new Error("Failed to get call"),
        })

        if (!call) {
          return { error: "Call not found" }
        }

        // Get client
        const client = yield* Effect.tryPromise({
          try: () =>
            db.select().from(clients).where(eq(clients.id, call.clientId)).get(),
          catch: () => new Error("Failed to get client"),
        })

        // Get coach
        const coach = yield* Effect.tryPromise({
          try: () =>
            db.select().from(coaches).where(eq(coaches.id, call.coachId)).get(),
          catch: () => new Error("Failed to get coach"),
        })

        // Check if current user is the coach
        const isCoach = coach?.userId === currentUserId

        // Get current user info for the call
        let userName = client?.name ?? "Guest"
        let participantId = client?.id ?? "guest"

        if (isCoach && currentUserId) {
          const coachUser = yield* Effect.tryPromise({
            try: () =>
              db.select().from(users).where(eq(users.id, currentUserId)).get(),
            catch: () => new Error("Failed to get coach user"),
          })
          userName = coachUser?.name ?? coach?.businessName ?? "Coach"
          participantId = currentUserId
        }

        // Generate token if we have a room
        let token: string | null = null
        const livekitUrl = process.env.LIVEKIT_URL ?? null
        
        console.log("[LiveKit] LIVEKIT_URL:", livekitUrl)
        console.log("[LiveKit] LIVEKIT_API_KEY exists:", !!process.env.LIVEKIT_API_KEY)
        console.log("[LiveKit] LIVEKIT_API_SECRET exists:", !!process.env.LIVEKIT_API_SECRET)
        
        // Use hmsRoomId field for livekit room name (we'll update schema name later)
        let roomName = call.hmsRoomId
        console.log("[LiveKit] Room name from DB:", roomName)
        
        // Check if room needs to be created (null or old 100ms format)
        // LiveKit rooms we create start with "call-"
        const needsNewRoom = !roomName || !roomName.startsWith("call-")
        
        if (needsNewRoom) {
          console.log("[LiveKit] Creating new LiveKit room for call:", callId)
          const livekitService = yield* LiveKitService
          
          const newRoomName = `call-${callId}`
          const roomResult = yield* livekitService.createRoom(newRoomName).pipe(
            Effect.tapError((err) => Effect.sync(() => {
              console.error("[LiveKit] Room creation error:", err)
            })),
            Effect.catchAll(() => Effect.succeed(null))
          )
          
          if (roomResult) {
            console.log("[LiveKit] Room created:", roomResult.name)
            roomName = roomResult.name
            
            // Update the DB with the new room name
            yield* Effect.tryPromise({
              try: () =>
                db
                  .update(scheduledCalls)
                  .set({
                    hmsRoomId: roomName,
                    hmsRoomUrl: `livekit://${roomName}`,
                  })
                  .where(eq(scheduledCalls.id, callId))
                  .run(),
              catch: () => new Error("Failed to update call with room"),
            })
          }
        }
        
        if (roomName && roomName.startsWith("call-")) {
          const livekitService = yield* LiveKitService
          
          const tokenResult = yield* livekitService.generateToken({
            roomName,
            participantIdentity: participantId,
            participantName: userName,
            isHost: isCoach,
          }).pipe(
            Effect.tapError((err) => Effect.sync(() => {
              console.error("[LiveKit] Token generation error:", err)
            })),
            Effect.catchAll(() => Effect.succeed(null))
          )

          console.log("[LiveKit] Token result:", tokenResult ? "Token generated" : "No token")
          
          token = tokenResult?.token ?? null
        } else {
          console.log("[LiveKit] No valid LiveKit room name")
        }

        return {
          call: {
            id: call.id,
            scheduledAt: call.scheduledAt,
            status: call.status,
            livekitRoomName: roomName,
          },
          client: {
            id: client?.id ?? "",
            name: client?.name ?? null,
            email: client?.email ?? "",
          },
          coach: {
            id: coach?.id ?? "",
            businessName: coach?.businessName ?? null,
          },
          token,
          livekitUrl,
          isCoach,
          currentUserId,
          userName,
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.provide(LiveKitServiceLive)
      )
    )
  })

// =============================================================================
// Recording Server Functions
// =============================================================================

const startRecording = createServerFn({ method: "POST" })
  .inputValidator((roomName: string) => roomName)
  .handler(async ({ data: roomName }) => {
    return Effect.runPromise(
      Effect.gen(function* () {
        const livekitService = yield* LiveKitService
        const result = yield* livekitService.startRecording({ roomName })
        return { success: true, egressId: result.egressId }
      }).pipe(
        Effect.provide(LiveKitServiceLive),
        Effect.catchAll((err) => 
          Effect.succeed({ success: false, error: err instanceof Error ? err.message : String(err) })
        )
      )
    )
  })

const stopRecording = createServerFn({ method: "POST" })
  .inputValidator((egressId: string) => egressId)
  .handler(async ({ data: egressId }) => {
    return Effect.runPromise(
      Effect.gen(function* () {
        const livekitService = yield* LiveKitService
        yield* livekitService.stopRecording(egressId)
        return { success: true }
      }).pipe(
        Effect.provide(LiveKitServiceLive),
        Effect.catchAll((err) => 
          Effect.succeed({ success: false, error: err instanceof Error ? err.message : String(err) })
        )
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/call/$callId")({
  validateSearch: (search: Record<string, unknown>) => ({
    start: search.start === "true" || search.start === true,
  }),
  loader: async ({ params }) => {
    const data = await getCallData({ data: params.callId })
    
    if ("error" in data) {
      throw redirect({ to: "/" })
    }
    
    return data
  },
  component: CallPage,
})

// =============================================================================
// Component
// =============================================================================

function CallPage() {
  const data = Route.useLoaderData()
  console.log('data', data)
  const { start } = Route.useSearch()
  const [startNow, setStartNow] = useState(start)
  const [isRecording, setIsRecording] = useState(false)
  const [egressId, setEgressId] = useState<string | null>(null)
  const [recordingError, setRecordingError] = useState<string | null>(null)

  const handleStartRecording = async () => {
    if (!data.call.livekitRoomName) return
    
    setRecordingError(null)
    const result = await startRecording({ data: data.call.livekitRoomName })
    
    if (result.success && 'egressId' in result) {
      setIsRecording(true)
      setEgressId(result.egressId)
    } else if ('error' in result) {
      setRecordingError(result.error)
    }
  }

  const handleStopRecording = async () => {
    if (!egressId) return
    
    setRecordingError(null)
    const result = await stopRecording({ data: egressId })
    
    if (result.success) {
      setIsRecording(false)
      setEgressId(null)
    } else if ('error' in result) {
      setRecordingError(result.error)
    }
  }

  // Format date
  const scheduledDate = new Date(data.call.scheduledAt)
  const formattedDate = scheduledDate.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  })
  const formattedTime = scheduledDate.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  })

  // Check if call is ready
  const now = new Date()
  const withinTimeWindow = now >= new Date(scheduledDate.getTime() - 10 * 60 * 1000) // Can join 10 min early
  const canJoin = data.call.status === "scheduled" && (withinTimeWindow || startNow)

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4 shrink-0">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">
              {data.isCoach ? `Call with ${data.client.name ?? "Client"}` : `Call with ${data.coach.businessName ?? "Your Coach"}`}
            </h1>
            <p className="text-zinc-400 text-sm mt-1">
              {formattedDate} at {formattedTime}
            </p>
          </div>
          
          <div className="flex items-center gap-3">
            {/* Recording Controls - Only for Host */}
            {data.isCoach && canJoin && data.token && (
              <div className="flex items-center gap-2">
                {recordingError && (
                  <span className="text-red-400 text-sm">{recordingError}</span>
                )}
                {isRecording ? (
                  <button
                    onClick={handleStopRecording}
                    className="flex items-center gap-2 bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    <span className="w-2 h-2 bg-white rounded-full animate-pulse" />
                    Stop Recording
                  </button>
                ) : (
                  <button
                    onClick={handleStartRecording}
                    className="flex items-center gap-2 bg-zinc-700 hover:bg-zinc-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition-colors"
                  >
                    <svg className="w-4 h-4 text-red-400" fill="currentColor" viewBox="0 0 24 24">
                      <circle cx="12" cy="12" r="8" />
                    </svg>
                    Record
                  </button>
                )}
              </div>
            )}
            
            {data.isCoach && (
              <span className="bg-emerald-500/20 text-emerald-400 text-sm px-3 py-1 rounded-full">
                Host
              </span>
            )}
            <span className={`text-sm px-3 py-1 rounded-full ${
              data.call.status === "scheduled" ? "bg-blue-500/20 text-blue-400" :
              data.call.status === "in_progress" ? "bg-green-500/20 text-green-400" :
              data.call.status === "completed" ? "bg-zinc-500/20 text-zinc-400" :
              "bg-red-500/20 text-red-400"
            }`}>
              {data.call.status === "scheduled" ? "Scheduled" :
               data.call.status === "in_progress" ? "In Progress" :
               data.call.status === "completed" ? "Completed" :
               data.call.status}
            </span>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 flex flex-col">
        {!data.token || !data.livekitUrl ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-6">
                <svg className="w-8 h-8 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold mb-2">Room Not Ready</h2>
              <p className="text-zinc-400 max-w-md mx-auto">
                The video call room is being set up. Please refresh the page in a moment.
              </p>
            </div>
          </div>
        ) : !canJoin ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="text-center">
              <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-6">
                <svg className="w-8 h-8 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <h2 className="text-xl font-semibold mb-2">Call Starts Soon</h2>
              <p className="text-zinc-400 max-w-md mx-auto mb-4">
                {formattedDate} at {formattedTime}
              </p>
              <p className="text-zinc-500 text-sm mb-6">
                You can join up to 10 minutes before the scheduled time.
              </p>
              
              {/* Start Now option for coaches */}
              {data.isCoach && (
                <button
                  onClick={() => setStartNow(true)}
                  className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-3 rounded-lg font-medium transition-colors"
                >
                  Start Call Now
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1" data-lk-theme="default">
            <LiveKitRoom
              video={true}
              audio={true}
              token={data.token}
              serverUrl={data.livekitUrl}
              connectOptions={{ autoSubscribe: true }}
              className="h-full"
              onDisconnected={() => {
                console.log("Disconnected from room")
                // Could trigger call completion here
              }}
            >
              <VideoConference />
              <RoomAudioRenderer />
            </LiveKitRoom>
          </div>
        )}
      </main>
    </div>
  )
}
