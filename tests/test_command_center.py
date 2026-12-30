import base64
import datetime as dt
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from command_center import store as s  # noqa: E402
from command_center.demo import fill  # noqa: E402
from command_center.server import serve, snapshot  # noqa: E402

WED = dt.datetime(2027, 1, 6, 9, 0)


class Base(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = s.Store(folder.name)
        self.store.init()

    def ops(self, *ops, by="agent", now=WED, setup=False):
        return self.store.change(lambda c, st: s.apply_ops(c, st, list(ops), by, now, setup))

    def add(self, title="Write notes", by="agent", **fields):
        return self.ops({"op": "add", "task": dict(title=title, **fields)}, by=by)[0]["id"]

    def set(self, task_id, by="agent", on_request=False, **fields):
        return self.ops({"op": "update", "id": task_id, "set": fields, "on_request": on_request}, by=by)[0]

    def tidy(self, now, morning=False):
        return self.store.change(lambda c, st: s.tidy(st, now, morning))

    def task(self, task_id):
        return s.find(self.store.load()[1], task_id)


class Rules(Base):
    def test_agent_cannot_overwrite_what_the_person_set(self):
        t = self.add()
        self.set(t, by="me", priority="P3", due="2027-02-01")
        self.assertEqual(set(self.set(t, priority="P0", due="2027-01-07", due_kind="suggested")["skipped"]), {"priority", "due"})
        self.assertEqual((self.task(t)["priority"], self.task(t)["due"], self.task(t)["due_kind"]), ("P3", "2027-02-01", "firm"))
        self.set(t, priority="P1", on_request=True)
        self.assertEqual(self.task(t)["priority"], "P1")

    def test_agent_cannot_reopen_or_close_projects_or_decide(self):
        t, project = self.add(), self.add("Project: Big", type="project")
        self.set(t, by="me", status="dropped")
        self.set(t, status="todo")
        self.set(project, status="done")
        idea = self.add("Automate: x", type="automation")
        self.set(idea, decision="approve", on_request=True)
        self.assertEqual(self.task(t)["status"], "dropped")
        self.assertEqual(self.task(project)["status"], "todo")
        self.assertNotIn("decision", self.task(idea))
        with self.assertRaises(s.OpError):
            self.add("Automate: y", type="automation", decision="approve")

    def test_invalid_change_saves_nothing(self):
        for bad in ({"op": "add", "task": {"title": "x", "priority": "P9"}},
                    {"op": "add", "task": {"title": "x", "link": "javascript:alert(1)"}},
                    {"op": "add", "task": {"title": "x", "due": "Friday"}},
                    {"op": "update", "id": "t99", "set": {}}, {"op": "nope"}, "junk",
                    {"op": "config", "set": {"goals": "hijacked"}}):
            with self.assertRaises(s.OpError):
                self.ops({"op": "add", "task": {"title": "fine"}}, bad)
        self.assertEqual(self.store.load()[1]["tasks"], [])

    def test_duplicates_are_skipped(self):
        first = self.add("Reply to Sam", type="reply", link="https://example.com/1")
        again = self.ops({"op": "add", "task": {"title": "Reply to Sam again", "type": "reply", "link": "https://example.com/1"}})[0]
        self.assertEqual((again["id"], "skipped" in again), (first, True))

    def test_week_must_be_monday(self):
        self.ops({"op": "week", "week": "2027-01-04", "big": [{"text": "x"}]})
        with self.assertRaises(s.OpError):
            self.ops({"op": "week", "week": "2027-01-05"})


class Tidy(Base):
    def test_unblocks_and_brings_back_checkbacks(self):
        a = self.add("First")
        b = self.add("Second", status="blocked", blocked_by=[a])
        c = self.add("Follow up", type="waiting_on", status="waiting", check_on="2027-01-06")
        self.tidy(WED)
        self.assertEqual(self.task(b)["status"], "blocked")
        self.assertEqual((self.task(c)["status"], self.task(c)["fell_through"]), ("todo", True))
        self.set(a, status="done")
        self.tidy(WED)
        self.assertEqual(self.task(b)["status"], "todo")

    def test_only_firm_dates_raise_priority_even_when_locked(self):
        firm = self.add("Firm", by="me", due="2027-01-07", priority="P3")
        soft = self.add("Soft", due="2027-01-07", priority="P3")
        high = self.add("High", due="2027-01-12", due_kind="firm", priority="P0")
        self.tidy(WED)
        self.assertEqual([self.task(t)["priority"] for t in (firm, soft, high)], ["P0", "P3", "P0"])

    def test_questions_expire_over_a_weekend(self):
        friday = dt.datetime(2027, 1, 8, 9)
        t = self.ops({"op": "add", "task": {"title": "x", "question": "Yours?"}}, now=friday)[0]["id"]
        self.tidy(friday + dt.timedelta(days=3))
        self.assertTrue(self.task(t)["question"])
        self.tidy(friday + dt.timedelta(days=4))
        self.assertFalse(self.task(t)["question"])

    def test_morning_keeps_the_persons_own_picks(self):
        mine, theirs = self.add("Mine"), self.add("Theirs", focus=True)
        self.set(mine, by="me", focus=True)
        self.tidy(WED, morning=True)
        self.assertEqual((self.task(mine)["focus"], self.task(theirs)["focus"]), (True, False))

    def test_old_ideas_and_past_agendas_close(self):
        idea = self.add("Automate: x", type="automation")
        agenda = self.add("Sam 1:1: budget", type="agenda", due="2027-01-06")
        self.tidy(WED + dt.timedelta(days=14))
        self.assertEqual((self.task(idea)["status"], self.task(agenda)["status"]), ("dropped", "dropped"))


class Setup(Base):
    def test_setup_list_empties_as_things_get_done(self):
        self.assertGreater(len(s.setup_todo(*self.store.load())), 4)
        self.ops({"op": "config", "set": {"name": "Robin", "role": "Lead", "goals": "Ship", "schedule": "manual",
                                          "sources": [{"name": "Chat", "use": "daily"}, {"name": "CRM", "use": "later"}]}}, setup=True)
        left = " ".join(s.setup_todo(*self.store.load()))
        self.assertIn("test Chat", left)
        self.assertIn("Connect CRM", left)
        self.ops({"op": "source", "name": "Chat", "ok": True})
        self.ops({"op": "config", "set": {"sources": [{"name": "Chat", "use": "daily", "ok": True}]}}, by="me")
        self.assertEqual(len(s.setup_todo(*self.store.load())), 1)  # only the first run

    def test_metrics_can_be_updated_but_not_invented(self):
        self.ops({"op": "config", "set": {"metrics": [{"name": "Renewals", "source": "Report"}]}}, by="me")
        self.ops({"op": "metric", "name": "Renewals", "this_week": "64%"})
        self.assertEqual(self.store.load()[0]["metrics"], [{"name": "Renewals", "source": "Report", "this_week": "64%"}])
        with self.assertRaises(s.OpError):
            self.ops({"op": "metric", "name": "Made up", "this_week": "1"})

    def test_bad_settings_are_refused(self):
        for bad in ({"output": "fax"}, {"schedule": "maybe"}, {"work_hours": "9-5"}, {"run_times": ["8am"]}, {"max_today": "7"},
                    {"sources": [{"use": "daily"}]}, {"learned": []}):
            with self.assertRaises(s.OpError):
                self.ops({"op": "config", "set": bad}, by="me")

    def test_command_line_run(self):
        def cc(*args, data=None):
            done = subprocess.run([sys.executable, str(ROOT / "cc.py"), "--data", str(self.store.dir), *args],
                                  input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, universal_newlines=True)
            return done.returncode, done.stdout, done.stderr
        code, out, _ = cc("start", "--morning")
        self.assertTrue(code == 0 and json.loads(out)["first_run"])
        self.assertEqual(cc("apply", data='{"ops":[{"op":"add","task":{"title":"Café"}}]}')[0], 0)
        code, _, err = cc("apply", data="not json")
        self.assertTrue(code != 0 and "Traceback" not in err)
        self.assertEqual(cc("finish", "--summary", "ok")[0], 0)
        self.assertFalse(json.loads(cc("start")[1])["first_run"])


class Website(Base):
    def start(self, password=None):
        os.environ.pop("COMMAND_CENTER_PASSWORD", None)
        if password:
            os.environ["COMMAND_CENTER_PASSWORD"] = password
            self.addCleanup(os.environ.pop, "COMMAND_CENTER_PASSWORD", None)
        server = serve(self.store, port=0)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.url = "http://127.0.0.1:%d" % server.server_address[1]

    def call(self, path, body=None, **headers):
        request = urllib.request.Request(self.url + path, data=body and json.dumps(body).encode(),
                                         headers={k.replace("_", "-"): v for k, v in headers.items()})
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            with error:
                return error.code, error.read()

    def test_edits_only_from_the_page(self):
        self.start()
        change = {"ops": [{"op": "add", "task": {"title": "From the page"}}]}
        self.assertEqual(self.call("/api/ops", change)[0], 403)
        self.assertEqual(self.call("/api/ops", change, X_Command_Center="1", Origin="https://evil.example")[0], 403)
        self.assertEqual(self.call("/api/state", Host="evil.example")[0], 403)
        self.assertEqual(self.call("/api/ops", change, X_Command_Center="1", Origin=self.url)[0], 200)
        self.assertEqual(len(self.store.load()[1]["tasks"]), 1)
        self.assertEqual(self.call("/../cc.py")[0], 404)

    def test_password(self):
        self.start("correct horse battery")
        self.assertEqual(self.call("/api/state")[0], 401)
        good = base64.b64encode(b"me:correct horse battery").decode()
        self.assertEqual(self.call("/api/state", Authorization="Basic " + good)[0], 200)
        self.assertEqual(self.call("/api/state", Authorization="Basic !!")[0], 401)

    def test_public_address_needs_a_password(self):
        os.environ.pop("COMMAND_CENTER_PASSWORD", None)
        with self.assertRaises(s.OpError):
            serve(self.store, host="0.0.0.0", port=0)

    def test_simultaneous_edits_all_save(self):
        threads = [threading.Thread(target=self.add, args=("Task %d" % n,)) for n in range(20)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(len({t["id"] for t in self.store.load()[1]["tasks"]}), 20)

    def test_snapshot_cannot_be_broken_out_of(self):
        fill(self.store)
        self.add("</script><script>alert(1)</script>")
        page = snapshot(self.store)
        self.assertNotIn("<script>alert(1)", page)
        self.assertNotIn('src="', page)

    def test_tour_uses_sample_data_only(self):
        self.start()
        self.add("My real task")
        before = self.store.load()
        sample = json.loads(self.call("/api/demo")[1])
        self.assertEqual(self.store.load(), before)
        self.assertNotIn("My real task", json.dumps(sample))
        theo = [t for t in sample["state"]["tasks"] if t["id"] == "t4"][0]  # tour.js follows this one
        self.assertTrue(theo["type"] == "reply" and theo["fell_through"] and theo["draft"])


if __name__ == "__main__":
    unittest.main()
