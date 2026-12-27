import { same } from "./sync.js";

export function editList(data, current, name, color, remote) {
  const next = { ...current, name, color };
  if (remote && !current.pending) {
    next.original = current.original || {
      name: current.name,
      color: current.color,
    };
    if (next.original.name === name && next.original.color === color)
      delete next.original;
  }
  return {
    ...data,
    lists: data.lists.map((l) => (l.id === current.id ? next : l)),
  };
}
export function withoutList(data, id) {
  return {
    ...data,
    lists: data.lists.filter((l) => l.id !== id),
    tasks: data.tasks.filter((t) => t.list !== id),
    pending: (data.pending || []).filter((e) => e.task.list !== id),
  };
}
export function family(tasks, selected) {
  const list = tasks.filter((t) => t.list === selected.list);
  const byId = new Map(list.map((t) => [t.id, t]));
  let root = byId.get(selected.id);
  if (!root) throw Error("任务已不存在，请刷新。");
  const visited = new Set();
  while (root.parent && byId.has(root.parent)) {
    if (visited.has(root.id)) throw Error("任务存在循环父子关系，无法移动。");
    visited.add(root.id);
    root = byId.get(root.parent);
  }
  const group = [root];
  for (const task of group)
    group.push(...list.filter((t) => t.parent === task.id));
  return group;
}
export function moveLocal(data, group, target) {
  if (!data.lists.some((l) => l.id === target && !l.missing))
    throw Error("目标清单不存在");
  const ids = new Set(group.map((t) => t.id));
  if (
    data.tasks.some(
      (t) => t.list === target && (ids.has(t.id) || ids.has(t.parent)),
    )
  )
    throw Error("目标清单已有相同的任务或关联，无法移动。");
  return {
    ...data,
    tasks: data.tasks.map((t) =>
      t.list === group[0].list && ids.has(t.id) ? { ...t, list: target } : t,
    ),
  };
}
export function requireSynced(data, ids) {
  if (
    data.lists.some(
      (l) => ids.includes(l.id) && (l.pending || l.original || l.missing),
    ) ||
    data.pending?.some((e) => ids.includes(e.task.list))
  )
    throw Error("相关清单有待同步改动，请先同步并处理冲突。");
}
// A DAV MOVE is atomic for one resource, but a family spans several.
// Check the whole family before starting and roll back acknowledged moves
// in reverse order if a later request fails.
export async function moveRemote(api, group, target) {
  const latest = await api.read();
  const current = family(latest.tasks, group[0]);
  if (
    current.length !== group.length ||
    group.some(
      (t) =>
        !t.etag ||
        !current.some(
          (x) => same(t, x) && x.href === t.href && x.etag === t.etag,
        ),
    )
  )
    throw Error("远端任务或子任务已变化，请同步后重试。");
  moveLocal(latest, current, target);
  const moved = [];
  try {
    for (const t of current) {
      const href = await api.move(
        t.href,
        new URL(crypto.randomUUID() + ".ics", target).href,
        t.etag,
      );
      moved.push({ t, href });
    }
  } catch (error) {
    let failed = false;
    for (const { t, href } of moved.reverse()) {
      try {
        await api.move(href, t.href, t.etag);
      } catch {
        failed = true;
      }
    }
    throw Error(
      (failed
        ? "回滚未完成，请同步并核对两个清单。"
        : "移动未完成，请同步核对。") + error.message,
    );
  }
}
