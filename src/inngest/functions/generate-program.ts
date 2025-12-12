/**
 * Inngest Function: Generate Program
 * 
 * Multi-step AI pipeline to generate a personalized program:
 * 1. Gather context (intake form, templates, transcript)
 * 2. Chunk context if too large
 * 3. Generate program structure
 * 4. Generate detailed content
 * 5. Save to database
 */
import { Effect } from "effect"
import { eq } from "drizzle-orm"
import { inngest } from "../client"
import { 
  Database, 
  AppLayer, 
  clients, 
  intakeForms, 
  templates, 
  callRecordings, 
  programs,
  coaches,
} from "@/services"

// Context limits for AI models
const MAX_CONTEXT_CHARS = 100000 // ~25k tokens
const CHUNK_SIZE = 30000 // ~7.5k tokens per chunk

interface ProgramContext {
  clientName: string
  intakeResponses: Record<string, unknown>
  templates: Array<{ name: string; description: string | null; category: string | null; content?: string | undefined }>
  transcript?: string | undefined
  coachBusinessName: string | null
}

interface ProgramStructure {
  title: string
  summary: string
  phases: Array<{
    name: string
    duration: string
    focus: string
    exercises: Array<{
      name: string
      sets: string
      reps: string
      notes: string
    }>
  }>
  nutrition?: {
    guidelines: string[]
    mealPlan?: string
  }
  progressMarkers: string[]
}

// Helper to chunk long text
function chunkText(text: string, maxSize: number): string[] {
  if (text.length <= maxSize) return [text]
  
  const chunks: string[] = []
  let remaining = text
  
  while (remaining.length > 0) {
    // Try to break at paragraph or sentence
    let breakPoint = maxSize
    const lastParagraph = remaining.lastIndexOf("\n\n", maxSize)
    const lastSentence = remaining.lastIndexOf(". ", maxSize)
    
    if (lastParagraph > maxSize * 0.5) {
      breakPoint = lastParagraph + 2
    } else if (lastSentence > maxSize * 0.5) {
      breakPoint = lastSentence + 2
    }
    
    chunks.push(remaining.slice(0, breakPoint))
    remaining = remaining.slice(breakPoint)
  }
  
  return chunks
}

// Helper to summarize context if too large
async function summarizeIfNeeded(context: ProgramContext): Promise<ProgramContext> {
  const contextStr = JSON.stringify(context)
  
  if (contextStr.length <= MAX_CONTEXT_CHARS) {
    return context
  }
  
  // If transcript is the culprit, summarize it
  if (context.transcript && context.transcript.length > CHUNK_SIZE * 2) {
    // In a real implementation, we'd call an AI to summarize
    // For now, truncate with indicator
    const chunks = chunkText(context.transcript, CHUNK_SIZE)
    context.transcript = chunks[0] + "\n\n[... transcript truncated for context ...]"
  }
  
  return context
}

export const generateProgram = inngest.createFunction(
  {
    id: "generate-program",
    name: "Generate Personalized Program",
    retries: 2,
    // This can take a while with AI calls
    timeouts: {
      finish: "15m",
    },
  },
  { event: "program/generation.requested" },
  async ({ event, step }) => {
    const { clientId, coachId, intakeFormId, callRecordingId, templateIds } = event.data

    // Step 1: Gather all context
    const context = await step.run("gather-context", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          // Get client
          const client = yield* Effect.tryPromise({
            try: () => db.select().from(clients).where(eq(clients.id, clientId)).get(),
            catch: () => new Error("Failed to get client"),
          })

          // Get coach
          const coach = yield* Effect.tryPromise({
            try: () => db.select().from(coaches).where(eq(coaches.id, coachId)).get(),
            catch: () => new Error("Failed to get coach"),
          })

          // Get intake form
          const intakeForm = yield* Effect.tryPromise({
            try: () => db.select().from(intakeForms).where(eq(intakeForms.id, intakeFormId)).get(),
            catch: () => new Error("Failed to get intake form"),
          })

          // Get templates
          const coachTemplates = yield* Effect.tryPromise({
            try: () =>
              db
                .select()
                .from(templates)
                .where(eq(templates.coachId, coachId))
                .all(),
            catch: () => new Error("Failed to get templates"),
          })

          // Filter to requested templates if specified
          const relevantTemplates = templateIds.length > 0
            ? coachTemplates.filter(t => templateIds.includes(t.id))
            : coachTemplates

          // Get call recording transcript if available
          let transcript: string | undefined
          if (callRecordingId) {
            const recording = yield* Effect.tryPromise({
              try: () =>
                db.select().from(callRecordings).where(eq(callRecordings.id, callRecordingId)).get(),
              catch: () => new Error("Failed to get recording"),
            })
            transcript = recording?.transcriptText ?? undefined
          }

          const programContext: ProgramContext = {
            clientName: client?.name ?? "Client",
            intakeResponses: (intakeForm?.responses ?? {}) as Record<string, unknown>,
            templates: relevantTemplates.map(t => ({
              name: t.name,
              description: t.description,
              category: t.category,
            })),
            transcript,
            coachBusinessName: coach?.businessName ?? null,
          }

          return programContext
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 2: Optimize context for AI
    const optimizedContext = await step.run("optimize-context", async () => {
      return summarizeIfNeeded(context)
    })

    // Step 3: Create program record (status: generating)
    const program = await step.run("create-program-record", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          const [newProgram] = yield* Effect.tryPromise({
            try: () =>
              db
                .insert(programs)
                .values({
                  clientId,
                  coachId,
                  title: `Program for ${context.clientName}`,
                  status: "generating",
                  sourceIntakeFormId: intakeFormId,
                  sourceCallRecordingId: callRecordingId ?? null,
                  sourceTemplateIds: templateIds,
                })
                .returning(),
            catch: () => new Error("Failed to create program record"),
          })

          return newProgram
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 4: Generate program structure with AI
    // NOTE: This is where you'd integrate with OpenAI, Anthropic, etc.
    // For now, we create a placeholder structure
    const programStructure = await step.run("generate-structure", async () => {
      // In production, this would call an AI API like:
      // const response = await openai.chat.completions.create({
      //   model: "gpt-4-turbo",
      //   messages: [{
      //     role: "system",
      //     content: "You are a fitness program designer..."
      //   }, {
      //     role: "user", 
      //     content: JSON.stringify(optimizedContext)
      //   }]
      // })

      // Placeholder structure - replace with AI generation
      const structure: ProgramStructure = {
        title: `Personalized Program for ${context.clientName}`,
        summary: `A customized fitness program designed by ${context.coachBusinessName ?? "your coach"} based on your intake assessment${context.transcript ? " and consultation call" : ""}.`,
        phases: [
          {
            name: "Foundation Phase",
            duration: "Weeks 1-4",
            focus: "Building baseline fitness and movement patterns",
            exercises: [
              { name: "Goblet Squat", sets: "3", reps: "10-12", notes: "Focus on depth and form" },
              { name: "Push-ups", sets: "3", reps: "8-12", notes: "Modify as needed" },
              { name: "Rows", sets: "3", reps: "10-12", notes: "Cable or dumbbell" },
              { name: "Plank", sets: "3", reps: "30-45 sec", notes: "Maintain neutral spine" },
            ],
          },
          {
            name: "Build Phase",
            duration: "Weeks 5-8",
            focus: "Progressive overload and strength development",
            exercises: [
              { name: "Back Squat", sets: "4", reps: "6-8", notes: "Increase weight progressively" },
              { name: "Bench Press", sets: "4", reps: "6-8", notes: "Control the eccentric" },
              { name: "Deadlift", sets: "3", reps: "5-6", notes: "Hip hinge pattern" },
              { name: "Pull-ups", sets: "3", reps: "6-10", notes: "Use assistance if needed" },
            ],
          },
        ],
        nutrition: {
          guidelines: [
            "Prioritize protein at each meal (0.8-1g per lb bodyweight)",
            "Eat plenty of vegetables and fiber",
            "Stay hydrated (aim for half your bodyweight in oz of water)",
            "Time carbs around workouts",
          ],
        },
        progressMarkers: [
          "Weekly check-in weight (morning, fasted)",
          "Bi-weekly progress photos",
          "Track workout weights and reps",
          "Monthly measurements",
        ],
      }

      return structure
    })

    // Step 5: Generate detailed content for each phase
    // This could be another AI call for more detailed programming
    const detailedContent = await step.run("generate-details", async () => {
      // In production, you might make additional AI calls here
      // to flesh out each phase with more detail
      return {
        ...programStructure,
        generatedAt: new Date().toISOString(),
        contextSummary: {
          intakeFields: Object.keys(context.intakeResponses).length,
          templatesUsed: context.templates.length,
          hasTranscript: !!context.transcript,
        },
      }
    })

    // Step 6: Update program with generated content
    const updatedProgram = await step.run("save-program-content", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          const [updated] = yield* Effect.tryPromise({
            try: () =>
              db
                .update(programs)
                .set({
                  title: programStructure.title,
                  content: detailedContent as Record<string, unknown>,
                  status: "draft",
                  updatedAt: new Date(),
                })
                .where(eq(programs.id, program.id))
                .returning(),
            catch: () => new Error("Failed to update program"),
          })

          return updated
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 7: Update client status
    await step.run("update-client-status", async () => {
      return Effect.runPromise(
        Effect.gen(function* () {
          const { db } = yield* Database

          yield* Effect.tryPromise({
            try: () =>
              db
                .update(clients)
                .set({
                  status: "program_review",
                  updatedAt: new Date(),
                })
                .where(eq(clients.id, clientId))
                .run(),
            catch: () => new Error("Failed to update client status"),
          })

          return { updated: true }
        }).pipe(Effect.provide(AppLayer))
      )
    })

    // Step 8: Notify coach that program is ready for review
    await step.sendEvent("notify-program-ready", {
      name: "program/review.completed",
      data: {
        programId: program.id,
        clientId,
        coachId,
      },
    })

    return {
      success: true,
      programId: updatedProgram.id,
      status: updatedProgram.status,
    }
  }
)

