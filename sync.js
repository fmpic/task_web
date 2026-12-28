import { serialize } from "./dav.js";
export const same = (a, b) => a.list === b.list && a.id === b.id;
export function change(data, t, remove, connected) {
  const tasks = data.tasks.filter((x) => !same(x, t));
  if (!remove)
    tasks.splice(
      data.tasks.some((x) => same(x, t))
        ? data.tasks.findIndex((x) => same(x, t))
        : tasks.length,
      0,
      t,
    );
  if (!connected) return { ...data, tasks };
  if (!remove) serialize(t);
  const pending = (data.pending || []).filter((x) => !same(x.task, t));
  // Retain a tombstone even for new tasks. A previous PUT might have
  // succeeded while the browser lost the response.
  pending.push({ task: t, remove });
  return { ...data, tasks, pending };
}
function equivalent(a, b) {
  for (const key of ["start", "startTime", "dueTime"]) {
    if (
      key === "start" &&
      a.repeat &&
      a.start === a.due &&
      !b.start &&
      a.startTime === a.dueTime
    )
      continue;
    if (a[key] !== undefined && (a[key] || "") !== (b[key] || "")) return false;
  }
  return (
    ["title", "notes", "priority", "repeat", "done", "due", "parent"].every(
      (k) => (a[k] ?? "") === (b[k] ?? ""),
    ) && JSON.stringify(a.tags) === JSON.stringify(b.tags)
  );
}
export function count(data) {
  return (
    (data.pending?.length || 0) +
    data.lists.filter((x) => x.pending || x.original).length
  );
}
export function settle(data, entry, local) {
  const { task, server, remove } = entry;
  const pending = data.pending.filter((x) => !same(x.task, task));
  let tasks = data.tasks.filter((x) => !same(x, task));
  if (local) {
    const updated = {
      ...task,
      raw: server?.raw,
      etag: server?.etag,
      href: server?.href,
    };
    if (!remove) tasks.push(updated);
    if (server || !remove) pending.push({ task: updated, remove });
  } else if (server) tasks.push(server);
  return { ...data, tasks, pending };
}
function matchesList(a, b) {
  return (
    a && a.name === b.name && a.color?.toLowerCase() === b.color?.toLowerCase()
  );
}
export async function sync(api, data) {
  let latest = await api.read();
  if (!count(data)) return latest;
  let dirty = false;
  const conflicts = [];
  for (const l of data.lists.filter((x) => x.pending)) {
    if (!latest.lists.some((x) => x.id === l.id)) {
      if (!latest.home || data.home !== latest.home)
        throw Error("服务器清单目录已变化，请检查连接地址。");
      await api.create(l);
      dirty = true;
    }
  }
  for (const list of data.lists.filter((l) => l.original || l.pending)) {
    const server = latest.lists.find((l) => l.id === list.id);
    if (list.pending && !server) continue;
    if (matchesList(server, list)) continue;
    if (!server || (!list.pending && !matchesList(server, list.original)))
      throw Error(
        "清单「" +
          list.name +
          "」远端已改变。请在管理清单中撤销本地修改，再同步。",
      );
    await api.modify(server, list);
    dirty = true;
  }
  for (const entry of data.pending || []) {
    const { task, remove } = entry;
    const server = latest.tasks.find((x) => same(x, task));
    const listExists =
      latest.lists.some((l) => l.id === task.list) ||
      data.lists.some((l) => l.pending && l.id === task.list);
    if (remove && !server) continue;
    if (!remove && server && equivalent(server, task)) continue;
    if (
      !listExists ||
      server?.readonly ||
      server?.etag !== task.etag ||
      server?.href !== task.href
    ) {
      conflicts.push({ ...entry, server, conflict: true, listExists });
      continue;
    }
    try {
      await api.write(task, remove);
      dirty = true;
    } catch (e) {
      if (e.status === 412)
        throw Error("远端刚被修改，本地改动已保留。请再次同步以检查冲突。");
      throw e;
    }
  }
  if (dirty) {
    latest = await api.read();
    for (const list of data.lists.filter((l) => l.original)) {
      if (
        !matchesList(
          latest.lists.find((l) => l.id === list.id),
          list,
        )
      )
        throw Error("服务器未确认清单修改，请检查权限或撤销修改。");
    }
    // Only acknowledge writes that are visible on the server.
    if (
      data.lists.some(
        (l) => l.pending && !latest.lists.some((r) => r.id === l.id),
      )
    )
      throw Error("尚未读到新清单，已保留本地改动。");
    for (const entry of data.pending || []) {
      if (conflicts.some((c) => same(c.task, entry.task))) continue;
      const server = latest.tasks.find((x) => same(x, entry.task));
      if (entry.remove ? !!server : !server || !equivalent(entry.task, server))
        throw Error("服务器返回的任务与本地改动不一致，请重新同步核对。");
    }
  }
  // Preserve local versions while a conflict is waiting for user input.
  for (const entry of conflicts) {
    const { task, remove } = entry;
    latest.tasks = latest.tasks.filter((x) => !same(x, task));
    if (!remove) latest.tasks.push(task);
    if (!latest.lists.some((l) => l.id === task.list))
      latest.lists.push({
        ...data.lists.find((l) => l.id === task.list),
        missing: true,
      });
  }
  return { ...latest, pending: conflicts };
}
