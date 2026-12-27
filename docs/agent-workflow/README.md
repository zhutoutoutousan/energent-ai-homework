# Agent workflow — skill, hooks and the hub

This folder shows how the work was organised by a team of AI agents in parallel chats, steered by a
human (Owen Shao) and mirrored live in a local hub.

| File | What it is |
|---|---|
| `SKILL.md` | Sanitized team-workflow skill: roles, loop, PR autonomy rules, QA closed loop, privacy rules |
| `hooks.json` | Sanitized hook wiring: how hooks connect AI agents to gates, claim checks, context injection and scheduled QA rounds |
| `../process.md` | The process document: how the collaboration and delivery gates work |
| `../decisions/` | Architecture decision records for the implementation |

## How hooks connect the AI agents

Hooks are the automation layer around each agent turn:

- **PreToolUse (before a shell command runs)** — privacy gate (blocks outward/repo writes that
  contain local paths, tokens, session IDs, emails or non-author names) and claim gate (fails if a
  file is currently claimed by another agent, so parallel workers never collide).
- **PostToolUse (after an edit)** — re-runs the hub consistency gate so dashboards and status files
  stay in sync with the repository.
- **UserPromptSubmit (before each prompt)** — injects the current team state (roles, open QA
  issues, claimed files) so every chat reasons from the same facts.
- **Automations** — a scheduled job (every 3 hours) runs one full QA round per
  `qa/ISSUE-PROTOCOL.md`: free scanner swarm → adversarial probing → GitHub issues → verify → record.

The original local settings contained personal hooks (personal mail and tunnel helpers) that are
unrelated to this deliverable; they were removed and replaced with the generic gates above.
`sanitized: true` — no local paths, credentials or session identifiers are included.
