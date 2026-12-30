import { family } from "../lists.js";
import { colors, today, repeats } from "../tasks.js";
import { priorities, level, tags, datePatch, describe } from "./views.js";
export function editors({
  ws,
  ui,
  ask,
  menu,
  back,
  confirm,
  choose,
  detail,
  finish,
  go,
  name,
  save,
  color = () => undefined,
}) {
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
      menu("标签 · 选择切换，返回继续编辑", () => [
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
            if (set.has(tag)) set.delete(tag);
            else set.add(tag);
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
            if (
              JSON.stringify(t) !== JSON.stringify(original) ||
              children.length
            )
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
          choose(
            "重复",
            [["", "不重复"], ...Object.entries(repeats)],
            (repeat) =>
              patch({
                repeat,
                due:
                  t.due ||
                  (repeat ? (t.start > today() ? t.start : today()) : ""),
              }),
          ),
      ],
      ["标签：" + t.tags.join(", "), tagMenu],
      ...(!existing
        ? [
            [
              "父任务：" +
                (ws.data.tasks.find(
                  (x) => x.list === t.list && x.id === t.parent,
                )?.title || "无"),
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
  return { setDate, remove, move, editor, listEditor, lists, conflict };
}
