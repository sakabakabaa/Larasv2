# Typed Data Layer (`src/data/api`)

All UI contexts and components read and mutate data exclusively through `api` exported by [src/data/api/index.ts](../src/data/api/index.ts). Direct `seedData` imports or raw `fetch(` calls outside `src/data/api` are blocked by [server/__tests__/dataLayerBoundary.test.ts](../server/__tests__/dataLayerBoundary.test.ts).

## Switching Between Real and Mock Modes

The data layer defaults to the real `/api/*` HTTP backend (`mode = 'real'`). Switch to the in-memory mock implementation using either:

1. **Build/env flag**: set `VITE_USE_MOCK_API=true` (or `VITE_MOCK_API=true`).
2. **URL query parameter** (evaluated on load / dynamically on calls):
   - `?mock=true` or `?mock=1` or `?mock=on`: in-memory mock with realistic 200 to 900 ms simulated latency in the browser.
   - `?mock=slow`: mock mode with fixed 3,000 ms delay to test loading states.
   - `?mock=offline`: mock mode that fails calls with `ApiError(code: 'OFFLINE', status: 0)`.
   - `?mock=error`: mock mode that fails calls with `ApiError(code: 'SERVER_ERROR', status: 500)`.
   - `?mock=conflict`: mock mode that fails calls with `ApiError(code: 'CONFLICT', status: 409)`.
   - `?mock=expired`: mock mode that fails calls with `ApiError(code: 'SESSION_EXPIRED', status: 401)`.
   - `?mock=false` or `?mock=off` or `?mock=0`: forces the real `/api/*` backend even when `VITE_USE_MOCK_API=true`.

In tests or dev scripts, `setMockConfigOverride(config)` from `src/data/api/config.ts` overrides mode, delay, and failure simulation without mutating `window.location`.

## Folder Map

- `src/data/api/index.ts`: Single public entrypoint (`api`, domain clients, `Result`/`AsyncState` helpers, `SwrCache`, `generateRequestId`, `subscribeAuthSync`, `setMemoryToken`, `getMemoryToken`).
- `src/data/api/types.ts`: Shared `Result<T>`, `AsyncState<T>`, `ApiError`, pagination (`PageParams`, `PageResult<T>`, `paginateArray`), and all 14 domain API interfaces.
- `src/data/api/config.ts`: `VITE_USE_MOCK_API` / `VITE_MOCK_API` and `?mock=` query-param parser.
- `src/data/api/http.ts`: HTTP `fetch` transport, bearer token memory store, `BroadcastChannel` auth sync, error normalization to `ApiError`.
- `src/data/api/cache.ts`: Lightweight stale-while-revalidate (`SwrCache`) store with key and prefix invalidation.
- `src/data/api/real/`: Real `/api/*` implementations split by domain (`auth`, `courses`, `roster`, `schedule`, `liveClass`, `builder`, `assignments`, `grading`, `gradebook`, `files`, `support`, `ai`, `analytics`, `audit`) plus `index.ts`.
- `src/data/api/mock/`: In-memory mock implementations using `src/data/seedData.ts`, idempotency cache keyed by `(action, requestId)`, and shared mutable state (`state.ts`) plus `index.ts`.
