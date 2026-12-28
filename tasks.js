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
    if (t.start) {
      const days = (Date.parse(due) - Date.parse(t.due)) / 86400000;
      return { ...t, due, start: shift(t.start, days) };
    }
    return { ...t, due };
  }
  return { ...t, done: !t.done };
}

export function scheduleError(t) {
  if (t.repeat && !t.due) return "请先选择重复任务的截止日期";
  if (t.start && t.due) {
    if (t.start > t.due) return "开始日期不能晚于截止日期";
    if (Boolean(t.startTime) !== Boolean(t.dueTime))
      return "请同时设置开始和截止时间，或都留空使用全天日期";
    if (t.start === t.due && t.startTime && t.startTime >= t.dueTime)
      return "截止时间需要晚于开始时间";
  }
  return "";
}
