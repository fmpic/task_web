import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { parseHTML } from "linkedom";
import { seasonFor, themeKey } from "./seasons.js";

test("all local months, including leap day and New Year", () => {
  const expected = [
    "winter",
    "winter",
    "spring",
    "spring",
    "spring",
    "summer",
    "summer",
    "summer",
    "autumn",
    "autumn",
    "autumn",
    "winter",
  ];
  expected.forEach((season, i) => {
    const month = String(i + 1).padStart(2, "0");
    for (const day of ["01", "28"])
      assert.equal(seasonFor("2028-" + month + "-" + day), season);
  });
  assert.equal(seasonFor("2028-02-29"), "winter");
  assert.equal(seasonFor("2027-12-31"), "winter");
});
test("all landscapes are embedded in the offline build", () => {
  const css = readdirSync("./dist/assets").find((f) => f.endsWith(".css"));
  for (const file of ["dist/Tasks.html", "dist/assets/" + css]) {
    const output = readFileSync(file, "utf8");
    const cssText = file.endsWith(".html")
      ? output.match(/<style>(.*?)<\/style>/s)[1]
      : output;
    assert.equal(cssText.match(/data:image\/svg\+xml/g)?.length, 4);
  }
});
test("both HTML builds have an embedded favicon before JS starts", () => {
  for (const file of ["dist/index.html", "dist/Tasks.html"]) {
    const { document } = parseHTML(readFileSync(file, "utf8"));
    assert.match(
      document.querySelector('link[rel="icon"]').href,
      /^data:image\/svg\+xml,/,
    );
  }
});
test("automatic changes follow local date, manual choice persists across reload", async (t) => {
  const RealDate = Date;
  let clock = "2028-02-29T23:59:00";
  const interval = globalThis.setInterval;
  t.after(() => {
    globalThis.Date = RealDate;
    globalThis.setInterval = interval;
  });
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [clock]));
    }
  };
  globalThis.setInterval = (...args) => interval(...args).unref();
  const storage = new Map();
  const js = readdirSync("./dist/assets").find((f) => f.endsWith(".js"));
  async function open(key) {
    const { window } = parseHTML(readFileSync("dist/index.html", "utf8"));
    Object.assign(globalThis, {
      window,
      document: window.document,
      innerWidth: 1280,
      getComputedStyle: (app) => ({
        getPropertyValue(name) {
          const css = readFileSync("seasons.css", "utf8");
          const block = css
            .split('[data-season="' + app.getAttribute("data-season") + '"]')[1]
            .split("}")[0];
          return block.split(name + ":")[1].split(";")[0];
        },
      }),
      localStorage: {
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => storage.set(k, v),
      },
    });
    await import("./dist/assets/" + js + "?" + key);
    await wait(80);
  }
  const current = () =>
    document.querySelector(".app").getAttribute("data-season");
  async function click(selector) {
    document.querySelector(selector).click();
    await wait(25);
  }
  const icon = () =>
    decodeURIComponent(document.querySelector('link[rel="icon"]').href);
  await open("first");
  assert.equal(current(), "winter");
  assert.match(icon(), /#507fc9/);
  clock = "2028-03-01T00:01:00";
  window.dispatchEvent(new window.Event("pageshow"));
  await wait(25);
  assert.equal(current(), "spring");
  assert.match(icon(), /#d75c83/);
  await click(".season-trigger");
  assert.equal(document.querySelectorAll(".season-card").length, 4);
  await click('.season-card[data-season="autumn"]');
  assert.equal(current(), "autumn");
  assert.match(icon(), /#ed632f/);
  assert.equal(storage.get(themeKey), "autumn");
  clock = "2028-07-10T09:30:00";
  await open("second");
  assert.equal(current(), "autumn");
  assert.match(icon(), /#ed632f/);
  await click(".season-trigger");
  await click(".theme-auto");
  assert.equal(current(), "summer");
  assert.match(icon(), /#069990/);
  assert.equal(storage.get(themeKey), "auto");
});
