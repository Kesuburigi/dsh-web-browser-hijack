# 功能与实现

> 本文件描述本插件**当前具备的功能及其实现方式**（不是版本变更流水）。

## 1. 劫持 `dsh web` 启动时自动打开的浏览器

- **功能**：当 `dsh web` 以「自动打开浏览器」模式启动时，不再交给系统默认浏览器，而是用你配置的浏览器可执行文件 + 自定义参数打开 Web UI 入口。
- **实现**：
  - `cordis.patch.yml` 覆盖 `@deepseek-ai/dsh-web-app` 的 `web-runtime` 行，将其 `openBrowser` 置为 `false`，关闭原生自动打开。
  - `index.js` 监听 `webserver/entry-url(baseUrl, entries)` 事件；在 `queueMicrotask` 中等待事件同步派发完成后读取 `entries`，取 `open: true` 的入口（否则取首个），用 `node:child_process.spawn` 以「浏览器路径 + URL 前参数 + URL + URL 后参数」启动。
  - 以 `detached + stdio:'ignore' + unref()` 启动，不阻塞 Host；含 token 的入口 URL 不打印到日志。

## 2. 遵循 `--no-open` 与 SSH 语义

- **功能**：`dsh web --no-open` 时不打开浏览器；SSH 会话下默认也不打开（与 DSH 原生一致），可用 `allowSsh` 强制打开。
- **实现**：读取 `webStartup.openBrowser`（`--no-open` 时为 `false`）决定是否处理；用 `SSH_CONNECTION`/`SSH_TTY`（经由 `launchEnvironment`）判定 SSH，命中且未开 `allowSsh` 则跳过。

## 3. 独立设置页「浏览器劫持」

- **功能**：在「设置」面板左侧导航新增一页「浏览器劫持」，可编辑四项：浏览器路径、URL 前参数、URL 后参数、SSH 下是否打开。

## 4. 原生选择 `.exe`

- **功能**：设置页「浏览…」弹出 Windows 原生文件选择对话框，选中后回填 `.exe` 绝对路径。
- **实现**：Host 注册本地路由 `GET /web-browser-hijack/pick-exe`（`kind: exact`、`auth: 'anonymous'`），内部以 `powershell.exe -NoProfile -STA` 调 `System.Windows.Forms.OpenFileDialog`（过滤 `*.exe`）取路径，返回 JSON `{ ok, path }`；仅 Windows 可用，其它平台返回 `{ ok:false }`。

## 5. 参数分词与失败回退

- **功能**：前/后参数串按空格分词，支持单/双引号包裹含空格的值（如 `--profile-directory="Profile 1"` 不会被拆断）。
- **实现**：字符扫描分词器 `fen1Ci2Can1Shu4`；浏览器路径留空或启动失败时，自动回退系统默认浏览器（Windows `rundll32 url.dll,FileProtocolHandler`、macOS `open`、Linux `xdg-open`）。

## 6. 配置持久化

- **功能**：四项配置修改后持久保存，下次启动生效。
- **实现**：配置字段均为 schemastery `.volatile()`，由 `dsh-settings` 投影并持久化到用户层 patch（profile 或 harness home patch）。

## 7. 多语言

- **功能**：界面文案支持中文 / 英文。
- **实现**：文案放在 `locale/zh.json`、`locale/en.json`，客户端用 `ctx.locale` 注册并绑定命名空间。

## 兼容性

- `engines.dsh: >=0.2.2-rc.2 <0.4.0`，已在 `0.4.0-rc.1` 上**实测可用**。依据：`webStartup` / `--no-open` 与 `webserver/entry-url` 的 `entries { label, url, open }` 自 `0.2.2-rc.2` 起稳定。
