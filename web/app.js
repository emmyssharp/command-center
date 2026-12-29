"use strict";
/* All text goes in through textContent, never innerHTML: tasks quote other people's messages. */

const SNAPSHOT = document.getElementById("snapshot");
const READ_ONLY = Boolean(SNAPSHOT);
const PAGES = [["today", "Today"], ["tasks", "All tasks"], ["completed", "Completed"], ["setup", "Setup"]];
const CLOSED = ["done", "dropped"];
const NOT_TASKS = ["agenda", "automation"];
const WORDS = {
  status: { inbox: "Inbox", todo: "To do", in_progress: "In progress", blocked: "Blocked", waiting: "Waiting on reply", later: "Check back later", done: "Done", dropped: "Dropped" },
  priority: { P0: "P0, drop everything", P1: "P1, matters this week", P2: "P2, normal", P3: "P3, nice to have" },
  size: { quick: "Quick, 15 minutes", small: "Small, up to 1 hour", medium: "Medium, half a day", large: "Large, 1 to 2 days", project: "Project, many weeks" },
  use: { "": "Not decided", daily: "Check every run", relevant: "Check when relevant", later: "Connect later", off: "Don't use" },
};
let data = null, last = "";

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "value" || key === "checked") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false && k !== ""));
  return node;
}
const isoToday = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const asDate = (iso) => new Date(iso + "T12:00:00");
const shortDate = (iso) => asDate(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`;
const isOpen = (t) => !CLOSED.includes(t.status);
const byRank = (a, b) => a.priority.localeCompare(b.priority) || (a.due || "9999").localeCompare(b.due || "9999");
const task = (id) => data.state.tasks.find((t) => t.id === id);

let toastTimer;
function toast(text) {
  document.getElementById("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { document.getElementById("toast").textContent = ""; }, 5000);
}

async function load() {
  if (READ_ONLY) { data = JSON.parse(SNAPSHOT.textContent); return render(); }
  try {
    const response = await fetch("/api/state");
    const text = await response.text();
    if (!response.ok) throw new Error(JSON.parse(text).error);
    if (text !== last) { last = text; data = JSON.parse(text); render(); }
  } catch (error) {
    if (!data) document.getElementById("main").replaceChildren(el("p", { class: "banner" }, `Can't load your tasks: ${error.message}`));
  }
}

async function save(ops, message) {
  try {
    const response = await fetch("/api/ops", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Command-Center": "1" }, body: JSON.stringify({ ops }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(JSON.parse(text).error);
    last = text; data = JSON.parse(text); render(); toast(message);
    return true;
  } catch (error) {
    toast(error instanceof TypeError ? "Not saved. The Command Center server isn't running." : `Not saved. ${error.message}`);
    if (pageName() !== "setup") render(); // keep unsaved answers on the page
    return false;
  }
}
const update = (id, set, message) => save([{ op: "update", id, set }], message);

/* ---------- pieces ---------- */

function when(t) {
  if (!isOpen(t)) return t.completed ? shortDate(t.completed) : "";
  if (!t.due) return t.check_on ? `Check ${shortDate(t.check_on)}` : "";
  const late = t.due < isoToday() && t.due_kind === "firm";
  const words = t.due === isoToday() ? "Today" : shortDate(t.due);
  return el("span", { class: late && "late" }, t.due_kind === "firm" ? (late ? `Overdue, ${words}` : words) : `Aim for ${words}`);
}

function row(t, why) {
  return el("li", { class: "row" + (isOpen(t) ? "" : " closed") },
    NOT_TASKS.includes(t.type) ? el("span", { class: "dot" + (t.type === "automation" ? " hot" : "") })
      : el("input", { type: "checkbox", class: "tickbox", checked: t.status === "done", disabled: READ_ONLY,
          "aria-label": `Done: ${t.title}`,
          onchange: (e) => update(t.id, { status: e.target.checked ? "done" : "todo" }, e.target.checked ? "Marked done" : "Reopened") }),
    el("button", { class: "name", onclick: () => openTask(t.id) }, t.title),
    el("span", { class: "when" }, when(t)),
    why && el("span", { class: "why" }, why));
}
const list = (items, empty, why = () => "") => items.length
  ? el("ul", { class: "list" }, items.map((t) => row(t, why(t)))) : el("p", { class: "empty" }, empty);
const count = (n) => el("span", { class: "count" + (n ? " hot" : "") }, String(n));

function links(item) {
  const parts = [item.text];
  for (const id of item.tasks || []) {
    const t = task(id);
    if (t) parts.push(" ", el("a", { href: `#task-${id}`, onclick: (e) => { e.preventDefault(); openTask(id); } }, item.tasks.length > 1 ? t.title : "Open"));
  }
  return el("li", {}, parts);
}
const bullets = (items) => el("ul", { class: "bullets" }, items.map(links));

function ruler() {
  const day = data.state.day;
  if (day.date !== isoToday() || !(day.blocks || []).length) return null;
  const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const [open, close] = data.config.work_hours.split("-").map(minutes);
  const from = Math.floor(Math.min(open, ...day.blocks.map((b) => minutes(b.start))) / 60) * 60;
  const to = Math.ceil(Math.max(close, ...day.blocks.map((b) => minutes(b.end))) / 60) * 60;
  const at = (m) => `${((m - from) / (to - from)) * 100}%`;
  const place = (node, left, width) => { node.style.left = left; if (width) node.style.width = width; return node; };
  const strip = el("div", { class: "ruler", role: "group", "aria-label": "Today's schedule" });
  for (let m = from; m < to; m += 60) {
    strip.append(place(el("span", { class: "tick", "aria-hidden": "true" }, new Date(2000, 0, 1, m / 60).toLocaleTimeString(undefined, { hour: "numeric" })), at(m)));
  }
  for (const b of [...day.blocks].sort((x, y) => x.start.localeCompare(y.start))) {
    const t = b.task && task(b.task);
    const width = `calc(${at(minutes(b.end) - minutes(b.start) + from)} - 3px)`;
    strip.append(place(el(t ? "button" : "div", { class: `block ${b.kind}${t && !isOpen(t) ? " done" : ""}`, title: `${b.start} to ${b.end}, ${b.label}`, onclick: t && (() => openTask(t.id)) },
      el("small", {}, `${b.start} to ${b.end}`), b.label), at(minutes(b.start)), width));
  }
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  if (now > from && now < to) strip.append(place(el("span", { class: "now", "aria-hidden": "true" }), at(now)));
  return strip;
}

/* ---------- pages ---------- */

function todayPage() {
  const { tasks, plan, last_run } = data.state;
  const open = tasks.filter(isOpen), real = open.filter((t) => !NOT_TASKS.includes(t.type));
  const focus = real.filter((t) => t.focus && ["inbox", "todo", "in_progress"].includes(t.status)).sort(byRank);
  const fell = real.filter((t) => t.fell_through).sort(byRank);
  const asked = real.filter((t) => t.question);
  const ideas = open.filter((t) => t.type === "automation" && !t.decision);
  const agent = open.filter((t) => t.owner === "agent" && t.type !== "automation");
  const soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  const ahead = open.filter((t) => t.due && t.due <= soon && (t.on_calendar || t.type === "agenda"))
    .sort((a, b) => (a.due + (a.time || "")).localeCompare(b.due + (b.time || "")));
  const people = fell.length ? `${plural(fell.length, "conversation")} slipping` : "nobody left waiting";
  const input = el("input", { "aria-label": "New task", placeholder: "Add a task, like: Email Sam about the launch", maxlength: 300 });
  return [
    data.setup_todo.length > 0 && el("p", { class: "banner" }, `Setup has ${plural(data.setup_todo.length, "step")} left. `, el("a", { href: "#setup" }, "Finish setup")),
    el("p", { class: "lead" }, last_run ? `${plural(focus.length, "task")} for today, ${people}` : "Finish setup and your first plan will show up here"),
    last_run && el("p", { class: "sub" }, `Last checked ${new Date(last_run).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}`),
    ruler(),
    el("div", { class: "columns" },
      el("div", {},
        el("section", {}, el("h2", {}, "Today"),
          list(focus, last_run ? "Nothing picked yet. Open any task and choose Add to today." : "Your first run fills this in.", (t) => t.at_risk || t.context),
          !READ_ONLY && el("form", { class: "add", onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) save([{ op: "add", task: { title: input.value.trim(), source: "Manual" } }], "Task added"); } },
            input, el("button", { class: "do" }, "Add"))),
        (plan.sections || []).length > 0 && el("section", {}, el("h2", {}, "Notes on the plan"),
          plan.sections.map((s) => [el("h3", {}, s.title), bullets(s.items || [])])),
        el("section", {}, el("h2", {}, "Next two weeks"),
          list(ahead, "Firm deadlines and meeting agendas show up here.", (t) => t.type === "agenda" ? `Agenda${t.time ? `, ${t.time}` : ""}` : t.at_risk))),
      el("div", {},
        el("section", {}, el("h2", {}, "Dropped conversations", count(fell.length)),
          list(fell, "You've answered everyone, and everyone has answered you.", (t) => t.type === "waiting_on" ? "They haven't answered you" : "You haven't answered")),
        el("section", {}, el("h2", {}, "Questions for you", count(asked.length)),
          list(asked, "No questions. The agent makes its best guess and moves on.", (t) => t.question)),
        el("section", {}, el("h2", {}, "Suggested automations", count(ideas.length)),
          list(ideas, "New ideas come on Fridays.", (t) => t.context)),
        el("section", {}, el("h2", {}, "Agent's own tasks"),
          list(agent, "Nothing handed over. Leave a note on any task to hand it to the agent.", (t) => t.trigger)))),
  ];
}

function tasksPage() {
  const tasks = data.state.tasks.filter((t) => !NOT_TASKS.includes(t.type));
  const box = el("div");
  const search = el("input", { type: "search", "aria-label": "Search tasks", placeholder: "Search tasks and people", oninput: draw });
  const about = (t) => [t.status !== "todo" && WORDS.status[t.status], t.parent && task(t.parent)?.title.replace(/^Project: /, ""), t.requested_by].filter(Boolean).join(", ");
  function draw() {
    const words = search.value.toLowerCase();
    const hit = tasks.filter((t) => [t.title, t.context, t.requested_by].join(" ").toLowerCase().includes(words));
    const open = hit.filter(isOpen).sort(byRank), closed = hit.filter((t) => !isOpen(t)).sort((a, b) => (b.completed || "").localeCompare(a.completed || ""));
    box.replaceChildren(...Object.keys(WORDS.priority).map((p) => {
      const group = open.filter((t) => t.priority === p);
      return group.length ? el("section", {}, el("h2", {}, WORDS.priority[p]), list(group, "", about)) : "";
    }), open.length ? "" : el("p", { class: "empty" }, words ? "No open tasks match." : "No open tasks yet."),
    closed.length ? el("details", { open: Boolean(words) }, el("summary", {}, `Closed (${closed.length})`), list(closed, "", about)) : "");
  }
  draw();
  return [el("p", { class: "lead" }, `${plural(tasks.filter(isOpen).length, "open task")}`), el("div", { class: "add form" }, search), box];
}

function completedPage() {
  const weeks = Object.entries(data.state.weeks).sort((a, b) => b[0].localeCompare(a[0]));
  const part = (title, items) => items?.length ? [el("h3", {}, title), bullets(items)] : null;
  const fold = (title, items) => items?.length ? el("details", {}, el("summary", {}, `${title} (${items.length})`), bullets(items)) : null;
  const { metrics } = data.config;
  return [
    el("p", { class: "lead" }, "What you got done"),
    el("p", { class: "sub" }, `Written for ${data.config.weekly_audience || "you"}, newest week first.`),
    metrics.length > 0 && el("section", {}, el("h2", {}, "Numbers your work moves"), el("div", { class: "scroll" }, el("table", {},
      el("tr", {}, ["Metric", "This week", "Last week", "Source"].map((h) => el("th", {}, h))),
      metrics.map((m) => el("tr", {}, [m.name, m.this_week, m.last_week, m.source].map((c) => el("td", {}, c || "")))))),
    ),
    weeks.length === 0 && el("p", { class: "empty" }, "Your first week shows up here after the afternoon run."),
    weeks.map(([monday, w]) => el("section", {},
      el("h2", {}, `Week of ${asDate(monday).toLocaleDateString(undefined, { month: "long", day: "numeric" })}${w.final ? "" : ", in progress"}`),
      part("Big impact", w.big), part("Mid impact", w.mid), fold("Smaller items", w.small),
      part("Feedback", w.feedback), part("Plan for the next week", w.plan), fold("If there's time", w.reach))),
  ];
}

const QUESTIONS = [
  ["About you", [
    ["name", "Your name"], ["role", "Your role, in a phrase"],
    ["email", "Work email", "So the agent reads the right account and knows which messages are yours. It stays on this computer."],
    ["work_hours", "Working hours", "For example, 09:00-17:00, on this computer's clock."], ["run_times", "When to run on weekdays", "One time per line.", "lines"]]],
  ["What matters", [
    ["goals", "Your goals for the year", "One per line. Work gets ranked against these.", "text"],
    ["ranking", "How should your work be ranked?", "What always comes first? What can wait?", "text"],
    ["important_people", "Whose requests matter most?", "One per line.", "lines"]]],
  ["What to watch for", [
    ["ignore", "Channels, people or topics to ignore", "One per line.", "lines"],
    ["watches", "When X happens, remind me to do Y", "One per line.", "lines"],
    ["agenda_one_on_ones", "Write an agenda before each 1:1", "", "check"],
    ["agenda_meetings", "Other recurring meetings that need an agenda", "One per line.", "lines"]]],
  ["Weekly record", [
    ["weekly_audience", "Who reads your weekly update?"],
    ["metrics", "Numbers your work moves", "One per line, with where each one lives. For example, Member renewals: monthly report.", "metrics"],
    ["feedback", "What are you trying to get better at?", "You'll get weekly feedback on it. Leave blank for none.", "text"]]],
  ["Daily limits", [
    ["max_today", "Most tasks in Today", "", "number"], ["small_per_day", "Small tasks to clear each day", "", "number"]]],
];

const lines = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean);

function setupPage() {
  const { config, setup_todo } = data;
  const controls = {};
  const sources = config.sources.map((s) => ({ ...s }));
  const body = el("tbody");
  function drawSources() {
    body.replaceChildren(...sources.map((s, i) => el("tr", {},
      el("td", {}, s.name),
      el("td", {}, el("select", { "aria-label": `How to use ${s.name}`, disabled: READ_ONLY, onchange: (e) => { s.use = e.target.value; } },
        Object.entries(WORDS.use).map(([v, label]) => el("option", { value: v, selected: v === (s.use || "") }, label)))),
      el("td", {}, el("input", { "aria-label": `What to read in ${s.name}`, value: s.scope || "", readonly: READ_ONLY, oninput: (e) => { s.scope = e.target.value; } })),
      el("td", {}, ["off", "later"].includes(s.use) ? "" : s.ok ? "Working" : s.ok === false ? el("span", { class: "late" }, s.detail || "Not working") : "Not tested"),
      el("td", {}, !READ_ONLY && el("button", { type: "button", class: "quiet", "aria-label": `Remove ${s.name}`, onclick: () => { sources.splice(i, 1); drawSources(); } }, "Remove")))));
  }
  drawSources();
  const newSource = el("input", { "aria-label": "Add a source", placeholder: "Add one, like Slack, Google Calendar or a tracker" });
  const addSource = () => { const name = newSource.value.trim(); if (name && !sources.some((s) => s.name === name)) { sources.push({ name, use: "daily", scope: "" }); newSource.value = ""; drawSources(); } };
  function field([key, label, hint, kind]) {
    const value = config[key];
    const node = kind === "check" ? el("input", { type: "checkbox", checked: value })
      : ["text", "lines", "metrics"].includes(kind) ? el("textarea", { value: kind === "lines" ? value.join("\n") : kind === "metrics" ? value.map((m) => m.source ? `${m.name}: ${m.source}` : m.name).join("\n") : value })
      : el("input", { type: kind || "text", value, min: kind === "number" ? 1 : null });
    if (READ_ONLY) node.disabled = true;
    controls[key] = () => kind === "check" ? node.checked : kind === "number" ? Number(node.value)
      : kind === "lines" ? lines(node.value)
      : kind === "metrics" ? lines(node.value).map((line) => {
        const [name, ...rest] = line.split(":");
        return { ...value.find((m) => m.name === name.trim()), name: name.trim(), source: rest.join(":").trim() };
      }).filter((m) => m.name) : node.value.trim();
    return el("label", { class: kind === "check" && "inline" }, kind === "check" ? [node, label] : [label, hint && el("span", { class: "hint" }, hint), node]);
  }
  const submit = (e) => {
    e.preventDefault(); addSource();
    save([{ op: "config", set: { ...Object.fromEntries(Object.entries(controls).map(([k, read]) => [k, read()])), sources } }], "Setup saved. The next run uses it.");
  };
  return [
    el("p", { class: "lead" }, setup_todo.length ? `${plural(setup_todo.length, "step")} left to finish setup` : "You're all set up"),
    setup_todo.length > 0 && el("section", {}, bullets(setup_todo.map((text) => ({ text })))),
    config.learned.length > 0 && el("section", {}, el("h2", {}, "What it has learned about you"),
      el("ul", { class: "list form" }, config.learned.map((r) => el("li", { class: "row" }, el("span", { class: "dot" }), el("span", {}, r.rule),
        !READ_ONLY && el("button", { class: "quiet", onclick: () => save([{ op: "unlearn", id: r.id }], "Rule removed") }, "Remove"),
        r.because && el("span", { class: "why" }, `Because ${r.because}`))))),
    el("form", { onsubmit: submit },
      el("section", {}, el("h2", {}, "Where it looks"),
        el("p", { class: "sub" }, "List each app the agent may read. It only reads them, and it uses the connections you already have in Claude."),
        el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ["Source", "How to use it", "What to read", "Status", ""].map((h) => el("th", {}, h)))), body)),
        !READ_ONLY && el("div", { class: "add form" }, newSource, el("button", { type: "button", class: "quiet", onclick: addSource }, "Add"))),
      QUESTIONS.map(([title, fields]) => el("section", { class: "form" }, el("h2", {}, title), fields.map(field))),
      !READ_ONLY && el("div", { class: "buttons" }, el("button", { class: "do" }, "Save setup"))),
  ];
}

/* ---------- one task ---------- */

function openTask(id) {
  const t = task(id);
  if (!t) return;
  const dialog = el("dialog", { "aria-label": t.title, onclose: () => dialog.remove(), onclick: (e) => { if (e.target === dialog) dialog.close(); } });
  const act = (set, message) => async () => { if (await update(id, set, message)) dialog.close(); };
  const pick = (key, words) => el("select", {}, Object.entries(words).map(([v, label]) => el("option", { value: v, selected: v === t[key] }, label)));
  const text = (title, value) => value && [el("h3", {}, title), el("p", { class: "pre" }, value)];
  const inputs = { status: pick("status", WORDS.status), priority: pick("priority", WORDS.priority), size: pick("size", WORDS.size), due: el("input", { type: "date", value: t.due || "" }) };
  const note = el("textarea", { value: t.note_for_agent || "", placeholder: "Combine this with another task, hand it to Sam, push it to Friday" });
  const related = [["Waiting on", (t.blocked_by || []).map(task)], ["Part of", [task(t.parent)]], ["Subtasks", data.state.tasks.filter((s) => s.parent === id)]];
  async function saveAll() {
    const set = {};
    for (const [key, input] of Object.entries(inputs)) if (input.value !== (t[key] || "")) set[key] = input.value;
    if (note.value !== (t.note_for_agent || "")) set.note_for_agent = note.value;
    if (!Object.keys(set).length || await update(id, set, "Saved")) dialog.close();
  }
  dialog.append(el("div", { class: "sheet" },
    el("h2", {}, t.title),
    t.question && el("p", { class: "ask" }, t.question),
    t.type === "automation" && !READ_ONLY && isOpen(t) && el("div", { class: "buttons" },
      el("button", { class: "do", onclick: act({ decision: "approve" }, "Approved. The next run sets it up.") }, "Approve"),
      el("button", { class: "quiet", onclick: act({ decision: "deny" }, "Denied. It won't be suggested again.") }, "Deny")),
    t.type !== "automation" && !READ_ONLY && el("div", { class: "buttons" }, isOpen(t) ? [
      t.type !== "agenda" && el("button", { class: "do", onclick: act({ status: "done" }, "Marked done") }, "Mark done"),
      t.type !== "agenda" && el("button", { class: "quiet", onclick: act({ focus: !t.focus }, t.focus ? "Removed from today" : "Added to today") }, t.focus ? "Remove from today" : "Add to today"),
      el("button", { class: "quiet", onclick: act({ status: "dropped" }, "Dropped") }, "Drop"),
    ] : el("button", { class: "do", onclick: act({ status: "todo" }, "Reopened") }, "Reopen")),
    text("Why it's here", t.context), text("At risk", t.at_risk), text(t.type === "agenda" ? "Agenda" : "Details", t.body), text("Suggested reply", t.draft),
    t.draft && !READ_ONLY && el("div", { class: "buttons" }, el("button", { class: "quiet", onclick: () => navigator.clipboard.writeText(t.draft).then(() => toast("Reply copied"), () => toast("Couldn't copy. Select the text instead.")) }, "Copy reply")),
    /^https?:\/\//.test(t.link || "") && el("p", { class: "buttons" }, el("a", { href: t.link, target: "_blank", rel: "noopener noreferrer" }, `Open in ${t.source || "the original app"}`)),
    (t.checklist || []).length > 0 && [el("h3", {}, "Checklist"), t.checklist.map((item, i) => el("label", { class: "inline" },
      el("input", { type: "checkbox", checked: item.done, disabled: READ_ONLY, onchange: (e) => update(id, { checklist: task(id).checklist.map((c, n) => n === i ? { ...c, done: e.target.checked } : c) }, "Checklist saved") }), item.text))],
    related.map(([title, items]) => items.filter(Boolean).length > 0 && [el("h3", {}, title), el("ul", { class: "bullets" }, items.filter(Boolean).map((r) =>
      el("li", {}, el("a", { href: `#task-${r.id}`, onclick: (e) => { e.preventDefault(); dialog.close(); openTask(r.id); } }, r.title), isOpen(r) ? "" : " (closed)")))]),
    !READ_ONLY && [
      !NOT_TASKS.includes(t.type) && el("div", { class: "pair" }, el("label", {}, "Status", inputs.status), el("label", {}, "Priority", inputs.priority), el("label", {}, "Size", inputs.size), el("label", {}, "Due", inputs.due)),
      el("label", {}, t.question ? "Your answer, or a note for the agent" : "Note for the agent", el("span", { class: "hint" }, "It acts on this at the next run."), note),
      el("div", { class: "buttons" }, el("button", { class: "do", onclick: saveAll }, "Save"), el("button", { class: "quiet", onclick: () => dialog.close() }, "Close"))],
    READ_ONLY && el("div", { class: "buttons" }, el("button", { class: "quiet", onclick: () => dialog.close() }, "Close")),
    (t.log || []).length > 0 && el("details", {}, el("summary", {}, "History"), el("ul", { class: "history" }, t.log.map((l) =>
      el("li", {}, `${new Date(l.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}, ${l.by === "me" ? "you" : "agent"}: ${l.text}`))))));
  document.body.append(dialog);
  dialog.showModal();
}

/* ---------- start ---------- */

const pageName = () => { const name = location.hash.slice(1); return PAGES.some(([id]) => id === name) ? name : "today"; };
function render() {
  if (!data) return;
  const current = pageName();
  document.getElementById("nav").replaceChildren(...PAGES.map(([id, label]) => el("a", { href: `#${id}`, "aria-current": id === current && "page" }, label)));
  document.getElementById("main").replaceChildren(...[{ today: todayPage, tasks: tasksPage, completed: completedPage, setup: setupPage }[current]()].flat(9).filter(Boolean));
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
load();
if (!READ_ONLY) setInterval(() => {
  const typing = document.querySelector("dialog[open]") || document.activeElement?.matches("input, textarea, select") || pageName() === "setup";
  if (!document.hidden && !typing) load();
}, 20000);
