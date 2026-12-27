# Tasks Web

面向 Radicale 的纯前端 CalDAV 任务客户端。浏览器直接连接服务器，任务、账号地址和待同步改动保存在当前浏览器，密码仅在当前页面内存中使用。

## 部署

把 `dist/` 里的文件原样放到静态托管服务。本例假设网页为 `https://tasks.example.com/`，Radicale 用户目录为 `https://dav.example.com/alice/`。支持部署到子目录，保留末尾的斜杠。使用 HTTPS 或 localhost，确保浏览器能启用 Service Worker。生产版首次加载并完成缓存后，可以断网重新打开应用。开发模式不注册 Service Worker。

直接打开 `dist/Tasks.html` 可体验本地清单。文件页面的来源和存储行为因浏览器而异，跨域同步请通过固定的 HTTPS 网页地址使用。

开发环境使用 Node.js 22.12+ 或 24。

```sh
npm ci
npm run dev
```

执行 `npm run build` 生成静态文件，`npm start` 预览生产构建，`npm test` 重新构建并测试。部署后无需 Node.js 或 Python。

## 跨域配置

将以下内容合并到 Radicale 的 [headers 配置](https://radicale.org/v3.html#configuration-headers)。将示例中的网页来源换成实际协议、域名及非默认端口，不包含路径或末尾斜杠。若已在反向代理配置 CORS，请只在一处设置这些头。

```ini
[headers]
Access-Control-Allow-Origin = https://tasks.example.com
Access-Control-Allow-Methods = OPTIONS, PROPFIND, REPORT, PUT, DELETE, MKCALENDAR
Access-Control-Allow-Headers = Authorization, Content-Type, Depth, If-Match, If-None-Match, Cache-Control, Pragma
Access-Control-Max-Age = 600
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
3. 每次改动先将界面数据和待同步队列一起写入 IndexedDB。没有 IndexedDB 接口时使用 localStorage。页面打开、已登录且网络可用时，自动上传改动并定期拉取。编辑窗口打开时暂停定时同步。网络恢复后会重试，也可以点击右上角的同步按钮。
4. 刷新后直接显示缓存，仍可离线增删改。点击密码提示重新登录，继续同步。关闭页面后不会在后台上传。应用一次缓存一个账号，在共享设备上使用后可在账号面板清除缓存。清除前先确认没有待同步改动。缓存未加密，清除浏览器站点数据也会清除未上传任务。
5. 远端修改使用 ETag 检测。出现冲突时点击提示，对照版本后选择「使用远端」或「保留本地」。服务器删除整个清单或任务只读时仅可选远端，请先复制需要保留的内容。建议在一个标签页中编辑。

## 使用

- 按 `/` 搜索，按 `n` 聚焦快速添加，输入名称后按回车。点日历图标设置清单、日期、优先级、重复和标签。
- 点击任务名称编辑，保存父任务后可在详情中添加子任务。点击子任务计数展开。父子关系使用同一清单中的 UID 和 RELATED-TO 保存。完成父任务不会自动完成子任务。
- 点击旗帜循环切换优先级。标签对应 CATEGORIES。已存在的任务暂不支持跨清单移动。
- 新建任务按全天日期处理。可设置每天、每周、每月或每年重复。勾选时按原截止日推进一期，跳过不存在的日期，例如 1 月 31 日的下一次月度任务为 3 月 31 日。保持同一 UID，不单独记录每期历史，也不重置子任务。
- 支持 VTODO，不显示 VEVENT 日程。复杂重复、带例外实例及部分特殊时间规则仅供查看。带具体时间的普通任务按原始日期显示，不做时区换算。暂不提供系统提醒。

## 验证范围

自动化测试覆盖模拟 CalDAV 请求、离线队列、冲突处理、缓存恢复、静态资源缓存和模拟 DOM 交互。缓存恢复测试使用 localStorage 回退路径。尚未在真实浏览器验证 IndexedDB、Service Worker 和跨域 Radicale 配置。
