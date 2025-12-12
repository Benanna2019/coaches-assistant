/**
 * Public Intake Form - Clients fill this out to start onboarding
 * 
 * This page is PUBLIC - no auth required
 * URL: /intake/:coachSlug
 */
import { useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect } from "effect"
import { Database, AppLayer, coaches, clients, intakeForms } from "@/services"
import { eq } from "drizzle-orm"
import { inngest } from "@/inngest/client"

// =============================================================================
// Types
// =============================================================================

interface IntakeFormData {
  // Contact Info
  name: string
  email: string
  phone: string

  // Fitness Background
  currentActivityLevel: string
  exerciseHistory: string
  injuries: string

  // Goals
  primaryGoal: string
  specificGoals: string
  timeline: string

  // Lifestyle
  schedule: string
  equipment: string
  dietaryRestrictions: string

  // Additional
  additionalInfo: string
}

const defaultFormData: IntakeFormData = {
  name: "",
  email: "",
  phone: "",
  currentActivityLevel: "",
  exerciseHistory: "",
  injuries: "",
  primaryGoal: "",
  specificGoals: "",
  timeline: "",
  schedule: "",
  equipment: "",
  dietaryRestrictions: "",
  additionalInfo: "",
}

// =============================================================================
// Server Functions
// =============================================================================

const getCoachBySlug = createServerFn({ method: "GET" })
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

        if (!coach) {
          return { coach: null, error: "Coach not found" }
        }

        if (!coach.intakeFormEnabled) {
          return { coach: null, error: "Intake form is currently disabled" }
        }

        return {
          coach: {
            id: coach.id,
            slug: coach.slug,
            businessName: coach.businessName,
          },
          error: null,
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) =>
          Effect.succeed({
            coach: null,
            error: error instanceof Error ? error.message : "Something went wrong",
          })
        )
      )
    )
  })

const submitIntakeForm = createServerFn({ method: "POST" })
  .inputValidator((data: { coachId: string; formData: IntakeFormData }) => data)
  .handler(async ({ data }) => {
    const { coachId, formData } = data

    // Validate required fields
    if (!formData.name || !formData.email) {
      return { success: false, error: "Name and email are required" }
    }

    if (!formData.email.includes("@")) {
      return { success: false, error: "Please enter a valid email address" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const { db } = yield* Database

        // Check if client already exists for this coach
        const existingClient = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(clients)
              .where(eq(clients.email, formData.email.toLowerCase()))
              .get(),
          catch: () => new Error("Database error"),
        })

        let clientId: string

        if (existingClient && existingClient.coachId === coachId) {
          // Update existing client
          clientId = existingClient.id
          yield* Effect.tryPromise({
            try: () =>
              db
                .update(clients)
                .set({
                  name: formData.name,
                  phone: formData.phone || null,
                  status: "intake_submitted",
                  updatedAt: new Date(),
                })
                .where(eq(clients.id, clientId)),
            catch: () => new Error("Failed to update client"),
          })
        } else {
          // Create new client
          const [newClient] = yield* Effect.tryPromise({
            try: () =>
              db
                .insert(clients)
                .values({
                  coachId,
                  email: formData.email.toLowerCase(),
                  name: formData.name,
                  phone: formData.phone || null,
                  status: "intake_submitted",
                })
                .returning(),
            catch: () => new Error("Failed to create client"),
          })
          clientId = newClient.id
        }

        // Save intake form responses (cast to Record for JSON column)
        const responsesJson = formData as unknown as Record<string, unknown>
        yield* Effect.tryPromise({
          try: () =>
            db
              .insert(intakeForms)
              .values({
                clientId,
                responses: responsesJson,
                submittedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: intakeForms.clientId,
                set: {
                  responses: responsesJson,
                  submittedAt: new Date(),
                },
              }),
          catch: () => new Error("Failed to save form"),
        })

        // Send Inngest event for email notifications
        yield* Effect.tryPromise({
          try: () =>
            inngest.send({
              name: "client/intake.submitted",
              data: {
                clientId,
                coachId,
                email: formData.email,
              },
            }),
          catch: () => new Error("Failed to queue notifications"),
        })

        return { success: true, error: null, clientId }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((error) =>
          Effect.succeed({
            success: false,
            error: error instanceof Error ? error.message : "Failed to submit form",
            clientId: null,
          })
        )
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/intake/$coachSlug")({
  component: IntakeFormPage,
  loader: ({ params }) => getCoachBySlug({ data: params.coachSlug }),
})

// =============================================================================
// Component
// =============================================================================

function IntakeFormPage() {
  const { coach, error } = Route.useLoaderData()
  const [formData, setFormData] = useState<IntakeFormData>(defaultFormData)
  const [step, setStep] = useState(1)
  const [status, setStatus] = useState<"idle" | "submitting" | "success" | "error">("idle")
  const [submitError, setSubmitError] = useState<string | null>(null)

  if (error || !coach) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Page Not Found</h1>
          <p className="text-zinc-400">{error || "This intake form doesn't exist."}</p>
        </div>
      </div>
    )
  }

  if (status === "success") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-white p-4">
        <div className="max-w-md text-center">
          <div className="text-6xl mb-6">🎉</div>
          <h1 className="text-2xl font-bold mb-4">Thank you!</h1>
          <p className="text-zinc-400 mb-6">
            Your information has been submitted. {coach.businessName || "Your coach"} will
            be in touch soon to schedule your consultation call.
          </p>
          <p className="text-sm text-zinc-500">
            Check your email for next steps.
          </p>
        </div>
      </div>
    )
  }

  const updateField = (field: keyof IntakeFormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleSubmit = async () => {
    setStatus("submitting")
    setSubmitError(null)

    const result = await submitIntakeForm({
      data: { coachId: coach.id, formData },
    })

    if (result.success) {
      setStatus("success")
    } else {
      setStatus("error")
      setSubmitError(result.error ?? "Something went wrong")
    }
  }

  const totalSteps = 4

  return (
    <div className="min-h-screen bg-zinc-950 text-white py-8 px-4">
      <div className="max-w-2xl mx-auto">
        {/* Header */}
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold mb-2">
            {coach.businessName || "Fitness"} Intake Form
          </h1>
          <p className="text-zinc-400">
            Tell us about yourself so we can create the perfect program for you.
          </p>
        </div>

        {/* Progress */}
        <div className="mb-8">
          <div className="flex justify-between text-sm text-zinc-400 mb-2">
            <span>Step {step} of {totalSteps}</span>
            <span>{Math.round((step / totalSteps) * 100)}%</span>
          </div>
          <div className="h-2 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-300"
              style={{ width: `${(step / totalSteps) * 100}%` }}
            />
          </div>
        </div>

        {/* Form Steps */}
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-6">
          {step === 1 && (
            <FormStep
              title="Contact Information"
              description="How can we reach you?"
            >
              <Input
                label="Full Name"
                value={formData.name}
                onChange={(v) => updateField("name", v)}
                placeholder="John Smith"
                required
              />
              <Input
                label="Email"
                type="email"
                value={formData.email}
                onChange={(v) => updateField("email", v)}
                placeholder="john@example.com"
                required
              />
              <Input
                label="Phone (optional)"
                type="tel"
                value={formData.phone}
                onChange={(v) => updateField("phone", v)}
                placeholder="+1 (555) 123-4567"
              />
            </FormStep>
          )}

          {step === 2 && (
            <FormStep
              title="Fitness Background"
              description="Tell us about your current fitness level."
            >
              <Select
                label="Current Activity Level"
                value={formData.currentActivityLevel}
                onChange={(v) => updateField("currentActivityLevel", v)}
                options={[
                  { value: "", label: "Select..." },
                  { value: "sedentary", label: "Sedentary (little to no exercise)" },
                  { value: "light", label: "Light (1-2 days/week)" },
                  { value: "moderate", label: "Moderate (3-4 days/week)" },
                  { value: "active", label: "Active (5+ days/week)" },
                  { value: "athlete", label: "Athlete (training daily)" },
                ]}
              />
              <Textarea
                label="Exercise History"
                value={formData.exerciseHistory}
                onChange={(v) => updateField("exerciseHistory", v)}
                placeholder="Tell us about your past experience with exercise, sports, or training..."
              />
              <Textarea
                label="Injuries or Limitations"
                value={formData.injuries}
                onChange={(v) => updateField("injuries", v)}
                placeholder="Any injuries, health conditions, or physical limitations we should know about?"
              />
            </FormStep>
          )}

          {step === 3 && (
            <FormStep
              title="Your Goals"
              description="What are you looking to achieve?"
            >
              <Select
                label="Primary Goal"
                value={formData.primaryGoal}
                onChange={(v) => updateField("primaryGoal", v)}
                options={[
                  { value: "", label: "Select..." },
                  { value: "weight_loss", label: "Weight Loss" },
                  { value: "muscle_gain", label: "Build Muscle" },
                  { value: "strength", label: "Get Stronger" },
                  { value: "endurance", label: "Improve Endurance" },
                  { value: "flexibility", label: "Improve Flexibility" },
                  { value: "general", label: "General Fitness" },
                  { value: "sport", label: "Sport-Specific Training" },
                  { value: "other", label: "Other" },
                ]}
              />
              <Textarea
                label="Specific Goals"
                value={formData.specificGoals}
                onChange={(v) => updateField("specificGoals", v)}
                placeholder="Be as specific as possible. What does success look like for you?"
              />
              <Select
                label="Timeline"
                value={formData.timeline}
                onChange={(v) => updateField("timeline", v)}
                options={[
                  { value: "", label: "Select..." },
                  { value: "1month", label: "1 month" },
                  { value: "3months", label: "3 months" },
                  { value: "6months", label: "6 months" },
                  { value: "1year", label: "1 year" },
                  { value: "ongoing", label: "Ongoing / No rush" },
                ]}
              />
            </FormStep>
          )}

          {step === 4 && (
            <FormStep
              title="Lifestyle & Preferences"
              description="Help us design a program that fits your life."
            >
              <Textarea
                label="Weekly Schedule"
                value={formData.schedule}
                onChange={(v) => updateField("schedule", v)}
                placeholder="How many days can you work out? What times work best?"
              />
              <Textarea
                label="Available Equipment"
                value={formData.equipment}
                onChange={(v) => updateField("equipment", v)}
                placeholder="Do you have gym access? Home equipment? List what's available."
              />
              <Textarea
                label="Dietary Restrictions"
                value={formData.dietaryRestrictions}
                onChange={(v) => updateField("dietaryRestrictions", v)}
                placeholder="Any allergies, dietary preferences, or restrictions?"
              />
              <Textarea
                label="Anything Else?"
                value={formData.additionalInfo}
                onChange={(v) => updateField("additionalInfo", v)}
                placeholder="Any other information that might help us create your perfect program?"
              />
            </FormStep>
          )}

          {submitError && (
            <div className="mt-4 text-red-400 text-sm bg-red-400/10 border border-red-400/20 rounded-lg p-3">
              {submitError}
            </div>
          )}

          {/* Navigation */}
          <div className="flex justify-between mt-6 pt-6 border-t border-zinc-800">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1}
              className="px-4 py-2 rounded-lg text-zinc-400 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Back
            </button>

            {step < totalSteps ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                disabled={step === 1 && (!formData.name || !formData.email)}
                className="px-6 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/50 disabled:cursor-not-allowed font-medium transition-colors"
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={status === "submitting"}
                className="px-6 py-2 rounded-lg bg-green-600 hover:bg-green-500 disabled:bg-green-600/50 disabled:cursor-not-allowed font-medium transition-colors"
              >
                {status === "submitting" ? "Submitting..." : "Submit"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// =============================================================================
// Form Components
// =============================================================================

function FormStep({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <div>
      <h2 className="text-xl font-semibold mb-1">{title}</h2>
      <p className="text-zinc-400 text-sm mb-6">{description}</p>
      <div className="space-y-4">{children}</div>
    </div>
  )
}

function Input({
  label,
  type = "text",
  value,
  onChange,
  placeholder,
  required,
}: {
  label: string
  type?: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  required?: boolean
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-zinc-300 mb-2">
        {label} {required && <span className="text-red-400">*</span>}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full px-4 py-3 rounded-lg bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        required={required}
      />
    </div>
  )
}

function Textarea({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-zinc-300 mb-2">{label}</label>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={3}
        className="w-full px-4 py-3 rounded-lg bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
      />
    </div>
  )
}

function Select({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-zinc-300 mb-2">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-4 py-3 rounded-lg bg-zinc-800 border border-zinc-700 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  )
}

