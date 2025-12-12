/**
 * Public Scheduling Page - Clients book calls with coaches
 * 
 * URL: /schedule/:coachSlug
 */
import { useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { Database, AppLayer, coaches, clients, scheduledCalls, users } from "@/services"
import { eq, and, gte, lt } from "drizzle-orm"
import { inngest } from "@/inngest/client"

// =============================================================================
// Types
// =============================================================================

interface TimeSlot {
  date: string // ISO date
  time: string // HH:MM
  available: boolean
}

interface CoachAvailability {
  timezone: string
  slots: TimeSlot[]
}

// =============================================================================
// Server Functions
// =============================================================================

const getCoachSchedulingData = createServerFn({ method: "GET" })
  .inputValidator((slug: string) => slug)
  .handler(async ({ data: slug }) => {
    return Effect.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database

        const coach = yield* Effect.tryPromise({
          try: () =>
            db.select().from(coaches).where(eq(coaches.slug, slug)).get(),
          catch: () => new Error("Failed to fetch coach"),
        })

        if (!coach || !coach.schedulingEnabled) {
          return { coach: null, error: "Scheduling not available" }
        }

        const user = yield* Effect.tryPromise({
          try: () =>
            db.select().from(users).where(eq(users.id, coach.userId)).get(),
          catch: () => new Error("Failed to fetch user"),
        })

        // Generate available slots for the next 14 days
        // In production, you'd integrate with a calendar system
        const availability = generateAvailableSlots(14)

        // Get already booked slots
        const now = new Date()
        const twoWeeksFromNow = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)
        
        const bookedCalls = yield* Effect.tryPromise({
          try: () =>
            db
              .select({ scheduledAt: scheduledCalls.scheduledAt })
              .from(scheduledCalls)
              .where(
                and(
                  eq(scheduledCalls.coachId, coach.id),
                  gte(scheduledCalls.scheduledAt, now),
                  lt(scheduledCalls.scheduledAt, twoWeeksFromNow)
                )
              ),
          catch: () => new Error("Failed to fetch booked calls"),
        })

        // Mark booked slots as unavailable
        const bookedTimes = new Set(
          bookedCalls.map((c) => c.scheduledAt.toISOString())
        )
        
        availability.slots = availability.slots.map((slot) => ({
          ...slot,
          available: slot.available && !bookedTimes.has(new Date(`${slot.date}T${slot.time}:00`).toISOString()),
        }))

        return {
          coach: {
            id: coach.id,
            slug: coach.slug,
            businessName: coach.businessName,
            coachName: user?.name || "Coach",
          },
          availability,
          error: null,
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) =>
          Effect.succeed({
            coach: null,
            availability: null,
            error: error instanceof Error ? error.message : "Something went wrong",
          })
        )
      )
    )
  })

const bookCall = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      coachId: string
      email: string
      name: string
      date: string
      time: string
      timezone: string
    }) => data
  )
  .handler(async ({ data }) => {
    const { coachId, email, name, date, time, timezone } = data

    if (!email || !email.includes("@")) {
      return { success: false, error: "Valid email required" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database

        // Find or create client
        let client = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(clients)
              .where(and(eq(clients.coachId, coachId), eq(clients.email, email.toLowerCase())))
              .get(),
          catch: () => new Error("Database error"),
        })

        if (!client) {
          const [newClient] = yield* Effect.tryPromise({
            try: () =>
              db
                .insert(clients)
                .values({
                  coachId,
                  email: email.toLowerCase(),
                  name,
                  status: "call_scheduled",
                })
                .returning(),
            catch: () => new Error("Failed to create client"),
          })
          client = newClient
        } else {
          // Update existing client
          yield* Effect.tryPromise({
            try: () =>
              db
                .update(clients)
                .set({
                  name: name || client!.name,
                  status: "call_scheduled",
                  updatedAt: new Date(),
                })
                .where(eq(clients.id, client!.id)),
            catch: () => new Error("Failed to update client"),
          })
        }

        // Create scheduled call
        const scheduledAt = new Date(`${date}T${time}:00`)
        
        const [call] = yield* Effect.tryPromise({
          try: () =>
            db
              .insert(scheduledCalls)
              .values({
                clientId: client!.id,
                coachId,
                scheduledAt,
                timezone,
                durationMinutes: 30,
                status: "scheduled",
              })
              .returning(),
          catch: () => new Error("Failed to schedule call"),
        })

        // Send Inngest event for notifications
        yield* Effect.tryPromise({
          try: () =>
            inngest.send({
              name: "client/call.scheduled",
              data: {
                clientId: client!.id,
                coachId,
                scheduledCallId: call.id,
                scheduledAt: scheduledAt.toISOString(),
              },
            }),
          catch: () => new Error("Failed to queue notifications"),
        })

        return { success: true, error: null, callId: call.id }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) =>
          Effect.succeed({
            success: false,
            error: error instanceof Error ? error.message : "Failed to book call",
            callId: null,
          })
        )
      )
    )
  })

// =============================================================================
// Helper: Generate Available Slots
// =============================================================================

function generateAvailableSlots(days: number): CoachAvailability {
  const slots: TimeSlot[] = []
  const now = new Date()
  
  // Available hours (9 AM - 5 PM)
  const startHour = 9
  const endHour = 17
  
  for (let d = 1; d <= days; d++) {
    const date = new Date(now)
    date.setDate(date.getDate() + d)
    
    // Skip weekends
    if (date.getDay() === 0 || date.getDay() === 6) continue
    
    const dateStr = date.toISOString().split("T")[0]
    
    for (let hour = startHour; hour < endHour; hour++) {
      // 30-minute slots
      slots.push({
        date: dateStr,
        time: `${hour.toString().padStart(2, "0")}:00`,
        available: true,
      })
      slots.push({
        date: dateStr,
        time: `${hour.toString().padStart(2, "0")}:30`,
        available: true,
      })
    }
  }
  
  return {
    timezone: "America/New_York", // Default, would be configurable per coach
    slots,
  }
}

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/schedule/$coachSlug")({
  component: SchedulingPage,
  loader: ({ params }) => getCoachSchedulingData({ data: params.coachSlug }),
})

// =============================================================================
// Component
// =============================================================================

function SchedulingPage() {
  const { coach, availability, error } = Route.useLoaderData()
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [selectedTime, setSelectedTime] = useState<string | null>(null)
  const [formData, setFormData] = useState({ name: "", email: "" })
  const [status, setStatus] = useState<"idle" | "booking" | "success" | "error">("idle")
  const [bookingError, setBookingError] = useState<string | null>(null)

  if (error || !coach || !availability) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Scheduling Unavailable</h1>
          <p className="text-zinc-400">{error || "This page is not available."}</p>
        </div>
      </div>
    )
  }

  if (status === "success") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
        <div className="max-w-md text-center">
          <div className="text-6xl mb-6">📅</div>
          <h1 className="text-2xl font-bold mb-4">Call Scheduled!</h1>
          <p className="text-zinc-400 mb-2">
            Your consultation with <strong>{coach.businessName || coach.coachName}</strong> is booked.
          </p>
          <p className="text-lg font-medium mb-6">
            {selectedDate && new Date(selectedDate).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
            })}{" "}
            at {selectedTime}
          </p>
          <p className="text-zinc-500 text-sm">
            Check your email for the call link and details.
          </p>
        </div>
      </div>
    )
  }

  // Group slots by date
  const slotsByDate = availability.slots.reduce(
    (acc, slot) => {
      if (!acc[slot.date]) acc[slot.date] = []
      acc[slot.date].push(slot)
      return acc
    },
    {} as Record<string, TimeSlot[]>
  )

  const dates = Object.keys(slotsByDate)
  const availableTimes = selectedDate ? slotsByDate[selectedDate].filter((s) => s.available) : []

  const handleBook = async () => {
    if (!selectedDate || !selectedTime || !formData.email) return
    
    setStatus("booking")
    setBookingError(null)

    const result = await bookCall({
      data: {
        coachId: coach.id,
        email: formData.email,
        name: formData.name,
        date: selectedDate,
        time: selectedTime,
        timezone: availability.timezone,
      },
    })

    if (result.success) {
      setStatus("success")
    } else {
      setStatus("error")
      setBookingError(result.error ?? "Failed to book call")
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white py-8 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold mb-2">
            Schedule a call with {coach.businessName || coach.coachName}
          </h1>
          <p className="text-zinc-400">
            Book your free 30-minute consultation call
          </p>
        </div>

        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
          {/* Step 1: Select Date */}
          <div className="mb-6">
            <h2 className="text-lg font-semibold mb-4">1. Select a date</h2>
            <div className="flex gap-2 overflow-x-auto pb-2">
              {dates.slice(0, 10).map((date) => {
                const d = new Date(date)
                const hasAvailable = slotsByDate[date].some((s) => s.available)
                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => {
                      setSelectedDate(date)
                      setSelectedTime(null)
                    }}
                    disabled={!hasAvailable}
                    className={`flex-shrink-0 px-4 py-3 rounded-lg text-center transition-colors ${
                      selectedDate === date
                        ? "bg-blue-600 text-white"
                        : hasAvailable
                          ? "bg-zinc-800 hover:bg-zinc-700"
                          : "bg-zinc-800/50 text-zinc-600 cursor-not-allowed"
                    }`}
                  >
                    <div className="text-xs text-zinc-400">
                      {d.toLocaleDateString("en-US", { weekday: "short" })}
                    </div>
                    <div className="font-semibold">{d.getDate()}</div>
                    <div className="text-xs">
                      {d.toLocaleDateString("en-US", { month: "short" })}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Step 2: Select Time */}
          {selectedDate && (
            <div className="mb-6">
              <h2 className="text-lg font-semibold mb-4">2. Select a time</h2>
              {availableTimes.length === 0 ? (
                <p className="text-zinc-400">No times available on this date</p>
              ) : (
                <div className="grid grid-cols-4 gap-2">
                  {availableTimes.map((slot) => (
                    <button
                      key={slot.time}
                      type="button"
                      onClick={() => setSelectedTime(slot.time)}
                      className={`px-3 py-2 rounded-lg text-sm transition-colors ${
                        selectedTime === slot.time
                          ? "bg-blue-600 text-white"
                          : "bg-zinc-800 hover:bg-zinc-700"
                      }`}
                    >
                      {slot.time}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-xs text-zinc-500 mt-2">
                Times shown in {availability.timezone}
              </p>
            </div>
          )}

          {/* Step 3: Your Info */}
          {selectedTime && (
            <div className="mb-6">
              <h2 className="text-lg font-semibold mb-4">3. Your information</h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-zinc-400 mb-1">Name</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Your name"
                    className="w-full px-4 py-3 rounded-lg bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-sm text-zinc-400 mb-1">Email *</label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData((f) => ({ ...f, email: e.target.value }))}
                    placeholder="you@example.com"
                    required
                    className="w-full px-4 py-3 rounded-lg bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>
          )}

          {bookingError && (
            <div className="mb-4 text-red-400 text-sm bg-red-400/10 border border-red-400/20 rounded-lg p-3">
              {bookingError}
            </div>
          )}

          {/* Book Button */}
          {selectedTime && (
            <button
              type="button"
              onClick={handleBook}
              disabled={!formData.email || status === "booking"}
              className="w-full py-3 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 disabled:cursor-not-allowed font-medium transition-colors"
            >
              {status === "booking" ? "Booking..." : "Book Call"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

