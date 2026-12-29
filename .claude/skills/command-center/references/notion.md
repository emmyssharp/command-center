# Notion output

Use this when `config.output` is `notion`. Settings stay in `~/.command-center/config.json`. Tasks, the plan and the weekly record live in Notion. The website page stays empty, and the person can switch back at any time.

In this mode the code can't enforce the rules, so follow them yourself:
- Write only to the pages and database listed in `config.notion`. Never touch any other page.
- Never delete rows. Set Status to Dropped.
- Never change Priority, Size or Due when **Locked** is ticked. The only exception is raising Priority near a firm deadline.
- Never close a Project, and never reopen something the person closed.

## Build it (setup step 4)

Make everything private to the person. Save each id with `CC apply --setup`: `{"op":"config","set":{"notion":{"home":"…","tasks":"…","plan":"…","completed":"…"}}}`.

1. **Home page** "Command Center".
2. **Tasks database** inside it:

| Property | Type | Options or use |
|---|---|---|
| Task | Title | |
| Status | Select | Inbox, To do, In progress, Blocked, Waiting on reply, Check back later, Done, Dropped |
| Priority | Select | P0, P1, P2, P3 |
| Size | Select | Quick, Small, Medium, Large, Project |
| Type | Select | Task, Reply, Request, Waiting on, Check-back, Performance, Project, Agenda, Automation, Agent |
| Due / Check on / Completed | Date | |
| Suggested date | Checkbox | Ticked when the agent picked Due |
| Locked | Checkbox | The person set Priority, Size or Due |
| Today / Dropped conversation / On calendar | Checkbox | `focus`, `fell_through`, `on_calendar` |
| Picked by agent | Checkbox | The agent chose it for Today |
| Question / Note for agent / Context / Draft / At risk | Text | |
| Requested by / Source | Text | |
| Link | URL | |
| Decision | Select | Approve, Deny (automations only) |
| Blocked by / Parent | Relation to this database | |

3. **Views** on the home page: Today (Today is ticked, not closed), Dropped conversations, Questions (Question isn't empty), Calendar (by Due, On calendar ticked), Suggested automations, and All open grouped by Priority.
4. **Two pages** under it: "Today's plan" and "Completed".

Read each page back after writing it, and check that every view loads. If the connector can't create a view, tell the person which one to add by hand.

## Each run

Run `CC start` for the settings, then read the open rows and any with a Note for agent. Do the housekeeping it would normally do:
- Blocked, and everything in Blocked by is closed: set To do.
- Check on has arrived: set To do. If it was Waiting on reply, tick Dropped conversation.
- Firm Due (Suggested date not ticked): by the next business day P0, within 3 business days at least P1, within 7 days at least P2. Only raise it.
- A Question older than 2 business days: clear it and keep your guess.
- An Automation with no Decision after 14 days, or an Agenda whose date has passed: Dropped.
- Morning: untick Today where Picked by agent is ticked, then untick Picked by agent.

Then follow `triage.md`. Where it uses `CC apply`, write to Notion instead: tasks to the database, `day` and `plan` to "Today's plan" (replace the body), and `week` to its own section of "Completed", newest first. Use `CC apply` only for `source` and `learn`. End with `CC finish` as usual, and ignore the checks about tasks and today's schedule, since those look at the website's data.
