/**
 * SERVER-SIDE RPC HANDLERS
 * 
 * This is where the business logic lives.
 * Each handler implements an RPC defined in request.ts.
 * 
 * Notice: The types are automatically inferred from the schema!
 */
import type { Rpc } from "@effect/rpc"
import { DateTime, Effect, Layer, Ref, Stream } from "effect"
import { NotFoundError, Todo, TodoRpcs, ValidationError } from "./request.js"

// =============================================================================
// In-Memory Database (for demo purposes)
// =============================================================================

class TodoRepository extends Effect.Service<TodoRepository>()("TodoRepository", {
  effect: Effect.gen(function* () {
    // In-memory store
    const todosRef = yield* Ref.make<Todo[]>([
      new Todo({
        id: 1,
        title: "Learn Effect",
        completed: false,
        createdAt: DateTime.unsafeNow(),
      }),
      new Todo({
        id: 2,
        title: "Build something awesome",
        completed: false,
        createdAt: DateTime.unsafeNow(),
      }),
    ])

    // Subscribers for real-time updates
    const subscribersRef = yield* Ref.make<Array<(todos: Todo[]) => void>>([])

    const notifySubscribers = Effect.gen(function* () {
      const todos = yield* Ref.get(todosRef)
      const subscribers = yield* Ref.get(subscribersRef)
      yield* Effect.forEach(subscribers, (notify) =>
        Effect.sync(() => notify(todos))
      )
    })

    return {
      // Get all todos
      findAll: Ref.get(todosRef),

      // Find by ID
      findById: (id: number) =>
        Effect.gen(function* () {
          const todos = yield* Ref.get(todosRef)
          const todo = todos.find((t) => t.id === id)
          if (!todo) {
            return yield* Effect.fail(
              new NotFoundError({ resource: "Todo", id: String(id) })
            )
          }
          return todo
        }),

      // Create a new todo
      create: (title: string) =>
        Effect.gen(function* () {
          if (title.trim().length === 0) {
            return yield* Effect.fail(
              new ValidationError({ field: "title", message: "Title cannot be empty" })
            )
          }
          const todos = yield* Ref.get(todosRef)
          const newTodo = new Todo({
            id: todos.length + 1,
            title: title.trim(),
            completed: false,
            createdAt: DateTime.unsafeNow(),
          })
          yield* Ref.update(todosRef, (t) => [...t, newTodo])
          yield* notifySubscribers
          return newTodo
        }),

      // Toggle completion
      toggle: (id: number) =>
        Effect.gen(function* () {
          const todos = yield* Ref.get(todosRef)
          const index = todos.findIndex((t) => t.id === id)
          if (index === -1) {
            return yield* Effect.fail(
              new NotFoundError({ resource: "Todo", id: String(id) })
            )
          }
          const updated = new Todo({
            ...todos[index],
            completed: !todos[index].completed,
          })
          yield* Ref.update(todosRef, (t) => {
            const copy = [...t]
            copy[index] = updated
            return copy
          })
          yield* notifySubscribers
          return updated
        }),

      // Delete
      delete: (id: number) =>
        Effect.gen(function* () {
          const todos = yield* Ref.get(todosRef)
          if (!todos.find((t) => t.id === id)) {
            return yield* Effect.fail(
              new NotFoundError({ resource: "Todo", id: String(id) })
            )
          }
          yield* Ref.update(todosRef, (t) => t.filter((todo) => todo.id !== id))
          yield* notifySubscribers
        }),

      // Subscribe to changes (for streaming)
      subscribe: (callback: (todos: Todo[]) => void) =>
        Effect.gen(function* () {
          yield* Ref.update(subscribersRef, (s) => [...s, callback])
          return () =>
            Effect.runSync(
              Ref.update(subscribersRef, (s) => s.filter((cb) => cb !== callback))
            )
        }),
    }
  }),
}) {}

// =============================================================================
// RPC Handler Implementation
// =============================================================================

/**
 * TodosLive - Layer providing all Todo RPC handlers
 * 
 * The type signature ensures we implement ALL required handlers.
 */
export const TodosLive: Layer.Layer<
  | Rpc.Handler<"TodoList">
  | Rpc.Handler<"TodoById">
  | Rpc.Handler<"TodoCreate">
  | Rpc.Handler<"TodoToggle">
  | Rpc.Handler<"TodoDelete">
> = TodoRpcs.toLayer(
  Effect.gen(function* () {
    const repo = yield* TodoRepository

    return {
      // Streaming handler - emits todos as they change
      TodoList: () =>
        Stream.asyncEffect<Todo>((emit) =>
          Effect.gen(function* () {
            // Emit current todos
            const todos = yield* repo.findAll
            for (const todo of todos) {
              emit.single(todo)
            }
            // Subscribe to future changes
            const unsubscribe = yield* repo.subscribe((updatedTodos) => {
              for (const todo of updatedTodos) {
                emit.single(todo)
              }
            })
            return unsubscribe
          })
        ),

      // Simple request/response handlers
      TodoById: ({ id }) => repo.findById(id),
      TodoCreate: ({ title }) => repo.create(title),
      TodoToggle: ({ id }) => repo.toggle(id),
      TodoDelete: ({ id }) => repo.delete(id),
    }
  })
).pipe(Layer.provide(TodoRepository.Default))

