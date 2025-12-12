/**
 * SHARED REQUEST SCHEMAS
 * 
 * This file defines the contract between client and server.
 * Both sides import from here, ensuring type safety.
 * 
 * Key insight: The schema IS the API documentation.
 */
import { Rpc, RpcGroup } from "@effect/rpc"
import { Schema } from "effect"

// =============================================================================
// Domain Models (shared between client and server)
// =============================================================================

export class Todo extends Schema.Class<Todo>("Todo")({
  id: Schema.Number,
  title: Schema.String,
  completed: Schema.Boolean,
  createdAt: Schema.DateTimeUtc,
}) {}

export class User extends Schema.Class<User>("User")({
  id: Schema.String,
  email: Schema.String,
  name: Schema.String,
}) {}

// =============================================================================
// Error Types (typed errors, not just strings!)
// =============================================================================

export class NotFoundError extends Schema.TaggedError<NotFoundError>()(
  "NotFoundError",
  {
    resource: Schema.String,
    id: Schema.String,
  }
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  {
    field: Schema.String,
    message: Schema.String,
  }
) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  {
    message: Schema.String,
  }
) {}

// =============================================================================
// RPC Definitions
// =============================================================================

/**
 * TodoRpcs - All todo-related operations
 * 
 * Each Rpc.make defines:
 * - A unique tag (operation name)
 * - success: The response schema
 * - error: Possible error types (optional)
 * - payload: Request parameters (optional)
 * - stream: Whether this returns a stream (optional)
 */
export class TodoRpcs extends RpcGroup.make(
  // List all todos (returns a stream for real-time updates)
  Rpc.make("TodoList", {
    success: Todo,
    stream: true, // This will stream todos as they're added!
  }),

  // Get a single todo by ID
  Rpc.make("TodoById", {
    success: Todo,
    error: NotFoundError,
    payload: {
      id: Schema.Number,
    },
  }),

  // Create a new todo
  Rpc.make("TodoCreate", {
    success: Todo,
    error: ValidationError,
    payload: {
      title: Schema.String,
    },
  }),

  // Toggle todo completion
  Rpc.make("TodoToggle", {
    success: Todo,
    error: NotFoundError,
    payload: {
      id: Schema.Number,
    },
  }),

  // Delete a todo
  Rpc.make("TodoDelete", {
    success: Schema.Void,
    error: NotFoundError,
    payload: {
      id: Schema.Number,
    },
  })
) {}

/**
 * UserRpcs - User operations (requires authentication)
 */
export class UserRpcs extends RpcGroup.make(
  Rpc.make("UserMe", {
    success: User,
    error: UnauthorizedError,
  }),

  Rpc.make("UserUpdate", {
    success: User,
    error: Schema.Union(UnauthorizedError, ValidationError),
    payload: {
      name: Schema.optional(Schema.String),
      email: Schema.optional(Schema.String),
    },
  })
) {}

