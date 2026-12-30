# How it works

```
Your apps ──(read only)──> Agent, on a schedule ──> cc.py ──> ~/.command-center ──> Website page
                                ^                (checks every change)                    │
                                └──────────── your edits, notes and decisions ────────────┘
```

## The parts

| Part | File | What it does |
|---|---|---|
| Onboarding | `.claude/skills/command-center/SKILL.md` | Walks you through setup and handles requests like "run my triage" |
| Triage | `references/triage.md` in the same folder | What the agent does on each run |
| Notion option | `references/notion.md` in the same folder | How to keep everything in Notion instead |
| Rules and storage | `command_center/store.py` | Checks and saves every change |
| Website | `command_center/server.py`, `web/` | The page you look at |
| Product tour | `web/tour.js` | Walks through a made-up day. It never reads or saves your tasks |
| Command line | `cc.py` | How the agent and you talk to the store |
| Demo | `command_center/demo.py` | Fictional data for trying it and for tests |

## Judgment and rules

The agent handles judgment: is this message a request, how big is it, what matters most. The code handles rules that must always hold:

- If you set a priority, size, date or title, the agent can't overwrite it. It can only raise the priority as a firm deadline gets close.
- If you close a task, the agent can't reopen it. Only you can close a project.
- Only you can approve an automation.
- Blocked tasks reopen when everything they were waiting for is closed.
- Questions disappear after 2 business days, and the agent keeps its guess.
- If one change in a batch is invalid, none are saved.

The exception is a change you asked for in a note, which the agent marks as requested.

## What a week looks like

| When | What happens |
|---|---|
| Every run | Applies your notes, reads your sources, adds and closes tasks, updates the plan |
| Mornings | Picks today's tasks and checks the last 10 business days for messages you never answered |
| Afternoons | Updates this week's record, adds only what's urgent |
| Friday afternoon | Learns from what you dropped, suggests up to 3 automations |
| Monday morning | Finishes last week's record and plans the new week |

## Lessons built in

- One date per task. Dates the agent picked say "Aim for" and never raise an alarm.
- You never have to answer a question. The agent always makes a guess first.
- Dropped conversations go into Today when they matter, because nobody opens a separate list.
- A few small tasks get picked each day, or they sit forever.
- The calendar stays short. A crowded one stops being read.
- Routine meetings don't get prep tasks, only an agenda when there's something to discuss.
- A nudge is said once, not on every run.

## Changing it

- Times, limits, goals and sources: the Setup page, or ask Claude.
- What counts as a task, or how the plan reads: `triage.md`.
- A rule that must always hold: `store.py`, plus a test.
- The look: the colors at the top of `web/style.css`.

Using another agent? Anything that can run a command and read your apps can follow `triage.md`.
