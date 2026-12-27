import { colors, shift, today } from "./tasks.js";

export function sample() {
  const lists = ["工作", "个人", "学习", "购物"].map((name, i) => ({
    name,
    color: colors[i],
    id: String(i),
  }));
  const tasks = [];
  function add(title, list, offset, priority = 0, tags = [], extra = {}) {
    const t = {
      title,
      list: String(list),
      due: offset == null ? "" : shift(today(), offset),
      priority,
      tags,
      id: crypto.randomUUID(),
      done: false,
      notes: "",
      repeat: "",
      ...extra,
    };
    tasks.push(t);
    return t.id;
  }
  add("提交本月报销单", 0, -1, 1, ["财务"]);
  const p = add("整理产品需求文档", 0, 0, 1, ["项目"], {
    notes: "整理评审会上收集的反馈，补充交互细节。",
  });
  add("汇总用户反馈", 0, 0, 0, [], { parent: p, done: true });
  add("补充交互说明", 0, 0, 0, [], { parent: p });
  add("同步给研发团队", 0, 0, 0, [], { parent: p });
  add("午休后散步 20 分钟", 1, 0, 0, ["健康"], { repeat: "DAILY" });
  add("阅读《设计心理学》第三章", 2, 0, 5, ["阅读"]);
  add("购买咖啡豆和燕麦奶", 3, 0);
  add("准备周会演示材料", 0, 1, 5, ["项目"]);
  add("预约牙齿检查", 1, 1, 0, ["健康"]);
  add("复习英语单词", 2, 2, 0, [], { repeat: "DAILY" });
  add("整理旅行照片", 1, null);
  add("查看团队消息", 0, 0, 0, [], { done: true });
  return { lists, tasks };
}
