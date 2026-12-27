Author: Owen Shao

# Energent.ai — Frontend Product Review (Task page)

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
