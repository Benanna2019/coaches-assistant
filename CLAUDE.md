# CoachesAssistant - AI Agent Instructions

## Project Overview

This is a TanStack Start application using React 19, Vite 7, and Effect for typed functional programming with server-side capabilities.

## Tech Stack

- **Framework:** TanStack Start (React 19 + Vite 7)
- **Language:** TypeScript 5.7 with Effect
- **Styling:** Tailwind CSS 4 + tw-animate-css
- **Components:** shadcn/ui (add with `pnpx shadcn@latest add <component>`)
- **Linting/Formatting:** Biome
- **Testing:** Vitest + Testing Library
- **Package Manager:** pnpm

## Key Commands

```bash
pnpm dev           # Start dev server on port 3000
pnpm build         # Production build
pnpm test          # Run tests
pnpm typecheck     # TypeScript type checking
pnpm check         # Biome lint + format check
```

## Project Structure

- `src/routes/` - TanStack Router file-based routes
- `src/components/` - React components
- `src/lib/` - Utilities and helpers
- `src/data/` - Data files and constants

<!-- effect-solutions:start -->
## Effect Solutions Usage

The Effect Solutions CLI provides curated best practices and patterns for Effect TypeScript. Before working on Effect code, check if there's a relevant topic that covers your use case.

- `effect-solutions list` - List all available topics
- `effect-solutions show <slug...>` - Read one or more topics
- `effect-solutions search <term>` - Search topics by keyword

**Local Effect Source:** The Effect repository is cloned to `~/.local/share/effect-solutions/effect` for reference. Use this to explore APIs, find usage examples, and understand implementation details when the documentation isn't enough.
<!-- effect-solutions:end -->

## Effect + TanStack Start Integration

When using Effect with TanStack Start server functions:

1. **Server Functions:** Use `createServerFn` from `@tanstack/react-start` for server-side code
2. **Effect in Server Functions:** Run Effects using `Effect.runPromise` or `Effect.runSync` within server functions
3. **Error Handling:** Effect errors should be caught and transformed for client consumption
4. **Services:** Define Effect services/layers for database, external APIs, etc.

Example pattern:
```typescript
import { createServerFn } from '@tanstack/react-start'
import { Effect, pipe } from 'effect'

const myServerFn = createServerFn({ method: 'GET' })
  .handler(async () => {
    return Effect.runPromise(
      pipe(
        myEffect,
        Effect.catchAll((error) => Effect.succeed({ error: error.message }))
      )
    )
  })
```

