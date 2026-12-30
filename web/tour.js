"use strict";
/* The product tour. It swaps in a made-up day, so nothing here reads or changes real tasks. */

const THEO = "t4"; // the conversation the tour follows, from command_center/demo.py
const TOUR = [
  { page: "home", at: "h1.title", title: "A day that's already sorted",
    text: "This is a sample day for Robin, who runs events at a museum. Twice a day an agent reads Robin's chat, email, meetings and calendar, and sorts what matters.", next: "Start" },
  { page: "home", at: "[data-tour=fell]", press: "[data-tour=fell]", title: "Two conversations are slipping",
    text: "Someone is waiting on Robin, or Robin is waiting on someone. The red number is the first thing to check each morning.", ask: "Open Dropped conversations." },
  { page: "dropped", at: ".tasks", press: `[data-id=${THEO}]`, title: "Theo never got an answer",
    text: "He asked two days ago and can't order the catering without it.", ask: "Open Reply to Theo." },
  { page: "dropped", open: true, at: "[data-tour=draft]", title: "The reply is already drafted",
    text: "Robin copies it and sends it. The agent never sends anything itself." },
  { page: "dropped", open: true, at: "[data-tour=note]", title: "Change anything in plain words",
    text: "Write something like \"Theo has this now\" or \"push to Friday\". The agent acts on it at the next run, and learns from it." },
  { page: "dropped", open: true, at: "[data-tour=done]", press: "[data-tour=done]", title: "Close it",
    text: "Often you won't need to. When the agent sees a task is finished, it closes it and tells you why.", ask: "Press Mark done." },
  { page: "home", after: true, at: "[data-tour=today]", title: "Today is short on purpose",
    text: "It only holds what fits around Robin's meetings, with the urgent things flagged. Today's plan shows the same tasks hour by hour." },
  { page: "home", after: true, at: "[data-tour=calendar]", title: "A calendar worth checking",
    text: "Only firm deadlines and meeting agendas get in. The gray ones are agendas, built from what was left open last time." },
  { page: "home", after: true, at: "[data-tour=ideas]", title: "It offers to take work off your plate",
    text: "On Fridays the agent looks for things you keep doing by hand. Nothing starts until you approve it." },
  { page: "completed", after: true, at: "[data-tour=week]", title: "The week writes itself",
    text: "Finished work is sorted by impact, ready for your manager or your next review." },
  { page: "setup", after: true, at: "[data-tour=sources]", title: "You choose what it reads",
    text: "List the apps it may look at. It only reads them, and your tasks stay on your computer." },
];

let tour = null;

async function startTour() {
  if (tour || READ_ONLY) return;
  try {
    const response = await fetch("/api/demo");
    if (!response.ok) throw new Error();
    // Keep the real page as it is, so half-written setup answers survive the tour.
    tour = { sample: await response.json(), step: 0, real: data, kept: [...document.getElementById("main").childNodes], scroll: window.scrollY, from: document.activeElement };
  } catch {
    return toast("Couldn't load the tour. Check that the Command Center server is running.");
  }
  try { localStorage.setItem("tour-seen", "1"); } catch { /* private window */ }
  document.addEventListener("click", tourClick, true);
  document.addEventListener("keydown", tourKey, true);
  window.addEventListener("resize", placeTour);
  window.addEventListener("scroll", placeTour, true);
  window.addEventListener("hashchange", leaveTour);
  tour.hole = el("div", { class: "tour-hole", "aria-hidden": "true" });
  tour.card = el("div", { class: "tour-card", role: "dialog", "aria-labelledby": "tour-title", "aria-describedby": "tour-text" });
  showStep(0);
}

const closePanels = () => document.querySelectorAll("dialog").forEach((d) => { d.close(); d.remove(); });
const leaveTour = () => endTour();

function endTour(goSetUp) {
  if (!tour) return;
  const { real, kept, scroll, hole, card, from } = tour;
  tour = null;
  document.removeEventListener("click", tourClick, true);
  document.removeEventListener("keydown", tourKey, true);
  window.removeEventListener("resize", placeTour);
  window.removeEventListener("scroll", placeTour, true);
  window.removeEventListener("hashchange", leaveTour);
  closePanels(); hole.remove(); card.remove();
  document.getElementById("toast").textContent = "";
  data = real;
  if (goSetUp && pageName() !== "setup") { location.hash = "setup"; return; }
  render();
  document.getElementById("main").replaceChildren(...kept);
  window.scrollTo(0, scroll);
  if (from?.isConnected) from.focus({ preventScroll: true }); else document.querySelector(".tour-start")?.focus({ preventScroll: true });
}

function showStep(index) {
  const step = TOUR[index], last = index === TOUR.length - 1;
  tour.step = index;
  const panel = document.querySelector("dialog[open]");
  if (!(step.open && panel)) {
    closePanels();
    data = structuredClone(tour.sample);
    if (step.after) Object.assign(task(THEO), { status: "done", completed: isoToday(), focus: false, fell_through: false });
    render();
    if (step.open) openTask(THEO);
  }
  // A modal panel makes the rest of the page unclickable, so the tour has to sit inside it.
  (document.querySelector("dialog[open]") || document.body).append(tour.hole, tour.card);
  const next = el("button", { class: "do", onclick: () => last ? endTour(true) : step.press ? tour.target.press.click() : showStep(index + 1) },
    last ? "Set up mine" : step.next || "Next");
  tour.card.replaceChildren(
    el("div", { class: "tour-ticks", "aria-hidden": "true" }, TOUR.map((_, i) => el("span", { class: i <= index && "past" }))),
    el("p", { class: "tour-count" }, `Step ${index + 1} of ${TOUR.length}, sample data`),
    el("h2", { id: "tour-title" }, step.title),
    el("p", { id: "tour-text" }, step.text, step.ask && el("strong", {}, ` ${step.ask}`)),
    el("div", { class: "buttons" }, next,
      index > 0 && el("button", { class: "quiet", onclick: () => showStep(index - 1) }, "Back"),
      el("button", { class: "tour-leave", onclick: leaveTour }, last ? "Close" : "Skip tour")));
  const at = document.querySelector(step.at);
  tour.target = { at, press: step.press && document.querySelector(step.press) };
  const phone = window.innerWidth < 700, tall = at.offsetHeight > window.innerHeight * 0.45;
  at.scrollIntoView({ block: phone || tall ? "start" : "center" });
  placeTour();
  next.focus({ preventScroll: true });
}

function placeTour() {
  if (!tour?.target) return;
  const { hole, card } = tour, gap = 16, edge = 12;
  const box = tour.target.at.getBoundingClientRect(), pad = 10;
  const px = (node, left, top) => { node.style.left = `${left}px`; node.style.top = `${top}px`; };
  px(hole, box.left - pad, box.top - pad);
  hole.style.width = `${box.width + 2 * pad}px`;
  hole.style.height = `${box.height + 2 * pad}px`;
  if (window.innerWidth < 700) { card.style.left = card.style.top = ""; return; } // a sheet at the bottom, see style.css
  const w = card.offsetWidth, h = card.offsetHeight, W = document.documentElement.clientWidth, H = window.innerHeight;
  const clamp = (v, max) => Math.max(edge, Math.min(v, max - edge));
  const x = clamp(box.left, W - w), y = clamp(box.top, H - h);
  if (box.bottom + pad + gap + h < H) px(card, x, box.bottom + pad + gap);
  else if (box.top - pad - gap - h > 0) px(card, x, box.top - pad - gap - h);
  else if (box.left - pad - gap - w > 0) px(card, box.left - pad - gap - w, y);
  else if (box.right + pad + gap + w < W) px(card, box.right + pad + gap, y);
  else px(card, W - w - 2 * edge, H - h - 2 * edge);
}

function tourClick(event) {
  if (tour.card.contains(event.target)) return;
  event.preventDefault();
  event.stopPropagation();
  if (tour.target.press?.contains(event.target)) showStep(tour.step + 1);
}

function tourKey(event) {
  const typing = event.target.matches?.("textarea, input, select");
  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); return endTour(); }
  if (!typing && event.key === "ArrowRight" && tour.step < TOUR.length - 1) { event.preventDefault(); return showStep(tour.step + 1); }
  if (!typing && event.key === "ArrowLeft" && tour.step > 0) { event.preventDefault(); return showStep(tour.step - 1); }
  if (event.key !== "Tab") return;
  event.preventDefault(); // Tab moves between the card and the one thing you're asked to press
  const stops = [...tour.card.querySelectorAll("button"), tour.target.press].filter(Boolean);
  const now = stops.indexOf(document.activeElement);
  stops[(now + (event.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
}

function offerTour() {
  const asked = new URLSearchParams(location.search).has("tour");
  let seen = true;
  try { seen = Boolean(localStorage.getItem("tour-seen")); } catch { /* private window */ }
  if (asked) history.replaceState(null, "", location.pathname + location.hash);
  if (asked || (!seen && !data.state.last_run && !data.config.name)) startTour();
}
