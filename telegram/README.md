# Tasks Telegram

个人 Telegram Bot，使用 Node.js 22.12+ 或 24 和 [Telegram Bot API 长轮询](https://core.telegram.org/bots/api#getupdates)，无需公网入口。每个实例只服务一个 Telegram 用户，拒绝群组、其他用户和转发消息。每个 Token 只运行一个实例，不能同时使用 Webhook。

## 配置

1. 在 Telegram 的 [@BotFather](https://t.me/BotFather) 执行 `/newbot`，保存 Token。用自己的账号私聊新 Bot，发送 `/start`。
2. 设置自己的 Telegram **数字用户 ID**（不是用户名）。如果不知道，可在启动前用下方命令查看刚才 `/start` 的发送者。核对用户名和消息时间，不要直接信任首个用户。
3. 推荐将凭据放在仓库之外，只允许当前用户读取。不要将 Token 或 CalDAV 密码发给 Bot、写入代码或提交 Git。

```bash
# 可选：一次性查询 ID（Bash，在启动 Bot 前运行）
read -rsp 'Bot token: ' TELEGRAM_BOT_TOKEN; echo
TELEGRAM_BOT_TOKEN="$TELEGRAM_BOT_TOKEN" node --input-type=module -e '
const r=await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/getUpdates`).then(r=>r.json());
for(const {message:m} of r.result || []) if(m?.chat.type==="private" && m.text==="/start") console.log(m.from.id,m.from.username,new Date(m.date*1000));'
unset TELEGRAM_BOT_TOKEN
```

```bash
mkdir -p ~/.config/tasks
(umask 077; touch ~/.config/tasks/telegram.env)
chmod 600 ~/.config/tasks/telegram.env
${EDITOR:-vi} ~/.config/tasks/telegram.env
```

配置文件示例：

```dotenv
TELEGRAM_BOT_TOKEN=123456789:replace_me
TELEGRAM_USER_ID=123456789
TZ=Asia/Shanghai
# 下面三项一起配置，或一起省略以使用独立本地清单
TASKS_URL=https://dav.example.com/alice/
TASKS_USER=alice
TASKS_PASSWORD="replace_me"
```

在仓库根目录运行：

```bash
npm ci  # 需要包含 linkedom 开发依赖
node --env-file="$HOME/.config/tasks/telegram.env" telegram/index.js
# 如果已通过环境变量配置，也可直接 npm run bot
```

再次发送 `/start`。若使用本地模式，先在 `/lists` 中新增清单，输入名称后按「保存」。要接收 **Web 或 TUI** 中的任务提醒，三端必须使用同一个 Radicale 账号和清单，并完成同步；本地模式之间不共享数据。登录、退出、冲突处理、清除缓存均在 `/account`，退出后不会因重启自动登录，重新连接请选择「使用服务端配置登录」。

## 使用

首次私聊发送 `/start` 后，直接点输入框旁的「菜单」选择今天、快速添加、新建提醒等操作，无需手输命令或到 BotFather 配置。已有用户重启 Bot 后也会自动注册。Bot 使用 [setMyCommands](https://core.telegram.org/bots/api#setmycommands) 和 [setChatMenuButton](https://core.telegram.org/bots/api#setchatmenubutton)，只更新 `TELEGRAM_USER_ID` 对应私聊的命令和菜单按钮，不修改全局菜单。注册失败不影响普通命令，服务会自动重试。

主页采用双列按钮。翻页、返回和打开详情时直接更新当前菜单消息；原消息不能编辑时会发送新菜单。提醒通知独立保留。

| 命令 | 操作 |
| --- | --- |
| `/start`、`/help`、`/cancel` | 主页、帮助、取消当前操作 |
| `/tasks`、`/today`、`/week`、`/important`、`/completed` | 五种视图，支持排序、优先级筛选、折叠分组、展开子任务 |
| `/add 买牛奶`、`/new` | 快速添加、完整新建；使用当前选中的清单，否则默认第一个清单 |
| `/search 关键词` | 跨清单搜索标题、备注与标签 |
| `/lists`、`/account`、`/sync` | 清单管理、账号与冲突、手动同步 |
| `/remind` | 输入事项，再点 10 分钟、30 分钟、1 小时、2 小时后或指定日期和时间。相对时间向上取整到分钟，按到期时间提醒，不叠加全局提前量；总开关仍生效 |
| `/remind 2030-05-20 14:30 预约牙医` | 按 Bot 时区新建带截止时间的任务，遵循当前提醒设置 |
| `/reminders` | 提醒总开关、提前分钟数、全天任务提醒时间 |

在最新一条菜单中点任务，可修改标题、备注、优先级、起止日期和时间、重复、标签、子任务，也可移动整组、删除或设置单独提醒。字段较多时点「下一页」找到保存按钮。普通菜单重启后或数据变化后会失效，请重新打开；已发送提醒的操作按钮跨重启有效，任务已完成或改期时自动失效。四季主题用主页图标和名称表示。Telegram 会收到消息内容，不适合存放不希望传给 Telegram 的信息。

## 提醒规则

- 保持服务在线。默认开启，到期时通知；全天任务默认当地 09:00。可提前 0–525600 分钟，也可针对单个任务覆盖或关闭。每个到期时间发送一次，不是提前和到期各一次。仅设开始时间、没有截止日的任务不会提醒。
- 无时区的时间按 `TZ` 解释。明确标注 UTC 或可识别的 IANA TZID 的任务按其时区提醒。其他时区回退到 Bot 时区。`/reminders` 可检查当前时区。
- 提醒可直接完成、推进重复任务或延迟 10 分钟。设置与发送记录保存在 Bot 侧，不写入 CalDAV 的 VALARM。移动到其他清单后按新任务身份处理。
- 约每分钟同步，约每 15–25 秒检查提醒。网络、服务器、Telegram 限速和积压可能带来延迟。恢复后补发截止时间在过去 24 小时内的未发提醒，每轮最多 5 条。断网时依据最后缓存判断，可能提醒其他设备已完成的任务。发送成功后才记录，若发送成功但确认丢失，重试可能重复。
- 数据目录 `${XDG_DATA_HOME:-$HOME/.local/share}/tasks-telegram/<用户ID>/<Bot数字ID>.json`，包含任务明文、待同步队列、提醒偏好与轮询位置，不含登录密码或 Bot Token。更换用户、账号前请确认缓存与积压操作。

## Linux 常驻运行（可选）

将下面内容保存为 `~/.config/systemd/user/tasks-telegram.service`。替换仓库和 Node 的绝对路径（`pwd`、`command -v node`），不要与前台进程同时运行。

```ini
[Unit]
Description=Tasks Telegram Bot
After=network-online.target

[Service]
WorkingDirectory=/absolute/path/to/tasks
EnvironmentFile=%h/.config/tasks/telegram.env
ExecStart=/usr/bin/node telegram/index.js
Restart=on-failure
RestartSec=10
UMask=0077

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now tasks-telegram
journalctl --user -u tasks-telegram -f
```

用户服务在注销后是否继续运行取决于系统的用户会话设置。需要全天提醒时，请部署到常在线主机。
