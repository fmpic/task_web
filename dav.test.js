import { test } from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "linkedom";
import { client, parse, serialize } from "./dav.js";
import { toggle } from "./tasks.js";
import { sample } from "./test-fixtures.js";
globalThis.DOMParser = DOMParser;
const task = {
  ...sample().tasks[0],
  title: "喝水,喝茶;散步".repeat(10),
  notes: "第一行\n第二行",
  due: "2024-01-31",
  parent: "parent",
  repeat: "MONTHLY",
  tags: ["a,b", "你好"],
};
test("VTODO roundtrip, nested alarm and unrelated properties", () => {
  const raw = serialize(task);
  assert.ok(raw.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  const parsed = parse(raw);
  for (const k of [
    "title",
    "tags",
    "parent",
    "notes",
    "due",
    "repeat",
    "priority",
    "id",
  ])
    assert.deepEqual(parsed[k], task[k]);
  const alarm =
    "X-CUSTOM:keep\r\nBEGIN:VALARM\r\nDESCRIPTION:no change\r\nEND:VALARM";
  const updated = serialize(
    toggle(parse(raw.replace("END:VTODO", alarm + "\r\nEND:VTODO"))),
  );
  assert.match(updated, /X-CUSTOM:keep/);
  assert.ok(updated.includes(alarm.slice(alarm.indexOf("BEGIN"))));
  assert.equal(parse(updated).due, "2024-03-31");
  assert.match(updated, /DTSTART;VALUE=DATE:20240331/);
  assert.ok(parse(raw.replace("MONTHLY", "MONTHLY;COUNT=3")).readonly);
});
test("advance recurrence, complete and reopen", () => {
  assert.equal(
    toggle({ ...task, due: "2024-02-29", repeat: "YEARLY" }).due,
    "2028-02-29",
  );
  assert.equal(toggle({ ...task, repeat: "WEEKLY" }).due, "2024-02-07");
  assert.equal(toggle({ ...task, repeat: "DAILY" }).due, "2024-02-01");
  const done = parse(serialize(toggle({ ...task, repeat: "" })));
  assert.equal(done.done, true);
  assert.equal(parse(serialize(toggle(done))).done, false);
});
test("discovery, REPORT, ETag, create, delete, conflict and foreign origin", async () => {
  const calls = [];
  let foreign = false,
    conflict = false;
  globalThis.fetch = async (target, opts) => {
    const req = { url: target, ...opts };
    assert.equal(req.credentials, "omit");
    assert.equal(req.redirect, "error");
    assert.ok(target.startsWith("https://dav.example/"));
    calls.push(req);
    const { method, url } = req;
    if (conflict) return new Response("", { status: 412 });
    if (!["PROPFIND", "REPORT"].includes(method))
      return new Response("", { status: 201 });
    let href = new URL(url).pathname,
      props;
    if (method === "REPORT") {
      href += "a.ics";
      props =
        '<d:getetag>"etag"</d:getetag><c:calendar-data>' +
        serialize(task) +
        "</c:calendar-data>";
    } else if (href === "/")
      props =
        "<d:current-user-principal><d:href>/me/</d:href></d:current-user-principal>";
    else if (req.headers.Depth === "0")
      props =
        "<c:calendar-home-set><d:href>/me/</d:href></c:calendar-home-set>";
    else {
      href = foreign ? "https://other.example/" : "/me/work/";
      props =
        '<d:displayname>工作</d:displayname><d:resourcetype><c:calendar/></d:resourcetype><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set>';
    }
    return new Response(
      '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>' +
        href +
        "</d:href><d:propstat><d:prop>" +
        props +
        "</d:prop></d:propstat></d:response></d:multistatus>",
      { status: 207 },
    );
  };
  const api = client({
    url: "https://dav.example/",
    user: "me",
    password: "pass",
  });
  const { lists, tasks } = await api.read();
  assert.equal(lists[0].name, "工作");
  assert.equal(tasks[0].title, task.title);
  assert.equal(tasks[0].href, "https://dav.example/me/work/a.ics");
  await api.write(tasks[0]);
  assert.equal(calls.at(-1).headers["If-Match"], '"etag"');
  await api.write(tasks[0], true);
  assert.equal(calls.at(-1).method, "DELETE");
  await api.write({ ...task, list: lists[0].id });
  assert.equal(calls.at(-1).headers["If-None-Match"], "*");
  await api.create({ name: "a&b", color: "#abcdef" });
  assert.match(calls.at(-1).body, /a&amp;b/);
  conflict = true;
  await assert.rejects(api.write(tasks[0]), /远端已更改/);
  conflict = false;
  foreign = true;
  await assert.rejects(api.read(), /跨域/);
});
