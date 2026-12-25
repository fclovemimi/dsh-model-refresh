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

## 怎么更新

每个供应商按 OpenAI 兼容 → Anthropic → Gemini 三种协议依次尝试 `GET …/models`，
取第一个能返回模型列表的结果。新模型的 `contextWindow` / `maxTokens` / `input`
若接口没有给出，就沿用该供应商现有模型里最常见的值，结果里会标「上限为估算值」。
明显的非对话模型（向量、重排、语音、图片、视频、审核等）会被跳过并列出 id。

写入前先把 `cordis.patch.yml` 备份成 `cordis.patch.yml.bak-model-refresh-<时间戳>`，
再通过 DSH 的配置编辑器一次性写入所选供应商，供应商配置热更新后立即生效。
接口探测失败的供应商不会被改动。

## 订阅余额 / 百炼登录

页面顶部的「订阅余额」卡片按供应商显示各订阅计划的剩余量，可手动刷新（结果缓存约 5 分钟）：

- **MiniMax**（Token Plan）：用 API Key 调 `remains_percent` 接口，显示每次请求 / 每周窗口剩余。
- **火山方舟 Ark**（Coding Plan）：用页面填写并保存到 DSH 凭据的火山 AK/SK 调 `GetCodingPlanUsage`，
  显示 5 小时 / 每周 / 每月窗口剩余；任一层剩余低于 10% 时整卡标记「余额偏低」。
- **百炼 / 通义千问**（Token Plan）：余额来自 `bl`（bailian-cli）控制台的 OAuth 登录态，而非 API Key。
  页面会显示「登录百炼」按钮（走 `bl auth login --oauth`），登录后通过 `bl usage token-plan` 读取
  本月额度剩余。未装 `bl` 或未登录时给出提示，不影响其余供应商。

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
