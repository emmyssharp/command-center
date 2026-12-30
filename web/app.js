"use strict";
/* All text goes in through textContent, never innerHTML: tasks quote other people's messages. */

const SNAPSHOT = document.getElementById("snapshot");
const READ_ONLY = Boolean(SNAPSHOT);
const PAGES = { home: ["Command Center", () => homePage()], dropped: ["Dropped conversations", () => droppedPage()], review: ["Requires review", () => reviewPage()],
  tasks: ["All tasks", () => tasksPage()], completed: ["Completed", () => completedPage()], impact: ["Impact", () => impactPage()], plan: ["Today's plan", () => planPage()],
  automations: ["Suggested automations", () => automationsPage()], setup: ["Setup", () => setupPage()] };
const CLOSED = ["done", "dropped"];
const NOT_TASKS = ["agenda", "automation"];
const WORDS = {
  status: { inbox: "Inbox", todo: "To do", in_progress: "In progress", blocked: "Blocked", waiting: "Waiting on reply", later: "Check back later", done: "Done", dropped: "Dropped" },
  priority: { P0: "P0, drop everything", P1: "P1, matters this week", P2: "P2, normal", P3: "P3, nice to have" },
  size: { quick: "Quick, 15 minutes", small: "Small, up to 1 hour", medium: "Medium, half a day", large: "Large, 1 to 2 days", project: "Project, many weeks" },
  use: { "": "Not decided", daily: "Check every run", relevant: "Check when relevant", later: "Connect later", off: "Don't use" },
};
let data = null, last = "", opened = false;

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
    if (typeof tour !== "undefined" && tour) return;
    if (text !== last) { last = text; data = JSON.parse(text); render(); }
    if (!opened) { opened = true; offerTour(); }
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

const ICONS = { task: "✅", reply: "💬", request: "📥", waiting_on: "🔁", check_back: "🔔", performance: "📈", project: "📁", agenda: "🗓️", automation: "⚙️", agent: "🤖" };
const icon = (t) => el("span", { class: "icon", "aria-hidden": "true" }, ICONS[t.type]);
const longDate = (iso) => asDate(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

function soon() { // the end of the second business day from now
  const d = new Date();
  for (let n = 0; n < 2;) { d.setDate(d.getDate() + 1); if (d.getDay() % 6) n += 1; }
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function flags(t) {
  const urgent = t.due && t.due_kind === "firm" && t.due <= soon();
  if (!isOpen(t) || !(urgent || t.at_risk || t.fell_through)) return "";
  return el("span", { class: "flags" },
    urgent && el("span", { class: "pill orange" }, "⏰ Time-sensitive"),
    t.at_risk && el("span", { class: "pill red", title: t.at_risk }, "⚠️ At risk"),
    t.fell_through && el("span", { class: "pill pink" }, "💬 Dropped"));
}
function due(t) {
  if (!t.due) return "";
  const late = isOpen(t) && t.due_kind === "firm" && t.due < isoToday();
  const day = t.due === isoToday() ? "Today" : shortDate(t.due);
  return el("span", { class: late && "late" }, late ? `Overdue, ${day}` : t.due_kind === "firm" ? day : `Aim for ${day}`);
}
const nameButton = (t) => el("button", { class: "name", "data-id": t.id, onclick: () => openTask(t.id) }, icon(t), el("span", {}, t.title));
const statusPicker = (t) => READ_ONLY ? el("span", { class: `pill status ${t.status}` }, WORDS.status[t.status])
  : el("select", { class: `pill status ${t.status}`, "aria-label": `Status of ${t.title}`, onchange: (e) => update(t.id, { status: e.target.value }, `Moved to ${WORDS.status[e.target.value]}`) },
    Object.entries(WORDS.status).map(([v, label]) => el("option", { value: v, selected: v === t.status }, label)));
const noteBox = (t) => READ_ONLY ? t.note_for_agent
  : el("input", { class: "cell", value: t.note_for_agent || "", placeholder: "Add a note", "aria-label": `Note for the agent about ${t.title}`,
      onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); },
      onchange: (e) => update(t.id, { note_for_agent: e.target.value }, "Note saved. The agent acts on it at the next run.") });

const COLUMNS = {
  task: ["Task", nameButton],
  flags: ["Flags", flags],
  status: ["Status", statusPicker],
  note: ["Notes for agent", noteBox],
  priority: ["Priority", (t) => el("span", { class: `pill ${t.priority}` }, t.priority)],
  due: ["Due", due],
  question: ["Question", (t) => t.question],
  who: ["Who's waiting", (t) => t.type === "waiting_on" ? "You are" : `${t.requested_by || "They"}${t.requested_by ? " is" : " are"}`],
  trigger: ["Trigger", (t) => t.trigger],
  check: ["Check back on", (t) => t.check_on && longDate(t.check_on)],
  completed: ["Completed", (t) => t.completed && shortDate(t.completed)],
};
function table(tasks, columns, empty) {
  if (!tasks.length) return el("p", { class: "empty" }, empty);
  return el("div", { class: "scroll" }, el("table", { class: "tasks" },
    el("thead", {}, el("tr", {}, columns.map((c) => el("th", { class: `c-${c}` }, COLUMNS[c][0])))),
    el("tbody", {}, tasks.map((t) => el("tr", {}, columns.map((c) => el("td", { class: `c-${c}` }, COLUMNS[c][1](t))))))));
}
function adder(label, fields) {
  if (READ_ONLY) return null;
  const input = el("input", { class: "cell", "aria-label": label, placeholder: `+ ${label}`, maxlength: 300 });
  return el("form", { class: "new", onsubmit: (e) => {
    e.preventDefault();
    if (input.value.trim()) save([{ op: "add", task: { title: input.value.trim(), source: "Manual", ...fields } }], "Task added");
  } }, input, el("button", { class: "do" }, "New"));
}
const alarm = (n) => el("span", { class: "alarm" + (n ? " hot" : "") }, n ? `🚨 ${n}` : "0");
const box = (page, emoji, title, extra, tourName) => el("a", { class: "box" + (extra?.classList.contains("alarm") ? " big" : ""), href: `#${page}`, "data-tour": tourName },
  el("span", { class: "icon", "aria-hidden": "true" }, emoji), el("span", { class: "title" }, title), extra);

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
      el("small", { class: minutes(b.end) - minutes(b.start) < 45 && "tight" }, `${b.start} to ${b.end}`), b.label), at(minutes(b.start)), width));
  }
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  if (now > from && now < to) strip.append(place(el("span", { class: "now", "aria-hidden": "true" }), at(now)));
  return strip;
}

/* ---------- calendar ---------- */

let monthShift = 0;
function calendar() {
  const now = new Date(), first = new Date(now.getFullYear(), now.getMonth() + monthShift, 1, 12);
  const cursor = new Date(first); cursor.setDate(1 - first.getDay());
  const items = data.state.tasks.filter((t) => t.due && t.status !== "dropped" && (t.on_calendar || t.type === "agenda"))
    .sort((a, b) => (a.time || "").localeCompare(b.time || "") || byRank(a, b));
  const move = (n) => () => { monthShift = n; render(); };
  const days = [];
  do {
    for (let i = 0; i < 7; i += 1, cursor.setDate(cursor.getDate() + 1)) {
      const iso = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;
      const here = items.filter((t) => t.due === iso), today = iso === isoToday();
      days.push(el("li", { class: ["day", cursor.getMonth() !== first.getMonth() && "outside", i % 6 === 0 && "weekend", today && "today", !here.length && "free"].filter(Boolean).join(" ") },
        el("span", { class: "date", "aria-label": shortDate(iso) + (today ? ", today" : "") },
          el("span", { class: "weekday" }, `${cursor.toLocaleDateString(undefined, { weekday: "short" })}, ${cursor.toLocaleDateString(undefined, { month: "short" })}`),
          el("span", { class: "number" }, String(cursor.getDate()))),
        here.map((t) => el("button", { class: "event" + (t.type === "agenda" ? " agenda" : ""), title: t.title, onclick: () => openTask(t.id) },
          el("span", { class: "what" }, icon(t), t.title), t.type === "agenda" ? t.time && el("small", {}, t.time) : [el("small", {}, t.priority), el("small", {}, WORDS.status[t.status])]))));
    }
  } while (cursor.getMonth() === first.getMonth());
  return [
    el("div", { class: "month" }, el("strong", {}, first.toLocaleDateString(undefined, { month: "long", year: "numeric" })),
      el("button", { class: "plain", "aria-label": "Previous month", onclick: move(monthShift - 1) }, "‹"),
      el("button", { class: "plain", onclick: move(0) }, "Today"),
      el("button", { class: "plain", "aria-label": "Next month", onclick: move(monthShift + 1) }, "›")),
    el("div", { class: "weekdays", "aria-hidden": "true" }, [...Array(7)].map((_, i) => el("span", {}, new Date(2023, 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" })))),
    el("ul", { class: "calendar" }, days),
    !days.some((d) => !d.classList.contains("free")) && el("p", { class: "empty only-phone" }, "Nothing on the calendar this month."),
  ];
}

/* ---------- pages ---------- */

const real = () => data.state.tasks.filter((t) => !NOT_TASKS.includes(t.type));
const dropped = () => real().filter((t) => isOpen(t) && t.fell_through).sort(byRank);
const asked = () => real().filter((t) => isOpen(t) && t.question).sort(byRank);
const ideas = () => data.state.tasks.filter((t) => t.type === "automation" && isOpen(t) && !t.decision);
const title = (emoji, text, about) => [el("div", { class: "emoji", "aria-hidden": "true" }, emoji), el("h1", { class: "title" }, text), about && el("p", { class: "about" }, about)];

function homePage() {
  const { last_run } = data.state, left = data.setup_todo.length;
  const focus = real().filter((t) => t.focus && ["inbox", "todo", "in_progress"].includes(t.status)).sort(byRank);
  const agent = real().filter((t) => t.owner === "agent" && t.status !== "dropped").sort((a, b) => isOpen(b) - isOpen(a) || (a.check_on || "9999").localeCompare(b.check_on || "9999"));
  return [
    title("🧭", "Command Center"),
    el("div", { class: "boxes two" }, box("dropped", "💬", "Dropped conversations", alarm(dropped().length), "fell"), box("review", "👀", "Requires review", alarm(asked().length))),
    el("div", { class: "boxes four" }, box("tasks", "📚", "All tasks"), box("completed", "✅", "Completed"), box("impact", "📈", "Impact"),
      box("setup", "⚙️", "Setup", el("span", { class: left ? "left" : "fine" }, left ? `${left} left` : "All set"))),
    el("section", { "data-tour": "today" }, el("h2", {}, "Today"),
      el("p", { class: "about" }, "Everything that needs you today: deadlines, anything important that got dropped, and a few small tasks so they don't pile up. ",
        last_run && `Refreshed ${new Date(last_run).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}. `, "Time-blocked version: ", el("a", { href: "#plan" }, "Today's plan")),
      table(focus, ["task", "flags", "status", "note", "priority", "due"], last_run ? "Nothing picked for today. Open any task and choose Add to today." : "Your first run fills this in. Finish setup to get started."),
      adder("Add to today", { focus: true })),
    el("section", { "data-tour": "calendar" }, el("h2", {}, "📅 Calendar"),
      el("p", { class: "about" }, "Only firm deadlines that matter, launches and reminders you asked for. Gray one-line items are agendas for your recurring meetings: open one for what to bring up."), calendar()),
    el("section", {}, el("div", { class: "beside" },
      el("div", {}, el("h2", {}, "🤖 Agent tasks"), el("p", { class: "about" }, "Work the agent is doing for you: what's scheduled, what's waiting on something, and what it finished.")),
      box("automations", "⚙️", "Suggested automations", alarm(ideas().length), "ideas")),
      table(agent, ["task", "status", "trigger", "check"], "Nothing handed over yet."),
      adder("Give the agent a task", { owner: "agent", type: "agent" })),
  ];
}

const droppedPage = () => [title("💬", "Dropped conversations", "People you haven't answered for a business day or more, and people who haven't answered you. Handled one? Set it to Done."),
  table(dropped(), ["task", "who", "status", "priority", "note"], "You've answered everyone, and everyone has answered you.")];

const reviewPage = () => [title("👀", "Requires review", "The agent's questions. You don't have to answer: after 2 business days it keeps its guess."),
  table(asked(), ["task", "question", "note", "priority"], "No questions right now.")];

function automationsPage() {
  const decided = data.state.tasks.filter((t) => t.type === "automation" && t.decision);
  return [title("⚙️", "Suggested automations", "Work you keep doing by hand that the agent could take over. New ideas come on Fridays, and ideas you don't decide on expire after 2 weeks."),
    ideas().length ? ideas().map((t) => el("section", { class: "idea" }, el("h2", {}, t.title), el("p", {}, t.context), el("p", { class: "about pre" }, t.body),
      !READ_ONLY && el("div", { class: "buttons" },
        el("button", { class: "do", onclick: () => update(t.id, { decision: "approve" }, "Approved. The next run sets it up.") }, "Approve"),
        el("button", { class: "quiet", onclick: () => update(t.id, { decision: "deny" }, "Denied. It won't be suggested again.") }, "Deny"),
        el("button", { class: "quiet", onclick: () => openTask(t.id) }, "Ask for changes")))) : el("p", { class: "empty" }, "Nothing to decide right now."),
    decided.length > 0 && el("section", {}, el("h2", {}, "Decided"), el("ul", { class: "bullets" }, decided.map((t) => el("li", {}, `${t.title}: ${t.decision === "approve" ? "approved" : "denied"}`))))];
}

function planPage() {
  const sections = data.state.plan.sections || [], strip = ruler();
  return [title("📋", "Today's plan", "Your tasks placed in the free time around your meetings."),
    strip || el("p", { class: "empty" }, "No schedule for today yet. The next run writes it."),
    sections.map((s) => el("section", {}, el("h2", {}, s.title), bullets(s.items || [])))];
}

function tasksPage() {
  const results = el("div");
  const search = el("input", { type: "search", "aria-label": "Search tasks", placeholder: "Search tasks and people", oninput: draw });
  function draw() {
    const words = search.value.toLowerCase();
    const hit = real().filter((t) => [t.title, t.context, t.requested_by].join(" ").toLowerCase().includes(words));
    const open = hit.filter(isOpen).sort(byRank), closed = hit.filter((t) => !isOpen(t)).sort((a, b) => (b.completed || "").localeCompare(a.completed || ""));
    results.replaceChildren(...Object.keys(WORDS.priority).map((p) => {
      const group = open.filter((t) => t.priority === p);
      return group.length ? el("section", {}, el("h2", {}, WORDS.priority[p]), table(group, ["task", "flags", "status", "note", "due"])) : "";
    }), open.length ? "" : el("p", { class: "empty" }, words ? "No open tasks match." : "No open tasks yet."),
    closed.length ? el("details", { open: Boolean(words) }, el("summary", {}, `Closed (${closed.length})`), table(closed, ["task", "status", "completed"])) : "");
  }
  draw();
  return [title("📚", "All tasks", `Everything open, grouped by priority. ${plural(real().filter(isOpen).length, "open task")}.`), search, results, adder("Add a task", {})];
}

function completedPage() {
  const weeks = Object.entries(data.state.weeks).sort((a, b) => b[0].localeCompare(a[0]));
  const part = (name, items) => items?.length ? [el("h3", {}, name), bullets(items)] : null;
  const fold = (name, items) => items?.length ? el("details", {}, el("summary", {}, `${name} (${items.length})`), bullets(items)) : null;
  return [
    title("✅", "Completed", `What got done each week, newest first, written for ${data.config.weekly_audience || "you"}.`),
    weeks.length === 0 && el("p", { class: "empty" }, "Your first week shows up here after the afternoon run."),
    weeks.map(([monday, w], i) => el("section", { "data-tour": i === 0 && "week" },
      el("h2", {}, `Week of ${asDate(monday).toLocaleDateString(undefined, { month: "long", day: "numeric" })}${w.final ? "" : ", in progress"}`),
      part("Big impact", w.big), part("Mid impact", w.mid), fold("Smaller items", w.small),
      part("Feedback", w.feedback), part("Plan for the next week", w.plan), fold("Reach tasks", w.reach))),
  ];
}

const impactPage = () => [title("📈", "Impact", "The numbers your work moves. The agent updates them on Mondays."),
  data.config.metrics.length ? el("div", { class: "scroll" }, el("table", {},
    el("thead", {}, el("tr", {}, ["Metric", "This week", "Last week", "Source"].map((h) => el("th", {}, h)))),
    el("tbody", {}, data.config.metrics.map((m) => el("tr", {}, [m.name, m.this_week, m.last_week, m.source].map((c) => el("td", {}, c || "")))))))
    : el("p", { class: "empty" }, "No numbers yet. ", el("a", { href: "#setup" }, "Add them in Setup"))];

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
    title("⚙️", "Setup", "Where the agent looks, and what matters to you. Changes apply at the next run."),
    setup_todo.length > 0 && el("section", {}, el("h2", {}, `To finish setup (${setup_todo.length} left)`), bullets(setup_todo.map((text) => ({ text })))),
    config.learned.length > 0 && el("section", {}, el("h2", {}, "What it has learned about you"),
      el("ul", { class: "learned" }, config.learned.map((r) => el("li", {}, el("span", {}, r.rule, r.because && el("small", {}, `Because ${r.because}`)),
        !READ_ONLY && el("button", { class: "quiet", onclick: () => save([{ op: "unlearn", id: r.id }], "Rule removed") }, "Remove"))))),
    el("form", { onsubmit: submit },
      el("section", { "data-tour": "sources" }, el("h2", {}, "Where it looks"),
        el("p", { class: "about" }, "List each app the agent may read. It only reads them, and it uses the connections you already have in Claude."),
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
      t.type !== "agenda" && el("button", { class: "do", "data-tour": "done", onclick: act({ status: "done" }, "Marked done") }, "Mark done"),
      t.type !== "agenda" && el("button", { class: "quiet", onclick: act({ focus: !t.focus }, t.focus ? "Removed from today" : "Added to today") }, t.focus ? "Remove from today" : "Add to today"),
      el("button", { class: "quiet", onclick: act({ status: "dropped" }, "Dropped") }, "Drop"),
    ] : el("button", { class: "do", onclick: act({ status: "todo" }, "Reopened") }, "Reopen")),
    text("Why it's here", t.context), text("At risk", t.at_risk), text(t.type === "agenda" ? "Agenda" : "Details", t.body), t.draft && el("div", { "data-tour": "draft" }, text("Suggested reply", t.draft)),
    t.draft && !READ_ONLY && el("div", { class: "buttons" }, el("button", { class: "quiet", onclick: () => navigator.clipboard.writeText(t.draft).then(() => toast("Reply copied"), () => toast("Couldn't copy. Select the text instead.")) }, "Copy reply")),
    /^https?:\/\//.test(t.link || "") && el("p", { class: "buttons" }, el("a", { href: t.link, target: "_blank", rel: "noopener noreferrer" }, `Open in ${t.source || "the original app"}`)),
    (t.checklist || []).length > 0 && [el("h3", {}, "Checklist"), t.checklist.map((item, i) => el("label", { class: "inline" },
      el("input", { type: "checkbox", checked: item.done, disabled: READ_ONLY, onchange: (e) => update(id, { checklist: task(id).checklist.map((c, n) => n === i ? { ...c, done: e.target.checked } : c) }, "Checklist saved") }), item.text))],
    related.map(([title, items]) => items.filter(Boolean).length > 0 && [el("h3", {}, title), el("ul", { class: "bullets" }, items.filter(Boolean).map((r) =>
      el("li", {}, el("a", { href: `#task-${r.id}`, onclick: (e) => { e.preventDefault(); dialog.close(); openTask(r.id); } }, r.title), isOpen(r) ? "" : " (closed)")))]),
    !READ_ONLY && [
      !NOT_TASKS.includes(t.type) && el("div", { class: "pair" }, el("label", {}, "Status", inputs.status), el("label", {}, "Priority", inputs.priority), el("label", {}, "Size", inputs.size), el("label", {}, "Due", inputs.due)),
      el("label", { "data-tour": "note" }, t.question ? "Your answer, or a note for the agent" : "Note for the agent", el("span", { class: "hint" }, "It acts on this at the next run."), note),
      el("div", { class: "buttons" }, el("button", { class: "do", onclick: saveAll }, "Save"), el("button", { class: "quiet", onclick: () => dialog.close() }, "Close"))],
    READ_ONLY && el("div", { class: "buttons" }, el("button", { class: "quiet", onclick: () => dialog.close() }, "Close")),
    (t.log || []).length > 0 && el("details", {}, el("summary", {}, "History"), el("ul", { class: "history" }, t.log.map((l) =>
      el("li", {}, `${new Date(l.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}, ${l.by === "me" ? "you" : "agent"}: ${l.text}`))))));
  document.body.append(dialog);
  dialog.showModal();
}

/* ---------- start ---------- */

const pageName = () => { if (typeof tour !== "undefined" && tour) return TOUR[tour.step].page; const name = location.hash.slice(1); return PAGES[name] ? name : "home"; };
function render() {
  if (!data) return;
  const current = pageName();
  document.title = current === "home" ? "Command Center" : `${PAGES[current][0]} | Command Center`;
  document.getElementById("nav").replaceChildren(el("a", { href: "#home", "aria-current": current === "home" && "page" }, "🧭 Command Center"),
    current === "home" ? "" : el("span", { "aria-current": "page" }, `/ ${PAGES[current][0]}`),
    READ_ONLY ? "" : el("button", { class: "tour-start", onclick: () => startTour() }, "Take the tour"));
  document.getElementById("main").replaceChildren(...[PAGES[current][1]()].flat(9).filter(Boolean));
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
load();
if (!READ_ONLY) setInterval(() => {
  const typing = document.querySelector("dialog[open]") || document.activeElement?.matches("input, textarea, select") || pageName() === "setup";
  if (!document.hidden && !typing) load();
}, 20000);
