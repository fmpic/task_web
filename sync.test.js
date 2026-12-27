import { test } from "node:test";
import assert from "node:assert/strict";
import { change, settle, sync, count } from "./sync.js";
import { workspace } from "./cache.js";
import { sample } from "./test-fixtures.js";
const list = { id: "https://dav.example/user/list/", name: "测试" };
const task = { ...sample().tasks[0], list: list.id };
const saved = { ...task, href: list.id + "1.ics", etag: '"1"' };
const empty = { lists: [list], tasks: [], home: "https://dav.example/user/" };
const base = { ...empty, tasks: [saved] };
function mock(data) {
  let snapshot = structuredClone(data);
  const calls = [];
  return {
    calls,
    read: async () => structuredClone(snapshot),
    create: async (l) => {
      calls.push("create");
      snapshot.lists.push({ ...l, pending: false });
    },
    write: async (t, remove) => {
      calls.push(remove ? "delete" : "put");
      snapshot.tasks = snapshot.tasks.filter((x) => x.id !== t.id);
      if (!remove)
        snapshot.tasks.push({
          ...t,
          href: t.href || t.list + t.id + ".ics",
          etag: '"2"',
        });
    },
  };
}
test("offline changes survive reload and stale tabs cannot overwrite", async () => {
  const db = new Map();
  globalThis.localStorage = {
    getItem: (k) => db.get(k),
    setItem: (k, v) => db.set(k, v),
  };
  const state = await workspace();
  let cache = change(empty, task, false, true);
  cache = change(cache, { ...task, title: "edited" }, false, true);
  assert.equal(count(cache), 1);
  const next = {
    ...state,
    cache,
    account: { user: "test", url: empty.home },
    revision: 1,
  };
  await workspace(next);
  await assert.rejects(workspace(next), /标签页/);
  const restored = await workspace();
  assert.deepEqual(restored.cache, cache);
  const api = mock(empty);
  const result = await sync(api, restored.cache);
  assert.equal(result.tasks[0].title, "edited");
  assert.equal(count(result), 0);
  assert.deepEqual(api.calls, ["put"]);
});
test("new lists before task uploads; deletes coalesce", async () => {
  const extra = { id: empty.home + "two/", pending: true, name: "test" };
  let data = change(
    { ...base, lists: [list, extra] },
    { ...task, id: "new", list: extra.id },
    false,
    true,
  );
  data = change(data, { ...saved, notes: "hi" }, false, true);
  data = change(data, saved, true, true);
  const api = mock(base);
  const result = await sync(api, data);
  assert.deepEqual(api.calls, ["create", "put", "delete"]);
  assert.equal(count(result), 0);
  assert.equal(result.tasks[0].id, "new");
});
test("lost PUT response is retried without duplicate", async () => {
  const api = mock(empty);
  const data = change(empty, task, false, true);
  await assert.rejects(
    sync(
      {
        ...api,
        write: async (t) => {
          await api.write(t, false);
          throw Error("offline");
        },
      },
      data,
    ),
    /offline/,
  );
  const result = await sync(api, data);
  assert.deepEqual(api.calls, ["put"]);
  assert.equal(count(result), 0);
});
test("conflicts retain local copy; resolve either direction", async () => {
  const server = { ...saved, etag: '"3"', title: "elsewhere" };
  const api = mock({ ...base, tasks: [server] });
  const data = change(base, { ...saved, title: "here" }, false, true);
  const conflicted = await sync(api, data);
  assert.equal(conflicted.tasks[0].title, "here");
  assert.deepEqual(api.calls, []);
  const entry = conflicted.pending[0];
  assert.ok(entry.conflict);
  assert.equal(settle(conflicted, entry, false).tasks[0].title, "elsewhere");
  const result = await sync(api, settle(conflicted, entry, true));
  assert.equal(result.tasks[0].title, "here");
  assert.deepEqual(api.calls, ["put"]);
});
test("offline creation cancelled before sync does not write", async () => {
  const api = mock(empty);
  const data = change(change(empty, task, false, true), task, true, true);
  assert.equal(count(await sync(api, data)), 0);
  assert.deepEqual(api.calls, []);
});
test("missing confirmation keeps the queued change recoverable", async () => {
  const data = change(empty, task, false, true);
  await assert.rejects(
    sync({ read: async () => empty, write: async () => {} }, data),
    /不一致/,
  );
  assert.equal(count(data), 1);
});
