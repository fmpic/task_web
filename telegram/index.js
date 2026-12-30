import { join } from "node:path";
import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { Workspace } from "../tui/store.js";
import { bot, authorized } from "./bot.js";
import { notify } from "./reminders.js";
import { registerMenu, sendPanel } from "./menu.js";

const {
  TELEGRAM_BOT_TOKEN: token,
  TELEGRAM_USER_ID: owner,
  TASKS_URL: url,
  TASKS_USER: user,
  TASKS_PASSWORD: password,
} = process.env;
if (
  !/^\d+:[\w-]+$/.test(token) ||
  !/^\d+$/.test(owner) ||
  !Number.isSafeInteger(Number(owner)) ||
  Number(owner) <= 0
)
  throw Error("请设置 TELEGRAM_BOT_TOKEN 和私聊用户数字 ID TELEGRAM_USER_ID");
if (process.env.TZ)
  new Intl.DateTimeFormat("zh-CN", { timeZone: process.env.TZ });
const credentials = url || user || password ? { url, user, password } : null;
if (credentials && (!url || !user || !password))
  throw Error("请同时配置 TASKS_URL、TASKS_USER 和 TASKS_PASSWORD");
const file = join(
  process.env.XDG_DATA_HOME || join(homedir(), ".local/share"),
  "tasks-telegram",
  owner,
  token.split(":")[0] + ".json",
);
const ws = new Workspace(file);
async function call(method, body) {
  // Never log the Bot API URL: the bot token is part of its path.
  const response = await fetch(
    `https://api.telegram.org/bot${token}/${method}`,
    {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    },
  );
  const result = await response.json();
  if (!result.ok)
    throw Object.assign(
      Error(`Telegram ${method} 失败 (${result.error_code})`),
      { telegram: result.error_code, retry: result.parameters?.retry_after },
    );
  return result.result;
}
let lastSend = 0;
async function send(text, keyboard, messageId) {
  const wait = lastSend + 1050 - Date.now();
  if (wait > 0) await sleep(wait);
  lastSend = Date.now();
  return sendPanel(call, owner, text, keyboard, messageId);
}
const app = bot(ws, send, credentials);
let nextSync = 0,
  nextCheck = 0,
  nextMenu = 0;
async function tick() {
  if (ws.state.started && Date.now() >= nextMenu) {
    try {
      await registerMenu(call, owner);
      nextMenu = Infinity;
    } catch (error) {
      nextMenu = Date.now() + 1000 * Math.max(60, error.retry || 0);
      console.error(
        "Telegram 命令菜单设置失败，将自动重试",
        error.telegram || "",
      );
    }
  }
  if (Date.now() >= nextSync) {
    nextSync = Date.now() + 60000;
    try {
      if (credentials && !ws.state.paused && !ws.api)
        await ws.restore(credentials);
      if (ws.api && !ws.conflict) {
        await ws.refresh();
        app.setStatus("同步成功");
      }
    } catch (error) {
      app.setStatus("同步失败，使用缓存");
      console.error("CalDAV 同步失败，保留缓存和队列", error.status || "");
      if (error.status === 401) {
        await ws.logout();
        ws.store({ paused: true });
      }
    }
  }
  if (ws.state.started && Date.now() >= nextCheck) {
    nextCheck = Date.now() + 15000;
    try {
      await notify(ws, send);
    } catch (error) {
      if (error.telegram !== 403) throw error;
      // A blocked bot must keep polling so /start can re-enable delivery.
      ws.store({ started: false });
    }
  }
}
async function handle(update) {
  if (!ws.state.started) ws.store({ started: true });
  if (update.callback_query) {
    try {
      await call("answerCallbackQuery", {
        callback_query_id: update.callback_query.id,
      });
    } catch (e) {
      if (e.telegram !== 400) throw e;
    }
  }
  const data = ws.data,
    account = ws.account;
  try {
    await app.handle(update);
  } finally {
    if (account && !ws.account && !ws.state.paused) ws.store({ paused: true });
    if (ws.data !== data) {
      nextSync = 0;
      nextCheck = 0;
    }
  }
}
console.log(
  "Tasks Telegram 已启动，时区：" +
    Intl.DateTimeFormat().resolvedOptions().timeZone,
);
let offset = ws.state.offset;
for (;;) {
  try {
    await tick();
    const updates = await call("getUpdates", {
      offset,
      timeout: 10,
      allowed_updates: ["message", "callback_query"],
    });
    for (const update of updates) {
      offset = update.update_id + 1;
      if (!authorized(update, owner)) continue;
      // Do not replay task mutations when a reply fails after the local commit.
      try {
        await handle(update);
      } finally {
        ws.store({ offset });
      }
    }
  } catch (error) {
    console.error(
      error.telegram
        ? error.message
        : "轮询、存储或提醒发送失败，请检查网络及数据目录",
    );
    if ([401, 409].includes(error.telegram)) {
      process.exitCode = 1;
      break;
    }
    await sleep(1000 * (error.retry || 5));
  }
}
