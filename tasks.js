const pad = (n) => String(n).padStart(2, "0");
export const iso = (d) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
export const today = () => iso(new Date());
export function shift(day, n) {
  const d = new Date(day + "T12:00:00");
  d.setDate(d.getDate() + n);
  return iso(d);
}
export const colors = [
  "#5687eb",
  "#28af90",
  "#a17ae2",
  "#efa145",
  "#e96786",
  "#46afc5",
];
export const repeats = {
  DAILY: "每天",
  WEEKLY: "每周",
  MONTHLY: "每月",
  YEARLY: "每年",
};
export function toggle(t) {
  if (!t.done && t.repeat && t.due) {
    let due;
    if (["DAILY", "WEEKLY"].includes(t.repeat))
      due = shift(t.due, t.repeat === "DAILY" ? 1 : 7);
    else {
      const d = new Date(t.due + "T12:00:00"),
        day = d.getDate();
      do {
        d.setDate(1);
        d.setMonth(d.getMonth() + (t.repeat === "YEARLY" ? 12 : 1));
        if (new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() >= day)
          break;
      } while (true);
      d.setDate(day);
      due = iso(d);
    }
    return { ...t, due };
  }
  return { ...t, done: !t.done };
}
