"""Made-up data for `cc.py demo` and the tests. Every person and company here is fictional."""
import datetime as dt

from .store import add_business_days, apply_ops, week_of


def fill(store, now=None):
    now = now or dt.datetime.now()
    today = now.date()

    def day(n):
        return add_business_days(today, n).isoformat()

    monday = week_of(today.isoformat())
    last_monday = (dt.date.fromisoformat(monday) - dt.timedelta(days=7)).isoformat()
    config = {
        "name": "Robin", "role": "Events lead at a small museum", "work_hours": "09:00-17:00",
        "goals": "Open the spring exhibition on time\nGrow member renewals from 61% to 70%",
        "ranking": "The spring exhibition comes first. Anything a lender or sponsor is waiting on beats internal work.",
        "important_people": ["Dana Okafor (director)", "Lenders and sponsors"],
        "sources": [
            {"name": "Team chat", "use": "daily", "ok": True, "scope": "DMs, mentions, #exhibitions"},
            {"name": "Calendar", "use": "daily", "ok": True, "scope": "Work calendar"},
            {"name": "Email", "use": "daily", "ok": True, "scope": "Work inbox"},
            {"name": "Meeting notes", "use": "later", "scope": ""},
            {"name": "CRM", "use": "off", "scope": ""}],
        "metrics": [{"name": "Member renewals", "this_week": "64%", "last_week": "63%", "source": "Membership report"},
                    {"name": "Exhibition RSVPs", "this_week": "212", "last_week": "148", "source": "Ticketing page"}],
        "feedback": "Finishing big things before starting new ones", "schedule": "on",
    }

    def add(title, **fields):
        return {"op": "add", "task": dict(title=title, **fields)}

    ops = [
        {"op": "config", "set": config},
        add("Project: Spring exhibition", type="project", priority="P1", size="project", source="Manual"),  # t1
        add("Send the signed loan agreement to Harbor Gallery", type="request", priority="P0", size="small",
            due=day(0), due_kind="firm", focus=True, parent="t1", requested_by="Marta Lind", source="Email",
            link="https://example.com/mail/1", context="Marta needs it before the courier books the crates.",
            checklist=[{"text": "Get Dana's signature", "done": True}, {"text": "Attach the insurance page", "done": False},
                       {"text": "Reply to Marta with both", "done": False}]),  # t2
        add("Draft the wall text for room 2", priority="P1", size="medium", due=day(2), due_kind="firm",
            focus=True, parent="t1", source="Meeting notes", on_calendar=True,
            context="You offered to take room 2 in Tuesday's planning meeting."),  # t3
        add("Reply to Theo: catering headcount", type="reply", priority="P1", size="quick", focus=True,
            fell_through=True, requested_by="Theo Park", source="Team chat", link="https://example.com/chat/8",
            context="Theo asked two days ago and can't order until he hears back.",
            draft="Sorry for the slow reply! Let's plan for 180, and I'll confirm the final number on Friday."),  # t4
        add("Follow up with Priya: lighting quote", type="waiting_on", priority="P2", size="quick",
            fell_through=True, requested_by="Priya Nair", source="Email",
            context="You asked for the quote last week and there's no answer yet.",
            draft="Hi Priya, just checking on the lighting quote. We'd like to book this week."),  # t5
        add("Confirm the photographer's arrival time", priority="P2", size="quick", focus=True, source="Email"),  # t6
        add("Hang test in room 2", priority="P1", size="medium", status="blocked", blocked_by=["t3"], parent="t1",
            source="Meeting notes", check_on=day(3)),  # t7
        add("Update the donor list for the preview night", priority="P2", size="small", due=day(4), source="Team chat",
            question="Is this yours or Theo's? I guessed yours, since you made last year's list."),  # t8
        add("Check performance: member renewal email", type="performance", priority="P3", size="quick",
            status="later", check_on=day(8), source="Email"),  # t9
        add("Order name badges", priority="P3", size="quick", source="Manual"),  # t10
        add("Exhibition opening night", priority="P1", size="large", due=day(9), due_kind="firm", on_calendar=True,
            parent="t1", source="Calendar", at_risk="Needs about 14 hours before the day and about 11 are free. "
            "Theo could take the seating plan."),  # t11
        add("Dana 1:1: loan status, room 2 text, budget", type="agenda", due=day(1), time="10:00", source="Calendar",
            body="Loan agreement: signed, going out today.\nRoom 2 text: agree on the length.\n"
                 "Budget: lighting may run over.\n\nFrom last time\nDana was going to ask about the west door."),  # t12
        add("Automate: weekly RSVP count", type="automation", owner="agent", source="Agent",
            context="Saves about 20 minutes a week. You copied this count by hand 4 times in the last 4 weeks.",
            body="Every Friday at 3pm, read the ticketing page and draft the count for the team update. It would only draft."),  # t13
        add("Collect three quotes for exhibition postcards", type="agent", owner="agent", status="later",
            trigger="When the artwork is final", check_on=day(5), source="Manual"),  # t14
        add("Published the exhibition page", status="done", priority="P1", source="Team chat"),  # t15
        add("Sent the sponsor packs", status="done", priority="P2", source="Email"),  # t16
        add("Booked the piano tuner", status="done", priority="P3", size="quick", source="Email"),  # t17
        {"op": "day", "blocks": [
            {"start": "09:30", "end": "10:00", "kind": "meeting", "label": "Team standup"},
            {"start": "10:00", "end": "11:00", "kind": "task", "label": "Loan agreement", "task": "t2"},
            {"start": "11:00", "end": "11:30", "kind": "quick", "label": "Quick tasks"},
            {"start": "13:00", "end": "14:00", "kind": "meeting", "label": "Sponsor call"},
            {"start": "14:00", "end": "16:30", "kind": "task", "label": "Room 2 wall text", "task": "t3"}]},
        {"op": "plan", "sections": [
            {"title": "At risk", "items": [{"text": "Opening night needs more hours than you have. Theo could take the seating plan.", "tasks": ["t11"]}]},
            {"title": "Not today", "items": [{"text": "Donor list: due later this week, and there's room tomorrow.", "tasks": ["t8"]}]},
            {"title": "Closed for you", "items": [{"text": "Sponsor packs: you wrote \"sent!\" to Theo yesterday.", "tasks": ["t16"]}]}]},
        {"op": "week", "week": monday,
         "big": [{"text": "Published the exhibition page", "tasks": ["t15"]}],
         "mid": [{"text": "Got sponsor packs out to all six sponsors", "tasks": ["t16"]}],
         "small": [{"text": "Booked the piano tuner", "tasks": ["t17"]}]},
        {"op": "week", "week": last_monday, "final": True,
         "big": [{"text": "Signed two lenders for the spring exhibition"}],
         "mid": [{"text": "Agreed the room plan with the build team"}],
         "small": [{"text": "Cleared 9 replies"}],
         "feedback": [{"text": "Went well: both lenders signed within a week of your first call."},
                      {"text": "Watch out: five new things started, two finished. Try closing one before opening the next."}],
         "plan": [{"text": "Send the Harbor Gallery loan agreement", "tasks": ["t2"]}, {"text": "Finish the room 2 text", "tasks": ["t3"]}],
         "reach": [{"text": "Order name badges", "tasks": ["t10"]}]},
        {"op": "learn", "rule": "Don't add tasks for the building-wide newsletter thread.",
         "because": "you dropped 3 of them"},
    ]

    def go(cfg, state):
        apply_ops(cfg, state, ops, "agent", now, setup=True)
        state["last_run"] = now.isoformat(timespec="minutes")
    store.change(go)
