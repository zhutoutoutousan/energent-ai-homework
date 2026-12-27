# ADR 0001 — Stack: Vite 6, React 19, strict TypeScript, Tailwind v4 tokens

## Context

Part 1.2 asks for a production-grade Task page for an AI agent product: long histories (thousands of
messages), streaming updates, rich cards (markdown, plans, questions, sub-agents, files, 3D models),
the official mock backend on port 3000, strict TypeScript, CI and tests. The page must stay responsive
while output streams and must be reviewable by engineers who will read the code and the decisions.

## Decision

- **Vite 6 + React 19 + TypeScript 5.8 (strict).** `@vitejs/plugin-react`, ES2022 output, manual
  vendor chunks (`vendor-react`, `vendor-router`, `vendor-query`, `vendor-markdown`,
  `vendor-highlight`, `vendor-three`). `tsconfig.app.json` enables `strict`,
  `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`,
  `erasableSyntaxOnly`, `noUnusedLocals/Parameters`. ESLint uses `strictTypeChecked` +
  `stylisticTypeChecked` and `no-unnecessary-condition` as an error.
- **Tailwind CSS v4 via `@tailwindcss/vite` with CSS custom-property tokens.** `src/styles/tokens.css`
  defines light values on `:root`/`.light` and dark overrides on `.dark`; `src/styles/index.css` maps
  them into Tailwind's `@theme inline` and a `@custom-variant dark` selector. Theme preference uses
  the same `energent-ui-theme` key and values (`light | dark | system`) as the live product, applied to
  `<html>` by an inline script in `index.html` before first paint (no flash of wrong theme).
- **React Router 7 (`react-router-dom`)** with two routes: `/` (mints a `draft_*` conversation id) and
  `/tasks/:conversationId`; unknown routes redirect to `/`.
- **Server state vs run state split.** TanStack Query 5 owns server data (`GET api/conversations`,
  paged shared history via `useInfiniteQuery`, lazy sub-agent transcripts) with retry-once for
  retryable `ApiError`s. Zustand 5 owns client run state (runs, active run per conversation,
  connection status, locally stored question answers) because SSE frames apply at high frequency and
  must be coalesced and persisted independently of query cache semantics.
- **`@tanstack/react-virtual`** for the chat timeline: only visible rows render, rows are dynamically
  measured, overscan 8, with bottom-follow, jump-to-latest and prepend scroll anchoring.
- **zod at the API boundary.** Every JSON response and every SSE frame payload is parsed with zod
  (`src/api/types.ts`); the wire event schema is `.passthrough()` and tolerant of unknown
  types/actions/fields. Persisted run overlays are re-validated with the same schemas.
- **Markdown: `marked` → DOMPurify (strict allow-list) → `highlight.js`** for registered languages,
  with copy buttons and hardened external links. The sanitizer forbids `style`, `script`, `iframe`,
  `img`, `svg`, forms and event attributes; rendered HTML is memoized (600 entries).
- **Lazy three.js viewer.** `ModelViewer3D` is imported with `React.lazy`, rendered inside `Suspense`
  + `ErrorBoundary` in `FilePreviewDialog`; three.js is split into `vendor-three` and the viewer into
  its own chunk, so it is only downloaded when a STEP/3MF preview is opened. The preview is procedural
  WebGL (orbit controls, cleanup, resize observer) because the delivery CDN does not allow
  cross-origin reads of the binary.

## Alternatives rejected

- **Next.js / Remix:** no SSR or server routes are needed; the mock backend is a browser service
  worker and the product is an SPA. Extra framework weight for no benefit.
- **Loose TypeScript + runtime-only validation:** the brief requires strict TS; strict compiler flags
  plus zod at the network boundary catch both compile-time and wire-shape defects.
- **Tailwind default palette instead of tokens:** the page should visually match the captured
  Energent design system, including light/dark; tokens are the single source for both themes.
- **Putting run state in React Query cache / React context:** high-frequency SSE application would
  thrash cache invalidation and re-render broad subtrees; a Zustand store with coalesced publishes is
  simpler and testable as a pure reducer around it.
- **Plain list rendering for chat:** a 4,200+ message history with variable-height markdown cards
  cannot be rendered eagerly without dominating main-thread work (an INP risk the Part 1.1 review
  explicitly targets).
- **`dangerouslySetInnerHTML` with raw `marked` output or `react-markdown` with raw HTML:** untrusted
  assistant text is rendered; an explicit DOMPurify allow-list is easier to audit.
- **Eagerly bundling three.js / parsing STEP client-side:** wastes boot bytes on every visit and the
  CDN blocks cross-origin reads anyway.

## Consequences

- Bundle is split into predictable vendor chunks; the main chunk still includes the vendored mock
  backend (documented gap) and the three.js chunk is loaded on demand only.
- Strict compiler + ESLint rules slow down quick hacks: optional fields must be modelled explicitly
  (`exactOptionalPropertyTypes`) and redundant conditions are errors.
- Tailwind v4 tokens require keeping `tokens.css` and the `@theme inline` mapping in sync when adding
  a token.
- Two state layers (Query + Zustand) mean server history and local run overlays must be merged
  deliberately — handled by `mergeTimeline` and covered by property tests.
