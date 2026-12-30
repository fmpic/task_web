import { emitKeypressEvents } from "node:readline";
import { stdin, stdout } from "node:process";

const clean = (s) => String(s).replace(/[\p{Cc}\u2028\u2029]/gu, " ");
function fit(s, tail = false) {
  let width = stdout.columns - 2;
  const chars = Array.from(clean(s));
  if (tail) chars.reverse();
  for (let i = 0; i < chars.length; i++) {
    width -= chars[i] <= "~" ? 1 : 2;
    if (width < 0) {
      chars.length = i;
      break;
    }
  }
  return (tail ? chars.reverse() : chars).join("");
}
export const ui = { stack: [], index: 0, message: "", busy: false };
export function menu(title, items) {
  ui.stack.push({ title, items, index: 0 });
}
export function back() {
  ui.stack.pop();
}
export function close() {
  ui.stack = [];
  ui.input = null;
}
export function ask(label, value, submit, secret = false) {
  ui.input = { label, value, cursor: Array.from(value).length, submit, secret };
}
export function confirm(label, action) {
  ask(label + " [y/N]：", "", (s) => {
    if (s === "y") return action();
  });
}
export function choose(title, values, select) {
  menu(title, () =>
    values.map(([id, name]) => [
      name,
      () => {
        back();
        return select(id);
      },
    ]),
  );
}
export function detail(title, text) {
  menu(title, () =>
    text.split("\n").flatMap((line) => {
      const parts = [];
      let part = "";
      for (const c of line) {
        if (fit(part + c).length < part.length + c.length) {
          parts.push([part]);
          part = "";
        }
        part += c;
      }
      return [...parts, [part]];
    }),
  );
}
function edit(text, k) {
  const input = ui.input,
    chars = Array.from(input.value);
  if (k.name === "escape") {
    ui.input = null;
    return;
  }
  if (k.name === "tab" && input.tab) {
    ui.input = null;
    return input.tab(input.value.trim());
  }
  if (k.name === "return" || k.name === "enter") {
    ui.input = null;
    try {
      return input.submit(input.secret ? input.value : input.value.trim());
    } catch (e) {
      if (!input.secret) ui.input = input;
      throw e;
    }
  }
  if (k.name === "backspace" && input.cursor) chars.splice(--input.cursor, 1);
  else if (k.name === "delete") chars.splice(input.cursor, 1);
  else if (k.name === "left") input.cursor = Math.max(input.cursor - 1, 0);
  else if (k.name === "right")
    input.cursor = Math.min(input.cursor + 1, chars.length);
  else if (k.name === "home") input.cursor = 0;
  else if (k.name === "end") input.cursor = chars.length;
  else if (k.ctrl && k.name === "u") {
    chars.length = 0;
    input.cursor = 0;
  } else if (text && !k.ctrl && !k.meta && !/\p{Cc}/u.test(text)) {
    chars.splice(input.cursor, 0, ...text);
    input.cursor += Array.from(text).length;
  }
  input.value = chars.join("");
}
export function terminal(screen, handle, onError) {
  const size = () => Math.max(1, stdout.rows - 8);
  function draw() {
    const { header, subtitle, items, accent, hint, info } = screen();
    const panel = ui.stack.at(-1),
      state = panel || ui,
      entries = panel ? panel.items() : items;
    state.index = Math.max(0, Math.min(state.index, entries.length - 1));
    const start = Math.max(
      0,
      Math.min(entries.length - size(), state.index - Math.floor(size() / 2)),
    );
    const lines = [];
    function line(s = "", style = "0") {
      lines.push(`\x1b[${style}m${fit(s)}\x1b[0m`);
    }
    line(header, accent);
    line(
      panel
        ? ` ${panel.title}   ${entries.length ? state.index + 1 : 0}/${entries.length}`
        : subtitle,
      "1",
    );
    entries.slice(start, start + size()).forEach(([label, , style], i) => {
      const selected = start + i === state.index;
      line((selected ? "> " : "  ") + label, selected ? "7" : style);
    });
    if (!entries.length) line(" 暂无内容", "2");
    while (lines.length < size() + 2) line();
    line(panel ? " ↑↓ 选择 · Enter 确认 · Esc 返回" : info, accent);
    line(panel ? entries[state.index]?.[0] : hint, "2");
    line(ui.busy ? " 处理中…" : ui.message, "33");
    if (ui.input) {
      const { label, value, cursor, secret } = ui.input;
      const chars = Array.from(
        secret ? "*".repeat(Array.from(value).length) : value,
      );
      chars.splice(cursor, 0, "▏");
      const left = fit(label + chars.slice(0, cursor + 1).join(""), true);
      line(left + chars.slice(cursor + 1).join(""));
    } else
      line(
        " " +
          (panel
            ? "Esc 返回"
            : "? 帮助   v 导航   l 清单   u 账号   r 同步   q 退出"),
        "2",
      );
    stdout.write("\x1b[H\x1b[J" + lines.slice(-stdout.rows).join("\r\n"));
  }
  function press(text, k) {
    if (ui.input) return edit(text, k);
    const panel = ui.stack.at(-1),
      state = panel || ui;
    if (k.name === "escape" && panel) return back();
    if (k.name === "down" || text === "j") state.index++;
    else if (k.name === "up" || text === "k") state.index--;
    else if (k.name === "pageup") state.index -= size();
    else if (k.name === "pagedown") state.index += size();
    else if (k.name === "home") state.index = 0;
    else if (k.name === "end") state.index = Infinity;
    else if (panel) {
      if (k.name === "return" || text === " ")
        return panel.items()[state.index]?.[1]?.();
    } else return handle(text, k);
  }
  async function run(action) {
    if (ui.busy) return;
    ui.message = "";
    try {
      const result = action();
      if (result instanceof Promise) {
        ui.busy = true;
        draw();
        await result;
      }
    } catch (e) {
      try {
        await onError(e);
        ui.message = e.message;
      } catch (err) {
        ui.message = err.message;
      }
    } finally {
      ui.busy = false;
      draw();
    }
  }
  process.on("exit", () => {
    stdin.setRawMode(false);
    stdout.write("\x1b[?25h\x1b[?1049l");
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, () => process.exit());
  stdout.write("\x1b[?1049h\x1b[?25l");
  stdin.setRawMode(true);
  emitKeypressEvents(stdin);
  stdin.on("keypress", (text, k) => {
    if (k.ctrl && k.name === "c") process.exit();
    if (!ui.busy) run(() => press(text, k));
  });
  stdout.on("resize", draw);
  return { run, draw };
}
