import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const html = readFileSync("dist/index.html", "utf8");
const files = [
  "./index.html",
  ...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g),
].map((x) => (typeof x === "string" ? x : x[1]));
const asset = (ext) =>
  readFileSync("dist/" + files.find((x) => x.endsWith(ext)), "utf8");
const js = asset(".js");
writeFileSync(
  "dist/Tasks.html",
  html
    .replace(/<script .*?<\/script>/, "")
    .replace(
      /<link rel="stylesheet".*?>/,
      () => "<style>" + asset(".css") + "</style>",
    )
    .replace(
      "</body>",
      () => '<script type="module">' + js + "</script></body>",
    ),
);
const id = createHash("sha256").update(html).digest("hex").slice(0, 16);
writeFileSync(
  "dist/sw.js",
  "const BUILD_ID=" +
    JSON.stringify(id) +
    ",FILES=" +
    JSON.stringify(files) +
    ";\n" +
    readFileSync("sw.js", "utf8"),
);
