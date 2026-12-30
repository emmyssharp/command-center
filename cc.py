#!/usr/bin/env python3
"""Command Center: python3 cc.py <command>. Needs Python 3.8+ and nothing else."""
import argparse
import datetime as dt
import json
import sys
import tempfile
from pathlib import Path

from command_center import store as s
from command_center.server import serve, snapshot


def show(value):
    print(json.dumps(value, indent=1, ensure_ascii=False))


def run_server(store, args):
    server = serve(store, args.host, args.port)
    print("Command Center is at http://%s:%d%s  (Ctrl+C to stop)" % (
        "localhost" if args.host in ("127.0.0.1", "::1") else args.host, server.server_address[1],
        "/?tour" if args.command == "demo" else ""), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


def start(store, args):
    """Housekeeping, then everything the agent needs to begin a run."""
    now = dt.datetime.now()
    morning = args.morning or (not args.afternoon and now.hour < 12)

    def go(config, state):
        first = not state["last_run"]
        changes = s.tidy(state, now, morning)
        recent = (now.date() - dt.timedelta(days=args.days)).isoformat()
        open_tasks = [t for t in state["tasks"] if t["status"] not in s.CLOSED]
        closed = [t for t in state["tasks"] if t["status"] in s.CLOSED
                  and (t.get("completed", "") >= recent or t.get("note_for_agent"))]
        return {"now": now.isoformat(timespec="minutes"), "weekday": now.strftime("%A"),
                "run": "morning" if morning else "afternoon", "first_run": first, "last_run": state["last_run"],
                "config": config, "setup_todo": s.setup_todo(config, state), "housekeeping": changes,
                "notes_from_person": [t["id"] for t in state["tasks"] if t.get("note_for_agent")],
                "decisions": [t["id"] for t in open_tasks if t["type"] == "automation" and t.get("decision")],
                "denied_ideas": [t["title"] for t in state["tasks"] if t.get("decision") == "deny"],
                "open": open_tasks, "recently_closed": closed}
    show(store.change(go))


def finish(store, args):
    def go(config, state):
        state["last_run"] = dt.datetime.now().isoformat(timespec="minutes")
        state["runs"] = (state["runs"] + [{"at": state["last_run"], "summary": args.summary}])[-60:]
        return s.self_check(config, state)
    show(store.change(go))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", help="data folder (default ~/.command-center)")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("init", help="create an empty Command Center")
    for name, text in (("serve", "open the website"), ("demo", "open the website with made-up data")):
        c = sub.add_parser(name, help=text)
        c.add_argument("--host", default="127.0.0.1")
        c.add_argument("--port", type=int, default=4680 if name == "serve" else 4681)
    c = sub.add_parser("start", help="agent: begin a triage run")
    c.add_argument("--morning", action="store_true")
    c.add_argument("--afternoon", action="store_true")
    c.add_argument("--days", type=int, default=7, help="how far back to list closed tasks")
    c = sub.add_parser("apply", help="agent: apply changes, JSON on stdin")
    c.add_argument("--setup", action="store_true", help="allow settings changes the person asked for")
    c = sub.add_parser("finish", help="agent: end a triage run")
    c.add_argument("--summary", default="")
    sub.add_parser("check", help="is everything set up and working?")
    c = sub.add_parser("export", help="save a read-only copy as one HTML file")
    c.add_argument("file")
    args = p.parse_args()
    store = s.Store(args.data)

    if args.command == "init":
        store.init()
        print("Ready. Your data is in %s" % store.dir)
    elif args.command == "serve":
        store.init()
        run_server(store, args)
    elif args.command == "demo":
        from command_center.demo import fill
        with tempfile.TemporaryDirectory() as folder:
            demo = s.Store(folder)
            demo.init()
            fill(demo)
            run_server(demo, args)
    elif args.command == "start":
        start(store, args)
    elif args.command == "apply":
        ops = json.load(sys.stdin)
        ops = ops.get("ops") if isinstance(ops, dict) else ops
        show(store.change(lambda c, st: s.apply_ops(c, st, ops, "agent", setup=args.setup)))
    elif args.command == "finish":
        finish(store, args)
    elif args.command == "check":
        config, state = store.load()
        show({"checks": s.self_check(config, state), "setup_todo": s.setup_todo(config, state)})
    elif args.command == "export":
        Path(args.file).write_text(snapshot(store), encoding="utf-8")
        print("Saved %s. It contains your private tasks, so think before you share it." % args.file)


if __name__ == "__main__":
    try:
        main()
    except (s.OpError, OSError) as error:
        sys.exit("Error: %s" % error)
    except ValueError as error:
        sys.exit("Error: the input wasn't valid JSON (%s)" % error)
