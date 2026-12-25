/**
 * Browser half of the model-refresh bundle: a row in the sidebar's global panel
 * list and, in the centre column, a provider checkbox list with an update
 * button. All work happens on the Host behind /api/model-refresh/*; this file
 * only renders and calls.
 */
window.__ModuleLoader__.load({
  id: 'dsh-model-refresh',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useState } = React;

    /** The panel id shared by the sidebar row and the main-slot page. */
    const PANEL_ID = 'model-refresh';
    /** Row order among the sidebar's global panel rows (Plugins 0 … ssh 40). */
    const PANEL_ORDER = 50;
    /** The Host contract this page expects; index.js exports the same number as HOST_VERSION. */
    const HOST_VERSION = 6;

    const TEXT = {
      en: {
        entry: 'Update models',
        title: 'Update models',
        hint: 'Tick the providers, then press Update: each provider\'s own /models endpoint is queried and any model that is not configured yet is added. Existing models are never removed unless the option below is on.',
        loading: 'Reading providers…',
        loadFailed: 'Could not read providers',
        reload: 'Reload',
        selectAll: 'Select all',
        clear: 'Clear',
        update: 'Update',
        updating: 'Updating…',
        models: (count) => `${count} model${count === 1 ? '' : 's'}`,
        keyReady: 'key configured',
        keyMissing: 'no API key',
        prune: 'Treat the endpoint as the source of truth',
        pruneHint: 'Off by default, which only adds models. Turn it on to also delete configured models the endpoint no longer advertises; the configuration is backed up before every write.',
        hostStale: 'The Host is still running the previous version of this plugin, so this option becomes available after a DSH restart.',
        updateFailed: 'Update failed',
        results: 'Result',
        added: (count) => `${count} new model${count === 1 ? '' : 's'} added`,
        upToDate: 'already up to date',
        via: (label, total) => `${label} · ${total} advertised`,
        skipped: (ids) => `skipped ${ids.length} non-chat model(s): ${ids.join(', ')}`,
        missing: (ids) => `not advertised, kept: ${ids.join(', ')}`,
        removed: (ids) => `deleted ${ids.length} model(s) no longer advertised: ${ids.join(', ')}`,
        references: (refs) => `configuration still naming a deleted model, check it: ${refs.map((ref) => `${ref.entry} · ${ref.path} (${ref.model})`).join('; ')}`,
        estimated: 'capacity estimated',
        backup: (path) => `configuration backed up to ${path}`,
        failed: 'failed',
        balanceTitle: 'Plan balance',
        balanceRefresh: 'Refresh balance',
        balanceLow: 'low',
        lowBadge: 'Low balance',
        lowTooltip: (lines) => `Plan balance low:\n${lines.join('\n')}`,
        lowHint: 'One or more plans are running low; top up to avoid interruption.',
        scopeInterval: '5h',
        scopeWeekly: 'weekly',
        scopeQuota: 'quota',
        scopeMonthly: 'monthly',
        remaining: (percent) => `${percent}% left`,
        planToken: 'Token Plan',
        planCoding: 'Coding Plan',
        balanceUnavailable: 'Balance unavailable',
        arkCredsTitle: 'Volcano Ark Coding Plan credentials',
        arkCredsHint: 'Paste the IAM Access Key ID / Secret Access Key once; they are saved to the DSH credential store, not system environment variables.',
        arkAkPlaceholder: 'Access Key ID (AK)',
        arkSkPlaceholder: 'Secret Access Key (SK)',
        arkSave: 'Save',
        arkSaving: 'Saving…',
        arkClear: 'Clear',
        arkSaved: 'Saved. Refreshing balance…',
        arkCleared: 'Credentials cleared.',
        arkConfigured: 'Configured',
        arkNotConfigured: 'Not configured yet — balance stays unavailable until you save AK/SK.',
        bailianTitle: 'Bailian login (OAuth)',
        bailianHint: 'Sign in to Aliyun Model Studio so Token Plan usage can be read. The Host launches the bl CLI, which opens your browser and handles the callback; finish authorization there.',
        bailianLogin: 'Sign in to Bailian',
        bailianRelogin: 'Sign in again',
        bailianStarting: 'Starting…',
        bailianCancel: 'Cancel',
        bailianWaiting: 'Login started — finish authorization in your browser; this updates automatically.',
        bailianOpenLink: 'Open the authorization page',
        bailianSuccess: 'Signed in to Bailian.',
        bailianFailed: 'Login did not complete.',
        bailianIdle: 'Not signed in yet.',
      },
      zh: {
        entry: '更新模型',
        title: '更新模型',
        hint: '勾选供应商后点击「更新」：逐个请求供应商自己的 /models 接口，把配置里还没有的模型补进去。除非打开下面的选项，已有模型不会被删除。',
        loading: '正在读取供应商…',
        loadFailed: '读取供应商失败',
        reload: '重新读取',
        selectAll: '全选',
        clear: '清空',
        update: '更新',
        updating: '更新中…',
        models: (count) => `${count} 个模型`,
        keyReady: '密钥已配置',
        keyMissing: '未配置密钥',
        prune: '以接口为准',
        pruneHint: '默认关闭，此时只增不删。打开后会同时删除接口已不再返回的模型；每次写入前都会备份配置。',
        hostStale: '宿主仍在运行本插件的旧版本代码，重启 DSH 后才能使用这个选项。',
        updateFailed: '更新失败',
        results: '更新结果',
        added: (count) => `新增 ${count} 个模型`,
        upToDate: '已是最新',
        via: (label, total) => `${label} · 接口返回 ${total} 个`,
        skipped: (ids) => `跳过 ${ids.length} 个非对话模型：${ids.join('、')}`,
        missing: (ids) => `接口未返回、已保留：${ids.join('、')}`,
        removed: (ids) => `已删除 ${ids.length} 个接口不再返回的模型：${ids.join('、')}`,
        references: (refs) => `以下配置仍在引用已删除的模型，请检查：${refs.map((ref) => `${ref.entry} · ${ref.path}（${ref.model}）`).join('；')}`,
        estimated: '上限为估算值',
        backup: (path) => `配置已备份到 ${path}`,
        failed: '失败',
        balanceTitle: '订阅余额',
        balanceRefresh: '刷新余额',
        balanceLow: '不足',
        lowBadge: '余额不足',
        lowTooltip: (lines) => `订阅余额不足：\n${lines.join('\n')}`,
        lowHint: '有订阅计划余额不足，请及时充值以免中断。',
        scopeInterval: '5小时',
        scopeWeekly: '每周',
        scopeQuota: '配额',
        scopeMonthly: '每月',
        remaining: (percent) => `剩余 ${percent}%`,
        planToken: 'Token Plan',
        planCoding: 'Coding Plan',
        balanceUnavailable: '余额暂不可用',
        arkCredsTitle: '火山 Ark Coding Plan 凭据',
        arkCredsHint: '填写一次 IAM 的 Access Key ID / Secret Access Key，保存到 DSH 凭据存储，不写入系统环境变量。',
        arkAkPlaceholder: 'Access Key ID（AK）',
        arkSkPlaceholder: 'Secret Access Key（SK）',
        arkSave: '保存',
        arkSaving: '保存中…',
        arkClear: '清除',
        arkSaved: '已保存，正在刷新余额…',
        arkCleared: '已清除凭据。',
        arkConfigured: '已配置',
        arkNotConfigured: '尚未配置——保存 AK/SK 后才会显示余额。',
        bailianTitle: '百炼登录（OAuth）',
        bailianHint: '登录阿里云百炼，以便读取 Token Plan 用量。宿主会启动 bl CLI，由它打开浏览器并处理回调，请在浏览器里完成授权。',
        bailianLogin: '登录百炼',
        bailianRelogin: '重新登录',
        bailianStarting: '启动中…',
        bailianCancel: '取消',
        bailianWaiting: '已启动登录——请在浏览器完成授权，这里会自动更新。',
        bailianOpenLink: '打开授权页面',
        bailianSuccess: '已登录百炼。',
        bailianFailed: '登录未完成。',
        bailianIdle: '尚未登录。',
      },
    };

    let localeFace = null;
    const listeners = new Set();
    const localeId = (value) => String(value ?? '').trim().toLowerCase().split(/[-_]/)[0];
    const currentLang = () => {
      const snapshot = localeFace?.getSnapshot?.() ?? localeFace?.getLocale?.();
      return localeId(snapshot?.active) || localeId(navigator.language) || 'en';
    };
    /** The active dictionary. Readable outside React, for slot labels the shell resolves on its own. */
    const dict = () => (currentLang() === 'zh' ? TEXT.zh : TEXT.en);
    const useText = () => {
      const [, bump] = useState(0);
      useEffect(() => {
        const notify = () => bump((value) => value + 1);
        listeners.add(notify);
        return () => { listeners.delete(notify); };
      }, []);
      return dict();
    };

    async function request(url, init) {
      const response = await fetch(url, { credentials: 'same-origin', ...init });
      const data = await response.json().catch(() => undefined);
      if (data === undefined || typeof data !== 'object') throw new Error(`HTTP ${response.status}`);
      if (data.ok !== true) throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${response.status}`);
      return data;
    }

    const pageStyle = {
      height: '100%',
      minHeight: 0,
      overflow: 'auto',
      boxSizing: 'border-box',
      padding: '24px 20px 32px',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px',
      lineHeight: 1.5,
    };
    const cardStyle = {
      display: 'grid',
      gap: '12px',
      padding: '14px 16px',
      border: '1px solid var(--dsw-alias-border-l1)',
      borderRadius: '12px',
      background: 'var(--dsw-alias-bg-layer-1)',
    };
    const secondaryStyle = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' };
    const warnStyle = { color: 'var(--dsw-alias-state-warn-primary)' };
    const linkButtonStyle = {
      border: 'none',
      background: 'transparent',
      padding: 0,
      color: 'var(--dsw-alias-brand-primary)',
      font: 'inherit',
      fontSize: '12px',
      cursor: 'pointer',
    };
    const primaryButtonStyle = (disabled) => ({
      border: 'none',
      borderRadius: '8px',
      padding: '6px 18px',
      background: 'var(--dsw-alias-brand-primary)',
      color: '#fff',
      font: 'inherit',
      fontSize: '13px',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1,
    });

    function hostOf(baseURL) {
      try {
        return new URL(baseURL).host;
      } catch {
        return baseURL;
      }
    }

    // ---- Subscription balance: a module-level store polled every 2 minutes ----
    const BALANCE_POLL_MS = 120_000;
    const balanceState = { available: false, low: false, balances: [], updatedAt: 0, error: '' };
    const balanceListeners = new Set();
    const notifyBalance = () => balanceListeners.forEach((listener) => listener());
    const useBalance = () => {
      const [, bump] = useState(0);
      useEffect(() => {
        const notify = () => bump((value) => value + 1);
        balanceListeners.add(notify);
        return () => { balanceListeners.delete(notify); };
      }, []);
      return balanceState;
    };
    async function pollBalance(force) {
      try {
        const data = await request(`/api/model-refresh/balance${force ? '?force=1' : ''}`);
        balanceState.available = true;
        balanceState.balances = Array.isArray(data.balances) ? data.balances : [];
        balanceState.low = data.low === true;
        balanceState.updatedAt = typeof data.updatedAt === 'number' ? data.updatedAt : Date.now();
        balanceState.error = '';
      } catch (error) {
        // An older Host without the route, or a network error: never raise the red dot.
        balanceState.available = false;
        balanceState.low = false;
        balanceState.error = String(error?.message ?? error);
      }
      notifyBalance();
    }
    const balanceByProvider = (id) => balanceState.balances.find((balance) => balance.provider === id);
    const scopeLabel = (scope, t) => (scope === 'weekly' ? t.scopeWeekly : scope === 'monthly' ? t.scopeMonthly : scope === 'quota' ? t.scopeQuota : t.scopeInterval);
    const balanceSummary = (balance, t) => {
      if (balance.kind !== 'ok') return balance.message || t.balanceUnavailable;
      const live = (balance.windows ?? []).filter((window) => window.status !== 3 && typeof window.remainingPercent === 'number');
      if (live.length === 0) return balance.message || t.balanceUnavailable;
      return live.map((window) => `${scopeLabel(window.scope, t)} ${t.remaining(Math.round(window.remainingPercent))}`).join(' · ');
    };
    const lowBalances = () => balanceState.balances.filter((balance) => balance.low === true);
    const lowTooltip = (t) => {
      const lows = lowBalances();
      return lows.length === 0 ? '' : t.lowTooltip(lows.map((balance) => `${balance.name}：${balanceSummary(balance, t)}`));
    };

    /** The sidebar row glyph; the shell owns the button, label, tooltip and active state. */
    function PanelIcon(props) {
      const balance = useBalance();
      const size = props?.size;
      const edge = Number.isFinite(size) && size > 0 ? size : 16;
      const glyph = h('svg', {
        'data-dsh-panel-entry': PANEL_ID,
        viewBox: '0 0 16 16',
        width: edge,
        height: edge,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M2.5 8a5.5 5.5 0 0 1 9.4-3.9' }),
      h('path', { d: 'M12.2 1.9v2.6H9.6' }),
      h('path', { d: 'M13.5 8a5.5 5.5 0 0 1-9.4 3.9' }),
      h('path', { d: 'M3.8 14.1v-2.6h2.6' }));
      if (!balance.low) return glyph;
      // A persistent red corner block, visible collapsed and expanded alike; its
      // native title is the hover hint naming the low providers and their balance.
      return h('span', { style: { position: 'relative', display: 'inline-flex' } },
        glyph,
        h('span', {
          title: lowTooltip(dict()),
          style: {
            position: 'absolute',
            top: '-2px',
            right: '-2px',
            width: '7px',
            height: '7px',
            borderRadius: '2px',
            background: 'var(--dsw-alias-state-error-primary)',
            boxShadow: '0 0 0 1.5px var(--dsw-alias-bg-layer-1)',
          },
        }));
    }

    /** Expanded-row trailing text: a red "low balance" marker beside the title. */
    function PanelTrailing(props) {
      const balance = useBalance();
      const t = useText();
      if (!balance.low || !props?.wide) return null;
      return h('span', {
        title: lowTooltip(t),
        style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' },
      }, t.lowBadge);
    }

    /** One provider's balance line under its name in the checkbox list. */
    function BalanceLine({ provider, t }) {
      const balance = useBalance();
      const entry = balanceByProvider(provider.id);
      if (!balance.available || entry === undefined || entry.plan === '') return null;
      const low = entry.low === true;
      const planLabel = entry.plan === 'coding' ? t.planCoding : t.planToken;
      return h('div', {
        style: { ...secondaryStyle, color: low ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)' },
        title: entry.kind === 'ok' ? undefined : entry.message,
      },
      `${planLabel} · ${balanceSummary(entry, t)}`,
      low ? h('span', { style: { fontWeight: 600 } }, `  ${t.balanceLow}`) : null);
    }

    function ProviderRow({ provider, checked, onToggle, t }) {
      return h('label', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'auto 1fr',
          gap: '10px',
          alignItems: 'start',
          padding: '8px 10px',
          border: '1px solid var(--dsw-alias-border-l1)',
          borderRadius: '8px',
          background: 'var(--dsw-alias-bg-layer-2)',
          cursor: 'pointer',
        },
      },
      h('input', {
        type: 'checkbox',
        checked,
        onChange: () => onToggle(provider.id),
        style: { marginTop: '3px', cursor: 'pointer' },
      }),
      h('div', { style: { display: 'grid', gap: '2px', minWidth: 0 } },
        h('div', null,
          h('span', { style: { fontWeight: 600 } }, provider.name),
          h('span', { style: secondaryStyle }, `  ${provider.id}`)),
        h('div', { style: secondaryStyle },
          `${t.models(provider.modelCount)} · ${hostOf(provider.baseURL)} · `,
          h('span', {
            style: { color: provider.hasKey ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' },
          }, provider.hasKey ? t.keyReady : t.keyMissing)),
        h(BalanceLine, { provider, t })));
    }

    function ResultRow({ item, t }) {
      const ok = item.status === 'ok';
      const lines = [];
      if (ok) {
        const added = Array.isArray(item.added) ? item.added : [];
        const skipped = Array.isArray(item.skipped) ? item.skipped : [];
        const missing = Array.isArray(item.missing) ? item.missing : [];
        const removed = Array.isArray(item.removed) ? item.removed : [];
        const references = Array.isArray(item.references) ? item.references : [];
        lines.push(h('div', { key: 'head' },
          added.length > 0 ? t.added(added.length) : t.upToDate,
          h('span', { style: secondaryStyle }, `  ${t.via(item.via, item.total)}`)));
        for (const model of added) {
          lines.push(h('div', { key: `added-${model.id}`, style: { paddingLeft: '12px' } },
            h('span', null, model.id),
            model.estimated ? h('span', { style: secondaryStyle }, `  (${t.estimated})`) : null));
        }
        if (skipped.length > 0) lines.push(h('div', { key: 'skipped', style: secondaryStyle }, t.skipped(skipped)));
        if (removed.length > 0) {
          lines.push(h('div', { key: 'removed', style: warnStyle }, t.removed(removed)));
        } else if (missing.length > 0) {
          lines.push(h('div', { key: 'missing', style: secondaryStyle }, t.missing(missing)));
        }
        if (references.length > 0) lines.push(h('div', { key: 'references', style: warnStyle }, t.references(references)));
      } else {
        lines.push(h('div', { key: 'error' }, `${t.failed}：${item.message}`));
      }
      return h('div', {
        style: {
          display: 'grid',
          gap: '2px',
          padding: '8px 10px',
          borderRadius: '8px',
          background: 'var(--dsw-alias-bg-layer-2)',
          borderLeft: `3px solid ${ok ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)'}`,
        },
      },
      h('div', { style: { fontWeight: 600 } }, `${item.name}  ${item.provider}`),
      lines);
    }

    /** One-time entry of the Volcano Ark IAM AK/SK, persisted to the DSH credential store. */
    function ArkCredsForm({ t }) {
      const [status, setStatus] = useState(null);
      const [ak, setAk] = useState('');
      const [sk, setSk] = useState('');
      const [busy, setBusy] = useState(false);
      const [note, setNote] = useState('');
      const [error, setError] = useState('');

      const refresh = useCallback(async () => {
        try { setStatus(await request('/api/model-refresh/ark-credentials')); } catch { setStatus(null); }
      }, []);
      useEffect(() => { void refresh(); }, [refresh]);

      const save = useCallback(async () => {
        if (busy || ak.trim() === '' || sk.trim() === '') return;
        setBusy(true); setError(''); setNote('');
        try {
          const data = await request('/api/model-refresh/ark-credentials', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ accessKey: ak.trim(), secretKey: sk.trim() }),
          });
          setStatus(data); setAk(''); setSk(''); setNote(t.arkSaved);
          void pollBalance(true);
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setBusy(false);
        }
      }, [busy, ak, sk, t]);

      const clear = useCallback(async () => {
        if (busy) return;
        setBusy(true); setError(''); setNote('');
        try {
          const data = await request('/api/model-refresh/ark-credentials', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ clear: true }),
          });
          setStatus(data); setNote(t.arkCleared);
          void pollBalance(true);
        } catch (err) {
          setError(String(err?.message ?? err));
        } finally {
          setBusy(false);
        }
      }, [busy, t]);

      const inputStyle = {
        width: '100%',
        boxSizing: 'border-box',
        padding: '6px 8px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-1)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: '12px',
      };
      const actionStyle = { ...linkButtonStyle, color: 'var(--dsw-alias-label-primary)', fontWeight: 600, cursor: 'pointer' };
      const disabledStyle = { ...actionStyle, opacity: 0.5, cursor: 'default' };
      const saveDisabled = busy || ak.trim() === '' || sk.trim() === '';
      return h('div', {
        style: { display: 'grid', gap: '8px', padding: '10px', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-2)' },
      },
      h('div', { style: { fontWeight: 600 } }, t.arkCredsTitle),
      h('div', { style: secondaryStyle }, t.arkCredsHint),
      status !== null && status.configured === true
        ? h('div', { style: secondaryStyle }, `${t.arkConfigured}${status.accessKeyMasked ? `（AK ${status.accessKeyMasked}）` : ''}`)
        : h('div', { style: warnStyle }, t.arkNotConfigured),
      h('input', {
        type: 'text', value: ak, placeholder: t.arkAkPlaceholder, autoComplete: 'off', spellCheck: false,
        onChange: (event) => setAk(event.target.value), style: inputStyle,
      }),
      h('input', {
        type: 'password', value: sk, placeholder: t.arkSkPlaceholder, autoComplete: 'new-password',
        onChange: (event) => setSk(event.target.value), style: inputStyle,
      }),
      h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center' } },
        h('button', { type: 'button', disabled: saveDisabled, onClick: () => { void save(); }, style: saveDisabled ? disabledStyle : actionStyle }, busy ? t.arkSaving : t.arkSave),
        status !== null && status.configured === true
          ? h('button', { type: 'button', disabled: busy, onClick: () => { void clear(); }, style: busy ? disabledStyle : actionStyle }, t.arkClear)
          : null),
      note !== '' ? h('div', { style: secondaryStyle }, note) : null,
      error !== '' ? h('div', { style: warnStyle }, error) : null);
    }

    /** One-click Bailian OAuth login: launches `bl auth login --oauth` on the Host and tracks it. */
    function BailianLogin({ t }) {
      const [state, setState] = useState(null);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const phase = state?.phase ?? 'idle';
      const waiting = phase === 'waiting';

      const refresh = useCallback(async () => {
        try { setState(await request('/api/model-refresh/bailian-login')); } catch { /* keep last */ }
      }, []);
      useEffect(() => { void refresh(); }, [refresh]);

      // While a login is in flight, poll the Host until it reaches a terminal phase.
      useEffect(() => {
        if (!waiting) return undefined;
        const timer = setInterval(() => { void refresh(); }, 2000);
        return () => clearInterval(timer);
      }, [waiting, refresh]);

      // A successful login invalidates the balance cache on the Host; refresh once.
      useEffect(() => { if (phase === 'success') void pollBalance(true); }, [phase]);

      const login = useCallback(async () => {
        if (busy || waiting) return;
        setBusy(true); setError('');
        try {
          setState(await request('/api/model-refresh/bailian-login', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}),
          }));
        } catch (err) { setError(String(err?.message ?? err)); }
        finally { setBusy(false); }
      }, [busy, waiting]);

      const cancel = useCallback(async () => {
        if (busy) return;
        setBusy(true); setError('');
        try {
          setState(await request('/api/model-refresh/bailian-login', {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cancel: true }),
          }));
        } catch (err) { setError(String(err?.message ?? err)); }
        finally { setBusy(false); }
      }, [busy]);

      const actionStyle = { ...linkButtonStyle, color: 'var(--dsw-alias-label-primary)', fontWeight: 600, cursor: 'pointer' };
      const disabledStyle = { ...actionStyle, opacity: 0.5, cursor: 'default' };
      const statusLine = phase === 'success' ? t.bailianSuccess
        : phase === 'failed' ? (state?.message || t.bailianFailed)
        : phase === 'waiting' ? t.bailianWaiting
        : t.bailianIdle;
      const statusStyle = phase === 'success' ? { ...secondaryStyle, color: 'var(--dsw-alias-state-success-primary)' }
        : phase === 'failed' ? warnStyle : secondaryStyle;
      return h('div', {
        style: { display: 'grid', gap: '8px', padding: '10px', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-2)' },
      },
      h('div', { style: { fontWeight: 600 } }, t.bailianTitle),
      h('div', { style: secondaryStyle }, t.bailianHint),
      h('div', { style: statusStyle }, statusLine),
      waiting && state?.url ? h('a', { href: state.url, target: '_blank', rel: 'noreferrer', style: { ...linkButtonStyle, wordBreak: 'break-all' } }, t.bailianOpenLink) : null,
      h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center' } },
        waiting
          ? h('button', { type: 'button', disabled: busy, onClick: () => { void cancel(); }, style: busy ? disabledStyle : actionStyle }, t.bailianCancel)
          : h('button', { type: 'button', disabled: busy, onClick: () => { void login(); }, style: busy ? disabledStyle : actionStyle }, busy ? t.bailianStarting : (phase === 'success' ? t.bailianRelogin : t.bailianLogin))),
      error !== '' ? h('div', { style: warnStyle }, error) : null);
    }

    /** A card summarising every subscription plan's balance, with a manual refresh. */
    function BalancePanel({ t }) {
      const balance = useBalance();
      if (!balance.available) return null;
      const entries = balance.balances.filter((entry) => entry.plan !== '');
      if (entries.length === 0) return null;
      return h('div', { style: cardStyle },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' } },
          h('div', { style: { fontWeight: 600 } }, t.balanceTitle),
          h('button', { type: 'button', onClick: () => { void pollBalance(true); }, style: linkButtonStyle }, t.balanceRefresh)),
        h('div', { style: { display: 'grid', gap: '6px' } },
          entries.map((entry) => h('div', {
            key: entry.provider,
            style: {
              display: 'grid',
              gap: '2px',
              padding: '6px 8px',
              borderRadius: '8px',
              background: 'var(--dsw-alias-bg-layer-2)',
              borderLeft: `3px solid ${entry.low ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-border-l1)'}`,
            },
          },
          h('div', null,
            h('span', { style: { fontWeight: 600 } }, entry.name),
            h('span', { style: secondaryStyle }, `  ${entry.plan === 'coding' ? t.planCoding : t.planToken}`),
            entry.low ? h('span', { style: { color: 'var(--dsw-alias-state-error-primary)', fontWeight: 600 } }, `  ${t.balanceLow}`) : null),
          h('div', {
            style: { ...secondaryStyle, color: entry.low ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-secondary)' },
          }, balanceSummary(entry, t))))),
        balance.low ? h('div', { style: warnStyle }, t.lowHint) : null,
        entries.some((entry) => entry.plan === 'coding') ? h(ArkCredsForm, { t }) : null,
        entries.some((entry) => entry.login === 'bailian') ? h(BailianLogin, { t }) : null);
    }

    function ModelRefreshPage() {
      const t = useText();
      const [providers, setProviders] = useState(null);
      const [loadError, setLoadError] = useState('');
      const [selected, setSelected] = useState(() => new Set());
      const [prune, setPrune] = useState(false);
      const [hostVersion, setHostVersion] = useState(null);
      const [busy, setBusy] = useState(false);
      const [updateError, setUpdateError] = useState('');
      const [outcome, setOutcome] = useState(null);

      const load = useCallback(async () => {
        setLoadError('');
        try {
          const data = await request('/api/model-refresh/providers');
          const list = Array.isArray(data.providers) ? data.providers : [];
          setProviders(list);
          setHostVersion(typeof data.version === 'number' ? data.version : null);
          setSelected(new Set(list.filter((provider) => provider.hasKey).map((provider) => provider.id)));
        } catch (error) {
          setLoadError(String(error?.message ?? error));
        }
      }, []);

      useEffect(() => { void load(); void pollBalance(true); }, [load]);

      const toggle = useCallback((id) => {
        setSelected((previous) => {
          const next = new Set(previous);
          if (next.has(id)) next.delete(id); else next.add(id);
          return next;
        });
      }, []);

      // A Host that predates the prune option would silently write only-add, so the
      // option stays disabled until the running Host reports the expected version.
      const pruneAvailable = hostVersion === HOST_VERSION;

      const update = useCallback(async () => {
        if (busy || selected.size === 0) return;
        setBusy(true);
        setUpdateError('');
        setOutcome(null);
        try {
          const data = await request('/api/model-refresh/update', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ providers: [...selected], prune: prune && pruneAvailable }),
          });
          setOutcome(data);
          await load();
        } catch (error) {
          setUpdateError(String(error?.message ?? error));
        } finally {
          setBusy(false);
        }
      }, [busy, selected, prune, pruneAvailable, load]);

      const rows = providers === null
        ? [h('div', { key: 'loading', style: secondaryStyle }, loadError === '' ? t.loading : `${t.loadFailed}：${loadError}`)]
        : providers.map((provider) => h(ProviderRow, {
          key: provider.id,
          provider,
          checked: selected.has(provider.id),
          onToggle: toggle,
          t,
        }));

      return h('div', { style: pageStyle },
        h('div', { style: { maxWidth: '760px', margin: '0 auto', display: 'grid', gap: '16px' } },
          h('div', { style: { display: 'grid', gap: '4px' } },
            h('div', { style: { fontWeight: 600, fontSize: '18px' } }, t.title),
            h('div', { style: secondaryStyle }, t.hint)),
          h(BalancePanel, { t }),
          h('div', { style: cardStyle },
            h('div', { style: { display: 'grid', gap: '6px' } }, rows),
            h('label', {
              style: {
                display: 'grid',
                gridTemplateColumns: 'auto 1fr',
                gap: '10px',
                alignItems: 'start',
                cursor: pruneAvailable ? 'pointer' : 'not-allowed',
              },
            },
            h('input', {
              type: 'checkbox',
              checked: prune && pruneAvailable,
              disabled: !pruneAvailable,
              onChange: (event) => setPrune(event.target.checked),
              style: { marginTop: '3px', cursor: pruneAvailable ? 'pointer' : 'not-allowed' },
            }),
            h('div', { style: { display: 'grid', gap: '2px', minWidth: 0 } },
              h('div', null, t.prune),
              h('div', { style: secondaryStyle }, t.pruneHint),
              // Only after a successful read: while loading, the Host version is simply unknown.
              providers !== null && !pruneAvailable ? h('div', { style: warnStyle }, t.hostStale) : null)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } },
              h('button', {
                type: 'button',
                disabled: busy || selected.size === 0,
                onClick: () => { void update(); },
                style: primaryButtonStyle(busy || selected.size === 0),
              }, busy ? t.updating : t.update),
              h('button', {
                type: 'button',
                disabled: busy || providers === null,
                onClick: () => setSelected(new Set(providers.filter((provider) => provider.hasKey).map((provider) => provider.id))),
                style: linkButtonStyle,
              }, t.selectAll),
              h('button', {
                type: 'button',
                disabled: busy || selected.size === 0,
                onClick: () => setSelected(new Set()),
                style: linkButtonStyle,
              }, t.clear),
              h('button', {
                type: 'button',
                disabled: busy,
                onClick: () => { void load(); },
                style: linkButtonStyle,
              }, t.reload)),
            updateError === '' ? null : h('div', { style: { color: 'var(--dsw-alias-state-error-primary)' } }, `${t.updateFailed}：${updateError}`),
            outcome === null ? null : h('div', { style: { display: 'grid', gap: '6px' } },
              h('div', { style: { fontWeight: 600 } }, t.results),
              (Array.isArray(outcome.results) ? outcome.results : []).map((item) => h(ResultRow, { key: item.provider, item, t })),
              typeof outcome.backup === 'string' && outcome.backup !== ''
                ? h('div', { style: secondaryStyle }, t.backup(outcome.backup))
                : null))));
    }

    const inject = ['slots'];

    function apply(ctx) {
      ctx.inject(['locale'], (sctx) => {
        sctx.effect(() => {
          const face = sctx.get('locale');
          localeFace = face;
          const notify = () => listeners.forEach((listener) => listener());
          const unsubscribe = typeof face?.subscribe === 'function'
            ? face.subscribe(notify)
            : sctx.on('locale/change', notify);
          return () => {
            unsubscribe?.();
            if (localeFace === face) localeFace = null;
          };
        }, 'model-refresh: UI locale');
      });
      // Both seats belong to shell plugins this bundle does not depend on at load
      // time, so each registration waits for its owner through slots.inject.
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
        { name: 'sidebar.panellist', id: PANEL_ID, order: PANEL_ORDER, label: () => dict().entry },
        PanelIcon,
      ));
      // Expanded rows show a red "low balance" marker beside the title; the icon's
      // corner block already covers the collapsed rail.
      ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register(
        { name: 'sidebar.panellist.trailing', id: PANEL_ID },
        PanelTrailing,
      ));
      ctx.slots.inject('main', () => ctx.slots.register(
        { name: 'main', key: PANEL_ID },
        ModelRefreshPage,
      ));
      // Poll subscription balance every 2 minutes for as long as the plugin is loaded,
      // independent of whether the page is open, so the sidebar marker stays current.
      ctx.effect(() => {
        void pollBalance(false);
        const timer = setInterval(() => { void pollBalance(false); }, BALANCE_POLL_MS);
        return () => clearInterval(timer);
      }, 'model-refresh: balance poller');
    }

    return { inject, apply };
  },
});
