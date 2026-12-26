# 更新模型 / Update models

## 做什么

左侧边栏面板列表里的「更新模型」页面列出**绑定了 API Key 的模型供应商**（pi-ai 配置里的
`providers`），勾选后点「更新」，逐个请求供应商自己的模型列表接口，把配置里还没有的模型补进去。

- 只列出 pi-ai（`@deepseek-ai/dsh-llm-pi-ai`）配置里的供应商，且必须同时有 API Key
  （`apiKeyEnv` 或内联 `apiKey`）和接口地址（`baseURL` 或 pi-ai 目录里的默认地址）。
- 由其他插件自己实现适配器的反代供应商、以及 DeepSeek 官方供应商都不在这个列表里。
- 默认**只增不删**：已经配置过的模型不会被删除或改顺序；接口不再返回的模型只会在结果里提示。
- 打开「以接口为准」后，接口不再返回的已配置模型会被删除；结果里会同时列出仍然引用了
  被删除模型的其他配置（例如默认模型、提示词改写模型），方便回头检查。

## 页面结构（v1.2.0 重设计）

页面拆成几张独立的卡片，样式全部取自 DSH 主题 token，深浅色模式自适应：

1. **页头**：标题、说明，以及供应商总数 / 密钥可用数统计。
2. **订阅余额**：每个订阅计划一行，带剩余量进度条（按余量绿 / 黄 / 红着色）和刷新倒计时
   （如「4 小时后刷新」，悬停看确切的本地时间）；可手动刷新。标题下方是「自动刷新间隔」设置
   （每 N 分钟，保存后生效）。
3. **订阅连接 / 登录**：火山 Ark 的 AK/SK 录入与百炼 OAuth 登录，仅在需要时出现。
4. **模型供应商**：列表行含复选框、首字母徽标、名称、id、密钥状态、接口域名、模型数量，
   选中态高亮；底部为「以接口为准」开关、已选计数与「更新」按钮。
5. **更新结果**：仅在跑完后出现，头部汇总新增 / 删除 / 失败数，新增模型列表可折叠展开。

## 怎么更新

每个供应商按 OpenAI 兼容 → Anthropic → Gemini 三种协议依次尝试 `GET …/models`，
取第一个能返回模型列表的结果。新模型的 `contextWindow` / `maxTokens` / `input`
若接口没有给出，就沿用该供应商现有模型里最常见的值，结果里会标「上限为估算值」。
明显的非对话模型（向量、重排、语音、图片、视频、审核等）会被跳过并列出 id。

写入前先把 `cordis.patch.yml` 备份成 `cordis.patch.yml.bak-model-refresh-<时间戳>`，
再通过 DSH 的配置编辑器一次性写入所选供应商，供应商配置热更新后立即生效。
接口探测失败的供应商不会被改动。

## 订阅余额 / 百炼登录

「订阅余额」卡片按供应商显示各订阅计划的剩余量，可手动刷新（结果缓存约 5 分钟）；
火山 Ark 的 AK/SK 与百炼 OAuth 登录则放在单独的「订阅连接 / 登录」卡里，仅在需要时出现：

- **MiniMax**（Token Plan）：用 API Key 调 `remains_percent` 接口，显示每次请求 / 每周窗口剩余。
- **火山方舟 Ark**（Coding Plan）：用页面填写并保存到 DSH 凭据的火山 AK/SK 调 `GetCodingPlanUsage`，
  显示 5 小时 / 每周 / 每月窗口剩余；任一层剩余低于 10% 时整卡标记「余额偏低」。
- **百炼 / 通义千问**（Token Plan）：余额来自 `bl`（bailian-cli）控制台的 OAuth 登录态，而非 API Key。
  页面会显示「登录百炼」按钮（走 `bl auth login --oauth`），登录后通过 `bl usage token-plan` 读取
  本月额度剩余。未装 `bl` 或未登录时给出提示，不影响其余供应商。

v1.3.0 起，每个窗口在进度条下方显示距下次刷新的倒计时（每 30 秒更新一次；剩余不足一分钟
显示「即将刷新」），悬停可看本地时间的刷新时刻；到达刷新时刻后自动重新读取一次余额。
三家接口返回的刷新时间统一归一化为毫秒时间戳（`resetAt`），倒计时据此计算。

v1.4.0 起，余额自动刷新的间隔可以在卡片标题下方自己设置：在「自动刷新间隔」里填
1–1440 的整数分钟（默认 2 分钟）后点「保存」或按回车，轮询计时器会从此刻起按新间隔重新计时，
以后每一轮都沿用该值（保存不额外触发一次请求）。「刷新」按钮保留，点击立即强制刷新一次，
不改变自动刷新的计时；到达窗口刷新时间点的主动拉取同样保留。
设置保存在浏览器 `localStorage`（键 `dsh-model-refresh:balance-interval-minutes`），
刷新页面后在同一个 DSH 页面地址下仍然有效；同一地址的其他窗口会通过 `storage` 事件即时跟随。
浏览器存储不可用（读不到或写不进）时退回默认 2 分钟，保存后仅在本次运行内生效并给出提示。

## What it does

The "Update models" panel in the sidebar lists the pi-ai providers bound to an API
key and an endpoint. Pressing Update queries each selected provider's own model
listing and adds the models that are not configured yet. Providers implemented by
another plugin's adapter and the official DeepSeek provider are never listed.

The write is only-add by default. With the "treat the endpoint as the source of
truth" option on, configured models the endpoint no longer advertises are deleted,
and the result lists any other configuration that still names a deleted model. The
patch file is backed up before every write, and a provider whose probe fails is
left untouched.

The balance card reports each provider's subscription plan quota (MiniMax Token Plan,
Volcengine Ark Coding Plan, Bailian Token Plan). Bailian usage is read through the
`bl` CLI's console OAuth login, not the API key, so the card offers a "Log in to
Bailian" action and a monthly-remaining figure once `bl usage token-plan` returns data.

Since v1.3.0 each window shows a countdown to its next reset under the bar (refreshed every
30 seconds; "resetting soon" in the final minute), with the exact local reset time on
hover, and the balance is re-read once the reset moment passes. Reset timestamps from all
three providers are normalized to epoch milliseconds (`resetAt`).

Since v1.4.0 the auto-refresh cadence is a setting in the balance card: enter a whole number
of minutes from 1 to 1440 (default 2) and press Save (or Enter). The poll timer restarts
from that moment with the new interval and keeps using it for every later round; saving
does not send an extra request. The manual "Refresh" button is unchanged: it forces an
immediate refresh without touching the timer, and the re-read at a window's reset moment
stays in place as well. The value is kept in browser `localStorage` under
`dsh-model-refresh:balance-interval-minutes`, so it survives a page reload on the same DSH
page origin; other windows on that origin follow it through the `storage` event. When
browser storage is unavailable the plugin falls back to 2 minutes (a save then applies only
to the current session and says so).

As of v1.2.0 the page is a set of cards — header, balance, subscriptions & login, providers,
and results — styled entirely from DSH theme tokens so it adapts to light and dark mode.
Provider rows show key status, endpoint host, and model count with a highlighted selected
state; the results card summarizes added / removed / failed and can expand the added-model
list. This changed only the browser-side `client.js`: the Host routes and the
`/api/model-refresh/*` contract are unchanged and `HOST_VERSION` stays 6, so upgrading needs
only a page refresh, not a DSH restart.
