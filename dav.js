import { colors, repeats } from "./tasks.js";
const esc = (s) =>
  s.replace(/[\\,;\n]/g, (c) => (c === "\n" ? "\\n" : "\\" + c));
const unesc = (s) =>
  s.replace(/\\([\\,;nN])/g, (_, c) => (/[nN]/.test(c) ? "\n" : c));
const key = (line) => line.split(/[:;]/, 1)[0].toUpperCase();
function split(raw) {
  const lines = raw
    .replace(/\r?\n[ \t]/g, "")
    .trim()
    .split(/\r?\n/);
  const i = lines.findIndex((x) => /^BEGIN:VTODO$/i.test(x));
  const j = lines.findIndex((x) => /^END:VTODO$/i.test(x));
  if (i < 0 || j < i) throw Error("无法识别服务器返回的 VTODO");
  const fields = [],
    nested = [];
  let depth = 0;
  for (const line of lines.slice(i + 1, j)) {
    if (key(line) === "BEGIN") depth++;
    (depth ? nested : fields).push(line);
    if (key(line) === "END") depth--;
  }
  return {
    before: lines.slice(0, i + 1),
    fields,
    nested,
    after: lines.slice(j),
  };
}
export function parse(raw) {
  const { fields, after } = split(raw);
  const get = (k) => {
    const l = fields.find((x) => key(x) === k);
    return l ? l.slice(l.indexOf(":") + 1) : "";
  };
  const rule = get("RRULE")
    .toUpperCase()
    .replace(/;INTERVAL=1$/, "");
  const repeat = Object.keys(repeats).find((x) => rule === "FREQ=" + x) || "";
  const date = get("DUE");
  const start = get("DTSTART");
  const dayOf = (value) =>
    value.slice(0, 8).replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
  const timeOf = (value) =>
    value.includes("T") ? value.slice(9, 11) + ":" + value.slice(11, 13) : "";
  const due = dayOf(date);
  const automaticStart = repeat && date === start;
  const parent = fields.find((x) =>
    /^RELATED-TO(?:;RELTYPE=PARENT)?:/i.test(x),
  );
  const readonly = !!(
    after.some((x) => /^BEGIN:VTODO$/i.test(x)) ||
    get("RECURRENCE-ID") ||
    get("RDATE") ||
    get("EXDATE") ||
    get("DURATION") ||
    get("STATUS") === "CANCELLED" ||
    (rule &&
      (!repeat ||
        !due ||
        !/^\d{8}(T\d{6})?$/.test(date) ||
        !Number.isFinite(Date.parse(due + "T12:00:00")) ||
        (start && (start.length !== date.length || start > date))))
  );
  return {
    id: unesc(get("UID")),
    title: unesc(get("SUMMARY")),
    notes: unesc(get("DESCRIPTION")),
    parent: parent ? unesc(parent.slice(parent.indexOf(":") + 1)) : "",
    priority: Number(get("PRIORITY")) || 0,
    done:
      get("STATUS") === "COMPLETED" ||
      (!get("STATUS") && get("PERCENT-COMPLETE") === "100"),
    tags: fields
      .filter((x) => key(x) === "CATEGORIES")
      .flatMap((l) =>
        (l.slice(l.indexOf(":") + 1).match(/(?:\\.|[^,\\])+/g) || []).map(
          unesc,
        ),
      ),
    due,
    dueTime: timeOf(date),
    start: automaticStart ? "" : dayOf(start),
    startTime: automaticStart ? "" : timeOf(start),
    repeat,
    readonly,
    raw,
  };
}
function fold(line) {
  let n = 0,
    out = "";
  for (const c of line) {
    const size = new TextEncoder().encode(c).length;
    if (n + size > 75) {
      out += "\r\n ";
      n = 1;
    }
    n += size;
    out += c;
  }
  return out;
}
export function serialize(t) {
  const raw =
    t.raw ||
    "BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Tasks Web//CN\nBEGIN:VTODO\nEND:VTODO\nEND:VCALENDAR";
  const old = parse(raw);
  if (old.readonly) throw Error("复杂日程仅支持查看");
  const { before, fields, nested, after } = split(raw);
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z/, "Z");
  function set(k, v, params = "") {
    for (let i = fields.length - 1; i >= 0; i--)
      if (key(fields[i]) === k) fields.splice(i, 1);
    if (v) fields.push(k + params + ":" + v);
  }
  if (!t.raw) {
    set("UID", esc(t.id));
    set("CREATED", stamp);
    if (t.parent) set("RELATED-TO", esc(t.parent), ";RELTYPE=PARENT");
  }
  set("DTSTAMP", stamp);
  set("LAST-MODIFIED", stamp);
  if (old.title !== t.title) set("SUMMARY", esc(t.title));
  if (old.notes !== t.notes) set("DESCRIPTION", esc(t.notes));
  if (old.priority !== t.priority) set("PRIORITY", t.priority);
  if (JSON.stringify(t.tags) !== JSON.stringify(old.tags))
    set("CATEGORIES", t.tags.map(esc).join(","));
  // Preserve seconds and any original zone parameters on untouched timestamps.
  function setDate(name, day, time, oldDay, oldTime) {
    if (day === oldDay && time === oldTime) return;
    if (!day) return set(name, "");
    const compact = day.replaceAll("-", "");
    if (!time) return set(name, compact, ";VALUE=DATE");
    const line = fields.find((l) => key(l) === name);
    const clock = time.replace(":", "");
    if (line && oldTime) {
      fields[fields.indexOf(line)] = line.replace(
        /:\d{8}T\d{4}(\d{2})(Z?)$/,
        (_, sec, z) =>
          ":" + compact + "T" + clock + (time === oldTime ? sec : "00") + z,
      );
    } else set(name, compact + "T" + clock + "00");
  }
  const dueTime = t.due ? (t.dueTime ?? old.dueTime) : "";
  const start = t.start ?? old.start;
  const startTime = start ? (t.startTime ?? old.startTime) : "";
  const auto = t.repeat && !start;
  const wasAuto =
    old.repeat && !old.start && fields.some((l) => key(l) === "DTSTART");
  if (t.repeat && !t.due) throw Error("重复任务需要截止日期");
  setDate("DUE", t.due, dueTime, old.due, old.dueTime);
  setDate(
    "DTSTART",
    auto ? t.due : start,
    auto ? dueTime : startTime,
    wasAuto ? old.due : old.start,
    wasAuto ? old.dueTime : old.startTime,
  );
  if (t.repeat !== old.repeat) set("RRULE", t.repeat ? "FREQ=" + t.repeat : "");
  if (!t.raw || old.done !== t.done) {
    set("STATUS", t.done ? "COMPLETED" : "NEEDS-ACTION");
    set("PERCENT-COMPLETE", t.done ? "100" : "0");
    set("COMPLETED", t.done ? stamp : "");
  }
  return (
    [...before, ...fields, ...nested, ...after].map(fold).join("\r\n") + "\r\n"
  );
}

const ns =
  'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"';
const nodes = (el, name) =>
  Array.from(el?.querySelectorAll("*") || []).filter(
    (x) => x.localName.split(":").pop() === name,
  );
const one = (el, name) => nodes(el, name)[0];
const value = (el, name) => one(el, name)?.textContent || "";
const xmlText = (name) =>
  name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const propfind =
  "<d:propfind " +
  ns +
  "><d:prop><d:resourcetype/><d:displayname/><d:current-user-principal/><c:calendar-home-set/><c:supported-calendar-component-set/><a:calendar-color/></d:prop></d:propfind>";
const report =
  "<c:calendar-query " +
  ns +
  '><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VTODO"/></c:comp-filter></c:filter></c:calendar-query>';
export function client({ url, user, password }) {
  const root = new URL(url);
  if (
    !/^https?:$/.test(root.protocol) ||
    root.username ||
    root.password ||
    root.search ||
    root.hash
  )
    throw Error("请输入完整的 HTTP 或 HTTPS 服务地址");
  if (!root.pathname.endsWith("/")) root.pathname += "/";
  const auth =
    "Basic " +
    btoa(
      String.fromCharCode(...new TextEncoder().encode(user + ":" + password)),
    );
  function resolve(href, base) {
    const dest = new URL(href, base);
    if (
      !href ||
      dest.origin !== root.origin ||
      dest.username ||
      dest.password ||
      dest.search ||
      dest.hash
    )
      throw Error("拒绝无效或跨域的 CalDAV 地址");
    return dest.href;
  }
  async function send(url, method, body = "", extra = {}) {
    const headers = {
      Authorization: auth,
      "Content-Type":
        method === "PUT"
          ? "text/calendar; charset=utf-8"
          : "application/xml; charset=utf-8",
      ...extra,
    };
    const target = resolve(url, root);
    let r;
    try {
      r = await fetch(target, {
        method,
        headers,
        body: body || undefined,
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw Error(
        "无法直连 Radicale，请检查网络、地址、HTTPS 和跨域设置（CORS）。",
      );
    }
    if (!r.ok) {
      const message = {
        401: "账号或密码错误",
        403: "没有操作权限",
        412: "远端已更改，请处理同步冲突",
      }[r.status];
      throw Object.assign(
        Error(message || "CalDAV 请求失败 (" + r.status + ")"),
        { status: r.status },
      );
    }
    if (r.status !== 207) {
      if (method === "PROPFIND" || method === "REPORT")
        throw Error("未收到 CalDAV 多状态响应，请检查地址");
      return [];
    }
    const doc = new DOMParser().parseFromString(
      await r.text(),
      "application/xml",
    );
    if (!one(doc, "multistatus")) throw Error("无效的 CalDAV 响应");
    if (["MOVE", "DELETE", "PROPPATCH", "MKCALENDAR"].includes(method)) {
      const statuses = nodes(doc, "status");
      if (
        !statuses.length ||
        statuses.some((n) => !/^HTTP\/\S+ 2\d\d\b/.test(n.textContent.trim()))
      )
        throw Error("服务器未完成所有操作，请检查清单权限并同步核对。");
    }
    return nodes(doc, "response");
  }
  let home;
  async function inspect(list, depth) {
    const rows = await send(
      list.id,
      "PROPFIND",
      propfind.replace("<d:prop>", "<d:prop><d:getetag/>"),
      { Depth: depth },
    );
    const self = rows.find(
      (row) => resolve(value(row, "href"), list.id) === list.id,
    );
    if (
      !self ||
      !one(one(self, "resourcetype"), "calendar") ||
      new URL(list.id).pathname === "/" ||
      list.id === home
    )
      throw Error("无法确认日历地址，已取消操作。");
    const name = value(self, "displayname");
    const color = value(self, "calendar-color").slice(0, 7);
    if (
      (name && name !== list.name) ||
      (color && color.toLowerCase() !== list.color.toLowerCase())
    )
      throw Error("远端清单已改变，请同步核对。");
    return {
      etag: value(self, "getetag"),
      members: rows.filter((r) => r !== self),
    };
  }
  async function read() {
    const probe = async (path) =>
      (await send(path, "PROPFIND", propfind, { Depth: "0" }))[0];
    let p = await probe(root.href);
    if (!p) throw Error("请检查 Radicale 服务地址");
    const direct = one(one(p, "resourcetype"), "calendar");
    const principal = value(one(p, "current-user-principal"), "href");
    if (!direct && !value(one(p, "calendar-home-set"), "href") && principal)
      p = await probe(resolve(principal, root));
    home = direct
      ? null
      : resolve(
          value(one(p, "calendar-home-set"), "href") || principal || root.href,
          root,
        );
    const rows = direct
      ? [p]
      : await send(home, "PROPFIND", propfind, { Depth: "1" });
    const lists = [],
      tasks = [];
    for (const row of rows) {
      const comps = nodes(row, "comp");
      if (
        !one(one(row, "resourcetype"), "calendar") ||
        (comps.length && !comps.some((c) => c.getAttribute("name") === "VTODO"))
      )
        continue;
      const id = resolve(value(row, "href"), home || root);
      const color = value(row, "calendar-color").slice(0, 7);
      const name =
        value(row, "displayname") ||
        decodeURIComponent(id.split("/").filter(Boolean).pop());
      lists.push({
        id,
        name,
        color: /^#[0-9a-f]{6}$/i.test(color)
          ? color
          : colors[lists.length % colors.length],
      });
      for (const item of await send(id, "REPORT", report, { Depth: "1" })) {
        const raw = value(item, "calendar-data");
        if (!raw) throw Error("无法读取任务内容");
        const t = parse(raw),
          etag = value(item, "getetag");
        if (!t.id) throw Error("任务缺少 UID");
        tasks.push({
          ...t,
          list: id,
          href: resolve(value(item, "href"), id),
          etag,
          readonly: t.readonly || !etag,
        });
      }
    }
    return { lists, tasks, direct: !!direct, home };
  }
  return {
    read,
    async move(source, destination, etag) {
      const href = resolve(destination, root);
      await send(source, "MOVE", "", {
        Destination: href,
        Overwrite: "F",
        "If-Match": etag,
      });
      return href;
    },
    async modify(list, desired) {
      const { etag } = await inspect(list, "0");
      const props =
        (list.name === desired.name
          ? ""
          : "<d:displayname>" + xmlText(desired.name) + "</d:displayname>") +
        (list.color === desired.color
          ? ""
          : "<a:calendar-color>" + desired.color + "FF</a:calendar-color>");
      if (props)
        await send(
          list.id,
          "PROPPATCH",
          "<d:propertyupdate " +
            ns +
            "><d:set><d:prop>" +
            props +
            "</d:prop></d:set></d:propertyupdate>",
          etag ? { "If-Match": etag } : {},
        );
    },
    async deleteList(list, tasks) {
      const { etag, members } = await inspect(list, "1");
      if (!etag || etag.startsWith("W/"))
        throw Error("无法获得清单的强 ETag，已取消删除。");
      const known = new Map(
        tasks.filter((t) => t.list === list.id).map((t) => [t.href, t]),
      );
      for (const row of members) {
        const href = resolve(value(row, "href"), list.id);
        const task = known.get(href);
        if (
          !task ||
          !task.raw ||
          /^BEGIN:(VEVENT|VJOURNAL|VFREEBUSY)/im.test(task.raw) ||
          !task.etag ||
          task.etag !== value(row, "getetag")
        )
          throw Error(
            "清单含未显示的日程或远端变动，已取消删除。请同步并检查日历。",
          );
        known.delete(href);
      }
      if (known.size) throw Error("清单内容已变化，请同步后重试。");
      await send(list.id, "DELETE", "", { "If-Match": etag });
    },
    async write(t, remove = false) {
      if (t.readonly || (!t.href && remove)) throw Error("任务只读");
      await send(
        t.href || resolve(encodeURIComponent(t.id) + ".ics", t.list),
        remove ? "DELETE" : "PUT",
        remove ? "" : serialize(t),
        t.href ? { "If-Match": t.etag } : { "If-None-Match": "*" },
      );
    },
    async create({ name, color, id }) {
      if (!home) throw Error("请使用用户目录地址连接");
      const safe = xmlText(name);
      await send(
        id || resolve(crypto.randomUUID() + "/", home),
        "MKCALENDAR",
        "<c:mkcalendar " +
          ns +
          "><d:set><d:prop><d:displayname>" +
          safe +
          "</d:displayname><a:calendar-color>" +
          color +
          'FF</a:calendar-color><c:supported-calendar-component-set><c:comp name="VTODO"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>',
      );
    },
  };
}
