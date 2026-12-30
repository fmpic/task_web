import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { spawn } from "node:child_process";
import { DOMParser } from "linkedom";
import { client } from "../dav.js";
import { change, same, settle, sync } from "../sync.js";
import {
  editList,
  withoutList,
  family,
  moveLocal,
  moveRemote,
  requireSynced,
} from "../lists.js";
import { scheduleError, colors } from "../tasks.js";

globalThis.DOMParser = DOMParser;

// Store only an opaque reference in the workspace. Bind the keyring lookup
// to the account so changing a cached URL cannot redirect saved credentials.
export function keyring(action, { url, user, login }, password) {
  return new Promise((resolve, reject) => {
    const args = action === "store" ? ["store", "--label=Tasks TUI"] : [action];
    const child = spawn(
      "secret-tool",
      [
        ...args,
        "application",
        "tasks-tui",
        "url",
        url,
        "user",
        user,
        "id",
        login,
      ],
      { timeout: 30000 },
    );
    let output = "";
    const fail = () =>
      reject(Error("系统密钥环不可用，请检查 secret-tool 或选择仅本次登录"));
    child.on("error", fail);
    child.stdout.setEncoding("utf8").on("data", (s) => (output += s));
    child.stderr.resume();
    child.stdin.on("error", fail);
    child.on("close", (code) =>
      code === 0 ? resolve(output.replace(/\n$/, "")) : fail(),
    );
    child.stdin.end(password);
  });
}

export class Workspace {
  constructor(
    file = join(
      process.env.XDG_DATA_HOME || join(homedir(), ".local/share"),
      "tasks-tui/tasks.json",
    ),
    vault = keyring,
  ) {
    this.file = file;
    this.vault = vault;
    this.reload();
  }
  load() {
    try {
      return readFileSync(this.file, "utf8");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      return null;
    }
  }
  reload() {
    const raw = this.load();
    const parsed = raw === null ? { lists: [], tasks: [] } : JSON.parse(raw);
    const state = parsed.local ? parsed : { local: parsed };
    for (const d of [state.local, ...(state.account ? [state.cache] : [])])
      if (!Array.isArray(d?.tasks) || !Array.isArray(d?.lists))
        throw Error("本地数据格式错误");
    if (JSON.stringify(state.account) !== JSON.stringify(this.state?.account))
      this.api = null;
    this.snapshot = raw;
    this.state = state;
  }
  get account() {
    return this.state.account;
  }
  get data() {
    return this.account ? this.state.cache : this.state.local;
  }
  get conflict() {
    return this.data.pending?.find((e) => e.conflict);
  }
  verify() {
    if (this.load() !== this.snapshot)
      throw Error("其他实例已更改数据，请按 R 重新载入");
  }
  store(fields) {
    const next = { ...this.state, ...fields };
    const raw = JSON.stringify(next, null, 2);
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = this.file + ".tmp";
    writeFileSync(tmp, raw, { flag: "wx", mode: 0o600 });
    try {
      this.verify();
      renameSync(tmp, this.file);
    } catch (e) {
      unlinkSync(tmp);
      throw e;
    }
    this.snapshot = raw;
    this.state = next;
  }
  update(data) {
    this.store(this.account ? { cache: data } : { local: data });
  }
  async login({ url, user, password }, remember = false, connect = client) {
    if (!url || !user || !password) throw Error("请填写地址、用户名和密码");
    if (
      this.account &&
      (url !== this.account.url || user !== this.account.user)
    )
      throw Error("缓存属于其他账号，请先断开");
    this.verify();
    const api = connect({ url, user, password });
    let cache;
    if (!this.account) cache = await api.read();
    else if (this.conflict) {
      await api.read();
      cache = this.data;
    } else cache = await sync(api, this.data);
    const previous = this.account;
    const account = { url, user };
    if (remember) {
      account.login = crypto.randomUUID();
      await this.vault("store", account, password);
    }
    try {
      this.store({ account, cache });
    } catch (e) {
      if (remember) await this.vault("clear", account);
      throw e;
    }
    this.api = api;
    if (previous?.login) await this.forget(previous);
  }
  async forget(old) {
    try {
      await this.vault("clear", old);
    } catch {
      throw Error("系统密钥环旧条目未能移除，请手动清理 Tasks TUI");
    }
  }
  async restore(credentials) {
    if (credentials) {
      const { url, user, password } = credentials;
      if (!url || !user || !password)
        throw Error("请同时配置 TASKS_URL、TASKS_USER 和 TASKS_PASSWORD");
      if (!this.account) return this.login(credentials);
      if (url !== this.account.url || user !== this.account.user)
        throw Error("缓存属于其他账号，请先断开");
      // Resume from cache even when the server is unreachable at startup.
      this.api = client(credentials);
      return;
    }
    if (this.account?.login)
      this.api = client({
        ...this.account,
        password: await this.vault("lookup", this.account),
      });
  }
  async logout(clear = false) {
    this.verify();
    this.api = null;
    const old = this.account;
    if (clear) this.store({ account: null, cache: null });
    else if (old) this.store({ account: { url: old.url, user: old.user } });
    if (old?.login) await this.forget(old);
  }
  async refresh() {
    if (!this.api) throw Error("请登录 Radicale");
    if (this.conflict) throw Error("请先处理冲突");
    this.verify();
    this.update(await sync(this.api, this.data));
  }
  resolve(local) {
    const entry = this.conflict;
    if (!entry) throw Error("无冲突");
    if (local && (!entry.listExists || entry.server?.readonly))
      throw Error("远端任务只读或清单已删除");
    this.update(settle(this.data, entry, local));
  }
  save(task, remove = false, children = []) {
    if (task.readonly) throw Error("任务只读");
    if (!task.title.trim() || !this.data.lists.some((l) => l.id === task.list))
      throw Error("请填写名称并选择清单");
    if (!remove && scheduleError(task)) throw Error(scheduleError(task));
    if (
      remove &&
      this.data.tasks.some((t) => t.list === task.list && t.parent === task.id)
    )
      throw Error("请先删除子任务");
    if (this.data.pending?.some((e) => e.conflict && same(e.task, task)))
      throw Error("请先处理任务冲突");
    let next = change(this.data, task, remove, !!this.account);
    for (const title of children)
      next = change(
        next,
        {
          ...fresh(task.list),
          title,
          parent: task.id,
          due: task.due,
          dueTime: task.dueTime,
        },
        false,
        !!this.account,
      );
    this.update(next);
  }
  list(current, name, color) {
    if (
      !name ||
      this.data.lists.some((l) => l.id !== current?.id && l.name === name)
    )
      throw Error("清单名称为空或重复");
    if (current) {
      this.update(editList(this.data, current, name, color, !!this.account));
      return current.id;
    }
    if (this.account && !this.data.home) throw Error("单日历模式无法创建清单");
    const uid = crypto.randomUUID(),
      id = this.account ? new URL(uid + "/", this.data.home).href : uid;
    this.update({
      ...this.data,
      lists: [
        ...this.data.lists,
        { name, color: color || colors[0], id, pending: !!this.account },
      ],
    });
    return id;
  }
  online(ids) {
    this.verify();
    if (!this.api) throw Error("请先联网登录");
    requireSynced(this.data, ids);
  }
  async removeList(l) {
    if (this.account && !l.pending) {
      this.online([l.id]);
      await this.api.deleteList(l, this.data.tasks);
      if (this.data.direct) return this.logout(true);
    }
    this.update(withoutList(this.data, l.id));
  }
  async move(task, target) {
    const group = family(this.data.tasks, task),
      next = moveLocal(this.data, group, target);
    if (this.account) {
      this.online([task.list, target]);
      await moveRemote(this.api, group, target);
      const latest = await this.api.read();
      const moved = group.map((t) =>
        latest.tasks.find((x) => x.list === target && x.id === t.id),
      );
      if (moved.some((x) => !x)) throw Error("服务器尚未确认移动，请同步核对");
      next.tasks = next.tasks.map((t) => moved.find((x) => same(x, t)) || t);
    }
    this.update(next);
  }
}
export function fresh(list) {
  return {
    list,
    id: crypto.randomUUID(),
    title: "",
    notes: "",
    parent: "",
    start: "",
    startTime: "",
    due: "",
    dueTime: "",
    priority: 0,
    done: false,
    tags: [],
    repeat: "",
  };
}
