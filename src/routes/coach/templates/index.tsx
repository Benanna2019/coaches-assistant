/**
 * Coach Templates
 * 
 * Upload and manage workout templates (PDFs, images)
 * These are used as context for AI program generation
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { eq, desc } from "drizzle-orm"
import { useState, useRef } from "react"
import { 
  Database, 
  AuthService, 
  AppLayer, 
  templates,
  type Template,
} from "@/services"
import { getSessionToken } from "@/lib/session"

// =============================================================================
// Types
// =============================================================================

interface TemplatesData {
  templates: Template[]
  coach: {
    id: string
    businessName: string | null
  }
}

// =============================================================================
// Server Functions
// =============================================================================

const getTemplatesData = createServerFn({ method: "GET" })
  .handler(async (): Promise<TemplatesData | { error: string }> => {
    const token = getSessionToken()
    if (!token) {
      return { error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { error: "Not a coach" }
        }
        
        const { coach } = dataOpt.value

        const { db } = yield* Database

        const coachTemplates = yield* Effect.tryPromise({
          try: () =>
            db
              .select()
              .from(templates)
              .where(eq(templates.coachId, coach.id))
              .orderBy(desc(templates.createdAt))
              .all(),
          catch: () => new Error("Failed to get templates"),
        })

        return {
          templates: coachTemplates,
          coach: {
            id: coach.id,
            businessName: coach.businessName,
          },
        }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ error: e instanceof Error ? e.message : "Unknown error" }))
      )
    )
  })

const createTemplate = createServerFn({ method: "POST" })
  .inputValidator((data: { 
    name: string
    description?: string
    category?: string
    fileUrl: string
    fileType: string
    fileSizeBytes?: number
  }) => data)
  .handler(async ({ data }) => {
    const token = getSessionToken()
    if (!token) {
      return { success: false, error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { success: false, error: "Not a coach" }
        }
        
        const { coach } = dataOpt.value

        const { db } = yield* Database

        const [newTemplate] = yield* Effect.tryPromise({
          try: () =>
            db
              .insert(templates)
              .values({
                coachId: coach.id,
                name: data.name,
                description: data.description ?? null,
                category: data.category ?? null,
                fileUrl: data.fileUrl,
                fileType: data.fileType,
                fileSizeBytes: data.fileSizeBytes ?? null,
              })
              .returning(),
          catch: () => new Error("Failed to create template"),
        })

        return { success: true, template: newTemplate }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ success: false, error: e instanceof Error ? e.message : "Unknown error" }))
      )
    )
  })

const deleteTemplate = createServerFn({ method: "POST" })
  .inputValidator((templateId: string) => templateId)
  .handler(async ({ data: templateId }) => {
    const token = getSessionToken()
    if (!token) {
      return { success: false, error: "Not authenticated" }
    }

    return Effect.runPromise(
      Effect.gen(function* () {
        const authService = yield* AuthService
        const dataOpt = yield* authService.getUserWithCoach(token)
        
        if (Option.isNone(dataOpt) || !dataOpt.value.coach) {
          return { success: false, error: "Not a coach" }
        }
        
        const { coach } = dataOpt.value

        const { db } = yield* Database

        // Verify template belongs to coach
        const template = yield* Effect.tryPromise({
          try: () => db.select().from(templates).where(eq(templates.id, templateId)).get(),
          catch: () => null,
        })

        if (!template || template.coachId !== coach.id) {
          return { success: false, error: "Template not found" }
        }

        yield* Effect.tryPromise({
          try: () => db.delete(templates).where(eq(templates.id, templateId)).run(),
          catch: () => new Error("Failed to delete template"),
        })

        return { success: true }
      }).pipe(
        Effect.provide(AppLayer),
        Effect.catchAll((e) => Effect.succeed({ success: false, error: e instanceof Error ? e.message : "Unknown error" }))
      )
    )
  })

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/coach/templates/")({
  loader: async () => {
    return await getTemplatesData()
  },
  component: TemplatesPage,
})

// =============================================================================
// Categories
// =============================================================================

const CATEGORIES = [
  "weight_loss",
  "muscle_gain",
  "strength",
  "endurance",
  "mobility",
  "nutrition",
  "recovery",
  "other",
]

// =============================================================================
// Component
// =============================================================================

function TemplatesPage() {
  const data = Route.useLoaderData()
  const navigate = useNavigate()
  const [showUpload, setShowUpload] = useState(false)
  const [uploading, setUploading] = useState(false)

  // Redirect to login if not authenticated
  if ("error" in data) {
    navigate({ to: "/auth/login" })
    return null
  }
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "",
  })
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleUpload = async () => {
    const file = fileInputRef.current?.files?.[0]
    if (!file || !formData.name) return

    setUploading(true)
    try {
      // In production, you'd upload to S3/Cloudflare R2/etc.
      // For now, we'll just create a placeholder URL
      const fileUrl = `https://storage.example.com/${crypto.randomUUID()}/${file.name}`
      
      await createTemplate({
        data: {
          name: formData.name,
          ...(formData.description ? { description: formData.description } : {}),
          ...(formData.category ? { category: formData.category } : {}),
          fileUrl,
          fileType: file.type,
          fileSizeBytes: file.size,
        },
      })
      
      // Reset and refresh
      setFormData({ name: "", description: "", category: "" })
      setShowUpload(false)
      window.location.reload()
    } catch (e) {
      console.error("Upload failed:", e)
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (templateId: string) => {
    if (!confirm("Are you sure you want to delete this template?")) return
    
    await deleteTemplate({ data: templateId })
    window.location.reload()
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      {/* Header */}
      <header className="border-b border-zinc-800 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">Templates</h1>
            <p className="text-zinc-400 text-sm mt-1">
              Upload workout programs that the AI will use to personalize client plans
            </p>
          </div>
          
          <div className="flex items-center gap-4">
            <Link
              to="/coach/dashboard"
              className="text-zinc-400 hover:text-white transition-colors"
            >
              ← Dashboard
            </Link>
            <button
              onClick={() => setShowUpload(true)}
              className="bg-emerald-500 hover:bg-emerald-600 text-white px-4 py-2 rounded-lg font-medium transition-colors"
            >
              Upload Template
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-8">
        {/* Upload modal */}
        {showUpload && (
          <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
            <div className="bg-zinc-900 rounded-xl border border-zinc-800 p-6 w-full max-w-md">
              <h2 className="text-lg font-semibold mb-4">Upload Template</h2>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-sm text-zinc-400 mb-1">Name *</label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g., 12-Week Strength Program"
                    className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500"
                  />
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1">Description</label>
                  <textarea
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Brief description of this program..."
                    rows={3}
                    className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white placeholder:text-zinc-500 resize-none"
                  />
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1">Category</label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white"
                  >
                    <option value="">Select category...</option>
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat.replace(/_/g, " ").replace(/\b\w/g, (l) => l.toUpperCase())}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm text-zinc-400 mb-1">File *</label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                    className="w-full bg-zinc-800 rounded-lg px-4 py-2 text-white file:mr-4 file:py-1 file:px-3 file:rounded file:border-0 file:text-sm file:bg-zinc-700 file:text-white hover:file:bg-zinc-600"
                  />
                  <p className="text-xs text-zinc-500 mt-1">PDF, images, or Word docs</p>
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    onClick={() => setShowUpload(false)}
                    className="flex-1 bg-zinc-800 hover:bg-zinc-700 text-white py-2 rounded-lg transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleUpload}
                    disabled={uploading || !formData.name}
                    className="flex-1 bg-emerald-500 hover:bg-emerald-600 disabled:bg-emerald-500/50 text-white py-2 rounded-lg font-medium transition-colors"
                  >
                    {uploading ? "Uploading..." : "Upload"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Templates grid */}
        {data.templates.length === 0 ? (
          <div className="text-center py-20 bg-zinc-900/30 rounded-xl border border-zinc-800">
            <div className="w-16 h-16 bg-zinc-800 rounded-full flex items-center justify-center mx-auto mb-6">
              <svg className="w-8 h-8 text-zinc-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <h2 className="text-xl font-semibold mb-2">No templates yet</h2>
            <p className="text-zinc-400 max-w-md mx-auto mb-6">
              Upload your existing workout programs. The AI will use these as references when creating personalized plans for clients.
            </p>
            <button
              onClick={() => setShowUpload(true)}
              className="bg-emerald-500 hover:bg-emerald-600 text-white px-6 py-2 rounded-lg font-medium transition-colors"
            >
              Upload Your First Template
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.templates.map((template) => (
              <div
                key={template.id}
                className="bg-zinc-900/50 rounded-xl border border-zinc-800 p-5 group"
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="w-10 h-10 bg-zinc-800 rounded-lg flex items-center justify-center">
                    {template.fileType.includes("pdf") ? (
                      <svg className="w-5 h-5 text-red-400" fill="currentColor" viewBox="0 0 24 24">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm-1 2l5 5h-5V4zM8.5 13h1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-1a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5z"/>
                      </svg>
                    ) : template.fileType.includes("image") ? (
                      <svg className="w-5 h-5 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                      </svg>
                    ) : (
                      <svg className="w-5 h-5 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    )}
                  </div>
                  
                  <button
                    onClick={() => handleDelete(template.id)}
                    className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 transition-all"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>

                <h3 className="font-medium mb-1">{template.name}</h3>
                
                {template.description && (
                  <p className="text-sm text-zinc-400 mb-3 line-clamp-2">
                    {template.description}
                  </p>
                )}

                <div className="flex items-center gap-2 flex-wrap">
                  {template.category && (
                    <span className="text-xs bg-zinc-800 text-zinc-400 px-2 py-1 rounded">
                      {template.category.replace(/_/g, " ")}
                    </span>
                  )}
                  {template.fileSizeBytes && (
                    <span className="text-xs text-zinc-500">
                      {(template.fileSizeBytes / 1024 / 1024).toFixed(1)} MB
                    </span>
                  )}
                </div>

                <p className="text-xs text-zinc-500 mt-3">
                  Added {new Date(template.createdAt).toLocaleDateString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

