import { test } from "node:test";
import assert from "node:assert/strict";
import { createAccount, restoreClient } from "./login.js";
import { parseHTML } from "linkedom";
import { readdirSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";

const credentials = {
  url: "https://dav.example/me/",
  user: "alice",
  password: "test-密码",
};
const identity = { url: credentials.url, user: credentials.user };
test("session-only login never persists passwords, including without IndexedDB", async () => {
  const account = await createAccount(credentials, false);
  assert.deepEqual(account, identity);
  assert.equal(await restoreClient(account, () => assert.fail()), null);
  await assert.rejects(createAccount(credentials, true), /保存登录/);
});
test("structured-cloned credentials are bound to account and URL", async () => {
  globalThis.indexedDB = {};
  const account = structuredClone(await createAccount(credentials, true));
  assert.equal(account.login.key.extractable, false);
  assert.doesNotMatch(JSON.stringify(account), /password|test-密码/);
  assert.deepEqual(await restoreClient(account, (x) => x), credentials);
  await assert.rejects(
    restoreClient({ ...account, url: "https://elsewhere.example/" }, (x) => x),
  );
  await assert.rejects(restoreClient({ ...account, user: "other" }, (x) => x));
});
// Model the async get/put and structured cloning used by workspace().
function fakeDB(record) {
  const db = {
    transaction() {
      const tx = {
        objectStore: () => ({
          get() {
            const request = {};
            queueMicrotask(() => {
              request.result = structuredClone(record.value);
              request.onsuccess();
              tx.oncomplete();
            });
            return request;
          },
          put(value) {
            record.value = structuredClone(value);
          },
        }),
      };
      return tx;
    },
  };
  return {
    open() {
      const request = { result: db };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}
const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
async function mount(record, name) {
  const { window } = parseHTML(
    '<html><body><div id="root"></div></body></html>',
  );
  Object.assign(globalThis, {
    window,
    document: window.document,
    innerWidth: 1280,
    indexedDB: fakeDB(record),
  });
  await import("./dist/assets/" + js + "?login=" + name);
  await wait(100);
  return (s) => document.querySelector(s);
}
const interval = globalThis.setInterval;
globalThis.setInterval = (...args) => interval(...args).unref();
const timeout = globalThis.setTimeout;
globalThis.setTimeout = (...args) => timeout(...args).unref();
async function fixture() {
  const account = await createAccount(credentials, true);
  const cache = {
    lists: [],
    tasks: [],
    pending: [{ task: { list: "list", id: "1" }, remove: true }],
  };
  return {
    value: { revision: 2, local: { lists: [], tasks: [] }, account, cache },
  };
}
test("reopen restores login and sign-out preserves cached changes", async () => {
  const record = await fixture();
  const find = await mount(record, "restore");
  find(".account").click();
  await wait(30);
  assert.equal(find("input[type=password]"), null);
  const logout = [...document.querySelectorAll("button")].find(
    (x) => x.textContent === "退出并忘记登录",
  );
  logout.click();
  await wait(40);
  assert.deepEqual(record.value.account, identity);
  assert.equal(record.value.cache.pending.length, 1);
  assert.match(find(".syncInfo").textContent, /输入密码/);
});
test("restored login retries network failure but forgets rejected credentials on 401", async () => {
  const record = await fixture();
  let calls = 0;
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, credentials.url);
    assert.equal(
      opts.headers.Authorization,
      "Basic " + Buffer.from("alice:test-密码").toString("base64"),
    );
    calls++;
    if (calls === 1) throw Error("offline");
    return new Response("", { status: 401 });
  };
  const find = await mount(record, "retry");
  await wait(600);
  assert.equal(calls, 1);
  assert.ok(record.value.account.login);
  find('button[title="立即同步"]').click();
  await wait(60);
  assert.equal(calls, 2);
  assert.deepEqual(record.value.account, identity);
  assert.equal(record.value.cache.pending.length, 1);
  assert.match(find(".syncInfo").textContent, /输入密码/);
});
