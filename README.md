# dsh-model-refresh

DeepSeek Harness（DSH）插件：在左侧边栏加一个「更新模型」入口。勾选供应商、点「更新」，
从各供应商自己的模型列表接口拉取最新可用模型，写进当前 profile 的配置。

## 功能

- 只列出 pi-ai（`@deepseek-ai/dsh-llm-pi-ai`）配置里**同时绑定了 API Key 和接口地址**的供应商；
  由其他插件自己实现适配器的反代供应商、以及 DeepSeek 官方供应商不显示。
- 每个供应商按 OpenAI 兼容 → Anthropic → Gemini 三种协议依次尝试 `GET …/models`，
  取第一个能返回模型列表的结果。
- 默认**只增不删**：已配置的模型不会被删除或改顺序；接口不再返回的模型只在结果里提示。
- 打开「以接口为准」后，接口不再返回的已配置模型会被删除，结果里同时列出仍然引用了
  被删除模型的其他配置（例如默认模型、提示词改写模型），方便回头检查。
- 新模型的 `contextWindow` / `maxTokens` / `input` 若接口没有给出，沿用该供应商现有模型里
  最常见的值，结果里标「上限为估算值」。
- 跳过明显的非对话模型（向量、重排、语音、图片、视频、审核等）并列出 id。
- 写入前先把 `cordis.patch.yml` 备份成 `cordis.patch.yml.bak-model-refresh-<时间戳>`，
  再通过 DSH 的配置编辑器一次性写入所选供应商，配置热更新后立即生效。
  接口探测失败的供应商不会被改动。
- **订阅余额**：页面按供应商显示各订阅计划的剩余量（MiniMax Token Plan、火山方舟 Ark
  Coding Plan、百炼 Token Plan），带剩余进度条，可手动刷新（结果缓存约 5 分钟）；每个窗口
  还显示距离下次刷新的倒计时（如「4 小时后刷新」，悬停看确切时间，到点自动重新读取）；
  余额偏低时侧栏面板图标出现红色角标。余额卡片里可设置**自动刷新间隔**（1–1440 整数分钟，
  默认 2 分钟，保存后立即按新间隔重新计时；「刷新」按钮仍可随时手动刷新），设置保存在浏览器
  本地存储，同一页面地址的窗口之间即时同步。火山 AK/SK 保存到 DSH 凭据存储，百炼登录走 `bl` CLI
  的控制台 OAuth，均不写入系统环境变量。
- **界面**（v1.2.0 起重设计）：页头 / 订阅余额 / 订阅连接 / 模型供应商 / 更新结果各自成卡；
  供应商行显示密钥状态、接口域名与模型数量，选中态高亮；样式全部取自 DSH 主题 token，
  深浅色模式适配。

## 安装

在 DSH 的 **插件（Plugins）** 页 → **添加插件**，输入：

```
github:fclovemimi/dsh-model-refresh
```

也可以用完整 git 地址 `git+https://github.com/fclovemimi/dsh-model-refresh.git`。
从 GitHub 安装要求运行 DSH 的机器上有 git（pnpm 用它拉取仓库）。

或者克隆/下载本仓库后，在「添加插件」里填仓库目录的绝对路径。
本地目录安装是链接方式，装好后不要移动或删除该目录。

安装后刷新页面，左侧边栏面板列表里会出现「更新模型」。

## 从 GitHub Release 安装 / 更新

每个版本都会在 [Releases](https://github.com/fclovemimi/dsh-model-refresh/releases) 发布，
并附带一个与包内容完全一致的 tarball 产物（如 `dsh-model-refresh-<版本>.tgz`，解包后在 `package/` 目录里）。

**跟最新版安装（推荐）**：按上面的方式用 `github:fclovemimi/dsh-model-refresh` 添加即可。

**更新已装的 GitHub 安装**：在 DSH 的 **插件** 页对该插件重新执行添加 / 重装，DSH 会重新拉取仓库；
完成后刷新页面。若提示页面与 Host 版本不一致（见「兼容性」），重启 DSH 即可。

**固定到某个 Release（例如 `v1.3.0`）**——适合想要可复现版本的场景：

```bash
git clone https://github.com/fclovemimi/dsh-model-refresh.git
cd dsh-model-refresh
git checkout v1.3.0
```

然后在「添加插件」里填这个目录的绝对路径。这是链接式安装：目录之后不要移动或删除；
想换版本，在同一个目录里 `git fetch --tags && git checkout <新版本标签>`，再刷新页面。

也可以直接下载 Release 页面上的 tarball 产物，解包后用其中的 `package/` 目录填绝对路径安装，
效果与 checkout 标签相同（产物就是按标签打出来的包）。

## 使用

1. 打开左侧边栏的「更新模型」。
2. 勾选要更新的供应商。
3. 点「更新」，等待逐个供应商探测与写入；结果里会列出新增模型、估算上限、
   跳过的非对话模型，以及接口不再返回的模型。
4. 想清理已下线的模型时，打开「以接口为准」再更新一次，并检查结果里的「仍被引用」清单。

## 兼容性

- 在 DSH 0.2.2-rc.5 上验证通过；插件未声明 `engines.dsh`，安装时不做版本门槛。
- 页面与 Host 之间有版本握手：若 Host 仍在运行旧版插件（例如刚更新完还没重启），
  「以接口为准」选项会保持禁用，重启 DSH 后恢复。

## 测试

```bash
node tests/unit.mjs        # 协议解析与过滤逻辑
node tests/host-mock.mjs   # Host 路由与写入流程（mock 环境）
node tests/live-probe.mjs  # 可选：只读探测本机 profile 配置的真实供应商
```

`live-probe.mjs` 默认读取 `~/.dsh/.credentials.yaml`（可用环境变量 `DSH_CREDENTIALS_FILE`
覆盖路径）；探测目标是示例，请改成你自己 profile 里的供应商。API Key 不会被打印。

## 许可证

MIT，见 [LICENSE](LICENSE)。

---

# English

A DeepSeek Harness (DSH) plugin that adds an "Update models" panel to the sidebar.
It lists the pi-ai providers bound to both an API key and an endpoint (providers
implemented by another plugin's adapter, and the official DeepSeek provider, are
never listed), queries each selected provider's own `GET …/models` endpoint
(OpenAI-compatible → Anthropic → Gemini, first successful response wins), and adds
the models that are not configured yet.

The write is add-only by default. With "treat the endpoint as the source of truth"
enabled, configured models the endpoint no longer advertises are deleted, and the
result lists any other configuration that still names a deleted model. The patch
file is backed up before every write; a provider whose probe fails is left untouched.

The page also reports subscription-plan balance per provider (MiniMax Token Plan,
Volcengine Ark Coding Plan, Bailian Token Plan) with remaining-quota bars and a manual
refresh (~5-minute cache). Each window also shows a countdown to its next reset (e.g.
"resets in 4h 12m", with the exact local time on hover); the balance is re-read once the
reset moment passes. A low balance raises a red corner marker on the sidebar icon.
The auto-refresh cadence is a setting right in the balance card: pick any whole number of
minutes from 1 to 1440 (default 2). Saving restarts the wait from that moment while the
manual "Refresh" button keeps working as before. The value lives in browser storage and
follows changes made in other windows of the same page origin.
Ark AK/SK are stored in the DSH credential store and Bailian signs in through the `bl`
CLI's console OAuth — neither touches environment variables. As of v1.2.0 the layout is a
set of cards (header / balance / subscriptions & login / providers / results) styled
entirely from DSH theme tokens, so it adapts to light and dark mode.

See [CHANGELOG.md](CHANGELOG.md) for the full history.

Install from DSH's Plugins page → Add plugin with `github:fclovemimi/dsh-model-refresh`
(git must be available on the machine running DSH), or install a local checkout by
its absolute directory path. Verified on DSH 0.2.2-rc.5. MIT licensed.

## Install / update from a GitHub Release

Every version ships as a GitHub Release with a tarball asset of the same bundle
content. To track the latest, add the plugin with `github:fclovemimi/dsh-model-refresh`
and re-add it later to pull the newest commit; refresh the page (restart DSH if the
panel reports a host/client version mismatch). To pin a release, clone the repo,
`git checkout v1.3.0`, and add that directory by absolute path — a link install, so
keep the directory in place; switch versions by checking out another tag and
refreshing. Extracting the release tarball and adding its inner `package/` directory
is equivalent to checking out the tag.
