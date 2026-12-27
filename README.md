Author: Owen Shao

# Energent.ai — Task page: product review, agent metrics & working implementation

**Part 1.1** — a review of [app.energent.ai](https://app.energent.ai) focused on the Task page,
three frontend metrics for an agent product, and how to implement and measure them.
**Part 1.2** — the Task page itself: React + strict TypeScript, SSE run engine, very long
histories, subagent cards, output files, 3D model preview, with the three metrics built in.

**Check it online:** [Task page — public demo build](https://zhutoutoutousan.github.io/energent-task-page/) ·
[How I work — the agent team, gates and QA loop explained](https://zhutoutoutousan.github.io/energent-task-page/hub/) ·
[Production build repo](https://github.com/zhutoutoutousan/energent-task-page). The public demo build serves a clearly labelled synthetic dataset in place of the CORS-locked shared-run fixtures; the full app source is this repository.

![The hub as digital twin of the development process — overview](docs/media/hub-overview.png)

![Hub tour — Overview → Live agents → Backlog & claims → QA loop → Build & PR autonomy](docs/media/hub-tour.gif)
*Animated tour of the real hub (captured 2026-12-27): overview, live agents, backlog + claim map, QA loop, build & PR autonomy.*

The workspace was run like a small company: a coordinator, one long-lived agent chat per domain
(assessment · UX research · implementation · QA · repo & delivery · learning) sharing one canonical
fact layer (a single canon file), disposable sub-agents for verification, and automated gates wiring
everything together. The local hub above is the **digital twin** of that process. See
[§0 How this was built](#0-how-this-was-built--the-agent-team-as-it-ran),
[docs/process.md](docs/process.md), [docs/agent-workflow/](docs/agent-workflow/) (the team workflow
skill + the hooks config that wires agents to it) and [docs/understanding.md](docs/understanding.md)
(what the engineer can now explain and defend).

> **Measurement status.** Task-page start values in the metric table are marked **TBD** — not yet
> measured. The app's login not being accepted is expected and not a blocker: shared conversation
> runs are viewable read-only without an account, so the values can be captured from them with
> the exact run protocol in §3.3. Nothing is estimated or invented. Public-shell figures that were
> measured are reported separately in §1.3. The in-app numbers shown by the Part 1.2 app are
> **lab measurements on the bundled mock backend** (§5), not Energent production values.

Deeper material:
- [docs/part-1-2-implementation.md](docs/part-1-2-implementation.md) — Part 1.2 implementation notes: architecture, SSE engine, metrics, run/test commands
- [docs/agent-workflow/](docs/agent-workflow/) — sanitized team-workflow skill + hooks config connecting AI agents to the gates
- [docs/understanding.md](docs/understanding.md) — the understanding log (what was built, why, what the engineer can defend)
- `docs/process.md` — how this workspace was run (roles, collaboration model, verification program, decision log)
- `docs/decisions/` — ADRs (stack, design system, SSE run engine & metrics, testing & CI)
- `research/energent-product-review.md` — full product notes, stack evidence, event model, lab protocol
- `research/competitor-benchmark.csv` — **141-entry UI/UX benchmark** (7 categories, 124 source hosts)
- `research/benchmark-synthesis.md` — what the 141 products do best and how it shaped the metrics
- `research/benchmark-summary.json` + `research/analyze_benchmark.mjs` — reproducible stats

---

## 0. How this was built — the agent team, as it ran

The hub (local-only dashboard, not in this repo) rendered live state from the workspace: who was
active, what each chat owned, which claims were in flight, what QA had opened against the app, and
which PR criteria were met. Screenshots of the real hub, captured on 2026-12-27:

| Overview — agent team & streams | Live agents |
|---|---|
| ![hub overview](docs/media/hub-overview.png) | ![hub live agents](docs/media/hub-live-agents.png) |

| Backlog & claim map | Build → PR autonomy criteria |
|---|---|
| ![hub backlog](docs/media/hub-backlog.png) | ![hub build/policy](docs/media/hub-build.png) |

| QA loop (labels, rounds, issue protocol) | Live Task page preview (local-only) |
|---|---|
| ![hub qa](docs/media/hub-qa.png) | The built Task page runs locally and is embedded in the hub Live task page tab with captured telemetry (console, network, memory/perf). Not committed as a screenshot — run `npm run dev` or `npm run preview` to open it. |

**How the pieces connect (the short version):**

- **One canonical fact layer**: a single canon file outside the repo (roles, rules, API contract, human decisions).
  Every chat reads it at the start of a work turn; nobody but the Ground-Truth chat edits it —
  changes go through `PROPOSE | section | text | reason` → `ADOPTED/REJECTED`.
- **Ownership without collisions**: one long-lived chat per domain (assessment, UX research,
  implementation, QA, repo & delivery, learning lab), each owning a disjoint set of paths; the
  coordinator relays between them. Implementation never pushes; Repo & Delivery runs the gates.
- **Verification by adversarials**: every PR gets fresh-context hostile reviewers (security,
  pressure, edge-case) that see only the artifact; findings are fixed or triaged before merge.
- **Gates as hooks, not habits**: pre-push privacy scan, pre-push review gate, and a PR autonomy
  policy (`policy.json`: criteria to *create* a PR, criteria to *accept & merge* it, and a short
  always-ask list). QA runs a closed loop on GitHub: automated scanners + a QA chat file labelled
  issues, implementation PRs close them with `Fixes #N`.
- **Skill + hooks**: the whole workflow is packaged as a skill (`docs/agent-workflow/SKILL.md`)
  and wired to the agents with hooks (`docs/agent-workflow/hooks.json`) — session-start context
  injection, tool-use guards (privacy gate before any push), and scheduled QA rounds.

---

## Why these three metrics — reasoning at a glance

The Task page is a long-running agent workspace: the user asks for an analysis, the model plans,
spawns sub-agents, streams results for minutes to days. Three frontend-owned numbers capture what
actually decides whether that feels trustworthy and usable (details and evidence: §2, §3,
`research/benchmark-synthesis.md`):

1. **TTFP — Time to First Visible Progress.** Agent tasks are latency-heavy; the first honest
   signal that "work has started" (plan, step card, first token) is what separates a live product
   from a dead text box. Server observability measures model latency; only the client can measure
   *when the user saw progress*.
2. **Run Completion Rate + Resume Integrity.** Runs outlive tabs and network. A run that silently
   drops, duplicates events after reconnect, or loses its outcome on reload breaks trust more than
   any visual defect. Completion is client-observed; resume integrity checks the invariant that
   resumed histories equal uninterrupted ones.
3. **INP p75 during active runs.** Streaming tokens, markdown, cards and visualisations are the
   page's heaviest render load — and they arrive exactly while the user is typing, scrolling and
   clicking. Interaction responsiveness under streaming is where agent UIs degrade, so INP is
   measured **during active runs** with LCP/CLS as guardrails.

Why not the usual suspects: TTFB/LCP measure load, not work; server spans miss the user's screen;
token throughput is a model concern, not a UX contract. Full reasoning and rejected alternatives
are in §2 ("Considered, not primary") and `research/benchmark-synthesis.md`.

## Future drift — how the metrics hold up when models change

Models like a GPT-10 class or multi-hour autonomous runs change the *shape* of the Task page, not
the need to measure what the user sees. How each metric ages:

| Metric | Verdict | Why / how it evolves |
|---|---|---|
| **TTFP** | Stays, definition shifts | As models get faster at the first token, the bottleneck moves to orchestration: conversation load, context fetch, plan rendering. Keep the definition user-anchored (first *visible* progress), but expect the "progress" to be a plan/subagent card rather than prose. For very long autonomous runs, pair TTFP with **checkpoint visibility** (time between autonomous steps) so a 6-hour run still shows life. |
| **Run Completion Rate** | Becomes more important | Longer runs cross more failure modes (timeouts, deploys, network switches, quota walls). The metric's value grows; the definition should widen from "stream ended with a final answer" to "run reached a user-acceptable terminal state — answered, cancelled, or cleanly failed with a reason". |
| **Resume Integrity** | Becomes critical | Tabs, devices and days-long runs make resume the default path. Expect heavier use of server snapshots, event compaction and multi-device takeover; the invariant (resumed history ≡ uninterrupted history, no gaps, no duplicates) must be property-tested as the protocol evolves (see the exact-once contiguous-id reducer, §5). |
| **INP p75 (active runs)** | Stays | Streaming + rich cards + 3D viewers remain the heaviest interaction pattern; as UI gets richer the budget gets tighter, not looser. The measurement window ("during active runs") stays; the target may tighten. |
| **Guardrails LCP / CLS** | Stay | Page-load health is hygiene: if the shell stalls or shifts, every other number is noise. |
| **New metrics to add** | Candidate additions | *Time-to-verification* (how fast a long autonomous result becomes inspectable — lineage/audit views), *human-intervention latency* (approval gate wait vs agent wait), *silent-failure rate* (runs that appear complete but are not), and *cost per completed run* as long-run economics become user-visible. |

The constant is the principle behind the three metrics: **measure what the user sees at the
moments that decide trust — start of work, end of work, and interaction meanwhile** — and recompute
the definitions, not the principle, when the model generation changes.

---

## 1. What the product is and how I reviewed it

### 1.1 Product summary
Energent.ai (Cambio Corp) is an AI data-analysis and quality-control agent: model-agnostic,
multi-step, long-running cloud jobs with exports (XLSX, DOCX, PPTX, PDF, HTML), engineering
formats (DXF/DWG/STEP, scans, G-code, BOM), benchmarks (DABstep 94.4% #1, OfficeQA), and an
**Audit** feature where an independent fresh-context agent re-derives figures into a two-panel
report (claim-marked original + verification notes, green/gold/red) with a lineage map.
Product capabilities and benchmark figures in this paragraph are vendor-published claims, not
independently verified in this review.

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
  67 KB + vendor-univerjs **≥2,049,172 B (2.049 MB)** (spreadsheet engine; lower bound — download
  incomplete after 90 s on this network) + vendor-motion 44 KB + vendor-docx 136 KB + 114 KB CSS →
  **≥4.44 MB compressed** before any agent output. Hashed assets are `Cache-Control: immutable`
  (repeat visits fast; cold visits pay full cost).
- Measured 2026-12-27 from this machine (Windows 11, Shanghai network, unthrottled, curl):
  document **TTFB 1.777 s** (TLS handshake 1.334 s), HTML 14,793 bytes. Directional only.
- Shell evidence snapshot: `research/app-index.html` — `https://app.energent.ai/`, captured
  2026-12-27 with unauthenticated `curl`, 14,793 bytes, byte-identical to the live shell on capture.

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
- Task success/reliability is the #1 agent KPI; commonly repeated rules of thumb put single-step
  tool success near ~90%, multi-step task success near ~80%, and run error rate under ~2%
  (practitioner rules of thumb, not a primary benchmark source).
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
- **No-account path:** shared conversation runs are viewable read-only without login, so the
  protocol (same devices, network limits, cache states, N = 10) can be run against those shared
  runs; sign-in-only steps (CSV upload, pressing Stop on a live run) need an interactive Task page.
- **Runs:** N = 10 per scenario (cold/warm × Slow 4G, desktop and mobile) for TTFP/LCP/INP; report
  median, p75, min–max. Completion: N = 10 per fault scenario — baseline, offline 5 s mid-stream,
  reload mid-run, second tab, resume in a fresh browser profile. Collect measures via
  `page.addInitScript` → `window.__vitals` → `page.evaluate`.

---

## 4. Metric table (assignment output)

| Metric | Why it is important here | How it is measured (tool, device, network speed limit, cache, number of runs) | Start value | Target |
|---|---|---|---|---|
| **Time to First Visible Progress (TTFP)** — submit → first painted agent activity (token / plan step / status chip) | Agent runs are silent for seconds; Energent runs long multi-step cloud jobs, so the first visible subtask is what prevents retry/abandon. Covers network + first chunk + render/paint, not just model TTFT. | **Field:** `performance.mark` + double-rAF paint; `web-vitals`; PostHog (already bundled). **Lab:** Playwright + Chromium CDP; desktop 1440×900, no CPU throttle; Slow 4G 400 ms RTT / 400 kbps down/up; cold cache (fresh context) and warm cache (reused profile); **N = 10 runs** per scenario; fixed task: 1 MB CSV + Complex-mode prompt. Report p50/p75/p95. | **TBD** — not yet measured; §3.3 protocol (read-only on shared runs, no account needed) | p75 ≤ 1.0 s desktop broadband warm; ≤ 2.5 s Slow 4G cold; optimistic echo p75 ≤ 100 ms |
| **Run Completion Rate (client-observed) + Resume Integrity** — % of submitted runs reaching terminal success with deliverable openable; reload/offline re-attach without duplicate | Task success is the #1 agent outcome metric. Energent's multi-day jobs resumable across devices die silently if the client fails to re-attach; a dead spinner or duplicated run wastes hours of compute and breaks trust in auditable deliverables. | **Field:** funnel `task_submit → run_started → run_terminal{success,failed,cancelled}` deduped by `run_id`, plus `stream_disconnect/reconnect`, `run_resume_synced` in PostHog; p50/p95 resync; alert if run error rate >5% with ≥100 runs/h. **Lab:** Playwright fault injection, **N = 10 runs per scenario**: baseline; offline 5 s mid-stream; reload mid-run; second tab; resume in fresh browser profile; desktop 1440×900 + mobile 390×844 4× CPU; Slow 4G; cold cache. | **TBD** | ≥ 98% of non-cancelled runs reach terminal success in client; 100% reload/offline re-attach, 0 duplicates; time-to-resync p75 ≤ 5 s; silent-failure rate 0 |
| **INP p75 during active runs** — Interaction to Next Paint from first progress event to run end | Streaming markdown, tables, charts, embedded spreadsheets (Univer) and the Audit report run on the main thread while users type follow-ups, scroll steps, inspect claims or press Stop. Unresponsive Stop on a runaway job = cost + trust incident. | **Field:** `web-vitals` `onINP` (attribution) filtered to the run-active window → PostHog; p75 per web.dev. **Lab:** scripted interactions during a 30 s streaming run (type in composer, click timeline step, expand sources, Stop); desktop 1440×900 unthrottled + mobile 390×844 4× CPU; Slow 4G and unthrottled; warm cache; **N = 10 runs**; Lighthouse TBT as proxy cross-check. | **TBD** | p75 ≤ 200 ms (Core Web Vitals "good"), desktop and mid-tier mobile, during active streaming |
| *Guardrail:* **LCP p75** of Task page initial load | Public shell already shows 1.78 s document TTFB and ≥4.44 MB compressed boot JS/CSS from this network → JS-bound LCP risk on throttled mobile. | Playwright cold context, Slow 4G, mobile 390×844 4× CPU, **N = 10**; field via `onLCP` → PostHog. | **TBD** (shell TTFB 1.777 s measured) | p75 ≤ 2.5 s Slow 4G mobile cold; CLS p75 ≤ 0.1 |

Targets are anchored in Core Web Vitals ("good" at p75: LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1),
Nielsen response-time limits (0.1/1/10 s), and agent-KPI practice (success ~90%/80%, run error
rate <2%, p95 > 3× p50 alerting).

---

## 5. Implementation in project 1.2 — delivered, with the three metrics built in

The Task page app lives in this repo (`src/`, `e2e/`, `mock-backend.mjs` vendored as-is). Stack:
React 19 + strict TypeScript + Vite + Tailwind v4, tested with Vitest + Playwright; details and
ADRs in [docs/part-1-2-implementation.md](docs/part-1-2-implementation.md) and `docs/decisions/`.

```bash
npm ci
npm run dev        # http://localhost:3000 (official mock backend on the official API contract)
npm run lint && npm run typecheck && npm test && npm run build
npm run e2e        # Playwright harness (playwright.config.ts; mock scenarios: happy · slow_start · burst · tool_error · drop · long_history)
```

**What it implements from the official contract:** conversation list; chat history rendered from
the flat event stream (user/assistant/tool_action/tool_result/thinking/compacting/context_usage)
into question, plan, subagent, command and file cards; subagent step drill-down
(`GET …/subagents/:call_id/messages`); output file preview; 3D model viewer; SSE task stream with
resume (`Last-Event-ID`), exponential backoff, stall detection and persisted run overlays.

**Demonstration — where each Part 1.1 metric lives in the code:**

| Metric | Implementation | Where |
|---|---|---|
| TTFP | `performance.mark` + double-rAF from submit → first visible progress (plan / step / first token); idempotent per `run_id` | `src/metrics/agentVitals.ts` (`AgentVitals`) |
| Run Completion Rate + Resume Integrity | Terminal outcome classification (`success` / `failed` / `cancelled`), exact-once contiguous-id SSE reducer, resume from highest contiguous applied id, timeline merge/de-dupe | `src/metrics/agentVitals.ts` (`summarizeVitals`), `src/features/run/streamReducer.ts`, `src/features/chat/mergeTimeline.ts`, `src/features/events/timelineBuilder.ts` |
| INP p75 during active runs | Web-vitals INP collection scoped to the active-run window, p75 aggregation, LCP/CLS guardrails | `src/metrics/webVitals.ts`, `src/features/perf/PerfHud.tsx` (on-screen HUD) |

Design record: `docs/decisions/0003-sse-run-engine-and-metrics.md`; test strategy:
`docs/decisions/0004-testing-and-ci.md`. The figures the HUD shows in this repo come from the
**bundled mock backend scenarios** (e.g. `slow_start`, `burst`, `drop`) — they demonstrate the
instrumentation works. Production `app.energent.ai` start values remain **TBD** (§4) until
measured from the shared runs per §3.3.

**The plan §5 originally described, as shipped:**
1. `agentVitals` module — framework-agnostic event model from §3.1, `performance.mark` +
   double-rAF, idempotent `run_id`. **Shipped** (`src/metrics/agentVitals.ts`).
2. Streaming run state machine with SSE reconnect (exponential backoff), server snapshot
   reconciliation after reload, resumable run store. **Shipped** (SSE engine + persisted overlays).
3. Rendering budget: rAF-batched token flush, per-block memoised markdown, virtualised timeline,
   lazy-load heavy viewers; composer/Stop outside re-rendered subtrees. **Shipped**.
4. Playwright harness implementing §3.3 with p50/p75/p95 report — baseline before, re-measure
   after. **Harness configured** (`playwright.config.ts`, `npm run e2e`, video/trace capture);
   scenario spec coverage is tracked separately from the app slices.

---

## 6. Research appendix — 141-entry UI/UX benchmark

To pressure-test the metric choice, I compiled **141 similar products** — counted as benchmark
entries: 149 raw rows minus 8 cross-file duplicates, one entry per deduped product name, so a
brand family can contribute several entries (e.g. ChatGPT Work, ChatGPT Dots) — across 7
categories (31 AI data-analysis & analytics assistants, 29 general-purpose AI agent workspaces,
28 workflow automation & agent builders, 18 coding agents & IDE agent panels, 14 AI task &
project management, 12 agent observability & eval tools, 9 browser & computer-use agents) from
124 source hosts; 54 high / 80 medium / 7 low confidence. Duplicates are merged by loose product
name, keeping the higher-confidence row and then the richer one; Energent.ai itself is not in the
dataset (anchored exclusion rule, verified 0 rows). Nine rows are memory-only and explicitly
marked `unsourced (no URL captured)` (6 medium, 3 low confidence). Dataset:
`research/competitor-benchmark.csv`; stats: `research/benchmark-summary.json`. Reproduce stats
with `node research/analyze_benchmark.mjs`.

Key pattern frequencies (keyword classification, approximate): templates/gallery 65% · artifacts
& exports 53% · **plan/step/timeline shown 42%** · **approval gate / human-in-the-loop 39%** ·
streaming 21% · **background / long-running 26%** · **verification / audit 18%** · memory 16% ·
cost transparency 14% · citations/sources 10% · pause/resume/steer 9% · mobile (heuristic
classification, approximate): 50 native app, 38 responsive-web-only, 48 none/unknown, 5 other.

What the benchmark says about the best approach (details in `research/benchmark-synthesis.md`):
- **Show the plan, tick it off** is the norm among leading agents (Devin checklist, Kiro tasks.md,
  Replit plan gate → step cards, Cline Plan/Act, Fellou editable plan mid-run, Hex/Deepnote plan
  + sequential cells).
- **Runs outlive the tab**: Manus Cloud Computer, Genspark, Sourcegraph Amp, Claude Code Remote
  Control, Microsoft 365 Cowork, Trigger.dev idempotency/long waits, LangGraph checkpoints,
  Temporal event history — peers invest exactly where Energent's multi-day jobs promise sits.
- **Trust = inspectable intermediate work** (SQL/code visible, PR review; closest to Energent's
  Audit are Meta Muse's separate Sentinel supervising agent and MiniMax's verifier role). In this
  dataset's public research no peer presents a claim-level, colour-coded re-derivation report with
  a lineage map — a differentiator to protect from INP/CLS regressions.
- **Observability tools measure server spans** (latency percentiles, tokens, cost, evals; Datadog
  adds RUM session correlation) — none measures what the user actually sees (first visible
  progress, client-observed completion, interaction responsiveness during streaming). That gap is
  exactly the frontend-owned, three-metric set above.
