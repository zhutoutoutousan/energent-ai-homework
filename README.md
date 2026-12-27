Author: Owen Shao

# Energent.ai Task Page — Part 1.2 Implementation

A production-grade reconstruction of the Energent.ai **Task page** (React + strict TypeScript), built on
the **official API contract** and the **vendored official `mock-backend.mjs`**. It renders shared
conversation histories (including a 4,200+ message run), streams live agent runs over SSE with
resume/reconnect semantics, previews deliverables (including a lazy 3D viewer), and instruments the
three frontend metrics defined in the Part 1.1 product review (TTFP, Run Completion Rate + Resume
Integrity, INP p75) plus the LCP/CLS guardrails.

> **Measurement status.** All Part 1.1 metric start values for `app.energent.ai` remain **TBD** — they
> are not yet measured and nothing here estimates them. Numbers produced by this app's in-app metrics
> are **lab-measured on the mock backend, not app.energent.ai**.

## Overview

- **Task page shell:** task sidebar (`GET api/conversations`) with search and keyboard navigation, top
  bar with live run status, conversation timeline, composer with mock-scenario picker and Stop button,
  and a Run details panel (run status, deliverables, sub-agents, telemetry).
- **History and live runs share one renderer:** wire events from shared history and SSE frames from a
  live run are both turned into the same `TimelineItem` union by a pure builder, then merged and
  de-duplicated by id.
- **Resilient streaming:** an exactly-once SSE reducer (contiguous ids, out-of-order buffer, sticky
  terminal state), resume from the highest contiguous applied event id, exponential backoff, stall
  detection, local finalize on Stop, and persisted run overlays that re-attach after reload.
- **Rich cards:** user/assistant markdown bubbles, reasoning blocks, plan cards, interactive question
  cards, sub-agent cards (name + status + lazily fetched steps), tool activity rows, context-usage and
  compaction rows, error cards, and output-file cards with PNG and lazy three.js 3D previews.
- **In-app metrics:** `agent-vitals` event model with `performance.mark`/`measure`, double-rAF paint
  timing, persisted terminal-event dedupe, web-vitals INP filtered to the run-active window, a dev perf
  HUD and `window.__vitals` for lab scripts.

## Tech stack

| Area | Choice |
|---|---|
| Build / dev server | Vite 6 (`@vitejs/plugin-react`), ES2022 build target, manual vendor chunks |
| UI | React 19, React Router 7 (`/` and `/tasks/:conversationId`) |
| Language | TypeScript 5.8, `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`), CSS custom-property design tokens in `src/styles/tokens.css`, light/dark/system theme via `energent-ui-theme`, Open Sans + Outfit woff2 in `public/fonts` |
| Server state | TanStack Query 5 (`useQuery`, `useInfiniteQuery` for history paging) |
| Run state | Zustand 5 store for per-conversation runs, connections, question answers |
| Virtualization | `@tanstack/react-virtual` for the chat timeline (histories with 4,200+ messages) |
| API boundary | zod schemas in `src/api/types.ts`; fetch wrapper with timeouts, typed `ApiError` |
| Markdown | `marked` → DOMPurify strict allow-list → `highlight.js` (registered languages) with copy buttons |
| 3D viewer | `three` (WebGLRenderer, OrbitControls), lazy-loaded behind `React.lazy` + `Suspense` + `ErrorBoundary`; procedural preview because the CDN does not allow cross-origin reads |
| Mock backend | Vendored official `mock-backend.mjs` (MSW service worker under the hood; `public/mockServiceWorker.js`) |
| Metrics | `web-vitals` (attribution build) + custom `agentVitals` module |
| Tests | Vitest + Testing Library + fast-check (unit/property); Playwright (E2E); ESLint 9 strict type-checked config |

Node.js **>= 20.12** is required (`package.json` `engines`).

## Quick start & commands

```bash
npm ci
npm run dev        # http://localhost:3000
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on port **3000** (`--strictPort`) |
| `npm run build` | `tsc -b && vite build` |
| `npm run preview` | Serve `dist/` on port **3000** (`--strictPort`) |
| `npm run typecheck` | `tsc -b --pretty false` |
| `npm run lint` | `eslint .` (type-checked strict config) |
| `npm test` | `vitest run` (unit/property/component tests under `src/**`) |
| `npm run test:watch` | `vitest` watch mode |
| `npm run test:coverage` | `vitest run --coverage` (v8, text + html in `coverage/`) |
| `npm run e2e` | `playwright test` (needs a running app or starts one; see Testing) |
| `npm run e2e:report` | `playwright show-report` (opens `playwright-report/`) |
| `npm run e2e:videos:mp4` | `node scripts/convert-videos.mjs` (optional WebM → MP4 conversion) |

**Port 3000 note.** Both dev and preview use strict port 3000 because the upstream fixture API only
allows the `http://localhost:3000` origin (CORS). In shared lab setups port 3000 may already be served
by a preview server: reuse it rather than starting or killing the process, and Playwright's
`webServer` is configured to reuse an existing server locally (it starts `npm run dev` in CI, where the
port is free).

**Mock scenarios and speed.**

- The composer exposes the mock scenarios sent as `scenario` on `POST api/tasks`: `happy`,
  `slow_start`, `burst` (2,000 deltas / 2 s), `tool_error`, `drop` (stream drops after event 40),
  `long_history` (reordered + duplicate frames).
- Append `?mockSpeed=<n>` to the URL or set `VITE_MOCK_SPEED=<n>` to divide every mock delay
  (e.g. `http://localhost:3000/?mockSpeed=20`). Values >= 1000 stream with zero delay. The URL
  parameter wins over the env var.

**Environment variables** (read via `import.meta.env`, declared in `src/vite-env.d.ts`):

| Variable | Effect |
|---|---|
| `VITE_MOCK_SPEED` | Default divisor for mock-backend delays |
| `VITE_STALL_MS` | Stall threshold in ms for the run controller (default `8000`); a run with no frames for this long emits `run_stalled` and shows the stalled banner |
| `VITE_ENABLE_PERF_HUD` | Set to `1` to show the perf HUD in production builds (the HUD is always on in dev) |

## Architecture & request flow

```
index.html (pre-paint theme script)
  └─ src/main.tsx: startMock() → render(<QueryClientProvider><BrowserRouter><App/>)
       ├─ src/api/        client.ts, endpoints.ts, types.ts (zod), queries.ts (React Query hooks)
       ├─ src/features/events/  timelineTypes.ts, timelineBuilder.ts (pure), userText.ts, visualizations.ts
       ├─ src/features/run/     frameCodec.ts, streamClient.ts, streamReducer.ts (pure), runStore.ts,
       │                        runPersistence.ts, runController.ts
       ├─ src/features/chat/    ChatPanel, ChatTimeline (virtualized), Composer, renderChatItem, cards/*, mergeTimeline
       ├─ src/features/files/   kindMeta.ts, FilePreviewDialog.tsx, ModelViewer3D.tsx (lazy three.js)
       ├─ src/features/shell/   Sidebar, TopBar, DetailsPanel, ThemeToggle (+ ThemeCycleButton)
       ├─ src/features/perf/    PerfHud.tsx (dev / opt-in)
       ├─ src/metrics/          agentVitals.ts, webVitals.ts, index.ts
       ├─ src/app/              queryClient.ts, theme.ts
       └─ src/styles/           index.css (Tailwind v4 + tokens), tokens.css
```

**Data layer (`src/api`).** `endpoints.ts` is the only place HTTP paths live; every URL is same-origin
under `/api/`. `client.ts` wraps fetch with a 20 s timeout, abort linking, `{ detail }` error parsing,
and a typed `ApiError` (`NETWORK`, `TIMEOUT`, `ABORTED`, `HTTP`, `INVALID_JSON`, `INVALID_RESPONSE`;
retryable for network/timeout/malformed JSON/5xx/429/408). Responses are zod-validated; the wire event
schema is `.passthrough()` and lenient about unknown types/actions/fields. `queries.ts` exposes
`useConversations`, `useConversationHistory` (infinite query, page size 100, first page is newest,
`next_cursor` pages older) and `useSubagentEvents` (enabled only when a sub-agent card is expanded).
React Query retries once for retryable errors.

**Timeline (`src/features/events`).** A pure builder turns the flat wire event stream into an ordered
`TimelineItem` discriminated union (user, assistant, thinking, tool, plan, question, subagent, file,
error, context_usage, compacting). Rules: render in array order (wire timestamps are unreliable);
`tool_action`/`tool_result` pair by `tool_use_id` as `<action>_completed` / `_failed`; stable ids keyed
by message id + occurrence; unknown event types, actions and visualization shapes are ignored. User
text strips `<system_instruction>` blocks and parses `<question_answers>` blocks to attach answers to
earlier question cards. Visualizations parsed: `text`, `plan`, `question`, `file`, `command`, `files`.
The same builder is used for history pages (flattened oldest → newest), sub-agent transcripts and live
streamed wire events, so identical wire input renders identically everywhere. `mergeTimeline` combines
server history with local run overlays in stable order, deduping by id (server wins).

**Run engine (`src/features/run`).**

- `streamClient.ts` — fetch-stream SSE reader (`Accept: text/event-stream`, `cache: no-store`); resume
  cursor is sent both as `?last_event_id=` and the `Last-Event-ID` header. `lib/sse.ts` is an
  incremental WHATWG-subset parser (chunk-split safe).
- `frameCodec.ts` — decodes SSE frames (`text_delta`, `error`, `task_ended`, or a flat wire event);
  frames without a numeric id or with invalid JSON are dropped.
- `streamReducer.ts` — pure exactly-once reducer: ignore `id <= lastEventId`, buffer out-of-order
  frames, advance `lastEventId` only across the contiguous frontier, sticky terminal state
  (`task_ended` → `success`; `error` → `failed` + error item), `finalizeStreaming` clears streaming
  flags. Helpers: `hasAgentProgress`, `describeRunProgress`, `planProgress`.
- `runStore.ts` — Zustand store: runs, per-conversation run ids and active run pointer, connection
  state (`idle | connecting | open | reconnecting | stalled | closed`), pending first-progress tracking,
  locally stored question answers, hydration.
- `runPersistence.ts` — schema-versioned (v2) localStorage persistence (`energent:run:<id>`,
  `energent:active-run:<conv>`, `energent:conv-runs:<conv>`, capped at 12 runs per conversation;
  `energent:question-answers`), validated with the same zod schemas on read. Writes are best-effort.
- `runController.ts` — orchestrates submit → optimistic echo → `POST api/tasks` → ack (`submit_id`
  reconciled to `task_id`, `run_started`) → SSE attach. Frame application is coalesced (~16 ms) before
  publishing to the store and persisted on a 400 ms debounce so a 2,000-delta burst does not thrash
  localStorage. On transport failure: `stream_disconnect`, exponential backoff (400 ms base, 4 s cap),
  `stream_reconnect` + `run_resume_synced` on reopen. Stall watchdog (`VITE_STALL_MS`, default 8 s)
  emits `run_stalled`, aborts the attempt and surfaces the stalled banner with a manual reconnect. On
  reconnect/resume the cursor is always the **highest contiguous applied id** (never the server's
  position). A **404 on resume** (task no longer known to the server) finalizes the run as `failed`
  with error code `task_lost` and keeps the streamed items visible. **Stop** calls
  `POST api/tasks/:id/stop`, then finalizes as `cancelled` locally because the mock closes the stream
  without a terminal frame. Retry re-submits the stored prompt. After hydration, a persisted
  `running` run re-attaches automatically; `run_resume_begin`/`run_resume_synced` bracket the resync.

Run state machine (per run):

```
pending (optimistic echo, awaiting task_id)
   ├─ POST fails ──────────────► failed (submit_failed, retryable error item)
   ├─ user cancels while pending ─► cancelled
   └─ ack (task_id, run_started) ─► running
running
   ├─ task_ended frame ─────────► success (terminal, sticky)
   ├─ error frame ──────────────► failed + ErrorItem (terminal, sticky)
   ├─ Stop ─────────────────────► cancelled (local finalize)
   ├─ resume 404 ───────────────► failed (task_lost, streamed items kept)
   ├─ stream drop / stall ──────► reconnecting ──► running (resume from lastEventId)
   └─ pages reload with persisted state ─► hydrate → resume from lastEventId
```

**Metrics (`src/metrics`).** `AgentVitals` (framework-agnostic, no React) is the single owner of
timing. Durations come from `performance.mark`/`performance.measure`; paint events use double
`requestAnimationFrame`. Events are kept in a 500-entry ring buffer, exposed via subscribe,
`window.__vitals`, and a `CustomEvent('agent-vitals')` on `window`, and flushed (last 50) to
`localStorage` on tab hide. `webVitals.ts` wires `web-vitals/attribution` (INP only while a run is
active; LCP/CLS/TTFB always). `PerfHud` shows the live summary and raw event log in dev.

**UI (`src/features/chat`, `shell`, `files`).** `TaskPage` hosts sidebar + top bar + chat panel +
details panel. `ChatTimeline` virtualizes rows (`@tanstack/react-virtual`, overscan 8, dynamic
measurement), pins to the bottom while the user is following, shows a "Jump to latest" button when
scrolled away, and keeps scroll position anchored when older pages are prepended via
"Load earlier messages". `Composer` disables send while a run is active and swaps Send for Stop.
`DetailsPanel` lists deliverables (click to preview), sub-agents and live telemetry. `FilePreviewDialog`
shows PNGs via `<img>`, opens the lazy 3D viewer for STEP/3MF, and always links Open/Download to the
original delivery URL. Theme (`energent-ui-theme` = `light | dark | system`, same key as the live app)
is applied to `<html>` before first paint by an inline script in `index.html`.

## Assessment brief → how it is met

| Brief requirement | Implementation |
|---|---|
| Conversation list | `GET api/conversations` via `useConversations`; sidebar with search, keyboard navigation (Arrow keys, Home, End), active/live indicators, error retry and empty states; list re-fetched when a run starts or ends |
| Chat history: user/agent messages, question cards, plan cards, sub-agent cards, output files | Paged history (`GET api/v1/shared/:conversation_id/messages`, `limit=100`, cursor pagination, newest page first) rendered through the same timeline builder as live runs: markdown user/assistant bubbles, plan cards with per-step status and progress, interactive question cards (answers persisted locally, shared-run answers parsed from `<question_answers>`), sub-agent cards, tool rows, reasoning blocks, context-usage/compacting rows, output-file cards |
| Sub-agent card with name + status and lazy steps | Name/role/duration/status badge (`running`/`done`/`failed`) from the wire events; step transcript fetched only on first expand via `GET api/v1/shared/:conversation_id/subagents/:call_id/messages` and rendered with the same builder (nested sub-agents collapse to compact rows) |
| SSE streaming | `POST api/tasks` → `GET api/tasks/:id/events` fetch-stream SSE; `text_delta` appended incrementally, `task_ended`/`error` terminal frames, exactly-once ordered reducer with out-of-order buffering, resume via `last_event_id`/`Last-Event-ID`, backoff reconnect, stall detection, Stop, Retry |
| Very long histories | `@tanstack/react-virtual` timeline (only visible rows rendered, dynamic row measurement) + infinite-query paging ("Load earlier messages" with scroll anchoring); targets conversational runs with thousands of messages |
| 3D rendering | STEP/3MF deliverables open a dialog with a lazy-loaded three.js viewer (procedural preview geometry, orbit controls, resize handling, cleanup), behind `Suspense` + `ErrorBoundary` with fallback; viewer chunk is split out of the main bundle |
| Strict TypeScript + CI + tests | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, ESLint `strictTypeChecked` + `stylisticTypeChecked` + `no-unnecessary-condition`; GitHub Actions workflow with lint/typecheck, unit tests + build, and E2E jobs; Vitest + Testing Library + fast-check unit/property/component tests and Playwright E2E |
| Part 1.1 metrics in the app | `agentVitals` emits the review's exact event names (`task_submit`, `task_echo_paint`, `task_first_progress_paint`, `run_started`, `stream_disconnect`, `stream_reconnect`, `run_resume_synced`, `run_terminal`, `run_stalled`, `web_vitals`) with double-rAF paint measures, persisted `run_terminal` dedupe, and INP filtered to the run-active window; dev perf HUD + `window.__vitals` |
| Port 3000 + official mock backend | `dev`/`preview` are strict port 3000; `mock-backend.mjs` is vendored unmodified and started with `startMock()` before first render; `?mockSpeed=`/`VITE_MOCK_SPEED` speed control; scenario picker sends `scenario` on `POST api/tasks` |
| README requirements incl. product reviews | This README: author line, stack, run/test commands, product review summary, metrics reference, testing, CI, known gaps; `AGENTS.md` and `docs/decisions/` document working conventions and decisions |

## Product reviews

### Part 1.1 review — Energent.ai Task page (summary)

**What was reviewed.** The `app.energent.ai` Task page as a frontend engineer would assess it for an
agent product: product capabilities from public pages, task-page anatomy (composer with attachments,
Plan/No-Plan, Fast/Complex mode, `/compact`, skill picker; streaming run surface with multi-day cloud
jobs resumable across devices; outputs, Audit verification report and Projects), and the public
unauthenticated shell (Vite + React + Tailwind v4 SPA, `energent-ui-theme` persistence, PostHog with
bundled web-vitals, large preloaded vendor chunks including a spreadsheet engine, measured document
TTFB of 1.777 s and >= 4.44 MB compressed JS/CSS boot on the reviewer's network — directional
observations only). The review also compiled a 141-entry UI/UX benchmark across 7 categories and 124
source hosts to pressure-test the metric choice; its research files live with the Part 1.1 deliverable
(`energent-product-review.md`, `competitor-benchmark.csv`, `benchmark-synthesis.md`,
`benchmark-summary.json`, `analyze_benchmark.mjs`).

**Metrics selected** (frontend-owned, tied to a user decision, measurable in field and lab):

1. **Time to First Visible Progress (TTFP)** — submit click → first *painted* user-visible sign of
   agent activity (first streamed token, plan step or status chip); a.k.a. time to first subtask.
   Companion: **optimistic echo** (submit → user message + working indicator painted, target p75 ≤
   100 ms, no network).
2. **Run Completion Rate (client-observed) + Resume Integrity** — share of submitted runs that reach
   terminal success in the UI (excluding user cancel), counting runs that survive disconnects, tab
   backgrounding, reloads and cross-device resume; companions: 100% re-attach without duplication,
   time-to-resync p75 ≤ 5 s, silent-failure rate 0.
3. **INP p75 during active runs** — Interaction to Next Paint measured from first progress event to
   run end, per web.dev grading (≤ 200 ms good).
   Guardrails: **LCP p75 ≤ 2.5 s** (Slow 4G cold, mobile) and **CLS p75 ≤ 0.1**.

**Key findings / themes from the review and benchmark.**

- Leading agents **show the plan and tick it off** (plan/step/timeline shown in ~42% of benchmark
  entries; approval gates ~39%); streaming UI value hinges on the first visible subtask, not on model
  TTFT.
- **Runs outlive the tab**: multi-day resumable cloud jobs are Energent's differentiator, and a dead
  spinner or duplicated run after sleep/reload is a frontend-preventable trust failure.
- **Trust = inspectable intermediate work**; Energent's Audit report (claim-level re-derivation with
  lineage) is a differentiator to protect from INP/CLS regressions.
- Observability tools in the benchmark measure **server spans**, not what the user sees — the gap the
  three frontend metrics fill.

**Measurement protocol (Part 1.1 §3.3).** Playwright (Chromium) fixed script; desktop 1440×900 no CPU
throttle, mobile 390×844 DPR 3 with 4× CPU throttle; Slow 4G (400 ms RTT, 400 kbps) and unthrottled;
cold cache (fresh context) and warm cache; N = 10 runs per scenario; interactions during streaming
(type follow-up, click a timeline step, expand sources, press Stop once); collect via
`page.addInitScript` → `window.__vitals` → `page.evaluate`. Shared conversation runs are readable
without an account, so the read-only parts of the protocol can be run against them.

**Start values.** All Task-page start values in the Part 1.1 metric table are **TBD** — not yet
measured; nothing is estimated or invented. The app in this repository implements the instrumentation
(§ Metrics reference) so the protocol can be run; any figures observed here are **lab-measured on the
mock backend, not app.energent.ai**.

## Testing

Tests live under `src/**/*.test.{ts,tsx}` (Vitest) and `e2e/*.spec.ts` (Playwright), with shared
setup in `src/test/setup.ts`. Coverage areas:

| Layer | Tooling | Location / scope |
|---|---|---|
| Logic + property tests | Vitest (jsdom), fast-check | `src/**/*.test.ts` — SSE parser chunk-split invariance, stream reducer exactly-once/contiguous-id/permutation behaviour, timeline builder, mergeTimeline idempotence/dedupe, metrics summary, markdown XSS sanitization, run persistence schemas |
| Component tests | Vitest + Testing Library + jest-dom + user-event | `src/**/*.test.tsx` — cards (plan, question, sub-agent, file), chat panel/timeline/composer flows with mocked fetchers, sidebar, theme, run outcome notices |
| End-to-end | Playwright (`@playwright/test`), system Chrome (`channel: 'chrome'`) | `e2e/` — conversation list, shared history + "Load earlier", live run streaming, scenario flows (stall/reconnect, stop, error), sub-agent expansion, file preview, reload resume |

```bash
npm test                 # all Vitest tests (jsdom, setup in src/test/setup.ts)
npm run test:coverage    # v8 coverage, text + html in coverage/ (gitignored)
npm run e2e              # Playwright; reuses http://localhost:3000 if already serving
npm run e2e:report       # opens the HTML report in playwright-report/
```

**E2E details.** The app must be served at `http://localhost:3000` because the upstream fixture API
allows only that origin. Playwright's `webServer` reuses an existing server locally and starts
`npm run dev` when none is running (CI); in shared lab setups a preview server may already own port
3000, so E2E must not start or kill that port. Tests target system Chrome (`channel: 'chrome'`).
Videos are written to `test-results/` and the HTML report to `playwright-report/` — both gitignored.

**Video artifacts → MP4 (optional).** `npm run e2e:videos:mp4` runs `scripts/convert-videos.mjs` to
transcode recorded WebM videos from `test-results/` to MP4 for sharing. It requires `ffmpeg` on PATH
via `FFMPEG_PATH` or the `ffmpeg-static` package; without it, the recorded WebM files remain usable in
the HTML report.

**Test environment caveats.** History E2E tests depend on the public upstream fixture API
(`https://agent.api.dev.energent.ai`) being reachable — the mock backend fetches shared-run fixtures
at start. Vitest tests run without network access: pure logic is unit/property tested and component
tests stub the API layer rather than exercising the mock backend.

## Metrics reference

Implemented in `src/metrics/agentVitals.ts` (event model + `summarizeVitals`) and
`src/metrics/webVitals.ts` (web-vitals wiring). All events are plain objects
`{ name, ts, duration_ms?, submit_id?, run_id?, ...fields }`; durations are `performance.measure`
results rounded to 0.01 ms. `ts` is ordering-only.

| Event | When emitted | Key fields | Definition / what it's used for |
|---|---|---|---|
| `task_submit` | Top of the submit handler, synchronously before any await | `submit_id`, conversation, scenario | `performance.mark` at t0; start of optimistic echo and TTFP |
| `task_echo_paint` | Effect after the optimistic user message + working indicator commit; once per `submit_id` | `submit_id`, `duration_ms` | `duration_ms` = t0 → double-rAF paint of the optimistic echo (**optimistic echo**, target p75 ≤ 100 ms) |
| `task_first_progress_paint` | Effect once the active run is acknowledged and has any non-user timeline item painted; once per `submit_id` | `submit_id`, `run_id`, `duration_ms` | `duration_ms` = t0 → double-rAF paint of the first agent activity (**TTFP**) |
| `run_started` | Server ack with `task_id`; once per `run_id` | `submit_id`, `run_id`, conversation, scenario | Reconciles `submit_id` → `run_id`; starts the funnel and marks run start for run duration |
| `stream_disconnect` | Stream error that is not terminal and not a 404 (network drop, aborted attempt, server error, stall abort) | `run_id`, `attempt`, `reason` (`network`/`server`/`aborted`/`stalled`) | Marks disconnect time for reconnect duration; feeds resume-integrity counters |
| `stream_reconnect` | A reconnect attempt opens the stream after a disconnect | `run_id`, `attempt`, `duration_ms` | `duration_ms` = down time from `stream_disconnect` mark to reopen |
| `run_resume_synced` | First successful stream open after resume (reload / manual reconnect / attach) | `run_id`, `duration_ms`, `source` (`resume`/`reconnect`), `last_event_id`, `reconnects` | `duration_ms` = `run_resume_begin` mark → open (**time-to-resync**) |
| `run_terminal` | Terminal state reached (success, failed, cancelled); **once per `run_id` across reloads** | `run_id`, `outcome`, `artifact_opened`, `error_code?`, `duration_ms` | `duration_ms` = run start mark → terminal mark. Deduped with a persisted id set (`energent-vitals:terminal-ids`, capped at 200). Feeds **Run Completion Rate** (success / non-cancelled submitted runs). `artifact_opened` is part of the schema; the app currently emits `false` (see Known gaps) |
| `run_stalled` | No frame received for `VITE_STALL_MS` (default 8000 ms) while running | `run_id`, `silence_ms`, `threshold_ms` | Feeds **silent-failure rate** (every stall surfaces an actionable banner); counted per occurrence per run |
| `web_vitals` | web-vitals callbacks (`onINP`, `onLCP`, `onCLS`, `onTTFB`) | `metric`, `value`, `rating`, `run_active`, `in_run_window?`, `attribution?` | **INP** is recorded only while at least one run is active (`in_run_window: true`) with `reportAllChanges`; **LCP/CLS/TTFB** are guardrail values recorded per page load. `value` in ms for INP/LCP/TTFB, unitless for CLS |

Notes on the implementation:

- **Double-rAF paint probes** (`defaultRequestFrame`): two `requestAnimationFrame` callbacks before
  marking, so echo/TTFP measure painted pixels rather than React commits.
- **Dedupe:** `task_echo_paint` and `task_first_progress_paint` are once per `submit_id`;
  `run_started` once per `run_id`; `run_terminal` once per `run_id` even across reloads (persisted).
  `runController.onTerminal` guards terminal handling per controller instance.
- **Buffering / exposure:** 500-event in-memory ring buffer; `setSink()` hook for a future transport;
  `flush()` on `visibilitychange` (hidden) writes the last 50 events to
  `energent-vitals:last-events`; every event also dispatches a `CustomEvent('agent-vitals')` on
  `window`; the singleton is exposed as `window.__vitals` (`getEvents()`, `getSummary()`,
  `subscribe()`, `isRunActive()`).
- **Summary (`getSummary()` / `summarizeVitals`):** latest `ttfpMs`, `echoMs`, `inpMs`/`inpRating`,
  `lcpMs`, `cls`, `ttfbMs`, active run ids, `runsStarted`, `disconnects`, `reconnects`, `stalls`,
  `resyncs[]`, `terminals {success, failed, cancelled}`, `lastTerminal`, `runDurationsMs[]`.
  The dev perf HUD and the Details panel Telemetry section render this summary.
- **Demo/lab use:** append `?mockSpeed=<n>` to shorten mock delays; event timings from this app are
  lab measurements against the mock backend only.

## CI/CD

Workflow: `.github/workflows/ci.yml` (GitHub Actions).

- **Triggers:** `push` to `main` and `feat/**`; `pull_request`.
- **Permissions:** `contents: read`. **Concurrency:** one run per workflow+ref, `cancel-in-progress`.
- **Jobs:**
  1. `lint` — checkout, Node 20 with npm cache, `npm ci`, `npm run lint`, `npm run typecheck`.
  2. `test-build` — checkout, Node 20 with npm cache, `npm ci`, `npm test`, `npm run build`; uploads
     the production `dist/` as an artifact (7-day retention).
  3. `e2e` — needs `test-build`; `npm ci`; installs Chrome for Playwright
     (`npx playwright install --with-deps chrome`); `npm run e2e` (Playwright `webServer` starts
     `npm run dev` on port 3000, which is free on CI runners); uploads `test-results/` and
     `playwright-report/` with `if: always()` and 14-day retention.
- **Known CI caveat:** the mock backend fetches shared-run fixtures from the public upstream API at
  startup, so history E2E tests depend on that network endpoint being reachable from the runner. Lint,
  typecheck, unit/property tests and build have no network dependency beyond `npm ci`.

## Known gaps & limitations

- **Mock tasks live in page memory.** A hard reload or a second tab loses the mock task on the server
  side; the app resumes from the persisted watermark, receives a 404, and marks the run **interrupted**
  (`task_lost`) while keeping the streamed items visible. This is the intended handled path, not a
  silent failure.
- **Metrics are lab measurements only.** There is no analytics transport wired (`setSink` is unused);
  events live in memory + a localStorage snapshot. `run_terminal.artifact_opened` is emitted as
  `false` — opening a deliverable is not yet wired into terminal reporting, so "completion means the
  artifact opens" is approximated by terminal success in the app. All `app.energent.ai` baselines
  remain TBD.
- **Shared-run CDN lacks CORS.** STEP/3MF files cannot be fetched and parsed client-side, so the 3D
  viewer shows a procedural WebGL preview (clearly labelled) and Open/Download link to the original
  CDN URL. PNG previews use a plain `<img>`. Other file kinds have no inline preview.
- **Sub-agent transcripts only exist for shared runs.** Live and draft conversations get a handled
  404 message in the card; transcripts are fetched lazily on first expand only.
- **Question answers are stored locally** (`localStorage`, per item id) — the mock exposes no answer
  endpoint. Historical answers from shared runs are parsed from `<question_answers>` blocks.
- **Draft conversations (`draft_*`) have history disabled** and no server-side transcript; a draft id
  is minted for `/` and becomes the route conversation id after the first submit.
- **E2E network/origin constraints.** E2E targets `http://localhost:3000` (upstream CORS allow-list)
  and history tests need the upstream fixture API reachable.
- **Main bundle includes the vendored mock backend** (and MSW browser client) because `src/main.tsx`
  imports `startMock()` directly; the three.js viewer, markdown and highlight chunks are split out and
  the viewer chunk is only loaded on demand. A production deployment against a real backend would
  drop the `startMock()` import.
- **Composer attachments are disabled** (the official task contract has no upload endpoint); the
  attachment button is present but disabled with an explanatory title.
- **History pagination is older-only.** `newer_cursor` / `has_more_newer` are accepted by the schema
  but not used; "Load earlier messages" fetches older pages.
- **Markdown images are intentionally stripped** by the sanitizer allow-list (no `<img>`), which
  trades inline remote images for a smaller XSS surface.
- **Persistence limits:** 12 runs per conversation, 500 in-memory metric events, 200 persisted
  terminal ids, 600 memoized markdown renders; storage failures (quota/private mode) are ignored.

## Repo conventions

- **`AGENTS.md`** — how an agent or human builds, tests and submits here: repo map, commands, hard
  rules, test layout, PR/commit conventions, privacy gate checklist, parallel-worker file ownership,
  how to add a card type or metric event, troubleshooting.
- **`docs/decisions/`** — ADR-style decision records:
  - `0001-stack.md` — Vite 6 + React 19 + strict TS, Tailwind v4 tokens, routing, server vs run state,
    virtualization, zod boundary, markdown pipeline, lazy 3D viewer.
  - `0002-official-contract-and-mock-backend.md` — official endpoints, flat event model, lenient zod
    + pure timeline builder, draft ids, vendored mock backend + `startMock()`, scenarios, mock speed,
    CORS/fixture constraints.
  - `0003-sse-run-engine-and-metrics.md` — exactly-once contiguous-id reducer, resume cursor, backoff
    and stall detection, stop/404 handling, persistence, Part 1.1 metric events and paint timing.
  - `0004-testing-and-ci.md` — test pyramid, Chrome channel choice, `webServer` reuse, artifact
    locations, CI jobs and the upstream-fixture network dependency.
- **`.github/pull_request_template.md`** — What & why · How · Evidence · Agent workflow · Risk &
  rollback · Checklist.
