/**
 * Inngest Function: Create LiveKit Room
 * 
 * Creates a LiveKit room for a scheduled call
 * Called when a call is scheduled
 */
import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { inngest } from "../client"
import { LiveKitService, LiveKitServiceLive } from "@/services/livekit/client"
import { Database, AppLayer, scheduledCalls } from "@/services"

export const createLiveKitRoom = inngest.createFunction(
  {
    id: "create-livekit-room",
    name: "Create LiveKit Video Room",
    retries: 3,
  },
  { event: "client/call.scheduled" },
  async ({ event, step }) => {
    const { scheduledCallId } = event.data

    // Generate a unique room name
    const roomName = `call-${scheduledCallId}`

    // Create the LiveKit room
    const room = await step.run("create-livekit-room", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const livekitService = yield* LiveKitService
          return yield* livekitService.createRoom(roomName)
        }).pipe(Effect.provide(LiveKitServiceLive))
      )
    })

    // Update the scheduled call with the room name
    // Note: Using hmsRoomId field for now, could rename in schema later
    await step.run("update-call-with-room", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          yield* Effect.tryPromise({
            try: () =>
              db
                .update(scheduledCalls)
                .set({
                  hmsRoomId: roomName,
                  hmsRoomUrl: `livekit://${roomName}`, // Placeholder URL format
                })
                .where(eq(scheduledCalls.id, scheduledCallId))
                .run(),
            catch: () => new Error("Failed to update call with LiveKit room"),
          })

          return { updated: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    return {
      success: true,
      roomName: room.name,
      roomSid: room.sid,
      scheduledCallId,
    }
  }
)

