/**
 * dsh-web-browser-hijack — Host 插件。
 *
 * 目的：把 `dsh web` 启动时“用系统默认浏览器自动打开 Web UI”这一步，替换为
 * “用指定的浏览器可执行文件 + 可自定义的 URL 前/后参数”打开。
 *
 * 实现要点：
 * - DSH 的 `@deepseek-ai/dsh-web-app`（行 id `web-runtime`）在启动就绪后会触发
 *   `webserver/entry-url(baseUrl, entries)` 事件，各入口提供者（如认证 Token）同步
 *   `entries.push({ label, url, open })`；随后 `web-app` 打印入口，并对第一个
 *   `open: true` 的入口发起浏览器交接（非 SSH 环境）。
 * - 本插件的 `cordis.patch.yml` 已把 `web-runtime` 的 `openBrowser` 覆盖为 false，
 *   因此 `web-app` 不再用系统默认浏览器打开；改由本插件在该事件里接手。
 * - 事件是同步 emit；本插件在自己的监听回调里用 `queueMicrotask` 推迟到 emit 全部
 *   完成后再读取 entries，这样无论监听注册顺序如何，都能读到已被其他插件填充的完整入口。
 * - 是否打开沿用 CLI 语义：`--no-open` 时 `webStartup.openBrowser === false`，本插件同样不打开。
 * - SSH 启动默认也不打开（与 DSH 原生行为一致），可用 `allowSsh` 强制打开。
 */

import { spawn } from 'node:child_process';
import Schema from '@deepseek-ai/schemastery';

/** Cordis 插件名。 */
export const name = 'dsh-web-browser-hijack';

/** 依赖的宿主服务：监听事件需要 webServer 上下文，读取启动参数需要 webStartup。 */
export const inject = ['webServer', 'webStartup'];

/**
 * 插件配置。全部字段声明为 `.volatile()`，这样 Plugins 页面会为它们渲染可直接编辑的
 * 表单（宿主只把 volatile 字段投影为表单），并持久化到用户层 patch。
 */
export const Config = Schema.object({
  browserPath: Schema.string()
    .default('')
    .volatile()
    .description(
      '自定义浏览器可执行文件的完整路径，例如 C:/Program Files/Google/Chrome/Application/chrome.exe；留空则回退到系统默认浏览器。',
    ),
  argsBefore: Schema.string()
    .default('')
    .volatile()
    .description(
      '放在 URL 之前的额外命令行参数（空格分隔；含空格的值请用双引号包裹），例如 --new-window --incognito',
    ),
  argsAfter: Schema.string()
    .default('')
    .volatile()
    .description('放在 URL 之后的额外命令行参数（空格分隔；含空格的值请用双引号包裹）。'),
  allowSsh: Schema.boolean()
    .default(false)
    .volatile()
    .description('通过 SSH 启动 dsh web 时仍然打开浏览器（默认关闭，与 DSH 原生行为一致）。'),
});

/**
 * 读取配置值，兼容 schemastery 的 `.volatile()` 包装（Volatile 对象带 `.get()`）。
 * @param value 配置原始值（普通值或 Volatile 包装）。
 * @param fallback 缺失时的回退值。
 */
function du2Qu3Zhi2(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    const inner = value.get();
    return inner === undefined ? fallback : inner;
  }
  return value === undefined ? fallback : value;
}

/**
 * 把“空格分隔、支持单/双引号包裹”的参数串拆成数组（类似 shell 的分词）。
 * - 引号内的空格不分割参数，引号本身不进入结果：`--profile-directory="Profile 1"` -> `--profile-directory=Profile 1`
 * - 相邻片段会拼接为同一个参数；未闭合的引号按字面处理（不报错）。
 * 例如 `--new-window --profile-directory="Profile 1"` -> ['--new-window', '--profile-directory=Profile 1']
 * @param text 参数串。
 */
function fen1Ci2Can1Shu4(text) {
  const result = [];
  if (typeof text !== 'string' || text.trim() === '') return result;
  let current = '';
  let hasCurrent = false;
  let quote = null;
  for (const ch of text) {
    if (quote !== null) {
      if (ch === quote) quote = null;
      else current += ch;
      hasCurrent = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasCurrent = true;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (hasCurrent) {
        result.push(current);
        current = '';
        hasCurrent = false;
      }
      continue;
    }
    current += ch;
    hasCurrent = true;
  }
  if (hasCurrent) result.push(current);
  return result;
}

/**
 * 判断本次启动是否来自 SSH（对齐 @deepseek-ai/dsh-launch-environment 的判定：
 * 只认继承的 process 层 SSH_CONNECTION / SSH_TTY，非空即视为 SSH）。
 * @param ctx 插件上下文。
 */
function shi4Fou3Ssh(ctx) {
  const environment = ctx.get('launchEnvironment');
  const hasMarker = (name) => {
    if (environment && typeof environment.getFrom === 'function') {
      const entry = environment.getFrom(name, ['process']);
      return entry !== undefined && entry.value !== undefined && entry.value !== '';
    }
    return typeof process.env[name] === 'string' && process.env[name] !== '';
  };
  return hasMarker('SSH_CONNECTION') || hasMarker('SSH_TTY');
}

/**
 * 用系统默认方式打开 URL（Windows / macOS / Linux）。
 * @param url 入口 URL。
 */
function da3Kai3Mo4Ren4(url) {
  let program;
  let args;
  if (process.platform === 'win32') {
    program = 'rundll32.exe';
    args = ['url.dll,FileProtocolHandler', url];
  } else if (process.platform === 'darwin') {
    program = 'open';
    args = [url];
  } else {
    program = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(program, args, { detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', (error) => {
      console.error(`[dsh-web-browser-hijack] 无法打开系统默认浏览器: ${error.message}`);
    });
    child.unref();
  } catch (error) {
    console.error(`[dsh-web-browser-hijack] 无法打开系统默认浏览器: ${error.message}`);
  }
}

/**
 * 用自定义浏览器可执行文件打开 URL，参数顺序为：argsBefore... URL argsAfter...
 * 启动失败（如路径不存在）时自动回退到系统默认浏览器。
 * @param url 入口 URL。
 * @param browserPath 浏览器可执行文件路径。
 * @param argsBefore URL 之前的参数串。
 * @param argsAfter URL 之后的参数串。
 */
function da3Kai3Zi4Ding4Yi4(url, browserPath, argsBefore, argsAfter) {
  const args = [...fen1Ci2Can1Shu4(argsBefore), url, ...fen1Ci2Can1Shu4(argsAfter)];
  let child;
  try {
    child = spawn(browserPath, args, { detached: true, stdio: 'ignore', windowsHide: false });
  } catch (error) {
    console.error(
      `[dsh-web-browser-hijack] 启动自定义浏览器失败: ${error.message}；回退到系统默认浏览器。`,
    );
    da3Kai3Mo4Ren4(url);
    return;
  }
  child.once('error', (error) => {
    console.error(
      `[dsh-web-browser-hijack] 无法启动浏览器「${browserPath}」: ${error.message}；回退到系统默认浏览器。`,
    );
    da3Kai3Mo4Ren4(url);
  });
  child.unref();
}

/**
 * 用 Windows 原生「打开文件」对话框选择一个 .exe，返回其绝对路径。
 * 通过 PowerShell 的 System.Windows.Forms.OpenFileDialog 实现（独立 -STA 进程，不阻塞 Host）。
 * 非 Windows 平台返回 `{ ok: false, error }`。
 * @param initial 初始目录（可为空）。
 * @returns Promise<{ ok: true, path: string } | { ok: false, error: string }>
 */
function xuan3ZeExe(initial) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: '当前平台暂不支持原生文件选择（仅 Windows）。' });
      return;
    }
    const initialDir = typeof initial === 'string' ? initial.trim() : '';
    const dirClause =
      initialDir !== '' ? `$d.InitialDirectory = '${initialDir.replace(/'/g, "''")}';` : '';
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms | Out-Null;',
      '$d = New-Object System.Windows.Forms.OpenFileDialog;',
      "$d.Filter = '可执行文件 (*.exe)|*.exe|所有文件 (*.*)|*.*';",
      "$d.Title = '选择浏览器可执行文件';",
      dirClause,
      "if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.FileName) }",
    ].join(' ');
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
        windowsHide: true,
      });
    } catch (error) {
      resolve({ ok: false, error: `无法启动文件选择对话框: ${error.message}` });
      return;
    }
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });
    child.once('error', (error) => {
      resolve({ ok: false, error: `无法启动文件选择对话框: ${error.message}` });
    });
    child.once('close', () => {
      const picked = out.trim();
      if (picked !== '') resolve({ ok: true, path: picked });
      else resolve({ ok: false, error: err.trim() !== '' ? err.trim() : '已取消' });
    });
  });
}

/**
 * 挂载插件。
 * @param ctx Cordis Host 上下文。
 * @param config 已校验的插件配置。
 */
export function apply(ctx, config) {
  // —— UI 支撑（与本次启动是否打开浏览器无关）——
  // 1) 本插件自带设置页，关闭 dsh-settings 的“自动生成表单”策略。
  ctx.inject(['settings'], (settings) => {
    settings.configure({ auto: false }, ctx.fiber);
  });
  // 2) 本地路由：供设置页「浏览…」按钮弹出 Windows 原生文件对话框选择 .exe。
  if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    ctx.effect(
      () =>
        ctx.webServer.register({
          path: '/web-browser-hijack/pick-exe',
          kind: 'exact',
          auth: 'anonymous',
          handler: async (req, res) => {
            try {
              const url = new URL(req.url || '/', 'http://localhost');
              const initial = url.searchParams.get('initial') || '';
              const result = await xuan3ZeExe(initial);
              res.statusCode = result.ok ? 200 : 400;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.setHeader('cache-control', 'no-store');
              res.end(JSON.stringify(result));
            } catch (error) {
              res.statusCode = 500;
              res.setHeader('content-type', 'application/json; charset=utf-8');
              res.end(
                JSON.stringify({ ok: false, error: String((error && error.message) || error) }),
              );
            }
          },
        }),
      'dsh-web-browser-hijack: pick-exe route',
    );
  }

  // `--no-open` 时 webStartup.openBrowser 为 false；本插件同样不打开。
  const launchWantsOpen = ctx.webStartup ? ctx.webStartup.openBrowser !== false : true;
  if (!launchWantsOpen) return;

  if (du2Qu3Zhi2(config?.allowSsh, false) !== true && shi4Fou3Ssh(ctx)) return;

  let done = false;

  ctx.effect(
    () =>
      ctx.on('webserver/entry-url', (baseUrl, entries) => {
        // emit 是同步的：推迟到 emit 及其同步监听器全部执行完，再读取已填充的 entries。
        queueMicrotask(() => {
          if (done) return;
          if (!Array.isArray(entries) || entries.length === 0) return;
          const entry = entries.find((item) => item && item.open) ?? entries[0];
          if (!entry || typeof entry.url !== 'string' || entry.url === '') return;
          done = true;

          const browserPath = String(du2Qu3Zhi2(config?.browserPath, '')).trim();
          const argsBefore = du2Qu3Zhi2(config?.argsBefore, '');
          const argsAfter = du2Qu3Zhi2(config?.argsAfter, '');

          if (browserPath !== '') {
            da3Kai3Zi4Ding4Yi4(entry.url, browserPath, argsBefore, argsAfter);
            console.log(`[dsh-web-browser-hijack] 已用自定义浏览器打开 Web UI: ${browserPath}`);
          } else {
            da3Kai3Mo4Ren4(entry.url);
            console.log(
              '[dsh-web-browser-hijack] 未配置自定义浏览器路径，已回退到系统默认浏览器。',
            );
          }
        });
      }),
    'dsh-web-browser-hijack: entry-url handoff',
  );
}
