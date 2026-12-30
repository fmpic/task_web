import { today, shift, repeats } from "../tasks.js";
export const priorities = {
  0: "无优先级",
  1: "高优先级",
  5: "中优先级",
  9: "低优先级",
};
export const level = (n) => (!n ? 0 : n < 5 ? 1 : n === 5 ? 5 : 9);
export const views = ["全部任务", "今天", "未来 7 天", "重要", "已完成"];
export const sorts = ["截止日期", "优先级", "清单"];
export const tags = (data) => [...new Set(data.tasks.flatMap((t) => t.tags))];
export const key = (t) => JSON.stringify([t.list, t.id]);
const parentKey = (t) => JSON.stringify([t.list, t.parent]);
export function match(t, v, day = today()) {
  if (v === 4) return t.done;
  if (t.done) return false;
  if (v === 0) return true;
  if (v === 1) return t.due === day;
  if (v === 2) return t.due >= day && t.due <= shift(day, 6);
  if (v === 3) return level(t.priority) === 1;
  return v.startsWith("#") ? t.tags.includes(v.slice(1)) : t.list === v;
}
export function rows(
  data,
  { view, query, filter, sort, collapsed, expanded },
  day = today(),
) {
  const { tasks, lists } = data;
  const selected = tasks.filter(
    (t) =>
      (query
        ? [t.title, t.notes, ...t.tags]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())
        : match(t, view, day)) &&
      (filter == null || level(t.priority) === filter),
  );
  const ids = new Set(selected.map(key));
  const children = new Map();
  for (const t of tasks) {
    if (!t.parent) continue;
    const k = parentKey(t);
    if (!children.has(k)) children.set(k, []);
    children.get(k).push(t);
  }
  const roots = selected.filter((t) => !ids.has(parentKey(t)));
  const list = (t) => lists.find((l) => l.id === t.list);
  roots.sort((a, b) =>
    sort === 1
      ? (a.priority || 10) - (b.priority || 10)
      : sort === 2
        ? lists.indexOf(list(a)) - lists.indexOf(list(b))
        : (a.due || "z").localeCompare(b.due || "z") ||
          (a.dueTime || "").localeCompare(b.dueTime || ""),
  );
  const groups = new Map();
  for (const t of roots) {
    const group =
      sort === 1
        ? priorities[level(t.priority)]
        : sort === 2
          ? list(t)?.name
          : !t.due
            ? "无日期"
            : t.due < day && !t.done
              ? "已逾期"
              : t.due === day
                ? "今天"
                : t.due === shift(day, 1)
                  ? "明天"
                  : t.due === shift(day, -1)
                    ? "昨天"
                    : t.due;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(t);
  }
  const result = [];
  function add(t, group, depth) {
    const subs = children.get(key(t)) || [];
    result.push({ t, group, depth, subs, list: list(t) });
    if (depth < 10 && expanded.has(key(t)))
      for (const sub of subs) add(sub, group, depth + 1);
  }
  for (const [group, items] of groups) {
    result.push({ group, total: items.length });
    if (!collapsed.has(group)) for (const t of items) add(t, group, 0);
  }
  return result;
}
export function describe(t) {
  return [
    t.title,
    t.done ? "已完成" : "未完成",
    t.start,
    t.startTime,
    t.due,
    t.dueTime,
    t.notes,
    t.tags.join(", "),
    priorities[level(t.priority)],
    repeats[t.repeat],
  ]
    .filter(Boolean)
    .join(" · ");
}
export function datePatch(field, value) {
  const [date, time = ""] = value.split(/\s+/);
  if (
    value &&
    (!/^\d{4}-\d\d-\d\d( (?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value) ||
      shift(date, 0) !== date)
  )
    throw Error("日期或时间无效");
  return { [field]: date, [field + "Time"]: time };
}
