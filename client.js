/**
 * dsh-web-browser-hijack — 浏览器端插件（设置页）。
 *
 * DSH 0.4 没有内建界面会为插件的 .volatile() 配置自动生成表单（dsh-settings 的
 * autoGenerate“暂无客户端实现”），因此插件必须自建设置页。本模块向设置面板的
 * `settings.section` 槽注册一个独立页「浏览器劫持」，页面通过官方 `ctx.configForms`
 * 读写本插件 entry（entryId = web-browser-hijack）的 volatile 配置并持久化。
 *
 * 「浏览…」按钮调用 Host 端注册的本地路由 `/web-browser-hijack/pick-exe`，由 Host 用
 * Windows 原生 OpenFileDialog 选择 .exe 并返回其绝对路径。
 */
window.__ModuleLoader__.load({
  id: 'dsh-web-browser-hijack',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** 本页所属的 locale 命名空间。 */
    const NS = 'settings.webBrowserHijack';
    /** 页面文案（内联字典，跟随语言服务）。 */
    const DICT = {
      zh: {
        title: '浏览器劫持',
        intro: '配置 dsh web 启动时用哪个浏览器打开 Web UI。留空路径则回退到系统默认浏览器。',
        path: '浏览器可执行文件路径',
        browse: '浏览…',
        argsBefore: 'URL 之前的参数',
        argsAfter: 'URL 之后的参数',
        allowSsh: '通过 SSH 启动时也打开浏览器',
        save: '保存',
        saving: '保存中…',
        saved: '已保存',
        failed: '保存失败',
        unsupported: '当前平台暂不支持原生文件选择（仅 Windows）',
      },
      en: {
        title: 'Browser Hijack',
        intro: 'Choose which browser opens the Web UI when dsh web starts. Leave the path empty to use the system default browser.',
        path: 'Browser executable path',
        browse: 'Browse…',
        argsBefore: 'Arguments before the URL',
        argsAfter: 'Arguments after the URL',
        allowSsh: 'Also open when launched over SSH',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Saved',
        failed: 'Save failed',
        unsupported: 'Native file picking is only available on Windows',
      },
    };

    /** apply 阶段注入给页面的共享对象。 */
    let shared = null;

    const textStyle = { fontSize: 13, color: 'var(--dsw-alias-text-secondary, #666)' };
    const inputStyle = {
      flex: 1,
      minWidth: 0,
      padding: '6px 8px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border, #ccc)',
      background: 'var(--dsw-alias-bg, #fff)',
      color: 'var(--dsw-alias-text, #111)',
      fontSize: 13,
      boxSizing: 'border-box',
    };
    const buttonStyle = {
      padding: '6px 12px',
      borderRadius: 6,
      border: '1px solid var(--dsw-alias-border, #ccc)',
      background: 'var(--dsw-alias-bg-elevated, #f3f3f3)',
      color: 'var(--dsw-alias-text, #111)',
      fontSize: 13,
      cursor: 'pointer',
      whiteSpace: 'nowrap',
    };

    function row(key, label, control) {
      return h(
        'div',
        { key, style: { display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 } },
        h('span', { style: textStyle }, label),
        control,
      );
    }

    /** 设置页组件。 */
    function Page() {
      const form = shared ? shared.form : null;
      const t = shared ? shared.t : (k) => k;
      const [draft, setDraft] = React.useState(null);
      const [status, setStatus] = React.useState('');

      const subscribe = React.useCallback(
        (cb) => (form ? form.subscribe(cb) : () => {}),
        [form],
      );
      const getSnapshot = React.useCallback(
        () => (form ? form.getSnapshot() : { status: 'loading', value: undefined }),
        [form],
      );
      const snap = React.useSyncExternalStore(subscribe, getSnapshot);
      const value = (snap && snap.value) || {};

      React.useEffect(() => {
        if (form && snap && snap.status === 'ready' && draft === null) {
          setDraft({
            browserPath: typeof value.browserPath === 'string' ? value.browserPath : '',
            argsBefore: typeof value.argsBefore === 'string' ? value.argsBefore : '',
            argsAfter: typeof value.argsAfter === 'string' ? value.argsAfter : '',
            allowSsh: value.allowSsh === true,
          });
        }
      }, [form, snap, snap && snap.status]);

      if (!form) return null;

      const d =
        draft === null
          ? { browserPath: '', argsBefore: '', argsAfter: '', allowSsh: false }
          : draft;

      const patch = (next) => setDraft(Object.assign({}, d, next));

      const browse = async () => {
        try {
          const url =
            '/web-browser-hijack/pick-exe?initial=' + encodeURIComponent(d.browserPath || '');
          const response = await fetch(url, { credentials: 'same-origin' });
          const data = await response.json();
          if (data && data.ok && typeof data.path === 'string' && data.path !== '') {
            patch({ browserPath: data.path });
            setStatus('');
          } else if (data && data.error && data.error !== '已取消') {
            setStatus(String(data.error));
          }
        } catch (error) {
          setStatus(String((error && error.message) || error));
        }
      };

      const save = async () => {
        setStatus(t('saving'));
        try {
          const results = await Promise.all([
            form.set('browserPath', d.browserPath),
            form.set('argsBefore', d.argsBefore),
            form.set('argsAfter', d.argsAfter),
            form.set('allowSsh', d.allowSsh),
          ]);
          setStatus(results.every(Boolean) ? t('saved') : t('failed'));
        } catch (error) {
          setStatus(String((error && error.message) || error));
        }
      };

      const pathControl = h('div', { style: { display: 'flex', gap: 8 } }, [
        h('input', {
          key: 'in',
          type: 'text',
          style: inputStyle,
          value: d.browserPath,
          placeholder: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
          onChange: (event) => patch({ browserPath: event.target.value }),
        }),
        h('button', { key: 'btn', type: 'button', style: buttonStyle, onClick: browse }, t('browse')),
      ]);

      return h(
        'div',
        { style: { padding: '8px 0', maxWidth: 680 } },
        h('h2', { style: { fontSize: 16, margin: '0 0 8px' } }, t('title')),
        h('p', { style: Object.assign({}, textStyle, { margin: '0 0 16px', lineHeight: 1.5 }) }, t('intro')),
        row('path', t('path'), pathControl),
        row(
          'argsBefore',
          t('argsBefore'),
          h('input', {
            type: 'text',
            style: inputStyle,
            value: d.argsBefore,
            placeholder: '--new-window',
            onChange: (event) => patch({ argsBefore: event.target.value }),
          }),
        ),
        row(
          'argsAfter',
          t('argsAfter'),
          h('input', {
            type: 'text',
            style: inputStyle,
            value: d.argsAfter,
            placeholder: '',
            onChange: (event) => patch({ argsAfter: event.target.value }),
          }),
        ),
        h(
          'label',
          { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18, fontSize: 13 } },
          h('input', {
            type: 'checkbox',
            checked: d.allowSsh,
            onChange: (event) => patch({ allowSsh: event.target.checked }),
          }),
          h('span', null, t('allowSsh')),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12 } }, [
          h(
            'button',
            {
              key: 'save',
              type: 'button',
              style: Object.assign({}, buttonStyle, {
                background: 'var(--dsw-alias-brand, #247bbf)',
                color: '#fff',
                borderColor: 'transparent',
                padding: '6px 16px',
              }),
              onClick: save,
            },
            t('save'),
          ),
          h('span', { key: 'st', style: textStyle }, status),
        ]),
      );
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        const t = ctx.locale.bind(NS);
        ctx.effect(
          () => ctx.locale.register(NS, DICT),
          'dsh-web-browser-hijack: dictionaries',
        );
        const form = ctx.configForms.get('web-browser-hijack');
        shared = { form, t };
        ctx.effect(() => () => { shared = null; }, 'dsh-web-browser-hijack: shared reset');
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id: 'web-browser-hijack',
              order: 60,
              label: () => t('title'),
              locale: NS,
            },
            Page,
          ),
        );
      },
    };
  },
});
