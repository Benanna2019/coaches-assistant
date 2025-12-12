/**
 * SERVER SETUP
 * 
 * This shows how to expose the RPC handlers as an HTTP endpoint.
 * 
 * With TanStack Start, you would typically:
 * 1. Create a route that handles POST /rpc
 * 2. Forward requests to the RPC server
 * 
 * Or run this as a separate service.
 */
import { HttpRouter, HttpServer } from "@effect/platform"
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { RpcSerialization, RpcServer } from "@effect/rpc"
import { Layer } from "effect"
import { TodosLive } from "./handlers.js"
import { TodoRpcs } from "./request.js"

// =============================================================================
// RPC Server Configuration
// =============================================================================

/**
 * RPC Layer - Combines handlers with the RPC server
 */
const RpcLayer = RpcServer.layer(TodoRpcs).pipe(
  Layer.provide(TodosLive)
)

/**
 * HTTP Protocol - Exposes RPC over HTTP at /rpc
 * Uses NDJSON for streaming support
 */
const HttpProtocol = RpcServer.layerProtocolHttp({
  path: "/rpc",
}).pipe(
  Layer.provide(RpcSerialization.layerNdjson)
)

// =============================================================================
// Server Entry Point
// =============================================================================

/**
 * Main server layer combining everything
 */
const Main = HttpRouter.Default.serve().pipe(
  Layer.provide(RpcLayer),
  Layer.provide(HttpProtocol),
  Layer.provide(NodeHttpServer.layer({ port: 3001 }))
)

// Start the server
// NodeRuntime.runMain(Layer.launch(Main))

/**
 * For TanStack Start integration, you'd instead create a route handler:
 * 
 * ```ts
 * // src/routes/api.rpc.ts
 * import { createFileRoute } from '@tanstack/react-router'
 * import { RpcServer, RpcSerialization } from '@effect/rpc'
 * import { Effect, Layer } from 'effect'
 * import { TodosLive } from './effect-rpc-example/handlers'
 * import { TodoRpcs } from './effect-rpc-example/request'
 * 
 * // Create RPC handler
 * const rpcHandler = RpcServer.toHandler(TodoRpcs).pipe(
 *   Effect.provide(TodosLive),
 *   Effect.provide(RpcSerialization.layerNdjson)
 * )
 * 
 * export const Route = createFileRoute('/api/rpc')({
 *   server: {
 *     handlers: {
 *       POST: async ({ request }) => {
 *         const body = await request.text()
 *         const response = await Effect.runPromise(rpcHandler(body))
 *         return new Response(response, {
 *           headers: { 'Content-Type': 'application/ndjson' }
 *         })
 *       }
 *     }
 *   }
 * })
 * ```
 */

// =============================================================================
// Alternative: Standalone Server with Express/Fastify/etc
// =============================================================================

/**
 * If you prefer a separate backend service:
 * 
 * ```ts
 * import express from 'express'
 * import { Effect } from 'effect'
 * import { RpcServer, RpcSerialization } from '@effect/rpc'
 * 
 * const app = express()
 * 
 * // Parse raw body for NDJSON
 * app.use('/rpc', express.text({ type: 'application/ndjson' }))
 * 
 * // RPC endpoint
 * app.post('/rpc', async (req, res) => {
 *   const handler = RpcServer.toHandler(TodoRpcs).pipe(
 *     Effect.provide(TodosLive),
 *     Effect.provide(RpcSerialization.layerNdjson)
 *   )
 *   
 *   const response = await Effect.runPromise(handler(req.body))
 *   res.type('application/ndjson').send(response)
 * })
 * 
 * app.listen(3001)
 * ```
 * 
 * Benefits of separate service:
 * - Independent scaling
 * - Different deployment strategies
 * - Clear microservice boundary
 * - Can be written in any language that speaks the protocol
 */

export { Main, RpcLayer, HttpProtocol }

