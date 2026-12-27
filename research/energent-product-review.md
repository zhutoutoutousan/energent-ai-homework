# Energent.ai Product Review (Task page) — research notes, metric selection, measurement plan

Prepared 2026-12-27. Companion dataset: `research/competitor-benchmark.csv` (141 similar products),
synthesis: `research/benchmark-synthesis.md`, submission copy: `README.md`.

> Status note: Task-page start values below are marked **TBD** — not yet measured. The app's
> login not being accepted is expected and not a blocker: shared conversation runs are viewable
> read-only without an account, so the protocol in §4.3 can be run against them. The only real
> numbers here are the public-shell measurements in §2.3. Nothing is fabricated.

---

## 1. What the product is

Energent.ai (Cambio Corp) is an AI data-analysis and quality-control agent. Its positioning is
"engineer-grade" analysis: model-agnostic agent, long multi-day cloud jobs, auditable outputs.
Public claims: #1 on DABstep (94.4%), OfficeQA and engineering-document benchmarks, with an
embedded **Audit** feature where an independent fresh-context agent re-derives figures from the
original file and produces a two-panel report (claim-marked original on the left, verification notes
on the right; green = verified, gold = needs a look, red = wrong) plus a lineage map.

Sources: energent.ai homepage, `energent.ai/llms.txt`, `/en/highlights` changelog,
`/en/data-analytics`.

### 1.1 Task page anatomy (from first-party docs/changelog — authenticated UI not directly observed)

**Composer (input)**
- Prompt textarea with file and URL attachments (drag-drop and picker).
- **Plan / No-Plan** toggle — opt in/out of an explicit plan before execution.
- **Fast vs Complex** mode selector — latency/cost vs depth trade-off, chosen per task.
- `/compact` — manual session summarisation when context grows; context management is exposed to the user.
- Voice transcription directly into the composer.
- **Skill picker** with Featured / Saved / Gallery tabs; skills are reusable workflows, saveable from
  a conversation, and can ship file templates.
- Memory toggle — cross-chat memory, user-controlled.

**Run surface**
- Streaming agent activity (thoughts, plan steps, tool calls, intermediate deliverables).
- **Multi-day cloud jobs**: runs continue server-side, can be left and resumed from any device.
- Background/notification model for long runs.

**Outputs & trust**
- Exports: XLSX, DOCX, PPTX, PDF, HTML. Input formats include DXF/DWG/STEP, scanned documents,
  G-code, BOMs.
- **Audit**: independent re-derivation with claim-level colour coding and lineage map.
- **Projects**: a shared file workspace spanning multiple chats.
- Team workspaces, sharing.

**Implication for metrics:** this is not a chatbot. The Task page is a *control panel for long-running,
streaming, server-side jobs whose value is a trustworthy artifact*. The three moments that decide
whether a user trusts it are: (a) submit → first visible activity, (b) submit → run reaches a usable
terminal state and survives reloads/network loss, (c) staying interactive while output streams.

---

## 2. Frontend-technical observations

### 2.1 Stack (from public shell HTML)
- Vite + React + Tailwind CSS v4 SPA; ES2022 output with no legacy polyfills.
- Inline unsupported-browser gate in `index.html`: Chrome/Edge 111+, Safari 16.4+, Firefox 128+.
- Dark/light theme persisted in `localStorage` key `energent-ui-theme` (default `system`) via
  inline script (no flash of wrong theme).
- **PostHog is already integrated** (`vendor-analytics` chunk) and its bundled **web-vitals** is
  wired in. An HTML comment documents a boot crash caused by the bundled web-vitals calling
  `Array.prototype.at()` (PostHog issue 019c0f67) — evidence that (1) RUM fields are already
  collected, and (2) browser-compat around the analytics/vitals bundle is a live maintenance concern.
- Preloaded chunks: `vendor-react`, `vendor-analytics`, `vendor-univerjs` (spreadsheet UI),
  `vendor-motion`, `vendor-docx`; three stylesheets (`vendor-react`, `vendor-univerjs`, `index`).
  The spreadsheet (Univer) and DOCX chunks are preloaded at boot, not lazy — relevant to LCP/TBT.

### 2.2 Measurement context this machine (for the lab protocol)
- App shell: `https://app.energent.ai/` returns 200, `text/html`, 14,793 bytes.
- Evidence snapshot: `research/app-index.html` — `https://app.energent.ai/`, captured 2026-12-27
  via unauthenticated `curl`, 14,793 bytes, byte-identical to the live shell on capture.
- The app is a client-rendered SPA: the meaningful paint depends on ~MBs of JS, so LCP is
  JS-bound, not HTML-bound.

### 2.3 Unauthenticated shell measurements taken today (2026-12-27)

Environment: Windows 11 (10.0.26300), Git Bash + curl 8.x over this machine's network in Shanghai
(residential/proxied; not a throttled lane — indicative only, **not** a substitute for the Lab
protocol in §4.3). `Accept-Encoding: gzip, br`.

| Item | Result |
|---|---|
| DNS lookup | 0.055 s |
| TCP connect | 0.260 s |
| TLS handshake complete | 1.334 s |
| **TTFB (document)** | **1.777 s** |
| Total for 14,793-byte HTML | 1.779 s |
| Entry bundle `/assets/index-BGT-l3yM.js` (compressed transfer) | 1,761,033 bytes |
| `vendor-react` (compressed transfer) | 271,922 bytes |
| `vendor-analytics` (compressed transfer) | 66,519 bytes |
| `vendor-univerjs` (compressed transfer) | ≥ 2,049,172 bytes — curl timed out at 90 s before completion (~23 KB/s on this network path) |
| `vendor-motion` (compressed transfer) | 44,103 bytes |
| `vendor-docx` (compressed transfer) | 135,542 bytes |
| 3 stylesheets (`vendor-react`, `vendor-univerjs`, `index`) | 33,272 + 14,761 + 65,816 = 113,849 bytes |
| **Boot-time weight** (all modulepreload JS + CSS, brotli) | **≥ 4.44 MB compressed** (univerjs lower bound 2,049,172 bytes / 2.049 MB) |
| Cache headers | `Cache-Control: public, max-age=31536000, immutable` on hashed assets |

Interpretation: the document TTFB alone already sits at ~1.8 s on an *unthrottled* link from
Shanghai (TLS setup 1.3 s of it), and the app preloads ≥ 4.4 MB compressed of JS/CSS at boot —
including a 1.76 MB entry bundle and a ≥ 2,049,172-byte (2.049 MB) spreadsheet engine (Univer) — before any agent
output exists. On a Slow-4G profile this predicts a multi-second LCP and a long main-thread
parse/compile. That is why (a) first-visible-progress must be measured separately from page load,
and (b) INP during streaming (spreadsheet/markdown rendering plus streaming) is a first-class
risk, not a nice-to-have. The `immutable` caching means repeat visits are fast; cold visits and the
first visit after each deploy pay the full cost. (Caveat: the Univer transfer was slow enough on
this network that its exact final size was not captured; the captured 2,049,172 bytes is a lower bound and the ~23 KB/s
rate says nothing about other networks.)

---

## 3. Q1 — The most important metrics for an agent product, from a frontend perspective

Selection criteria:
1. Owned or shaped by frontend code (a frontend team can move it).
2. Specific to *agent* products (long-running, streaming, unreliable, multi-step) — not generic web vitals.
3. Directly tied to a user decision: wait, retry, abandon, or trust the output.
4. Measurable in both field (RUM) and lab, and implementable in a small project (assignment 1.2).

I evaluated ~10 candidates (TTFT, tokens/sec, LCP, INP, CLS, TBT, task success rate, abandonment,
cost per task, time-to-first-subtask). The three below cover the three phases of a Task-page
session — *start*, *run*, *while-running* — plus one guardrail.

### Metric 1 — Time to First Visible Progress (TTFP) = "time to first subtask"
**Definition:** from the moment the user submits (click/Enter) to the first *user-visible* sign of
agent activity on screen: first streamed token, first plan step, or first status chip
("Reading file…", "Planning…"), *after it is actually painted*.

Why this and not raw TTFT or tokens/sec:
- In streaming chat, perceived latency is dominated by time-to-first-token, not total duration —
  reading speed (~240 wpm ≈ 5–6 tok/s) is far slower than generation, so once text flows the user
  stops noticing latency.
- For *agents*, the first event is usually a plan/subtask/status, not answer text. The perceived
  latency metric is therefore **time to first subtask** (first concrete visible activity), not the
  model's TTFT.
- TTFT is server/LLM-side and invisible when the agent is silent; TTFP includes network,
  SSE/first chunk, React render and paint — the full path the frontend controls.
- Human-factors anchors: ~0.1 s = instant, ~1 s = flow preserved, ~10 s = attention lost (Nielsen).
  A submit must echo locally within a frame or two; real progress should arrive within ~1 s p75
  on broadband and still feel alive on Slow 4G.

Sub-metric: **optimistic echo** — submit → user message + "working" state painted (frontend-only;
target ≤ 100 ms p75). TTFP minus echo = "silence gap" after local feedback.

**Target:** TTFP p75 ≤ 1.0 s on desktop broadband / warm cache; ≤ 2.5 s on Slow 4G cold cache
(anchored to the Core Web Vitals 2.5 s "good" threshold). Optimistic echo p75 ≤ 100 ms.

### Metric 2 — Run Completion Rate (client-observed), with Resume Integrity
**Definition:** of runs submitted from the client, the share that reach a terminal **success** state
in the UI with the deliverable openable — counting runs that survive stream disconnects, tab
backgrounding, page reloads, and resume on another device. Excludes user-initiated cancel.

Companion sub-metrics (all frontend-observable):
- **Resume integrity:** after a reload or network loss mid-run, does the client re-attach to the
  same `run_id` (no duplicate run, no lost run) and re-sync state? Target 100% re-attach;
  time-to-resync p75 ≤ 5 s.
- **Silent-failure rate:** runs that stop producing updates with no error UI (must be 0; every stall
  surfaces an actionable state: retry / wait / contact).

Why this is the #1 outcome metric here:
- For agent products, task success/reliability outranks any latency metric; industry targets sit at
  ~90% success for single-step and ~80% for multi-step tool use, with run error rate < 2% and
  alerting above 5% in an hour.
- Energent's differentiator is multi-day cloud jobs resumable across devices. If the client fails
  to re-attach or shows a dead spinner after a laptop sleeps, the user loses a multi-hour run — the
  most expensive failure the product can have. That failure is created and can only be prevented
  in the frontend (SSE reconnect with backoff, idempotent state reconciliation, resumable run store).
- Final delivery is an artifact; "completion" must mean the artifact actually opens, not just that
  a stream ended.

**Target:** ≥ 98% of non-cancelled runs reach terminal success as observed by the client;
100% reload/offline recovery without duplication; silent-failure rate 0.

### Metric 3 — Interaction responsiveness while streaming: INP p75
**Definition:** Interaction to Next Paint, measured only during active runs (from first progress
event to run end), p75 across sessions per web.dev methodology (p75 = "good" ≤ 200 ms).

Why:
- Agent UIs stream markdown, tables, code, charts and spreadsheets (Energent preloads Univer for
  this) continuously. Rendering that on the main thread while the user types a follow-up, scrolls
  the timeline, expands an Audit claim, or hits **Stop** is where agent frontends jank.
- **Stop** being unresponsive during a runaway multi-day cloud job is a cost and trust incident.
- INP is the Core Web Vital for responsiveness (it replaced FID); Google grades p75 at ≤ 200 ms,
  ≤ 500 ms needs improvement, > 500 ms poor. It is field-measurable via the `web-vitals` library
  with attribution (which element/interaction caused it).

**Target:** INP p75 ≤ 200 ms during active runs, desktop and mid-tier mobile.

### Guardrail metrics (secondary, reported alongside)
- **LCP p75 ≤ 2.5 s** on Slow-4G cold cache (Task page initial load) — given §2.3, currently the
  most at-risk web vital.
- **CLS p75 ≤ 0.1** — streamed content must not shift the Stop button or composer.
- **Abandonment-while-running:** share of started runs where the user navigates away/leaves within
  the first N seconds and does not return. Outcome indicator driven by metrics 1–3, not directly
  actionable by itself.

### Why not these (considered, rejected as primary)
| Candidate | Reason not primary |
|---|---|
| Raw TTFT / tokens per second | Server/LLM-side; user cannot see TTFT; reading is slower than generation; covered end-to-end by TTFP |
| Total run duration | Driven by task complexity and model choice (Fast/Complex), not frontend quality; belongs in product analytics |
| TBT / long tasks | Lab-only proxy; INP is the field equivalent |
| Cost per task | Business KPI, not frontend-owned |
| Session error-free rate | Too coarse; no timing; overlaps metric 2 |

---

## 4. Q2 — How to implement and measure in engineering practice

### 4.1 Event model (single source of truth)
One client module (e.g. `src/metrics/agentVitals.ts`) owns all timing. It uses `performance.mark` /
`performance.measure`, **not** `Date.now()` deltas across awaits. All run events carry `run_id`
(server-assigned, idempotent) and `submit_id` (client UUID for the pre-run phase).

| Event | Trigger | Notes |
|---|---|---|
| `task_submit` | submit handler entry | t0, before any await |
| `task_echo_paint` | double `requestAnimationFrame` after optimistic message + working indicator commit | optimistic echo |
| `task_first_progress_paint` | first streamed token / plan step / status chip committed **and painted** (double rAF) | TTFP = this − t0 |
| `run_started` | server acknowledges with `run_id` | reconcile submit_id → run_id |
| `stream_disconnect` / `stream_reconnect` | SSE/WebSocket error and successful re-open | count, backoff attempts |
| `run_resume_synced` | state re-fetched after reload/offline, matches server | resync latency |
| `run_terminal` | `{outcome: success\|failed\|cancelled, artifact_opened: bool}` | exactly once per run_id (idempotency key) |
| `run_stalled` | no event for X s with no error state | must pair with error UI |
| `web_vitals` | `onLCP/onINP/onCLS/onTTFB` from `web-vitals` (attribution build for INP) | filtered to `run_active=true` window for INP |

Pitfalls to encode in the module:
- First paint of streamed DOM requires double-rAF (or `PerformanceObserver` on paint timing + rAF),
  otherwise you measure commit, not pixels.
- INP must be attributed to the run window — page-load interactions would otherwise pollute it.
- Terminal events must be deduplicated by `run_id` (reload replay, reconnect).
- Buffer events before analytics SDK readiness; flush on `visibilitychange: hidden` (beacon).

### 4.2 Field (RUM)
- **Tooling:** `web-vitals` library (attribution build) + PostHog. Energent already ships PostHog
  with bundled web-vitals (see §2.1) — the pipeline exists; the change is to emit a first-class
  `agent_vitals` event (duration_ms, run_id, mode, plan_enabled, attachment_count, device_class,
  connection effectiveType, app_version) instead of relying on generic autocapture.
- **Sampling:** 100% of run-level events (low volume, high value); INP/LCP snapshots sent once per
  page load per metric (web-vitals already fires once / on page hide).
- **Segmentation:** device class (desktop/mobile/tablet via UA-CH), `navigator.connection.effectiveType`,
  Fast vs Complex mode, Plan/No-Plan, attachment count/size, cache state proxy (Navigation Timing
  `transferSize == 0` ⇒ cached), auth vs anonymous.
- **Aggregation:** p50 / p75 / p95 per segment per day. Use p75 for web vitals (Google standard) and
  p95 for completion/latency alerts. Alert rule: p95 > 3× p50; run error rate > 5% with ≥ 100 runs/h;
  error budget counted in runs, not minutes (a broken run costs hours of user time).
- **Dashboards:** (1) TTFP distribution by mode and device; (2) run funnel submitted → first
  progress → terminal(success) with resume/disconnect counters; (3) INP p75 timeline for active
  runs with top attributions (target element/selector).

### 4.3 Lab (synthetic, repeatable) — the protocol for the assignment table
- **Tooling:** Playwright (Chromium bundled) driving a fixed script; Chrome DevTools performance
  panel and Lighthouse as cross-checks. Lighthouse cannot measure INP — only TBT proxy — so INP
  comes from real interaction traces (Playwright interactions + PerformanceObserver/web-vitals).
- **Device profiles:**
  - Desktop: 1440×900, DPR 1, no CPU throttle.
  - Mobile: 390×844, DPR 3, 4× CPU throttle (mid-tier Android proxy).
- **Network limits (CDP `Network.emulateNetworkConditions`):**
  - Slow 4G: 400 ms RTT, 400 kbps down, 400 kbps up (DevTools preset).
  - Fast 3G: 150 ms RTT, 1.6 Mbps down, 750 kbps up (optional third lane).
  - Unthrottled reference lane for warm-cache steady-state comparisons.
- **Cache state:**
  - Cold: fresh browser context (`browser.newContext()`), cache disabled, no service worker.
  - Warm: second navigation in the same persistent profile after first load settles.
- **Fixed task script (per run):** sign in → Task page → attach a fixture CSV (~1 MB) →
  prompt "Profile this dataset and produce a summary table + chart" → in Complex mode (long run)
  → during streaming: type a follow-up, click a timeline step, press Stop on one scenario.
- **No-account path:** shared conversation runs are viewable read-only without login; run the same
  protocol against them (read-only interactions: scroll, expand sources, open deliverables, type
  where enabled). Sign-in-only steps — uploading a CSV, pressing Stop on a live run — need an
  interactive Task page.
- **Runs:** N = 10 per scenario (cold/warm × Slow 4G/desktop and Slow 4G/mobile) for TTFP, LCP, INP;
  report median, p75, min–max. For completion: N = 10 per fault scenario:
  1. baseline (no fault),
  2. `context.setOffline(true)` for 5 s mid-stream then back online,
  3. `page.reload()` mid-run,
  4. second tab opens same task (visibility change),
  5. resume on a second browser profile (cross-device stand-in).
- **Metrics extraction:** inject `page.addInitScript` that registers `performance.mark` listeners and
  posts measures to `window.__vitals`; collect via `page.evaluate`. INP from `web-vitals` callback
  with `reportAllChanges` recorded per interaction.

### 4.4 Implementation in project 1.2
At the time of this Part 1.1 review the repository contained research only. The Part 1.2 project
now lives in this repository (see `docs/part-1-2-implementation.md`); the planned drop-in was
implemented as:
1. `agentVitals.ts` module (event model above) with framework-agnostic core.
2. A streaming run simulator or real SSE endpoint; run state machine with idempotent `run_id`,
   reconnect with exponential backoff, reload reconciliation from server snapshot.
3. Composer/interaction scheduling: token flush batched per `requestAnimationFrame` (or 50 ms),
   markdown parsing off the main thread (worker) or memoized per block, list virtualization.
4. Playwright harness implementing §4.3 and a tiny report (p50/p75/p95) — yielding the "start value"
   before and "after" after the fixes.

---

## 5. Q3 / Assignment deliverable — Metric table

Start value = measured baseline of `app.energent.ai` Task page under the protocol in §4.3.
**Not yet measured** — values stay TBD until actually measured; shared runs are readable without
login, so the protocol can be executed read-only without an account. It is *not* estimated here.

| Metric | Why it is important here | How it is measured (tool, device, network, cache, runs) | Start value | Target |
|---|---|---|---|---|
| **Time to First Visible Progress (TTFP)** — submit → first painted agent activity (streamed token / plan step / status chip) | Agent runs are silent for seconds before any output; Energent's tasks are long multi-step cloud jobs, so the first visible subtask is what prevents retry/abandon. TTFP covers network + first chunk + render/paint, not just model TTFT. | **Field (RUM):** `performance.mark` + double-rAF after first streamed node commit; `web-vitals`; sent to PostHog (already bundled in app, `vendor-analytics`). **Lab:** Playwright + Chromium CDP; desktop 1440×900, no CPU throttle; Slow 4G (400 ms RTT, 400 kbps down/up); cold cache (fresh context) and warm cache (reused profile); N = 10 runs per scenario; fixed task: attach 1 MB CSV + Complex-mode prompt. Report p50/p75/p95. | **TBD** (not yet measured; §4.3 protocol, read-only on shared runs without an account) | p75 ≤ 1.0 s desktop broadband warm; ≤ 2.5 s Slow 4G cold; optimistic echo (submit → local working state painted) p75 ≤ 100 ms |
| **Run Completion Rate (client-observed) + Resume Integrity** — % of submitted runs reaching terminal success with deliverable openable; reload/offline re-attach without duplicate | Core outcome metric for agents (task success is #1). Energent promises multi-day jobs resumable across devices; a dead spinner or duplicated run after sleep/reload destroys trust in auditable deliverables and wastes hours of cloud compute. | **Field (RUM):** funnel events `task_submit → run_started → run_terminal{success,failed,cancelled}` deduped by `run_id`, plus `stream_disconnect`, `stream_reconnect`, `run_resume_synced` in PostHog; p50/p95 resync; alert if run error rate > 5% with ≥ 100 runs/h. **Lab:** Playwright fault injection, N = 10 per scenario: (1) baseline, (2) offline 5 s mid-stream, (3) reload mid-run, (4) second tab, (5) resume in a fresh browser profile; desktop 1440×900 + mobile 390×844 4× CPU; Slow 4G; cold cache. | **TBD** | ≥ 98% of non-cancelled runs reach terminal success in client; 100% reload/offline re-attach with 0 duplicates; time-to-resync p75 ≤ 5 s; silent-failure rate 0 |
| **INP p75 during active runs** — Interaction to Next Paint from first progress event to run end | Streaming markdown, tables, charts and embedded spreadsheets (Univer is preloaded) run on the main thread while users type follow-ups, scroll steps, inspect Audit claims or press Stop. Stop being unresponsive during a runaway cloud job is a cost and trust incident. | **Field (RUM):** `web-vitals` `onINP` (attribution build) filtered to the run-active window, reported to PostHog; p75 per web.dev. **Lab:** Chrome/Playwright interactions during a scripted 30 s streaming run (type in composer, click timeline step, expand sources, Stop); desktop 1440×900 no throttle + mobile 390×844 4× CPU throttle; Slow 4G and unthrottled; warm cache; N = 10 runs; Lighthouse TBT as lab proxy cross-check. | **TBD** | p75 ≤ 200 ms (Core Web Vitals "good") on desktop and mid-tier mobile during active streaming |
| *Guardrail:* **LCP p75** of Task page initial load (cold cache) | Unauthenticated shell already shows 1.78 s document TTFB and 1.76 MB compressed entry JS from this network → JS-bound LCP risk on throttled mobile. | Playwright cold context, Slow 4G, mobile 390×844 4× CPU, N = 10; field via `onLCP` to PostHog. | **TBD** (shell TTFB 1.78 s measured, §2.3) | p75 ≤ 2.5 s Slow 4G mobile cold; CLS p75 ≤ 0.1 |

Notes on the table:
- All three primary targets are anchored in external references: Core Web Vitals ("good" at p75:
  LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1), Nielsen response-time limits (0.1/1/10 s), agent-KPI
  practice (task success ≥ 90% single-step / ≥ 80% multi-step, run error rate < 2%, p95 > 3× p50 alerting).
- "Start value" is intentionally blank-TBD rather than guessed; the protocol is fully specified so it
  can be executed in ~1 hour against the shared runs without an account.

---

## 6. Risks / limitations of this review
- The full Task page was not exercised directly (sign-in was not available in this session; shared
  conversation runs are viewable read-only without login but were not benchmarked); its feature
  anatomy comes from the public homepage, llms.txt, highlights changelog and data-analytics page.
- Shell timing (§2.3) was taken from one network vantage point in Shanghai with TLS handshake
  dominating (1.33 s of 1.78 s) — it is directional evidence for "JS-bound, multi-second cold load
  on throttled mobile", not a baseline for the metric table.
- Public changelog claims (benchmarks, Audit) are vendor-published and not independently verified.
- Competitor benchmark is desk research (product sites, docs, review round-ups); per-row confidence is
  recorded in the dataset (high/medium/low).
