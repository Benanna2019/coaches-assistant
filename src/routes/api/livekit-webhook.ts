/**
 * LiveKit Webhook Handler
 * 
 * Receives events from LiveKit:
 * - room_started / room_finished
 * - participant_joined / participant_left  
 * - egress_started / egress_ended (recording)
 * - track_published / track_unpublished
 */
import { createFileRoute } from "@tanstack/react-router"
import { WebhookReceiver } from "livekit-server-sdk"
import { inngest } from "@/inngest/client"

// LiveKit webhook receiver for signature verification
const getWebhookReceiver = () => {
  const apiKey = process.env.LIVEKIT_API_KEY
  const apiSecret = process.env.LIVEKIT_API_SECRET
  
  if (!apiKey || !apiSecret) {
    throw new Error("LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set")
  }
  
  return new WebhookReceiver(apiKey, apiSecret)
}

// Handler for LiveKit webhooks
const handleWebhook = async (request: Request): Promise<Response> => {
  try {
    const body = await request.text()
    const authHeader = request.headers.get("Authorization")
    
    if (!authHeader) {
      return new Response("Missing Authorization header", { status: 401 })
    }

    // Verify the webhook signature
    const receiver = getWebhookReceiver()
    const event = await receiver.receive(body, authHeader)
    console.log('even type', event.event)
    
    console.log("[LiveKit Webhook] Event received:", event.event)
    console.log("[LiveKit Webhook] Room:", event.room?.name)

    switch (event.event) {
      case "room_started":
        console.log("[LiveKit Webhook] Room started:", event.room?.name)
        break

      case "room_finished":
        console.log("[LiveKit Webhook] Room finished:", event.room?.name)
        // Trigger call completion flow
        if (event.room?.name) {
          await inngest.send({
            name: "client/call.completed",
            data: {
              // Extract call ID from room name (format: call-{callId})
              clientId: "", // Will be filled by the handler
              coachId: "", // Will be filled by the handler
              scheduledCallId: event.room.name.replace("call-", ""),
            },
          })
        }
        break

      case "egress_started":
        console.log("[LiveKit Webhook] Recording started:", event.egressInfo?.egressId)
        break

      case "egress_ended":
        console.log("[LiveKit Webhook] Recording ended:", event.egressInfo?.egressId)
        
        // For egress events, room name is in egressInfo.roomName, not event.room
        const egressRoomName = event.egressInfo?.roomName
        console.log("[LiveKit Webhook] Egress room name:", egressRoomName)
        
        // Get file info - check both file and fileResults
        const egressResult = event.egressInfo?.result
        let fileUrl = ""
        let fileDuration = 0
        
        if (egressResult?.case === "file" && egressResult.value) {
          fileUrl = egressResult.value.location ?? ""
          fileDuration = egressResult.value.duration ? Number(egressResult.value.duration) : 0
        } else if (event.egressInfo?.fileResults && event.egressInfo.fileResults.length > 0) {
          // Alternative location for file results
          const firstFile = event.egressInfo.fileResults[0]
          fileUrl = firstFile.location ?? ""
          fileDuration = firstFile.duration ? Number(firstFile.duration) : 0
        }
        
        console.log("[LiveKit Webhook] File URL:", fileUrl)
        console.log("[LiveKit Webhook] Duration:", fileDuration)
        
        if (fileUrl && egressRoomName) {
          console.log("[LiveKit Webhook] Triggering transcription for:", egressRoomName)
          await inngest.send({
            name: "recording/completed",
            data: {
              roomName: egressRoomName,
              egressId: event.egressInfo?.egressId ?? "",
              fileUrl,
              duration: fileDuration,
            },
          })
        } else {
          console.log("[LiveKit Webhook] Missing data - fileUrl:", !!fileUrl, "roomName:", !!egressRoomName)
          console.log("[LiveKit Webhook] Full egressInfo:", JSON.stringify(event.egressInfo, null, 2))
        }
        break

      case "participant_joined":
        console.log("[LiveKit Webhook] Participant joined:", event.participant?.identity)
        break

      case "participant_left":
        console.log("[LiveKit Webhook] Participant left:", event.participant?.identity)
        break

      default:
        console.log("[LiveKit Webhook] Unhandled event:", event.event)
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })
  } catch (error) {
    console.error("[LiveKit Webhook] Error:", error)
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : "Unknown error" }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    )
  }
}

export const Route = createFileRoute("/api/livekit-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => await handleWebhook(request),
    },
  },
  // Prevent SSR issues - API routes shouldn't render
  component: () => null,
})
