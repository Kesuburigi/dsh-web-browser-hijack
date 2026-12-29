# dsh-web-browser-hijack [自用]

劫持 `dsh web` 启动时“自动打开浏览器”那一步：不再交给系统默认浏览器，改用**你指定的浏览器可执行文件**打开 Web UI，并支持在 URL 前后附加自定义命令行参数。

> Windows 优先支持并验证；macOS / Linux 回退到系统默认打开方式（`open` / `xdg-open`），尚未实测。

## 它做什么

- 设备上装了多个浏览器（或想把 DSH 固定到某个专用浏览器/便携版/不同用户配置）时，让 `dsh web` 每次都用同一个浏览器窗口打开。
- 支持“URL 前参数”和“URL 后参数”，可以传入 `--new-window`、`--incognito`、`--profile-directory="Profile 1"` 之类的浏览器参数。
- 完全跟随 DSH 原生语义：`--no-open` 启动时仍然**不打开**任何浏览器；SSH 启动默认也不打开（可用 `allowSsh` 强制）。

## 工作原理

1. DSH 的 `@deepseek-ai/dsh-web-app`（行 id `web-runtime`）在启动就绪后触发 `webserver/entry-url` 事件，各入口提供者（例如认证 Token）同步追加 `{ label, url, open }` 入口，随后 `web-app` 会让**系统默认浏览器**打开第一个 `open` 入口。
2. 本插件的 `cordis.patch.yml` 把 `web-runtime` 的 `openBrowser` 覆盖为 `false`，于是 `web-app` 不再用默认浏览器打开。
3. 本插件监听同一个 `webserver/entry-url` 事件，在 emit 同步完成后（`queueMicrotask`）读取入口 URL，用配置的浏览器可执行文件打开：`<浏览器> <前置参数...> <URL> <后置参数...>`。
4. 浏览器路径留空、或启动失败（例如路径写错/不存在）时，自动回退到系统默认浏览器，保证 Web UI 总能打开。

## 安装

在 **Plugins → 添加插件** 里选择本目录，或使用 `plugin_manager` 的 `install_bundle`（目标为本目录绝对路径）。安装后新开会话生效。

> 本插件是 Host 侧 bundle，依赖随 DSH 提供的 `@deepseek-ai/schemastery`（已在 profile 内，peerDependency 标注为可选）。

## 配置参数

安装后可在 **Plugins 页面**编辑（`.volatile()` 字段会渲染成表单并持久化到用户层），也可在 profile 的 `cordis.patch.yml` 中直接写 `config`：

| 参数          | 类型    | 默认    | 说明                                                                                                             |
| ------------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `browserPath` | string  | `""`    | 浏览器可执行文件完整路径，例如 `C:/Program Files/Google/Chrome/Application/chrome.exe`。留空则用系统默认浏览器。 |
| `argsBefore`  | string  | `""`    | 放在 URL **之前**的参数，空格分隔；含空格的值用双引号包裹。例：`--new-window --incognito`                        |
| `argsAfter`   | string  | `""`    | 放在 URL **之后**的参数，空格分隔；含空格的值用双引号包裹。例：`--profile-directory="Profile 1"`                 |
| `allowSsh`    | boolean | `false` | 通过 SSH 启动时是否仍打开浏览器（与 DSH 原生“SSH 下不自动打开”保持一致，默认关闭）。                             |

### 示例（写入 profile 的 `cordis.patch.yml`）

```yaml
- insert:
    - id: web-browser-hijack
      name: 'dsh-web-browser-hijack'
      config:
        browserPath: 'C:/Program Files/Google/Chrome/Application/chrome.exe'
        argsBefore: '--new-window'
        argsAfter: '--profile-directory="Profile 1"'
```

实际最终命令行形如：

```
"C:/Program Files/Google/Chrome/Application/chrome.exe" --new-window "http://127.0.0.1:3080/?token=..." --profile-directory="Profile 1"
```

## 限制与注意事项

- 只接管“启动时自动打开”这一次；运行中手动打开/刷新不受影响。
- `browserPath` 使用 `spawn` 直接执行，不做 shell 展开；路径含空格没问题（整体传入）。
- 若同一浏览器已有进程在运行，是否新开窗口/新标签取决于该浏览器自身行为与参数（例如 `--new-window`）。
- URL 含一次性登录 token，插件日志只打印浏览器路径，不打印 URL。
- 卸载本插件后 `web-runtime` 恢复原生行为（默认浏览器自动打开）。

## 安全说明

- **不经 shell 执行**：用 `child_process.spawn(可执行文件, 参数数组)` 直接启动，`shell` 默认为 `false`，浏览器路径与参数都作为独立 argv 传入，不拼接成 shell 命令，避免命令注入。
- **不执行任意脚本**：插件里没有 `eval` / `exec` / 动态代码，唯一的外部进程就是你配置的浏览器可执行文件——路径由你在配置里显式填写。
- **不泄露登录 token**：入口 URL 含一次性登录 token，日志只输出浏览器路径，不打印 URL。
- **不含硬编码凭据**：源码与配置无任何密钥；浏览器路径属于本地配置，不随包发布。

## 许可证

MIT，见 [LICENSE](LICENSE)。
