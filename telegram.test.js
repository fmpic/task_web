import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace, fresh } from "./tui/store.js";
import { authorized, bot } from "./telegram/bot.js";
import {
  dueTime,
  notify,
  configure,
  customize,
  reminderAction,
} from "./telegram/reminders.js";
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "tg-tasks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ws = new Workspace(join(dir, "test.json"));
  const messages = [];
  const send = async (text, k = []) =>
    messages.push({ text, buttons: k.flat() });
  const app = bot(ws, send);
  const say = (text) => app.handle({ message: { text } });
  const click = async (label) => {
    const last = messages.at(-1);
    const btn = last.buttons.find((b) => b.text.startsWith(label));
    assert.ok(btn, JSON.stringify(last));
    assert.ok(Buffer.byteLength(btn.callback_data) <= 64);
    await app.handle({ callback_query: { data: btn.callback_data } });
    return btn.callback_data;
  };
  return { ws, messages, send, app, say, click };
}
test("Telegram 只接受指定私聊和该用户回调", () => {
  const m = { chat: { type: "private", id: 123 }, from: { id: 123 } };
  assert.ok(authorized({ message: m }, "123"));
  assert.ok(!authorized({ message: m }, "456"));
  assert.ok(
    !authorized({ message: { ...m, chat: { type: "group", id: 123 } } }, "123"),
  );
  assert.ok(
    !authorized({ callback_query: { message: m, from: { id: 456 } } }, "123"),
  );
  assert.ok(
    authorized({ callback_query: { message: m, from: { id: 123 } } }, "123"),
  );
});
test("Telegram 清单、父子任务、详情编辑和过期按钮", async (t) => {
  const { ws, app, say, click, messages } = setup(t);
  await say("/start");
  await click("管理清单");
  await click("＋");
  await say("测试");
  await click("保存");
  await say("/add 阅读");
  await click("◻️ 阅读");
  await click("编辑任务");
  await click("截止");
  await say("2030-10-01 08:30");
  await click("标签");
  await click("输入标签");
  await say("书,中文");
  await click("＋");
  await say("第一章");
  await click("下一页");
  await click("保存");
  const [p, c] = ws.data.tasks;
  assert.deepEqual(p.tags, ["书", "中文"]);
  assert.equal(c.parent, p.id);
  assert.equal(c.dueTime, "08:30");
  await say("/search 阅读");
  await click("◻️ 阅读");
  const id = await click("完成");
  assert.ok(ws.data.tasks[0].done);
  await app.handle({ callback_query: { data: id } });
  assert.ok(ws.data.tasks[0].done);
  assert.match(messages.at(-1).text, /过期/);
});
test("提醒提前、重启去重、稍后提醒、重复任务和失效按钮", async (t) => {
  const { ws, send, messages } = setup(t);
  const task = {
    ...fresh(ws.list(null, "测试")),
    title: "早餐",
    due: "2030-01-02",
    repeat: "DAILY",
  };
  ws.save(task);
  configure(ws, { minutes: 30, clock: "08:00" });
  const now = Date.parse("2030-01-02T07:30:00");
  await notify(ws, send, now - 1);
  assert.equal(messages.length, 0);
  await notify(ws, send, now);
  await notify(new Workspace(ws.file), send, now);
  assert.equal(messages.length, 1);
  const token = messages[0].buttons[0].callback_data.split(":")[1];
  reminderAction(ws, "later", token, now);
  await notify(ws, send, now + 599999);
  assert.equal(messages.length, 1);
  await notify(ws, send, now + 600000);
  assert.equal(messages.length, 2);
  assert.throws(() => reminderAction(ws, "done", token), /失效/);
  reminderAction(
    ws,
    "done",
    messages[1].buttons[0].callback_data.split(":")[1],
  );
  assert.equal(ws.data.tasks[0].due, "2030-01-03");
  customize(ws, task, -1);
  await notify(ws, send, Date.parse("2030-01-03T08:00:00"));
  assert.equal(messages.length, 2);
});
test("UTC、TZID、失败重试、已完成及修改截止日", async (t) => {
  const { ws, send, messages } = setup(t);
  const task = {
    ...fresh(ws.list(null, "工作")),
    title: "会议",
    due: "2030-01-02",
    dueTime: "08:00",
    raw: "DUE;TZID=Asia/Shanghai:20300102T080000",
  };
  const now = Date.parse("2030-01-02T00:00:00Z");
  assert.equal(dueTime(task), now);
  assert.equal(
    dueTime({ ...task, raw: "DUE:20300102T080000Z" }),
    now + 8 * 3600000,
  );
  ws.save(task);
  await assert.rejects(
    notify(
      ws,
      async () => {
        throw Error("网络错误");
      },
      now,
    ),
  );
  await notify(ws, send, now);
  assert.equal(messages.length, 1);
  ws.save({ ...task, due: "2030-01-03" });
  assert.throws(() =>
    reminderAction(
      ws,
      "done",
      messages[0].buttons[0].callback_data.split(":")[1],
    ),
  );
  ws.save({ ...task, done: true });
  await notify(ws, send, now);
  assert.equal(messages.length, 1);
});

test("Telegram /remind 快捷创建、提醒偏好和完成回写", async (t) => {
  const { ws, say, click, messages, send } = setup(t);
  ws.list(null, "生活");
  await say("/remind 2030-02-30 10:00 无效");
  assert.equal(ws.data.tasks.length, 0);
  await say("/remind 2099-02-28 10:00 取快递");
  assert.equal(ws.data.tasks[0].dueTime, "10:00");
  await say("/reminders");
  await click("提前 10 分钟");
  const now = Date.parse("2099-02-28T09:50:00");
  await notify(ws, send, now);
  assert.match(messages.at(-1).text, /⏰ 取快递/);
  await click("完成");
  assert.ok(ws.data.tasks[0].done);
});
