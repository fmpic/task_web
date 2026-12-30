import { randomUUID } from "node:crypto";
import { editors } from "../tui/editors.js";
import { fresh } from "../tui/store.js";
import {
  rows,
  datePatch,
  views,
  priorities,
  level,
  sorts,
  tags,
  describe,
  key,
  match,
} from "../tui/views.js";
import { toggle, today, iso } from "../tasks.js";
import { seasons, seasonFor } from "../seasons.js";
import { count } from "../sync.js";
import {
  settings,
  configure,
  customize,
  taskId,
  reminderAction,
} from "./reminders.js";

export function authorized(update, owner) {
  const q = update.callback_query,
    m = q?.message || update.message;
  return (
    !!m &&
    m.chat?.type === "private" &&
    String(m.chat.id) === owner &&
    String((q || m).from?.id) === owner &&
    !m.forward_origin &&
    !m.via_bot
  );
}
function flip(set, item) {
  if (set.has(item)) set.delete(item);
  else set.add(item);
}
const help = `Tasks · 私人任务助手
/start 主页  /tasks 全部待办  /today 今天
/week 未来 7 天  /important 重要  /completed 已完成
/add 名称 快速添加  /new 完整新建  /search 关键词
/lists 清单管理  /reminders 提醒设置
/remind YYYY-MM-DD HH:MM 任务名称
/account 账号和冲突  /sync 同步  /cancel 取消输入
点击任务查看详情、编辑、设置单独提醒或完成。不要在聊天中发送密码。`;
export function bot(ws, send, credentials) {
  const ui = { stack: [] };
  let prompt,
    buttons = new Map(),
    snapshot,
    notice = "",
    status = "";
  const nav = {
    view: 0,
    sort: 0,
    query: "",
    filter: null,
    collapsed: new Set(),
    expanded: new Set(),
  };
  const list = (id) => ws.data.lists.find((l) => l.id === id);
  const name = (v) => views[v] || list(v)?.name || v;
  const menu = (title, items, body = "") =>
    ui.stack.push({ title, items, body, page: 0 });
  const back = () => ui.stack.pop();
  function close() {
    ui.stack = [];
    prompt = null;
  }
  function ask(label, value, submit) {
    prompt = { label, value, submit };
  }
  function choose(title, values, select) {
    menu(title, () =>
      values.map(([id, label]) => [
        label,
        () => {
          back();
          return select(id);
        },
      ]),
    );
  }
  function confirm(label, action) {
    menu(
      "⚠️ 请确认",
      () => [
        ["取消", back],
        [
          "确认操作",
          () => {
            back();
            return action();
          },
        ],
      ],
      label,
    );
  }
  function detail(title, text) {
    menu(title, () => [], text);
  }
  function finish(message = "已保存") {
    close();
    notice = message;
    show();
  }
  function go(view) {
    close();
    Object.assign(nav, { view, query: "", filter: null });
    nav.collapsed.clear();
    show();
  }
  function save(t, children = []) {
    ws.save(t, false, children);
    if (children.length) nav.expanded.add(key(t));
    if (t.parent) nav.expanded.add(key({ ...t, id: t.parent }));
    finish();
  }
  const { editor, remove, lists, listEditor, conflict, move } = editors({
    ws,
    ui,
    menu,
    ask,
    back,
    choose,
    confirm,
    detail,
    name,
    go,
    finish,
    save,
  });
  function draft(parent) {
    const t = fresh(parent?.list || list(nav.view)?.id || ws.data.lists[0]?.id);
    if (!t.list) throw Error("请先用 /lists 新建清单或用 /account 连接服务器");
    if (parent)
      return {
        ...t,
        parent: parent.id,
        due: parent.due,
        dueTime: parent.dueTime,
      };
    if (nav.view === 1 || nav.view === 2) t.due = today();
    if (nav.view === 3) t.priority = 1;
    if (String(nav.view).startsWith("#")) t.tags = [nav.view.slice(1)];
    return t;
  }
  function add(title) {
    const t = draft();
    if (title) save({ ...t, title });
    else ask("任务名称", "", (s) => save({ ...t, title: s }));
  }
  function search(s) {
    if (!s) return ask("搜索标题、备注和标签", "", search);
    close();
    nav.query = s;
    nav.collapsed.clear();
    show();
  }
  function quickReminder() {
    draft(); // Check for a usable list before asking for input.
    ask("提醒我做什么？", "", (title) => {
      if (!title) throw Error("请输入任务名称");
      const prefs = settings(ws);
      menu(
        "⏰ " + title,
        () => [
          ...[10, 30, 60, 120].map((minutes) => [
            minutes < 60 ? `${minutes} 分钟后` : `${minutes / 60} 小时后`,
            () => {
              const date = new Date(
                Math.ceil(Date.now() / 60000) * 60000 + minutes * 60000,
              );
              const task = {
                ...draft(),
                title,
                due: iso(date),
                dueTime: date.toTimeString().slice(0, 5),
              };
              save(task);
              if (prefs.minutes) customize(ws, task, 0);
              notice = `已创建「${title}」· ${task.due} ${task.dueTime} · ${prefs.enabled ? "到期提醒" : "全局提醒已关闭，请用 /reminders 启用"}`;
            },
          ]),
          [
            "指定日期和时间",
            () =>
              ask("截止时间 YYYY-MM-DD HH:MM（使用全局提前设置）", "", (s) =>
                remind(`${s} ${title}`),
              ),
          ],
        ],
        `相对时间按分钟向上取整，到期提醒。时区：${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      );
    });
  }
  function remind(value) {
    if (!value) return quickReminder();
    const match = /^(\d{4}-\d\d-\d\d \d\d:\d\d) (.+)$/.exec(value);
    if (!match) throw Error("格式：/remind YYYY-MM-DD HH:MM 任务名称");
    const fields = datePatch("due", match[1]);
    if (Date.parse(`${fields.due}T${fields.dueTime}:00`) <= Date.now())
      throw Error("请选择未来的时间");
    const task = { ...draft(), ...fields, title: match[2] };
    save(task);
    const prefs = settings(ws);
    notice = `已创建「${task.title}」· ${match[1]} ${Intl.DateTimeFormat().resolvedOptions().timeZone} · ${!prefs.enabled ? "提醒已关闭，请用 /reminders 启用" : prefs.minutes ? `提前 ${prefs.minutes} 分钟提醒` : "到期提醒"}`;
  }
  function browse() {
    choose(
      "清单与标签",
      [
        ...ws.data.lists.map((l) => [l.id, l.name]),
        ...tags(ws.data).map((x) => ["#" + x, "#" + x]),
      ],
      go,
    );
  }
  function task(t) {
    menu(
      `📋 ${name(t.list)}`,
      () => [
        ...(t.readonly
          ? []
          : [
              [
                t.done ? "取消完成" : t.repeat ? "推进下一期" : "完成",
                () => save(toggle(t)),
              ],
              ["编辑任务", () => editor(t, true)],
              [
                "切换优先级",
                () =>
                  save({
                    ...t,
                    priority: { 0: 1, 1: 5, 5: 9, 9: 0 }[level(t.priority)],
                  }),
              ],
            ]),
        ["⏰ 单独提醒", () => alarm(t)],
        ["添加子任务", () => editor(draft(t))],
        ["移动整组", () => move(t)],
        ...(t.readonly ? [] : [["删除任务", () => remove(t)]]),
      ],
      `${t.readonly ? "只读 · " : ""}${describe(t)}`,
    );
  }
  function show() {
    const title = nav.query ? "搜索：" + nav.query : name(nav.view);
    menu(
      `${title} · ${sorts[nav.sort]} · ${priorities[nav.filter] || "全部优先级"}`,
      () =>
        rows(ws.data, nav).flatMap(({ t, depth, group, total, subs }) => {
          if (!t)
            return [
              [
                `${nav.collapsed.has(group) ? "▸" : "▾"} ${group} (${total})`,
                () => flip(nav.collapsed, group),
              ],
            ];
          return [
            [
              `${depth ? "↳ " : ""}${t.done ? "✅" : level(t.priority) === 1 ? "🔴" : "◻️"} ${t.title || "未命名"} ${t.due || ""} ${t.dueTime || ""}`,
              () => task(t),
            ],
            ...(subs.length
              ? [
                  [
                    `${nav.expanded.has(key(t)) ? "收起" : "展开"}子任务 ${subs.filter((s) => s.done).length}/${subs.length}`,
                    () => flip(nav.expanded, key(t)),
                  ],
                ]
              : []),
          ];
        }),
    );
    ui.stack.at(-1).tasks = true;
  }
  function alarm(t) {
    const prefs = settings(ws),
      value = t ? prefs.custom[taskId(ws, t)] : prefs.minutes;
    function set(minutes) {
      if (t) customize(ws, t, minutes);
      else configure(ws, { minutes });
      back();
      notice = "提醒设置已保存";
    }
    const desc =
      value === undefined
        ? "跟随全局"
        : value === -1
          ? "关闭"
          : value
            ? `提前 ${value} 分钟`
            : "到期时";
    menu(
      "⏰ " + (t ? t.title : "提醒设置"),
      () => [
        ...(!t
          ? [
              [
                prefs.enabled ? "关闭全部提醒" : "开启全部提醒",
                () => {
                  configure(ws, { enabled: !prefs.enabled });
                  back();
                  alarm();
                },
              ],
              [
                "全天提醒时间 " + prefs.clock,
                () =>
                  ask("HH:MM", prefs.clock, (s) => {
                    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))
                      throw Error("时间无效");
                    configure(ws, { clock: s });
                    back();
                    alarm();
                  }),
              ],
            ]
          : [
              ["跟随全局", () => set(undefined)],
              ["仅关闭本任务", () => set(-1)],
            ]),
        ...[0, 10, 30, 60, 1440].map((n) => [
          n ? `提前 ${n} 分钟` : "到期时",
          () => set(n),
        ]),
        [
          "自定义提前分钟数",
          () =>
            ask("提前分钟数 0–525600", "", (s) => {
              if (!/^\d+$/.test(s) || Number(s) > 525600)
                throw Error("分钟数无效");
              set(Number(s));
            }),
        ],
      ],
      `${prefs.enabled ? "已开启" : "全局已关闭"} · ${desc} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}\n只提醒设有截止日期的未完成任务。`,
    );
  }
  async function sync() {
    if (ws.conflict) return conflict();
    if (!ws.api) return account();
    await ws.refresh();
    status = "同步成功";
    close();
    home();
  }
  async function logout(clear) {
    await ws.logout(clear);
    ws.store({ paused: true });
    status = "";
    go(0);
  }
  function account() {
    menu(
      "账号与同步",
      () => [
        ...(ws.conflict ? [["解决冲突", conflict]] : []),
        ...(ws.api
          ? [
              ["立即同步", sync],
              ["退出，保留缓存", () => logout(false)],
            ]
          : [
              [
                "使用服务端配置登录",
                async () => {
                  if (!credentials)
                    throw Error(
                      "请在 Bot 主机配置 TASKS_URL、TASKS_USER、TASKS_PASSWORD",
                    );
                  await ws.login(credentials);
                  ws.store({ paused: false });
                  status = "";
                  go(0);
                },
              ],
            ]),
        ...(ws.account
          ? [
              [
                "断开并清除缓存",
                () =>
                  confirm(
                    `将放弃 ${count(ws.data)} 项未同步修改，服务器不变。`,
                    () => logout(true),
                  ),
              ],
            ]
          : []),
      ],
      ws.account
        ? `${ws.account.user} · ${ws.account.url}\n待同步 ${count(ws.data)} · ${status}`
        : "本地模式，登录不会上传本地清单。",
    );
  }
  function home() {
    close();
    const day = today(),
      ids = new Set(ws.data.tasks.map(key));
    const daily = ws.data.tasks.filter(
      (t) => t.due === day && !ids.has(key({ ...t, id: t.parent })),
    );
    const season = ws.state.theme || "auto",
      current = season === "auto" ? seasonFor(day) : season;
    menu(
      `${{ spring: "🌸", summer: "🌊", autumn: "🍂", winter: "❄️" }[current]} Tasks · ${seasons[current].name}`,
      () => [
        ...views.map((v, i) => [
          `${v} (${ws.data.tasks.filter((t) => match(t, i)).length})`,
          () => go(i),
        ]),
        ["清单与标签", browse],
        ["管理清单", lists],
        ["提醒设置", () => alarm()],
        ["账号与冲突", account],
        [
          "切换主题",
          () =>
            choose(
              "主题",
              [
                ["auto", "自动"],
                ...Object.entries(seasons).map(([id, s]) => [id, s.name]),
              ],
              (theme) => {
                ws.store({ theme });
                home();
              },
            ),
        ],
      ],
      `${day} 今日完成 ${daily.filter((t) => t.done).length}/${daily.length}\n${ws.account ? `${ws.api ? "CalDAV" : "离线"} · 待同步 ${count(ws.data)} ${status}` : "本地模式"}${ws.conflict ? " · ⚠️ 有冲突" : ""}`,
    );
    ui.stack.at(-1).home = true;
  }
  async function render(messageId) {
    if (!ui.stack.length && !prompt) home();
    buttons = new Map();
    snapshot = JSON.stringify(ws.data);
    const prefix = randomUUID();
    const keyboard = [];
    function row(...entries) {
      keyboard.push(
        entries.map(([s, fn]) => {
          const id = prefix + ":" + buttons.size;
          buttons.set(id, fn);
          return {
            text: Array.from(String(s).replace(/\s+/g, " ").trim() || "—")
              .slice(0, 60)
              .join(""),
            callback_data: id,
          };
        }),
      );
    }
    const panel = ui.stack.at(-1);
    let text = notice ? notice + "\n" : "";
    notice = "";
    if (prompt) {
      text +=
        prompt.label +
        "\n回复文本" +
        (prompt.value ? "（当前：" + prompt.value + "）" : "");
      row(
        ["清空", () => submit("")],
        [
          "取消",
          () => {
            prompt = null;
          },
        ],
      );
    } else {
      const items = panel.items(),
        pages = Math.max(1, Math.ceil(items.length / 10));
      panel.page = Math.min(panel.page, pages - 1);
      text +=
        panel.title +
        (panel.body ? "\n" + panel.body : "") +
        (pages > 1 ? `\n${panel.page + 1}/${pages}` : "");
      const page = items.slice(panel.page * 10, panel.page * 10 + 10);
      const columns = panel.home ? 2 : 1;
      for (let i = 0; i < page.length; i += columns)
        row(...page.slice(i, i + columns));
      if (!items.length && !panel.body) text += "\n暂无内容";
      if (pages > 1)
        row(
          ...(panel.page ? [["上一页", () => panel.page--]] : []),
          ...(panel.page + 1 < pages ? [["下一页", () => panel.page++]] : []),
        );
      if (panel.tasks)
        row(
          [
            "排序",
            () =>
              choose(
                "排序",
                sorts.map((s, i) => [i, s]),
                (sort) => {
                  nav.sort = sort;
                  nav.collapsed.clear();
                },
              ),
          ],
          [
            "优先级筛选",
            () =>
              choose(
                "筛选",
                [
                  [null, "全部"],
                  ...Object.entries(priorities).map(([i, s]) => [Number(i), s]),
                ],
                (v) => {
                  nav.filter = v;
                  nav.collapsed.clear();
                },
              ),
          ],
        );
      if (panel.tasks || panel.home) {
        row(
          ["➕ 快添", () => add()],
          ["⏰ 提醒", quickReminder],
          ["搜索", () => search()],
        );
        row(
          ["完整新建", () => editor(draft())],
          panel.home ? ["立即同步", sync] : ["主页", home],
        );
      } else
        row(...(ui.stack.length > 1 ? [["返回", back]] : []), ["主页", home]);
    }
    const chars = Array.from(text);
    if (chars.length > 2000) messageId = undefined;
    while (chars.length > 2000) await send(chars.splice(0, 2000).join(""));
    await send(chars.join(""), keyboard, messageId);
  }
  async function submit(value) {
    const input = prompt;
    prompt = null;
    try {
      await input.submit(value.trim());
    } catch (e) {
      prompt = input;
      throw e;
    }
  }
  async function dispatch(update) {
    const data = update.callback_query?.data;
    if (data) {
      if (/^(later|done):/.test(data)) {
        notice = reminderAction(ws, ...data.split(":"));
        close();
        return;
      }
      if (!buttons.has(data) || snapshot !== JSON.stringify(ws.data)) {
        close();
        throw Error("页面已过期或数据已更新，请重新选择");
      }
      return buttons.get(data)();
    }
    const text = update.message?.text?.trim() || "";
    if (prompt && !text.startsWith("/")) {
      if (!text) throw Error("请发送文字");
      if (snapshot !== JSON.stringify(ws.data)) {
        close();
        throw Error("任务已变化，请重新编辑");
      }
      return submit(text);
    }
    close();
    const [cmd, ...args] = text.split(/\s+/),
      arg = args.join(" ");
    const commands = {
      "/start": home,
      "/cancel": home,
      "/help": () => detail("帮助", help),
      "/new": () => editor(draft()),
      "/add": () => add(arg),
      "/lists": lists,
      "/listnew": () => listEditor(),
      "/search": () => search(arg),
      "/reminders": () => alarm(),
      "/remind": () => remind(arg),
      "/account": account,
      "/sync": sync,
    };
    const v = ["/tasks", "/today", "/week", "/important", "/completed"].indexOf(
      cmd,
    );
    if (v >= 0) return go(v);
    if (Object.hasOwn(commands, cmd)) return commands[cmd]();
    return detail("帮助", help);
  }
  return {
    async handle(update) {
      const q = update.callback_query;
      // Reminder and expired buttons must never overwrite their original messages.
      const messageId = buttons.has(q?.data)
        ? q.message?.message_id
        : undefined;
      try {
        await dispatch(update);
      } catch (e) {
        if (e.status === 401 && ws.api) {
          await logout(false);
          status = "登录已失效";
        }
        notice = "⚠️ " + e.message;
      }
      await render(messageId);
    },
    setStatus(s) {
      status = s;
    },
  };
}
