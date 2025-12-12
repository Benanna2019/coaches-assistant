/**
 * Services - Main exports and combined layer
 */
import { Layer } from "effect"
import { Database, DatabaseLive, DatabaseLocalLive } from "./db/client"
import { AuthService, AuthServiceLive } from "./auth/auth"

// Re-export everything
export * from "./db/schema"
export * from "./db/client"
export * from "./auth/auth"
export * from "./email/resend"

// =============================================================================
// Combined Layers
// =============================================================================

/**
 * All services for local development
 */
export const AppLayerLocal = Layer.mergeAll(
  DatabaseLocalLive,
  AuthServiceLive.pipe(Layer.provide(DatabaseLocalLive))
)

/**
 * All services for production
 */
export const AppLayerLive = Layer.mergeAll(
  DatabaseLive,
  AuthServiceLive.pipe(Layer.provide(DatabaseLive))
)

/**
 * Get the appropriate layer based on environment
 */
export const AppLayer =
  process.env.NODE_ENV === "production" ? AppLayerLive : AppLayerLocal

