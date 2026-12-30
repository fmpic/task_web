// Register only in the owner's private chat, not the bot's global scope.
const commands = [
  ["start", "🏠 任务主页"],
  ["today", "📅 今天"],
  ["add", "➕ 快速添加任务"],
  ["remind", "⏰ 新建提醒"],
  ["tasks", "全部待办"],
  ["week", "未来 7 天"],
  ["important", "重要任务"],
  ["completed", "已完成"],
  ["search", "搜索任务"],
  ["new", "新建任务并设置属性"],
  ["lists", "管理清单"],
  ["reminders", "提醒设置"],
  ["sync", "立即同步"],
  ["account", "账号与同步冲突"],
  ["cancel", "取消当前操作"],
  ["help", "使用帮助"],
].map(([command, description]) => ({ command, description }));

export async function registerMenu(call, owner) {
  const chat_id = Number(owner);
  await call("setMyCommands", { scope: { type: "chat", chat_id }, commands });
  await call("setChatMenuButton", {
    chat_id,
    menu_button: { type: "commands" },
  });
}

export async function sendPanel(call, owner, text, keyboard, messageId) {
  const body = {
    chat_id: owner,
    text,
    link_preview_options: { is_disabled: true },
    reply_markup: keyboard ? { inline_keyboard: keyboard } : undefined,
  };
  if (messageId) {
    try {
      return await call("editMessageText", { ...body, message_id: messageId });
    } catch (error) {
      // The message may have been deleted or become uneditable.
      if (error.telegram !== 400) throw error;
    }
  }
  return call("sendMessage", body);
}
