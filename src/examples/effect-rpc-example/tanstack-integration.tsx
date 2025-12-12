/**
 * TANSTACK ROUTER INTEGRATION
 * 
 * This shows how Effect RPC integrates beautifully with TanStack Router.
 * 
 * Key insight: TanStack Router handles the ROUTING, Effect RPC handles
 * the DATA LAYER. Clean separation of concerns!
 */
import { useEffect, useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { Chunk, Effect, Stream } from "effect"
import { Todo } from "./request"
import { TodoClient, runTodoEffect } from "./client"

// =============================================================================
// Route Definition with Effect RPC Loader
// =============================================================================

/**
 * TanStack Route with Effect RPC loader
 * 
 * The loader uses Effect to fetch data, providing:
 * - Type-safe data fetching
 * - Automatic error handling
 * - Retry/timeout capabilities if needed
 */
export const Route = createFileRoute("/todos")({
  component: TodosPage,
  
  // Loader runs on the server OR client depending on your setup
  loader: async () => {
    return runTodoEffect(
      Effect.gen(function* () {
        const client = yield* TodoClient
        return yield* client.getAll()
      })
    )
  },
  
  // Type-safe error handling
  errorComponent: ({ error }) => (
    <div className="text-red-500">
      Failed to load todos: {error.message}
    </div>
  ),
})

// =============================================================================
// React Component with Effect RPC
// =============================================================================

function TodosPage() {
  // Get initial data from loader (type-safe!)
  const initialTodos = Route.useLoaderData()
  
  const [todos, setTodos] = useState<Todo[]>(initialTodos)
  const [newTitle, setNewTitle] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Real-time streaming updates (optional)
  useEffect(() => {
    const controller = new AbortController()
    
    // Subscribe to real-time todo updates
    const subscription = Effect.gen(function* () {
      const client = yield* TodoClient
      const stream = client.stream()
      
      // Process stream updates
      yield* Stream.runForEach(stream, (todo) =>
        Effect.sync(() => {
          setTodos((prev) => {
            const existing = prev.findIndex((t) => t.id === todo.id)
            if (existing >= 0) {
              const copy = [...prev]
              copy[existing] = todo
              return copy
            }
            return [...prev, todo]
          })
        })
      )
    }).pipe(
      Effect.provide(TodoClient.Default),
      Effect.runPromise
    )
    
    return () => controller.abort()
  }, [])

  // Create todo with Effect RPC
  const handleCreate = async () => {
    if (!newTitle.trim()) return
    
    setLoading(true)
    setError(null)
    
    try {
      await runTodoEffect(
        Effect.gen(function* () {
          const client = yield* TodoClient
          const newTodo = yield* client.create(newTitle)
          // Optimistic update
          setTodos((prev) => [...prev, newTodo])
          setNewTitle("")
        })
      )
    } catch (e) {
      // Effect RPC errors are typed!
      // You can match on error._tag to handle specific errors
      setError(e instanceof Error ? e.message : "Failed to create todo")
    } finally {
      setLoading(false)
    }
  }

  // Toggle completion
  const handleToggle = async (id: number) => {
    try {
      await runTodoEffect(
        Effect.gen(function* () {
          const client = yield* TodoClient
          const updated = yield* client.toggle(id)
          setTodos((prev) =>
            prev.map((t) => (t.id === id ? updated : t))
          )
        })
      )
    } catch (e) {
      setError("Failed to toggle todo")
    }
  }

  // Delete todo
  const handleDelete = async (id: number) => {
    try {
      await runTodoEffect(
        Effect.gen(function* () {
          const client = yield* TodoClient
          yield* client.delete(id)
          setTodos((prev) => prev.filter((t) => t.id !== id))
        })
      )
    } catch (e) {
      setError("Failed to delete todo")
    }
  }

  return (
    <div className="p-8 max-w-2xl mx-auto">
      <h1 className="text-3xl font-bold mb-8">
        Effect RPC + TanStack Router
      </h1>

      {error && (
        <div className="bg-red-100 text-red-700 p-4 rounded mb-4">
          {error}
        </div>
      )}

      {/* Create form */}
      <div className="flex gap-2 mb-6">
        <input
          type="text"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleCreate()}
          placeholder="New todo..."
          className="flex-1 px-4 py-2 border rounded"
          disabled={loading}
        />
        <button
          onClick={handleCreate}
          disabled={loading || !newTitle.trim()}
          className="px-4 py-2 bg-blue-500 text-white rounded disabled:opacity-50"
        >
          {loading ? "Adding..." : "Add"}
        </button>
      </div>

      {/* Todo list */}
      <ul className="space-y-2">
        {todos.map((todo) => (
          <li
            key={todo.id}
            className="flex items-center gap-3 p-3 bg-gray-50 rounded"
          >
            <input
              type="checkbox"
              checked={todo.completed}
              onChange={() => handleToggle(todo.id)}
              className="w-5 h-5"
            />
            <span className={todo.completed ? "line-through opacity-50" : ""}>
              {todo.title}
            </span>
            <button
              onClick={() => handleDelete(todo.id)}
              className="ml-auto text-red-500 hover:text-red-700"
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// =============================================================================
// Why This Approach is Better
// =============================================================================

/**
 * COMPARISON: createServerFn vs Effect RPC
 * 
 * ┌─────────────────────────┬──────────────────────────────────────────────┐
 * │ createServerFn          │ Effect RPC                                   │
 * ├─────────────────────────┼──────────────────────────────────────────────┤
 * │ Implicit boundary       │ Explicit schema contract                     │
 * │ Framework-dependent     │ Framework-agnostic                           │
 * │ Ad-hoc error handling   │ Typed errors with pattern matching           │
 * │ No built-in streaming   │ First-class streaming support                │
 * │ Manual validation       │ Schema validation built-in                   │
 * │ Limited middleware      │ Rich, typed middleware system                │
 * │ Tightly coupled         │ Clean separation of concerns                 │
 * └─────────────────────────┴──────────────────────────────────────────────┘
 * 
 * Effect RPC treats the network boundary as a REAL boundary, not magic.
 * This makes code more predictable, testable, and maintainable.
 */

