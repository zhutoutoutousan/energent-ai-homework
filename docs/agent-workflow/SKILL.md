---
name: agent-team-workflow
description: Run a multi-agent (multi-chat) engineering workflow around one repository — one canonical fact layer, per-domain chat ownership, a proposal protocol, disposable adversarial sub-agents, and hook-enforced privacy / review / PR-autonomy gates. Use when two or more long-lived AI agents or chats must cooperate on one deliverable without stepping on each other.
---

# Agent team workflow (sanitized)

> **Provenance.** This is the sanitized, repo-relative version of the workflow skill that ran the
> Energent.ai assessment workspace. It is documentation of a real setup, not the only way to run
> it: paths point into this repository, and personal/local details (machine paths, chat session
> IDs, credentials, private notes) were removed. The companion `hooks.json` shows how the gates
> are wired into the agents' lifecycles instead of relying on memory.

## 1. When to use

- A deliverable is big enough that one chat would lose context: review + research + implementation
  + QA + delivery running at the same time.
- Several agents write to the same repo and must never overwrite each other or the shared rules.
- You want gates (privacy, review, build health) enforced **mechanically**, not by prompting.

## 2. The shape

| Role | Kind | Owns |
|---|---|---|
| Coordinator | long-lived chat | relay between chats, the human's control room, the PR-autonomy policy ledger |
| Ground-Truth | long-lived chat | the single canonical fact file (kept **outside** this repo) — roles, rules, contracts, decisions |
| Purpose chats (assessment, UX research, implementation, QA, repo & delivery, learning) | long-lived, one per domain | one disjoint set of paths each; read the canon at the start of every work turn |
| Sub-agents | disposable, single-purpose | one task; read canon first; write only within assigned scope; report evidence to their parent |

Rules that make it work:

1. **Only Ground-Truth edits the canon.** Everyone else reads it and proposes.
2. **Proposal protocol** — any chat sends
   `PROPOSE | section | exact proposed text | reason`; Ground-Truth answers
   `ADOPTED / REJECTED / DEFERRED | reason`; on ADOPTED it edits the canon, bumps the version and
   records a dated change-log entry. Nothing is canonical until it is in the file.
3. **Claims before edits** — a worker registers the files it intends to touch (the claim map);
   two workers never claim the same file in flight.
4. **Evidence or it did not happen** — every report carries repro steps, logs, `file:line`,
   command + output. Claims without evidence are rejected.
5. **Independent verification** — adversarial/verifier sub-agents start from a fresh context and
   inspect only the artifact, never the implementer's conversation.
6. **One lane per gate** — implementation commits locally; delivery (repo & delivery) pushes,
   opens and merges PRs.

## 3. The gates

1. **Local gate** — lint, typecheck, unit/property tests, production build all exit 0 on the
   branch head; UI-flow slices also ship a passing end-to-end run with recorded video.
2. **Pre-push review gate** — a fresh-context reviewer sub-agent (security · pressure · edge-case,
   proportionate to the diff) reviews the local diff; findings are fixed or triaged; the verdict
   is written into the PR's Agent-workflow block.
3. **Privacy / PII gate** — added diff lines and commit messages are scanned for tokens/keys,
   UUIDs and session IDs, emails, phones, machine paths, raw notes, shared-run fixture data;
   any hit blocks the push. Re-run on the tip tree right before merge.
4. **PR autonomy policy** — a small machine-readable policy states the criteria to *create* a PR,
   the criteria to *accept & merge* it, and a short *always ask the human* list (sensitive data,
   force-push/history rewrite, external actions, scope/canon changes, stuck on red). The
   coordinator logs every decision against those criteria.
5. **QA closed loop** — scheduled scanner rounds open labelled issues on the repo; implementation
   PRs close them (`Fixes #N`); the next round re-checks.

## 4. Hooks — how the gates reach the agents

Hooks bind the workflow to the agent lifecycle so no step depends on the model remembering it.
The concrete wiring is in [`hooks.json`](hooks.json):

| Hook event | What it does |
|---|---|
| `SessionStart` | injects the canon pointer + ownership table + workspace search routing into every new chat, and appends a line to the local activation log (which chats/agents are live) |
| `UserPromptSubmit` (matcher: delivery/verification chats) | reminds the agent of the PR-autonomy policy and the always-ask list before it plans any git action |
| `PreToolUse` (matcher: shell `git push`, `gh pr create`, `gh pr merge`) | runs the **privacy scan** on the outgoing range/tip tree and the **pre-push review check**; a hit exits non-zero and blocks the tool call |
| `PostToolUse` (matcher: file writes/edits) | checks edits against the claim map; warns on out-of-claim files |
| `SubagentStop` | stores the sub-agent's verdict/evidence summary next to the artifact so the parent chat (and the PR body) can cite it |
| `Stop` | emits the chat's final report line (what changed, evidence, open items) for the coordinator relay |
| schedule (every 3 h) | launches the QA round: scanners → `qa/status.json` → labelled GitHub issues |

The hook scripts live outside the deliverable repo on purpose (they contain local paths and
machine-specific tooling). `hooks.json` shows the exact events, matchers and command shapes; the
script names refer to the workspace-local `qa/` and hook tooling.

## 5. Anti-patterns this prevents

- Two chats editing the same rules file (canon is single-writer; proposals carry exact text).
- "It works on my run" reports (evidence requirement + fresh-context reviewers).
- Secrets or session IDs in public history (privacy hook runs before the push exists).
- Unbounded PRs (size gate, one slice = one branch = one PR, stacked when dependent).
- Gate fatigue (autonomy policy: act by default, ask only on the always-ask list).
