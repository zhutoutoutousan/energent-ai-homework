# Understanding log — Energent.ai Task page

Author: Owen Shao

Purpose: this is not course notes. It is a record of what the engineer understands about the Part 1.1 review and the Part 1.2 build — a re-enactment of the reasoning so a reviewer can check it: what was built, why this way, how it works, and what a probing interviewer could ask.

## How this workspace works

- **Three streams.**
  1. **Part 1.1 — product review (delivered).** Energent.ai Task page review, a 141-product UI/UX benchmark, and the three-metric design with a measurement protocol.
  2. **Part 1.2 — implementation (delivered).** A React + strict TypeScript Task page built from scratch in an isolated worktree, shipped as small vertical-slice PRs.

> **Status note (2026-12-27, shipped).** This log was written as work landed. Entries dated mid-build describe the state at that moment (e.g. "in progress", "not yet wired"); everything listed as planned there — UI components, MSW-backed mock, tests, CI workflow, run controller — is now in the repository on `main`.
  3. **Learning stream (this log).** Captures the engineer's own understanding as work lands. Raw study notes stay private and local; this sanitized log ships with the deliverable.
- **One canon.** A single canonical requirements/decisions text owned by one coordinating chat. Other chats read it and submit proposals; only accepted proposals change it. Nothing is canonical until written there.
- **Adversarial verification gate.** No PR is merge-ready until it survives hostile review — front-end security, pressure/fault injection, edge-case state invariants — or findings are triaged with a dated decision.
- **Why this shape.** Long multi-chat work drifts: chats forget, agents duplicate work, claims go unchecked. A shared canon, disposable single-purpose sub-agents and independent verification force proof over assertion.

## Part 1.1 — understanding summary

- **What Energent is.** An AI data-analysis and quality-control agent. It markets "AI that audits AI — catching hallucinations before you ship them". The differentiator is **Audit**: a fresh-context auditor that never reads the working conversation, re-derives figures from the source files, and returns a pass/fail verdict with an evidence trail and lineage map. It works on business documents and engineering formats — spreadsheets, PDFs, scans, CAD drawings, BOMs, G-code.
- **Why the Task page matters.** It is a control panel for long-running, streaming, server-side jobs whose value is a trustworthy artifact. Three moments decide trust: submit → first visible activity; submit → the run reaches a usable terminal state and survives reloads; staying interactive while output streams.
- **The three metrics.**
  1. **Time to First Visible Progress (TTFP)** — submit click → first painted agent activity (token, plan step or status chip). Covers network + first chunk + render + paint, unlike server-side TTFT. Companion: optimistic echo ≤ ~100 ms.
  2. **Run Completion Rate + Resume Integrity** — share of submitted runs that reach terminal success in the UI with the deliverable openable, surviving disconnects, reloads and resume; re-attach must be 100% with zero duplicates.
  3. **INP p75 during active runs** — responsiveness while markdown, tables, charts and the Audit report stream; Stop must never wait.
  Guardrails: LCP p75 ≤ 2.5 s and CLS p75 ≤ 0.1.
- **Why these, not others.** Rejected as primary: raw TTFT and tokens-per-second (server-side, invisible to the user), total run duration (task complexity), TBT (lab proxy), cost per task (business KPI). The 141-product benchmark showed agent-observability tools measure server spans only — none measures what the user actually sees.
- **How they are measured.** Field: one client module emitting `performance.mark`-based events keyed by `run_id`, plus the web-vitals attribution build, aggregated p50/p75/p95. Lab: Playwright with network/CPU throttling, cold/warm cache, 10 runs per scenario, fault injection (offline mid-stream, reload mid-run, second tab, fresh-profile resume).
- **Honest status.** Metric start values are TBD — no account was available for the authenticated Task page, and nothing is estimated. The only measured figures are shell figures: document TTFB 1.777 s and ≥ 4.44 MB compressed JS/CSS at boot.

## Part 1.2 — per-slice log

### Slice p12-01 — scaffold + core primitives (in progress; uncommitted at time of writing)

**What was built.**
- Project config: Vite 6 + React 19 + Tailwind v4, TypeScript 5.8 with strict flags, ESLint flat config with type-checked rules, Vitest config inside `vite.config.ts`, manual chunk rules splitting vendor code (react, router, query/virtual, markdown, highlight, three).
- Design layer: tokens extracted from the captured public stylesheet of app.energent.ai (self-hosted Open Sans + Outfit fonts; light values on `:root`, dark overrides under `.dark`) and a global stylesheet that maps tokens into Tailwind (`@custom-variant dark`, `@theme inline`), plus base styles, reduced-motion guards and markdown/code-highlight styles.
- `index.html` with an inline script that applies the persisted theme before first paint.
- Core primitives under `src/`: zod wire schemas (`api/types.ts`), typed API client (`api/client.ts`, `api/endpoints.ts`, `api/queries.ts`), incremental SSE parser (`lib/sse.ts`), run-frame decoder (`features/run/frameCodec.ts`), fetch-based stream client (`features/run/streamClient.ts`), pure run state machine (`features/run/streamReducer.ts`), virtualization math helpers (`lib/virtualMath.ts`), timeline merge (`features/chat/mergeTimeline.ts`), sanitized markdown renderer (`lib/markdown.ts`), and the metrics module (`metrics/agentVitals.ts`, `metrics/webVitals.ts`).
- Not yet present: React UI components, MSW handlers/fixtures, tests, Playwright specs, CI workflows, PR.

**Why this way.**
- The pure logic — SSE grammar, frame reduction, snapshot reconciliation, virtualization math, timeline merge — is separated from React so it can be property-tested deterministically. The invariants are what make resume integrity provable rather than claimed.
- Everything crossing the network is validated with zod at one boundary; UI code never sees unvalidated JSON.
- Tokens were extracted rather than invented so the look matches the product under review, and theming stays one source of truth.

**How it works in plain words.**
- **Theming.** The token file defines named colours, fonts, radii and shadows as CSS variables. `@theme inline` exposes them to Tailwind so a utility like `bg-primary` resolves to the same variable; toggling `.dark` on `<html>` swaps every value. The inline `<head>` script reads the saved preference (same key and values as the live product: light / dark / system) before React loads, so the first painted frame is the right theme.
- **API boundary.** `api/types.ts` defines every wire shape as a zod schema; `api/client.ts` wraps fetch with a timeout linked to an external abort signal, maps failures to a typed `ApiError` with codes (NETWORK, TIMEOUT, ABORTED, HTTP, INVALID_JSON, INVALID_RESPONSE) and a `retryable` flag, and returns only `safeParse`-validated data.
- **Streaming.** `streamClient.ts` opens `GET /api/runs/:id/stream?after=<seq>` with fetch + `ReadableStream` (not `EventSource`), decodes UTF-8 incrementally with a streaming `TextDecoder`, feeds an incremental SSE parser (split lines, CRLF across chunk boundaries, multi-line `data:`, comments, `retry:` / `id:`), then decodes each `data:` payload into a zod-validated frame; malformed frames are skipped and reported, never thrown.
- **Run state machine.** `streamReducer.ts` is a pure immutable reducer. Frames carry a monotonically increasing `seq`. Frames with `seq ≤ lastSeq` are ignored, so replays and duplicates are no-ops; items upsert by id; a `message.delta` addressed to an unknown item materialises a streaming agent message so streamed text is never lost; terminal status is sticky; a server snapshot merges by re-applying its frames and never regresses newer local state.
- **Timing.** `agentVitals.ts` owns all run timings: `performance.mark` at submit; double-`requestAnimationFrame` before measuring paint marks (timing painted pixels, not React commits); `run_started` when the server acknowledges with a run id; disconnect/reconnect/resume events; `run_terminal` guarded by a persisted per-run id set (exactly once per run even across reloads); a ring buffer flushed when the tab hides; and a pure `summarizeVitals` aggregator for the dev HUD and lab runs.
- **Web vitals.** `webVitals.ts` subscribes to the `web-vitals/attribution` build; INP is recorded only while a run is active; LCP, CLS and TTFB are always recorded.

**What I now understand and can defend.**
- Why submit-then-stream uses fetch + ReadableStream instead of EventSource: EventSource is GET-only without custom headers or body; creating a run needs a POST; we want a parser we can property-test; and reconnect needs a resume cursor (`after=seq`).
- Why reducer idempotency is the crux of Resume Integrity: any snapshot, replay or second tab can deliver the same frames again; "same terminal twice = once" holds through `seq` monotonicity, sticky terminal state, and a persisted terminal-id set.
- Why double-rAF: a single callback runs before the frame is painted; the second runs after, so the mark reflects what the user could actually see.
- Why zod at the boundary: TypeScript types vanish at runtime; an unvalidated SSE payload or snapshot can crash the reducer or poison state.
- Why the strict compiler flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`): they push array-access and optional-property bugs into compile time and keep code compatible with type-stripping tooling.

**Traps / misconceptions a reviewer might probe.**
- "Is the terminal state sticky forever?" Sticky per run object; a new run has a new run id and fresh state.
- "Does a snapshot overwrite newer local state?" No — snapshot status, label and phase are adopted only when the snapshot's `last_seq` is at least the local `lastSeq`.
- "Does INP really count only run-time interactions?" Not exactly: web-vitals reports page-lifetime INP, so recording the callback only while a run is active is an approximation. A stricter design computes per-run INP from `event` entries inside the run window. Acknowledged as an open item.
- "Why is `after=seq` a query parameter?" The server replays from a cursor; the reducer ignores anything `≤ lastSeq` anyway, so a sloppy cursor wastes bytes but cannot corrupt state.
- "Does the SSE parser handle CRLF split across chunks?" Yes — it remembers a trailing CR and swallows a leading LF in the next chunk.

## Key mechanisms to defend — quick reference

| Mechanism | One-line defence |
|---|---|
| Design tokens + `@theme inline` | tokens are CSS variables; `@theme inline` points utilities at them; inline head script prevents theme flash |
| zod at the wire boundary | runtime validation plus inferred types; malformed frames are skipped, not thrown |
| fetch + ReadableStream SSE | works with POST, manual reconnect with a cursor, testable parser |
| Pure reducer + `seq` | duplicates and replays are no-ops; terminal is sticky; snapshot never regresses |
| Persisted terminal set | `run_terminal` counted once per run id across reloads |
| double-rAF + `performance.mark` | measures painted UI; TTFP = first progress paint − submit |
| Virtualization math | offset table + binary search; follow-bottom threshold; clamped scroll |
| Markdown safety | marked → DOMPurify strict allowlist (no style, no media embeds, limited URI schemes) → highlight.js core subset |

## Open questions

- INP filtering to the run-active window: move from "record while active" to computing INP from run-window `event` entries?
- Reconnect policy details (backoff schedule, max attempts, stall threshold) are designed but not yet wired into a controller.
- 3D model rendering (STEP / 3MF / STL) is planned, not built — likely a lazy-loaded viewer chunk with a WASM tessellator for STEP.
- Virtualization with dynamic measured rows needs a component-level integration test with 4,000+ items.
- MSW handlers, property tests, Playwright fault injection and CI are declared in config but not yet written.
