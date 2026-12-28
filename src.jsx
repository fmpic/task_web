import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Check,
  PanelLeft,
  Search,
  Layers,
  CalendarDays,
  CalendarRange,
  Flag,
  CircleCheck,
  Plus,
  Hash,
  List,
  Cloud,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  ArrowUpDown,
  SlidersHorizontal,
  X,
  Calendar,
  Repeat2,
  Network,
  AlignLeft,
  Trash2,
  Ellipsis,
  FolderInput,
  Menu,
  CornerDownLeft,
  Settings2,
  Flower2,
  Sun,
  Leaf,
  Snowflake,
  CalendarSync,
  CloudCheck,
  Inbox,
} from "lucide-react";
import { today, shift, toggle, colors, repeats, scheduleError } from "./tasks";
import { client } from "./dav";
import "./style.css";
import "./seasons.css";
import favicon from "./favicon.svg?raw";
import { seasons, seasonFor, themeKey, preference } from "./seasons.js";

import {
  editList,
  withoutList,
  family,
  moveLocal,
  moveRemote,
  requireSynced,
} from "./lists.js";
import { workspace } from "./cache.js";
import { canRemember, createAccount, restoreClient } from "./login.js";
import { sync, change, count, settle, same as equal } from "./sync.js";

const seasonIcons = {
  spring: Flower2,
  summer: Sun,
  autumn: Leaf,
  winter: Snowflake,
};
const views = [
  ["全部任务", Layers],
  ["今天", CalendarDays],
  ["未来 7 天", CalendarRange],
  ["重要", Flag],
  ["已完成", CircleCheck],
];
const priorities = {
  0: "无优先级",
  1: "高优先级",
  5: "中优先级",
  9: "低优先级",
};
const tone = (n) =>
  !n ? "" : n < 5 ? "#e55a44" : n === 5 ? "#ec9c30" : "#508be7";
const level = (n) => (!n ? 0 : n < 5 ? 1 : n > 5 ? 9 : 5);
const uid = () => crypto.randomUUID();
function Modal({ title, close, children }) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section className="modal" role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button onClick={close} aria-label="关闭">
            <X />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}
function App({ initial, restored, restoreError }) {
  const [state, setState] = useState(initial);
  const remote = state.account;
  const data = state.cache || state.local;
  const { tasks, lists } = data;
  const [api, setApi] = useState(restored);
  const pending = count(data);
  const conflict = data.pending?.find((x) => x.conflict);
  const [online, setOnline] = useState(navigator.onLine !== false);
  const running = useRef(false);
  const [retry, setRetry] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(restoreError);
  const [view, setView] = useState(0),
    [query, setQuery] = useState(""),
    [sort, setSort] = useState("截止日期"),
    [filter, setFilter] = useState("全部优先级");
  const [menu, setMenu] = useState(""),
    [modal, setModal] = useState(""),
    [edit, setEdit] = useState(null),
    [collapsed, setCollapsed] = useState({}),
    [expanded, setExpanded] = useState({});
  const [managed, setManaged] = useState(null);
  const [moving, setMoving] = useState([]);
  const [childNames, setChildNames] = useState([]);
  const [destination, setDestination] = useState("");
  const [quick, setQuick] = useState(""),
    [side, setSide] = useState(() => window.innerWidth > 760),
    [day, setDay] = useState(today);
  const [theme, setTheme] = useState(preference);
  const currentSeason = seasonFor(day);
  const season = theme === "auto" ? currentSeason : theme;
  const SeasonIcon = seasonIcons[season];
  useEffect(() => {
    const icon = document.querySelector('link[rel="icon"]');
    if (!icon) return;
    const palette = getComputedStyle(document.querySelector(".app"));
    const svg = favicon
      .replace("#ff884d", palette.getPropertyValue("--bright").trim())
      .replace("#ed632f", palette.getPropertyValue("--accent").trim());
    icon.href = "data:image/svg+xml," + encodeURIComponent(svg);
  }, [season]);
  function chooseTheme(value) {
    setTheme(value);
    try {
      localStorage.setItem(themeKey, value);
      close();
    } catch {
      setError("主题已切换，浏览器无法保存偏好。");
    }
  }
  useEffect(() => {
    const refreshTheme = (e) => {
      if (!e.key || e.key === themeKey) setTheme(preference());
    };
    window.addEventListener("storage", refreshTheme);
    return () => window.removeEventListener("storage", refreshTheme);
  }, []);
  const search = useRef(),
    input = useRef();
  const tags = [...new Set(tasks.flatMap((t) => t.tags))];
  const list = (id) => lists.find((l) => l.id === id);
  const children = (t) =>
    tasks.filter((x) => x.parent === t.id && x.list === t.list);
  const tag =
    typeof view === "string" && view.startsWith("#") ? view.slice(1) : "";
  const title = query
    ? "搜索结果"
    : tag
      ? "# " + tag
      : list(view)?.name || views[view]?.[0] || "全部任务";
  const dateLabel = (d) =>
    !d
      ? "无日期"
      : d === day
        ? "今天"
        : d === shift(day, 1)
          ? "明天"
          : d === shift(day, -1)
            ? "昨天"
            : (d.slice(0, 4) === day.slice(0, 4) ? "" : d.slice(0, 4) + "年") +
              Number(d.slice(5, 7)) +
              "月" +
              Number(d.slice(8)) +
              "日";
  function close() {
    if (!busy) {
      setModal("");
      setError("");
    }
  }
  function go(v) {
    setView(v);
    setQuery("");
    setFilter("全部优先级");
    setMenu("");
    setCollapsed({});
    if (innerWidth <= 760) setSide(false);
  }
  async function store(fields) {
    const next = { ...state, ...fields, revision: state.revision + 1 };
    await workspace(next);
    setState(next);
  }
  async function update(data) {
    await store(remote ? { cache: data } : { local: data });
    setRetry(true);
  }
  useEffect(() => {
    const status = () => {
      setOnline(navigator.onLine);
      setRetry(true);
    };
    const resume = () => {
      if (!document.hidden) {
        setRetry(true);
        setDay(today());
      }
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", status);
    window.addEventListener("offline", status);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", status);
      window.removeEventListener("offline", status);
    };
  }, []);
  useEffect(() => {
    const key = (e) => {
      if (e.key === "Escape") {
        close();
        setMenu("");
        if (innerWidth <= 760) setSide(false);
      }
      if (modal || e.target.matches("input,textarea,select")) return;
      if (e.key === "/") {
        e.preventDefault();
        setSide(true);
        setTimeout(() => search.current?.focus(), 60);
      }
      if (e.key === "n") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => {
    const refreshDay = () => setDay(today());
    const update = setInterval(refreshDay, 30000);
    window.addEventListener("pageshow", refreshDay);
    return () => {
      clearInterval(update);
      window.removeEventListener("pageshow", refreshDay);
    };
  }, []);
  async function signOut() {
    if (remote?.login)
      await store({ account: { user: remote.user, url: remote.url } });
    setApi(null);
  }
  async function run(action) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (e.status === 401 && api) {
        setApi(null);
        try {
          await signOut();
        } catch (err) {
          setError(err.message);
          return;
        }
      }
      setError(e.message);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function refresh() {
    if (!api || conflict) {
      setModal("account");
      return;
    }
    return run(async () => {
      setRetry(false);
      const cache = await sync(api, data);
      await store({ cache });
    });
  }
  useEffect(() => {
    if (!api || !online || busy || modal || conflict) return;
    const timer = setTimeout(
      () => {
        if (!document.hidden || pending) refresh();
      },
      retry ? 500 : 60000,
    );
    return () => clearTimeout(timer);
  }, [api, online, busy, modal, conflict, data, retry]);
  async function save(t, remove = false, childTitles = []) {
    if (!t.title.trim() || !t.list) return setError("请填写任务名称并选择清单");
    if (!remove && scheduleError(t)) return setError(scheduleError(t));
    if (remove && children(t).length) return setError("请先删除子任务");
    if (remove && !confirm("确定删除此任务？")) return;
    await run(async () => {
      let next = change(data, t, remove, !!remote);
      for (const title of childTitles) {
        next = change(
          next,
          { ...fresh(t), title, priority: 0, tags: [] },
          false,
          !!remote,
        );
      }
      await update(next);
      if (childTitles.length)
        setExpanded((prev) => ({ ...prev, [t.list + t.id]: true }));
      setModal("");
      if (!tasks.some((x) => equal(x, t))) setQuick("");
      if (t.parent)
        setExpanded((prev) => ({ ...prev, [t.list + t.parent]: true }));
    });
  }
  async function verifyState() {
    if ((await workspace()).revision !== state.revision)
      throw Error("另一标签页已修改数据，请刷新后再试。");
    if (!online || !api) throw Error("请先联网并登录 Radicale。");
  }
  function removeList() {
    run(async () => {
      const current = lists.find((l) => l.id === managed.id);
      if (!current) throw Error("清单已不存在。");
      if (remote && !current.pending) {
        await verifyState();
        requireSynced(data, [current.id]);
        await api.deleteList(current, tasks);
      }
      if (remote && data.direct) {
        await store({ account: null, cache: null });
        setApi(null);
      } else await update(withoutList(data, current.id));
      go(0);
      setManaged(null);
      setEdit(null);
      setQuick("");
      setModal("");
    });
  }
  function startMove() {
    setError("");
    try {
      if (
        JSON.stringify(tasks.find((t) => equal(t, edit))) !==
        JSON.stringify(edit)
      )
        throw Error("请先保存当前任务的更改");
      const group = family(tasks, edit);
      setMoving(group);
      setDestination("");
      setModal("move");
    } catch (e) {
      setError(e.message);
    }
  }
  function finishMove() {
    run(async () => {
      const next = moveLocal(data, moving, destination);
      if (remote) {
        await verifyState();
        requireSynced(data, [moving[0].list, destination]);
        await moveRemote(api, moving, destination);
        // Read the new resource URLs and ETags without disturbing other pending lists.
        const fresh = await api.read();
        const moved = moving.map((t) =>
          fresh.tasks.find((x) => x.list === destination && x.id === t.id),
        );
        if (moved.some((t) => !t))
          throw Error("服务器尚未确认移动，请同步核对。");
        await update({
          ...next,
          tasks: next.tasks.map((t) => moved.find((x) => equal(t, x)) || t),
        });
      } else await update(next);
      go(destination);
      setModal("");
      setMoving([]);
      setEdit(null);
    });
  }
  function fresh(parent) {
    return {
      id: uid(),
      title: parent ? "" : quick.trim(),
      list: parent?.list || list(view)?.id || lists[0]?.id,
      notes: "",
      parent: parent?.id || "",
      start: "",
      startTime: "",
      dueTime: parent?.dueTime || "",
      due: parent?.due || ([1, 2].includes(view) ? day : ""),
      priority: view === 3 ? 1 : 0,
      done: false,
      tags: tag ? [tag] : [],
      repeat: "",
    };
  }
  function open(t) {
    setChildNames([]);
    setError("");
    setEdit(t);
    setModal("task");
  }
  function patch(fields) {
    setEdit({ ...edit, ...fields });
  }
  function match(t, v) {
    if (v === 4) return t.done;
    if (t.done) return false;
    if (v === 0) return true;
    if (v === 1) return t.due === day;
    if (v === 2) return t.due >= day && t.due <= shift(day, 6);
    if (v === 3) return level(t.priority) === 1;
    return v.startsWith("#") ? t.tags.includes(v.slice(1)) : t.list === v;
  }
  const parentOf = (t) =>
    tasks.find((x) => x.list === t.list && t.parent === x.id);
  function roots(items) {
    return items.filter((t) => !items.includes(parentOf(t)));
  }
  const visible = tasks.filter(
    (t) =>
      (query
        ? [t.title, t.notes, ...t.tags]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())
        : match(t, view)) &&
      (filter === "全部优先级" || priorities[level(t.priority)] === filter),
  );
  const items = roots(visible);
  const order = (a, b) =>
    (a.due || "z").localeCompare(b.due || "z") ||
    (a.dueTime || "").localeCompare(b.dueTime || "");
  const groups = new Map();
  items
    .sort((a, b) =>
      sort === "优先级"
        ? (a.priority || 10) - (b.priority || 10)
        : sort === "清单"
          ? lists.indexOf(list(a.list)) - lists.indexOf(list(b.list))
          : order(a, b),
    )
    .forEach((t) => {
      const name =
        sort === "优先级"
          ? priorities[level(t.priority)]
          : sort === "清单"
            ? list(t.list).name
            : t.due && t.due < day && !t.done
              ? "已逾期"
              : dateLabel(t.due);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(t);
    });
  const daily = tasks.filter((t) => t.due === day && !parentOf(t)),
    done = daily.filter((t) => t.done).length;
  const date = new Date(day + "T12:00:00");
  const existing = edit && tasks.some((t) => equal(t, edit));
  function row(t, depth = 0) {
    const key = t.list + t.id,
      subs = children(t),
      l = list(t.list),
      color = tone(t.priority);
    return (
      <React.Fragment key={key}>
        <div
          className={"row " + (t.done ? "done" : "")}
          style={{ paddingLeft: Math.min(5, depth) * 22 }}
        >
          <button
            className="check"
            style={{ "--tone": color || "#bfc3c8" }}
            disabled={busy || t.readonly}
            aria-label={t.done ? "取消完成" : "完成 " + t.title}
            title={t.repeat ? "完成并推进到下一期" : "切换完成状态"}
            onClick={() => save(toggle(t))}
          >
            <Check size={13} />
          </button>
          <button className="subject" onClick={() => open(t)}>
            <span>{t.title || "无标题"}</span>
            {t.notes && <AlignLeft />}
            {t.repeat && <Repeat2 />}
          </button>
          {!!subs.length && (
            <button
              className="sub"
              title="展开或收起子任务"
              onClick={() =>
                setExpanded({ ...expanded, [key]: !expanded[key] })
              }
            >
              <Network />
              {subs.filter((x) => x.done).length}/{subs.length}
              {expanded[key] ? <ChevronDown /> : <ChevronRight />}
            </button>
          )}
          {t.tags.slice(0, 2).map((x) => (
            <button
              key={x}
              className={"pill p" + (tags.indexOf(x) % 5)}
              onClick={() => go("#" + x)}
            >
              {x}
            </button>
          ))}
          <div className="meta">
            {t.due && (
              <span
                className={
                  t.due < day && !t.done
                    ? "red"
                    : t.due === day
                      ? "accent-text"
                      : ""
                }
              >
                <Calendar />
                {dateLabel(t.due)}
                {t.dueTime && " " + t.dueTime}
              </span>
            )}
            <button onClick={() => go(l.id)}>
              <i style={{ background: l.color }} />
              {l.name}
            </button>
          </div>
          <button
            className="flag"
            disabled={busy || t.readonly}
            title={priorities[level(t.priority)] + " · 点击切换"}
            onClick={() =>
              save({
                ...t,
                priority: { 0: 1, 1: 5, 5: 9, 9: 0 }[level(t.priority)],
              })
            }
          >
            <Flag size={16} color={color || "#c0c2c6"} fill={color || "none"} />
          </button>
        </div>
        {expanded[key] && depth < 10 && subs.map((s) => row(s, depth + 1))}
      </React.Fragment>
    );
  }
  function nav(v, label, Icon, color) {
    return (
      <button
        key={v}
        className={"nav " + (view === v && !query ? "active" : "")}
        onClick={() => go(v)}
      >
        <Icon color={color} />
        <span>{label}</span>
        <small>{roots(tasks.filter((t) => match(t, v))).length || ""}</small>
      </button>
    );
  }
  function popup(name, Icon, options, current, select) {
    return (
      <div className="popup">
        <button
          title={name}
          className={
            menu === name || (name === "筛选" && filter !== "全部优先级")
              ? "selected"
              : ""
          }
          onClick={(e) => {
            e.stopPropagation();
            setMenu(menu === name ? "" : name);
          }}
        >
          <Icon />
          <span>{name}</span>
        </button>
        {menu === name && (
          <div className="options">
            {options.map((x) => (
              <button key={x} onClick={() => select(x)}>
                {x}
                {x === current && <Check />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }
  return (
    <div
      data-season={season}
      className={"app " + (side ? "show" : "")}
      onClick={() => setMenu("")}
    >
      {side && <div className="scrim" onClick={() => setSide(false)} />}
      <aside>
        <div className="brand">
          <b>
            <Check strokeWidth={3.3} />
          </b>
          Tasks
          <button title="收起侧栏" onClick={() => setSide(false)}>
            <PanelLeft />
          </button>
        </div>
        <label className="search">
          <Search />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索任务"
            onKeyDown={(e) => {
              if (e.key === "Enter" && innerWidth <= 760) setSide(false);
            }}
          />
          {query ? (
            <button onClick={() => setQuery("")}>
              <X />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </label>
        <nav>
          {views.map(([name, I], i) => nav(i, name, I))}
          <h4>
            我的清单
            {!data.direct && (
              <button
                title="新建清单"
                onClick={() => {
                  setError("");
                  setManaged(null);
                  setModal("list");
                }}
              >
                <Plus />
              </button>
            )}
          </h4>
          {lists.map((l) => (
            <div className="list-link" key={l.id}>
              {nav(l.id, l.name, List, l.color)}
              <button
                className="manage"
                disabled={busy}
                aria-label={"管理清单 " + l.name}
                title={"管理清单 " + l.name}
                onClick={() => {
                  setError("");
                  setManaged(l);
                  setModal("list");
                }}
              >
                <Ellipsis />
              </button>
            </div>
          ))}
          {!!tags.length && <h4>标签</h4>}
          {tags.map((x) => nav("#" + x, x, Hash, "#96999e"))}
        </nav>
        <button
          className="season-trigger"
          title="四季主题"
          disabled={busy}
          onClick={() => {
            setError("");
            setModal("theme");
          }}
        >
          <SeasonIcon />
          {seasons[season].name}
          <small>{theme === "auto" ? "自动" : "固定"}</small>
          <ChevronRight />
        </button>
        <button
          className="account"
          onClick={() => {
            setError("");
            setModal("account");
          }}
        >
          {api && online ? <CloudCheck /> : <Cloud />}
          <span>
            {remote ? remote.user : "连接 CalDAV"}
            <small>
              {remote
                ? conflict
                  ? "需要处理冲突"
                  : pending
                    ? pending + " 项待同步"
                    : !online
                      ? "离线 · 已缓存"
                      : api
                        ? "Radicale · 自动同步"
                        : "已缓存 · 点击登录"
                : "当前使用本地清单"}
            </small>
          </span>
          <Settings2 />
        </button>
      </aside>
      <main>
        <div className="content">
          <header>
            <button
              className="menuBtn"
              title="打开侧栏"
              onClick={() => setSide(true)}
            >
              <Menu />
            </button>
            <h1>{title}</h1>
            <span className="count">{items.length}</span>
            <div className="tools">
              {remote && (
                <button title="立即同步" disabled={busy} onClick={refresh}>
                  {pending > 0 && <small>{pending}</small>}
                  <RefreshCw className={busy ? "spin" : ""} />
                </button>
              )}
              {popup(
                "排序",
                ArrowUpDown,
                ["截止日期", "优先级", "清单"],
                sort,
                setSort,
              )}
              {popup(
                "筛选",
                SlidersHorizontal,
                ["全部优先级", ...Object.values(priorities)],
                filter,
                setFilter,
              )}
            </div>
          </header>
          {!query && (view === 0 || view === 1) && (
            <div className="hero">
              <strong>
                {date.getMonth() + 1}月{date.getDate()}日
                <span>星期{"日一二三四五六"[date.getDay()]}</span>
              </strong>
              <div>
                今日已完成 {done} / {daily.length} 项任务
              </div>
              <div className="track">
                <div
                  style={{ width: (100 * done) / (daily.length || 1) + "%" }}
                />
              </div>
            </div>
          )}
          {remote && !modal && (conflict || !api || !online || pending > 0) && (
            <button
              className="syncInfo"
              onClick={() => {
                setError("");
                setModal("account");
              }}
            >
              <Cloud />
              {conflict
                ? "有同步冲突，点击处理"
                : !online
                  ? "离线模式"
                  : !api
                    ? "点击输入密码以恢复同步"
                    : busy
                      ? "同步中…"
                      : "已保存到本地"}
              {pending > 0 ? " · " + pending + " 项待同步" : ""}
              <ChevronRight />
            </button>
          )}
          {error && !modal && (
            <div className="error" role="alert">
              {error}
              <button onClick={() => setError("")}>
                <X />
              </button>
            </div>
          )}
          {query ? (
            <div className="query">
              {query}
              <button onClick={() => setQuery("")}>
                <X />
              </button>
            </div>
          ) : (
            view !== 4 &&
            lists.length > 0 && (
              <form
                className="quick"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (quick.trim()) save(fresh());
                  else open(fresh());
                }}
              >
                <button
                  type="button"
                  title="新建任务"
                  aria-label="新建任务"
                  disabled={busy}
                  onClick={() => open(fresh())}
                >
                  <Plus size={22} />
                </button>
                <input
                  ref={input}
                  value={quick}
                  onChange={(e) => setQuick(e.target.value)}
                  placeholder="添加任务"
                  aria-label="添加任务"
                />
                {quick && (
                  <button disabled={busy} title="快速保存">
                    <CornerDownLeft />
                  </button>
                )}
                <button
                  type="button"
                  className="attributes"
                  title="设置任务属性"
                  disabled={busy}
                  onClick={() => open(fresh())}
                >
                  <SlidersHorizontal />
                  设置属性
                </button>
              </form>
            )
          )}
          {[...groups].map(([name, group]) => (
            <section key={name}>
              <button
                className={"group " + (name === "已逾期" ? "red" : "")}
                onClick={() =>
                  setCollapsed({ ...collapsed, [name]: !collapsed[name] })
                }
              >
                {collapsed[name] ? <ChevronRight /> : <ChevronDown />}
                {name}
                <small>{group.length}</small>
              </button>
              {!collapsed[name] && group.map((t) => row(t))}
            </section>
          ))}
          {!items.length && (
            <div className="empty">
              <Inbox size={38} />
              {query ? (
                "没找到相关任务"
              ) : lists.length ? (
                "暂无任务"
              ) : (
                <>
                  <strong>还没有清单</strong>
                  <div className="first-actions">
                    {!remote && (
                      <button
                        className="primary"
                        onClick={() => setModal("account")}
                      >
                        <Cloud />
                        连接 CalDAV
                      </button>
                    )}
                    {!data.direct && (
                      <button
                        className={remote ? "primary" : ""}
                        onClick={() => {
                          setManaged(null);
                          setModal("list");
                        }}
                      >
                        <Plus />
                        {remote ? "新建清单" : "新建本地清单"}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </main>
      {modal === "theme" && (
        <Modal title="四季主题" close={close}>
          <button
            className="theme-auto"
            aria-pressed={theme === "auto"}
            onClick={() => chooseTheme("auto")}
          >
            <CalendarSync />
            <span>
              跟随季节
              <small>按本地日期切换，当前为{seasons[currentSeason].name}</small>
            </span>
            {theme === "auto" && <Check />}
          </button>
          <div className="theme-grid">
            {Object.entries(seasons).map(([id, info]) => (
              <button
                className="season-card"
                key={id}
                data-season={id}
                aria-pressed={theme === id}
                onClick={() => chooseTheme(id)}
              >
                <span className="season-preview" />
                <span className="season-label">
                  {info.name}
                  {theme === id && <Check />}
                  <small>{info.months}</small>
                </span>
              </button>
            ))}
          </div>
          {error && <p className="red">{error}</p>}
        </Modal>
      )}
      {modal === "task" && (
        <Modal
          title={
            existing ? "任务详情" : edit.parent ? "新建子任务" : "新建任务"
          }
          close={close}
        >
          <form
            className="task-editor"
            onSubmit={(e) => {
              e.preventDefault();
              save(
                {
                  ...edit,
                  title: edit.title.trim(),
                  tags: [
                    ...new Set(edit.tags.map((x) => x.trim()).filter(Boolean)),
                  ],
                },
                false,
                existing ? [] : childNames.map((s) => s.trim()).filter(Boolean),
              );
            }}
          >
            <fieldset disabled={busy || edit.readonly}>
              <input
                aria-label="任务名称"
                placeholder="任务名称"
                autoFocus
                required
                value={edit.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
              <textarea
                rows="2"
                aria-label="备注"
                placeholder="添加备注"
                value={edit.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
              <div className="grid">
                <label>
                  清单
                  <select
                    disabled={!!edit.parent || existing}
                    value={edit.list}
                    onChange={(e) => patch({ list: e.target.value })}
                  >
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  优先级
                  <select
                    value={level(edit.priority)}
                    onChange={(e) =>
                      patch({ priority: Number(e.target.value) })
                    }
                  >
                    {Object.entries(priorities).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  开始日期
                  <input
                    type="date"
                    max={edit.due || undefined}
                    value={edit.start || ""}
                    onChange={(e) =>
                      patch({
                        start: e.target.value,
                        startTime: e.target.value
                          ? edit.startTime || (edit.dueTime ? "00:00" : "")
                          : "",
                      })
                    }
                  />
                </label>
                <label>
                  开始时间
                  <input
                    type="time"
                    value={edit.startTime || ""}
                    onChange={(e) =>
                      patch({
                        startTime: e.target.value,
                        start: edit.start || day,
                      })
                    }
                  />
                </label>
                <label>
                  截止日期
                  <input
                    type="date"
                    required={!!edit.repeat}
                    value={edit.due}
                    min={edit.start || undefined}
                    onChange={(e) =>
                      patch({
                        due: e.target.value,
                        dueTime: e.target.value ? edit.dueTime : "",
                      })
                    }
                  />
                </label>
                <label>
                  截止时间
                  <input
                    type="time"
                    value={edit.dueTime || ""}
                    onChange={(e) =>
                      patch({
                        dueTime: e.target.value,
                        due: edit.due || (edit.start > day ? edit.start : day),
                        startTime:
                          edit.start && e.target.value && !edit.startTime
                            ? "00:00"
                            : edit.startTime,
                      })
                    }
                  />
                </label>
                <label>
                  重复
                  <select
                    value={edit.repeat}
                    onChange={(e) =>
                      patch({
                        repeat: e.target.value,
                        due: edit.due || (edit.start > day ? edit.start : day),
                      })
                    }
                  >
                    <option value="">不重复</option>
                    {Object.entries(repeats).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {!existing && (
                  <label>
                    父任务
                    <select
                      value={edit.parent}
                      onChange={(e) => patch({ parent: e.target.value })}
                    >
                      <option value="">无父任务</option>
                      {tasks
                        .filter(
                          (t) =>
                            t.list === edit.list &&
                            (!t.done || t.id === edit.parent),
                        )
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
              <label>
                标签
                <input
                  value={edit.tags.join(",")}
                  placeholder="多个标签以逗号分隔"
                  onChange={(e) =>
                    patch({ tags: e.target.value.split(/[,，]/) })
                  }
                />
              </label>
              {tags.length > 0 && (
                <div className="tag-options" aria-label="已有标签">
                  {tags.map((name) => {
                    const selected = edit.tags.some((x) => x.trim() === name);
                    return (
                      <button
                        type="button"
                        key={name}
                        aria-pressed={selected}
                        onClick={() => {
                          const rest = edit.tags
                            .map((t) => t.trim())
                            .filter((t) => t && t !== name);
                          patch({ tags: selected ? rest : [...rest, name] });
                        }}
                      >
                        {selected ? <Check /> : <Hash />}
                        {name}
                      </button>
                    );
                  })}
                </div>
              )}
              {edit.repeat && (
                <small>勾选完成后，截止日期将推进到下一期。</small>
              )}
              {!existing && (
                <div className="draft-children">
                  {childNames.map((title, i) => (
                    <div key={i}>
                      <input
                        aria-label={"子任务 " + (i + 1)}
                        placeholder="子任务名称"
                        autoFocus
                        value={title}
                        onChange={(e) =>
                          setChildNames(
                            childNames.map((text, n) =>
                              i === n ? e.target.value : text,
                            ),
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            if (title.trim())
                              setChildNames([...childNames, ""]);
                          }
                        }}
                      />
                      <button
                        type="button"
                        aria-label="移除子任务"
                        onClick={() =>
                          setChildNames(childNames.filter((_, n) => n !== i))
                        }
                      >
                        <X />
                      </button>
                    </div>
                  ))}
                  <button
                    className="accent-text"
                    type="button"
                    onClick={() => setChildNames([...childNames, ""])}
                  >
                    <Plus />
                    添加子任务
                  </button>
                </div>
              )}
              {existing && lists.length > 1 && (
                <button type="button" onClick={startMove}>
                  <FolderInput />
                  移动到其他清单
                </button>
              )}
              {existing && (
                <button
                  type="button"
                  className="accent-text"
                  onClick={() => {
                    if (
                      JSON.stringify(tasks.find((t) => equal(t, edit))) !==
                      JSON.stringify(edit)
                    )
                      return setError("请先保存当前任务的更改");
                    open(fresh(edit));
                  }}
                >
                  <Plus />
                  添加子任务
                </button>
              )}
            </fieldset>
            {edit.readonly && (
              <p>此任务包含复杂日程或缺少版本信息，仅支持查看。</p>
            )}
            {error && <p className="red">{error}</p>}
            <footer>
              {existing && !edit.readonly && (
                <button
                  className="red"
                  type="button"
                  title="删除任务"
                  disabled={busy}
                  onClick={() => save(edit, true)}
                >
                  <Trash2 />
                  删除任务
                </button>
              )}
              <button type="button" onClick={close}>
                取消
              </button>
              {!edit.readonly && (
                <button className="primary" disabled={busy}>
                  {existing ? "保存" : "创建任务"}
                </button>
              )}
            </footer>
          </form>
        </Modal>
      )}
      {modal === "move" && (
        <Modal title="移动任务" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              finishMove();
            }}
          >
            <p>
              {moving[0].id !== edit.id
                ? "你选择的是子任务，将连同根任务和同组子任务一起移动。"
                : ""}
              将「{moving[0].title}」
              {moving.length > 1
                ? "和 " + (moving.length - 1) + " 个子任务"
                : ""}
              从「{list(edit.list)?.name}」移至
            </p>
            <select
              required
              aria-label="目标清单"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              <option value="">选择目标清单</option>
              {lists
                .filter((l) => l.id !== edit.list && !l.missing)
                .map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
            {remote && (
              <small>移动会立即更改服务器，请先登录并同步两个清单。</small>
            )}
            {error && <p className="red">{error}</p>}
            <footer>
              <button type="button" disabled={busy} onClick={() => open(edit)}>
                返回
              </button>
              <button className="primary" disabled={busy || !destination}>
                确认移动
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {modal === "removeList" && (
        <Modal title="删除清单" close={close}>
          <p>
            将永久删除「{managed.name}」及其中的{" "}
            {tasks.filter((t) => t.list === managed.id).length}{" "}
            项任务（含已完成任务和子任务）。
          </p>
          <p>
            {remote && !managed.pending
              ? "这会删除 Radicale 上的整个日历集合，并影响其他同步设备。" +
                (data.direct ? "删除后将返回本地清单。" : "")
              : managed.pending
                ? "尚未同步的清单和相关改动将从本机移除。"
                : "此操作无法撤销。"}
          </p>
          {error && <p className="red">{error}</p>}
          <footer>
            <button
              disabled={busy}
              onClick={() => {
                setError("");
                setModal("list");
              }}
            >
              取消
            </button>
            <button disabled={busy} className="danger" onClick={removeList}>
              确认删除清单
            </button>
          </footer>
        </Modal>
      )}
      {modal === "list" && (
        <Modal title={managed ? "管理清单" : "新建清单"} close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const name = form.get("name").trim(),
                color = form.get("color");
              if (!name) return setError("请填写清单名称");
              if (lists.some((l) => l.id !== managed?.id && l.name === name))
                return setError("此名称已经使用，请更换清单名称。");
              run(async () => {
                if (managed) {
                  await update(editList(data, managed, name, color, !!remote));
                } else {
                  const l = {
                    id: remote ? new URL(uid() + "/", data.home).href : uid(),
                    name,
                    color,
                    pending: !!remote,
                  };
                  await update({ ...data, lists: [...lists, l] });
                  go(l.id);
                }
                setModal("");
              });
            }}
          >
            <label>
              清单名称
              <input
                name="name"
                required
                autoFocus
                placeholder="清单名称"
                defaultValue={managed?.name}
              />
            </label>
            <div className="palette" role="radiogroup" aria-label="清单颜色">
              {[
                ...new Set([...colors, ...(managed ? [managed.color] : [])]),
              ].map((c) => (
                <input
                  key={c}
                  name="color"
                  aria-label={c}
                  type="radio"
                  value={c}
                  defaultChecked={c === (managed?.color || colors[0])}
                  style={{ background: c }}
                />
              ))}
            </div>
            {managed && (
              <small>
                {remote ? "Radicale" : "本地清单"} ·{" "}
                {tasks.filter((t) => t.list === managed.id).length}{" "}
                项任务（含已完成）
              </small>
            )}
            {managed?.original && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await update(
                      editList(
                        data,
                        managed,
                        managed.original.name,
                        managed.original.color,
                        true,
                      ),
                    );
                    setModal("");
                  })
                }
              >
                撤销待同步的清单修改
              </button>
            )}
            {error && <p className="red">{error}</p>}
            <footer>
              {managed && (
                <button
                  type="button"
                  className="red"
                  disabled={busy}
                  onClick={() => {
                    setError("");
                    setModal("removeList");
                  }}
                >
                  <Trash2 />
                  删除清单
                </button>
              )}
              <button type="button" onClick={close}>
                取消
              </button>
              <button className="primary" disabled={busy}>
                {managed ? "保存" : "创建"}
              </button>
            </footer>
          </form>
        </Modal>
      )}
      {modal === "account" && (
        <Modal title="CalDAV 同步" close={close}>
          {remote && (
            <>
              <p>
                {remote.user} · {remote.url}
              </p>
              <p>
                清单和任务已缓存在此浏览器。
                {pending
                  ? "还有 " + pending + " 项改动待同步。"
                  : "没有待上传的改动。"}
              </p>
              {conflict && (
                <div className="conflict">
                  <strong>同步冲突 · {conflict.task.title}</strong>
                  <p>
                    本地 → {conflict.remove ? "删除" : describe(conflict.task)}
                  </p>
                  <p>
                    远端 →{" "}
                    {conflict.server ? describe(conflict.server) : "已删除"}
                  </p>
                  <footer>
                    {[false, true].map((local) => (
                      <button
                        key={String(local)}
                        disabled={
                          busy ||
                          (local &&
                            (!conflict.listExists || conflict.server?.readonly))
                        }
                        onClick={() =>
                          run(async () => {
                            if (
                              !confirm(
                                local
                                  ? "用本地改动更新远端？"
                                  : "放弃此项本地改动，使用远端版本？",
                              )
                            )
                              return;
                            await update(settle(data, conflict, local));
                            setModal("");
                          })
                        }
                      >
                        {local ? "保留本地" : "使用远端"}
                      </button>
                    ))}
                  </footer>
                </div>
              )}
            </>
          )}
          {!api ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const credentials = Object.fromEntries(
                  new FormData(e.currentTarget),
                );
                run(async () => {
                  const next = client(credentials);
                  const account = await createAccount(
                    credentials,
                    credentials.remember === "yes",
                  );
                  const cache = remote
                    ? await sync(next, data)
                    : await next.read();
                  await store({
                    account,
                    cache,
                  });
                  setApi(next);
                  setRetry(false);
                  if (!remote) {
                    go(0);
                    setQuick("");
                  }
                  setModal("");
                });
              }}
            >
              {!remote && (
                <p>
                  连接后会在此浏览器缓存 Radicale
                  数据。原有本地清单单独保存，不会上传。
                </p>
              )}
              <label hidden={!!remote}>
                服务或用户目录地址
                <input
                  type="url"
                  name="url"
                  defaultValue={remote?.url}
                  readOnly={!!remote}
                  placeholder="https://dav.example.com/user/"
                  required
                  autoFocus={!remote}
                />
              </label>
              <label hidden={!!remote}>
                用户名
                <input
                  name="user"
                  defaultValue={remote?.user}
                  readOnly={!!remote}
                  autoComplete="username"
                  required
                />
              </label>
              <label>
                密码
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  autoFocus={!!remote}
                />
              </label>
              <label className="remember">
                <input
                  type="checkbox"
                  name="remember"
                  value="yes"
                  defaultChecked={canRemember()}
                  disabled={!canRemember()}
                />
                在此浏览器记住登录
              </label>
              <small>
                {canRemember()
                  ? "勾选后将在此浏览器保存加密凭据，重新打开时自动同步。共用设备请取消勾选。"
                  : "当前环境不支持保存登录，本次登录仅在此页面有效。"}
              </small>
              <footer>
                <button type="button" onClick={close}>
                  取消
                </button>
                <button className="primary" disabled={busy}>
                  {busy ? "同步中…" : remote ? "登录并同步" : "连接"}
                </button>
              </footer>
            </form>
          ) : (
            <>
              <p>
                {remote.login
                  ? "已记住登录，重新打开时自动同步。"
                  : "本次登录仅在当前页面有效。"}
                退出登录后仍保留任务和待同步改动。
              </p>
              <footer>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await signOut();
                      setModal("");
                    })
                  }
                >
                  {remote.login ? "退出并忘记登录" : "退出登录"}
                </button>
                {!conflict && (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => {
                      setModal("");
                      refresh();
                    }}
                  >
                    立即同步
                  </button>
                )}
              </footer>
            </>
          )}
          {error && <p className="red">{error}</p>}
          {remote && (
            <button
              className="forget"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (
                    !confirm(
                      (pending ? "将放弃 " + pending + " 项未同步改动。" : "") +
                        "确认清除此账号的本地缓存并返回本地清单？服务器数据不变。",
                    )
                  )
                    return;
                  await store({ account: null, cache: null });
                  setApi(null);
                  go(0);
                  setQuick("");
                  setEdit(null);
                  setModal("");
                })
              }
            >
              清除此账号缓存并断开
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}
function describe(t) {
  return [
    t.title,
    t.done ? "已完成" : "未完成",
    t.start,
    t.startTime,
    t.due,
    t.dueTime,
    t.notes,
    t.tags.join(", "),
    priorities[level(t.priority)],
    repeats[t.repeat],
  ]
    .filter(Boolean)
    .join(" · ");
}
const root = createRoot(document.getElementById("root"));
workspace()
  .then(async (initial) => {
    let restored = null,
      restoreError = "";
    try {
      restored = await restoreClient(initial.account, client);
    } catch {
      restoreError =
        "无法恢复已保存的登录，请重新输入密码。任务和待同步改动已保留。";
    }
    root.render(
      <App initial={initial} restored={restored} restoreError={restoreError} />,
    );
  })
  .catch((e) =>
    root.render(
      <p role="alert">无法打开本地缓存，请检查浏览器存储权限。{e.message}</p>,
    ),
  );
if (
  import.meta.env.PROD &&
  window.location?.protocol !== "file:" &&
  navigator.serviceWorker
)
  navigator.serviceWorker.register("./sw.js").catch(console.warn);
