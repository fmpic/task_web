import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Workspace, fresh } from "./tui/store.js";
import { client } from "./dav.js";
import { rows, match, datePatch, key } from "./tui/views.js";
import { count } from "./sync.js";
import { readFileSync, writeFileSync } from "node:fs";
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "tasks-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, "tasks.json");
}
const credentials = {
  url: "https://example.org/list/",
  user: "u",
  password: "never-save-me",
};

test("本地任务持久化，拒绝覆盖另一实例的修改", (t) => {
  const file = temp(t);
  writeFileSync(
    file,
    JSON.stringify({ lists: [{ name: "旧收件箱", id: "local" }], tasks: [] }),
  );
  const a = new Workspace(file),
    b = new Workspace(file);
  const task = { ...fresh(a.data.lists[0].id), title: "中文" };
  a.save(task);
  assert.throws(() => b.save(task), /重新载入/);
  b.reload();
  assert.deepEqual(b.data.tasks, [task]);
  b.save({ ...task, done: true });
  a.reload();
  assert.equal(a.data.tasks[0].done, true);
  a.save(task, true);
  b.reload();
  assert.deepEqual(b.data.tasks, []);
});

test("终端 CalDAV 解析清单、任务并携带 ETag 更新", async (t) => {
  const api = client(credentials);
  const fetch = t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (opts.method === "PUT") return new Response(null, { status: 204 });
    const row =
      opts.method === "PROPFIND"
        ? "<d:href>/list/</d:href><d:resourcetype><c:calendar/></d:resourcetype>"
        : '<d:href>/list/a.ics</d:href><d:getetag>"v1"</d:getetag><c:calendar-data>BEGIN:VCALENDAR\nBEGIN:VTODO\nUID:a\nSUMMARY:测试\nEND:VTODO\nEND:VCALENDAR</c:calendar-data>';
    return new Response(
      `<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response>${row}</d:response></d:multistatus>`,
      { status: 207 },
    );
  });
  const {
    tasks: [task],
  } = await api.read();
  assert.equal(task.title, "测试");
  await api.write({ ...task, done: true });
  const opts = fetch.mock.calls.at(-1).arguments[1];
  assert.equal(opts.headers["If-Match"], '"v1"');
  assert.match(opts.body, /STATUS:COMPLETED/);
});

test("新建父子任务、分组和视图、移动整组与删除保护", async (t) => {
  const w = new Workspace(temp(t)),
    a = w.list(null, "工作"),
    b = w.list(null, "生活");
  const p = {
    ...fresh(a),
    title: "组",
    tags: ["出行"],
    priority: 2,
    ...datePatch("due", "2026-02-28 09:30"),
  };
  assert.throws(() => datePatch("due", "2026-02-29 10:00"));
  w.save(p, false, ["一", "二"]);
  const child = w.data.tasks[1];
  assert.equal(child.dueTime, "09:30");
  assert.throws(() => w.save(p, true), /子任务/);
  assert.deepEqual(
    [0, 1, 2, 3, 4, "#出行", a, b].map((v) => match(p, v, p.due)),
    [true, true, true, true, false, true, true, false],
  );
  const nav = {
    view: 0,
    sort: 1,
    expanded: new Set([key(p)]),
    collapsed: new Set(),
  };
  const visible = rows(w.data, nav);
  assert.equal(visible.length, 4);
  assert.equal(visible[0].group, "高优先级");
  assert.equal(visible[3].depth, 1);
  nav.collapsed.add("高优先级");
  assert.equal(rows(w.data, nav).length, 1);
  await w.move(child, b);
  assert.ok(w.data.tasks.every((x) => x.list === b));
  await w.removeList(w.data.lists[1]);
  assert.equal(w.data.tasks.length, 0);
});

test("离线修改跨重启保留，同步检测冲突并按选择解决，断开恢复本地清单", async (t) => {
  const file = temp(t),
    vault = t.mock.fn(async (op) =>
      op === "lookup" ? credentials.password : undefined,
    );
  const w = new Workspace(file, vault);
  w.list(null, "本地");
  const list = credentials.url,
    task = {
      ...fresh(list),
      title: "原任务",
      href: list + "item.ics",
      etag: "1",
    };
  const remote = {
    lists: [{ id: list, name: "服务器" }],
    tasks: [task],
    direct: true,
  };
  const api = {
    read: async () => structuredClone(remote),
    write: async (task) => {
      remote.tasks = [{ ...task, etag: "3" }];
    },
  };
  await w.login(credentials, true, () => api);
  assert.ok(!readFileSync(file, "utf8").includes(credentials.password));
  const next = new Workspace(file, vault);
  await next.restore();
  assert.ok(next.api);
  await next.logout();
  next.save({ ...task, title: "离线修改" });
  assert.equal(count(next.data), 1);
  remote.tasks = [{ ...task, title: "远端修改", etag: "2" }];
  const resumed = new Workspace(file, vault);
  await resumed.login(credentials, false, () => api);
  assert.equal(resumed.conflict.server.title, "远端修改");
  resumed.resolve(true);
  await resumed.refresh();
  assert.equal(count(resumed.data), 0);
  assert.equal(remote.tasks[0].title, "离线修改");
  await resumed.logout(true);
  assert.equal(resumed.data.lists[0].name, "本地");
  assert.deepEqual(
    vault.mock.calls.map((c) => c.arguments[0]),
    ["store", "lookup", "clear"],
  );
});

test("已有账号用环境凭据离线恢复，不串用其他账号的队列", async (t) => {
  const file = temp(t),
    ws = new Workspace(file);
  const id = credentials.url;
  await ws.login(credentials, false, () => ({
    read: async () => ({
      lists: [{ id, name: "工作" }],
      tasks: [],
      direct: true,
    }),
  }));
  ws.save({ ...fresh(id), title: "未同步" });
  const cache = new Workspace(file);
  await assert.rejects(
    cache.restore({ ...credentials, user: "other" }),
    /其他账号/,
  );
  assert.ok(!cache.api);
  await cache.restore(credentials);
  assert.ok(cache.api);
  assert.equal(count(cache.data), 1);
  assert.throws(() => cache.list(null, "另一个"), /单日历/);
  await assert.rejects(cache.removeList(cache.data.lists[0]), /待同步/);
});
