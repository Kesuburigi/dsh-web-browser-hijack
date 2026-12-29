# dsh-web-browser-hijack [Personal use]

Hijack the step where `dsh web` automatically opens a browser at startup: instead of the system default browser, open the Web UI with a **browser executable you choose**, with custom arguments placed before and after the URL.

> Windows is the primary supported and tested platform; macOS / Linux fall back to their native opener (`open` / `xdg-open`) and are not yet tested.

## What it does

- When you have several browsers (or want DSH pinned to a dedicated browser / portable build / separate profile), make `dsh web` open the same browser window every time.
- Supports "arguments before URL" and "arguments after URL" — pass flags such as `--new-window`, `--incognito`, `--profile-directory="Profile 1"`.
- Fully follows DSH's native semantics: `--no-open` still opens nothing; an SSH launch also opens nothing by default (override with `allowSsh`).

## How it works

1. DSH's `@deepseek-ai/dsh-web-app` (row id `web-runtime`) emits `webserver/entry-url` after startup is ready. Entry providers (for example the authentication Token) synchronously push `{ label, url, open }` entries; `web-app` then opens the first `open` entry in the **system default browser**.
2. This plugin's `cordis.patch.yml` overrides `web-runtime`'s `openBrowser` to `false`, so `web-app` no longer opens the default browser.
3. This plugin listens to the same `webserver/entry-url` event and, after the synchronous emit completes (`queueMicrotask`), opens the entry URL with your configured browser executable: `<browser> <argsBefore...> <URL> <argsAfter...>`.
4. If the browser path is empty, or launching fails (e.g. a wrong path), it automatically falls back to the system default browser so the Web UI always opens.

## Install

Use **Plugins → Add plugin** and pick this directory, or `plugin_manager` `install_bundle` with the absolute path of this directory. It takes effect in a new session afterwards.

> This is a Host-side bundle and depends on the `@deepseek-ai/schemastery` shipped with DSH (already present in the profile; declared as an optional peer dependency).

## Configuration

Edit on the **Plugins page** (these fields are `.volatile()`, rendered as a form and persisted to the user layer), or set `config` directly in the profile's `cordis.patch.yml`:

| Field         | Type    | Default | Meaning                                                                                                                            |
| ------------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `browserPath` | string  | `""`    | Full path to the browser executable, e.g. `C:/Program Files/Google/Chrome/Application/chrome.exe`. Empty = system default browser. |
| `argsBefore`  | string  | `""`    | Arguments **before** the URL, space-separated; quote values containing spaces. e.g. `--new-window --incognito`                     |
| `argsAfter`   | string  | `""`    | Arguments **after** the URL, space-separated; quote values containing spaces. e.g. `--profile-directory="Profile 1"`               |
| `allowSsh`    | boolean | `false` | Also open the browser when launched over SSH (default matches DSH's native "no auto-open under SSH").                              |

### Example (profile `cordis.patch.yml`)

```yaml
- insert:
    - id: web-browser-hijack
      name: 'dsh-web-browser-hijack'
      config:
        browserPath: 'C:/Program Files/Google/Chrome/Application/chrome.exe'
        argsBefore: '--new-window'
        argsAfter: '--profile-directory="Profile 1"'
```

Resulting command line:

```
"C:/Program Files/Google/Chrome/Application/chrome.exe" --new-window "http://127.0.0.1:3080/?token=..." --profile-directory="Profile 1"
```

## Limitations

- Only the one startup auto-open is taken over; manual opens/refreshes are unaffected.
- `browserPath` is executed via `spawn` with no shell expansion; paths with spaces are fine (passed as a single argument).
- If the target browser already has a running process, whether a new window or a new tab opens depends on that browser and the flags you pass (e.g. `--new-window`).
- The URL carries a one-time login token; the plugin logs only the browser path, never the URL.
- Uninstalling restores native behavior (system default browser auto-open).

## Security

- **No shell execution**: launches via `child_process.spawn(executable, argsArray)` with `shell` left at `false`; the browser path and arguments are passed as separate argv entries, never concatenated into a shell command, so there is no command injection.
- **No arbitrary code**: the plugin contains no `eval` / `exec` / dynamic code; the only external process is the browser executable you configure explicitly.
- **No hardcoded secrets**: no credentials anywhere in source or config; the browser path is local configuration and is not shipped.

## License

MIT, see [LICENSE](LICENSE).
