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
        balanceRefresh: 'Refresh',
        balanceAutoRefresh: 'Auto-refresh',
        balanceRefreshEvery: 'every',
        balanceRefreshMinutes: 'min',
        balanceRefreshRange: 'Enter a whole number from 1 to 1440.',
        balanceRefreshInvalid: 'Use a whole number from 1 to 1440.',
        balanceRefreshSave: 'Save',
        balanceRefreshSaved: 'Saved; the new interval applies from now on.',
        balanceRefreshUnsaved: 'Applied, but browser storage is unavailable: DSH falls back to 2 minutes after a restart.',
        balanceLow: 'low',
        lowBadge: 'Low balance',
        lowTooltip: (lines) => `Plan balance low:\n${lines.join('\n')}`,
        lowHint: 'One or more plans are running low; top up to avoid interruption.',
        scopeInterval: '5h',
        scopeWeekly: 'weekly',
        scopeQuota: 'quota',
        scopeMonthly: 'monthly',
        remaining: (percent) => `${percent}% left`,
        resetIn: (d, h, m) => (d > 0 ? (h > 0 ? `resets in ${d}d ${h}h` : `resets in ${d}d`) : h > 0 ? (m > 0 ? `resets in ${h}h ${m}m` : `resets in ${h}h`) : `resets in ${m} min`),
        resetSoon: 'resetting soon',
        resetAt: (time) => `Resets at ${time}`,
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
        // Redesigned layout strings.
        providersTitle: 'Providers',
        connectionTitle: 'Subscriptions & login',
        connectionHint: 'Some platforms need a one-time credential before usage can be read. Values go to the DSH credential store, never to environment variables.',
        ready: (n) => `${n} ready`,
        totals: (n) => `${n} providers`,
        selectedCount: (sel, total) => (sel === 0 ? 'No provider selected' : `${sel} of ${total} selected`),
        noProviders: 'No API-bound provider was found in the current profile.',
        updated: (time) => `Updated ${time}`,
        justNow: 'just now',
        minutesAgo: (n) => `${n} min ago`,
        hoursAgo: (n) => `${n} h ago`,
        addedToggle: (n) => `Show ${n} added model${n === 1 ? '' : 's'}`,
        addedToggleHide: (n) => `Hide ${n} added model${n === 1 ? '' : 's'}`,
        resultsSummary: (a, r, f) => `${a} added · ${r} removed · ${f} failed`,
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
        balanceRefresh: '刷新',
        balanceAutoRefresh: '自动刷新间隔',
        balanceRefreshEvery: '每',
        balanceRefreshMinutes: '分钟',
        balanceRefreshRange: '填 1–1440 的整数',
        balanceRefreshInvalid: '请输入 1–1440 的整数',
        balanceRefreshSave: '保存',
        balanceRefreshSaved: '已保存，之后按新间隔自动刷新',
        balanceRefreshUnsaved: '已生效，但没能写入浏览器本地存储；DSH 重启后会恢复为 2 分钟',
        balanceLow: '不足',
        lowBadge: '余额不足',
        lowTooltip: (lines) => `订阅余额不足：\n${lines.join('\n')}`,
        lowHint: '有订阅计划余额不足，请及时充值以免中断。',
        scopeInterval: '5小时',
        scopeWeekly: '每周',
        scopeQuota: '配额',
        scopeMonthly: '每月',
        remaining: (percent) => `剩余 ${percent}%`,
        resetIn: (d, h, m) => (d > 0 ? (h > 0 ? `${d} 天 ${h} 小时后刷新` : `${d} 天后刷新`) : h > 0 ? (m > 0 ? `${h} 小时 ${m} 分钟后刷新` : `${h} 小时后刷新`) : `${m} 分钟后刷新`),
        resetSoon: '即将刷新',
        resetAt: (time) => `刷新时间：${time}`,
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
        // 重新设计后的界面文案。
        providersTitle: '模型供应商',
        connectionTitle: '订阅连接 / 登录',
        connectionHint: '部分平台的余额需要先做一次性的凭据配置。填写后会保存到 DSH 凭据存储，不会写入系统环境变量。',
        ready: (n) => `${n} 个可用`,
        totals: (n) => `${n} 个供应商`,
        selectedCount: (sel, total) => (sel === 0 ? '尚未选择供应商' : `已选 ${sel} / ${total}`),
        noProviders: '当前 profile 里没有绑定 API Key 的供应商。',
        updated: (time) => `更新于 ${time}`,
        justNow: '刚刚',
        minutesAgo: (n) => `${n} 分钟前`,
        hoursAgo: (n) => `${n} 小时前`,
        addedToggle: (n) => `展开 ${n} 个新增模型`,
        addedToggleHide: (n) => `收起 ${n} 个新增模型`,
        resultsSummary: (a, r, f) => `新增 ${a} · 删除 ${r} · 失败 ${f}`,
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

    function hostOf(baseURL) {
      try {
        return new URL(baseURL).host;
      } catch {
        return baseURL;
      }
    }

    // ---- Shared visual language (all colours come from DSH theme tokens) ----
    // Inline styles cannot express :hover / :focus / transitions / keyframes, so a
    // single scoped <style> block drives the polish. Every rule is namespaced under
    // `.mrz` so nothing leaks into the rest of the shell.
    const CSS = `
.mrz { --mrz-accent: var(--dsw-alias-brand-primary); }
.mrz-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.mrz-card-hd { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 13px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.mrz-card-ttl { display: inline-flex; align-items: center; gap: 8px; font-weight: 650; font-size: 13.5px; }
.mrz-card-bd { padding: 12px 14px; display: grid; gap: 10px; }
.mrz-foot { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap; padding: 13px 16px; border-top: 1px solid var(--dsw-alias-border-l1); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent); }
.mrz-badge { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 10px; flex: none; font-weight: 700; font-size: 15px; color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, transparent); }
.mrz-chip { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 11px; line-height: 1.6; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); white-space: nowrap; }
.mrz-chip--key { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, var(--dsw-alias-border-l1)); }
.mrz-chip--key.no { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1)); }
.mrz-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; flex: none; }
.mrz-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.mrz-prov { display: grid; grid-template-columns: auto auto minmax(0, 1fr); gap: 12px; align-items: center; padding: 11px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); cursor: pointer; transition: background .15s ease, border-color .15s ease, box-shadow .15s ease; }
.mrz-prov:hover { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-2)); }
.mrz-prov[data-sel="1"] { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-2)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-brand-primary) 35%, transparent); }
.mrz-prov input[type=checkbox] { width: 16px; height: 16px; margin: 0; flex: none; cursor: pointer; accent-color: var(--dsw-alias-brand-primary); }
.mrz-btn { border: 1px solid transparent; background: transparent; padding: 5px 11px; border-radius: 8px; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; transition: background .15s ease, color .15s ease; }
.mrz-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }
.mrz-btn:disabled { opacity: .45; cursor: default; }
.mrz-btn-primary { border: none; background: var(--dsw-alias-brand-primary); color: #fff; padding: 9px 22px; border-radius: 10px; font: inherit; font-weight: 650; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; box-shadow: 0 1px 2px rgba(0,0,0,.18); transition: filter .15s ease, transform .05s ease, box-shadow .15s ease; }
.mrz-btn-primary:hover:not(:disabled) { filter: brightness(1.07); }
.mrz-btn-primary:active:not(:disabled) { transform: translateY(1px); }
.mrz-btn-primary:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }
.mrz-input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none; transition: border-color .15s ease, box-shadow .15s ease; }
.mrz-input:focus { border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent); }
.mrz-bal-set { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; padding: 9px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 45%, transparent); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.mrz-bal-form { display: inline-flex; align-items: center; gap: 6px; margin: 0; }
.mrz-interval { width: 58px; padding: 4px 6px; text-align: center; font-variant-numeric: tabular-nums; }
.mrz-btn-line { border-color: var(--dsw-alias-border-l1); }
.mrz-sub { padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-2); display: grid; gap: 9px; }
.mrz-bar { height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 20%, transparent); }
.mrz-bar > i { display: block; height: 100%; border-radius: 999px; transition: width .35s ease; }
.mrz-brow { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 14px; align-items: center; padding: 9px 11px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }
.mrz-sw { position: relative; display: inline-flex; flex: none; }
.mrz-sw input { position: absolute; inset: 0; width: 34px; height: 20px; margin: 0; opacity: 0; cursor: pointer; }
.mrz-sw .tr { position: relative; width: 34px; height: 20px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 32%, transparent); transition: background .15s ease; pointer-events: none; }
.mrz-sw .tr::after { content: ""; position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .15s ease; }
.mrz-sw input:checked + .tr { background: var(--dsw-alias-brand-primary); }
.mrz-sw input:checked + .tr::after { transform: translateX(14px); }
.mrz-sw input:disabled { cursor: not-allowed; }
.mrz-sw input:disabled + .tr { opacity: .45; }
.mrz-res { border: 1px solid var(--dsw-alias-border-l1); border-left: 3px solid var(--dsw-alias-state-success-primary); border-radius: 10px; padding: 10px 12px; background: var(--dsw-alias-bg-layer-2); display: grid; gap: 7px; }
.mrz-res[data-ok="0"] { border-left-color: var(--dsw-alias-state-error-primary); }
.mrz-spin { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(255,255,255,.45); border-top-color: #fff; animation: mrzspin .7s linear infinite; display: inline-block; }
.mrz-fade { animation: mrzfade .26s ease; }
.mrz-skel { height: 46px; border-radius: 12px; background: var(--dsw-alias-bg-layer-2); animation: mrzpulse 1.3s ease-in-out infinite; }
.mrz-act { border: none; background: transparent; padding: 0; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; }
.mrz-act:hover { text-decoration: underline; }
@keyframes mrzspin { to { transform: rotate(360deg); } }
@keyframes mrzfade { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@keyframes mrzpulse { 0%, 100% { opacity: .45; } 50% { opacity: .85; } }
`;

    const secondaryStyle = { color: 'var(--dsw-alias-label-secondary)', fontSize: '12px' };
    const warnStyle = { color: 'var(--dsw-alias-state-warn-primary)', fontSize: '12px' };
    const errorStyle = { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' };
    const pageStyle = {
      height: '100%',
      minHeight: 0,
      overflow: 'auto',
      boxSizing: 'border-box',
      padding: '28px 22px 40px',
      color: 'var(--dsw-alias-label-primary)',
      fontSize: '13px',
      lineHeight: 1.5,
    };

    function refreshGlyph(size) {
      const edge = Number.isFinite(size) && size > 0 ? size : 16;
      return h('svg', {
        viewBox: '0 0 16 16',
        width: edge,
        height: edge,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M2.5 8a5.5 5.5 0 0 1 9.4-3.9' }),
      h('path', { d: 'M12.2 1.9v2.6H9.6' }),
      h('path', { d: 'M13.5 8a5.5 5.5 0 0 1-9.4 3.9' }),
      h('path', { d: 'M3.8 14.1v-2.6h2.6' }));
    }

    /** A small clock glyph beside the "resets in ..." countdown. */
    function clockGlyph(size) {
      return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', style: { flex: 'none' }, 'aria-hidden': true },
        h('circle', { cx: 8, cy: 8, r: 6 }),
        h('path', { d: 'M8 4.4V8l2.5 1.5' }));
    }

    // ---- Subscription balance: a module-level store refreshed on a configurable cadence ----
    // The cadence is a user setting, in whole minutes, remembered per browser origin.
    const BALANCE_INTERVAL_KEY = 'dsh-model-refresh:balance-interval-minutes';
    const BALANCE_INTERVAL_DEFAULT = 2;
    const BALANCE_INTERVAL_MIN = 1;
    const BALANCE_INTERVAL_MAX = 24 * 60;
    /** A typed or stored value -> whole minutes inside the allowed range, otherwise null. */
    const parseIntervalMinutes = (value) => {
      if (typeof value === 'string' && value.trim() === '') return null;
      const minutes = typeof value === 'number' ? value : (typeof value === 'string' ? Number(value.trim()) : NaN);
      if (!Number.isInteger(minutes) || minutes < BALANCE_INTERVAL_MIN || minutes > BALANCE_INTERVAL_MAX) return null;
      return minutes;
    };
    const intervalMsFor = (minutes) => minutes * 60_000;
    /** Never throws: without usable browser storage the default cadence applies. */
    const readStoredIntervalMinutes = () => {
      try {
        return parseIntervalMinutes(localStorage.getItem(BALANCE_INTERVAL_KEY)) ?? BALANCE_INTERVAL_DEFAULT;
      } catch (error) {
        return BALANCE_INTERVAL_DEFAULT;
      }
    };
    const balanceInterval = { minutes: readStoredIntervalMinutes() };
    const balanceIntervalListeners = new Set();
    const notifyBalanceInterval = () => balanceIntervalListeners.forEach((listener) => listener());
    /** Store the new interval, then wake the poller and every settings control. False if storage refused. */
    const setBalanceIntervalMinutes = (minutes) => {
      let stored = true;
      try { localStorage.setItem(BALANCE_INTERVAL_KEY, String(minutes)); } catch (error) { stored = false; }
      balanceInterval.minutes = minutes;
      notifyBalanceInterval();
      return stored;
    };
    const useBalanceInterval = () => {
      const [, bump] = useState(0);
      useEffect(() => {
        const notify = () => bump((value) => value + 1);
        balanceIntervalListeners.add(notify);
        return () => { balanceIntervalListeners.delete(notify); };
      }, []);
      return balanceInterval.minutes;
    };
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
    const liveWindows = (balance) => (balance.windows ?? []).filter((window) => window.status !== 3 && typeof window.remainingPercent === 'number');
    const pad2 = (value) => String(value).padStart(2, '0');
    /** Local wall-clock stamp for the tooltip: YYYY-MM-DD HH:mm. */
    const fmtStamp = (ts) => {
      const d = new Date(ts);
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    };
    /** How long until a window resets: days+hours, hours+minutes, or minutes. Empty when unknown. */
    const resetText = (resetAt, t, now) => {
      if (typeof resetAt !== 'number' || !Number.isFinite(resetAt) || resetAt <= 0) return '';
      const left = resetAt - now;
      if (left < 60_000) return t.resetSoon;
      const totalMins = Math.floor(left / 60_000);
      if (totalMins < 60) return t.resetIn(0, 0, totalMins);
      const totalHours = Math.floor(totalMins / 60);
      if (totalHours < 24) return t.resetIn(0, totalHours, totalMins % 60);
      return t.resetIn(Math.floor(totalHours / 24), totalHours % 24, 0);
    };
    /** Re-render on a fixed cadence so countdowns and tooltips stay honest. */
    const useNow = (intervalMs) => {
      const [now, setNow] = useState(() => Date.now());
      useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), intervalMs);
        return () => clearInterval(timer);
      }, [intervalMs]);
      return now;
    };
    // Reset boundaries that were already followed by one forced poll (per provider@boundary).
    const resetKicks = new Set();
    const balanceSummary = (balance, t, now = Date.now()) => {
      if (balance.kind !== 'ok') return balance.message || t.balanceUnavailable;
      const live = liveWindows(balance);
      if (live.length === 0) return balance.message || t.balanceUnavailable;
      return live.map((window) => {
        const reset = resetText(window.resetAt, t, now);
        return `${scopeLabel(window.scope, t)} ${t.remaining(Math.round(window.remainingPercent))}${reset === '' ? '' : ` · ${reset}`}`;
      }).join(' · ');
    };
    const lowBalances = () => balanceState.balances.filter((balance) => balance.low === true);
    const lowTooltip = (t, now = Date.now()) => {
      const lows = lowBalances();
      return lows.length === 0 ? '' : t.lowTooltip(lows.map((balance) => `${balance.name}：${balanceSummary(balance, t, now)}`));
    };
    const fmtAgo = (ts, t) => {
      if (!ts) return t.justNow;
      const mins = Math.floor((Date.now() - ts) / 60_000);
      if (mins < 1) return t.justNow;
      if (mins < 60) return t.minutesAgo(mins);
      return t.hoursAgo(Math.floor(mins / 60));
    };
    // A window is "low" when little is left; colour the bar and the figure together.
    const pctColor = (pct, low) => (low || pct <= 15
      ? 'var(--dsw-alias-state-error-primary)'
      : pct <= 40 ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-state-success-primary)');

    /** The sidebar row glyph; the shell owns the button, label, tooltip and active state. */
    function PanelIcon(props) {
      const balance = useBalance();
      const now = useNow(60_000);
      const size = props?.size;
      const edge = Number.isFinite(size) && size > 0 ? size : 16;
      const glyph = h('span', { style: { display: 'inline-flex', color: 'currentColor' } }, refreshGlyph(edge));
      if (!balance.low) return glyph;
      // A persistent red corner block, visible collapsed and expanded alike; its
      // native title is the hover hint naming the low providers and their balance.
      return h('span', { style: { position: 'relative', display: 'inline-flex' } },
        glyph,
        h('span', {
          title: lowTooltip(dict(), now),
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
      const now = useNow(60_000);
      if (!balance.low || !props?.wide) return null;
      return h('span', {
        title: lowTooltip(t, now),
        style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px', fontWeight: 600, whiteSpace: 'nowrap' },
      }, t.lowBadge);
    }

    function Chip(props) {
      return h('span', { className: props.className ?? 'mrz-chip', style: props.style, title: props.title }, props.children);
    }

    function ProviderRow({ provider, checked, onToggle, t }) {
      const first = (provider.name || provider.id || '?').trim().charAt(0).toUpperCase();
      return h('div', {
        className: 'mrz-prov',
        'data-sel': checked ? '1' : '0',
        onClick: () => onToggle(provider.id),
      },
      h('input', {
        type: 'checkbox',
        checked,
        onClick: (event) => event.stopPropagation(),
        onChange: () => onToggle(provider.id),
      }),
      h('div', { className: 'mrz-badge' }, first),
      h('div', { style: { display: 'grid', gap: '6px', minWidth: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap', minWidth: 0 } },
          h('span', { style: { fontWeight: 650, fontSize: '13.5px' } }, provider.name),
          h('span', { className: 'mrz-mono', style: { ...secondaryStyle, fontSize: '11px', opacity: 0.7 } }, provider.id)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
          h(Chip, {
            className: provider.hasKey ? 'mrz-chip mrz-chip--key' : 'mrz-chip mrz-chip--key no',
          }, h('span', {
            className: 'mrz-dot',
            style: { background: provider.hasKey ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' },
          }), provider.hasKey ? t.keyReady : t.keyMissing),
          h(Chip, null, hostOf(provider.baseURL)),
          h(Chip, null, t.models(provider.modelCount)))));
    }

    function ResultRow({ item, t }) {
      const ok = item.status === 'ok';
      const [open, setOpen] = useState(false);
      const added = ok && Array.isArray(item.added) ? item.added : [];
      const skipped = ok && Array.isArray(item.skipped) ? item.skipped : [];
      const missing = ok && Array.isArray(item.missing) ? item.missing : [];
      const removed = ok && Array.isArray(item.removed) ? item.removed : [];
      const references = ok && Array.isArray(item.references) ? item.references : [];
      const body = [];
      if (ok) {
        body.push(h('div', { key: 'head', style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { fontWeight: 600, color: added.length > 0 ? 'var(--dsw-alias-state-success-primary)' : undefined } },
            added.length > 0 ? t.added(added.length) : t.upToDate),
          h('span', { style: secondaryStyle }, t.via(item.via, item.total))));
        if (added.length > 0) {
          body.push(h('button', {
            key: 'toggle', type: 'button', className: 'mrz-act',
            onClick: () => setOpen((value) => !value),
          }, open ? t.addedToggleHide(added.length) : t.addedToggle(added.length)));
          if (open) {
            body.push(h('div', { key: 'list', style: { display: 'grid', gap: '3px', paddingLeft: '4px' } },
              added.map((model) => h('div', { key: model.id, className: 'mrz-mono', style: { fontSize: '11.5px', display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                h('span', null, model.id),
                model.estimated ? h('span', { style: secondaryStyle }, `(${t.estimated})`) : null))));
          }
        }
        if (skipped.length > 0) body.push(h('div', { key: 'skipped', style: secondaryStyle }, t.skipped(skipped)));
        if (removed.length > 0) body.push(h('div', { key: 'removed', style: warnStyle }, t.removed(removed)));
        else if (missing.length > 0) body.push(h('div', { key: 'missing', style: secondaryStyle }, t.missing(missing)));
        if (references.length > 0) body.push(h('div', { key: 'references', style: warnStyle }, t.references(references)));
      } else {
        body.push(h('div', { key: 'error', style: errorStyle }, item.message));
      }
      return h('div', { className: 'mrz-res', 'data-ok': ok ? '1' : '0' },
        h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' } },
          h('span', { style: { fontWeight: 650 } }, item.name),
          h('span', { className: 'mrz-mono', style: { ...secondaryStyle, fontSize: '11px', opacity: 0.7 } }, item.provider),
          ok ? null : h('span', { style: { ...errorStyle, fontWeight: 600 } }, t.failed)),
        body);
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

      const configured = status !== null && status.configured === true;
      const saveDisabled = busy || ak.trim() === '' || sk.trim() === '';
      return h('div', { className: 'mrz-sub' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { className: 'mrz-dot', style: { background: configured ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' } }),
          h('span', { style: { fontWeight: 650 } }, t.arkCredsTitle),
          configured
            ? h(Chip, null, `${t.arkConfigured}${status.accessKeyMasked ? ` · AK ${status.accessKeyMasked}` : ''}`)
            : null),
        h('div', { style: secondaryStyle }, configured ? t.arkCredsHint : t.arkNotConfigured),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' } },
          h('input', {
            type: 'text', className: 'mrz-input', value: ak, placeholder: t.arkAkPlaceholder,
            autoComplete: 'off', spellCheck: false, onChange: (event) => setAk(event.target.value),
          }),
          h('input', {
            type: 'password', className: 'mrz-input', value: sk, placeholder: t.arkSkPlaceholder,
            autoComplete: 'new-password', onChange: (event) => setSk(event.target.value),
          })),
        h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' } },
          h('button', { type: 'button', className: 'mrz-btn', disabled: saveDisabled, onClick: () => { void save(); } }, busy ? t.arkSaving : t.arkSave),
          configured ? h('button', { type: 'button', className: 'mrz-btn', disabled: busy, onClick: () => { void clear(); } }, t.arkClear) : null),
        note !== '' ? h('div', { style: secondaryStyle }, note) : null,
        error !== '' ? h('div', { style: errorStyle }, error) : null);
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

      const dotColor = phase === 'success' ? 'var(--dsw-alias-state-success-primary)' : phase === 'failed' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-warn-primary)';
      const statusLine = phase === 'success' ? t.bailianSuccess
        : phase === 'failed' ? (state?.message || t.bailianFailed)
        : phase === 'waiting' ? t.bailianWaiting
        : t.bailianIdle;
      const statusStyle = phase === 'success' ? { ...secondaryStyle, color: 'var(--dsw-alias-state-success-primary)' }
        : phase === 'failed' ? errorStyle : secondaryStyle;
      return h('div', { className: 'mrz-sub' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
          h('span', { className: 'mrz-dot', style: { background: dotColor } }),
          h('span', { style: { fontWeight: 650 } }, t.bailianTitle)),
        h('div', { style: secondaryStyle }, t.bailianHint),
        h('div', { style: statusStyle }, statusLine),
        h('div', { style: { display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' } },
          waiting && state?.url
            ? h('a', { href: state.url, target: '_blank', rel: 'noreferrer', className: 'mrz-act', style: { wordBreak: 'break-all' } }, t.bailianOpenLink)
            : null,
          waiting
            ? h('button', { type: 'button', className: 'mrz-btn', disabled: busy, onClick: () => { void cancel(); } }, t.bailianCancel)
            : h('button', { type: 'button', className: 'mrz-btn', disabled: busy, onClick: () => { void login(); } },
              busy ? t.bailianStarting : (phase === 'success' ? t.bailianRelogin : t.bailianLogin))),
        error !== '' ? h('div', { style: errorStyle }, error) : null);
    }

    function BalanceRow({ entry, t }) {
      const planLabel = entry.plan === 'coding' ? t.planCoding : t.planToken;
      const live = liveWindows(entry);
      const now = useNow(30_000);
      const resetSignature = live.map((window) => window.resetAt ?? '').join(',');
      // When a window reports it is due for a reset, re-read the balance once so
      // the percentages do not keep showing yesterday's exhausted value.
      useEffect(() => {
        const due = live.filter((window) => typeof window.resetAt === 'number' && window.resetAt > 0 && window.resetAt <= now);
        if (due.length === 0) return;
        const boundary = Math.max(...due.map((window) => window.resetAt));
        const key = `${entry.provider}@${boundary}`;
        if (resetKicks.has(key)) return;
        resetKicks.add(key);
        void pollBalance(true);
      }, [now, entry.provider, resetSignature]);
      return h('div', { key: entry.provider, className: 'mrz-brow' },
        h('div', { style: { display: 'grid', gap: '7px', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('span', { className: 'mrz-dot', style: { background: entry.low ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-state-success-primary)' } }),
            h('span', { style: { fontWeight: 600 } }, entry.name),
            h(Chip, null, planLabel),
            entry.low ? h('span', { style: { ...errorStyle, fontWeight: 600 } }, t.balanceLow) : null),
          live.length > 0
            ? h('div', { style: { display: 'grid', gap: '5px' } },
              live.map((window) => {
                const pct = Math.round(window.remainingPercent);
                const countdown = resetText(window.resetAt, t, now);
                const cells = [
                  h('span', { key: 'label', style: secondaryStyle }, scopeLabel(window.scope, t)),
                  h('div', { key: 'bar', className: 'mrz-bar' }, h('i', { style: { width: `${Math.max(2, Math.min(100, pct))}%`, background: pctColor(pct, entry.low) } })),
                  h('span', { key: 'pct', style: { ...secondaryStyle, textAlign: 'right', color: pctColor(pct, entry.low), fontVariantNumeric: 'tabular-nums' } }, t.remaining(pct)),
                ];
                if (countdown !== '') {
                  // Second line, aligned under the progress bar (column 2 of the grid).
                  cells.push(
                    h('span', { key: 'reset-gap' }),
                    h('span', {
                      key: 'reset',
                      title: t.resetAt(fmtStamp(window.resetAt)),
                      style: { ...secondaryStyle, fontSize: '11px', opacity: 0.8, display: 'inline-flex', alignItems: 'center', gap: '4px', fontVariantNumeric: 'tabular-nums' },
                    }, clockGlyph(10), countdown),
                    h('span', { key: 'reset-tail' }));
                }
                return h('div', { key: window.scope, style: { display: 'grid', gridTemplateColumns: '52px minmax(0, 1fr) 74px', alignItems: 'center', columnGap: '10px', rowGap: '2px' } }, cells);
              }))
            : h('div', { style: secondaryStyle }, entry.message || t.balanceUnavailable)),
        entry.kind !== 'ok' ? null : null);
    }

    /** Inline setting under the balance card title: how often the card refreshes by itself. */
    function BalanceIntervalSetting({ t }) {
      const minutes = useBalanceInterval();
      const [draft, setDraft] = useState(() => String(minutes));
      const [notice, setNotice] = useState(null);
      // Follow changes made elsewhere (another window, or a reset to the default).
      useEffect(() => { setDraft(String(minutes)); }, [minutes]);
      const parsed = parseIntervalMinutes(draft);
      const save = () => {
        if (parsed === null) {
          setNotice({ kind: 'warn', text: t.balanceRefreshInvalid });
          return;
        }
        if (parsed === minutes) return;
        const stored = setBalanceIntervalMinutes(parsed);
        setNotice({ kind: stored ? 'ok' : 'warn', text: stored ? t.balanceRefreshSaved : t.balanceRefreshUnsaved });
      };
      return h('div', { className: 'mrz-bal-set' },
        h('label', { htmlFor: 'mrz-bal-interval', style: { fontWeight: 600, color: 'var(--dsw-alias-label-primary)' } }, t.balanceAutoRefresh),
        h('form', { className: 'mrz-bal-form', onSubmit: (event) => { event.preventDefault(); save(); } },
          h('span', null, t.balanceRefreshEvery),
          h('input', {
            id: 'mrz-bal-interval',
            className: 'mrz-input mrz-interval',
            type: 'number',
            min: BALANCE_INTERVAL_MIN,
            max: BALANCE_INTERVAL_MAX,
            step: 1,
            inputMode: 'numeric',
            value: draft,
            title: t.balanceRefreshRange,
            'aria-label': `${t.balanceAutoRefresh} (${t.balanceRefreshRange})`,
            onChange: (event) => { setDraft(event.target.value); setNotice(null); },
          }),
          h('span', null, t.balanceRefreshMinutes),
          // Enabled whenever the value is not the one in force, so an invalid draft can
          // be submitted and receive the explicit range message instead of a dead button.
          h('button', { type: 'submit', className: 'mrz-btn mrz-btn-line', disabled: parsed === minutes }, t.balanceRefreshSave)),
        notice === null
          ? null
          : h('span', { role: 'status', style: { fontSize: '11.5px', color: notice.kind === 'ok' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-warn-primary)' } }, notice.text));
    }

    /** A card summarising every subscription plan's balance, with a manual refresh. */
    function BalancePanel({ t }) {
      const balance = useBalance();
      if (!balance.available) return null;
      const entries = balance.balances.filter((entry) => entry.plan !== '');
      if (entries.length === 0) return null;
      return h('div', { className: 'mrz-card mrz-fade' },
        h('div', { className: 'mrz-card-hd' },
          h('span', { className: 'mrz-card-ttl' }, refreshGlyph(15), t.balanceTitle),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
            h('span', { style: { ...secondaryStyle, opacity: 0.75 } }, t.updated(fmtAgo(balance.updatedAt, t))),
            h('button', { type: 'button', className: 'mrz-btn', onClick: () => { void pollBalance(true); } }, t.balanceRefresh))),
        h(BalanceIntervalSetting, { t }),
        h('div', { className: 'mrz-card-bd' },
          entries.map((entry) => h(BalanceRow, { key: entry.provider, entry, t }))),
        balance.low ? h('div', { className: 'mrz-card-bd', style: { ...warnStyle, borderTop: '1px solid var(--dsw-alias-border-l1)' } }, t.lowHint) : null);
    }

    /** Ark AK/SK and Bailian OAuth live in their own card so the balance summary stays clean. */
    function ConnectionPanel({ t, balances }) {
      const needArk = balances.some((entry) => entry.plan === 'coding');
      const needBailian = balances.some((entry) => entry.login === 'bailian');
      if (!needArk && !needBailian) return null;
      return h('div', { className: 'mrz-card mrz-fade' },
        h('div', { className: 'mrz-card-hd' },
          h('span', { className: 'mrz-card-ttl' }, h('span', { className: 'mrz-dot', style: { background: 'var(--dsw-alias-brand-primary)' } }), t.connectionTitle)),
        h('div', { className: 'mrz-card-bd', style: { gap: '12px' } },
          h('div', { style: secondaryStyle }, t.connectionHint),
          needArk ? h(ArkCredsForm, { t }) : null,
          needBailian ? h(BailianLogin, { t }) : null));
    }

    function ModelRefreshPage() {
      const t = useText();
      const balance = useBalance();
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

      const readyCount = providers?.filter((provider) => provider.hasKey).length ?? 0;
      const total = providers?.length ?? 0;
      const results = outcome && Array.isArray(outcome.results) ? outcome.results : [];
      const addedCount = results.reduce((sum, item) => sum + (Array.isArray(item.added) ? item.added.length : 0), 0);
      const removedCount = results.reduce((sum, item) => sum + (Array.isArray(item.removed) ? item.removed.length : 0), 0);
      const failedCount = results.filter((item) => item.status !== 'ok').length;

      const listBody = providers === null
        ? h('div', { style: { display: 'grid', gap: '10px' } },
          loadError === ''
            ? [0, 1, 2].map((index) => h('div', { key: index, className: 'mrz-skel' }))
            : h('div', { style: errorStyle }, `${t.loadFailed}：${loadError}`))
        : providers.length === 0
          ? h('div', { style: { ...secondaryStyle, padding: '8px 2px' } }, t.noProviders)
          : providers.map((provider) => h(ProviderRow, {
            key: provider.id,
            provider,
            checked: selected.has(provider.id),
            onToggle: toggle,
            t,
          }));

      const connectionEntries = balance.balances.filter((entry) => entry.plan !== '' || entry.login);

      return h('div', { className: 'mrz', style: pageStyle },
        h('style', null, CSS),
        h('div', { style: { width: '100%', maxWidth: '900px', margin: '0 auto', display: 'grid', gap: '18px' } },
          // Header with the page's own identity plus a quick status strip.
          h('div', { style: { display: 'grid', gap: '12px' } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '13px' } },
              h('div', { className: 'mrz-badge', style: { width: '42px', height: '42px', borderRadius: '13px' } }, refreshGlyph(22)),
              h('div', { style: { display: 'grid', gap: '3px', minWidth: 0 } },
                h('div', { style: { fontWeight: 700, fontSize: '20px', letterSpacing: '.2px' } }, t.title),
                h('div', { style: { ...secondaryStyle, maxWidth: '620px' } }, t.hint))),
            providers !== null && total > 0
              ? h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                h(Chip, null, t.totals(total)),
                h(Chip, { className: 'mrz-chip mrz-chip--key' }, h('span', { className: 'mrz-dot', style: { background: 'var(--dsw-alias-state-success-primary)' } }), t.ready(readyCount)))
              : null),
          h(BalancePanel, { t }),
          balance.available ? h(ConnectionPanel, { t, balances: connectionEntries }) : null,
          // Providers: list on top, the write action parked in the card footer.
          h('div', { className: 'mrz-card' },
            h('div', { className: 'mrz-card-hd' },
              h('span', { className: 'mrz-card-ttl' }, h('span', { className: 'mrz-dot', style: { background: 'var(--dsw-alias-brand-primary)' } }), t.providersTitle),
              h('div', { style: { display: 'flex', gap: '4px', flexWrap: 'wrap' } },
                h('button', {
                  type: 'button', className: 'mrz-btn', disabled: busy || providers === null,
                  onClick: () => setSelected(new Set((providers ?? []).filter((provider) => provider.hasKey).map((provider) => provider.id))),
                }, t.selectAll),
                h('button', { type: 'button', className: 'mrz-btn', disabled: busy || selected.size === 0, onClick: () => setSelected(new Set()) }, t.clear),
                h('button', { type: 'button', className: 'mrz-btn', disabled: busy, onClick: () => { void load(); } }, t.reload))),
            h('div', { className: 'mrz-card-bd' }, listBody),
            h('div', { className: 'mrz-foot' },
              h('label', {
                style: { display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: pruneAvailable ? 'pointer' : 'not-allowed', maxWidth: '520px' },
                title: pruneAvailable ? undefined : t.hostStale,
              },
              h('span', { className: 'mrz-sw' },
                h('input', {
                  type: 'checkbox', checked: prune && pruneAvailable, disabled: !pruneAvailable,
                  onChange: (event) => setPrune(event.target.checked),
                }),
                h('span', { className: 'tr' })),
              h('div', { style: { display: 'grid', gap: '2px', minWidth: 0 } },
                h('div', { style: { fontWeight: 600 } }, t.prune),
                h('div', { style: secondaryStyle }, t.pruneHint),
                providers !== null && !pruneAvailable ? h('div', { style: warnStyle }, t.hostStale) : null)),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } },
                h('span', { style: secondaryStyle }, t.selectedCount(selected.size, total)),
                h('button', {
                  type: 'button', className: 'mrz-btn-primary', disabled: busy || selected.size === 0,
                  onClick: () => { void update(); },
                }, busy ? h('span', { className: 'mrz-spin' }) : refreshGlyph(14), busy ? t.updating : t.update))),
            updateError === '' ? null : h('div', { className: 'mrz-card-bd', style: { ...errorStyle, borderTop: '1px solid var(--dsw-alias-border-l1)' } }, `${t.updateFailed}：${updateError}`)),
          // Results appear only after a run, as their own card.
          outcome === null ? null : h('div', { className: 'mrz-card mrz-fade' },
            h('div', { className: 'mrz-card-hd' },
              h('span', { className: 'mrz-card-ttl' }, h('span', { className: 'mrz-dot', style: { background: failedCount > 0 ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-state-success-primary)' } }), t.results),
              h('span', { style: secondaryStyle }, t.resultsSummary(addedCount, removedCount, failedCount))),
            h('div', { className: 'mrz-card-bd' },
              results.map((item) => h(ResultRow, { key: item.provider, item, t })),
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
      // Refresh subscription balance for as long as the plugin is loaded, independent of
      // whether the page is open, so the sidebar marker stays current. Each round reads
      // the cadence from the user setting; saving a new one restarts the wait from now.
      // The manual "Refresh" button keeps polling immediately without touching this timer.
      ctx.effect(() => {
        let timer = null;
        let disposed = false;
        let generation = 0;
        const schedule = (delayMs) => {
          const mine = ++generation;
          timer = setTimeout(() => {
            if (disposed || mine !== generation) return;
            void pollBalance(false);
            schedule(intervalMsFor(balanceInterval.minutes));
          }, delayMs);
        };
        const reschedule = () => {
          if (disposed) return;
          clearTimeout(timer);
          schedule(intervalMsFor(balanceInterval.minutes));
        };
        balanceIntervalListeners.add(reschedule);
        void pollBalance(false);
        schedule(intervalMsFor(balanceInterval.minutes));
        return () => {
          disposed = true;
          generation += 1;
          clearTimeout(timer);
          balanceIntervalListeners.delete(reschedule);
        };
      }, 'model-refresh: balance poller');
      // Another window on the same origin changed the setting: follow it without a reload.
      ctx.effect(() => {
        const onStorage = (event) => {
          if (event.key !== BALANCE_INTERVAL_KEY) return;
          const minutes = parseIntervalMinutes(event.newValue) ?? BALANCE_INTERVAL_DEFAULT;
          if (minutes === balanceInterval.minutes) return;
          balanceInterval.minutes = minutes;
          notifyBalanceInterval();
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
      }, 'model-refresh: balance interval sync');
    }

    return {
      inject, apply,
      __test: {
        resetText, fmtStamp, TEXT,
        parseIntervalMinutes, intervalMsFor, readStoredIntervalMinutes, setBalanceIntervalMinutes, balanceInterval,
        BALANCE_INTERVAL_KEY, BALANCE_INTERVAL_DEFAULT, BALANCE_INTERVAL_MIN, BALANCE_INTERVAL_MAX,
      },
    };
  },
});
