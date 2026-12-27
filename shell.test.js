import { test } from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync, existsSync } from "node:fs";
test("offline shell works under a subpath and ignores DAV traffic", async () => {
  const scope = "https://tasks.example/app/";
  const listeners = {};
  const cache = new Map();
  const caches = {
    open: async () => ({
      addAll: async (files) => {
        for (const file of files) {
          const path = "dist/" + file.slice(scope.length);
          assert.ok(existsSync(path));
          cache.set(file, path);
        }
      },
      match: async (target) => cache.get(target),
    }),
  };
  runInNewContext(readFileSync("dist/sw.js", "utf8"), {
    URL,
    caches,
    self: {
      registration: { scope },
      addEventListener: (type, cb) => (listeners[type] = cb),
    },
  });
  let installed;
  listeners.install({ waitUntil: (p) => (installed = p) });
  await installed;
  assert.equal(cache.size, 3);
  async function request(url, method = "GET", headers = new Headers()) {
    let response;
    listeners.fetch({
      request: { url, method, headers },
      respondWith: (p) => (response = p),
    });
    return response;
  }
  assert.equal(await request(scope), "dist/index.html");
  assert.equal(await request(scope, "REPORT"), undefined);
  assert.equal(
    await request(scope, "GET", new Headers({ Authorization: "Basic mock" })),
    undefined,
  );
  assert.equal(await request("https://dav.example/"), undefined);
});
