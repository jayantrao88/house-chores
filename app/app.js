import { PEOPLE, OWNERS, ROOMS, VAPID_PUBLIC_KEY } from "./config.js";
import { getToken, loadAll, readJSON, updateJSON, monthFile } from "./store.js";
import { FREQUENCIES, freqLabel, defaultGrace, statusOf, toStr, today, diffDays, parse, addDays } from "./schedule.js";

const S = {
  me: localStorage.getItem("me"),
  tab: "today",
  scope: "mine",
  trendDays: 30,
  tasks: [],
  members: [],
  completions: [],
  loading: true,
  error: null,
  modal: null,
  taskFreq: localStorage.getItem("taskFreq") || "all",
  taskOwner: localStorage.getItem("taskOwner") || "all",
  todayFreq: localStorage.getItem("todayFreq") || "all",
};
const root = document.getElementById("root");
let charts = [];

const ROOM_ICON = { Kitchen: "🍳", "Living room": "🛋️", "Office room": "💻", Bedrooms: "🛏️", Bathrooms: "🛁", "Balcony and utility": "🌿", "Whole house": "🏠" };
const roomIcon = (room) => ROOM_ICON[room] || "🧹";
const CHEERS = ["Nice one!", "Sparkling ✨", "Look at you go!", "One less thing 🙌", "The house says thanks 🏡", "Crushed it 💪", "Smooth 😎", "Gold star ⭐", "Tidy work!", "On a roll 🎯"];
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

// Consecutive days (ending today, or yesterday if today isn't finished yet) on which
// every daily task owned by `person` was completed (skipping counts).
function streak(person) {
  const daily = S.tasks.filter((t) => t.active && t.every_days === 1 && t.owner === person).map((t) => t.id);
  if (!daily.length) return 0;
  const doneOn = {};
  for (const c of S.completions) (doneOn[localDate(c.done_at)] ||= new Set()).add(c.task_id);
  const full = (d) => daily.every((id) => doneOn[d]?.has(id));
  let d = today();
  if (!full(d)) d = addDays(d, -1);
  let n = 0;
  while (n < 366 && full(d)) {
    n++;
    d = addDays(d, -1);
  }
  return n;
}

function weekMinutes() {
  const d = new Date();
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const monday = toStr(d);
  const out = Object.fromEntries(PEOPLE.map((p) => [p, 0]));
  for (const c of S.completions) {
    if (c.skipped || localDate(c.done_at) < monday || !(c.done_by in out)) continue;
    out[c.done_by] += c.minutes ?? S.tasks.find((t) => t.id === c.task_id)?.est_minutes ?? 0;
  }
  return out;
}

function toast(text) {
  document.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

function confetti(big) {
  const colors = ["#2f6fde", "#d9822b", "#3a9a5b", "#e5b800", "#d14d72", "#8a63d2"];
  const n = big ? 90 : 36;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    p.className = "confetti";
    p.style.left = `${Math.random() * 100}vw`;
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = `${Math.random() * 0.25}s`;
    p.style.animationDuration = `${1.1 + Math.random() * 0.9}s`;
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 2400);
  }
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const localDate = (iso) => toStr(new Date(iso));
const fmtDate = (s) => (s ? parse(s).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—");
const fmtMins = (m) => {
  m = Math.round(m);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
};
const nowLocalInput = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

function lastDoneMap() {
  const m = {};
  for (const c of S.completions) {
    const d = localDate(c.done_at);
    if (!m[c.task_id] || d > m[c.task_id]) m[c.task_id] = d;
  }
  return m;
}

async function refresh() {
  S.loading = true;
  render();
  try {
    Object.assign(S, await loadAll());
    S.error = null;
  } catch (e) {
    S.error = e.message;
  }
  S.loading = false;
  render();
}

// ---------- Views ----------

function setupView() {
  return `
  <section class="setup">
    <h1>House chores</h1>
    <p class="muted">One-time setup on this phone.</p>
    <label>Who are you?</label>
    <select id="setup-me">${PEOPLE.map((p) => `<option ${p === S.me ? "selected" : ""}>${p}</option>`).join("")}</select>
    <label>GitHub access token</label>
    <input id="setup-token" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="github_pat_…" />
    ${S.error ? `<p class="note error">${esc(S.error)}</p>` : ""}
    <p class="muted small">Jayant creates this on GitHub (Settings → Developer settings → Fine-grained tokens) with access to the house-chores-data repo only, permission "Contents: read and write". It stays on this phone.</p>
    <button class="primary" data-action="save-setup">Continue</button>
  </section>`;
}

function taskCard(row, { showOwner }) {
  const { t, status, due, late } = row;
  let when = "";
  if (status === "Overdue") when = `<span class="tone-danger">${late} day${late === 1 ? "" : "s"} late</span>`;
  else if (status === "Due") when = late === 0 ? `<span class="tone-warning">Due today</span>` : `<span class="tone-warning">Due ${fmtDate(due)} · ${t.grace_days - late} day(s) of grace left</span>`;
  else if (status === "Upcoming") when = `<span class="muted">${fmtDate(due)} · in ${-late} day${late === -1 ? "" : "s"}</span>`;
  else when = `<span class="muted">Not started</span>`;
  return `
  <div class="card">
    <div class="icon">${roomIcon(t.room)}</div>
    <div class="card-main">
      <div class="title">${esc(t.name)}</div>
      <div class="meta">${esc(t.room)} · ${freqLabel(t.every_days)} · ~${fmtMins(t.est_minutes)}${showOwner ? ` · ${esc(t.owner)}` : ""}</div>
      <div class="when">${when}</div>
    </div>
    <div class="card-actions">
      <button class="primary" data-action="open-done" data-id="${t.id}">Done</button>
      ${status === "Due" || status === "Overdue" ? `<button class="skip" data-action="skip" data-id="${t.id}">Skip</button>` : ""}
      <button class="skip" data-action="reassign" data-id="${t.id}">Reassign</button>
    </div>
  </div>`;
}

function todayView() {
  const t0 = today();
  const last = lastDoneMap();
  const scoped = S.tasks.filter((t) => t.active && (S.scope === "all" || t.owner === S.me));
  const freqs = FREQUENCIES.filter(([d]) => scoped.some((t) => t.every_days === d));
  const inFreq = (t) => S.todayFreq === "all" || String(t?.every_days) === S.todayFreq;
  const mine = scoped.filter(inFreq);
  const rows = mine.map((t) => ({ t, ...statusOf(t, last[t.id], t0) }));
  const overdue = rows.filter((r) => r.status === "Overdue").sort((a, b) => b.late - a.late);
  const due = rows.filter((r) => r.status === "Due");
  const soon = rows.filter((r) => r.status === "Upcoming" && r.late >= -7).sort((a, b) => b.late - a.late);
  const notStarted = rows.filter((r) => r.status === "Not started");
  const doneToday = S.completions
    .filter((c) => localDate(c.done_at) === t0 && (S.scope === "all" || c.done_by === S.me) && inFreq(S.tasks.find((t) => t.id === c.task_id)))
    .sort((a, b) => b.done_at.localeCompare(a.done_at));
  const name = (id) => S.tasks.find((t) => t.id === id)?.name ?? id;
  const showOwner = S.scope === "all";
  const openMins = [...overdue, ...due].reduce((s, r) => s + r.t.est_minutes, 0);

  const section = (title, list, opts = {}) =>
    list.length ? `<h2>${title} <span class="count">${list.length}</span></h2>${list.map((r) => taskCard(r, { showOwner })).join("")}` : (opts.empty ?? "");

  const open = overdue.length + due.length;
  const pct = doneToday.length + open ? Math.round((100 * doneToday.length) / (doneToday.length + open)) : 100;
  const myStreak = streak(S.me);
  const week = weekMinutes();
  const weekMax = Math.max(1, ...Object.values(week));
  const allClear = open === 0 && doneToday.length > 0;
  const skippedN = doneToday.filter((c) => c.skipped).length;
  const doneN = doneToday.length - skippedN;
  const chip = (v, label) => `<button class="chip ${S.todayFreq === String(v) ? "on" : ""}" data-action="today-freq" data-v="${v}">${label}</button>`;

  return `
  <div class="greet">
    <div>${greeting()}, <b>${esc(S.me)}</b> 👋</div>
    ${myStreak ? `<span class="streak" title="Days in a row with all your daily tasks done">🔥 ${myStreak}-day streak</span>` : ""}
  </div>
  <div class="segmented">
    <button class="${S.scope === "mine" ? "on" : ""}" data-action="scope" data-v="mine">My tasks</button>
    <button class="${S.scope === "all" ? "on" : ""}" data-action="scope" data-v="all">Everyone</button>
  </div>
  <div class="chip-row">${chip("all", "All")}${freqs.map(([d, label]) => chip(d, label)).join("")}</div>
  <div class="progress-card">
    <div class="progress-head">
      <span>${allClear ? "All clear for today 🎉" : `${doneN} done${skippedN ? ` · ${skippedN} skipped` : ""} · ${open} to go`}</span>
      <span class="muted small">${open ? `~${fmtMins(openMins)} left` : ""}</span>
    </div>
    <div class="progress"><div style="width:${pct}%"></div></div>
  </div>
  ${section("Overdue", overdue)}
  ${section("Due today", due, { empty: overdue.length || allClear ? "" : `<p class="empty">${S.todayFreq === "all" ? "Nothing due right now. Enjoy the break ☕" : `Nothing ${freqLabel(Number(S.todayFreq)).toLowerCase()} due right now.`}</p>` })}
  ${section("Coming up this week", soon)}
  ${doneToday.length ? `<h2>Done today <span class="count">${doneToday.length}</span></h2>
    ${doneToday.map((c) => `
      <div class="card done">
        <div class="card-main">
          <div class="title">${esc(name(c.task_id))}</div>
          <div class="meta">${c.skipped ? `Skipped${c.reason ? `: ${esc(c.reason)}` : " – not needed today"} · ${esc(c.done_by)}` : `${esc(c.done_by)} · ${new Date(c.done_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}${c.minutes != null ? ` · ${c.minutes} min` : ""}`}</div>
        </div>
        <button data-action="undo" data-cid="${c.id}" data-at="${c.done_at}">Undo</button>
      </div>`).join("")}` : ""}
  ${notStarted.length ? `<details><summary>Not started yet (${notStarted.length}) – tick once, or set "last done" in Tasks</summary>${notStarted.map((r) => taskCard(r, { showOwner })).join("")}</details>` : ""}
  <h2>Team this week</h2>
  <div class="team">
    ${PEOPLE.map((p) => `
      <div class="team-row">
        <span class="team-name">${esc(p)}${streak(p) ? ` <span class="small">🔥${streak(p)}</span>` : ""}</span>
        <div class="team-bar"><div style="width:${Math.round((100 * week[p]) / weekMax)}%"></div></div>
        <span class="team-val">${fmtMins(week[p])}</span>
      </div>`).join("")}
    <p class="caption">Minutes logged since Monday. Teamwork makes the house work.</p>
  </div>`;
}

function tasksView() {
  const all = S.tasks.filter((t) => t.active);
  const freqs = FREQUENCIES.filter(([d]) => all.some((t) => t.every_days === d));
  const owners = OWNERS.filter((o) => o !== "Unassigned" || all.some((t) => t.owner === o));
  const active = all.filter(
    (t) => (S.taskFreq === "all" || String(t.every_days) === S.taskFreq) && (S.taskOwner === "all" || t.owner === S.taskOwner),
  );
  const groups = FREQUENCIES.map(([d, label]) => [label, active.filter((t) => t.every_days === d)]).filter(([, l]) => l.length);
  const other = active.filter((t) => !FREQUENCIES.some(([d]) => d === t.every_days));
  if (other.length) groups.push(["Other", other]);
  const perWeek = active.reduce((s, t) => s + (t.est_minutes * 7) / t.every_days, 0);
  const chip = (action, v, label, on) => `<button class="chip ${on ? "on" : ""}" data-action="${action}" data-v="${v}">${label}</button>`;
  return `
  <div class="chip-row">
    ${chip("task-freq", "all", "All", S.taskFreq === "all")}
    ${freqs.map(([d, label]) => chip("task-freq", d, label, S.taskFreq === String(d))).join("")}
  </div>
  <div class="chip-row">
    ${chip("task-owner", "all", "Everyone", S.taskOwner === "all")}
    ${owners.map((o) => chip("task-owner", o, o, S.taskOwner === o)).join("")}
  </div>
  <div class="toolbar between">
    <span class="muted small">${active.length} task${active.length === 1 ? "" : "s"} · ~${fmtMins(perWeek)} a week</span>
    <button class="primary" data-action="edit-task" data-id="">Add task</button>
  </div>
  ${groups.length ? "" : `<p class="empty">No tasks match these filters.</p>`}
  ${groups.map(([label, list]) => `
    <h2>${label} <span class="count">${list.length}</span></h2>
    ${list.map((t) => `
      <button class="row" data-action="edit-task" data-id="${t.id}">
        <span class="icon">${roomIcon(t.room)}</span>
        <span class="row-main">
          <span class="title">${esc(t.name)}</span>
          <span class="meta">${esc(t.owner)} · ${esc(t.room)} · ~${fmtMins(t.est_minutes)}</span>
        </span>
      </button>`).join("")}`).join("")}`;
}

function trendsView() {
  const since = addDays(today(), -S.trendDays + 1);
  const comps = S.completions.filter((c) => !c.skipped && localDate(c.done_at) >= since);
  const ranges = [7, 30, 90, 365];
  const head = `<div class="segmented">${ranges.map((d) => `<button class="${S.trendDays === d ? "on" : ""}" data-action="trend-range" data-v="${d}">${d === 365 ? "1 year" : `${d} days`}</button>`).join("")}</div>`;
  if (comps.length < 5) return head + `<p class="empty">Trends appear once a few tasks have been logged in this period (${comps.length} so far).</p>`;

  const people = [...new Set([...PEOPLE, ...comps.map((c) => c.done_by)])];
  const mins = (c) => c.minutes ?? S.tasks.find((t) => t.id === c.task_id)?.est_minutes ?? 0;
  const byPerson = people.map((p) => comps.filter((c) => c.done_by === p).reduce((s, c) => s + mins(c), 0));
  const total = byPerson.reduce((a, b) => a + b, 0) || 1;

  // On time = done within (every + grace) days of the previous completion of the same task.
  const onTime = {};
  const lateTasks = {};
  for (const t of S.tasks) {
    const cs = S.completions.filter((c) => c.task_id === t.id).map((c) => ({ ...c, d: localDate(c.done_at) })).sort((a, b) => a.d.localeCompare(b.d));
    for (let i = 1; i < cs.length; i++) {
      if (cs[i].d < since || cs[i].skipped) continue;
      const ok = diffDays(cs[i].d, cs[i - 1].d) <= t.every_days + t.grace_days;
      const p = cs[i].done_by;
      onTime[p] = onTime[p] || { ok: 0, n: 0 };
      onTime[p].n++;
      if (ok) onTime[p].ok++;
      else lateTasks[t.name] = (lateTasks[t.name] || 0) + 1;
    }
  }

  const est = S.tasks
    .map((t) => {
      const cs = comps.filter((c) => c.task_id === t.id && c.minutes != null);
      if (!cs.length) return null;
      const avg = cs.reduce((s, c) => s + c.minutes, 0) / cs.length;
      return { t, avg, n: cs.length, diff: avg - t.est_minutes };
    })
    .filter(Boolean)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

  const topLate = Object.entries(lateTasks).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return `${head}
  <div class="summary">
    ${people.map((p, i) => `<div><b>${fmtMins(byPerson[i])}</b><span>${esc(p)} · ${Math.round((100 * byPerson[i]) / total)}%</span></div>`).join("")}
  </div>
  <h2>What time of day tasks get done</h2><canvas id="ch-hour" height="200"></canvas>
  <p class="caption">Number of tasks completed in each hour, last ${S.trendDays} days.</p>
  <h2>Which days tasks get done</h2><canvas id="ch-dow" height="200"></canvas>
  <p class="caption">Number of tasks completed per weekday, last ${S.trendDays} days.</p>
  <h2>Minutes per week, by person</h2><canvas id="ch-week" height="200"></canvas>
  <p class="caption">Logged minutes (estimate used when none was entered), weeks starting Monday.</p>
  <h2>Done on time</h2>
  <div class="summary">${Object.entries(onTime).map(([p, v]) => `<div><b>${Math.round((100 * v.ok) / v.n)}%</b><span>${esc(p)} · ${v.n} repeats</span></div>`).join("") || `<p class="empty">Needs at least two completions of the same task.</p>`}</div>
  ${topLate.length ? `<p class="caption">Most often late: ${topLate.map(([n, k]) => `${esc(n)} (${k})`).join(", ")}</p>` : ""}
  ${est.length ? `<h2>Actual vs estimated minutes</h2>
  <table><thead><tr><th>Task</th><th>Est.</th><th>Actual avg</th><th>n</th><th></th></tr></thead><tbody>
  ${est.map((e) => `<tr><td>${esc(e.t.name)}</td><td>${e.t.est_minutes}</td><td>${Math.round(e.avg)}</td><td>${e.n}</td>
    <td>${Math.round(e.avg) !== e.t.est_minutes ? `<button class="small" data-action="use-avg" data-id="${e.t.id}" data-v="${Math.round(e.avg)}">Use ${Math.round(e.avg)}</button>` : ""}</td></tr>`).join("")}
  </tbody></table>` : ""}`;
}

function drawCharts() {
  charts.forEach((c) => c.destroy());
  charts = [];
  if (S.tab !== "trends" || !window.Chart) return;
  const since = addDays(today(), -S.trendDays + 1);
  const comps = S.completions.filter((c) => !c.skipped && localDate(c.done_at) >= since);
  if (comps.length < 5) return;
  const people = [...new Set([...PEOPLE, ...comps.map((c) => c.done_by)])];
  const colors = ["#2f6fde", "#d9822b", "#3a9a5b", "#8a63d2"];
  const mins = (c) => c.minutes ?? S.tasks.find((t) => t.id === c.task_id)?.est_minutes ?? 0;
  const bar = (id, labels, series, stacked, yTitle) => {
    const el = document.getElementById(id);
    if (!el) return;
    charts.push(new Chart(el, {
      type: "bar",
      data: { labels, datasets: series.map((s, i) => ({ label: s.name, data: s.data, backgroundColor: colors[i % colors.length] })) },
      options: { responsive: true, scales: { x: { stacked }, y: { stacked, beginAtZero: true, title: { display: true, text: yTitle } } }, plugins: { legend: { position: "bottom" } } },
    }));
  };
  const hours = [...Array(24).keys()];
  bar("ch-hour", hours.map((h) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`)),
    people.map((p) => ({ name: p, data: hours.map((h) => comps.filter((c) => c.done_by === p && new Date(c.done_at).getHours() === h).length) })), true, "Tasks");
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  bar("ch-dow", days,
    people.map((p) => ({ name: p, data: days.map((_, i) => comps.filter((c) => c.done_by === p && (new Date(c.done_at).getDay() + 6) % 7 === i).length) })), true, "Tasks");
  const weekStart = (iso) => {
    const d = new Date(iso);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return toStr(d);
  };
  const weeks = [...new Set(comps.map((c) => weekStart(c.done_at)))].sort();
  bar("ch-week", weeks.map(fmtDate),
    people.map((p) => ({ name: p, data: weeks.map((w) => comps.filter((c) => c.done_by === p && weekStart(c.done_at) === w).reduce((s, c) => s + mins(c), 0)) })), true, "Minutes");
}

function settingsView() {
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  const me = S.members.find((m) => m.name === S.me) || { morning: "09:00", evening: "21:00" };
  return `
  <h2>You</h2>
  <div class="field"><span>Signed in as</span><b>${esc(S.me)}</b></div>
  <h2>Reminders</h2>
  ${!standalone ? `<p class="note">To get reminders on iPhone, first add this app to your Home Screen: tap Share, then "Add to Home Screen", and open it from there.</p>` : ""}
  <div class="field"><span>Notifications</span><b>${perm === "granted" ? "On" : perm === "denied" ? "Blocked in iPhone Settings" : perm === "unsupported" ? "Not available here" : "Off"}</b></div>
  <div class="toolbar">
    <button class="primary" data-action="enable-push" ${perm === "unsupported" ? "disabled" : ""}>Turn on reminders</button>
    <button data-action="test-push" ${perm === "unsupported" ? "disabled" : ""}>Test notification</button>
  </div>
  <label>Morning summary at</label><input id="set-morning" type="time" value="${esc(me.morning)}" />
  <label>Evening nudge at</label><input id="set-evening" type="time" value="${esc(me.evening)}" />
  <p class="muted small">Reminders are checked hourly, so they arrive within the hour after these times (usually a few minutes after).</p>
  <div class="toolbar"><button data-action="save-times">Save times</button></div>
  <h2>This phone</h2>
  <div class="toolbar">
    <button data-action="refresh">Reload data</button>
    <button data-action="sign-out">Change person / token</button>
  </div>`;
}

function doneModal(t) {
  const chips = [5, 10, 15, 20, 30, 45, 60, 90];
  return `
  <div class="sheet">
    <h3>${esc(t.name)}</h3>
    <label>How long did it take? (minutes)</label>
    <div class="chips">${chips.map((m) => `<button data-action="chip" data-v="${m}">${m}</button>`).join("")}</div>
    <input id="m-min" type="number" inputmode="numeric" min="0" value="${t.est_minutes}" />
    <label>When did you do it?</label>
    <input id="m-when" type="datetime-local" value="${nowLocalInput()}" />
    <label>Done by</label>
    <select id="m-by">${[...PEOPLE, "Outside help"].map((p) => `<option ${p === (t.owner === "Outside help" ? "Outside help" : S.me) ? "selected" : ""}>${p}</option>`).join("")}</select>
    <div class="toolbar end">
      <button data-action="close">Cancel</button>
      <button class="primary" data-action="save-done" data-id="${t.id}">Save</button>
    </div>
  </div>`;
}

const SKIP_REASONS = ["Already clean", "Not used today", "Away from home", "Guests / event", "Unwell"];
const MOVE_REASONS = ["Swapping duties", "Travelling", "Unwell", "Better fit", "Outside help will do it"];
const reasonChips = (list) => `<div class="chips">${list.map((r) => `<button data-action="reason-chip" data-v="${esc(r)}">${esc(r)}</button>`).join("")}</div>`;

function skipModal(t) {
  return `
  <div class="sheet">
    <h3>Skip: ${esc(t.name)}</h3>
    <label>Why isn't it needed today? (required)</label>
    ${reasonChips(SKIP_REASONS)}
    <input id="r-reason" placeholder="Type a reason or tap one above" />
    <div class="toolbar end">
      <button data-action="close">Cancel</button>
      <button class="primary" data-action="save-skip" data-id="${t.id}">Skip</button>
    </div>
  </div>`;
}

function reassignModal(t) {
  return `
  <div class="sheet">
    <h3>Reassign: ${esc(t.name)}</h3>
    <p class="muted small">Currently: <b>${esc(t.owner)}</b>. This changes the owner from now on.</p>
    <label>New owner</label>
    <select id="r-owner">${OWNERS.filter((o) => o !== t.owner && o !== "Unassigned").map((o) => `<option>${esc(o)}</option>`).join("")}</select>
    <label>Reason (required)</label>
    ${reasonChips(MOVE_REASONS)}
    <input id="r-reason" placeholder="Type a reason or tap one above" />
    <div class="toolbar end">
      <button data-action="close">Cancel</button>
      <button class="primary" data-action="save-reassign" data-id="${t.id}">Reassign</button>
    </div>
  </div>`;
}

const withOwner = (t, to, reason) => ({
  ...t,
  owner: to,
  owner_log: [...(t.owner_log || []), { at: new Date().toISOString(), by: S.me, from: t.owner, to, reason }],
});

function editModal(t) {
  const isNew = !t;
  t = t || { id: "", name: "", room: ROOMS[0], every_days: 7, schedule_type: "since", anchor: "", owner: "Unassigned", grace_days: 2, est_minutes: 15, notes: "" };
  const opt = (list, v) => list.map(([val, label]) => `<option value="${val}" ${String(val) === String(v) ? "selected" : ""}>${label}</option>`).join("");
  return `
  <div class="sheet">
    <h3>${isNew ? "Add task" : "Edit task"}</h3>
    <label>Name</label><input id="e-name" value="${esc(t.name)}" />
    <label>Room</label><select id="e-room">${opt(ROOMS.map((r) => [r, r]), t.room)}</select>
    <label>How often</label><select id="e-every">${opt(FREQUENCIES, t.every_days)}</select>
    <label>Owner</label><select id="e-owner">${opt(OWNERS.map((o) => [o, o]), t.owner)}</select>
    ${isNew ? "" : `<label>Reason for owner change (required if you change it)</label><input id="e-reason" />
    ${(t.owner_log || []).length ? `<p class="muted small">${t.owner_log.slice(-5).reverse().map((l) => `${fmtDate(localDate(l.at))}: ${esc(l.from)} → ${esc(l.to)} (${esc(l.reason)}, by ${esc(l.by)})`).join("<br>")}</p>` : ""}`}
    <label>Estimated minutes</label><input id="e-min" type="number" inputmode="numeric" value="${t.est_minutes}" />
    <label>Late after (grace days)</label><input id="e-grace" type="number" inputmode="numeric" value="${t.grace_days}" />
    <label>Schedule rule</label><select id="e-type">${opt([["since", "N days after last done"], ["fixed", "Fixed calendar slots"]], t.schedule_type)}</select>
    <label>First slot (fixed rule only)</label><input id="e-anchor" type="date" value="${esc(t.anchor || "")}" />
    <label>Notes</label><input id="e-notes" value="${esc(t.notes)}" />
    ${isNew ? "" : `<label>Last done (to backfill)</label><input id="e-last" type="date" /><p class="muted small">Optional: logs a past completion so the next due date is right.</p>`}
    <div class="toolbar end">
      ${isNew ? "" : `<button class="danger" data-action="remove-task" data-id="${t.id}">Remove</button>`}
      <button data-action="close">Cancel</button>
      <button class="primary" data-action="save-task" data-id="${t.id}">Save</button>
    </div>
  </div>`;
}

function render() {
  if (!getToken() || !S.me) {
    root.innerHTML = setupView();
    return;
  }
  const tabs = [["today", "Today"], ["tasks", "Tasks"], ["trends", "Trends"], ["settings", "Settings"]];
  const views = { today: todayView, tasks: tasksView, trends: trendsView, settings: settingsView };
  root.innerHTML = `
  <header><h1>${tabs.find(([k]) => k === S.tab)[1]}</h1>${S.loading ? `<span class="muted small">Syncing…</span>` : ""}</header>
  ${S.error ? `<p class="note error">${esc(S.error)}${/token/i.test(S.error) ? ` <button class="small" data-action="reset-token">Enter token again</button>` : ""}</p>` : ""}
  <main>${S.loading && !S.tasks.length ? `<p class="empty">Loading…</p>` : views[S.tab]()}</main>
  <nav>${tabs.map(([k, label]) => `<button class="${S.tab === k ? "on" : ""}" data-action="tab" data-v="${k}">${label}</button>`).join("")}</nav>
  ${S.modal ? `<div class="backdrop" data-action="close-backdrop">${S.modal}</div>` : ""}`;
  drawCharts();
}

// ---------- Actions ----------

const val = (id) => document.getElementById(id)?.value;

async function save(fn, rollback) {
  try {
    await fn();
  } catch (e) {
    if (rollback) rollback();
    S.error = e.message;
  }
  render();
}

async function addCompletion(c) {
  S.completions.push(c);
  S.modal = null;
  render();
  await save(
    () => updateJSON(monthFile(localDate(c.done_at)), [], (arr) => [...arr, c], `${c.done_by}: ${c.skipped ? "skip " : ""}${S.tasks.find((t) => t.id === c.task_id)?.name}`),
    () => (S.completions = S.completions.filter((x) => x.id !== c.id)),
  );
}

async function saveTask(task, message = `${S.me}: update task ${task.name}`) {
  const before = S.tasks;
  S.tasks = S.tasks.some((t) => t.id === task.id) ? S.tasks.map((t) => (t.id === task.id ? task : t)) : [...S.tasks, task];
  S.modal = null;
  render();
  await save(
    () => updateJSON("tasks.json", [], (arr) => (arr.some((t) => t.id === task.id) ? arr.map((t) => (t.id === task.id ? task : t)) : [...arr, task]), message),
    () => (S.tasks = before),
  );
}

const actions = {
  "save-setup": async (el) => {
    const token = (val("setup-token") || "").replace(/[^\x21-\x7E]/g, "");
    if (!token) return alert("Paste the GitHub access token first.");
    el.disabled = true;
    el.textContent = "Checking…";
    const problem = await checkToken(token);
    if (problem) {
      S.error = problem;
      return render();
    }
    localStorage.setItem("gh_token", token);
    localStorage.setItem("me", val("setup-me"));
    S.me = val("setup-me");
    S.error = null;
    refresh();
  },
  "reset-token": () => {
    localStorage.removeItem("gh_token");
    S.error = null;
    render();
  },
  tab: (el) => {
    S.tab = el.dataset.v;
    render();
  },
  scope: (el) => {
    S.scope = el.dataset.v;
    render();
  },
  "task-freq": (el) => {
    S.taskFreq = el.dataset.v;
    localStorage.setItem("taskFreq", S.taskFreq);
    render();
  },
  "task-owner": (el) => {
    S.taskOwner = el.dataset.v;
    localStorage.setItem("taskOwner", S.taskOwner);
    render();
  },
  "today-freq": (el) => {
    S.todayFreq = el.dataset.v;
    localStorage.setItem("todayFreq", S.todayFreq);
    render();
  },
  skip: (el) => {
    S.modal = skipModal(S.tasks.find((t) => t.id === el.dataset.id));
    render();
  },
  reassign: (el) => {
    S.modal = reassignModal(S.tasks.find((t) => t.id === el.dataset.id));
    render();
  },
  "reason-chip": (el) => (document.getElementById("r-reason").value = el.dataset.v),
  "save-skip": (el) => {
    const reason = val("r-reason")?.trim();
    if (!reason) return alert("Add a reason for skipping.");
    const task = S.tasks.find((t) => t.id === el.dataset.id);
    toast(`Skipped for today: ${task.name}`);
    addCompletion({
      id: crypto.randomUUID(),
      task_id: task.id,
      done_by: S.me,
      done_at: new Date().toISOString(),
      minutes: 0,
      skipped: true,
      reason,
      logged_at: new Date().toISOString(),
    });
  },
  "save-reassign": async (el) => {
    const reason = val("r-reason")?.trim();
    if (!reason) return alert("Add a reason for reassigning.");
    const task = S.tasks.find((t) => t.id === el.dataset.id);
    const to = val("r-owner");
    toast(`${task.name} → ${to}`);
    await saveTask(withOwner(task, to, reason), `${S.me}: reassign ${task.name} ${task.owner} → ${to} (${reason})`);
  },
  "trend-range": (el) => {
    S.trendDays = Number(el.dataset.v);
    render();
  },
  "open-done": (el) => {
    S.modal = doneModal(S.tasks.find((t) => t.id === el.dataset.id));
    render();
  },
  chip: (el) => (document.getElementById("m-min").value = el.dataset.v),
  close: () => {
    S.modal = null;
    render();
  },
  "close-backdrop": (el, ev) => {
    if (ev.target === el) actions.close();
  },
  "save-done": (el) => {
    const when = val("m-when");
    const minutes = val("m-min");
    const task = S.tasks.find((t) => t.id === el.dataset.id);
    const last = lastDoneMap();
    const stillOpen = S.tasks.filter(
      (t) => t.active && t.id !== task.id && t.owner === S.me && ["Overdue", "Due"].includes(statusOf(t, last[t.id]).status),
    ).length;
    const allClear = task.owner === S.me && stillOpen === 0;
    confetti(allClear);
    toast(allClear ? `All clear for today, ${S.me}! 🎉` : `${pick(CHEERS)} ${task.name} ✓`);
    addCompletion({
      id: crypto.randomUUID(),
      task_id: el.dataset.id,
      done_by: val("m-by"),
      done_at: (when ? new Date(when) : new Date()).toISOString(),
      minutes: minutes === "" ? null : Math.max(0, Math.round(Number(minutes))),
      logged_at: new Date().toISOString(),
    });
  },
  undo: async (el) => {
    const { cid, at } = el.dataset;
    const removed = S.completions.find((c) => c.id === cid);
    S.completions = S.completions.filter((c) => c.id !== cid);
    render();
    await save(
      () => updateJSON(monthFile(localDate(at)), [], (arr) => arr.filter((c) => c.id !== cid), `${S.me}: undo`),
      () => S.completions.push(removed),
    );
  },
  "edit-task": (el) => {
    S.modal = editModal(S.tasks.find((t) => t.id === el.dataset.id));
    render();
  },
  "save-task": async (el) => {
    const name = val("e-name")?.trim();
    if (!name) return alert("Give the task a name.");
    const existing = S.tasks.find((t) => t.id === el.dataset.id);
    const every = Number(val("e-every"));
    const ownerChanged = existing && val("e-owner") !== existing.owner;
    const reason = val("e-reason")?.trim();
    if (ownerChanged && !reason) return alert("Add a reason for changing the owner.");
    let task = {
      ...(existing || { active: true }),
      id: existing?.id || `t${Date.now()}`,
      name,
      room: val("e-room"),
      every_days: every,
      owner: val("e-owner"),
      est_minutes: Math.max(0, Number(val("e-min")) || 0),
      grace_days: val("e-grace") === "" ? defaultGrace(every) : Math.max(0, Number(val("e-grace"))),
      schedule_type: val("e-type"),
      anchor: val("e-anchor") || null,
      notes: val("e-notes") || "",
    };
    if (ownerChanged) task = withOwner({ ...task, owner: existing.owner }, val("e-owner"), reason);
    const last = val("e-last");
    await saveTask(task);
    if (last) {
      await addCompletion({ id: crypto.randomUUID(), task_id: task.id, done_by: S.me, done_at: new Date(`${last}T12:00`).toISOString(), minutes: null, logged_at: new Date().toISOString(), backfill: true });
    }
  },
  "remove-task": async (el) => {
    const t = S.tasks.find((x) => x.id === el.dataset.id);
    if (!confirm(`Remove "${t.name}"? Its history is kept.`)) return;
    await saveTask({ ...t, active: false });
  },
  "use-avg": async (el) => {
    const t = S.tasks.find((x) => x.id === el.dataset.id);
    await saveTask({ ...t, est_minutes: Number(el.dataset.v) });
  },
  "enable-push": enablePush,
  "test-push": async () => {
    if (Notification.permission !== "granted") return alert('Tap "Turn on reminders" first.');
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification("House chores", { body: "Notifications are working on this phone.", icon: "icons/icon-192.png" });
  },
  "save-times": async () => {
    const morning = val("set-morning");
    const evening = val("set-evening");
    await save(async () => {
      S.members = await updateJSON("members.json", [], (arr) => arr.map((m) => (m.name === S.me ? { ...m, morning, evening } : m)), `${S.me}: reminder times`);
    });
    alert("Saved.");
  },
  refresh,
  "sign-out": () => {
    if (!confirm("Forget the token and person on this phone?")) return;
    localStorage.removeItem("gh_token");
    localStorage.removeItem("me");
    S.me = null;
    render();
  },
};

document.addEventListener("click", (ev) => {
  const el = ev.target.closest("[data-action]");
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el, ev);
});

async function checkToken(token) {
  const { DATA_OWNER, DATA_REPO } = await import("./config.js");
  const base = localStorage.getItem("api_base") || "https://api.github.com";
  const h = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" };
  try {
    const r = await fetch(`${base}/repos/${DATA_OWNER}/${DATA_REPO}/contents/tasks.json`, { headers: h, cache: "no-store" });
    if (r.ok) return null;
    if (r.status === 401) return `GitHub says this token isn't valid (${token.length} characters, starts "${token.slice(0, 11)}…"). A fine-grained token starts with "github_pat_" and is about 93 characters. Copy it again from GitHub, or create a new one.`;
    if (r.status === 404) return `The token works, but it can't see ${DATA_REPO}. On GitHub, edit the token: Repository access → Only select repositories → ${DATA_REPO}.`;
    if (r.status === 403) return `The token can't read ${DATA_REPO}. On GitHub, edit the token: Repository permissions → Contents → Read and write.`;
    return `GitHub returned an error (${r.status}). Try again in a minute.`;
  } catch {
    return "Couldn't reach GitHub. Check the internet connection and try again.";
  }
}

// ---------- Push notifications ----------

const urlB64ToUint8Array = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

async function enablePush() {
  if (!VAPID_PUBLIC_KEY) return alert("Reminders aren't configured yet (missing key in config.js).");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return render();
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  await save(() =>
    updateJSON("subscriptions.json", [], (arr) => [...arr.filter((s) => s.endpoint !== json.endpoint), { name: S.me, endpoint: json.endpoint, keys: json.keys, added: new Date().toISOString() }], `${S.me}: enable reminders`),
  );
  alert("Reminders are on for this phone.");
  render();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && getToken() && S.me && !S.modal) refresh();
});

if (getToken() && S.me) refresh();
else render();
