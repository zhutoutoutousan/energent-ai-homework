# ADR 0002 — Official API contract and vendored mock backend

## Context

The official brief ships a specific API contract and an official `mock-backend.mjs` (obfuscated,
MSW-based) that serves shared conversation fixtures and simulated live tasks. Earlier inferred-contract
wording is superseded: the app must speak the official endpoints, the flat event stream model, and
serve on port 3000 because the upstream fixture API only allows that origin.

Official endpoints implemented in `src/api/endpoints.ts`:

- `GET api/conversations` → `[{ id, title }]`
- `GET api/v1/shared/:conversation_id/messages?limit=&cursor=` → `{ events[], next_cursor,
  newer_cursor, has_more, has_more_newer, anchor_message_id }` (first request without cursor returns
  the newest page; `next_cursor` pages older; default limit 100, max 500)
- `GET api/v1/shared/:conversation_id/subagents/:call_id/messages` → `Event[]`
- `POST api/tasks { conversation_id?, scenario? }` → `{ task_id }`
- `POST api/tasks/:id/stop` → `204`
- `GET api/tasks/:id/events?last_event_id=` SSE, resumable via `Last-Event-ID` header or query

## Decision

- **Typed, lenient boundary.** `src/api/types.ts` validates every payload with zod. Wire events are a
  flat object `{ type, text, action?, tool_use_id?, visualization?, message_id, message_role,
  timestamp }` (`wireEventSchema` uses `.passthrough()` and normalizes nullish fields). Event `type`
  is validated as a non-empty string rather than a closed enum so new backend types never fail
  parsing; the UI simply ignores unknown types and actions.
- **Flat event stream → pure timeline builder.** No ad-hoc parsing in components. `timelineBuilder`
  converts wire events into a `TimelineItem` union, used identically for history pages, sub-agent
  transcripts and live streamed wire events:
  - render strictly in array order (wire timestamps are unreliable; timestamps only feed display
    metadata and durations);
  - `tool_action` / `tool_result` pair by `tool_use_id` as `<action>_completed` / `<action>_failed`,
    regardless of arrival order; `todo` results with a `plan` visualization become plan cards,
    `question` results become question cards, `present` results with a `file` visualization become
    output-file cards, `agent` actions/results become sub-agent cards;
  - user text strips `<system_instruction>` blocks and parses `<question_answers>` blocks into prior
    question cards;
  - unknown types, unknown actions and unknown visualization shapes are ignored (never crash, never
    render raw).
- **Visualizations parsed leniently.** `visualizations.ts` recognises `text`, `plan`, `question`,
  `file`, `command`, `files`; anything else returns `null`. Plan statuses map generously
  (`completed|complete|done`, `in_progress|active|running`, `failed|blocked|cancelled` → pending
  otherwise).
- **Draft conversations.** `/` mints a `draft_<uuid>` id (`src/lib/ids.ts`). Drafts have no shared
  history on the server, so `useConversationTimeline` disables the history query for ids starting with
  `draft_`. The first submit sends that id as `conversation_id` and the route becomes
  `/tasks/<id>`. On reload a draft id has no server history; persisted run overlays still hydrate.
- **Vendored mock backend, started before render.** `mock-backend.mjs` is kept byte-for-byte (only
  `mock-backend.d.mts` types it). `src/main.tsx` awaits `startMock()` in `finally` before mounting
  React, so the MSW service worker is serving before the first request and first render. If startup
  fails it logs and still renders (requests then hit the network and fail visibly).
- **Speed control and scenarios.** `main.tsx` reads `?mockSpeed=` (or `VITE_MOCK_SPEED`) and passes
  `{ speed }` to `startMock`, dividing every mock delay (values >= 1000 stream with zero delay). The
  composer exposes the scenarios (`happy`, `slow_start`, `burst`, `tool_error`, `drop`,
  `long_history`) and sends the chosen one as `scenario` on `POST api/tasks`.
- **CORS / fixture constraint.** Fixtures are fetched from `https://agent.api.dev.energent.ai` at
  startup and that host allows only the `http://localhost:3000` origin. Dev and preview are therefore
  pinned to port 3000 with `--strictPort`; `apiUrl()` builds same-origin `/api/*` URLs. History
  fetches and E2E history tests depend on the upstream fixture host being reachable.

## Alternatives rejected

- **Strict closed enums in the wire schema:** one new backend event type would reject whole pages; the
  brief explicitly says to ignore unknown types/actions.
- **Sorting events by timestamp:** timestamps on the wire are unreliable and can tie or go backwards;
  array order is the canonical order shared by history and live streams.
- **Hand-rolled fetch mocks (MSW handlers written in-repo):** the official mock backend is the source
  of truth for shared runs and task scenarios; reimplementing it would drift from the contract.
- **Proxying `/api` to the real host / changing ports:** upstream CORS only allows `localhost:3000`
  and there is no backend to deploy; same-origin MSW interception avoids CORS entirely and keeps the
  app runnable offline except for fixture fetches.
- **Editing `mock-backend.mjs` to fix timing or CORS issues:** it is a vendored official artifact;
  delays are controlled through the supported `speed` option instead.

## Consequences

- New backend event/visualization types degrade gracefully (ignored) and can be adopted by adding a
  builder branch + card without touching the wire parser.
- History rendering and live streaming cannot diverge because they share one builder and one card
  renderer.
- Shared-run history and E2E history tests have an external network dependency (upstream fixture
  API); the rest of the app (live mock tasks, scenarios, UI) runs locally once the mock starts.
- The main bundle ships the mock backend and MSW; acceptable for this deliverable, documented as a
  production gap (remove `startMock()` import for a real backend).
