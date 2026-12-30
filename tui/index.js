import { stdin, stdout } from "node:process";
import { colors, today, toggle, repeats } from "../tasks.js";
import { seasons, seasonFor } from "../seasons.js";
import { count } from "../sync.js";
import { family } from "../lists.js";
import { Workspace, fresh } from "./store.js";
import {
  rows,
  views,
  match,
  sorts,
  tags,
  key,
  priorities,
  level,
  datePatch,
  describe,
} from "./views.js";
import {
  terminal,
  ui,
  ask,
  menu,
  back,
  close,
  confirm,
  choose,
  detail,
} from "./terminal.js";

if (!stdin.isTTY || !stdout.isTTY) {
  console.error("请在交互式终端中运行 npm run tui");
  process.exit(1);
}
const ws = new Workspace();
const nav = {
  view: 0,
  query: "",
  sort: 0,
  filter: null,
  collapsed: new Set(),
  expanded: new Set(),
};
const list = (id) => ws.data.lists.find((l) => l.id === id);
const name = (v) => views[v] || list(v)?.name || v;
const palette = { spring: "95", summer: "96", autumn: "93", winter: "94" };
function color(hex) {
  return /^#[0-9a-f]{6}$/i.test(hex)
    ? "38;2;" +
        hex
          .slice(1)
          .match(/../g)
          .map((x) => parseInt(x, 16))
          .join(";")
    : "0";
}
function flip(set, value) {
  if (set.has(value)) set.delete(value);
  else set.add(value);
}
let retry = 0,
  lastStatus = "";
function finish(message = "已保存") {
  close();
  ui.message = message;
  retry = Date.now() + 500;
}
function go(view) {
  close();
  Object.assign(nav, { view, query: "", filter: null });
  nav.collapsed.clear();
  ui.index = 0;
  if (rows(ws.data, nav)[1]?.t) ui.index = 1;
}
function navigation() {
  const options = [
    ...views.keys(),
    ...ws.data.lists.map((l) => l.id),
    ...tags(ws.data).map((t) => "#" + t),
  ];
  menu("导航", () =>
    options.map((v) => [
      `${name(v)}  ${ws.data.tasks.filter((t) => match(t, v)).length}`,
      () => go(v),
      color(list(v)?.color),
    ]),
  );
}
function screen() {
  const day = today(),
    theme = ws.state.theme || "auto",
    season = theme === "auto" ? seasonFor(day) : theme;
  const ids = new Set(ws.data.tasks.map(key));
  const daily = ws.data.tasks.filter(
    (t) =>
      t.due === day &&
      (!t.parent || !ids.has(key({ list: t.list, id: t.parent }))),
  );
  const status = ws.account
    ? `${ws.account.user} ${ws.api ? "已登录" : "离线缓存"} · 待同步 ${count(ws.data)}${ws.conflict ? " · 冲突！按 u" : ""}`
    : "本地";
  const visible = rows(ws.data, nav, day);
  const items = visible.map(({ t, group, total, depth, subs, list: l }) => {
    if (!t)
      return [
        `${nav.collapsed.has(group) ? "▸" : "▾"} ${group}  ${total}`,
        null,
        "1;" + palette[season],
      ];
    const sub = subs.length
      ? ` ${nav.expanded.has(key(t)) ? "▾" : "▸"}${subs.filter((x) => x.done).length}/${subs.length}`
      : "";
    const flag = { 0: " ", 1: "高", 5: "中", 9: "低" }[level(t.priority)];
    const label = `${"  ".repeat(depth)}[${t.done ? "x" : " "}] ${flag} ${t.title || "(无标题)"}${sub}  ${t.due || ""} ${t.dueTime || ""} ${t.repeat ? "↻" : ""} ${t.tags.map((x) => "#" + x).join(" ")}  ${l?.name || ""}`;
    return [
      label,
      null,
      t.done ? "2" : t.due && t.due < day ? "31" : color(l?.color),
    ];
  });
  if (!items.length)
    items.push([
      ws.data.lists.length
        ? "暂无匹配任务，按 n 添加"
        : "按 L 创建清单，或按 u 连接 Radicale",
    ]);
  const t = visible[Math.min(ui.index, visible.length - 1)]?.t;
  return {
    header: ` TASKS / ${status}   ${seasons[season].name}   ${lastStatus}`,
    accent: palette[season],
    subtitle: ` ${nav.query ? "搜索：" + nav.query : name(nav.view)} · ${sorts[nav.sort]} · ${priorities[nav.filter] || "全部优先级"}  ${day} 今日 ${daily.filter((t) => t.done).length}/${daily.length}`,
    items,
    info: t
      ? " " + (t.readonly ? "只读 · " : "") + describe(t)
      : " Enter 折叠/展开分组",
    hint: " n 快速添加  a 新建  Enter 详情  空格 完成  / 搜索  s 排序  f 筛选",
  };
}
function save(t, children = []) {
  ws.save(t, false, children);
  if (children.length) nav.expanded.add(key(t));
  if (t.parent) nav.expanded.add(key({ ...t, id: t.parent }));
  finish();
  const i = rows(ws.data, nav).findIndex((r) => r.t && key(r.t) === key(t));
  if (i >= 0) ui.index = i;
}
function draft(parent) {
  const t = fresh(parent?.list || list(nav.view)?.id || ws.data.lists[0]?.id);
  if (!t.list) throw Error("请先按 L 新建清单");
  if (parent)
    return {
      ...t,
      parent: parent.id,
      due: parent.due,
      dueTime: parent.dueTime,
    };
  if ([1, 2].includes(nav.view)) t.due = today();
  if (nav.view === 3) t.priority = 1;
  if (String(nav.view).startsWith("#")) t.tags = [nav.view.slice(1)];
  return t;
}
function setDate(t, field, done) {
  ask(
    "YYYY-MM-DD [HH:MM]，空为清除：",
    [t[field], t[field + "Time"]].filter(Boolean).join(" "),
    (value) => done({ ...t, ...datePatch(field, value) }),
  );
}
function remove(t) {
  confirm(`删除「${t.title}」？`, () => {
    ws.save(t, true);
    finish("已删除");
  });
}
function move(t) {
  const group = family(ws.data.tasks, t);
  choose(
    `移动「${group[0].title}」及整组 ${group.length} 项`,
    ws.data.lists
      .filter((l) => l.id !== t.list && !l.missing)
      .map((l) => [l.id, l.name]),
    (id) =>
      confirm(`移动整组到 ${name(id)}？`, async () => {
        await ws.move(t, id);
        go(id);
      }),
  );
}
function editor(original, existing = false) {
  const t = structuredClone(original),
    children = [];
  const patch = (fields) => Object.assign(t, fields);
  const date = (field) => [
    `${field === "due" ? "截止" : "开始"}：${t[field] || "无"} ${t[field + "Time"] || ""}`,
    () => setDate(t, field, patch),
  ];
  const tagMenu = () =>
    menu("标签 · Enter 切换，Esc 返回", () => [
      [
        "输入标签（逗号分隔）",
        () =>
          ask("标签：", t.tags.join(", "), (s) => {
            t.tags = [
              ...new Set(
                s
                  .split(/[,，]/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ];
            back();
          }),
      ],
      ...[...new Set([...tags(ws.data), ...t.tags])].map((tag) => [
        `${t.tags.includes(tag) ? "✓" : " "} ${tag}`,
        () => {
          const set = new Set(t.tags);
          flip(set, tag);
          t.tags = [...set];
        },
      ]),
    ]);
  if (t.readonly) return detail("只读 · " + name(t.list), describe(t));
  menu(existing ? "任务详情" : "新建任务", () => [
    [
      "标题：" + t.title,
      () => ask("标题：", t.title, (title) => patch({ title })),
    ],
    [
      "备注：" + t.notes,
      () =>
        ask("备注（\\n 换行）：", t.notes.replaceAll("\n", "\\n"), (s) =>
          patch({ notes: s.replaceAll("\\n", "\n") }),
        ),
    ],
    [
      "清单：" + name(t.list) + (existing ? "（移动整组）" : ""),
      () => {
        if (existing) {
          if (JSON.stringify(t) !== JSON.stringify(original) || children.length)
            throw Error("请先保存更改");
          return move(t);
        }
        choose(
          "选择清单",
          ws.data.lists.map((l) => [l.id, l.name]),
          (id) => {
            if (id !== t.list) patch({ list: id, parent: "" });
          },
        );
      },
    ],
    [
      priorities[level(t.priority)],
      () =>
        choose("优先级", Object.entries(priorities), (v) =>
          patch({ priority: Number(v) }),
        ),
    ],
    date("start"),
    date("due"),
    [
      repeats[t.repeat] || "不重复",
      () =>
        choose("重复", [["", "不重复"], ...Object.entries(repeats)], (repeat) =>
          patch({
            repeat,
            due:
              t.due || (repeat ? (t.start > today() ? t.start : today()) : ""),
          }),
        ),
    ],
    ["标签：" + t.tags.join(", "), tagMenu],
    ...(!existing
      ? [
          [
            "父任务：" +
              (ws.data.tasks.find((x) => x.list === t.list && x.id === t.parent)
                ?.title || "无"),
            () =>
              choose(
                "选择父任务",
                [
                  ["", "无"],
                  ...ws.data.tasks
                    .filter(
                      (x) =>
                        x.list === t.list && (!x.done || x.id === t.parent),
                    )
                    .map((x) => [x.id, x.title]),
                ],
                (parent) => patch({ parent }),
              ),
          ],
        ]
      : []),
    [
      "＋ 添加子任务",
      () =>
        ask("子任务：", "", (s) => {
          if (s) children.push(s);
        }),
    ],
    ...children.map((s, i) => [
      "  ↳ " + s,
      () =>
        ask("子任务（清空移除）：", s, (value) => {
          if (value) children[i] = value;
          else children.splice(i, 1);
        }),
    ]),
    ["保存", () => save(t, children), "32"],
    ["查看完整内容", () => detail("任务内容", describe(t))],
    ...(existing ? [["删除任务", () => remove(original), "31"]] : []),
  ]);
}
function listEditor(l) {
  let title = l?.name || "",
    hex = l?.color || colors[0];
  menu(l ? "管理清单" : "新建清单", () => [
    [
      "名称：" + title,
      () =>
        ask("清单名称：", title, (s) => {
          title = s;
        }),
    ],
    [
      "颜色：" + hex,
      () =>
        menu("清单颜色", () =>
          colors.map((c) => [
            "● " + c,
            () => {
              hex = c;
              back();
            },
            color(c),
          ]),
        ),
      color(hex),
    ],
    [
      "保存",
      () => {
        const id = ws.list(l, title, hex);
        finish();
        go(id);
      },
      "32",
    ],
    ...(l?.original
      ? [
          [
            "撤销待同步的清单修改",
            () => {
              ws.list(l, l.original.name, l.original.color);
              finish();
            },
          ],
        ]
      : []),
    ...(l
      ? [
          [
            "删除清单和其中所有任务",
            () =>
              confirm(
                `删除${ws.account && !l.pending ? "服务器日历" : "清单"}和 ${ws.data.tasks.filter((t) => t.list === l.id).length} 项任务？`,
                async () => {
                  await ws.removeList(l);
                  go(0);
                },
              ),
            "31",
          ],
        ]
      : []),
  ]);
  if (!l)
    ask("清单名称：", "", (s) => {
      title = s;
      ui.stack.at(-1).index = 2;
    });
}
function lists() {
  menu("管理清单", () => [
    ["＋ 新建清单", () => listEditor()],
    ...ws.data.lists.map((l) => [
      `${l.name}${l.pending || l.original ? " · 待同步" : ""}`,
      () => listEditor(l),
      color(l.color),
    ]),
  ]);
}
function conflict() {
  const c = ws.conflict;
  if (!c) return;
  const local = c.remove ? "已删除" : describe(c.task),
    server = c.server ? describe(c.server) : "已删除";
  menu("同步冲突 · " + c.task.title, () => [
    ["本地：" + local, () => detail("本地", local)],
    ["远端：" + server, () => detail("远端", server)],
    ...[false, true].map((useLocal) => [
      useLocal ? "保留本地" : "使用远端",
      () =>
        confirm(useLocal ? "用本地改动覆盖远端？" : "放弃本地改动？", () => {
          ws.resolve(useLocal);
          finish("已处理冲突");
        }),
    ]),
  ]);
}
async function refresh() {
  if (ws.conflict) return conflict();
  if (!ws.api) return account();
  lastStatus = "同步中";
  await ws.refresh();
  lastStatus = ws.conflict ? "等待处理冲突" : "同步成功";
  retry = Date.now() + 60000;
  if (
    typeof nav.view === "string" &&
    !nav.view.startsWith("#") &&
    !list(nav.view)
  )
    go(0);
}
function account() {
  let url = ws.account?.url || "",
    user = ws.account?.user || "",
    remember = false;
  menu("账号 · " + (ws.account?.user || "本地"), () => [
    ...(ws.conflict
      ? [["处理冲突：" + ws.conflict.task.title, conflict, "33"]]
      : []),
    ...(ws.api
      ? [
          [ws.account.url, () => detail("服务地址", ws.account.url)],
          [
            "立即同步",
            () => {
              close();
              return refresh();
            },
          ],
          [
            ws.account.login
              ? "退出并忘记登录（保留缓存）"
              : "退出登录（保留缓存）",
            async () => {
              await ws.logout();
              lastStatus = "";
              close();
            },
          ],
        ]
      : [
          [
            "地址：" + url,
            () => {
              if (!ws.account)
                ask("CalDAV 地址：", url, (s) => {
                  url = s;
                });
            },
          ],
          [
            "用户名：" + user,
            () => {
              if (!ws.account)
                ask("用户名：", user, (s) => {
                  user = s;
                });
            },
          ],
          [
            "系统密钥环记住登录：" + (remember ? "是" : "否"),
            () => {
              remember = !remember;
            },
          ],
          [
            "输入密码并登录",
            () =>
              ask(
                "密码：",
                "",
                async (password) => {
                  await ws.login({ url, user, password }, remember);
                  lastStatus = "";
                  go(0);
                },
                true,
              ),
          ],
        ]),
    ...(ws.account
      ? [
          [
            "清除账号缓存并返回本地",
            () =>
              confirm(
                `放弃 ${count(ws.data)} 项待同步改动并断开？服务器不变`,
                async () => {
                  await ws.logout(true);
                  lastStatus = "";
                  go(0);
                },
              ),
            "31",
          ],
        ]
      : []),
  ]);
}
const help = `1–5 全部 / 今天 / 未来 7 天 / 重要 / 已完成
v 导航到视图、清单、标签；Tab 或左右键切换清单
j/k 上下移动，Home/End 首尾，PgUp/PgDn 翻页
/ 全局搜索；Esc 清除；s 分组排序；f 优先级筛选
n 快速添加（输入时 Tab 设置属性）；a 完整新建
Enter 详情或折叠分组；g 折叠当前组；x 展开子任务
空格 完成；p 优先级；t 截止；e 改名；d 删除
c 添加子任务；m 移动整组；i 阅读完整内容
L 新建清单；l 管理清单；T 四季主题
u 账号和冲突；r 同步；R 重新载入本机缓存
输入：左右键编辑，Ctrl+U 清空，Enter 提交，Esc 取消
菜单：上下移动，Enter 选择，Esc 返回；q 退出主界面`;
function handle(text, k) {
  const row = rows(ws.data, nav)[ui.index],
    t = row?.t;
  if (text === "q") process.exit();
  if (text === "?") return detail("快捷键", help);
  if (/^[1-5]$/.test(text)) return go(Number(text) - 1);
  if (text === "v") return navigation();
  if (text === "l") return lists();
  if (text === "L") return listEditor();
  if (text === "u") return account();
  if (text === "r") return ws.account ? refresh() : ws.reload();
  if (text === "R") {
    ws.reload();
    go(0);
    if (!ws.api) return ws.restore();
    return;
  }
  if (text === "T")
    return choose(
      "四季主题",
      [
        ["auto", "跟随季节"],
        ...Object.entries(seasons).map(([k, s]) => [k, s.name]),
      ],
      (theme) => ws.store({ theme }),
    );
  if (text === "s")
    return choose(
      "分组排序",
      sorts.map((s, i) => [i, s]),
      (sort) => {
        nav.sort = sort;
        nav.collapsed.clear();
        ui.index = 0;
      },
    );
  if (text === "f")
    return choose(
      "筛选",
      [
        [null, "全部优先级"],
        ...Object.entries(priorities).map(([i, s]) => [Number(i), s]),
      ],
      (v) => {
        nav.filter = v;
        ui.index = 0;
      },
    );
  if (text === "/")
    return ask("全局搜索：", nav.query, (s) => {
      nav.query = s;
      ui.index = 0;
      nav.collapsed.clear();
    });
  if (k.name === "escape") return go(nav.view);
  if (["left", "right", "tab"].includes(k.name) && ws.data.lists.length) {
    const ls = ws.data.lists,
      i = ls.indexOf(list(nav.view)),
      prev = k.name === "left" || k.shift;
    return go(
      ls[
        i < 0
          ? prev
            ? ls.length - 1
            : 0
          : (i + ls.length + (prev ? -1 : 1)) % ls.length
      ].id,
    );
  }
  if (text === "a") return editor(draft());
  if (text === "n") {
    const task = draft();
    ask("新任务（Tab 属性）：", "", (title) => {
      if (title) save({ ...task, title });
    });
    ui.input.tab = (title) => editor({ ...task, title });
    return;
  }
  if (row && (text === "g" || (!t && (k.name === "return" || text === " ")))) {
    const group = row.group;
    flip(nav.collapsed, group);
    ui.index = rows(ws.data, nav).findIndex((r) => r.group === group);
    return;
  }
  if (!t) return;
  if (k.name === "return") return editor(t, true);
  if (text === "i") return detail(name(t.list), describe(t));
  if (text === "x") return flip(nav.expanded, key(t));
  if (text === "m") return move(t);
  if (text === "c") return editor(draft(t));
  if (text === " ") return save(toggle(t));
  if (text === "p")
    return save({
      ...t,
      priority: { 0: 1, 1: 5, 5: 9, 9: 0 }[level(t.priority)],
    });
  if (text === "e")
    return ask("标题：", t.title, (title) => save({ ...t, title }));
  if (text === "t") return setDate(t, "due", save);
  if (text === "d") return remove(t);
}
const { run, draw } = terminal(screen, handle, async (error) => {
  if (lastStatus === "同步中") lastStatus = "同步失败";
  retry = Date.now() + 60000;
  if (error.status === 401 && ws.api) await ws.logout();
});
go(0);
await run(async () => {
  const {
    TASKS_URL: url,
    TASKS_USER: user,
    TASKS_PASSWORD: password,
  } = process.env;
  delete process.env.TASKS_PASSWORD;
  if (url || user || password) {
    const cached = !!ws.account;
    await ws.restore({ url, user, password });
    if (!cached) retry = Date.now() + 60000;
    go(0);
  } else await ws.restore();
});
setInterval(() => {
  if (ui.busy || ui.input || ui.stack.length) return;
  if (ws.api && !ws.conflict && Date.now() >= retry) run(refresh);
}, 500);
setInterval(draw, 30000);
