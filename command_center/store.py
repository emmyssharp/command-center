"""Data and rules for Command Center.

Everything is two JSON files in the data folder (default ~/.command-center):
  config.json  your answers from setup, plus rules the agent has learned
  state.json   tasks, today's plan and the weekly record

All changes go through apply_ops(), which checks them first. Rules that must
never be broken (such as "don't overwrite a priority the person set") live here
in code instead of relying on the agent to remember them.
"""
import contextlib
import copy
import datetime as dt
import json
import os
import re
import tempfile
import time
from pathlib import Path

STATUSES = ("inbox", "todo", "in_progress", "blocked", "waiting", "later", "done", "dropped")
CLOSED = ("done", "dropped")
ACTIONABLE = ("inbox", "todo", "in_progress")
TYPES = ("task", "reply", "request", "waiting_on", "check_back", "performance",
         "project", "agenda", "automation", "agent")
NOT_TASKS = ("agenda", "automation")
PRIORITIES = ("P0", "P1", "P2", "P3")
SIZES = ("quick", "small", "medium", "large", "project")
SOURCE_USES = ("daily", "relevant", "off", "later", "")

DATE, TEXT, BOOL, LINK, IDS, ID, CHECKLIST, TIME = "date text bool link ids id checklist time".split()
FIELDS = {
    "title": TEXT, "status": STATUSES, "type": TYPES, "priority": PRIORITIES, "size": SIZES,
    "due": DATE, "due_kind": ("firm", "suggested"), "time": TIME, "check_on": DATE,
    "fell_through": BOOL, "at_risk": TEXT, "focus": BOOL, "on_calendar": BOOL,
    "owner": ("me", "agent"), "question": TEXT, "note_for_agent": TEXT, "draft": TEXT,
    "context": TEXT, "requested_by": TEXT, "source": TEXT, "link": LINK,
    "blocked_by": IDS, "parent": ID, "checklist": CHECKLIST, "body": TEXT, "trigger": TEXT,
    "decision": ("approve", "deny", ""), "big_impact": BOOL, "completed": DATE,
}
# Only the person can write these.
PERSON_ONLY = ("decision",)
# When the person sets one of these, the agent can no longer change it on its own.
LOCKABLE = ("title", "priority", "size", "due", "checklist")
LISTS = ("important_people", "ignore", "watches", "agenda_meetings", "metrics", "sources", "learned", "run_times")

DEFAULT_CONFIG = {
    "version": 1, "name": "", "role": "", "email": "",
    "output": "website",                      # or "notion"
    "work_hours": "09:00-17:00", "run_times": ["08:30", "14:30"],
    "goals": "", "ranking": "", "important_people": [],
    "sources": [],                            # {name, use, scope, ok, detail}
    "ignore": [], "watches": [],
    "agenda_one_on_ones": True, "agenda_meetings": [],
    "feedback": "", "weekly_audience": "your manager",
    "metrics": [],                            # {name, this_week, last_week, source}
    "max_today": 7, "small_per_day": 4,
    "learned": [],                            # {id, date, rule, because}
    "schedule": "",                           # "on", or "manual" to run it by asking
    "notion": {},                             # page and database ids, Notion output only
}
DEFAULT_STATE = {"version": 1, "next_id": 1, "tasks": [], "weeks": {}, "day": {},
                 "plan": {}, "last_run": "", "runs": []}


class OpError(ValueError):
    pass


def data_dir(path=None):
    return Path(path or os.environ.get("COMMAND_CENTER_HOME") or Path.home() / ".command-center").expanduser()


# ---------- dates ----------

def parse_date(value):
    return dt.date.fromisoformat(value)


def add_business_days(day, n):
    step = 1 if n >= 0 else -1
    for _ in range(abs(n)):
        day += dt.timedelta(days=step)
        while day.weekday() > 4:
            day += dt.timedelta(days=step)
    return day


def week_of(value):
    day = parse_date(value)
    return (day - dt.timedelta(days=day.weekday())).isoformat()


# ---------- reading and writing ----------

class Store:
    def __init__(self, path=None):
        self.dir = data_dir(path)

    def exists(self):
        return (self.dir / "state.json").exists()

    def init(self):
        self.dir.mkdir(parents=True, exist_ok=True)
        with contextlib.suppress(OSError):
            os.chmod(self.dir, 0o700)
        with self.lock():
            for name, default in (("config.json", DEFAULT_CONFIG), ("state.json", DEFAULT_STATE)):
                if not (self.dir / name).exists():
                    self._write(name, default)

    @contextlib.contextmanager
    def lock(self, timeout=10):
        """One writer at a time, whether that's the page or the agent."""
        path = self.dir / "write.lock"
        deadline = time.time() + timeout
        while True:
            try:
                os.close(os.open(str(path), os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                break
            except FileExistsError:
                with contextlib.suppress(FileNotFoundError):
                    if time.time() - path.stat().st_mtime > 30:  # left behind by a crash
                        path.unlink()
                        continue
                if time.time() > deadline:
                    raise OpError("Another change is being saved. Try again in a moment.")
                time.sleep(0.05)
        try:
            yield
        finally:
            with contextlib.suppress(FileNotFoundError):
                path.unlink()

    def _read(self, name, default):
        try:
            data = json.loads((self.dir / name).read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise OpError("No Command Center data in %s. Run: python3 cc.py init" % self.dir)
        except ValueError:
            raise OpError("%s is not valid JSON. The previous version is in %s.bak" % (self.dir / name, name))
        return {**copy.deepcopy(default), **data}

    def _write(self, name, data):
        target = self.dir / name
        if target.exists():
            target.with_name(name + ".bak").write_bytes(target.read_bytes())
            with contextlib.suppress(OSError):
                os.chmod(target.with_name(name + ".bak"), 0o600)
        fd, tmp = tempfile.mkstemp(dir=str(self.dir), prefix=name)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, indent=1, ensure_ascii=False)
        os.replace(tmp, str(target))

    def load(self):
        return self._read("config.json", DEFAULT_CONFIG), self._read("state.json", DEFAULT_STATE)

    def change(self, fn):
        """Load, run fn(config, state), and save only if fn didn't raise."""
        with self.lock():
            config, state = self.load()
            before = json.dumps([config, state], sort_keys=True)
            result = fn(config, state)
            if json.dumps([config, state], sort_keys=True) != before:
                self._write("config.json", config)
                self._write("state.json", state)
            return result


# ---------- checking values ----------

def check_value(field, value, ids):
    kind = FIELDS.get(field)
    if kind is None:
        raise OpError("Unknown field: %s" % field)
    if isinstance(kind, tuple):
        if value not in kind:
            raise OpError("%s must be one of: %s" % (field, ", ".join(k or '""' for k in kind)))
    elif kind == BOOL:
        if not isinstance(value, bool):
            raise OpError("%s must be true or false" % field)
    elif kind == IDS:
        if not isinstance(value, list) or any(v not in ids for v in value):
            raise OpError("%s must be a list of existing task ids" % field)
    elif kind == CHECKLIST:
        if not isinstance(value, list) or any(
                not isinstance(i, dict) or not isinstance(i.get("text"), str)
                or not isinstance(i.get("done", False), bool) for i in value):
            raise OpError('checklist must look like [{"text": "...", "done": false}]')
    else:
        if not isinstance(value, str) or len(value) > 20000:
            raise OpError("%s must be text" % field)
        if not value:
            if field == "title":
                raise OpError("title can't be empty")
        elif kind == DATE:
            try:
                parse_date(value)
            except ValueError:
                raise OpError("%s must be a date like 2027-01-31" % field)
        elif kind == TIME and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value):
            raise OpError("%s must be a time like 09:30" % field)
        elif kind == LINK and not re.match(r"https?://\S+$", value):
            raise OpError("link must start with http:// or https://")
        elif kind == ID and value not in ids:
            raise OpError("%s must be an existing task id" % field)
    return value


def check_config(changes):
    for key, value in changes.items():
        if key not in DEFAULT_CONFIG or key in ("version", "learned"):
            raise OpError("Unknown setting: %s" % key)
        if type(value) is not type(DEFAULT_CONFIG[key]):
            raise OpError("Setting %s has the wrong type" % key)
    if changes.get("output", "website") not in ("website", "notion"):
        raise OpError('output must be "website" or "notion"')
    if changes.get("schedule", "") not in ("", "on", "manual"):
        raise OpError('schedule must be "on" or "manual"')
    clock = r"([01]\d|2[0-3]):[0-5]\d"
    if "work_hours" in changes and not re.fullmatch(clock + "-" + clock, changes["work_hours"]):
        raise OpError("Working hours must look like 09:00-17:00")
    for key in ("run_times", "important_people", "ignore", "watches", "agenda_meetings"):
        if any(not isinstance(v, str) for v in changes.get(key, [])):
            raise OpError("%s must be a list of text" % key)
    if any(not re.fullmatch(clock, t) for t in changes.get("run_times", [])):
        raise OpError("Run times must look like 08:30")
    for source in changes.get("sources", []):
        if not isinstance(source, dict) or not source.get("name") or source.get("use", "") not in SOURCE_USES:
            raise OpError("Each source needs a name and a use: daily, relevant, off or later")
    if any(not isinstance(m, dict) or not m.get("name") for m in changes.get("metrics", [])):
        raise OpError("Each metric needs a name")


# ---------- changes ----------

def find(state, task_id):
    for task in state["tasks"]:
        if task["id"] == task_id:
            return task
    raise OpError("No task with id %s" % task_id)


def log(task, now, by, text):
    task.setdefault("log", []).append({"at": now.isoformat(timespec="minutes"), "by": by, "text": text})


def set_status(task, status, by, now):
    if task["status"] == status:
        return
    log(task, now, by, "%s to %s" % (task["status"], status))
    task["status"] = status
    if status in CLOSED:
        task["closed_by"] = by
        task["completed"] = task.get("completed") or now.date().isoformat()
        task["focus"] = task["fell_through"] = False
        task["at_risk"] = task["question"] = ""
    else:
        task["completed"] = task["closed_by"] = ""


def op_add(op, state, by, now):
    fields = dict(op.get("task") or {})
    ids = {t["id"] for t in state["tasks"]}
    for key, value in fields.items():
        check_value(key, value, ids)
        if by == "agent" and key in PERSON_ONLY:
            raise OpError("Only the person can set %s" % key)
    if not fields.get("title", "").strip():
        raise OpError("A new task needs a title")
    kind, title = fields.get("type", "task"), fields["title"].strip()
    for other in state["tasks"]:
        same_thread = kind == "reply" and other["type"] == "reply" and fields.get("link") \
            and fields["link"] == other.get("link")
        same_title = other["type"] == kind and other["title"].casefold() == title.casefold() \
            and (kind != "agenda" or other.get("due") == fields.get("due"))
        if other["status"] not in CLOSED and (same_thread or same_title):
            return {"skipped": "Already tracked as %s" % other["id"], "id": other["id"]}
    task = {"id": "t%d" % state["next_id"], "title": title, "status": "todo", "type": kind,
            "priority": "P2", "size": "small", "owner": "me", "focus": False, "fell_through": False,
            "locked": [], "log": [], "added_by": by, "created": now.isoformat(timespec="minutes")}
    state["next_id"] += 1
    status = fields.pop("status", "todo")
    task.update(fields, title=title, type=kind)
    if task.get("due"):
        task.setdefault("due_kind", "firm" if by == "me" or kind == "agenda" else "suggested")
    if task["focus"]:
        task["focus_by"] = by
    if task.get("question"):
        task["question_at"] = now.date().isoformat()
    if by == "me":
        task["locked"] = [f for f in LOCKABLE if f in fields]
    if status != "todo":
        set_status(task, status, by, now)
    state["tasks"].append(task)
    return {"id": task["id"]}


def op_update(op, state, by, now):
    task = find(state, op.get("id"))
    changes = dict(op.get("set") or {})
    ids = {t["id"] for t in state["tasks"]} - {task["id"]}
    for key, value in changes.items():
        check_value(key, value, ids)
    # on_request means the person asked for this change in a note or a chat.
    asked = by == "me" or op.get("on_request") is True
    skipped = {}
    for key in list(changes):
        why = None
        if by == "agent" and key in PERSON_ONLY:
            why = "only the person can set this"
        elif not asked and key in task["locked"]:
            why = "the person set this"
        elif not asked and key == "status" and changes[key] != task["status"]:
            if task.get("closed_by") == "me":
                why = "the person closed this"
            elif task["type"] == "project" and changes[key] in CLOSED:
                why = "only the person closes projects"
        if why:
            skipped[key] = why
            del changes[key]
    if "due" in skipped:
        changes.pop("due_kind", None)
    status = changes.pop("status", None)
    if "question" in changes and changes["question"] != task.get("question"):
        task["question_at"] = now.date().isoformat() if changes["question"] else ""
    if "focus" in changes:
        task["focus_by"] = by if changes["focus"] else ""
    if by == "me":
        task["locked"] = sorted(set(task["locked"]) | {f for f in LOCKABLE if f in changes})
        if "due" in changes:
            changes["due_kind"] = "firm"
        if changes.get("note_for_agent"):
            log(task, now, "me", changes["note_for_agent"])
    elif changes.get("due") and "due_kind" not in changes:
        changes["due_kind"] = task.get("due_kind") or "suggested"
    task.update(changes)
    if op.get("log"):
        log(task, now, by, str(op["log"]))
    if status:
        set_status(task, status, by, now)
    task["updated"] = now.isoformat(timespec="minutes")
    result = {"id": task["id"]}
    if skipped:
        result["skipped"] = skipped
    return result


def check_refs(state, ids):
    known = {t["id"] for t in state["tasks"]}
    missing = [i for i in ids if i and i not in known]
    if missing:
        raise OpError("No task with id %s" % ", ".join(missing))


def op_day(op, state, by, now):
    blocks = op.get("blocks", [])
    for block in blocks:
        check_value("time", block.get("start", ""), ())
        check_value("time", block.get("end", ""), ())
        if not block.get("start") or not block.get("end") or block["start"] >= block["end"]:
            raise OpError("Each block needs a start before its end")
        if block.get("kind") not in ("meeting", "task", "quick") or not isinstance(block.get("label"), str):
            raise OpError("Each block needs a label and a kind: meeting, task or quick")
    check_refs(state, [b.get("task") for b in blocks])
    state["day"] = {"date": op.get("date") or now.date().isoformat(), "blocks": blocks}
    return {"blocks": len(blocks)}


def check_items(state, items):
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get("text"), str):
            raise OpError('Each item must look like {"text": "...", "tasks": ["t1"]}')
        check_refs(state, item.get("tasks", []))


def op_plan(op, state, by, now):
    sections = op.get("sections", [])
    for section in sections:
        if not isinstance(section.get("title"), str):
            raise OpError("Each plan section needs a title")
        check_items(state, section.get("items", []))
    state["plan"] = {"updated": now.isoformat(timespec="minutes"), "sections": sections}
    return {"sections": len(sections)}


def op_week(op, state, by, now):
    monday = op.get("week", "")
    check_value("due", monday, ())
    if not monday or week_of(monday) != monday:
        raise OpError("week must be the date of a Monday")
    parts = ("big", "mid", "small", "feedback", "plan", "reach")
    week = state["weeks"].setdefault(monday, {})
    for part in parts:
        if part in op:
            check_items(state, op[part])
            week[part] = op[part]
    week["final"] = bool(op.get("final", week.get("final", False)))
    return {"week": monday}


def apply_ops(config, state, ops, by, now=None, setup=False):
    """Apply a list of changes. Raises OpError (and saves nothing) if any is invalid."""
    now = now or dt.datetime.now()
    if not isinstance(ops, list):
        raise OpError("ops must be a list")
    results = []
    for number, op in enumerate(ops, 1):
        try:
            name = op.get("op") if isinstance(op, dict) else None
            if name == "add":
                results.append(op_add(op, state, by, now))
            elif name == "update":
                results.append(op_update(op, state, by, now))
            elif name == "config" and (by == "me" or setup):
                changes = op.get("set") or {}
                check_config(changes)
                config.update(changes)
                results.append({"saved": sorted(changes)})
            elif name == "unlearn":
                config["learned"] = [r for r in config["learned"] if r["id"] != op.get("id")]
                results.append({"removed": op.get("id")})
            elif by == "agent" and name == "learn":
                if not str(op.get("rule", "")).strip():
                    raise OpError("learn needs a rule")
                rule_id = "r%d" % (max([int(r["id"][1:]) for r in config["learned"]] or [0]) + 1)
                config["learned"].append({"id": rule_id, "date": now.date().isoformat(),
                                          "rule": op["rule"], "because": op.get("because", "")})
                results.append({"id": rule_id})
            elif by == "agent" and name == "source":
                match = [s for s in config["sources"] if s["name"] == op.get("name")]
                if not match:
                    raise OpError("No source named %s" % op.get("name"))
                match[0].update(ok=bool(op.get("ok")), detail=str(op.get("detail", "")))
                results.append({"source": op["name"]})
            elif by == "agent" and name == "metric":
                match = [m for m in config["metrics"] if m["name"] == op.get("name")]
                if not match:
                    raise OpError("No metric named %s" % op.get("name"))
                match[0].update({k: str(op[k]) for k in ("this_week", "last_week") if k in op})
                results.append({"metric": op["name"]})
            elif by == "agent" and name in ("day", "plan", "week"):
                results.append({"day": op_day, "plan": op_plan, "week": op_week}[name](op, state, by, now))
            elif name == "config":
                raise OpError("settings can only be changed by the person, or with --setup when they ask")
            else:
                raise OpError("unknown op: %s" % name)
        except OpError as error:
            raise OpError("Change %d: %s. Nothing was saved." % (number, str(error).rstrip(".")))
        except (AttributeError, KeyError, TypeError) as error:
            raise OpError("Change %d is not in the right shape (%s). Nothing was saved." % (number, error))
    return results


# ---------- housekeeping at the start of every run ----------

def tidy(state, now, morning):
    """The parts of triage that are pure rules. Returns a list of what changed."""
    today, changes = now.date(), []
    by_id = {t["id"]: t for t in state["tasks"]}

    def note(task, text):
        log(task, now, "agent", text)
        changes.append({"id": task["id"], "title": task["title"], "change": text})

    for task in state["tasks"]:
        if task["status"] in CLOSED:
            continue
        if task["type"] == "agenda":
            if task.get("due") and parse_date(task["due"]) < today:
                set_status(task, "dropped", "agent", now)
            continue
        if task["type"] == "automation":
            if not task.get("decision") and (today - parse_date(task["created"][:10])).days >= 14:
                set_status(task, "dropped", "agent", now)
                note(task, "Expired with no decision")
            continue
        blockers = [by_id[i] for i in task.get("blocked_by", []) if i in by_id]
        if task["status"] == "blocked" and blockers and all(b["status"] in CLOSED for b in blockers):
            set_status(task, "todo", "agent", now)
            note(task, "Unblocked: " + ", ".join(b["title"] for b in blockers))
        if task["status"] in ("waiting", "later") and task.get("check_on") and parse_date(task["check_on"]) <= today:
            if task["status"] == "waiting":
                task["fell_through"] = True
            set_status(task, "todo", "agent", now)
            note(task, "Check-back date reached")
        if task.get("due") and task.get("due_kind") == "firm" and task["status"] in ACTIONABLE:
            due = parse_date(task["due"])
            floor = "P0" if due <= add_business_days(today, 1) else \
                    "P1" if due <= add_business_days(today, 3) else \
                    "P2" if (due - today).days <= 7 else "P3"
            if floor < task["priority"]:
                task["priority"] = floor
                note(task, "Raised to %s: due %s" % (floor, task["due"]))
        if task.get("question") and task.get("question_at") and \
                today >= add_business_days(parse_date(task["question_at"]), 2):
            note(task, "Question expired, kept the guess: " + task["question"])
            task["question"] = task["question_at"] = ""
        if morning and task.get("focus") and task.get("focus_by") == "agent":
            task["focus"], task["focus_by"] = False, ""
    return changes


# ---------- setup progress and self-check ----------

def setup_todo(config, state):
    """What's left before setup is finished, in plain words."""
    left = []
    if not config["name"] or not config["role"]:
        left.append("Add your name and role.")
    if not config["goals"].strip():
        left.append("Add your goals, so work can be ranked against them.")
    on = [s for s in config["sources"] if s.get("use") in ("daily", "relevant")]
    if not on:
        left.append("Choose at least one place for the agent to look, such as chat, email or calendar.")
    for source in config["sources"]:
        if source.get("use", "") == "":
            left.append("Decide how to use %s." % source["name"])
        elif source["use"] == "later":
            left.append("Connect %s, or mark it as not used." % source["name"])
        elif source["use"] != "off" and source.get("ok") is False:
            left.append("Reconnect %s: %s" % (source["name"], source.get("detail") or "it couldn't be read"))
        elif source["use"] != "off" and source.get("ok") is None:
            left.append("Ask Claude to test %s." % source["name"])
    if not config["schedule"]:
        left.append('Ask Claude to "schedule my command center", or say you\'d rather run it by hand.')
    if not state["last_run"]:
        left.append('Do the first run: ask Claude to "run my triage".')
    return left


def self_check(config, state):
    tasks = [t for t in state["tasks"] if t["status"] not in CLOSED and t["type"] not in NOT_TASKS]
    focus = [t for t in tasks if t.get("focus") and t["status"] in ACTIONABLE]
    today = dt.date.today().isoformat()
    checks = [
        ("Has run at least once", bool(state["last_run"]), state["last_run"]),
        ("15 or more open tasks", len(tasks) >= 15, "%d open (fewer is fine after a quiet two weeks)" % len(tasks)),
        ("Tasks from 2 or more sources", len({t["source"] for t in tasks if t.get("source")}) >= 2, ""),
        ("Today has 3 to %d tasks" % config["max_today"], 3 <= len(focus) <= config["max_today"], "%d picked" % len(focus)),
        ("Today's schedule is filled in", state["day"].get("date") == today, state["day"].get("date", "never")),
        ("At most 3 open questions", sum(1 for t in tasks if t.get("question")) <= 3, ""),
        ("Setup is finished", not setup_todo(config, state), "%d left" % len(setup_todo(config, state))),
    ]
    return [{"check": c, "ok": bool(ok), "detail": d} for c, ok, d in checks]
