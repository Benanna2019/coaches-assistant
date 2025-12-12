/**
 * LiveKit Service
 * 
 * Creates rooms and generates access tokens for video calls
 */
import { Effect, Layer, Context, Data } from "effect"
import { 
  AccessToken, 
  RoomServiceClient, 
  EgressClient,
  EncodedFileOutput,
  EncodedFileType,
} from "livekit-server-sdk"

// =============================================================================
// Error Types
// =============================================================================

export class LiveKitError extends Data.TaggedError("LiveKitError")<{
  message: string
  code: "ROOM_CREATE_FAILED" | "TOKEN_GENERATE_FAILED" | "API_ERROR" | "MISSING_CREDENTIALS"
}> {}

// =============================================================================
// Types
// =============================================================================

export interface LiveKitRoom {
  sid: string
  name: string
  emptyTimeout: number
  maxParticipants: number
  creationTime: bigint
  turnPassword: string
  metadata: string
  numParticipants: number
  numPublishers: number
  activeRecording: boolean
}

export interface LiveKitToken {
  token: string
  roomName: string
  identity: string
}

export interface LiveKitEgress {
  egressId: string
  roomName: string
  status: string
}

export interface LiveKitRecordingInfo {
  egressId: string
  roomName: string
  fileUrl?: string | undefined
  duration?: number | undefined
}

// =============================================================================
// Service Interface
// =============================================================================

export interface LiveKitService {
  /**
   * Create a new LiveKit room
   */
  createRoom(name: string): Effect.Effect<LiveKitRoom, LiveKitError>

  /**
   * Generate an access token for a participant
   */
  generateToken(params: {
    roomName: string
    participantIdentity: string
    participantName: string
    isHost?: boolean
  }): Effect.Effect<LiveKitToken, LiveKitError>

  /**
   * Delete a room
   */
  deleteRoom(roomName: string): Effect.Effect<void, LiveKitError>

  /**
   * List participants in a room
   */
  listParticipants(roomName: string): Effect.Effect<unknown[], LiveKitError>

  /**
   * Start recording a room
   * Returns the egress ID for tracking
   */
  startRecording(params: {
    roomName: string
    outputPath?: string // S3 path or local path
  }): Effect.Effect<LiveKitEgress, LiveKitError>

  /**
   * Stop a recording
   */
  stopRecording(egressId: string): Effect.Effect<void, LiveKitError>

  /**
   * Get recording status
   */
  getRecordingStatus(egressId: string): Effect.Effect<LiveKitRecordingInfo, LiveKitError>
}

// =============================================================================
// Service Tag
// =============================================================================

export const LiveKitService = Context.GenericTag<LiveKitService>("LiveKitService")

// =============================================================================
// Implementation
// =============================================================================

const makeLiveKitService = (): LiveKitService => {
  const getCredentials = () => {
    const apiKey = process.env.LIVEKIT_API_KEY
    const apiSecret = process.env.LIVEKIT_API_SECRET
    const wsUrl = process.env.LIVEKIT_URL // e.g., wss://your-app.livekit.cloud

    console.log("[LiveKitService] Checking credentials...")
    console.log("[LiveKitService] API Key:", apiKey ? `${apiKey.slice(0, 8)}...` : "NOT SET")
    console.log("[LiveKitService] API Secret:", apiSecret ? "SET (hidden)" : "NOT SET")
    console.log("[LiveKitService] WS URL:", wsUrl ?? "NOT SET")

    if (!apiKey || !apiSecret || !wsUrl) {
      console.error("[LiveKitService] Missing credentials!")
      return Effect.fail(new LiveKitError({
        message: "Missing LiveKit credentials. Set LIVEKIT_API_KEY, LIVEKIT_API_SECRET, and LIVEKIT_URL",
        code: "MISSING_CREDENTIALS"
      }))
    }

    return Effect.succeed({ apiKey, apiSecret, wsUrl })
  }

  const getRoomServiceClient = (wsUrl: string, apiKey: string, apiSecret: string) => {
    // Convert wss:// to https:// for the REST API
    const httpUrl = wsUrl.replace("wss://", "https://").replace("ws://", "http://")
    return new RoomServiceClient(httpUrl, apiKey, apiSecret)
  }

  return {
    createRoom: (name) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const roomService = getRoomServiceClient(wsUrl, apiKey, apiSecret)

        const room = yield* Effect.tryPromise({
          try: async () => {
            const room = await roomService.createRoom({
              name,
              emptyTimeout: 60 * 10, // 10 minutes
              maxParticipants: 10,
            })
            return room as LiveKitRoom
          },
          catch: (error) =>
            new LiveKitError({
              message: `Failed to create room: ${error instanceof Error ? error.message : String(error)}`,
              code: "ROOM_CREATE_FAILED",
            }),
        })

        return room
      }),

    generateToken: ({ roomName, participantIdentity, participantName, isHost = false }) =>
      Effect.gen(function* () {
        console.log("[LiveKitService.generateToken] Starting...")
        console.log("[LiveKitService.generateToken] Room:", roomName)
        console.log("[LiveKitService.generateToken] Identity:", participantIdentity)
        console.log("[LiveKitService.generateToken] Name:", participantName)
        console.log("[LiveKitService.generateToken] isHost:", isHost)

        const { apiKey, apiSecret } = yield* getCredentials()
        console.log("[LiveKitService.generateToken] Got credentials")

        const token = yield* Effect.tryPromise({
          try: async () => {
            console.log("[LiveKitService.generateToken] Creating AccessToken...")
            const at = new AccessToken(apiKey, apiSecret, {
              identity: participantIdentity,
              name: participantName,
              // Token expires in 24 hours
              ttl: "24h",
            })

            // Grant permissions based on role
            at.addGrant({
              roomJoin: true,
              room: roomName,
              canPublish: true,
              canSubscribe: true,
              canPublishData: true,
              // Host can manage the room
              roomAdmin: isHost,
              roomRecord: isHost,
            })

            console.log("[LiveKitService.generateToken] Generating JWT...")
            const jwt = await at.toJwt()
            console.log("[LiveKitService.generateToken] JWT generated, length:", jwt.length)
            return jwt
          },
          catch: (error) => {
            console.error("[LiveKitService.generateToken] Error:", error)
            return new LiveKitError({
              message: `Failed to generate token: ${error instanceof Error ? error.message : String(error)}`,
              code: "TOKEN_GENERATE_FAILED",
            })
          },
        })

        console.log("[LiveKitService.generateToken] Success!")
        return {
          token,
          roomName,
          identity: participantIdentity,
        }
      }),

    deleteRoom: (roomName) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const roomService = getRoomServiceClient(wsUrl, apiKey, apiSecret)

        yield* Effect.tryPromise({
          try: () => roomService.deleteRoom(roomName),
          catch: (error) =>
            new LiveKitError({
              message: `Failed to delete room: ${error instanceof Error ? error.message : String(error)}`,
              code: "API_ERROR",
            }),
        })
      }),

    listParticipants: (roomName) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const roomService = getRoomServiceClient(wsUrl, apiKey, apiSecret)

        const participants = yield* Effect.tryPromise({
          try: () => roomService.listParticipants(roomName),
          catch: (error) =>
            new LiveKitError({
              message: `Failed to list participants: ${error instanceof Error ? error.message : String(error)}`,
              code: "API_ERROR",
            }),
        })

        return participants as unknown[]
      }),

    startRecording: ({ roomName, outputPath }) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const httpUrl = wsUrl.replace("wss://", "https://").replace("ws://", "http://")
        const egressClient = new EgressClient(httpUrl, apiKey, apiSecret)

        console.log("[LiveKitService.startRecording] Starting recording for room:", roomName)

        // LiveKit Cloud requires cloud storage (S3/R2/GCS)
        // Check for S3-compatible storage (works with AWS S3, Cloudflare R2, etc.)
        const s3Bucket = process.env.LIVEKIT_S3_BUCKET
        const s3Region = process.env.LIVEKIT_S3_REGION ?? "auto"
        const s3AccessKey = process.env.LIVEKIT_S3_ACCESS_KEY
        const s3Secret = process.env.LIVEKIT_S3_SECRET
        const s3Endpoint = process.env.LIVEKIT_S3_ENDPOINT // For R2: https://<account_id>.r2.cloudflarestorage.com

        console.log("[LiveKitService.startRecording] S3 config:", {
          bucket: s3Bucket,
          region: s3Region,
          accessKeyLength: s3AccessKey?.length,
          accessKeyPrefix: s3AccessKey?.substring(0, 4),
          secretLength: s3Secret?.length,
          endpoint: s3Endpoint,
        })

        if (!s3Bucket || !s3AccessKey || !s3Secret) {
          return yield* Effect.fail(
            new LiveKitError({
              message: "Recording requires S3/R2 storage. Set LIVEKIT_S3_BUCKET, LIVEKIT_S3_ACCESS_KEY, and LIVEKIT_S3_SECRET environment variables.",
              code: "MISSING_CREDENTIALS",
            })
          )
        }

        // Build S3 config
        const s3Config: {
          bucket: string
          region: string
          accessKey: string
          secret: string
          endpoint?: string
          forcePathStyle?: boolean
        } = {
          bucket: s3Bucket,
          region: s3Region,
          accessKey: s3AccessKey,
          secret: s3Secret,
        }

        // For Cloudflare R2, need endpoint and path-style URLs
        if (s3Endpoint) {
          s3Config.endpoint = s3Endpoint
          s3Config.forcePathStyle = true
        }

        const fileOutput = new EncodedFileOutput({
          fileType: EncodedFileType.MP4,
          filepath: outputPath ?? `recordings/{room_name}-{time}.mp4`,
          output: {
            case: "s3",
            value: s3Config,
          },
        })

        const egress = yield* Effect.tryPromise({
          try: async () => {
            const info = await egressClient.startRoomCompositeEgress(
              roomName,
              { file: fileOutput },
              {
                layout: "speaker", // Focus on active speaker
                audioOnly: false,
                videoOnly: false,
              }
            )
            return info
          },
          catch: (error) =>
            new LiveKitError({
              message: `Failed to start recording: ${error instanceof Error ? error.message : String(error)}`,
              code: "API_ERROR",
            }),
        })

        console.log("[LiveKitService.startRecording] Recording started, egress ID:", egress.egressId)

        return {
          egressId: egress.egressId,
          roomName,
          status: "active",
        }
      }),

    stopRecording: (egressId) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const httpUrl = wsUrl.replace("wss://", "https://").replace("ws://", "http://")
        const egressClient = new EgressClient(httpUrl, apiKey, apiSecret)

        console.log("[LiveKitService.stopRecording] Stopping recording:", egressId)

        yield* Effect.tryPromise({
          try: () => egressClient.stopEgress(egressId),
          catch: (error) =>
            new LiveKitError({
              message: `Failed to stop recording: ${error instanceof Error ? error.message : String(error)}`,
              code: "API_ERROR",
            }),
        })

        console.log("[LiveKitService.stopRecording] Recording stopped")
      }),

    getRecordingStatus: (egressId) =>
      Effect.gen(function* () {
        const { apiKey, apiSecret, wsUrl } = yield* getCredentials()
        const httpUrl = wsUrl.replace("wss://", "https://").replace("ws://", "http://")
        const egressClient = new EgressClient(httpUrl, apiKey, apiSecret)

        // List all egress to find ours (LiveKit doesn't have a get-by-id endpoint)
        const egressList = yield* Effect.tryPromise({
          try: () => egressClient.listEgress({}),
          catch: (error) =>
            new LiveKitError({
              message: `Failed to get recording status: ${error instanceof Error ? error.message : String(error)}`,
              code: "API_ERROR",
            }),
        })

        const egress = egressList.find((e) => e.egressId === egressId)
        
        if (!egress) {
          return yield* Effect.fail(
            new LiveKitError({
              message: `Egress not found: ${egressId}`,
              code: "API_ERROR",
            })
          )
        }

        // Get the file info if available
        const fileResult = egress.result?.case === "file" ? egress.result.value : null

        return {
          egressId: egress.egressId,
          roomName: egress.roomName,
          fileUrl: fileResult?.location,
          duration: fileResult?.duration ? Number(fileResult.duration) : undefined,
        }
      }),
  }
}

// =============================================================================
// Layer
// =============================================================================

export const LiveKitServiceLive = Layer.succeed(LiveKitService, makeLiveKitService())

