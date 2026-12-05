# @blksword/dsh-flowus

[English](./README.en.md) | 中文

DeepSeek Harness（DSH）的 FlowUs 集成插件。该插件在宿主进程内完成面向 FlowUs 官方 MCP 服务器（`https://mcp.flowus.cn/message`）的 OAuth 2.1 授权（RFC 9728 元数据发现、RFC 7591 动态客户端注册、PKCE S256），将服务器公布的工具注册为 Agent 原生工具，并提供 `/flowus` 命令与设置面板页面。授权过程不使用静态令牌。

## 功能范围

- **浏览器授权。** 面向 FlowUs 官方 MCP 服务器完成 OAuth 2.1 授权码流程，回调地址为 `127.0.0.1` 上的 loopback 监听。访问令牌与刷新令牌保存在插件私有状态文件中，由插件自动续期。
- **原生工具。** 将 FlowUs MCP 服务器公布的工具注册至 DSH 工具注册表，命名规则与 DSH 内置 MCP 桥一致，即 `mcp__flowus__<工具名>`。
- **`/flowus` 命令。** 提供状态查询、授权、登出、工具列表、直接调用、重连与帮助。
- **设置面板页面。** 设置面板中的独立 FlowUs 页面：授权与连接状态、服务器版本、工具目录（可按名称或描述搜索，并标注只读/写入），以及授权、重连、登出、刷新操作；凭据路径与授权地址可一键复制，登录等待期间自动轮询，切回标签页时立即刷新。
- **系统提示词段落。** 将服务器 instructions 与当前工具目录并入系统提示词；未授权时给出明确的操作指引。
- **随包发布的 FlowUs Skill。** 仓库根目录的 `SKILL.md` 随包发布；宿主提供 `ctx.skills` 时，插件把它注册为运行时 skill（`source: bundled`），因此装好插件后模型即可看到「先查参数、一次一个调用、每个 ID 都要有来源」这套操作规则。项目内同名 skill 优先级更高，可覆盖它。

## 背景

DSH 内置的 `@deepseek-ai/dsh-mcp-client` 支持 `stdio` 与 `streamable-http`（自定义请求头）两种接入方式，不支持 MCP OAuth。FlowUs 官方 MCP 服务器采用 OAuth 2.1，并要求客户端在无法完成授权流程时明确报告，而非退回静态令牌。本插件实现该 OAuth 客户端流程，并将发现的工具桥接至 `ctx.tools`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`（见“兼容性”） |
| Node.js | `>= 22` |

## 安装

### 从 npm 安装

> npm 上的版本可能滞后于 git 标签（发布需要人工完成 2FA 批准）。若目标版本尚未上架，请用下面的 GitHub 安装路径或 Release 附带的 tarball。

```powershell
dsh plugin --profile web add @blksword/dsh-flowus@latest
```

`dsh plugin add` 的执行过程如下：

1. 通过 pnpm 安装该包；
2. 识别包内声明的 `dsh.bundle.patch`，并将 `@blksword/dsh-flowus` 追加至 `dsh.profile.bundles`（无需手工编辑 `package.json`）；
3. 通过 peer 依赖解析到 DSH 安装内提供的 `@deepseek-ai/*` 实现。

pnpm 11 的 `minimumReleaseAge` 默认值为 1440 分钟：发布不足 24 小时的版本在解析 `@latest` 时会被跳过，解析结果回退至上一版本，且退出码仍为成功。安装最新发布时应指定确切版本号：

```powershell
dsh plugin --profile web add @blksword/dsh-flowus@0.2.0
```

### 从 GitHub 安装

仓库为公开仓库，可不经 registry 直接安装：

```powershell
dsh plugin --profile web add github:BlkSword/dsh-flowus
```

该路径已完成端到端验证：pnpm 可解析 git 依赖，bundle 条目写入 `dsh.profile.bundles`，加载器完成组合与导入（`dsh --profile <名称> --dump-config` 与 `--dump-config-schema` 均通过）。如需可复现的安装，可使用 `github:BlkSword/dsh-flowus#<commit-sha>` 指定提交；后续通过 `dsh plugin --profile web update @blksword/dsh-flowus` 获取更新。

### 从本地检出安装

```powershell
# 1. 打包至 profile 目录
npm pack --pack-destination "$env:USERPROFILE\.dsh\profiles\web"

# 2. 在 profile 目录中安装（使用相对路径）
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.2.0.tgz"
```

> Windows 说明：pnpm 会将 `link:D:/...`、`file:D:/...` 形式的绝对路径按相对路径解析，从而生成指向 `...\profiles\web\D:\...` 的无效链接。因此应先将 tarball 打包至 profile 目录，再使用上述相对 `file:` 说明符。

### 安装后操作

重启 `dsh web` 并刷新浏览器页面。客户端入口图（`window.__DSH_BOOT__`）在进程启动时组装，默认配置下 `dsh-hmr` 的 `root: []` 仅保留显式配置监视点，因此新增插件不会热加载进正在运行的进程。重启后可通过 `/flowus status` 或“设置 → FlowUs”确认加载结果。

## 兼容性

本版本支持的 DSH 版本为 `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`，不支持其他版本。peer 依赖与兼容性记录仅声明这四个版本。

| DSH 版本 | `@deepseek-ai/cordis` | `@deepseek-ai/schemastery` |
| --- | --- | --- |
| `0.2.0-rc.2` | `~4.0.4` | `~3.18.4` |
| `0.2.1-alpha.1` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.1-alpha.2` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.2-rc.5` | `~4.1.0` | `~3.19.0` |

peer 依赖声明方式：`@deepseek-ai/dsh-*` 采用精确版本析取 `0.2.0-rc.2 || 0.2.1-alpha.1 || 0.2.1-alpha.2 || 0.2.2-rc.5`；`@deepseek-ai/cordis` 与 `@deepseek-ai/schemastery` 采用成对范围 `~4.0.4 || ~4.0.5-alpha.1 || ~4.1.0` 与 `~3.18.4 || ~3.18.5-alpha.1 || ~3.19.0`。上述 `@deepseek-ai/*` 包均由当前 dsh profile 提供，不应另行添加依赖。

预发布版本的范围分支是必需项：预发布版本仅在比较符于同一 `major.minor.patch` 上带预发布标识时才满足范围，因此 `~4.0.4` 不接受 `4.0.5-alpha.1`，`0.2.0-rc.2` 亦不接受 `0.2.1-alpha.1`。

**0.2.2 线的适配记录。** 在 `0.2.2-rc.5`（配套 `cordis@4.1.0`、`schemastery@3.19.0`、`dsh-tools@0.2.2-rc.5`）上：两个类型检查程序均通过，离线套件 206 项、203 通过、0 失败、3 项联网跳过（CI 对四个声明版本各跑一遍）。这条线带来三处宿主变化，本版已适配：

- `dsh-tools` 把单次调用 `execute({ callId, name, arguments })` 换成批式 `execute({ calls })`，并且要求组合里显式加载执行器插件（`@deepseek-ai/dsh-tool-executor-native`）；否则 `tools.execute()` 与 `systemPrompt.assemble()` 都会以 `TOOL_EXECUTOR_UNAVAILABLE` 拒绝。集成测试自带执行器并对两套契约都做了适配，因此在旧版本上仍然通过。
- `@deepseek-ai/dsh-skill` 提供 `ctx.skills.register()`，插件的随包 skill 走这条路径注册。
- `lib/index.js` 依赖的服务类型增强由 `lib/services.d.ts` 引入，入口因此进入类型检查。

**客户端半层在 0.2.2 上的状态。** `@deepseek-ai/dsh-client-ui-primitives` 不再作为运行时依赖包安装，但 shell 的冻结模块表仍然导出该模块 id（可在 `dsh-web-frontend/dist/assets/index-*.js` 中看到），设置页的 `require` 因此仍能解析。本版据此保留该 id；尚未做一次真实的设置页加载验证，做之前不宣称客户端半层已完全验证。

**仍未声明的新版本。** `0.2.1-alpha.3`／`alpha.4` 保持不声明：宿主半层曾在 alpha.3 上实测通过，客户端半层未验证。

`@deepseek-ai/dsh-atomic-write` 属于可选 peer：存在时用于状态文件的原子写与跨进程文件锁。

## 首次授权

```
/flowus login
```

1. 插件在本机 `127.0.0.1:42813/callback` 建立一次性回调监听；
2. 打开默认浏览器至 FlowUs 授权页；若无法自动打开，命令输出与设置页均会显示完整授权 URL；
3. 用户在 FlowUs 页面确认授权后，浏览器重定向至回调地址；
4. 插件以授权码与 PKCE verifier 换取令牌，随后连接 MCP 服务器、发现工具并完成注册；
5. 命令返回已注册的工具数量。

授权完成后可直接以自然语言向 Agent 提出 FlowUs 相关任务。

## 命令

| 命令 | 作用 |
| --- | --- |
| `/flowus` 或 `/flowus status` | 显示授权状态、连接状态、凭据文件路径与已注册工具列表 |
| `/flowus login` | 打开浏览器完成授权，并同步工具列表 |
| `/flowus logout` | 删除令牌，保留动态客户端注册（避免重复注册触发限流） |
| `/flowus tools` | 列出已注册至模型侧的 FlowUs 工具 |
| `/flowus call <工具> [JSON]` | 直接调用指定工具，例如 `/flowus call search_pages {"query":"周报"}` |
| `/flowus reload` | 重新连接并同步工具列表 |
| `/flowus help` | 显示用法 |

## 设置页

插件通过 `settings.section` 槽位（`id: flowus`）向设置面板贡献一个独立页面，用于查看状态并执行授权相关操作：

- **状态指示**：未授权、等待浏览器授权、已授权未连接、已连接（含工具数量）四种状态，使用 `StateDot` 与 `Tag` 呈现。
- **状态明细**：MCP 地址、工具命名空间、凭据文件路径、授权 scope、令牌过期时间、是否包含刷新令牌、上次同步时间、最近错误。
- **操作按钮**：登录（未授权时）、重新授权（已授权时）、取消（授权进行中）、重新连接、退出登录、刷新。
- **工具列表**：当前注册至模型侧的 `mcp__flowus__*` 工具及其简述。

页面数据来自宿主路由 `GET /flowus/api/status`；按钮分别向 `/flowus/api/login`、`/flowus/api/login-cancel`、`/flowus/api/logout`、`/flowus/api/reload` 发送 POST 请求。全部响应均为同一份状态快照（`{ ok, snapshot }`），因此单一渲染路径即可覆盖所有操作。

上述路由与 DSH 其他 Web 接口一致，先经由连接服务的信任栅栏（Host/Origin 校验与登录令牌 Cookie）：未认证请求直接返回 401，无法读取状态或触发授权。

授权采用先返回后轮询的方式：`POST /flowus/api/login` 立即返回，浏览器授权在后台执行（上限为 `loginTimeoutMs`）；页面在等待期间每 1.5 秒刷新一次状态，因此不会长时间占用 HTTP 请求。

## 配置

配置通过 profile 补丁层覆盖（`$DSH_HOME/profiles/web/cordis.patch.yml`）：

```yaml
- id: flowus
  config:
    callbackPort: 42813
    toolCallTimeoutMs: 60000
```

| 字段 | 默认值 | 说明 |
| --- | --- | --- |
| `serverUrl` | `https://mcp.flowus.cn/message` | FlowUs MCP 资源地址 |
| `serverName` | `flowus` | 工具命名空间（`mcp__<serverName>__*`） |
| `scope` | `all` | 请求的 OAuth scope（FlowUs 公布 `all`） |
| `autoConnect` | `true` | 启动时若已有可用令牌，则连接并发布工具 |
| `failOnStartupError` | `false` | 初始连接或工具同步失败时，是否使插件激活失败 |
| `statePath` | 空 → `<DSH_HOME>/flowus/oauth.json` | 凭据与注册信息文件路径 |
| `clientName` | `DeepSeek Harness` | 授权页显示的客户端名称 |
| `callbackHost` | `127.0.0.1` | 回调监听地址 |
| `callbackPort` | `42813` | 回调端口（固定端口可复用同一次客户端注册） |
| `callbackPath` | `/callback` | 回调路径 |
| `loginTimeoutMs` | `300000` | 等待浏览器完成授权的上限 |
| `openBrowser` | `true` | 是否自动打开默认浏览器 |
| `toolCallTimeoutMs` | `60000` | 单次工具调用超时 |
| `maxTools` | `128` | 发布工具的数量上限（`0` 表示不限制） |
| `disabledTools` | `[]` | 不发布给模型的工具；模式匹配公开名或服务器原始名，`*` 为通配（如 `flowus_delete*`） |
| `publishSkill` | `true` | 把随包的 `SKILL.md` 注册到宿主的 skill 注册表 |
| `maxResultChars` | `32000` | 单次工具结果转发给模型的字符上限，超出时保留首尾并注明省略量（`0` 表示不限制） |
| `deferToolLoading` | `false` | 以「延迟加载」发布 FlowUs 工具：在支持该能力的路由上，schema 以 `defer_loading` 声明而不进入常驻上下文；不支持的路由会自动忽略该标记 |
| `maxInstructionChars` | `32000` | 服务器 instructions 进入系统提示词前的字符上限，超出部分截断并在日志中提示（`0` 表示不限制） |
| `promptSection` | `true` | 是否将 FlowUs 说明与服务器 instructions 并入系统提示词 |

## 凭据与安全

- 凭据文件位于 `%DSH_HOME%\flowus\oauth.json`（默认 `C:\Users\<用户名>\.dsh\flowus\oauth.json`），内容包括动态注册的 `client_id`、令牌集合、PKCE verifier 与 discovery 缓存。写入优先使用宿主提供的 `@deepseek-ai/dsh-atomic-write`（随机后缀 + `wx` 独占创建 + rename，并以文件锁串行化跨进程的读-改-写；该 peer 声明为可选，缺失时回退到等价的本地实现），权限按平台能力设置为 `0600`。登出会顺带清理残留的 `<file>.*.tmp` 与 `<file>.corrupt`。
- 客户端类型为 public client：`token_endpoint_auth_method = "none"`，配合 PKCE S256，不存在 client secret；刷新令牌是唯一的长期凭据。
- `logout` 仅清除令牌与 verifier，保留动态客户端注册。注册端点限流较严格（实测响应头 `X-RateLimit-Limit: 3`），复用注册可避免重复登录时触发限流。
- 涉及的网络端点：`mcp.flowus.cn`（资源元数据与 MCP 数据面）、`api.flowus.cn`（授权、令牌、注册）。
- 撤销授权：先在 FlowUs 侧撤销该应用授权，再于本地执行 `/flowus logout`。

## 实现

```
/flowus login
  ├─ 建立 127.0.0.1:42813/callback 一次性监听（先生成 state）
  ├─ auth(provider, { serverUrl, scope })          ← 由 MCP SDK 驱动
  │    ├─ RFC 9728 发现  /.well-known/oauth-protected-resource
  │    ├─ RFC 8414 发现  /.well-known/oauth-authorization-server
  │    ├─ 无注册信息时执行 RFC 7591 动态客户端注册（loopback redirect + native）
  │    └─ 生成 PKCE(S256) 授权 URL → redirectToAuthorization → 打开浏览器
  ├─ 浏览器授权 → 回调携带 ?code&state（state 不匹配则拒绝）
  ├─ auth(provider, { serverUrl, authorizationCode, iss })
  │    └─ 换取令牌（access + refresh）并持久化
  └─ MCP initialize → tools/list → 逐项注册为 DSH 工具（mcp__flowus__*）
```

- **令牌续期。** 运行时收到 401 时，SDK 使用刷新令牌续期并重试一次；仍失败则以“需要重新授权”的明确错误报告。插件记录令牌的获取时间与有效期，在连接前若判定已过期即先行刷新，以避免首次请求即返回 401。
- **工具列表变更。** MCP 的 `notifications/tools/list_changed` 触发重新同步：插件接管新列表并以整代替换重新注册，失败时保留上一代。
- **会话自愈。** 服务器遗忘会话时（JSON-RPC `-32001`，或会话端点 404），插件自动重连一次、重新注册工具列表并重放当前调用，无需人工执行 `/flowus reload`。
- **瞬时故障退避。** `mcp.flowus.cn` 前面的 nginx 会给出秒级的 503 窗口（实测：所有 MCP 端点同时 503，8 秒后恢复正常）。这类网关拒绝会以指数退避 + 抖动重放（最多 3 次，500ms 起、8s 封顶）；可能已被处理的模糊失败（500/429/连接重置）只对只读工具重放，写操作永不因插件自身重试而重复执行。同步失败后还会自动补试（5s / 15s / 60s），与 DSH 自带 MCP 桥的重连行为一致。
- **错误脱敏。** SDK 会把响应正文整段塞进错误信息，因此对外（状态快照、设置页、`/flowus status`、模型看到的工具错误）只给出一句短文本：已知状态码转成人话、剥掉标记、压掉空白并截断到 200 字符，网关 HTML 原文只进日志。快照另带 `lastErrorKind`，设置页与 `/flowus status` 会标明「暂时性，插件会自动重试」。
- **结果上界与调用卡片。** 单个结果转发给模型前按 `maxResultChars` 截断：保留首尾并注明省略了多少字符，结构化内容同样受限，超大内联负载（base64 图片/blob）在保存的原始块中以大小占位。每个工具还提供调用卡片：`kind` 区分读取/搜索与写入，标题给出本次调用的对象。
- **调用串行化。** FlowUs 服务端限制同一 MCP 会话同时仅允许一个工具调用（并发调用返回 JSON-RPC `-32002`）。插件在会话内以串行队列执行调用，并对并发拒绝执行有限次退避重试，因此模型并行发起多个只读调用不会失败（验证结果：5 个并发调用全部成功）。
- **命名冲突。** 若 `mcp__flowus__*` 已被其他插件占用，则该次同步整体拒绝，不产生部分发布。
- **回调校验。** 回调监听只接受 `GET`，并要求唯一且匹配的 `state`（常量时间比较）；不满足者只作答、不结束登录，因此本机任意进程或页面无法取消进行中的授权。监听地址强制为 loopback（RFC 8252 §7.3），帮助页回显的服务器文本经转义并截断。
- **凭据绑定。** 存储的凭据记录其所属资源 URL；当配置的 `serverUrl` 指向另一资源时，插件拒绝出示令牌并提示重新授权，而不会把 FlowUs 令牌发给第三方端点。
- **工具可见性。** `disabledTools` 在发布前按模式过滤一整代工具，公开名与服务器原始名都参与匹配，`*` 为通配；过滤发生在 `maxTools` 截断之前，被隐藏的工具在日志中逐个列出。这让「只读工作区」不再需要靠 `maxTools` 切断工具表。
- **随包 Skill。** 宿主提供 `ctx.skills` 时，插件把包内的 `SKILL.md` 注册为运行时 skill（`source: bundled`、`resourceBase` 为不透明描述）；注册失败、宿主没有 skill 服务或注册表拒绝重复名，都只记日志，绝不影响工具加载。
- **设置页实现。** 宿主侧通过 `ctx.webServer.register` 注册 `/flowus/api/*`；客户端侧为 `window.__ModuleLoader__` 形式的 classic script（`lib/client.js`，无需构建步骤），注册至 `settings.section` 槽位；两侧通过 `fetch` 与 JSON 快照通信，未引入自定义 RPC 协议。

## 开发与测试

本地开发从锁文件安装，再把一份 DSH 运行时链接进来（`node_modules` 不入库）：

```powershell
npm ci --ignore-scripts --legacy-peer-deps                    # 按锁文件安装（含 typescript / @types/node）
npm install --no-save --no-package-lock --ignore-scripts --legacy-peer-deps @deepseek-ai/dsh@0.2.2-rc.5
npm run link-runtime                                          # 逐包软链到上面这份运行时

npm run check                                                 # 两个类型检查程序 + 离线套件：206 项用例，203 项通过，3 项联网用例跳过
npm audit                                                     # 有锁文件后才能审计依赖
$env:DSH_FLOWUS_LIVE=1; node --test tests/flowus-live.test.js  # 联网冒烟：3 项
```

> **链接方式与顺序。** `scripts/link-runtime-packages.mjs` 为每个 `@deepseek-ai/*` 包各建一条软链（Windows 用 junction），而不是把整个 scope 目录链成一个。实测差别：`npm install` 会删掉逐包软链本身、但**保留**其指向的真实包；整目录 junction 则会让 npm 穿过链接删掉运行时里的包（本仓库被这样毁过一次）。顺序上仍是**先跑完所有 npm 命令、再链接**；链接之后任何 npm/pnpm 命令都要重跑 `npm run link-runtime`。

测试构成：

| 文件 | 覆盖范围 |
| --- | --- |
| `tests/tool-names.test.js` | 工具命名契约（与官方 MCP 桥一致） |
| `tests/version.test.js` | 版本与包名只来自 `package.json`；声明矩阵与 `engines.dsh` 一致 |
| `tests/tool-filter.test.js` | `disabledTools` 模式匹配（通配、字面量、大小写）与一代工具的分区 |
| `tests/skill.test.js` | 随包 `SKILL.md` 的 frontmatter 解析、注册载荷与各种失败态的兜底 |
| `tests/command-grammar.test.js` | `/flowus` 语法解析 |
| `tests/store.test.js` | 状态文件的原子写入（宿主原语与本地回退）、跨实例串行、损坏隔离与残留清理 |
| `tests/oauth-provider.test.js` | `OAuthClientProvider` 语义、issuer 绑定（凭据不跨授权服务器出示）与状态裁剪 |
| `tests/callback-server.test.js` | 回调校验（state、code、error、端口回退、abort） |
| `tests/login.test.js` | 两条腿的授权交换（注入 `authImpl`，不触网）：成功、已授权短路、无授权 URL、未完成交换、浏览器关闭、取消、超时、redirect 变更失效 |
| `tests/browser.test.js` | 不依赖 shell 的浏览器启动与候选回退 |
| `tests/tool-bridge.test.js` | MCP JSON Schema 至 DSH 参数 DSL 的转换与输出契约（以 DSH 自身的 schema 编译器校验） |
| `tests/text-bound.test.js` | 结果与 instructions 的截断边界：保留首尾、注明省略量、不劈开代理对、`0` 表示不限制 |
| `tests/http-api.test.js` | 设置页宿主 API：信任栅栏、方法校验、`{ ok, snapshot }` 封装与错误路径 |
| `tests/client-bundle.test.js` | 浏览器半：`__ModuleLoader__` 注册契约、中英文字典键一致性、槽位注册、与宿主路由的路径交叉校验、视图模型分支与完整渲染 |
| `tests/mcp-session.test.js` | 结果归一化、并发拒绝识别、串行队列（顺序、并发上限、失败不影响后续）与授权错误分类 |
| `tests/plugin-apply.test.js` | 真实 cordis 上下文中的装载、命令面与释放 |
| `tests/plugin-real-services.test.js` | 装载真实的 `ToolRuntime`、宿主执行器、`CommandRuntime`、`SystemPrompt`：命令注册、提示词段落组装、工具注册与完整执行管线（参数校验、输出契约、错误路径），并对 0.2.2 前后的两套 dispatch 契约都做了适配 |
| `tests/flowus-live.test.js` | 真实端点的元数据发现、PKCE 授权 URL 与未授权连接的错误映射 |

源码修改后的本地分发方式：

```powershell
npm pack --pack-destination "$env:USERPROFILE\.dsh\profiles\web"
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.2.0.tgz"
```

正式发布参见“发布”。

### 在另一运行时上验证

测试通过 `node_modules\@deepseek-ai` 这一 junction 解析 `@deepseek-ai/*`。更换运行时进行验证时，将该 junction 指向目标版本的包目录，并在仓库副本上重新执行 `node --test` 与联网冒烟测试。两个版本差异需注意：

- **依赖布局。** `0.2.0-rc.2` 与 `0.2.2-rc.5` 将依赖嵌套于 `<dsh>\node_modules\@deepseek-ai\...`；`0.2.1-alpha.1` 与 `0.2.1-alpha.2` 则提升至 `<runtime>\node_modules\@deepseek-ai\...`，不存在嵌套目录。任何假定单一布局的脚本均需保留回退逻辑（`scripts/link-runtime-packages.mjs` 已内置）。
- **`./invariant` 子路径已移除。** `@deepseek-ai/dsh-tools/invariant`、`dsh-commands/invariant`、`dsh-system-prompt/invariant`（及其 `lib/invariant.js`）在 `0.2.0-rc.2` 中存在，自 `0.2.1-alpha.1` 起被移除。本插件仅从包根导入，不应新增此类深层路径引用。

## 发布

npm 现在把发布拆成「暂存 + 人工批准」两步。启用 2FA 的账号上直接 `npm publish` 会失败：

```
npm error 403 Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages.
```

正确流程（需要 npm ≥ 12；本机是 11.x 时用 `npx npm@12`）：

```powershell
npm run check                                                       # 类型检查 + 离线套件
npx npm@12 stage publish --registry https://registry.npmjs.org       # 上传到暂存区
npx npm@12 stage list    --registry https://registry.npmjs.org       # 取 stage id
```

批准这一步必须由**带 2FA 的维护者会话**完成，CLI 在无法完成 WebAuthn 的终端里一律返回 404：

- 网页：npmjs.com → 头像菜单 → **Staged Packages** → Approve → 按提示验证；
- 命令行（验证器 App 用户）：`npx npm@12 stage approve <stage-id> --otp=<6位码> --registry https://registry.npmjs.org`。

批准后 `latest` 立即指向该版本：

```powershell
npm view @blksword/dsh-flowus version --registry https://registry.npmjs.org
dsh plugin --profile web remove @blksword/dsh-flowus
dsh plugin --profile web add @blksword/dsh-flowus@latest
```

### 不经过 npm 的发布

推送 `v*` 标签即可发布 GitHub Release（见 [.github/workflows/release.yml](.github/workflows/release.yml)）：正文取自 CHANGELOG，附件是打包好的 tarball，安装说明会按注册表是否已有该版本自动选择 GitHub / tarball / npm 三种写法。因此 npm 暂时发布不了时，Release 依然可用：

```powershell
git push origin main
git push origin v0.2.0
```

`dsh plugin add` 是唯一受支持的安装路径：加载器从 profile 的 `node_modules` 解析该包，客户端半由包内 `exports["./client"]` 提供。

## 故障排查

| 现象 | 处理方式 |
| --- | --- |
| `/flowus` 命令不存在 | 插件未加载。确认 `dsh.profile.bundles` 包含 `@blksword/dsh-flowus`，随后重启 `dsh web` |
| 设置面板中没有 FlowUs 页面 | 原因同上：客户端入口图在启动时组装。重启 `dsh web` 并刷新浏览器页面 |
| 设置页操作返回 401 | 页面请求需携带登录 Cookie。请使用 `dsh web` 输出的、含 `?token=` 的地址打开 GUI |
| 授权完成后没有工具 | 执行 `/flowus reload`，再查看 `/flowus status` 或设置页中的错误信息 |
| 端口 42813 被占用 | 插件会改用临时端口，并在日志、`/flowus login` 输出与设置页中明确标注「端口已回退」。重定向地址随端口变化，因此本次必须重新注册客户端（可能触及注册限流）。建议在配置中指定其他固定 `callbackPort` |
| 注册被限流（`too_many_requests`） | 稍后重试授权。插件复用已注册客户端，通常仅需注册一次 |
| 浏览器未打开 | 命令输出与设置页均会显示授权 URL，可手动打开 |
| 工具命名冲突 | 修改 `serverName`（例如 `flowus2`），工具命名空间随之变化 |

## 已知限制

- 图片、音频等富内容块不内联渲染，以占位文本呈现。FlowUs 的工具以文本与 JSON 为主。
- 不支持 MCP 任务扩展：`execution.taskSupport === "required"` 的工具将被跳过，并在日志中说明原因。
- 不注册 MCP resources 与 prompts；本插件的范围为工具、命令与设置页。
- 设置页仅提供状态展示与授权、连接操作；不提供逐工具的交互式开关，工具可见性通过 `disabledTools`、`maxTools` 与命名冲突保护在配置层决定。
- 随包 skill 依赖宿主的 `ctx.skills.register()`；没有该服务的宿主上插件照常工作，只是模型看不到这份操作手册。
- 首次授权必须由用户在浏览器中确认，这是 OAuth 授权码流程的固有要求。

## 目录结构

```
dsh-flowus/
├─ cordis.patch.yml      # bundle 层：插入 flowus 插件行与默认配置
├─ package.json          # dsh.bundle.patch / dsh.client / peer 依赖 / 发布白名单
├─ icon.svg
├─ locale/               # 插件列表中的显示名与简介（en/zh）
│  ├─ en.json
│  └─ zh.json
├─ lib/
│  ├─ index.js           # 插件入口：Config、apply、工具发布、/flowus 命令、提示词段落、设置页路由
│  ├─ http-api.js        # 设置页宿主 JSON API（/flowus/api/*，经连接信任栅栏）
│  ├─ client.js          # 浏览器半：__ModuleLoader__ bundle，注册设置页
│  ├─ login.js           # 两段式授权码流程编排
│  ├─ oauth-provider.js  # SDK 的 OAuthClientProvider 实现与令牌摘要、过期判断
│  ├─ callback-server.js # 一次性 loopback 回调监听
│  ├─ browser.js         # 不依赖 shell 的浏览器启动（含 Windows 候选回退）
│  ├─ mcp-session.js     # MCP 会话：连接、发现、调用与结果归一化
│  ├─ tool-bridge.js     # MCP JSON Schema 至 DSH defineTool 定义的转换
│  ├─ tool-names.js      # mcp__<server>__<raw> 命名契约
│  ├─ command-grammar.js # /flowus 语法解析
│  ├─ store.js           # 私有状态文件（原子写入、串行化）
│  ├─ skill.js           # 随包的 SKILL.md 注册为运行时 skill
│  ├─ tool-filter.js     # 工具可见性：disabledTools 匹配与分区
│  ├─ version.js         # 版本唯一来源（读取 package.json）
│  └─ services.d.ts      # 宿主服务的类型增强引用（仅类型检查）
├─ types/browser-shims/  # 浏览器半的类型替身（react / primitives / window）
├─ tsconfig.client.json  # 浏览器半的独立类型检查程序
└─ tests/                # 离线测试与可选联网冒烟测试
```

## 许可证

Apache-2.0，详见 [LICENSE](./LICENSE)。
