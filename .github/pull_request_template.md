## What & why

<!-- One logical, user-visible change. Link the brief/issue if applicable. -->

-

## How

<!-- Key decisions and rejected alternatives. Reference an ADR in docs/decisions/ when one applies. -->

- Decision:
- Rejected alternatives:

## Evidence

<!-- Paste commands + output. Keep it reproducible. -->

- Commands run:
  - `npm run lint` —
  - `npm run typecheck` —
  - `npm test` — (test counts: __ passed / __ files)
  - `npm run build` — (bundle size / chunk notes)
  - `npm run e2e` — (specs passed; artifacts: `test-results/`, `playwright-report/`)
- Screenshots / video:
- Notes (known gaps, skipped checks, network dependencies):

## Agent workflow

<!-- Implementing session + sub-agents used; adversarial tester verdicts; human gate. -->

- Implementing agent / sub-agents:
- Adversarial reviewers (security, pressure, edge-case) and verdicts:
- Human gate (approval / merge decision):

## Risk & rollback

- Risk:
- Rollback: revert this PR (no data migrations; localStorage keys are schema-versioned and fail
  closed).

## Checklist

- [ ] Tests added/updated for the change (unit/property/component and/or E2E as appropriate)
- [ ] No secrets, tokens, credentials, or private data in the diff or commit messages
- [ ] New dependencies justified (or none added)
- [ ] Docs updated (`README.md`, `AGENTS.md`, `docs/decisions/`) when behaviour or contracts change
- [ ] Privacy gate passed (only `Author: Owen Shao` as a real name; no emails, tokens, internal
      identifiers, raw transcripts, shared-run dumps, or local machine paths)
- [ ] Claims in this description are backed by the evidence above
