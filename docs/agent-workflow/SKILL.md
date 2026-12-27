---
name: energent-team-workflow
description: Multi-chat agent team workflow used to build this deliverable — roles, hub digital twin, PR autonomy policy, QA closed loop, and privacy rules. Use when coordinating agents on this repository or running a review/QA round.
---

# Energent team workflow (sanitized)

This is the working agreement the agents used to build Part 1.1 and Part 1.2 in one day.
It is a sanitized version of the internal workspace instructions: personal tooling, local paths,
session identifiers and private notes were removed.

## Roles (each an independent chat with its own lane)

| Role | Owns | Does |
|---|---|---|
| Coordinator | hub, relay, steering | splits work, relays decisions, keeps the hub truthful |
| Ground Truth | `ground-truth.md` (canon) | sole editor of requirements/rules; PROPOSE → ADOPTED |
| Assessment | brief & rubric | turns the assignment brief into acceptance criteria |
| Product Manager | requirements, ideas | prioritized requirements, hypotheses, experiment plans |
| UX Research | `research/` | 141-product benchmark, UX research series, metric reasoning |
| Implementation | `src/`, tests, `docs/decisions/` | ships the app in small slices; runs the local gate |
| Repo & Delivery | GitHub PRs/merges | follows the PR autonomy policy, privacy scan, adversarial checks |
| QA — Break the App | `qa/`, GitHub issues | free scanner swarm + adversarial probing → issues → verify fixes |
| Learning Lab | local notes only | never committed |

## Loop

1. **Plan** — slices are listed in the hub backlog; a worker claims the files it will touch in the
   claim ledger so two agents never edit the same file at once.
2. **Build** — one slice per branch (`feat/p12-NN-*`), conventional commits, local gate green
   (lint, typecheck, tests, build, E2E for UI changes).
3. **Review & merge** — PR autonomy policy: create when local gate + E2E + two reviews + privacy
   scan + size budget pass; accept when CI is green, no blockers, tip tree re-scanned, no
   always-ask item triggered (sensitive data, force-push, external actions, scope change, stuck red).
4. **QA closed loop** — independent QA runs repeating rounds: free scanners (npm audit, osv-scanner,
   semgrep OSS, detect-secrets, gitleaks, ESLint, knip) + adversarial Playwright probing → dedupe →
   file GitHub issues (`qa`, `qa/<type>`, `sev:*`, `src:*`, milestone per round) → developers fix
   with `Fixes #N` → next round re-verifies and reopens if a defect returns.
5. **Record** — status, decisions, claims and QA rounds are written to local hub files so the hub
   stays a live, truthful mirror ("digital twin") of the process.

## Non-negotiables

- Evidence over assertion: every claim has a source or a measurement; TBD stays TBD.
- Synthetic UX studies are labelled SYNTHETIC; never presented as real user data.
- Privacy: repo-relative paths only in anything committed; no names beyond `Author: Owen Shao`,
  no emails, tokens, session IDs, local paths, raw chat transcripts or shared-run fixtures.
- Hub and internal notes stay local-only; nothing is exposed publicly.
- Free tools only; skipped tools are recorded, never faked.
