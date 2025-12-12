/**
 * Database Schema - CoachesAssistant
 *
 * Using Drizzle with libsql (SQLite compatible)
 * No migration files needed - use `drizzle-kit push` to sync
 */
import { sql } from "drizzle-orm"
import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core"

// =============================================================================
// Helper: Generate nanoid-style IDs
// =============================================================================

export const generateId = () => {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyz"
  let id = ""
  for (let i = 0; i < 12; i++) {
    id += chars[Math.floor(Math.random() * chars.length)]
  }
  return id
}

// =============================================================================
// Users & Auth
// =============================================================================

export const users = sqliteTable("users", {
  id: text("id").primaryKey().$defaultFn(generateId),
  email: text("email").notNull().unique(),
  name: text("name"),
  role: text("role", { enum: ["coach", "client", "admin"] })
    .notNull()
    .default("client"),
  emailVerifiedAt: integer("email_verified_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
})

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("sessions_token_idx").on(table.token)]
)

export const magicLinks = sqliteTable(
  "magic_links",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    email: text("email").notNull(),
    token: text("token").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("magic_links_token_idx").on(table.token)]
)

// =============================================================================
// Coaches (Organization equivalent)
// =============================================================================

export const coaches = sqliteTable(
  "coaches",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(), // for public URLs like /intake/john-doe
    businessName: text("business_name"),
    bio: text("bio"),
    avatarUrl: text("avatar_url"),

    // Stripe (for coach paying US to use platform)
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    subscriptionStatus: text("subscription_status", {
      enum: ["active", "canceled", "past_due", "trialing", "none"],
    }).default("none"),

    // Settings
    intakeFormEnabled: integer("intake_form_enabled", { mode: "boolean" })
      .notNull()
      .default(true),
    schedulingEnabled: integer("scheduling_enabled", { mode: "boolean" })
      .notNull()
      .default(true),

    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("coaches_slug_idx").on(table.slug)]
)

// =============================================================================
// Clients (belong to a Coach)
// =============================================================================

export const clients = sqliteTable(
  "clients",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    coachId: text("coach_id")
      .notNull()
      .references(() => coaches.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id), // optional - only if client creates account
    email: text("email").notNull(),
    name: text("name"),
    phone: text("phone"),

    status: text("status", {
      enum: ["lead", "intake_submitted", "call_scheduled", "call_completed", "program_generating", "program_review", "program_sent", "paid", "delivered", "archived"],
    })
      .notNull()
      .default("lead"),

    // Payment tracking (coach's own payment link)
    paymentLink: text("payment_link"), // coach provides their own Stripe/PayPal link
    paidAt: integer("paid_at", { mode: "timestamp" }),
    paymentAmount: integer("payment_amount"), // in cents

    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("clients_coach_id_idx").on(table.coachId),
    index("clients_email_idx").on(table.email),
  ]
)

// =============================================================================
// Intake Forms (Client questionnaire responses)
// =============================================================================

export const intakeForms = sqliteTable("intake_forms", {
  id: text("id").primaryKey().$defaultFn(generateId),
  clientId: text("client_id")
    .notNull()
    .unique()
    .references(() => clients.id, { onDelete: "cascade" }),

  // Store as JSON - flexible for different coaches' questions
  responses: text("responses", { mode: "json" }).$type<Record<string, unknown>>(),

  submittedAt: integer("submitted_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
})

// =============================================================================
// Coach Templates (PDFs, images, etc.)
// =============================================================================

export const templates = sqliteTable(
  "templates",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    coachId: text("coach_id")
      .notNull()
      .references(() => coaches.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    fileUrl: text("file_url").notNull(),
    fileType: text("file_type").notNull(), // pdf, image, etc.
    fileSizeBytes: integer("file_size_bytes"),

    // Categorization for AI matching
    category: text("category"), // e.g., "weight_loss", "muscle_gain", "mobility"
    tags: text("tags", { mode: "json" }).$type<string[]>(),

    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("templates_coach_id_idx").on(table.coachId)]
)

// =============================================================================
// Scheduled Calls
// =============================================================================

export const scheduledCalls = sqliteTable(
  "scheduled_calls",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    coachId: text("coach_id")
      .notNull()
      .references(() => coaches.id, { onDelete: "cascade" }),

    scheduledAt: integer("scheduled_at", { mode: "timestamp" }).notNull(),
    durationMinutes: integer("duration_minutes").notNull().default(30),
    timezone: text("timezone").notNull().default("UTC"),

    // LiveKit integration (field names kept as hms* for migration compatibility)
    hmsRoomId: text("hms_room_id"), // Actually LiveKit room name
    hmsRoomUrl: text("hms_room_url"), // LiveKit room URL placeholder

    status: text("status", {
      enum: ["scheduled", "in_progress", "completed", "canceled", "no_show"],
    })
      .notNull()
      .default("scheduled"),

    // Reminder tracking
    reminderSentAt: integer("reminder_sent_at", { mode: "timestamp" }),

    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("scheduled_calls_client_id_idx").on(table.clientId),
    index("scheduled_calls_coach_id_idx").on(table.coachId),
    index("scheduled_calls_scheduled_at_idx").on(table.scheduledAt),
  ]
)

// =============================================================================
// Call Recordings & Transcripts
// =============================================================================

export const callRecordings = sqliteTable("call_recordings", {
  id: text("id").primaryKey().$defaultFn(generateId),
  scheduledCallId: text("scheduled_call_id")
    .notNull()
    .unique()
    .references(() => scheduledCalls.id, { onDelete: "cascade" }),

  // LiveKit recording data (field names kept as hms* for migration compatibility)
  hmsRecordingId: text("hms_recording_id"), // Actually LiveKit recording ID
  recordingUrl: text("recording_url"),
  durationSeconds: integer("duration_seconds"),

  // Transcript (from LiveKit egress or generated)
  transcriptText: text("transcript_text"),
  transcriptUrl: text("transcript_url"),

  startedAt: integer("started_at", { mode: "timestamp" }),
  endedAt: integer("ended_at", { mode: "timestamp" }),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
})

// =============================================================================
// Generated Programs (AI output)
// =============================================================================

export const programs = sqliteTable(
  "programs",
  {
    id: text("id").primaryKey().$defaultFn(generateId),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    coachId: text("coach_id")
      .notNull()
      .references(() => coaches.id, { onDelete: "cascade" }),

    title: text("title").notNull(),

    // AI-generated content (stored as structured JSON)
    content: text("content", { mode: "json" }).$type<Record<string, unknown>>(),

    // The sources used to generate this program
    sourceIntakeFormId: text("source_intake_form_id").references(
      () => intakeForms.id
    ),
    sourceCallRecordingId: text("source_call_recording_id").references(
      () => callRecordings.id
    ),
    sourceTemplateIds: text("source_template_ids", { mode: "json" }).$type<
      string[]
    >(),

    // Workflow status
    status: text("status", {
      enum: ["generating", "draft", "coach_review", "approved", "delivered"],
    })
      .notNull()
      .default("generating"),

    // Coach edits
    coachNotes: text("coach_notes"),
    editedContent: text("edited_content", { mode: "json" }).$type<
      Record<string, unknown>
    >(),

    // Delivery
    downloadUrl: text("download_url"), // final PDF/file URL
    deliveredAt: integer("delivered_at", { mode: "timestamp" }),

    // Inngest job tracking
    inngestRunId: text("inngest_run_id"),

    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    index("programs_client_id_idx").on(table.clientId),
    index("programs_coach_id_idx").on(table.coachId),
  ]
)

// =============================================================================
// Type Exports
// =============================================================================

export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert

export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert

export type Coach = typeof coaches.$inferSelect
export type NewCoach = typeof coaches.$inferInsert

export type Client = typeof clients.$inferSelect
export type NewClient = typeof clients.$inferInsert

export type IntakeForm = typeof intakeForms.$inferSelect
export type NewIntakeForm = typeof intakeForms.$inferInsert

export type Template = typeof templates.$inferSelect
export type NewTemplate = typeof templates.$inferInsert

export type ScheduledCall = typeof scheduledCalls.$inferSelect
export type NewScheduledCall = typeof scheduledCalls.$inferInsert

export type CallRecording = typeof callRecordings.$inferSelect
export type NewCallRecording = typeof callRecordings.$inferInsert

export type Program = typeof programs.$inferSelect
export type NewProgram = typeof programs.$inferInsert

// =============================================================================
// Notifications
// =============================================================================

export const notifications = sqliteTable("notifications", {
  id: text("id")
    .primaryKey()
    .$defaultFn(generateId),
  
  // Who receives this notification
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  
  // Notification type for filtering/icons
  type: text("type", { 
    enum: [
      "transcript_ready",
      "program_ready", 
      "client_intake",
      "call_scheduled",
      "call_reminder",
      "payment_received",
      "general",
    ] 
  }).notNull().default("general"),
  
  // Content
  title: text("title").notNull(),
  message: text("message").notNull(),
  
  // Optional link to navigate to
  actionUrl: text("action_url"),
  
  // Related entities for context
  clientId: text("client_id").references(() => clients.id, { onDelete: "set null" }),
  programId: text("program_id").references(() => programs.id, { onDelete: "set null" }),
  
  // Status
  read: integer("read", { mode: "boolean" }).notNull().default(false),
  
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
})

export type Notification = typeof notifications.$inferSelect
export type NewNotification = typeof notifications.$inferInsert

