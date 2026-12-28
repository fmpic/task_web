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

test("list management: verify all members, guard DELETE, escape metadata and validate status", async () => {
  const calls = [];
  let extra = "",
    denied = false;
  const list = {
    id: "https://dav.example/u/work/",
    name: "work",
    color: "#ffeeaa",
  };
  const tasks = [
    {
      list: list.id,
      href: list.id + "a.ics",
      etag: '"1"',
      raw: serialize(task),
    },
  ];
  const member = (name) =>
    "<d:response><d:href>/u/work/" +
    name +
    '</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag></d:prop></d:propstat></d:response>';
  globalThis.fetch = async (url, options) => {
    calls.push({ url, ...options });
    if (["MOVE", "DELETE"].includes(options.method))
      return new Response(null, { status: 204 });
    const content =
      options.method === "PROPFIND"
        ? '<d:response><d:href>/u/work/</d:href><d:propstat><d:prop><d:displayname>work</d:displayname><d:getetag>"collection"</d:getetag><d:resourcetype><c:calendar/></d:resourcetype></d:prop></d:propstat></d:response>' +
          member("a.ics") +
          extra
        : "<d:response><d:propstat><d:status>HTTP/1.1 " +
          (denied ? "403 Forbidden" : "200 OK") +
          "</d:status></d:propstat></d:response>";
    return new Response(
      '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
        content +
        "</d:multistatus>",
      { status: 207 },
    );
  };
  const api = client({
    url: "https://dav.example/u/",
    user: "u",
    password: "test",
  });
  await api.modify(list, { name: "a&b", color: "#aaaaaa" });
  assert.equal(calls.at(-1).method, "PROPPATCH");
  assert.match(calls.at(-1).body, /a&amp;b/);
  assert.match(calls.at(-1).body, /#aaaaaaFF/);
  denied = true;
  await assert.rejects(
    api.modify(list, { name: "new", color: list.color }),
    /未完成/,
  );
  extra = member("hidden-event.ics");
  await assert.rejects(api.deleteList(list, tasks), /日程/);
  extra = "";
  await assert.rejects(
    api.deleteList(list, [{ ...tasks[0], etag: '"older"' }]),
    /远端变动/,
  );
  assert.ok(!calls.some((c) => c.method === "DELETE"));
  await api.deleteList(list, tasks);
  assert.equal(calls.at(-1).method, "DELETE");
  assert.equal(calls.at(-1).url, list.id);
  assert.equal(calls.at(-1).headers["If-Match"], '"collection"');
  const dest = "https://dav.example/u/other/a.ics";
  await api.move(tasks[0].href, dest, '"1"');
  assert.equal(calls.at(-1).method, "MOVE");
  assert.equal(calls.at(-1).headers.Destination, dest);
  assert.equal(calls.at(-1).headers.Overwrite, "F");
  await assert.rejects(
    api.move(tasks[0].href, "https://other.example/a", '"1"'),
    /跨域/,
  );
});

test("timed task starts, deadlines and recurring span round-trip through VTODO", () => {
  const timed = {
    ...task,
    start: "2027-01-29",
    startTime: "08:30",
    due: "2027-01-31",
    dueTime: "17:45",
  };
  const raw = serialize(timed);
  assert.match(raw, /DTSTART:20270129T083000/);
  assert.match(raw, /DUE:20270131T174500/);
  const parsed = parse(raw);
  assert.equal(parsed.readonly, false);
  for (const k of ["start", "startTime", "due", "dueTime"])
    assert.equal(parsed[k], timed[k]);
  const next = parse(serialize(toggle(parsed)));
  assert.equal(next.start, "2027-03-29");
  assert.equal(next.due, "2027-03-31");
  assert.equal(next.dueTime, "17:45");
  assert.equal(next.startTime, "08:30");
  const simple = { ...task, dueTime: "16:00" };
  assert.equal(parse(serialize(simple)).dueTime, "16:00");
  const zoned = serialize({ ...simple, repeat: "" }).replace(
    "DUE:20240131T160000",
    "DUE;TZID=Asia/Shanghai:20240131T160015",
  );
  assert.match(
    serialize({ ...parse(zoned), title: "other" }),
    /DUE;TZID=Asia\/Shanghai:20240131T160015/,
  );
});
