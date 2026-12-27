import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { sample } from "./test-fixtures.js";
import { readFileSync, readdirSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => interval(...args).unref();

test("production files exclude fixture data", () => {
  const paths = [
    "dist/index.html",
    "dist/Tasks.html",
    "dist/sw.js",
    ...readdirSync("dist/assets").map((f) => "dist/assets/" + f),
  ];
  for (const path of paths) {
    const output = readFileSync(path, "utf8");
    for (const t of sample().tasks)
      assert.ok(
        !output.includes(t.title),
        path + " contains fixture: " + t.title,
      );
  }
});

test("clean install has no lists or tasks and offers both setup paths", async () => {
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  Object.assign(globalThis, {
    window,
    document: window.document,
    innerWidth: 1280,
    localStorage: { getItem: () => null },
  });
  const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
  await import("./dist/assets/" + js + "?fresh");
  await wait(80);
  assert.equal(document.querySelectorAll(".row").length, 0);
  assert.equal(document.querySelectorAll(".nav").length, 5);
  assert.match(document.querySelector(".empty").textContent, /还没有清单/);
  document.querySelector(".first-actions button").click();
  await wait(20);
  assert.equal(document.querySelector("h2").textContent, "CalDAV 同步");
  document.querySelector(".modal header button").click();
  await wait(20);
  document.querySelector(".first-actions button:last-child").click();
  await wait(20);
  assert.equal(document.querySelector("h2").textContent, "新建清单");
});

test("existing local data and task interactions", async () => {
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  const store = new Map([["tasks.local.1", JSON.stringify(sample())]]);

  Object.assign(globalThis, {
    window,
    document: window.document,
    innerWidth: 1280,
    localStorage: {
      getItem: (k) => store.get(k),
      setItem: (k, v) => store.set(k, v),
    },
  });
  const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
  await import("./dist/assets/" + js);
  await wait(80);
  const find = (s) => document.querySelector(s);
  assert.equal(find("h1").textContent, "全部任务");
  assert.equal(document.querySelectorAll(".row").length, 9);
  find(".sub").click();
  await wait(20);
  assert.equal(document.querySelectorAll(".row").length, 12);
  find(".row .check").click();
  await wait(20);
  assert.equal(document.querySelectorAll(".row").length, 11);
  find(".subject").click();
  await wait(20);
  assert.equal(find("h2").textContent, "任务详情");
  find(".modal header button").click();
  await wait(20);
  find(".account").click();
  await wait(20);
  assert.equal(find("h2").textContent, "CalDAV 同步");
});

test("cached account opens without authentication and queues offline edits", async () => {
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );

  let stored = JSON.stringify({
    local: sample(),
    cache: sample(),
    account: { url: "https://dav.example/", user: "alice" },
    revision: 2,
  });
  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: { getItem: () => stored, setItem: (_, v) => (stored = v) },
  });
  const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
  await import("./dist/assets/" + js + "?reload");
  await wait(80);
  const find = (s) => document.querySelector(s);
  assert.match(find(".syncInfo").textContent, /输入密码/);
  find(".row .check").click();
  await wait(30);
  assert.equal(JSON.parse(stored).cache.pending.length, 1);
  assert.equal(JSON.parse(stored).local.tasks[0].done, false);
  find(".syncInfo").click();
  await wait(20);
  assert.ok(find("input[type=password]"));
  assert.doesNotMatch(stored, /password|Authorization/);
});

test("manage lists from sidebar, open family move and confirm local deletion", async () => {
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  let stored = JSON.stringify({ revision: 1, local: sample() });
  Object.assign(globalThis, {
    window,
    document: window.document,
    localStorage: { getItem: () => stored, setItem: (_, v) => (stored = v) },
  });
  const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
  await import("./dist/assets/" + js + "?lists");
  await wait(75);
  const find = (s) => document.querySelector(s);
  const click = async (el) => {
    assert.ok(el);
    el.click();
    await wait(25);
  };
  await click(find(".sub").previousElementSibling);
  await click(
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "移动到其他清单",
    ),
  );
  assert.match(find(".modal p").textContent, /3 个子任务/);
  await click(find(".modal header button"));
  await click(find(".manage"));
  assert.equal(find("h2").textContent, "管理清单");
  await click(find(".modal footer .red"));
  assert.match(find(".modal p").textContent, /工作/);
  assert.equal(JSON.parse(stored).local.lists.length, 4);
  await click(find(".modal .danger"));
  const data = JSON.parse(stored).local;
  assert.equal(data.lists.length, 3);
  assert.ok(!data.tasks.some((t) => t.list === "0"));
  assert.equal(document.querySelectorAll(".manage").length, 3);
});
