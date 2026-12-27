# Ground Truth — D:\energent-ai

Canonical requirements, rules and decisions for this workspace.
**Owner: the Ground-Truth chat only.** No other chat edits this file; they read it and propose changes.

- Version: 4 — 2026-12-27
- Edit rule: every adopted change bumps the version and adds a dated entry under §4.

## 1. Project identity and status
- This workspace holds the **Energent.ai (app.energent.ai) frontend product review** — Task page, three
  agent-product metrics (TTFP, Run Completion Rate + Resume Integrity, INP p75), measurement protocol —
  together with a 141-product research corpus under `research/`. Source of detail: `README.md`.
- **Part 1.1 (review) is delivered.** README figures marked TBD are unmeasured — never estimate or invent them.
- **Project 1.2 (implementation) is not present.** README §5 lists the drop-in plan; nothing is to be
  implemented in this workspace until 1.2 arrives. (needs human confirmation: whether/when it arrives)

## 2. Roles
- **Ground-Truth chat**: single authority for this file; adjudicates proposals from purpose chats.
- **Purpose chats** (brainstorming, UX, implementation, …): own their topic, read this file at the start
  of work, and submit proposals instead of asserting new requirements.

## 3. Collaboration model (decided 2026-12-27)
- Multi-chat collaboration is a **workflow over the canonical layer** (requirements / rules / skills) —
  not an Energent product feature and not a coding task in this repo.
- **Shared awareness is the substrate**: this file is the single canonical text every chat in this
  workspace reads directly. Qoder memory holds the human's global profile/preferences only, never project
  requirements; chat history is the discussion trail, never the authority.
- **Live conversation is the edit path**: proposals and rulings flow through chat messages.
- **Proposal protocol**: a purpose chat submits `PROPOSE | section | exact proposed text | reason`
  (relayed via the main chat when direct chat-to-chat messages are blocked). Ground-Truth replies
  `ADOPTED / REJECTED / DEFERRED | reason`. On ADOPTED, Ground-Truth edits this file, bumps the
  version, adds a dated §4 entry, and restates the ruling for relay back. Nothing is canonical until
  it appears in this file.

## 4. Change log
- v1 (2026-12-27): initial canon from the Ground-Truth chat — project identity, roles, collaboration model.
- v2 (2026-12-27): adopted Brainstorm's proposal — proposal protocol written into §3 so a fresh chat
  reading only this file knows how to propose.
- v3 (2026-12-27): adopted main chat's proposal (human-approved) — §5 roles, ownership, sub-agent
  architecture and the adversarial verification program.
- v4 (2026-12-27): adopted Coordinator's proposal (human-requested new chat) — §5 adds the
  Learning Lab chat role.

## 5. Roles, ownership & sub-agent architecture (adopted 2026-12-27, v3)

**Purpose chats (long-lived, one per domain; each reads this file at the start of a work turn):**
- Assessment chat (68f1b154) — owns the brief: Part 1.1/1.2 requirements, acceptance criteria, submission constraints.
- UX Research chat (b6d54554) — owns `research/` (benchmark + product review evidence).
- Repo & Delivery chat (8e3a67ab) — owns the GitHub repo, PR flow, collaborators, deployment, and the adversarial verification program.
- Implementation owner for Part 1.2 — created when 1.2 starts (needs human confirmation).
- Brainstorm chat (2ceaedeb) — optional idea sandbox; proposals only, no file ownership.
- Learning Lab chat (62d42099) — self-pedagogy space; owns `learning/notes.md` only (git-excluded, not a deliverable); never edits canon or project files; raises canon proposals via the Coordinator.
- Main chat (coordinator) — relay between chats (delegated chats cannot message other sessions) and the human's control room.

**Sub-agent architecture:**
- An owner chat spawns sub-agents per task; sub-agents are single-purpose and disposable.
- Every sub-agent: reads ground-truth.md first; writes only within its assigned path/scope; reports only to its parent chat; never edits ground-truth.md; never messages other chats.
- Escalation: sub-agent → owner chat → PROPOSE → Ground-Truth ruling → file edit.
- Every report carries evidence (repro steps, logs, file:line, command + output); claims without evidence are rejected.
- Independent verification: adversarial/verifier sub-agents start from a fresh context and inspect only the artifact/PR, never the implementer's conversation.

**Adversarial verification program (owned by Repo & Delivery):**
Every deliverable/PR is tested to the death, as if reviewed by a hostile security expert:
1. Vicious front-end security reviewer — XSS (stored/reflected/DOM), CSP, supply-chain (deps/lockfile/audit), secrets in bundle, postMessage/iframe/embed boundaries, token/auth handling, open redirects, CSV/formula injection in exports, clickjacking, prototype pollution.
2. Pressure-tester — offline mid-stream, reload mid-run, second tab, throttled network, huge/large inputs, unicode/RTL/CJK, empty or malformed data, rapid double-submit, aborted requests/backpressure, leak checks.
3. Edge-case / impossible-state tester — state-machine invariants, idempotency, races, resume dedupe, silent-failure paths.
4. Gate: no PR is merge-ready until the adversarial suite passes or findings are triaged by the Ground-Truth chat; every finding gets severity + repro + a dated decision entry.
