# ADR 0004 — Testing and CI

## Context

The brief requires strict TypeScript, CI and tests, and the codebase has several high-risk pure
algorithms (SSE parsing, exactly-once frame reduction, timeline building, id de-duplication, markdown
sanitization, metric aggregation) plus real-browser behaviours (virtualized 4,200+ message history,
streaming, reconnect/stall UI, lazy 3D preview, reload resume). Tests must be fast enough to run on
every change, deterministic, and leave evidence (video/report artifacts) for review.

## Decision

- **Test pyramid.**
  1. **Logic and property tests** (Vitest, node/jsdom, no network): SSE parser chunk-split
     invariance; stream reducer exactly-once/contiguous-id/terminal-stickiness and frame-permutation
     invariance with `fast-check`; timeline builder pairing/unknown-type handling; `mergeTimeline`
     idempotence, dedupe and order preservation; markdown XSS sanitization (script/style/img/iframe
     payloads stripped, external links hardened); `agentVitals` emission, double-rAF paint timing
     with an injected `requestFrame`, persisted `run_terminal` dedupe and `summarizeVitals`; run
     persistence schema validation; formatters and virtual-math helpers.
  2. **Component tests** (Vitest + jsdom + Testing Library + user-event): cards (message, plan,
     question, sub-agent including lazy-load/404 states, output file), composer (scenario picker,
     send/stop, disabled states), timeline behaviours (virtualized rows, load earlier, jump to
     latest), sidebar (search, keyboard nav, error/empty states), run outcome notices, details panel,
     theme toggle. API modules are stubbed at the `src/api` boundary; `src/test/setup.ts` provides
     jsdom shims (`matchMedia`, `ResizeObserver`, scroll methods) and cleanup.
  3. **End-to-end** (Playwright, `e2e/`): real Chrome flows against the app on
     `http://localhost:3000` with the official mock backend — conversation list, shared history and
     "Load earlier messages", live streaming run, scenario flows (error, stall/reconnect, stop),
     sub-agent expansion, file preview dialog (incl. 3D fallback path), reload resume/interruption.
- **Playwright uses system Chrome (`channel: 'chrome'`).** Avoids downloading a bundled browser that
  may not match environment policies, matches the browser reviewers actually use, and the brief's
  target shell is Chromium-based.
- **`webServer` reuse rule.** `webServer` targets `http://localhost:3000`. Locally it reuses an
  existing server (`reuseExistingServer: !process.env.CI`) because shared lab setups may already be
  serving port 3000 (e.g. a preview server) — E2E must not start or kill that process. On CI the port
  is free and Playwright starts `npm run dev`. The port is fixed because the upstream fixture API only
  allows the `localhost:3000` origin.
- **Artifacts and gitignore.** Playwright writes videos to `test-results/` and the HTML report to
  `playwright-report/`; traces/screenshots follow the same location. `test-results/`,
  `playwright-report/`, `blob-report/`, `coverage/`, `dist/`, `node_modules/`, `*.tsbuildinfo` and
  `.env*` (except `.env.example`) are gitignored — artifacts are evidence for the PR, never committed.
  `npm run e2e:report` opens the report; `npm run e2e:videos:mp4` (optional, needs ffmpeg via
  `FFMPEG_PATH` or `ffmpeg-static`) converts recorded videos to MP4 for sharing.
- **CI (`.github/workflows/ci.yml`, GitHub Actions).**
  - Triggers: `push` to `main` and `feat/**`, plus `pull_request`; `permissions: contents: read`;
    concurrency per workflow+ref with `cancel-in-progress: true`.
  - `lint`: Node 20 with npm cache, `npm ci`, `npm run lint`, `npm run typecheck`.
  - `test-build`: Node 20, `npm ci`, `npm test`, `npm run build`; uploads `dist/` artifact.
  - `e2e` (needs `test-build`): Node 20, `npm ci`, `npx playwright install --with-deps chrome`,
    `npm run e2e`; uploads `test-results/` and `playwright-report/` with `if: always()` (retention 14
    days) so failures still leave video/report evidence.
  - Standard pinned actions: `actions/checkout@v4`, `actions/setup-node@v4`,
    `actions/upload-artifact@v4`.

## Alternatives rejected

- **Playwright-bundled Chromium download:** larger CI time and an extra browser dependency; the
  system Chrome channel is sufficient and deterministic on `ubuntu-latest` with
  `playwright install --with-deps chrome`.
- **jsdom-only tests (no E2E):** virtualization, SSE streaming, lazy chunks and reload persistence
  cannot be validated without a real browser; the brief explicitly asks for E2E with video evidence.
- **E2E on a random port:** upstream CORS only permits `localhost:3000`; a different origin breaks
  shared-run fixture requests.
- **Starting a second server unconditionally in local E2E:** conflicts with an existing preview
  server on port 3000 in shared lab machines.
- **Committing recorded videos/reports or coverage HTML:** bloats the repo and can leak environment
  details/session data; artifacts stay gitignored and are attached to PRs/CI runs instead.
- **Single CI job running everything sequentially:** slower feedback; splitting lint/typecheck, unit
  tests + build, and E2E lets cheap failures surface early and keeps E2E artifacts isolated.

## Consequences

- Fast, deterministic unit/property tests cover the failure-prone pure logic; E2E covers the browser
  behaviours that matter to users, with video/report artifacts on every run.
- E2E history tests have a **known network dependency**: the mock backend fetches shared-run fixtures
  from the public upstream API (`https://agent.api.dev.energent.ai`) at startup. If the upstream host
  is unreachable or its CORS/origin rules change, those E2E specs fail while lint, typecheck, unit
  tests and build remain independent of network access beyond `npm ci`.
- CI requires Chrome installation steps (`--with-deps`) on the runner; local runs use the developer's
  installed Chrome.
- Video conversion to MP4 is deliberately optional and not part of CI (no ffmpeg requirement on
  runners).
