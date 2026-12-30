# Tasks Web

面向 Radicale 的纯前端 CalDAV 任务客户端。浏览器直接连接服务器，任务、账号地址和待同步改动保存在当前浏览器，可在此浏览器记住登录并自动恢复同步。

## 部署

把 `dist/` 里的文件原样放到静态托管服务。本例假设网页为 `https://tasks.example.com/`，Radicale 用户目录为 `https://dav.example.com/alice/`。支持部署到子目录，保留末尾的斜杠。使用 HTTPS 或 localhost，确保浏览器能启用 Service Worker。生产版首次加载并完成缓存后，可以断网重新打开应用。开发模式不注册 Service Worker。

直接打开 `dist/Tasks.html` 可体验本地清单。文件页面的来源和存储行为因浏览器而异，跨域同步请通过固定的 HTTPS 网页地址使用。

开发环境使用 Node.js 22.12+ 或 24。

```sh
npm ci
npm run dev
```

执行 `npm run build` 生成静态文件，`npm start` 预览生产构建，`npm test` 重新构建并测试。部署后无需 Node.js 或 Python。

## Telegram Bot（`telegram/`）

使用 `npm run bot` 启动私人 Telegram 任务客户端，支持清单和任务管理、离线队列、冲突处理、到期和提前提醒。连接与 Web / TUI 相同的 Radicale 清单即可接收跨端任务提醒。需要单独运行常驻进程，不包含在静态网页构建中。详见 [配置、命令、提醒规则和常驻运行](telegram/README.md)。

## 终端客户端（`tui/`）

在仓库根目录执行 `npm ci`（含开发依赖 `linkedom`）后运行 `npm run tui`，无需启动 Web 服务。首次启动按 `L` 新建清单，输入名称后按两次回车保存；或按 `u` 连接 Radicale。按 `?` 查看快捷键。

本地清单、远端缓存、待同步操作和主题保存在 `${XDG_DATA_HOME:-$HOME/.local/share}/tasks-tui/tasks.json`。旧版 TUI 的本地清单会自动读取。任务数据未加密，不与浏览器共享存储，连接服务器不会上传本地清单。登录默认只对当前进程有效，可选用 Linux Secret Service（需 `secret-tool` 和可用的系统密钥环）记住登录。密码不写入 JSON，建议使用 HTTPS。

连接已有的 Radicale 清单（Bash 示例）：

```bash
read -rsp 'CalDAV 密码: ' dav_password; echo
TASKS_URL=https://dav.example.com/alice/ TASKS_USER=alice TASKS_PASSWORD="$dav_password" npm run tui
unset dav_password
```

登录后在主界面约每分钟同步一次，修改后会尽快同步。网络中断、退出登录或重启后仍可查看缓存并继续编辑。`r` 立即同步，`u` 处理冲突、重新登录或清除缓存并返回本地。清除缓存会丢弃尚未同步的改动。`R` 从磁盘重新载入其他实例的更改。远端删除清单和移动整组任务需要联网，保护规则与 Web 版相同。

| 快捷键                         | 操作                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------- |
| `1`–`5`、`v`                   | 全部待办、今天、未来 7 天、重要、已完成；导航到清单和标签                                       |
| `↑/↓` 或 `j/k`、`←/→` 或 `Tab` | 选择任务或菜单项；切换清单                                                                      |
| `/`、`s`、`f`、`g`             | 全局搜索、分组排序、优先级筛选、折叠分组                                                        |
| `n`、`a`、`Enter`              | 快速添加（输入中按 Tab 设置属性）、完整新建、编辑详情。上下选择字段，回车修改，最后选择「保存」 |
| `i`、`e`、`t`、`p`、空格、`d`  | 阅读完整内容、改名、截止日期、优先级、完成、删除                                                |
| `c`、`x`、`m`                  | 新建子任务、展开子任务、移动整组                                                                |
| `L`、`l`、`T`                  | 新建清单、管理清单、切换四季配色                                                                |
| `Esc`、`Ctrl+U`、`q`           | 返回或清除搜索、清空输入、退出主界面                                                            |

日期格式为 `YYYY-MM-DD`，可加 ` HH:MM`。备注用 `\n` 表示换行。输入标签时使用中文或英文逗号分隔。

## 跨域配置

将以下内容合并到 Radicale 的 [headers 配置](https://radicale.org/v3.html#configuration-headers)。将示例中的网页来源换成实际协议、域名及非默认端口，不包含路径或末尾斜杠。若已在反向代理配置 CORS，请只在一处设置这些头。

```ini
[headers]
Access-Control-Allow-Origin = https://tasks.example.com
Access-Control-Allow-Methods = OPTIONS, PROPFIND, PROPPATCH, REPORT, PUT, DELETE, MKCALENDAR, MOVE
Access-Control-Allow-Headers = Authorization, Content-Type, Depth, If-Match, If-None-Match, Cache-Control, Pragma, Destination, Overwrite
Access-Control-Max-Age = 600
```

若由 Nginx 管理 CORS，在原有 Radicale 代理位置替换以下两行。保留原有允许来源和 OPTIONS 预检处理。请确保中间代理允许 PROPPATCH、MOVE，并向 Radicale 传递 Destination、Overwrite 和外部 Host。

```nginx
add_header Access-Control-Allow-Methods "GET, HEAD, OPTIONS, PROPFIND, PROPPATCH, REPORT, PUT, DELETE, MKCALENDAR, MOVE" always;
add_header Access-Control-Allow-Headers "Authorization, Content-Type, Depth, If-Match, If-None-Match, Cache-Control, Pragma, Destination, Overwrite" always;
```

浏览器会先发送不带账号密码的 OPTIONS 预检。确保代理和认证层允许预检通过，实际 CalDAV 请求仍需认证。错误响应也应带上允许来源的响应头，以便网页识别 401 和 412。可用以下命令检查预检结果是否为 2xx 并包含上述允许来源、方法和请求头。

```sh
curl -i -X OPTIONS 'https://dav.example.com/alice/' \
  -H 'Origin: https://tasks.example.com' \
  -H 'Access-Control-Request-Method: REPORT' \
  -H 'Access-Control-Request-Headers: authorization,content-type,depth'
```

## 连接与离线使用

首次打开时清单和任务均为空，可直接连接 CalDAV 或新建本地清单。构建产物不包含测试数据。升级会保留浏览器已有的数据，包括旧版本已保存的示例任务。

1. 在侧栏点击「连接 CalDAV」，填入最终的 HTTPS 服务地址、用户名和密码。使用 HTTP Basic 认证，不发送浏览器 Cookie，不跟随重定向。指定单日历 URL 时只显示该清单，指定用户目录时可新建清单。
2. 首次连接需要联网。登录后缓存账号的清单、任务原文和版本信息。独立的本地清单不会上传。首次使用会读取同一来源下旧版的本地清单。
3. 任务编辑和清单名称、颜色修改先将界面数据和待同步队列一起写入 IndexedDB。没有 IndexedDB 接口时使用 localStorage。页面打开、已登录且网络可用时，自动上传改动并定期拉取。编辑窗口打开时暂停定时同步。网络恢复后会重试，也可以点击右上角的同步按钮。
4. 刷新后直接显示缓存，仍可离线增删改。如已记住登录，联网后会自动恢复同步。关闭页面后不会在后台上传。应用一次缓存一个账号，在共享设备上使用后可在账号面板清除缓存。清除前先确认没有待同步改动。任务内容未加密，清除浏览器站点数据也会清除未上传任务。
5. 远端修改使用 ETag 检测。出现冲突时点击提示，对照版本后选择「使用远端」或「保留本地」。服务器删除整个清单或任务只读时仅可选远端，请先复制需要保留的内容。建议在一个标签页中编辑。

## 记住登录

- 升级后再输入一次密码，保留默认勾选的「在此浏览器记住登录」。下次使用同一个浏览器配置和网页来源打开应用时，会自动恢复登录。网络暂时不可用时保留凭据。收到 HTTP 401 后清除失效凭据，待同步改动仍然保留。
- 使用 HTTPS 或 localhost。应用通过 Web Crypto 生成不可导出的 AES-GCM 密钥，将密钥和加密凭据保存在 IndexedDB。若浏览器没有这些接口，只支持当前页面登录，不向 localStorage 写入密码。
- 当前浏览器中的同源代码可以使用该密钥恢复登录。请只在个人设备和可信站点上启用此选项。共享设备上请取消勾选，使用后清除账号缓存。
- 在侧栏点击账号，选择「退出并忘记登录」即可移除凭据并保留任务。已打开的其他标签页可能仍有内存中的登录信息，请一并关闭。若同时需要移除任务数据，请先完成同步，再选择「清除此账号缓存并断开」。

## 清单管理

- 侧栏「我的清单」旁的加号用于创建清单。每个清单右侧的「⋯」可修改名称、颜色或删除。修改会在本机保存，联网登录后同步到 Radicale。如果另一台设备也修改了名称或颜色，可先撤销本机待同步修改，再同步。
- 删除清单会删除其中所有父任务、子任务和已完成任务。删除已同步的远端清单需要在线登录并先同步此清单。确认后会核对集合成员和版本，发现未显示的日程、内容变化或无法确认版本时会停止。通过单日历地址登录时，删除该清单后会返回本地模式。
- 在「任务详情」点「移动到其他清单」，选择目标后确认。移动保留原有父子关系，从任意子任务发起时也会移动整组任务，包括根任务、同级任务和所有后代。
- 本地移动可离线完成。Radicale 移动需要联网登录，且来源与目标清单均已同步。每项任务各发一次 MOVE。中途失败会尝试逆序移回已成功的任务。网络中断时服务器状态可能不确定，请先同步并检查两个清单再重试。

## 四季主题

默认根据设备本地日期自动切换。3–5 月为春日樱花，6–8 月为夏日海湾，9–11 月为秋日山林，12–2 月为冬日初雪。点击侧栏底部账号上方的季节名称，可预览并固定任一主题，选择「跟随季节」恢复自动模式。偏好仅保存在当前浏览器，无需登录，离线时也可切换。自定义清单颜色和任务优先级不受影响。

## 使用

- 按 `/` 搜索，按 `n` 聚焦快速添加，输入名称后按回车。点击左侧加号或「设置属性」打开完整的新建表单，保留已输入的名称，可设置备注、清单、优先级、起止日期和时间、重复规则、标签和父任务。已有标签可点选，也可用逗号分隔输入新标签。
- 新建时可一次填写多个子任务，保存时继承清单和截止日期、时间。也可以点击已有任务名称，在详情中继续添加子任务。点击子任务计数展开。父子关系使用同一清单中的 UID 和 RELATED-TO 保存。完成父任务不会自动完成子任务。
- 点击旗帜循环切换优先级。标签对应 CATEGORIES。
- 时间留空时使用全天日期。新建的具体时间按本地浮动时间写入。若同时设置起止日期，时间应同时填写或同时留空。可设置每天、每周、每月或每年重复。勾选时按原截止日推进一期，跳过不存在的日期，例如 1 月 31 日的下一次月度任务为 3 月 31 日。保持同一 UID，不单独记录每期历史，也不重置子任务。
- 支持 VTODO，不显示 VEVENT 日程。复杂重复、带例外实例及部分特殊时间规则仅供查看。带具体时间的远端任务按原始日期和时间显示，不做时区换算。暂不提供系统提醒。

## 验证范围

自动化测试覆盖模拟 CalDAV 请求、离线队列、冲突处理、缓存恢复、静态资源缓存和模拟 DOM 交互。缓存恢复测试覆盖 localStorage 回退路径和模拟 IndexedDB，登录测试使用真实的 Web Crypto 接口。尚未在真实浏览器验证 IndexedDB、Service Worker 和跨域 Radicale 配置。
