import { createHash, randomUUID } from "node:crypto";
import { toggle } from "../tasks.js";
import { key } from "../tui/views.js";

export function settings(ws) {
  return {
    enabled: true,
    minutes: 0,
    clock: "09:00",
    custom: {},
    sent: {},
    ...ws.state.reminders,
  };
}
export function configure(ws, patch) {
  ws.store({ reminders: { ...settings(ws), ...patch } });
}
export function taskId(ws, t) {
  return createHash("sha256")
    .update(JSON.stringify([ws.account?.user, key(t)]))
    .digest("base64url");
}
export function customize(ws, t, minutes) {
  const custom = { ...settings(ws).custom };
  const id = taskId(ws, t);
  if (minutes === undefined) delete custom[id];
  else custom[id] = minutes;
  configure(ws, { custom });
}
// The client displays VTODO wall times without conversion. Respect explicit UTC
// and TZID for notifications, falling back to the bot's TZ for floating dates.
export function dueTime(t, clock) {
  if (!t.due) return NaN;
  const local = `${t.due}T${t.dueTime || clock}:00`;
  const field = t.raw
    ?.replace(/\r?\n[ \t]/g, "")
    .match(/^DUE((?:;[^:\r\n]+)?):\d{8}T\d{6}(Z?)/im);
  if (t.dueTime && field?.[2]) return Date.parse(local + "Z");
  const zone = field?.[1].match(/;TZID="?([^;"]+)/i)?.[1];
  if (!zone || !t.dueTime) return Date.parse(local);
  try {
    const formatter = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      dateStyle: "short",
      timeStyle: "medium",
      hourCycle: "h23",
    });
    const wall = Date.parse(local + "Z");
    let instant = wall;
    for (let i = 0; i < 2; i++)
      instant +=
        wall - Date.parse(formatter.format(instant).replace(" ", "T") + "Z");
    return instant;
  } catch (e) {
    if (e instanceof RangeError) return Date.parse(local);
    throw e;
  }
}
function occurrence(ws, t, prefs) {
  const id = taskId(ws, t),
    minutes = prefs.custom[id] ?? prefs.minutes;
  if (t.done || minutes < 0 || /^STATUS:CANCELLED\s*$/im.test(t.raw || ""))
    return;
  const due = dueTime(t, prefs.clock);
  if (!Number.isFinite(due)) return;
  return { id, due, at: due - minutes * 60000 };
}
export async function notify(ws, send, now = Date.now()) {
  const prefs = settings(ws);
  if (!prefs.enabled) return;
  const sent = {};
  let delivered = 0;
  for (const t of ws.data.tasks) {
    const event = occurrence(ws, t, prefs);
    if (!event) continue;
    const { id, due, at } = event;
    const previous = prefs.sent[id];
    if (previous?.due === due) {
      sent[id] = previous;
      if (!previous.snooze || previous.snooze > now) continue;
    } else if (now < at || now - due > 86400000) continue;
    const token = randomUUID();
    const list = ws.data.lists.find((l) => l.id === t.list);
    const actions = [{ text: "稍后 10 分钟", callback_data: "later:" + token }];
    if (!t.readonly)
      actions.unshift({
        text: t.repeat ? "推进下一期" : "完成",
        callback_data: "done:" + token,
      });
    await send(
      `⏰ ${t.title.slice(0, 1000)}\n${list?.name.slice(0, 200) || ""} · 截止 ${t.due} ${t.dueTime || "全天"}\n${new Date(due).toLocaleString("zh-CN", { timeZoneName: "short" })}`,
      [actions],
    );
    sent[id] = { due, token };
    // Commit each successful delivery independently, even if the next one fails.
    prefs.sent = { ...prefs.sent, [id]: sent[id] };
    configure(ws, { sent: prefs.sent });
    // Bound catch-up traffic so a backlog cannot block interactive commands.
    if (++delivered >= 5) return;
  }
  if (Object.keys(sent).length !== Object.keys(prefs.sent).length)
    configure(ws, { sent });
}
export function reminderAction(ws, action, token, now = Date.now()) {
  const prefs = settings(ws);
  for (const t of ws.data.tasks) {
    const event = occurrence(ws, t, prefs);
    if (!event) continue;
    const previous = prefs.sent[event.id];
    if (!previous || previous.token !== token || previous.due !== event.due)
      continue;
    if (action === "done") {
      ws.save(toggle(t));
      return t.repeat ? "已推进下一期" : "已完成";
    }
    if (action === "later") {
      configure(ws, {
        sent: {
          ...prefs.sent,
          [event.id]: { due: event.due, snooze: now + 600000 },
        },
      });
      return "将在 10 分钟后提醒";
    }
  }
  throw Error("提醒已失效，请重新查看任务");
}
