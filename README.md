Author: Owen Shao

# Energent.ai — Task page product review (Part 1.1) + Task page implementation (Part 1.2)

![Hub tour — the digital twin of how this was built](docs/media/hub-tour.gif)

A two-part deliverable for the Energent.ai Frontend Engineer assessment, built in one day by a team
of AI agents in parallel chats, steered by a human and mirrored live in a local hub.

| Part | What | Where |
|---|---|---|
| **Part 1.1** | Review of [app.energent.ai](https://app.energent.ai) focused on the Task page, three frontend metrics for an agent product, a **141-product UI/UX benchmark**, and how to implement/measure the metrics | this README (bottom half), `research/` |
| **Part 1.2** | A production-grade **Task page** (React 19 + strict TypeScript) on the official API contract and vendored `mock-backend.mjs`, instrumented with the three metrics | `src/`, `docs/decisions/`, this README (middle) |
| **How it was built** | Multi-chat agent team + local hub (the digital twin of the process), PR autonomy policy, QA closed loop, skills & hooks | `docs/process.md`, `docs/agent-workflow/` |

> **Measurement status.** Part 1.1 metric start values for `app.energent.ai` remain **TBD** — not yet
> measured, nothing estimated or invented. Numbers from the Part 1.2 app are **lab-measured on the
> mock backend**, not `app.energent.ai`. The app login not being accepted is expected; shared
> conversation runs are viewable read-only without an account.

---

## Showcase — the hub: a digital twin of how this was built

The work was run as a team of independent agent chats (Coordinator, Ground Truth, Assessment,
Product Manager, UX Research, Implementation, Repo & Delivery, QA — Break the App, Learning Lab)
with a local, read-only **hub** that mirrors the real state of the repository, PRs, issues and QA
rounds. It stays local-only by design.

![Hub — Overview](docs/media/hub-overview.png)
*Overview — one screen for status, live agents, PR autonomy and what needs a human.*

![Hub — Live agents](docs/media/hub-live-agents.png)
*Live agents — every role, its status and recent activity.*

![Hub — Backlog](docs/media/hub-backlog.png)
*Backlog — slice queue, claim ledger (which agent is touching which files, so parallel workers never collide) and the GitHub issue queue.*

![Hub — QA](docs/media/hub-qa.png)
*QA — the break-the-app loop: free scanner swarm results, open QA issues, closed-loop rounds.*

![Hub — Build](docs/media/hub-build.png)
*Build — API contract, stack, CI/CD, PR autonomy criteria and the decision log.*

---

## Demonstration — the Task page and how the three metrics are implemented

The Task page renders shared conversation histories and streams live agent runs over SSE with
resume/reconnect, previews deliverables (incl. a lazy 3D viewer), and instruments the three metrics
from Part 1.1: **TTFP** (time to first visible progress), **Run Completion Rate + Resume Integrity**
(client-observed), and **INP p75 during active runs**, plus LCP/CLS guardrails.

Run it locally: `npm install && npm run dev` (Vite on port 3000), or `npm run build && npm run preview`.
Open the dev perf HUD or inspect `window.__vitals.getSummary()` in the console; every event is also
dispatched as a `CustomEvent('agent-vitals')` on `window` and mirrored to `localStorage` on tab hide.

| Metric | How it is implemented | Where |
|---|---|---|
| **TTFP — time to first visible progress** | `task_submit` marks t0 synchronously at the top of the submit handler; `task_echo_paint` and `task_first_progress_paint` measure t0 → **double-rAF paint** (pixels, not React commits) of the optimistic echo and of the first non-user timeline item of the acknowledged run. Once per `submit_id`. | `src/metrics/agentVitals.ts`, task submit path in `src/features/chat/` |
| **Run Completion Rate + Resume Integrity** | `run_started` reconciles `submit_id → run_id`; `run_terminal` is emitted once per `run_id` **even across reloads** (persisted dedupe); `stream_disconnect` / `stream_reconnect` / `run_resume_synced` (with `last_event_id`, down time, reconnects) measure resume; `run_stalled` feeds silent-failure rate. Totals in `summarizeVitals()`. | `src/metrics/agentVitals.ts`, `src/features/run/` (SSE reducer, controller, persistence) |
| **INP p75 during active runs** | `web-vitals` attribution build; INP interactions are recorded only while at least one run is active (`run_active`, `in_run_window`), so idle browsing noise does not pollute the metric; rating included. LCP, CLS, TTFB captured as guardrails. | `src/metrics/webVitals.ts` |
| **Seeing it** | Dev perf HUD and the Details panel → Telemetry render `getSummary()` (latest TTFP, echo, INP, LCP, CLS, TTFB, runs started, disconnects, reconnects, stalls, resyncs, terminals, run durations). `?mockSpeed=<n>` shortens mock delays for repeatable lab runs. | `src/features/perf/PerfHud`, Details panel |

The SSE run engine underneath: contiguous-id exactly-once reducer, out-of-order buffer, sticky
terminal state, resume from the highest contiguous applied event id, exponential backoff, stall
detection, local finalize on Stop, and persisted overlays that re-attach after reload (see the
Architecture section below).

---

## Reasoning behind the three metrics

The Task page is a control panel for long-running, cloud-side agent jobs whose value is a trusted
artifact. Users judge it at three moments: *did something start?*, *did the run finish and survive
network loss?*, and *can I keep working while it streams?* The three metrics map one-to-one onto
those moments:

- **TTFP** catches the latency that matters most — perceived start — measured to the painted pixel
  (optimistic echo + first real progress), not to a React commit or a server ack. A run that "started"
  on the server but shows nothing is, to the user, not started.
- **Run Completion Rate + Resume Integrity** measures the outcome that defines an agent product:
  runs that reach a usable terminal state. Because long jobs span reloads and flaky networks,
  completion is only meaningful alongside resume integrity — disconnects, reconnects, resyncs and
  stalls — so the metric audits whether interruptions are survived rather than hidden.
- **INP p75 during active runs** isolates responsiveness exactly when the product is most stressed
  (streaming token/event bursts). Filtering to the run-active window avoids diluting the signal with
  idle interactions.
- **Guardrails** (LCP, CLS, TTFB) are monitored, not primary: they matter for first load but do not
  explain whether an agent run *worked*.

The 141-product benchmark drove the choice: leading agent products compete on streaming visibility,
resumability and staying responsive during output — and almost none measure them client-side.

---

## Future drift — when models change (e.g. GPT-10-class models)

Models will keep getting faster, more autonomous and longer-running; the metrics were chosen so they
survive that:

- **Still essential — TTFP.** Faster models do not remove the human's need for immediate feedback;
  longer autonomous planning actually raises the value of showing first visible progress early.
- **Still essential — Run Completion Rate + Resume Integrity.** More autonomy means longer runs with
  more failure modes (stalls, tool loops, multi-day jobs). Outcomes and resume integrity become *more*
  important, not less.
- **Needs to evolve — INP during active runs.** As runs become less chat-like (long quiet tool phases,
  background jobs), "interaction during active runs" needs segments (e.g. per-run-phase, per-view) and
  may shift weight toward "time to take over / steer" (stop, correct, answer a question) latency.
- **New metrics likely to matter** with GPT-10-class agents: *steering latency* (time to inject
  guidance into a running job), *audit trust latency* (time to verify an artifact),
  *handoff/continuity* (run survives device & context switches), *cost-to-first-trust* (steps until a
  trustworthy artifact).
- **What does not change:** measure client-observed reality (painted, persisted, resumed), dedupe
  across reloads, and keep the event model plain and sink-agnostic (`setSink`) so a future transport
  or backend can collect the same facts.

---

## Agent workflow — skills, hooks and the QA loop

- `docs/agent-workflow/SKILL.md` — sanitized workflow skill: roles, loop, PR autonomy rules, QA loop.
- `docs/agent-workflow/hooks.json` — sanitized hook wiring that connects agents to gates: privacy
  gate and claim gate on Bash, hub consistency check after edits, team-state injection before each
  prompt, plus the scheduled QA-round automation.
- `docs/process.md` — the process document.
- QA closed loop: free scanner swarm + adversarial Playwright probing → GitHub issues (`qa`,
  `qa/<type>`, `sev:*`, `src:*`, milestone per round) → fixes with `Fixes #N` → re-verify next round.

---

# Part 1.2 — Task page implementation (full technical README)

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


---

# Part 1.1 — Product review (full review)

Part 1.1 deliverable: a review of [app.energent.ai](https://app.energent.ai) focused on the Task
page, three frontend metrics for an agent product, how to implement/measure them, and where
implemented in project 1.2.

> **Measurement status.** I could not create an account in this session, so the Task-page start
> values in the metric table are marked **TBD** — the exact run protocol to capture them is in §4.
> Nothing is estimated or invented. Pre-login shell figures that were measured are reported
> separately in §1.3. Project 1.2 is not yet present in this workspace; §5 describes the drop-in
> implementation.

Deeper material:
- `research/energent-product-review.md` — full product notes, stack evidence, event model, lab protocol
- `research/competitor-benchmark.csv` — **141-product UI/UX benchmark** (7 categories, 125 source hosts)
- `research/benchmark-synthesis.md` — what the 141 products do best and how it shaped the metrics
- `research/benchmark-summary.json` + `research/analyze_benchmark.mjs` — reproducible stats
- `docs/process.md` — how this workspace was run (roles, collaboration model, verification program, decision log)

---

## 1. What the product is and how I reviewed it

### 1.1 Product summary
Energent.ai (Cambio Corp) is an AI data-analysis and quality-control agent: model-agnostic,
multi-step, long-running cloud jobs with exports (XLSX, DOCX, PPTX, PDF, HTML), engineering
formats (DXF/DWG/STEP, scans, G-code, BOM), benchmarks (DABstep 94.4% #1, OfficeQA), and an
**Audit** feature where an independent fresh-context agent re-derives figures into a two-panel
report (claim-marked original + verification notes, green/gold/red) with a lineage map.

### 1.2 Task page anatomy (from homepage, `llms.txt`, `/en/highlights`, `/en/data-analytics`)
- **Composer:** prompt + file/URL attachments, **Plan / No-Plan** toggle, **Fast / Complex** mode,
  `/compact` session summarisation, voice transcription, **Skill picker** (Featured / Saved /
  Gallery, file templates), Memory toggle.
- **Run surface:** streaming agent activity; **multi-day cloud jobs resumable across devices**;
  background/notifications.
- **Outputs & trust:** exports; **Audit** (independent verification + lineage map); **Projects**
  (shared file workspace across chats); team workspaces.

This makes the Task page a control panel for long-running, streaming, server-side jobs whose value
is a trustworthy artifact. Three moments decide whether users trust it: submit → first visible
activity; submit → run reaches a usable terminal state (surviving reloads/network loss);
staying interactive while output streams.

### 1.3 Technical observations (public shell, unauthenticated)
- Vite + React + Tailwind v4 SPA, ES2022, inline browser gate (Chrome/Edge 111+, Safari 16.4+,
  Firefox 128+); theme in `localStorage` key `energent-ui-theme`; **PostHog already ships with
  bundled web-vitals** (`vendor-analytics` chunk; HTML comment documents a PostHog web-vitals
  `Array.prototype.at()` boot-crash workaround).
- Preloaded at boot: entry bundle **1.76 MB** compressed + vendor-react 272 KB + vendor-analytics
  67 KB + vendor-univerjs **≥2.05 MB** (spreadsheet engine; download incomplete after 90 s on this
  network) + vendor-motion 44 KB + vendor-docx 136 KB + 114 KB CSS → **≥4.44 MB compressed**
  before any agent output. Hashed assets are `Cache-Control: immutable` (repeat visits fast; cold
  visits pay full cost).
- Measured 2026-12-27 from this machine (Windows 11, Shanghai network, unthrottled, curl):
  document **TTFB 1.777 s** (TLS handshake 1.334 s), HTML 14,793 bytes. Directional only.

---

## 2. The ~3 most important metrics for an agent product, from a frontend perspective

Selection criteria: shaped by frontend code; specific to agent products (long-running, streaming,
unreliable, multi-step); tied to a user decision (wait / retry / abandon / trust); measurable in
field and lab; implementable in project 1.2.

### Metric 1 — Time to First Visible Progress (TTFP), a.k.a. time to first subtask
**Submit click → first *painted* user-visible sign of agent activity** (first streamed token, plan
step, or status chip such as "Reading file…" / "Planning…").
- Perceived latency of streaming UIs is dominated by time-to-first-output (reading speed ≈ 5–6
  tok/s is slower than generation), but for *agents* the first event is a plan/subtask/status, so
  the right event is **time to first subtask**, not model TTFT.
- TTFT is server-side and invisible; TTFP spans network + first chunk + React commit + paint —
  the full path the frontend owns.
- Anchors: ~0.1 s instant, ~1 s flow preserved, ~10 s attention lost (Nielsen); Core Web Vitals
  "good" boundary 2.5 s.
- Companion: **optimistic echo** = submit → user message + working indicator painted locally
  (should be ≤100 ms, no network).

### Metric 2 — Run Completion Rate (client-observed) + Resume Integrity
**Share of submitted runs that reach terminal success in the UI with the deliverable openable**,
counting runs that survive stream disconnects, tab backgrounding, reloads and cross-device resume
(excluding user cancel).
- Task success/reliability is the #1 agent KPI (industry practice ~90% single-step, ~80%
  multi-step, run error rate <2%).
- Energent's differentiator is multi-day cloud jobs resumable on any device. A dead spinner or a
  duplicated run after laptop sleep destroys trust in audited deliverables and wastes hours of
  cloud compute — a failure created, and preventable, only in the frontend (SSE reconnect with
  backoff, idempotent `run_id` reconciliation, resumable state).
- "Completion" means the artifact opens, not merely that a stream ended.
- Companions: **resume integrity** (100% re-attach without duplication; time-to-resync p75 ≤5 s),
  **silent-failure rate = 0** (every stall shows an actionable state).

### Metric 3 — INP p75 during active runs (Interaction to Next Paint)
**INP measured from first progress event to run end**, p75 per web.dev methodology.
- While markdown, tables, charts, embedded spreadsheets (Univer is preloaded) and the two-panel
  Audit report stream in, users type follow-ups, scroll steps, expand claims and press **Stop**.
  Stop being unresponsive during a runaway cloud job is a cost and trust incident.
- INP is the Core Web Vital for responsiveness (replaced FID): ≤200 ms good, ≤500 ms needs
  improvement, >500 ms poor, graded at p75. Attribute to the run-active window; field-measurable
  via the `web-vitals` attribution build.

### Guardrails
- **LCP p75 ≤ 2.5 s** on Slow-4G cold cache (given the ≥4.44 MB JS-bound boot, this is the
  most at-risk web vital).
- **CLS p75 ≤ 0.1** — streaming must not shift the Stop button or composer.

### Considered, not primary
Raw TTFT / tokens-per-second (server-side, invisible), total run duration (task complexity, not
frontend), TBT (lab proxy only; INP is the field equivalent), cost per task (business KPI),
session error-free rate (coarse, overlaps Metric 2), abandonment-while-running (outcome indicator
driven by Metrics 1–3).

---

## 3. How I would implement and measure them in engineering practice

### 3.1 One client module, `performance.mark` timeline, keyed by `run_id`
| Event | Trigger | Used for |
|---|---|---|
| `task_submit` | submit handler entry (t0) | start of TTFP |
| `task_echo_paint` | double-rAF after optimistic message + working state commit | optimistic echo |
| `task_first_progress_paint` | first streamed token / plan step / status chip **painted** (double rAF) | TTFP = this − t0 |
| `run_started` | server ack with `run_id` (reconcile client `submit_id`) | funnel |
| `stream_disconnect` / `stream_reconnect` | transport error, successful reopen | resume integrity |
| `run_resume_synced` | state re-fetched after reload/offline matches server | time-to-resync |
| `run_terminal` | `{outcome: success\|failed\|cancelled, artifact_opened}` once per `run_id` | completion rate |
| `run_stalled` | no event for X s, no error UI | silent-failure rate |
| `web_vitals` | `onLCP/onINP/onCLS/onTTFB` (attribution build) | INP/LCP/CLS |

Rules: double-rAF (or paint observer + rAF) so you measure painted UI, not commit; dedupe terminal
events by `run_id`; filter INP to the run-active window; buffer events until the analytics SDK is
ready and flush on `visibilitychange`.

### 3.2 Field (RUM)
- **`web-vitals` library (attribution build) + PostHog** — already shipped in the app
  (`vendor-analytics`, bundled web-vitals). Emit a first-class `agent_vitals` event with
  `duration_ms, run_id, mode (Fast/Complex), plan_enabled, attachment_count, device_class,
  connection effectiveType, cache proxy (transferSize == 0), app_version`.
- **Sampling:** 100% of run-level events (low volume, high value); web-vitals fires once per
  page load per metric anyway.
- **Aggregation:** p50/p75/p95 per segment per day. p75 for web vitals (Google standard), p95 for
  completion/latency alerts; alert when p95 > 3× p50; run error rate >5% with ≥100 runs/hour;
  error budget counted in runs.
- **Dashboards:** TTFP distribution by mode/device; run funnel submitted → first progress →
  terminal(success) with disconnect/resume counters; INP p75 timeline for active runs + top
  attribution targets.

### 3.3 Lab (synthetic, repeatable) — the protocol behind the table
- **Tooling:** Playwright (Chromium) driving a fixed script; DevTools performance panel +
  Lighthouse as cross-checks (Lighthouse cannot measure INP — TBT is only a proxy).
- **Devices:** desktop 1440×900 DPR 1 no CPU throttle; mobile 390×844 DPR 3 with 4× CPU throttle.
- **Network limits (CDP `Network.emulateNetworkConditions`):** Slow 4G = 400 ms RTT, 400 kbps
  down/up; optional Fast 3G = 150 ms RTT, 1.6 Mbps down / 750 kbps up; unthrottled reference.
- **Cache:** cold = fresh `browser.newContext()` (no cache, no SW); warm = second navigation in a
  reused profile after first load settles.
- **Fixed task:** sign in → Task page → attach ~1 MB CSV → "Profile this dataset and produce a
  summary table + chart" in Complex mode → during streaming: type follow-up, click a timeline
  step, expand a source, press Stop on one scenario.
- **Runs:** N = 10 per scenario (cold/warm × Slow 4G, desktop and mobile) for TTFP/LCP/INP; report
  median, p75, min–max. Completion: N = 10 per fault scenario — baseline, offline 5 s mid-stream,
  reload mid-run, second tab, resume in a fresh browser profile. Collect measures via
  `page.addInitScript` → `window.__vitals` → `page.evaluate`.

---

## 4. Metric table (assignment output)

| Metric | Why it is important here | How it is measured (tool, device, network speed limit, cache, number of runs) | Start value | Target |
|---|---|---|---|---|
| **Time to First Visible Progress (TTFP)** — submit → first painted agent activity (token / plan step / status chip) | Agent runs are silent for seconds; Energent runs long multi-step cloud jobs, so the first visible subtask is what prevents retry/abandon. Covers network + first chunk + render/paint, not just model TTFT. | **Field:** `performance.mark` + double-rAF paint; `web-vitals`; PostHog (already bundled). **Lab:** Playwright + Chromium CDP; desktop 1440×900, no CPU throttle; Slow 4G 400 ms RTT / 400 kbps down/up; cold cache (fresh context) and warm cache (reused profile); **N = 10 runs** per scenario; fixed task: 1 MB CSV + Complex-mode prompt. Report p50/p75/p95. | **TBD** — protocol above (requires app account) | p75 ≤ 1.0 s desktop broadband warm; ≤ 2.5 s Slow 4G cold; optimistic echo p75 ≤ 100 ms |
| **Run Completion Rate (client-observed) + Resume Integrity** — % of submitted runs reaching terminal success with deliverable openable; reload/offline re-attach without duplicate | Task success is the #1 agent outcome metric. Energent's multi-day jobs resumable across devices die silently if the client fails to re-attach; a dead spinner or duplicated run wastes hours of compute and breaks trust in auditable deliverables. | **Field:** funnel `task_submit → run_started → run_terminal{success,failed,cancelled}` deduped by `run_id`, plus `stream_disconnect/reconnect`, `run_resume_synced` in PostHog; p50/p95 resync; alert if run error rate >5% with ≥100 runs/h. **Lab:** Playwright fault injection, **N = 10 runs per scenario**: baseline; offline 5 s mid-stream; reload mid-run; second tab; resume in fresh browser profile; desktop 1440×900 + mobile 390×844 4× CPU; Slow 4G; cold cache. | **TBD** | ≥ 98% of non-cancelled runs reach terminal success in client; 100% reload/offline re-attach, 0 duplicates; time-to-resync p75 ≤ 5 s; silent-failure rate 0 |
| **INP p75 during active runs** — Interaction to Next Paint from first progress event to run end | Streaming markdown, tables, charts, embedded spreadsheets (Univer) and the Audit report run on the main thread while users type follow-ups, scroll steps, inspect claims or press Stop. Unresponsive Stop on a runaway job = cost + trust incident. | **Field:** `web-vitals` `onINP` (attribution) filtered to the run-active window → PostHog; p75 per web.dev. **Lab:** scripted interactions during a 30 s streaming run (type in composer, click timeline step, expand sources, Stop); desktop 1440×900 unthrottled + mobile 390×844 4× CPU; Slow 4G and unthrottled; warm cache; **N = 10 runs**; Lighthouse TBT as proxy cross-check. | **TBD** | p75 ≤ 200 ms (Core Web Vitals "good"), desktop and mid-tier mobile, during active streaming |
| *Guardrail:* **LCP p75** of Task page initial load | Public shell already shows 1.78 s document TTFB and ≥4.44 MB compressed boot JS/CSS from this network → JS-bound LCP risk on throttled mobile. | Playwright cold context, Slow 4G, mobile 390×844 4× CPU, **N = 10**; field via `onLCP` → PostHog. | **TBD** (shell TTFB 1.777 s measured) | p75 ≤ 2.5 s Slow 4G mobile cold; CLS p75 ≤ 0.1 |

Targets are anchored in Core Web Vitals ("good" at p75: LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1),
Nielsen response-time limits (0.1/1/10 s), and agent-KPI practice (success ~90%/80%, run error
rate <2%, p95 > 3× p50 alerting).

---

## 5. Implementation in project 1.2 (status)

`D:\energent-ai` currently contains only this review and research; the project from 1.2 has not
been added yet, so implementation is pending its arrival. Drop-in plan:
1. `agentVitals` module (framework-agnostic event model from §3.1, `performance.mark` + double-rAF,
   idempotent `run_id`).
2. Streaming run state machine with SSE reconnect (exponential backoff), server snapshot
   reconciliation after reload, resumable run store.
3. Rendering budget: rAF-batched token flush, per-block memoised markdown, virtualised timeline,
   lazy-load heavy viewers; composer/Stop outside re-rendered subtrees.
4. Playwright harness implementing §3.3 with p50/p75/p95 report — baseline before, re-measure after.

---

## 6. Research appendix — 141-product UI/UX benchmark

To pressure-test the metric choice, I compiled **141 similar products** across 7 categories
(32 AI data-analysis & analytics assistants, 28 workflow automation & agent builders,
21 general-purpose AI agent workspaces, 18 coding agents & IDE agent panels, 15 browser &
computer-use agents, 15 AI task & project management, 12 agent observability & eval tools) from
125 source hosts; 48 high / 86 medium / 7 low confidence; 149 raw rows with 8 same-product
duplicates merged across categories; Energent excluded. Dataset:
`research/competitor-benchmark.csv`. Reproduce stats with `node research/analyze_benchmark.mjs`.

Key pattern frequencies (keyword classification, approximate): templates/gallery 66% · artifacts
& exports 52% · **plan/step/timeline shown 44%** · **approval gate / human-in-the-loop 38%** ·
streaming 21% · **background / long-running 26%** · **verification / audit 19%** · memory 15% ·
cost transparency 13% · citations/sources 12% · pause/resume/steer 10% · mobile: 60 native app,
43 responsive-web-only.

What the benchmark says about the best approach (details in `research/benchmark-synthesis.md`):
- **Show the plan, tick it off** is the norm among leading agents (Devin checklist, Kiro tasks.md,
  Replit plan gate → step cards, Cline Plan/Act, Fellou editable plan mid-run, Hex/Deepnote plan
  + sequential cells).
- **Runs outlive the tab**: Manus Cloud Computer, Genspark, Sourcegraph Amp, Claude Code Remote
  Control, Microsoft 365 Cowork, Trigger.dev idempotency/long waits, LangGraph checkpoints,
  Temporal event history — peers invest exactly where Energent's multi-day jobs promise sits.
- **Trust = inspectable intermediate work** (SQL/code visible, PR review; closest to Energent's
  Audit are Meta Muse's separate Sentinel supervising agent and MiniMax's verifier role). No peer
  presents a claim-level, colour-coded re-derivation report with a lineage map — a differentiator
  to protect from INP/CLS regressions.
- **Observability tools measure server spans** (latency percentiles, tokens, cost, evals; Datadog
  adds RUM session correlation) — none measures what the user actually sees (first visible
  progress, client-observed completion, interaction responsiveness during streaming). That gap is
  exactly the frontend-owned, three-metric set above.

