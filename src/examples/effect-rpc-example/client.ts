/**
 * CLIENT-SIDE RPC SETUP
 * 
 * This shows how to create a type-safe client that communicates
 * with the RPC server. The client automatically knows all the types
 * from the shared request.ts schema.
 */
import { FetchHttpClient } from "@effect/platform"
import { RpcClient, RpcSerialization } from "@effect/rpc"
import { Chunk, Effect, Layer, Stream } from "effect"
import { TodoRpcs, UserRpcs } from "./request.js"

// =============================================================================
// Protocol Configuration
// =============================================================================

/**
 * HTTP Protocol Layer
 * 
 * Configures how the client communicates with the server.
 * Uses NDJSON (newline-delimited JSON) for streaming support.
 */
export const RpcProtocolLive = RpcClient.layerProtocolHttp({
  url: "/rpc", // Your RPC endpoint
}).pipe(
  Layer.provide([
    FetchHttpClient.layer,
    RpcSerialization.layerNdjson,
  ])
)

// =============================================================================
// Type-Safe Client Service
// =============================================================================

/**
 * TodoClient - A service that wraps the RPC client
 * 
 * This can be used throughout your app to call server functions
 * with full type safety.
 */
export class TodoClient extends Effect.Service<TodoClient>()("TodoClient", {
  scoped: Effect.gen(function* () {
    const client = yield* RpcClient.make(TodoRpcs)

    return {
      /**
       * Get all todos (non-streaming, collects all results)
       */
      getAll: () =>
        Stream.runCollect(client.TodoList({})).pipe(
          Effect.map(Chunk.toArray)
        ),

      /**
       * Stream todos in real-time
       */
      stream: () => client.TodoList({}),

      /**
       * Get a single todo by ID
       */
      getById: (id: number) => client.TodoById({ id }),

      /**
       * Create a new todo
       */
      create: (title: string) => client.TodoCreate({ title }),

      /**
       * Toggle todo completion
       */
      toggle: (id: number) => client.TodoToggle({ id }),

      /**
       * Delete a todo
       */
      delete: (id: number) => client.TodoDelete({ id }),
    }
  }),
  dependencies: [RpcProtocolLive],
}) {}

// =============================================================================
// Helper Functions for React
// =============================================================================

/**
 * Run an Effect and return a Promise
 * Use this in React components or event handlers
 */
export const runTodoEffect = <A, E>(
  effect: Effect.Effect<A, E, TodoClient>
): Promise<A> =>
  effect.pipe(
    Effect.provide(TodoClient.Default),
    Effect.runPromise
  )

/**
 * Example usage in a React component:
 * 
 * ```tsx
 * const [todos, setTodos] = useState<Todo[]>([])
 * 
 * useEffect(() => {
 *   runTodoEffect(
 *     Effect.gen(function* () {
 *       const client = yield* TodoClient
 *       return yield* client.getAll()
 *     })
 *   ).then(setTodos)
 * }, [])
 * 
 * const handleCreate = async (title: string) => {
 *   await runTodoEffect(
 *     Effect.gen(function* () {
 *       const client = yield* TodoClient
 *       yield* client.create(title)
 *     })
 *   )
 *   // Refresh list...
 * }
 * ```
 */

