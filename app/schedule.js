// Due-date rules (same as the planning canvas). Dates are local "YYYY-MM-DD" strings.

const pad = (n) => String(n).padStart(2, "0");
export const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (s, n) => {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return toStr(d);
};
export const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 86400000);
export const today = () => toStr(new Date());

export const FREQUENCIES = [
  [1, "Daily"], [2, "Alternate days"], [3, "Every 3 days"], [7, "Weekly"], [14, "Every 2 weeks"],
  [30, "Monthly"], [90, "Quarterly"], [180, "Every 6 months"], [365, "Yearly"],
];
export const freqLabel = (n) => (FREQUENCIES.find(([d]) => d === n) || [n, `Every ${n} days`])[1];
export const defaultGrace = (every) =>
  every <= 1 ? 0 : every <= 3 ? 1 : every <= 7 ? 2 : every <= 14 ? 3 : every <= 30 ? 7 : 14;

// Never-done tasks that repeat weekly or more often are treated as due today;
// longer ones stay "Not started" until a first (or backdated) completion is logged.
export function nextDue(task, lastDone, todayStr = today()) {
  const every = task.every_days;
  if (!lastDone) {
    if (task.schedule_type === "fixed" && task.anchor) return task.anchor;
    return every <= 7 ? todayStr : null;
  }
  if (task.schedule_type !== "fixed" || !task.anchor) return addDays(lastDone, every);
  if (lastDone < task.anchor) return task.anchor;
  const k = Math.floor(diffDays(lastDone, task.anchor) / every) + 1;
  return addDays(task.anchor, k * every);
}

export function statusOf(task, lastDone, todayStr = today()) {
  const due = nextDue(task, lastDone, todayStr);
  if (!due) return { status: "Not started", due: null, late: 0 };
  const late = diffDays(todayStr, due);
  if (late > task.grace_days) return { status: "Overdue", due, late };
  if (late >= 0) return { status: "Due", due, late };
  return { status: "Upcoming", due, late };
}
