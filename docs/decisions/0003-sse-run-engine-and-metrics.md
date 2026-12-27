# ADR 0003 — SSE run engine and Part 1.1 metrics

## Context

Agent runs stream over `GET api/tasks/:id/events` with 1-based increasing SSE ids. Connections drop,
frames can arrive out of order or duplicated, users reload mid-run or open a second tab, and runs can
stall silently. The Part 1.1 review defines three frontend metrics (TTFP, Run Completion Rate + Resume
Integrity, INP p75) plus LCP/CLS guardrails that the app must instrument. The frontend owns the
visible outcome: a dead spinner, duplicated output or an unresponsive Stop is a trust failure.

## Decision

- **Exactly-once contiguous-id reducer.** `streamReducer.applyStreamFrame` (pure):
  - ignore frames with `id <= lastEventId` (duplicates);
  - buffer frames ahead of the frontier; advance `lastEventId` and apply only while `lastEventId + 1`
    is present (`lastEventId` = highest **contiguous** applied id);
  - terminal state is sticky: once `task_ended` (→ `success`) or `error` (→ `failed` + `ErrorItem`)
    is applied, later frames are ignored and the buffer is dropped;
  - unknown frames are dropped in `frameCodec` (no numeric id / invalid JSON / unrecognised payload).
- **Resume cursor is the client watermark.** Reconnects send `last_event_id = lastEventId` as both
  query parameter and `Last-Event-ID` header (`streamClient.ts`). The server's own position is never
  trusted as the cursor, because it can be ahead of what the browser has painted/applied.
- **Reconnect with exponential backoff + stall detection.** Transport failures that are not terminal
  and not 404 emit `stream_disconnect`, set connection state `reconnecting`, and retry with backoff
  (400 ms base, doubling, 4 s cap). A stall watchdog (`VITE_STALL_MS`, default 8000 ms) aborts the
  attempt when no frame arrives, emits `run_stalled`, and shows an actionable stalled banner with
  "Reconnect now" and Stop. Successful reopen emits `stream_reconnect` (and `run_resume_synced` with
  `source: reconnect`). Frames are coalesced (~16 ms) before store publishes and persisted on a 400 ms
  debounce so a 2,000-delta burst never thrashes React or localStorage.
- **404 on resume → interrupted, not lost data.** The mock keeps tasks in page memory; after reload or
  in another tab the server returns 404. The controller finalizes the run as `failed` with
  `errorCode: 'task_lost'`, keeps all streamed items, and renders the "Run interrupted" outcome card
  with Retry. This is a handled state, never a silent spinner.
- **Stop finalizes locally.** `POST api/tasks/:id/stop` asks the server to stop; the mock closes the
  stream without a terminal event, so the controller finalizes the run as `cancelled` locally
  (pending submits are aborted locally and never attach a stream). Late frames are ignored once
  terminal.
- **Persistence and re-attach.** Runs are persisted per run (`energent:run:<id>`, schema version 2,
  validated with the same zod schemas), with an active-run pointer per conversation and a capped list
  of run ids (12). On mount, `hydrateConversation` loads overlays and the controller re-attaches a
  persisted `running` run from its stored contiguous `lastEventId`. Question answers are also stored
  locally (`energent:question-answers`) since the contract has no answer endpoint.
- **Part 1.1 metric events (exact names).** `task_submit`, `task_echo_paint`,
  `task_first_progress_paint`, `run_started`, `stream_disconnect`, `stream_reconnect`,
  `run_resume_synced`, `run_terminal`, `run_stalled`, `web_vitals`.
  - **Paint measures use double `requestAnimationFrame`** (`task_echo_paint` after the optimistic
    user message + working indicator commit; `task_first_progress_paint` after the first non-user
    timeline item paints) so durations reflect painted UI, not React commits.
  - **Durations come from `performance.mark`/`measure`** (submit → echo, submit → first progress,
    run_started → terminal, disconnect → reconnect, resume_begin → resume open), never `Date.now()`
    across awaits.
  - **`run_terminal` is deduped once per `run_id` across reloads** using a persisted id set
    (`energent-vitals:terminal-ids`, capped at 200); outcomes are `success | failed | cancelled`.
  - **INP is filtered to the run-active window**: `webVitals.ts` records `onINP` (reportAllChanges)
    only while `agentVitals.isRunActive()`; LCP/CLS/TTFB are recorded as guardrails on every load
    (`web-vitals/attribution`).
  - Events are buffered (500), exposed via `window.__vitals`, `CustomEvent('agent-vitals')` and a
    dev/opt-in perf HUD, and flushed (last 50) to localStorage on `visibilitychange`.

## Alternatives rejected

- **Native `EventSource`:** cannot set the `Last-Event-ID` header explicitly alongside a query cursor,
  cannot be aborted cleanly with an `AbortSignal` per attempt, and hides non-2xx status/body (needed
  to distinguish 404 task-lost from transient errors). A fetch-stream reader plus a small SSE parser
  gives full control and is property-testable across chunk splits.
- **Applying frames as they arrive without a contiguous frontier:** out-of-order or duplicate frames
  would corrupt the transcript or double-apply deltas; the buffer guarantees exactly-once ordered
  output and a safe resume cursor.
- **Trusting the server's position or re-fetching a snapshot on reconnect:** the contract offers
  `last_event_id` resume, not a snapshot endpoint; re-fetching whole transcripts would duplicate
  content and lose the paint-stable timeline.
- **Auto-retrying 404s or clearing the run on 404:** the streamed output is user-visible work; it must
  stay on screen with an explicit interrupted state.
- **Firing `run_terminal` per page session without persistence:** a reload around the terminal event
  would double-count completion; persisted dedupe keeps the completion-rate funnel exact per run.
- **Measuring TTFP on commit (`useEffect` alone) or on first SSE byte:** commit timings understate
  what users see and byte arrival ignores render/paint cost, which is the frontend-owned part.

## Consequences

- The reducer and SSE parser are pure modules, suitable for fast property tests (permutation
  invariance, idempotence, chunk-split invariance) without timers or a browser.
- Terminal handling, 404 interruption and stop are explicit states with visible UI; any failure path
  produces an actionable state (or a persistent error item).
- Lab metrics are meaningful on the mock backend, but no analytics transport is wired: events stay
  in memory/localStorage, `run_terminal.artifact_opened` is currently always `false`, and no
  `app.energent.ai` baseline exists yet (all TBD in Part 1.1).
- Persisted overlays are schema-versioned; changing the item shapes requires bumping
  `SCHEMA_VERSION` and accepting that old overlays fail closed (ignored).
