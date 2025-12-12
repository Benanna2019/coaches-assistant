# Effect RPC with TanStack Router Example

This example demonstrates how Effect RPC provides a **clean, explicit boundary** 
between client and server code, compared to framework-integrated server functions.

## The Problem with Framework Server Functions

With `createServerFn` or similar patterns:
- The boundary between client and server is **implicit**
- Type safety depends on framework magic
- Error handling is ad-hoc
- No built-in streaming or middleware

## The Effect RPC Approach

Effect RPC provides:
- **Explicit schema contract** shared between client and server
- **End-to-end type safety** with runtime validation
- **Built-in streaming** support
- **Typed middleware** for auth, logging, etc.
- **Protocol agnostic** - HTTP, WebSocket, Worker, etc.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    SHARED (request.ts)                      │
│  - Schema definitions (User, Todo, etc.)                    │
│  - RPC Group definitions (what operations exist)            │
│  - Error schemas                                            │
└─────────────────────────────────────────────────────────────┘
                            │
           ┌────────────────┴────────────────┐
           ▼                                 ▼
┌─────────────────────┐           ┌─────────────────────┐
│   SERVER (handlers) │           │   CLIENT (hooks)    │
│  - RpcServer.layer  │           │  - RpcClient.make   │
│  - Business logic   │           │  - React hooks      │
│  - Database access  │           │  - UI components    │
└─────────────────────┘           └─────────────────────┘
```

## Files

1. `request.ts` - Shared schema contract
2. `handlers.ts` - Server-side RPC handlers  
3. `server.ts` - HTTP server setup (for standalone use)
4. `client.ts` - Client setup and React hooks
5. `tanstack-integration.tsx` - How to use with TanStack Router

