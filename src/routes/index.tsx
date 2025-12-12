/**
 * Landing Page - CoachesAssistant
 */
import { createFileRoute, Link } from "@tanstack/react-router"
import { createServerFn } from "@tanstack/react-start"
import { Effect, Option } from "effect"
import { getCurrentUserWithCoach } from "@/lib/session"

// =============================================================================
// Server Function: Check Auth State
// =============================================================================

const getAuthState = createServerFn({ method: "GET" }).handler(async () => {
  const data = await getCurrentUserWithCoach()
  
  if (Option.isNone(data)) {
    return { isLoggedIn: false, isCoach: false, dashboardUrl: null }
  }

  const { user, coach } = data.value
  return {
    isLoggedIn: true,
    isCoach: coach !== null,
    dashboardUrl: coach ? "/coach/dashboard" : "/coach/onboarding",
  }
})

// =============================================================================
// Route
// =============================================================================

export const Route = createFileRoute("/")({
  component: LandingPage,
  loader: () => getAuthState(),
})

// =============================================================================
// Component
// =============================================================================

function LandingPage() {
  const { isLoggedIn, dashboardUrl } = Route.useLoaderData()

  return (
    <div className="min-h-screen">
      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-zinc-950/80 backdrop-blur-lg border-b border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold">
            CoachesAssistant
          </Link>
          <div className="flex items-center gap-4">
            {isLoggedIn ? (
              <Link
                to={dashboardUrl ?? "/coach/dashboard"}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg font-medium transition-colors"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/auth/login"
                  className="px-4 py-2 text-zinc-400 hover:text-white transition-colors"
                >
                  Sign in
                </Link>
                <Link
                  to="/auth/login"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 rounded-lg font-medium transition-colors"
                >
                  Get started
                </Link>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="pt-32 pb-20 px-4">
        <div className="max-w-4xl mx-auto text-center">
          <h1 className="text-5xl md:text-6xl font-bold mb-6 leading-tight">
            Scale your coaching
            <br />
            <span className="text-blue-400">without losing the personal touch</span>
          </h1>
          <p className="text-xl text-zinc-400 mb-8 max-w-2xl mx-auto">
            Automate client onboarding and program creation. Spend less time on 
            admin, more time coaching. Personalized programs in minutes, not hours.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              to="/auth/login"
              className="px-8 py-4 bg-blue-600 hover:bg-blue-500 rounded-xl font-semibold text-lg transition-colors"
            >
              Start free trial
            </Link>
            <a
              href="#how-it-works"
              className="px-8 py-4 text-zinc-400 hover:text-white font-semibold text-lg transition-colors"
            >
              See how it works →
            </a>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="py-20 px-4 bg-zinc-900/50">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-4">How it works</h2>
          <p className="text-zinc-400 text-center mb-12 max-w-2xl mx-auto">
            Three simple steps to transform your coaching workflow
          </p>

          <div className="grid md:grid-cols-3 gap-8">
            <StepCard
              number="1"
              title="Upload your templates"
              description="Add your existing workout programs, PDFs, and templates. These become the foundation for AI-generated personalized programs."
            />
            <StepCard
              number="2"
              title="Clients fill intake form"
              description="Share your custom intake link. Clients tell you their goals, limitations, and preferences before your first call."
            />
            <StepCard
              number="3"
              title="AI creates their program"
              description="After your consultation call, AI generates a personalized program based on everything: your templates, their intake, and your call notes."
            />
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">
            Everything you need to scale
          </h2>

          <div className="grid md:grid-cols-2 gap-6">
            <FeatureCard
              title="Custom intake forms"
              description="Get all the info you need before the first call. Fitness history, goals, schedule, equipment - everything."
              icon="📋"
            />
            <FeatureCard
              title="Built-in video calls"
              description="Consultation calls with automatic transcription. No third-party apps needed."
              icon="📹"
            />
            <FeatureCard
              title="AI program generation"
              description="Turn your templates + client data + call notes into personalized programs in minutes."
              icon="✨"
            />
            <FeatureCard
              title="Human-in-the-loop"
              description="Review and edit AI-generated programs before sending. You stay in control."
              icon="👤"
            />
            <FeatureCard
              title="One-click delivery"
              description="Send programs with payment links. Clients pay and download instantly."
              icon="📤"
            />
            <FeatureCard
              title="Pipeline management"
              description="Track every lead from intake to paid client. Never lose a prospect."
              icon="📊"
            />
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-4 bg-gradient-to-b from-zinc-900/50 to-zinc-950">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-4">
            Ready to scale your coaching?
          </h2>
          <p className="text-zinc-400 mb-8">
            Start your free trial today. No credit card required.
          </p>
          <Link
            to="/auth/login"
            className="inline-block px-8 py-4 bg-blue-600 hover:bg-blue-500 rounded-xl font-semibold text-lg transition-colors"
          >
            Get started for free
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-4 border-t border-zinc-800">
        <div className="max-w-6xl mx-auto flex items-center justify-between text-sm text-zinc-500">
          <p>© 2024 CoachesAssistant</p>
          <div className="flex gap-6">
            <a href="#" className="hover:text-white transition-colors">Privacy</a>
            <a href="#" className="hover:text-white transition-colors">Terms</a>
          </div>
        </div>
      </footer>
    </div>
  )
}

// =============================================================================
// Sub-components
// =============================================================================

function StepCard({
  number,
  title,
  description,
}: {
  number: string
  title: string
  description: string
}) {
  return (
    <div className="relative">
      <div className="text-7xl font-bold text-zinc-800 absolute -top-4 -left-2">
        {number}
      </div>
      <div className="relative pt-8">
        <h3 className="text-xl font-semibold mb-2">{title}</h3>
        <p className="text-zinc-400">{description}</p>
      </div>
    </div>
  )
}

function FeatureCard({
  title,
  description,
  icon,
}: {
  title: string
  description: string
  icon: string
}) {
  return (
    <div className="p-6 bg-zinc-900 border border-zinc-800 rounded-xl hover:border-zinc-700 transition-colors">
      <div className="text-3xl mb-4">{icon}</div>
      <h3 className="text-lg font-semibold mb-2">{title}</h3>
      <p className="text-zinc-400">{description}</p>
    </div>
  )
}
