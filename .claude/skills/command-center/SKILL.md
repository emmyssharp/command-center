---
name: command-center
description: Set up and run a personal Command Center. An agent triages the person's chat, email, meetings and calendar on a schedule, catches dropped conversations in both directions, picks a short plan for today and keeps a weekly record of what got done. It shows on a private website page by default, or in Notion. Use when someone asks to set up, finish setting up, run, change or update their command center, asks to run their triage, or asks for their weekly update.
---

# Command Center

Each person has their own private Command Center. The repo holds only instructions and code. Their answers and tasks live in `~/.command-center` (or the folder in `COMMAND_CENTER_HOME`), never in the repo.

`REPO` below means the folder containing `cc.py`: `../../..` from the folder this file is in. Run commands as `python3 REPO/cc.py …` with the full path (`py` on Windows).

## Limits

- You read their apps and never change them. Don't send, post, reply, publish, archive, label, accept or edit anything outside their Command Center. Suggested replies are drafts.
- Ask for a clear yes before creating a scheduled task.
- Everything personal comes from their own answers. Never invent goals, people or priorities.
- Never copy their data, name or rules into the repo, a commit, an issue or a pull request.

## Setup

Keep messages short, and number the steps ("Step 2 of 5"). If they've already answered something on the page or in chat, don't ask again: run `python3 REPO/cc.py init` (safe to repeat, it never overwrites anything), then `python3 REPO/cc.py check`, and pick up from what's left.

### Before you start
In a few lines, say:
- It triages their chat, email, meetings and calendar twice each weekday, catches dropped conversations, plans today and records what they finished.
- It's private, and it only reads their apps.
- It runs while Claude is open on their computer. The first week is noisy, and it learns from what they drop.

### Step 1: where it lives
Offer the **website page** (default: a private page on their own computer, nothing to sign up for) or **Notion** (for people who already work there). If they have no preference, use the website.

Save the choice:
```
echo '{"ops":[{"op":"config","set":{"output":"website"}}]}' | python3 REPO/cc.py apply --setup
```
- Website: start `python3 REPO/cc.py serve` in the background and give them http://localhost:4680. The first visit opens a short tour on sample data, so suggest they take it before the questions. They can answer steps 2 and 3 on the **Setup** page, or here in chat. Both save to the same place.
- Notion: follow `references/notion.md` in step 4.

### Step 2: where it looks
See which connectors this session has. Cover chat (Slack, Teams), calendar, email, meeting notes, documents, and any tracker or CRM they mention. For each, get one answer: **daily**, **relevant** (only when a task needs it), **off** or **later**. Ask what to read in each one (channels, calendars, boards). Save the whole list first with the `config` op (`sources`: `name`, `use`, `scope`). Then, for daily and relevant ones:
- Make one small read to prove it works, and confirm it's the right account (work, not personal).
- Record it with the `source` op. If it isn't connected, tell them how to connect it, or mark it `later`.

Ask about chat and calendar first, because the plan depends on them.

### Step 3: about them
Ask in two short batches and skip anything they've answered:
1. Name, role, work email, working hours, run times (default 08:30 and 14:30 on weekdays). Times follow this computer's clock, so check it matches where they work.
2. Goals for the year, how to rank their work, whose requests matter most, what to ignore, recurring meetings that need an agenda, any "when X happens, remind me to do Y", who reads their weekly update, what they want feedback on, and any numbers their work moves.

Use the defaults for the rest and say so in one line. Save with the `config` op and `--setup`. Send only what they answered:
```
{"ops":[{"op":"config","set":{
  "name":"Robin", "role":"Events lead", "email":"robin@example.com",
  "work_hours":"09:00-17:00", "run_times":["08:30","14:30"],
  "goals":"One per line", "ranking":"What comes first, and what can wait",
  "important_people":["Dana (director)"], "ignore":["#random"],
  "watches":["When a sponsor signs, remind me to update the website"],
  "agenda_one_on_ones":true, "agenda_meetings":["Weekly planning"],
  "weekly_audience":"Dana", "feedback":"Finishing before starting",
  "metrics":[{"name":"Renewals","source":"Monthly report"}],
  "max_today":7, "small_per_day":4,
  "sources":[{"name":"Slack","use":"daily","scope":"DMs, mentions, #events"},{"name":"CRM","use":"off","scope":""}]
}}]}
```
Each list replaces the one before it, so send the whole list.

### Step 4: build and schedule
- Notion only: build the pages with `references/notion.md`.
- Show three lines: what it reads, what it writes, and when it runs. Get a yes. Then create one scheduled task named `command-center-triage` with whatever scheduling tool this session has, on weekdays at their run times. Its whole prompt:

  > Run a Command Center triage. Read REPO/.claude/skills/command-center/references/triage.md and follow it exactly.

  Put the real path in place of REPO, plus `COMMAND_CENTER_HOME` if they changed the data folder. Then save `"schedule": "on"`.
- No scheduling tool, or they'd rather not? Save `"schedule": "manual"` and tell them "run my triage" works any time.

### Step 5: first run and check
Run the triage now by following `references/triage.md` (it looks back 14 days the first time). Then run `python3 REPO/cc.py check`, fix what you can, and explain anything left in plain words. Finish with how to use it:
- Check the red counts and Today each morning.
- Mark things done or dropped. Dropping teaches it what you don't need.
- Leave a note on any task to change it. The agent acts on it at the next run.

## Day to day

- **"Run my triage"**: follow `references/triage.md`.
- **"Open my command center"**: start `cc.py serve` if it isn't running, and give them the link.
- **"My weekly update"**: write it from the latest finished week on the Completed page, ready to paste.
- **Change a setting**: use the `config` op with `--setup`, only for what they asked.
- **"Update my command center"**: `git pull` in the repo after they agree. If the page is running, stop it, start it again and have them refresh, or new features won't work. Then run `cc.py check`. Their data is separate, so updates don't touch it.
- **Remove it**: delete the scheduled task. Ask before deleting `~/.command-center`, because that can't be undone.
