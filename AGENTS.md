# AGENTS.md — working in this repository

Guidance for any agent (or human) who builds, tests, reviews or submits changes to the Energent.ai
Task-page implementation. Read this before editing. See `README.md` for architecture and
`docs/decisions/` for the rationale behind the stack and design choices.

## Repo map

```
index.html                  pre-paint theme script, root mount
vite.config.ts              Vite + React + Tailwind v4 plugins, Vitest config, chunk split
tsconfig.json               project references (tsconfig.app.json, tsconfig.node.json)
tsconfig.app.json           strict TS for src/ (exactOptionalPropertyTypes, noUncheckedIndexedAccess, …)
tsconfig.node.json          Vite/Vitest/Playwright config, e2e/, scripts/
eslint.config.js            flat config: strictTypeChecked + stylisticTypeChecked + react-hooks
mock-backend.mjs            VENDORED official mock backend (do not edit; obfuscated, MSW-based)
mock-backend.d.mts          type declaration for startMock()
public/mockServiceWorker.js MSW service worker (generated; do not edit)
public/fonts/               Open Sans + Outfit woff2 assets
src/main.tsx                startMock() awaited before the first render; mounts App
src/App.tsx                 routes (/ and /tasks/:conversationId) + query invalidation on run changes
src/api/                    fetch client, endpoints, zod wire schemas, React Query hooks
src/app/                    queryClient, theme store (energent-ui-theme)
src/components/             shared ErrorBoundary
src/features/events/        timeline types + pure timeline builder, user-text and visualization parsers
src/features/run/           frame codec, SSE stream client, pure reducer, Zustand store, persistence, run controller
src/features/chat/          ChatPanel, virtualized ChatTimeline, Composer, cards/, mergeTimeline, renderChatItem
src/features/files/         file kind metadata, preview dialog, lazy ModelViewer3D (three.js)
src/features/shell/         Sidebar, TopBar, DetailsPanel, ThemeToggle
src/features/perf/          PerfHud (dev / VITE_ENABLE_PERF_HUD=1)
src/lib/                    sse parser, markdown renderer, formatters, ids, cn, clipboard, virtual math
src/metrics/                agentVitals (Part 1.1 metrics), webVitals wiring
src/pages/                  TaskPage
src/styles/                 tokens.css (light/dark tokens + fonts), index.css (Tailwind v4 theme mapping)
src/test/setup.ts           Vitest setup (jest-dom, matchMedia/ResizeObserver/scroll stubs, cleanup)
docs/decisions/             ADRs 0001–0004
e2e/                        Playwright specs (E2E)
scripts/                    helper scripts (e.g. video conversion)
mock-backend.mjs, public/mockServiceWorker.js: see hard rules below
```

## Commands

| Task | Command |
|---|---|
| Install (reproducible) | `npm ci` |
| Dev server (port 3000, strict) | `npm run dev` |
| Production build | `npm run build` |
| Preview build (port 3000, strict) | `npm run preview` |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| Unit/property/component tests | `npm test` (`npm run test:watch`, `npm run test:coverage`) |
| E2E | `npm run e2e` (`npm run e2e:report`, `npm run e2e:videos:mp4`) |

Node.js >= 20.12 is required. `npm run dev` and `npm run preview` use `--strictPort` on port 3000
because the upstream fixture API only allows the `http://localhost:3000` origin.

## Hard rules

1. **Never edit the vendored mock backend.** `mock-backend.mjs`, `mock-backend.d.mts` and
   `public/mockServiceWorker.js` are vendored/official artifacts. Treat them as read-only; adapt the
   app instead. `mock-backend.mjs` is excluded from ESLint on purpose.
2. **Strict TypeScript is non-negotiable.** `strict`, `noUncheckedIndexedAccess`,
   `exactOptionalPropertyTypes`, `noUnusedLocals/Parameters`, `verbatimModuleSyntax`,
   `erasableSyntaxOnly`. Do not weaken tsconfig or add blanket `any`/`@ts-ignore`; the mock backend is
   typed through `mock-backend.d.mts` instead. ESLint runs
   `strictTypeChecked` + `stylisticTypeChecked` with `@typescript-eslint/no-unnecessary-condition`
   as an error — avoid defensive checks on values the types already guarantee, and model
   "maybe missing" explicitly with `| undefined`/optional properties instead of `??` on non-nullable
   values. Keep `exactOptionalPropertyTypes` in mind when spreading optional fields
   (`...(value === undefined ? {} : { key: value })` is the established pattern).
3. **Spine files vs feature directories.** Shared contracts live in the spine and change rarely:
   `src/api/types.ts`, `src/api/endpoints.ts`, `src/features/events/timelineTypes.ts`,
   `src/features/events/timelineBuilder.ts`, `src/features/run/streamReducer.ts`,
   `src/features/run/frameCodec.ts`, `src/lib/*`, `src/metrics/agentVitals.ts`,
   `src/styles/tokens.css`. Feature directories (`src/features/*`, `src/pages`) compose those
   contracts. Prefer adding to a feature dir over editing spine files; if a spine change is required,
   check every consumer and add/update tests first.
4. **Tests live next to the code.** Vitest picks up `src/**/*.{test,spec}.{ts,tsx}` (jsdom, setup in
   `src/test/setup.ts`). Playwright specs live under `e2e/`. Use Vitest for pure logic, property
   tests (fast-check), and component tests; use Playwright only for real-browser flows (streaming,
   navigation, file preview, reload/resume).
5. **Test ids are a stable contract.** Interactive and asserted elements carry `data-testid` attributes
   (e.g. `composer`, `composer-input`, `composer-send`, `composer-stop`, `scenario-select`,
   `chat-scroll`, `load-earlier`, `jump-to-latest`, `message-user`, `message-agent`, `plan-card`,
   `question-card`, `question-submit`, `subagent-card`, `subagent-toggle`, `subagent-steps`,
   `file-card`, `file-preview`, `file-preview-dialog`, `model-viewer`, `run-progress`,
   `reconnect-banner`, `stalled-banner`, `run-outcome`, `retry-run`, `sidebar`, `conversation-*`,
   `details-panel`, `details-toggle`, `history-error`, `perf-hud`). Prefer role/label queries where
   semantics suffice, but do not rename existing test ids without updating every test and E2E spec.
6. **E2E and port 3000.** Playwright targets `http://localhost:3000` with system Chrome
   (`channel: 'chrome'`). `webServer` must reuse an existing server locally (`reuseExistingServer:
   !process.env.CI`) and start `npm run dev` only in CI. In shared lab setups port 3000 may already be
   served by a preview server: E2E and agents must **not** start, restart or kill that process. Never
   change the port or add a fallback port (upstream CORS allows `localhost:3000` only).
7. **Commits and PRs.** Conventional Commits only (`feat|fix|docs|test|chore|ci|refactor(scope):
   summary`), atomic, imperative, no WIP commits in a PR. AI-assisted commits must end with the
   trailer `Co-developed-by: Qoder Implementation agent`. Never commit directly to `main`. Never
   `git push` from an implementation agent — pushing and opening PRs is a separate reviewer/gate
   step. One PR = one logical, user-visible vertical slice; keep it reviewable.
8. **Privacy gate before push / PR.** Committed docs and commit messages are public-facing. Scan the
   diff and commit messages and confirm:
   - the only real name is the `Author: Owen Shao` line at the top of `README.md`;
   - no email addresses, phone numbers, tokens/keys/secrets, or credentials;
   - no internal conversation or thread identifiers, no raw chat transcripts, no shared-run fixture
     dumps or hardcoded shared-run ids (describe shared runs as discovered via
     `GET api/conversations`);
   - no local machine paths or absolute user-directory paths — use repo-relative paths only;
   - no references to internal workspace tooling or private notes.
   A hit blocks the push. Recording the *concept* of the privacy gate in docs is fine; never record
   the sensitive values themselves.
9. **Parallel workers: claim-ledger practice.** When several agents edit concurrently, agree on
   **disjoint file globs** before writing (e.g. docs owner: `README.md`, `AGENTS.md`,
   `docs/decisions/**`, `.github/**`; test owners: `src/**/*.test.*`, `e2e/**`;
   config owner: `vite.config.ts`, `playwright.config.ts`). Do not edit another worker's files;
   do not run repo-wide mutating commands (`npm run build`, formatters, lockfile updates) that can
   race with others unless agreed. Report every changed path explicitly.
10. **No silent failure paths.** Network errors, malformed frames, storage failures and 404s must map
    to visible, actionable UI states; every `catch` either surfaces a state/message or is documented
    as best-effort (metrics, storage, progressive enhancement).

## How to add a card / timeline item type

1. Add the item interface and zod schema to `src/features/events/timelineTypes.ts` and include it in
   `timelineItemSchema` (persisted run overlays and question answers are validated with these
   schemas, so persistence needs no separate migration unless you change a schema's version).
2. Emit/produce it in `src/features/events/timelineBuilder.ts` (`applyWireEvent` switch or
   `settleResult` for tool results). Unknown wire types/actions must keep being ignored.
3. Render it: add a case in `src/features/chat/renderChatItem.tsx` and create the card component in
   `src/features/chat/cards/` using the design tokens (no raw hex colors; use token classes like
   `bg-card`, `text-muted-foreground`, `border-border`). Give the root element a `data-testid`.
   Cards rendered inside sub-agent transcripts receive `compact: true` — collapse nested complex
   cards accordingly.
4. Add unit tests for the builder output and component tests for the card (including unknown/malformed
   input), and update `README.md` if the item adds user-visible behaviour. If the item affects run
   progress labels, update `describeRunProgress` in `streamReducer.ts`.

## How to add a metric event

1. Extend the `AgentVitalEventName` union in `src/metrics/agentVitals.ts`.
2. Add an emit method that follows the existing rules: `performance.mark`/`measure` for durations
   (never `Date.now()` across awaits), round `duration_ms`, and stamp `ts` only via the internal
   `emit()`.
3. Update `summarizeVitals` so the dev HUD and Details panel can display it; add a tone entry in
   `src/features/perf/PerfHud.tsx` if appropriate.
4. Call it from the run controller / UI at the exact lifecycle point, with idempotency guards where
   events must fire once (`run_started`, `run_terminal` across reloads are persisted/deduped; echo and
   TTFP are once per `submit_id`).
5. Document the event in the README metrics table (name, trigger, fields, definition) and add tests
   for emission, dedupe and summary aggregation. For paint-based events, use the injected
   `requestFrame` double-rAF probe so tests stay deterministic.

## Troubleshooting

- **MSW worker not controlling on the first request.** `startMock()` registers and activates the
  service worker before the first render, but the very first request after a cold load can still race
  worker activation. Queries retry once for retryable errors, and a reload normally settles it. In
  dev, check DevTools → Application → Service Workers shows the worker activated, and hard-reload
  once after mock-backend changes (unregister the worker if stale).
- **Mock tasks are in-memory.** `POST api/tasks` state lives in page memory. A hard reload, second tab
  or closing/reopening the page loses the task server-side; the app resumes from the persisted
  watermark, gets a 404 and shows **Run interrupted** (`task_lost`) with the streamed items kept.
  This is expected. To re-test resume flows, use the same page without reloading (network drop /
  `drop` scenario / stall), or start a fresh run.
- **Port 3000 already in use.** `--strictPort` makes Vite fail instead of picking another port. In a
  shared lab a preview server may already serve port 3000 — reuse it (Playwright does locally), do
  not kill it. Only stop a process you started yourself.
- **Fixture fetch fails / empty history.** The mock backend fetches shared-run fixtures from
  `https://agent.api.dev.energent.ai` at startup. Check network access to that host; the API only
  allows the `http://localhost:3000` origin. `GET api/conversations` lists the available shared runs.
- **Stale localStorage after a schema change.** Run overlays are versioned (`version: 2`,
  `energent:run:*`, `energent:active-run:*`, `energent:conv-runs:*`, `energent:question-answers`,
  `energent-vitals:*`). Clear those keys in DevTools → Application → Local Storage if an old overlay
  fails validation (reads fail closed and are ignored).
- **Perf HUD missing in a production preview.** It renders only when `import.meta.env.DEV` or
  `VITE_ENABLE_PERF_HUD === '1'`. Run dev mode or rebuild with the env var set. The same metrics are
  always available via `window.__vitals` and the Details panel Telemetry section.
- **3D preview fallback.** `ModelViewer3D` is lazy and wrapped in `ErrorBoundary`/`Suspense`. If
  WebGL is unavailable the dialog shows the "3D preview unavailable" fallback and the Open link; the
  preview is intentionally procedural because the CDN blocks cross-origin reads of STEP/3MF binaries.
- **Sub-agent steps show "Only shared history runs keep sub-agent transcripts".** Expected for live
  and draft tasks: the transcript endpoint only serves shared runs; the 404 is rendered as a handled
  message, not an error state.
- **E2E video conversion fails.** `npm run e2e:videos:mp4` is optional and needs `ffmpeg`
  (`FFMPEG_PATH` or `ffmpeg-static`). The recorded WebM files under `test-results/` are still usable
  in `playwright-report/` without MP4 conversion.
