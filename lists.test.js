import test from "node:test";
import assert from "node:assert/strict";
import {
  editList,
  withoutList,
  family,
  moveLocal,
  moveRemote,
  requireSynced,
} from "./lists.js";
import { sync, count } from "./sync.js";

const a = { id: "https://dav.test/u/a/", name: "A", color: "#123456" };
const b = { id: "https://dav.test/u/b/", name: "B", color: "#789abc" };
const tasks = ["root", "child", "nested", "sibling"].map((id, i) => ({
  id,
  list: a.id,
  href: a.id + id + ".ics",
  etag: '"1"',
  parent: ["", "root", "child", "root"][i],
}));
const data = { lists: [a, b], tasks: [...tasks, { id: "other", list: b.id }] };
test("rename/recolor offline, sync and detect conflicting remote list edit", async () => {
  const next = editList(data, a, "新名称", "#ffaabb", true);
  assert.equal(count(next), 1);
  assert.throws(() => requireSynced(next, [a.id]), /待同步/);
  let server = data;
  const api = {
    read: async () => server,
    modify: async (list, value) =>
      (server = editList(server, list, value.name, value.color, false)),
  };
  const done = await sync(api, next);
  assert.equal(count(done), 0);
  assert.equal(done.lists[0].name, "新名称");
  assert.equal(done.lists[0].color, "#ffaabb");
  assert.equal(done.tasks.length, 5);
  await assert.rejects(
    sync(api, editList(data, a, "another", a.color, true)),
    /远端已改变/,
  );
  assert.equal(count(editList(next, next.lists[0], a.name, a.color, true)), 0);
});
test("cancel pending list removes only its tasks and queue", () => {
  const result = withoutList(
    { ...data, pending: data.tasks.map((task) => ({ task })) },
    a.id,
  );
  assert.deepEqual(result.lists, [b]);
  assert.deepEqual(result.tasks, [data.tasks.at(-1)]);
  assert.equal(result.pending.length, 1);
});
test("move root, siblings and nested children as a family from any member", () => {
  const group = family(data.tasks, tasks[2]);
  assert.equal(group[0].id, "root");
  assert.equal(group.length, 4);
  const moved = moveLocal(data, group, b.id);
  assert.ok(moved.tasks.every((t) => t.list === b.id));
  assert.equal(moved.tasks[2].parent, "child");
  assert.throws(
    () =>
      moveLocal(
        { ...data, tasks: [...data.tasks, { ...tasks[1], list: b.id }] },
        group,
        b.id,
      ),
    /相同/,
  );
});
test("DAV moves check versions first and roll back in reverse order", async () => {
  const calls = [];
  const api = {
    read: async () => data,
    move: async (from, to) => {
      calls.push([from, to]);
      if (calls.length === 3) throw Error("denied");
      return to;
    },
  };
  await assert.rejects(
    moveRemote(api, family(data.tasks, tasks[0]), b.id),
    /denied/,
  );
  assert.deepEqual(calls[3], [...calls[1]].reverse());
  assert.deepEqual(calls[4], [...calls[0]].reverse());
  await assert.rejects(
    moveRemote(
      api,
      tasks.map((t) => ({ ...t, etag: '"0"' })),
      b.id,
    ),
    /已变化/,
  );
  assert.equal(calls.length, 5);
});
