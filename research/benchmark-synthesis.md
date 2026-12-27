# Competitor benchmark synthesis — 141 AI agent / analysis products (UI & UX)

Generated 2026-12-27 from `research/competitor-benchmark.csv` (merged, deduped, validated by
`research/analyze_benchmark.mjs`; raw per-agent files in `research/raw/`; machine-readable stats in
`research/benchmark-summary.json`).

## 1. Dataset at a glance

| | |
|---|---|
| Products | **141 benchmark entries** (149 raw rows − 8 cross-file duplicate pairs merged; 0 schema errors). Counting unit = one entry per deduped product name (loose name key), so a brand family can contribute several entries (e.g. ChatGPT Work and ChatGPT Dots). Energent.ai itself is not present in the dataset (anchored exclusion rule, verified 0 rows). |
| Categories | 7 (see below) |
| Source hosts cited in rows | 124 |
| Confidence (researcher-assigned) | high 54 · medium 80 · low 7 |
| Unsourced rows | 9 rows are memory-only and explicitly marked `unsourced (no URL captured)` (6 medium, 3 low); every other row carries at least one source URL, enforced by validation |
| Method | Desk research per product: product site, docs/changelog, review round-ups (2025–2026). No product was logged into. Cells are typically 5–25-word structured observations in an RFC-4180-style CSV (LF line endings), 13 columns. Mobile support is a heuristic keyword classification (`mobileClassifier` in the summary), approximate. |

| Category | N | Representative products |
|---|---|---|
| AI Data Analysis & Analytics Assistants | 31 | Julius, ChatGPT Data Analysis, Hex, Deepnote, ThoughtSpot Spotter, Tableau Pulse, Databricks Genie, Snowflake Intelligence, Powerdrill Bloom, Zenlytic, Sigma |
| Workflow Automation & Agent Builders | 28 | AI by Zapier, Make, n8n, Gumloop, Lindy, Relevance AI, Dify, CrewAI, LangGraph Platform, Retool Agents, Agentforce, Temporal, Windmill, Trigger.dev, Inngest, Mastra |
| General-Purpose AI Agent Workspaces | 29 | ChatGPT (Work, Dots), Claude (Cowork/Duet), Gemini (Tasks), Manus, Genspark, Fellou, Qwen Chat, Mistral Vibe, TRAE 轻量版 (formerly Coze Space), MiniMax Agent, Meta Muse, NotebookLM, Kōhai |
| Coding Agents & IDE Agent Panels | 18 | GitHub Copilot, Cursor, Claude Code, OpenAI Codex, Devin, Replit Agent, Google Jules, Kiro, Cline, OpenHands, Sourcegraph Amp, JetBrains Junie |
| AI Task & Project Management | 14 | Motion, Reclaim, Morgen, Todoist, ClickUp Brain, Asana AI, Linear Agent, monday Magic, Taskade, Saner.AI, Tana |
| Agent Observability & Eval Tooling | 12 | LangSmith, Langfuse, Arize Phoenix, Braintrust, AgentOps, Helicone, W&B Weave, Confident AI, Comet Opik, Galileo, LangWatch, Datadog LLM Observability |
| Browser & Computer-Use Agents | 9 | ChatGPT Atlas, Claude for Chrome, Anthropic Computer Use API, Browser Use, Skyvern, Amazon Nova Act, UI-TARS Desktop, Browserbase, Simular Sai |

Merged duplicates (same loose product name researched by two agents; the higher-confidence row is
kept, ties broken by the richer row — all 8 kept rows are the General-Purpose entries):
ChatGPT agent → ChatGPT (ChatGPT Work), Claude Analysis → Claude (incl. Cowork and Duet),
Gemini agent → Gemini (Tasks in Gemini, Spark), Perplexity Comet, Manus, Genspark Super Agent →
Genspark (Super Agent), Notion AI → Notion AI Agents, Fellou.

## 2. How often does each UX pattern appear?

Keyword classification over the 7 descriptive columns (progress, trust, onboarding, collaboration,
mobile, notable UX, surface). **Approximate**: a product may have a feature its row does not
mention, so read these as relative prevalence, not exact market share.

| Pattern | Products | % of 141 |
|---|---|---|
| Share / team collaboration / workspace | 107 | 75.9% |
| Templates / gallery / starter prompts | 91 | 64.5% |
| Artifacts / deliverables / exports | 74 | 52.5% |
| **Plan, step, timeline or execution trace shown** | **59** | **41.8%** |
| **Approval gate / human-in-the-loop / permissions** | **55** | **39.0%** |
| Code or notebook as output | 49 | 34.8% |
| **Background / long-running / scheduled runs** | **36** | **25.5%** |
| Browser / computer-use surface | 35 | 24.8% |
| Streaming output | 29 | 20.6% |
| **Verification / audit / validation** | **26** | **18.4%** |
| Persistent memory | 22 | 15.6% |
| Usage / cost transparency | 20 | 14.2% |
| Multi-agent / orchestration | 18 | 12.8% |
| Citations / sources / lineage | 14 | 9.9% |
| Pause / resume / steer / cancel | 13 | 9.2% |
| Human handoff / escalation | 8 | 5.7% |
| Voice input | 4 | 2.8% |
| Notifications / alerts | 3 | 2.1% |

Mobile support (heuristic classification of the `mobile_support` column; negation- and
uncertainty-aware, approximate): native app 50 · responsive web only 38 · none/unknown 48 ·
other 5.

## 3. Best practices found (with exemplars)

### A. Show the plan and tick steps off — don't leave the user with a spinner
Near-universal among the strongest agent products: Devin **plan checklist** + live shell/browser
views of the VM; Kiro writes requirements/design/`tasks.md` then ticks the checklist; Replit Agent
**plan approval → step cards**; Cline **Plan/Act toggle** + to-do checklist; Google Jules plan
gate then step timeline; GitHub Copilot coding agent live session log + PR checks; JetBrains
Junie task list. General agents: ChatGPT Dots **Activity View** showing what each always-on agent
is doing; Doubao Task mode shows decomposition, planning and tool calls; Kimi exposes reasoning
chain, tool calls, visited sites and a step list; Fellou's plan is **editable before and during
the run** with a cost preview; Mistral Vibe's Deep Research shows its search plan. In data
analysis specifically: **Hex Notebook Agent** "shows a plan and runs cells sequentially with
narrative"; **Deepnote Agent** runs blocks, inspects results, then reports back; Sigma "answers
show steps"; Databricks Genie and Snowflake Intelligence show reasoning steps. Energent's
**Plan / No-Plan toggle** is the same pattern — its value is only realised if the first step is
*visible fast*.

### B. Make run status legible at step level, including failure states
Zapier's Activity tab classifies runs as **Needs action / In progress / Failed / Completed**;
Lindy logs every run block-by-block with data, duration and "where it failed"; Dify run history
has Result / Detail / **Tracing** tabs; Trigger.dev shows a **span tree and timeline** from
OpenTelemetry; Temporal's Workflow Execution History lists ~40 event types incl. pending
activities and timers; Retool Agents monitors runs, errors, token usage, cost, runtime;
computer-use agents (ChatGPT agent, Manus, Genspark, Skyvern, Browser Use, Browserbase) show a
live view or per-step screenshots/replay. Failure is a first-class visible state, never silence.

### C. The run outlives the tab — durable, resumable jobs
Manus "long jobs stay alive on paid Cloud Computer after closing laptop"; Genspark "keeps running
after browser tab closes" (hard stop at 2 h); Sourcegraph Amp "orbs keep running after laptop
closes"; Claude Code background agents + Remote Control from web/mobile; Microsoft 365 Copilot
Cowork/Autopilot "runs keep executing inside your tenant after laptop closes"; Flowith 24/7 cloud
execution of long chains; Grok Bot routines and live takeover; Trigger.dev "long waits with no
timeouts" plus **idempotency keys and cached subtask results on retry**; LangGraph **durable
checkpoints resume threads**; Inngest durable step primitives with retries; Windmill restarts
failed runs from any step; Temporal is event-sourced. This is exactly Energent's **multi-day cloud
jobs resumable across devices** — the peers show what the client must do: re-attach by run id,
reconcile state, never duplicate.

### D. Let the user intervene mid-run
ChatGPT agent watch-mode **take over**; Claude for Chrome pause/stop; Fellou edit/approve
checkpoints and mid-run plan edits; Manus interrupt; MiniMax **permission cards + checkpoint
rewind**, deletions routed for approval; ChatGPT Dots **auto-review gate** that pauses
questionable actions; Kimi/Perplexity Computer pause controls; Windmill approval steps; Zapier
per-tool "Require approval"; Lindy prep-approve-ship with a named approver; Kōhai approval gates
for irreversible actions + audit trail; Meta Muse checks in before emails or purchases; Camunda
Tasklist user tasks; Temporal signals; LangGraph interrupts. Stop/pause/take-over controls must
be reachable at every instant of a run — even while tokens stream (an interaction-responsiveness
problem, see Metric 3).

### E. Trust through provenance and inspectable intermediate work
Zenlytic "cites figures back to source tables and governed metric definitions"; ThoughtSpot, Omni,
Snowflake, Metabase, Databricks AI/BI Genie show the generated SQL; Hex/Deepnote/Quadratic expose
editable code cells; Actian grounds on a semantic knowledge graph; Powerdrill links charts to
source data; coding agents deliver a **PR / diff** as the review artifact; Skywork/Mistral Vibe
Deep Research reports carry citations. Verification/audit appears in 18.4% of rows, almost always
as "SQL/code is visible", "tests pass", or a supervising/verifier agent: **Meta Muse** runs a
separate **Sentinel** supervising agent with a full audit trail; **MiniMax Agent Teams** include a
**verifier** role; Kōhai keeps an audit trail of every action. Closest analogues — but **none
presents a claim-level, colour-coded re-derivation report against the original file with a
lineage map as the primary trust surface**. Energent's **Audit** is a genuine differentiator; the
frontend risk is rendering that two-panel report without blocking interaction or shifting layout.

### F. First-run: templates, sample data, one-click plan approval
66% surface templates/galleries/starter prompts (Julius: template prompts + sample datasets and
suggested starter prompts; Morgen "Frames" + one-click plan approval; Reclaim "Preview Mode"
approval for AI calendar edits; Replit's non-developer onboarding; ChatGPT/Claude suggested
prompts). Energent already has the Skill picker (Featured/Saved/Gallery) and file templates —
matches the norm.

### G. Mobile is a real secondary surface
In the heuristic split, 50/141 have a native app, 38 more are responsive web only, 48 are
none/unknown and 5 other. Prompting and monitoring runs from a
phone is expected (Claude Code Remote Control, Grok Bot, Manus via cloud). For Energent this
reinforces RUM segmentation by device and a resumable run view that works on mobile Safari (16.4+
per the browser gate).

### H. What the observability market says the metrics are — and what it misses
LangSmith, Langfuse, Arize Phoenix, AgentOps, Helicone, W&B Weave, Comet Opik, Galileo, LangWatch
and Datadog LLM Observability instrument **server-side** spans: latency percentiles, token counts,
cost, errors, eval scores, alerts, replay/time-travel. Datadog explicitly "correlates LLM spans
with APM services and **RUM sessions**" — the closest to what I propose. None of them measures
**what the user actually sees**: time until the first visible progress, whether the run reached
terminal success *in the client*, or how responsive interactions stay during streaming. That is
the frontend-owned gap the three recommended metrics fill, and it is why a lightweight client
stack (web-vitals + PostHog custom events — PostHog's web-vitals is already shipped in the app)
is the right level of tooling rather than adopting an LLM observability platform.

## 4. What this means for the Energent Task-page metrics

| Benchmark signal | Implication for the review |
|---|---|
| Plan/step/timeline visible in 41.8% of products; Hex/Deepnote show plans in analysis; Fellou lets you edit the plan mid-run; Energent has a Plan toggle and multi-step Complex runs | First visible *subtask* is the perceived-latency event → **Metric 1: Time to First Visible Progress**, with an optimistic-echo sub-metric (≤100 ms local paint, p75 TTFP ≤ 1 s broadband / ≤ 2.5 s Slow-4G cold) |
| 25.5% background/long-running; peers invest in durability (Manus, Genspark, Amp, Claude Code RC, M365 Cowork, Trigger.dev, LangGraph, Temporal) but few data-analysis peers have multi-day resumable jobs | Energent's multi-day cloud job is a differentiator that only pays off if the client reliably re-attaches → **Metric 2: Run Completion Rate (client-observed) + Resume Integrity** (≥98% terminal success, 100% re-attach without duplicates, resync p75 ≤ 5 s) |
| Streaming (20.6%) + embedded spreadsheets + claim-marked Audit two-panel report + live timelines all render on the main thread; app boots ≥4.4 MB compressed incl. Univer | Typing follow-ups, editing plans, inspecting claims and pressing **Stop** must stay fluent → **Metric 3: INP p75 ≤ 200 ms during active runs**; guardrails LCP p75 ≤ 2.5 s (cold, Slow 4G mobile) and CLS p75 ≤ 0.1 |
| Approval gates in 39.0%; interruption/take-over in peers (watch mode, pause, permission cards, checkpoints) | Stop/cancel must never wait on streaming work; every interruption should be attributable in the event model (`run_terminal{outcome: cancelled}`) |
| Verification/audit in 18.4%; closest peers are supervising/verifier agents (Meta Muse Sentinel, MiniMax verifier), none with a claim-level re-derivation report | Audit is the trust differentiator; treat its render as an INP/CLS-sensitive surface; optional follow-up metric: Audit report time-to-first-claim |
| Mobile: 50 native / 38 responsive web / 48 none-or-unknown / 5 other (heuristic) | Segment every metric by device class; include mobile 390×844 4× CPU in the lab protocol |
| Observability tools measure server spans, Datadog adds RUM correlation | Instrument at the client: `performance.mark` + double-rAF paint, web-vitals attribution → PostHog; report p50/p75/p95 |

## 5. Recommended approach for the Task page (design + instrumentation checklist)

1. **Echo instantly**: on submit, paint the user message + a working indicator in the next frame
   (≤100 ms, zero network dependency).
2. **Reveal the first subtask fast**: stream the plan/status chip ("Reading file…", "Planning…")
   before the model's first answer token; make Plan mode's first step the first visible thing.
3. **Persistent run card**: status chip (Running / Needs you / Done / Failed), elapsed time, run id,
   survives reload; resume banner after reconnect ("Reattached to run • synced 2 s ago").
4. **Step timeline that ticks**: each step transitions pending → active → done/failed with
   timestamps; failed steps show the error and a Retry action; plan editable mid-run (Fellou norm).
5. **Stop / pause / steer always reachable** and responsive within 200 ms during streaming.
6. **Deliverable card** that opens the actual artifact in-app (sheet/doc/slide view), with export.
7. **Audit affordance** beside every numeric claim (colour + lineage), rendered incrementally
   (virtualised, off-main-thread parsing) so it never blocks typing or scrolling.
8. **Streaming rendering budget**: batch token flushes per animation frame; memoise per markdown
   block; keep composer and Stop out of re-rendered subtrees; lazy-load Univer/DOCX until needed.
9. **Templates/skills gallery on the empty Task page** (already present via Skill picker) — show
   Featured skills and sample files for first-run.
10. **Instrument the above** with one `agentVitals` module: `task_submit → task_echo_paint →
    task_first_progress_paint → run_started → (stream_disconnect/reconnect, run_resume_synced) →
    run_terminal` plus `web_vitals` events, keyed by `run_id`, sent to PostHog, reported as p50/p75/p95
    by device/mode/network.

## 6. Caveats
- Desk research only (no logged-in sessions), vendor-written docs and third-party round-ups;
  row confidence is recorded in the CSV (7 low-confidence rows; 9 rows are memory-only and marked
  `unsourced (no URL captured)` — 6 medium, 3 low).
- "141 entries" is a normalized-name count: brand families can contribute several entries
  (ChatGPT Work/Dots; Claude; Gemini; Trae vs TRAE 轻量版), so it is a map of the market rather
  than a strict corporate count.
- The mobile split comes from a keyword classifier that resolves negation, uncertainty,
  desktop-only and "mobile app is separate" phrasing, but it is still heuristic (approximate).
- Keyword pattern counts under-count features that exist but aren't written in the 5–25-word cells
  (e.g., "interrupt" folded into prose), and "share/team/workspace" is broad (75.9% overstates
  rich collaboration). Use them for relative ranking only.
- Near-duplicate products under different names may remain (e.g., brand renames in 2026).
- "No product presents a claim-level re-derivation report" is based on this dataset's public
  research; a private feature may exist elsewhere.
