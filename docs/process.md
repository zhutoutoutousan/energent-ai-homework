# How this workspace was produced — roles, collaboration model, decision log

This repository is a take-home deliverable produced on 2026-12-27 with a multi-agent workflow: several
purpose-scoped AI chats collaborating over one canonical requirements file, with an adversarial
verification suite gating every pull request. This document is the distilled, ID-free process record.
Raw chat transcripts are **not** committed here — they live in a separate private archive outside this
repository, not part of the deliverable.

## 1. Architecture at a glance

- **Shared awareness is the substrate.** A single canonical text (requirements, rules, decisions, a
  versioned change log) is the one authority every chat reads at the start of a work turn. Chat history
  is the discussion trail, never the authority. Nothing is canonical until it appears in the canon with
  a dated entry.
- **Live conversation is the edit path.** A chat that wants a change submits a proposal in a fixed
  format — `PROPOSE | section | exact proposed text | reason`. The authority chat replies
  `ADOPTED / REJECTED / DEFERRED | reason`. On ADOPTED it edits the canon, bumps the version, adds a
  dated change-log entry, and restates the ruling for relay back.
- **Coordinator relays between chats.** Chat-to-chat messages are blocked; proposals, rulings and
  reports flow through a coordinator chat that also serves as the human's control room.
- **Sub-agents are single-purpose and disposable.** An owner chat spawns them per task. Each reads the
  canon first, writes only within its assigned path, reports only to its parent chat with evidence
  (repro steps, logs, file:line, command + output), never edits the canon, and never messages other
  chats. Claims without evidence are rejected.

## 2. Roles (one long-lived chat per domain)

| Role | Ownership |
|---|---|
| Ground-Truth | Single authority for the canonical requirements/rules file; adjudicates proposals |
| Assessment | The brief: Part 1.1/1.2 requirements, acceptance criteria, submission constraints |
| UX Research | `research/` — benchmark + product review evidence |
| Repo & Delivery | GitHub repo, PR flow, collaborators, deployment, adversarial verification program |
| Implementation | Part 1.2 owner — created when 1.2 starts (needs human confirmation: whether/when 1.2 arrives) |
| Brainstorm | Optional idea sandbox; proposals only, no file ownership |
| Learning Lab | Self-pedagogy notes only, git-excluded, not a deliverable, never edits project files |
| Coordinator (main) | Relay between chats; the human's control room |

## 3. Adversarial verification program (owned by Repo & Delivery)

Every deliverable/PR is tested to the death, as if reviewed by a hostile security expert.
Fresh-context verifier sub-agents inspect only the artifact/PR — never the implementer's conversation:

1. **Vicious front-end security reviewer** — XSS (stored/reflected/DOM), CSP, supply-chain
   (deps/lockfile/audit), secrets in bundle, postMessage/iframe/embed boundaries, token/auth handling,
   open redirects, CSV/formula injection in exports, clickjacking, prototype pollution.
2. **Pressure-tester** — offline mid-stream, reload mid-run, second tab, throttled network,
   huge/large inputs, unicode/RTL/CJK, empty or malformed data, rapid double-submit, aborted
   requests/backpressure, leak checks.
3. **Edge-case / impossible-state tester** — state-machine invariants, idempotency, races, resume
   dedupe, silent-failure paths.
4. **Gate** — no PR is merge-ready until the suite passes or findings are triaged by Ground-Truth;
   every finding gets severity + repro + a dated decision entry.

PR #1's verification report is posted in its PR thread. Its findings are open at the time of writing:
PR #1 stays unmerged until they are fixed or triaged per the gate.

## 4. Decision log

Entries record canon rulings (adopted into the canonical requirements file); items labelled
*repository event* are workspace/repository actions recorded here for the audit trail.

- **2026-12-27** — Multi-chat collaboration model defined: canonical fact layer, proposal protocol
  written into the canon so a fresh chat reading only the canon knows how to propose.
- **2026-12-27** — Roles, ownership, sub-agent architecture and the adversarial verification program
  adopted into the canon (human-approved).
- **2026-12-27** — Learning Lab role added (human-requested new chat).
- **2026-12-27** — Deliverable-repo rule adopted (human decision): the deliverable repo carries
  distilled process docs only — architecture, roles, decision log — with internal chat/session IDs
  stripped. Raw chat transcripts are never committed; they live in a separate private archive outside
  the deliverable repo and are referenced, not embedded.
- **2026-12-27** — Human-confirmed facts recorded: the README author line uses the confirmed English
  name `Owen Shao`; the five invited accounts are the four brief examiners plus `EnergentAI`;
  Part 1.2 code is not yet in the workspace, so nothing is implemented and all unmeasured Task-page
  metric start values stay **TBD**.
- **2026-12-27** — *repository event* — Private repository created, collaborators invited, Part 1.1
  (README review + `research/` corpus) delivered as PR #1.
- **2026-12-27** — *repository event* — PR #1 adversarial suite ran: three fresh-context verifiers
  returned PASS WITH FINDINGS; PR #1 held unmerged pending triage/fixes per the gate.
- **2026-12-27** — *repository event* — The canonical workspace file (which carries internal chat IDs
  for relaying) is not part of this repository's tree: it is kept local only (git-ignored). This
  distilled, ID-free process document is the process record that ships (follow-up PR).

## 5. Repository hygiene

Mirrored by `.gitignore`:

- Local-only, never part of the deliverable: `hub/` (local workspace dashboard), `learning/`
  (non-deliverable study notes), and the canonical workspace file itself.
- Reserved for the private transcript archive if it ever sits under the workspace: `archive/`,
  `transcripts/`, `*.jsonl`. The archive itself lives outside this repository.
- Standard Node/build/test/env artifacts from Part 1.2 onward (`node_modules/`, `dist/`, `coverage/`,
  `test-results/`, `playwright-report/`, `.env*` with `.env.example` / `.env.sample` kept trackable).

