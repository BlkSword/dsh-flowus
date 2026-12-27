# 更新日志

本插件的重要变更记录于此。格式遵循
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/)，项目使用
[语义化版本](https://semver.org/spec/v2.0.0.html)。

## 0.5.1

### 变更

- **空选择现在表示“都不选”。** 未勾选任何页面时，输入框控件显示 `FlowUs 页面 · 都不选`，弹层底部显示 `都不选`。宿主不再把空选择当作不限制：页面读取/写入会被拒绝，搜索/列表/工作区目录结果会被过滤为空，只有全局元数据读取（`flowus_help`、`flowus_get_space`、用户查询）仍然可用。勾选页面或使用新增的 **全选** 操作后，才会放开对应页面的访问。
- **全选。** 弹层底部新增 `全选` 操作，可把当前可用的全部页面保存到当前会话；当所有可用页面都已选中时显示 `已全选`。`清除范围` 仍会把选择清回 `都不选`。
- **模型会知道当前范围。** 按会话的系统提示词段落现在会列出所选页面的标题和 ID（或明确写 `都不选`），因此模型无需从拒绝结果猜测自己可以访问哪些页面。选择变化后，提示词会随之更新。

### 兼容性

- 两个类型检查程序和 325 项离线测试（322 通过、0 失败、3 项 live 跳过）在 DSH `0.3.0-rc.4`、Node 24.14.0 上通过。
- 仍声明支持 DSH `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3` 和 `0.3.0-rc.4`。

## 0.5.0

### 新增

- **按会话的 FlowUs 页面范围。** 输入框左侧槽位新增紧凑的 `FlowUs 页面` 控件。点击后打开 FlowUs 工作区页面清单，可搜索；勾选页面只保存到当前 DSH 会话（`<DSH_HOME>/flowus/scopes.json`）。当时未选择任何页面时保持不受限（注意：0.5.1 起改为都不选）。有选择时，宿主在工具边界强制执行：直接调用必须指向所选页面（或所选块/数据库/脑图 ID），搜索/列表和工作区目录结果在到达模型前过滤，无法确定目标的调用会被拒绝。全局元数据读取（`flowus_help`、`flowus_get_space`、用户查询）仍可用。控件显示已选数量，弹层提供搜索、清除和完成操作。
- **输入框范围路由。** `GET /flowus/api/scope` 读取一个会话的选择；`POST /flowus/api/scope/set` 替换选择；`POST /flowus/api/scope/clear` 清除选择。它们与设置页路由使用相同的仅 owner 可访问的 WebServer 信任边界。

### 变更

- **更安静的 FlowUs 工具调用行。** 对话行现在遵循宿主 ToolRow 节奏：16px 前置文档图标、稳定的 `FlowUs · 动作` 标题、弱化摘要和小状态标签。页面结果显示页面标题和圆角 `在 FlowUs 中打开` 胶囊；搜索/列表结果显示数量和最多 5 个圆角标题胶囊；工作区目录结果显示条目数。对话中不再渲染原始输出、原始 JSON、ID 或裸 URL。模型仍收到完整工具结果，只是对话展示更安静。
- **错误和生命周期状态保持可读。** 准备中、执行中、失败和已中止状态保留标签；错误只显示首行短文本，使用宿主错误色。
- **版本 0.5.0。** manifest、lockfile 和 MCP 客户端身份一起更新。

### 兼容性

- 两个类型检查程序和 324 项离线测试（321 通过、0 失败、3 项 live 跳过）在 DSH `0.3.0-rc.4`、Node 24.14.0 上通过。新的页面范围路径仅由离线测试覆盖；本次发布未对真实 FlowUs 工作区执行写入。
- 仍声明支持 DSH `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3` 和 `0.3.0-rc.4`。

## 0.4.0

### 新增

- **通过宿主共享工具访问 MCP resources。** 当 FlowUs 服务器声明 `resources` 能力时，插件用 `ctx.mcpResources.register()` 在配置的服务器名下注册 provider，使 `list_mcp_resources`、`list_mcp_resource_templates` 和 `read_mcp_resource` 能读取服务器资源。资源、模板和列表共享会话的串行通道：幂等列表会重连一次并重试瞬时网关拒绝；资源读取会重连一次，但在模糊失败后绝不重放。资源文本受 `maxResultChars` 限制。`publishResources: false` 可关闭；没有该服务的宿主（包括 0.2.x）继续工作，只是不注册任何内容。
- **`/flowus prompt [name] [jsonArgs]`。** 列出 FlowUs 服务器的 prompts，或显示某个 prompt 的文本，可选扁平 JSON 字符串参数。该命令按设计由用户主动调用：服务器提供的 prompt 文本绝不会自动注入模型；列表和结果都受 `maxResultChars` 限制。
- **Web 客户端中的 FlowUs 工具调用卡片。** 插件为每个 `mcp__flowus__*` 工具注册 `tool.call.toolview` 条目。每次调用显示动作标签、目标和 loading/running/error/stopped 状态；有结果时显示由有界展示元数据构建的紧凑卡片：页面/数据库/块/脑图类型及标题和链接、搜索/列表数量及最多 5 项、工作区目录总数或错误摘要。原始输出放在可折叠区域中，最多 6,000 字符；元数据缺失或格式错误时卡片回退到参数和文本。每个构建出的工具定义现在提供 `output.presentationMeta`：`buildPresentationMeta()` 只从 `structuredContent` 或 JSON 文本投影生成持久化的 `tool/result.meta`，绝不读取参数或正文。白名单事实有上限（标题 120、ID 80、URL 300），链接必须是 http(s)，序列化元数据保持在 1,500 字符以内。

### 变更

- **兼容性扩展到 DSH `0.3.0-rc.3`。** `engines.dsh`、`dsh.compatibility`、`@deepseek-ai/dsh-*` 的精确版本 peer 析取和 CI 矩阵现在包含 `0.3.0-rc.3` 和 `0.3.0-rc.4`（Node 24.22.3）；`@deepseek-ai/dsh-mcp-resources` 加入可选 peer。更早版本（`0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`）仍声明且不变。
- **版本 0.4.0。** `/flowus status`、设置页和 MCP 客户端身份读取同一个 manifest 版本。

### 兼容性

- 两个类型检查程序和 310 项离线测试（307 通过、0 失败、3 项 live 跳过）在 `0.3.0-rc.4`（cordis 4.2.1、schemastery 3.20.1、dsh-tools 0.3.0-rc.4）、Node 24.14.0 上通过；同一套测试在声明 rc.4 之前也在 `0.3.0-rc.3` 上通过。资源和 prompt 路径仅由离线测试覆盖；本次发布未对真实 FlowUs 工作区进行验证。
- `0.2.1-alpha.3` 和 `0.2.1-alpha.4` 仍未声明。

## 0.3.0

### 新增

- **写操作护栏：`readOnly` 和 `writeApproval`。** FlowUs 删除是可恢复的回收站，而覆盖式更新（`update_page`、`update_block`、`edit_page_text`、`mutate_database`、`update_database_view`）和 `move_page` 没有版本历史。两个开关现在在模型写入前加运行时围栏，之前只有提示词要求模型确认：
  - `readOnly: true` 把所有写工具排除在发布代之外，拒绝 `/flowus call` 调用写工具，并拒绝 `/flowus upload`；pre-execute 钩子还会拒绝从旧代进入管线的任何写入。
  - `writeApproval: 'dangerous' | 'all'` 在 `tools/pre-execute` 拦截模型调用并返回宿主的 `ask` 决策，由 Web/Desktop 审批 UI 通过 `ctx.approval` 处理。`dangerous` 匹配 `dangerousTools`（默认：`*update*`、`*mutate*`、`*edit*`、`*move*`、`*trash*`、`*restore*`；模式匹配公开名或原始名，支持 `*`，语法同 `disabledTools`）；`all` 覆盖所有非只读工具。两个开关默认关闭。没有审批通道或在 `approvalPolicy: never` 下，`ask` 失败关闭。读取和独立的非 Agent 调用从不询问；`/flowus call` 是人工输入命令，按设计豁免。
- **`/flowus upload <page_id>`。** FlowUs 的 `flowus_create_file_upload` 返回一次性事务（`method`、`upload_url`、`headers`、`oss_name`、`size`），MCP 客户端必须上传字节，然后用相同的 `oss_name`/`size` 调用 `flowus_append_hosted_file`。在输入框附加文件并运行命令：宿主通过 `ctx.attachments` 读取 `ImageBlock`/`FileBlock` 附件，顺序执行整个事务，校验事务并拒绝与字节数不一致的 `size`，只打印文件名、大小和块 ID。上传 URL 和 headers 留在宿主闭包中——绝不记录日志、绝不进入模型上下文，错误文本中会脱敏。多个附件在某个块失败后继续处理并报告两侧；`uploadMaxBytes`（默认 20 MiB）和 `uploadTimeoutMs`（每个附件，默认 120 秒）限制工作量。只有 `upload` 动词接受输入框附件。
- **三个随包工作流 skills。** 除根 `SKILL.md` 外，包现在在 `skills/` 下附带 `flowus-weekly-report`、`flowus-meeting-notes` 和 `flowus-trash-restore`。它们与路由手册一起注册（`source: bundled`，不透明资源基），仍可被模型调用，也可在 0.3.0 的 skill 目录中被用户调用。同名项目 skill 仍优先于它们；单个注册失败只记录日志，绝不阻塞其余。`publishSkill: false` 禁用全部四个。
- **两个界面都显示策略和 skill 状态。** 状态快照、`/flowus status` 和设置页现在报告生效的 `readOnly` / `writeApproval` 策略以及已注册 skill 的数量和名称。系统提示词也说明当前策略，并告诉模型不要静默重试被拒绝的写入。

### 变更

- **兼容性扩展到 DSH `0.3.0-rc.2`。** `engines.dsh`、`dsh.compatibility`、`@deepseek-ai/dsh-*` 的精确版本 peer 析取、`cordis`（`~4.2.0`）和 `schemastery`（`~3.20.0`）的配对范围以及 CI 矩阵现在包含 0.3.0 线。0.3.0 的 CI 条目固定 Node `24.22.3`，即声明的引擎下限（`^24.22.3 || >=26.13.1`）；更早版本保留 Node 22 runner。`dsh.compatibility.dshReleases` 在 0.3.0 中是信息性的——只有 `engines.dsh` 控制安装——但两者保持同步，`tests/version.test.js` 将它们绑定在一起。
- **工具定义声明 `host: 'independent'`。** FlowUs 工具是云端调用，不是运行 Harness 的机器上的操作，因此现在可在 SSH/远程执行宿主 profile 下工作，而不是以 `HOST_UNSUPPORTED` 失败。更早版本忽略该字段。
- **刷新 `package-lock.json`** 以匹配 0.3.0 元数据，因此普通 `npm install` 不再把 0.3.0 peer 闭包解析进 checkout。
- **链接脚本清理过期运行时链接。** 在 0.2.x 和 0.3.x 之间切换 checkout 时，不再留下仅 0.3.0 的包（例如 `dsh-tool-registry-native`）在 0.2.x 运行时旁可解析。只删除脚本创建的链接；真实目录仍会中止运行。
- **`disabledTools` 示例使用真实工具名。** 服务器的删除工具是 `flowus_trash_*` / `flowus_restore_*`；不存在 `flowus_delete*`。README、注释和根 `SKILL.md` 已更正，`SKILL.md` 增加了回收站/恢复章节。
- **设置页也出现在 Plugins 页面。** 0.3.0 在注册 bundle 的 Plugins 页面行上显示 `settings.section` 条目；页面从不调用 `close()`，因此无需客户端改动。

### 修复

- **设置 API 在 0.3.0 上恢复工作。** 0.3.0 移除了 `ctx.connection.requestRejection()`；旧 guard 抛错，`/flowus/api/status` 返回 400。路由现在以 `auth: 'required'` 注册，宿主在 handler 前执行 Host/Origin 和登录围栏，handler 要求准入 peer 是本地 owner（`peer.principal.kind === 'owner'`）。0.2.x 保留旧 `requestRejection` 路径。0.3.0 实测：同源 200、无会话 401、跨源 403。
- **工具同步在缺少工具注册表时仍能继续。** 0.3.0 的 `ctx.tools.get()` 在没有选择 root 时以 `TOOL_REGISTRY_UNAVAILABLE` 拒绝（0.2.x 抛 `TOOL_EXECUTOR_UNAVAILABLE`），因此晚于插件加载的 root——或未加载的 PTC root——会在占用检查处中止整个同步。该错误现在视为“没有可报告的占用者”；`ctx.tools.register()` 仍会拒绝真正的重复。
- **集成测试套件在 0.3.0 上启动。** `SystemPrompt` 现在注入 `sessionProjections`，`ToolsService` 注入 `systemPrompt`，因此旧启动链从未激活；套件提供最小 `sessionProjections` 替身（插件只使用 section 注册表）。它按已安装的 `dsh-tools` 版本选择原生 root 注册表（`@deepseek-ai/dsh-tool-registry-native`、`setRoot`）或 0.2.x executor，并在 `schemas()` 已不存在的地方从 `ctx.tools.getAll()` 读取模型可见定义。

### 安全

- **0.3.0 上设置路由仅 owner 可访问。** 除了路由的 `auth: 'required'`，非 owner 的准入 peer（例如分享查看者）会在读取任何状态或启动任何登录前被 403 拒绝。
- **上传事务密钥留在宿主。** `upload_url` 和 `headers` 绝不记录日志或返回；抛出的错误会清洗 URL 和 header 值并限制长度；事务 `size` 不匹配会在 `append_hosted_file` 前中止。
- **写审批失败关闭。** 没有应答者或在 `approvalPolicy: never` 下的 `ask` 会拒绝，而不是让写入通过。
- **只读被强制执行两次。** 写工具不发布，pre-execute `deny` 仍会阻止来自模式变更前发布的代或来自 `/flowus call` 的写入。

### 兼容性

- 新增：DSH `0.3.0-rc.2`（`cordis ~4.2.0`、`schemastery ~3.20.0`、`dsh-tools 0.3.0-rc.2`），端到端验证：
  - 两个类型检查程序通过，离线套件报告 254 项测试、251 通过、0 失败、3 项 live 跳过；
  - 同一类型检查和离线套件在全部五个声明版本（`0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`）上通过；
  - 打包 tarball 在 0.3.0-rc.2 上安装无需兼容性豁免（版本 0.3.0），`dsh web` 启动，客户端 bundle 被列出并提供，无头 Chrome 驱动中文和英文的 Settings → FlowUs、Plugins 页面条目以及 `/flowus/api/status` 的 200/401/403 行为，控制台和启动审计零错误。
- 不变：DSH `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`；CI 矩阵仍运行全部五个。
- `0.2.1-alpha.3`／`alpha.4` 仍未声明。
- 客户端半层在 0.3.0 上无需改动即可工作（React 19、动态 `ui-primitives`、真实模块加载器和 slot 注册表已验证）；0.2.2 客户端半层使用同一 bundle，未在真实浏览器中单独验证。根相对 `/flowus/api` 仍不适合 Desktop `file://` 或带路径前缀的挂载（自 0.2.2 起未变）。

## 0.2.0

### 新增

- **`disabledTools` 让工具不出现在模型的 schema 块中。** 模式匹配模型可见名或服务器原始名，支持 `*`，因此 `flowus_delete*` 可以隐藏一族工具，而不会把其余目录压缩成截断的 `maxTools` 切片。过滤发生在 `maxTools` 截断之前，每个隐藏工具都会在日志中列出，便于解释意外缺失。
- **随包 `SKILL.md` 注册到宿主。** `flowus_*` 工具的操作手册以前是仓库文档，安装包不包含：只有人工复制到 `<DSH_HOME>/skills`，agent 才会遵循。当宿主暴露 `ctx.skills.register()` 时，插件现在把同一文档注册为运行时 skill（`source: bundled`），`publishSkill: false` 可关闭。同名项目 skill 仍优先。注册是尽力而为：缺少服务、旧注册表或重复被拒绝只记录日志。
- **设置页新增 loopback 回调 URI 和随包 skill 的事实。** 两者都是排障界面：前者说明本次安装实际注册的端口，后者说明模型是否能看到手册。

### 变更

- **版本再次只有一个来源。** 它曾在三处重复——`package.json`、插件的 `VERSION` 导出和 MCP `CLIENT_INFO`——因此一次发布可能在 `/flowus status` 报一个数字、向 FlowUs 服务器报另一个、npm 上又是第三个。`lib/version.js` 读取 manifest，`tests/version.test.js` 让每个消费者与它一致，包括 `dsh.compatibility` 中的发布矩阵与 `engines.dsh` 对齐。
- **两个大文件都进行类型检查。** `lib/index.js` 现在在主程序中，因为 `lib/services.d.ts` 引入了宿主服务增强，缺失的 `z.infer` 辅助由已验证配置描述替代。`lib/client.js` 有独立程序（`tsconfig.client.json`），针对 `types/browser-shims` 中的 shim，因为 shell 从冻结模块表提供 `react` 和 primitives，本仓库从不安装它们。
- **回调端口被占用会被报告，而不是隐藏。** 回退到临时端口会改变 redirect URI，进而改变客户端注册，而注册端点有速率限制。`/flowus login`、日志和设置页现在会说明端口已回退，并需要重新注册。

### 修复

- **集成测试套件在当前运行时恢复运行。** 从 `0.2.2` 起，`tools.execute()` 和 `systemPrompt.assemble()` 会解析工具执行器，没有执行器就拒绝运行，且 `execute()` 接受批量而不是单次调用。套件现在在宿主提供时加载 `@deepseek-ai/dsh-tool-executor-native`，并驱动该版本暴露的 dispatch 契约，因此在变更两侧都通过，而不是在新侧失败。

### 兼容性

- 新增：DSH `0.2.2-rc.5`（`cordis ~4.1.0`、`schemastery ~3.19.0`），在该运行时端到端验证：两个类型检查程序通过，206 项离线测试、203 通过、3 项 live 跳过。
- 不变：DSH `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`；CI 矩阵仍运行全部四个。
- `0.2.1-alpha.3`／`alpha.4` 仍未声明：宿主半层在 alpha.3 上验证，客户端半层未验证。
- 0.2.2-rc.5 的客户端半层受支持，依据是 shell 的冻结模块表仍导出 `@deepseek-ai/dsh-client-ui-primitives`，尽管该包不再作为运行时依赖安装。该版本尚未执行真实设置页加载。

## 0.1.1

修复了一个高危依赖漏洞，补齐了会话自愈、回调加固、瞬时故障重试与一批使用体验改进。本次升级**不需要重新授权**。

### 安全

- **依赖升级到修复版本。** `@modelcontextprotocol/client` 由 `2.0.0` 提升到 `^2.2.0`，覆盖 [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h) / CVE-2026-104850（高危，CVSS 7.5）：旧版 OAuth 客户端不把凭据绑定到授权服务器，恶意或失陷的 MCP 服务器可以指定自己的授权服务器，并在无用户交互的情况下拿到已保存的 `refresh_token` 与 `client_secret`。
- **插件自己也拒绝跨授权服务器出示凭据。** 当请求的授权服务器与凭据记录的 `issuer` 不一致时，`tokens()` / `clientInformation()` 不再返回凭据，用户被要求重新登录而不是泄露刷新令牌。
- **回调不再能被本机任意进程取消。** 先校验本次登录的 `state`（常量时间、唯一值）再处理 `error`，只接受 `GET`，无法证明归属的回调只作答、不结束登录；监听地址强制 loopback（RFC 8252 §7.3）；帮助页回显的服务器文本经转义并截断。
- **凭据绑定资源 URL。** 配置的 `serverUrl` 指向另一资源时，插件拒绝出示令牌并要求重新授权，而不是把 FlowUs 令牌发给第三方端点。
- **服务器 instructions 不再能撑爆提示词。** 新增 `maxInstructionChars`（默认 32000，与内置 MCP 桥的 32 KiB 口径一致），超出部分截断并在日志中提示；该段落在系统提示里明确标注为服务器提供的数据。
- **状态文件改用宿主的原子写与跨进程文件锁**（`@deepseek-ai/dsh-atomic-write`，可选 peer）：随机后缀 + `wx` 独占创建 + rename，并以文件锁串行化跨进程读-改-写；缺失该依赖时回退到等价的本地实现，登出会清理残留的临时/损坏文件。

### 新增

- **瞬时故障退避重试。** `mcp.flowus.cn` 前的 nginx 会给出秒级 503 窗口。网关拒绝现在以指数退避 + 抖动重放（最多 3 次，500ms 起、8s 封顶）；可能已被处理的模糊失败只对只读工具重放，写操作不会因插件自身重试而重复执行；同步失败后还会自动补试（5s / 15s / 60s）。
- **错误脱敏。** SDK 会把响应正文整段塞进错误信息，现在对外（状态快照、设置页、`/flowus status`、模型看到的工具错误）只给出一句短文本，网关 HTML 原文只进日志；快照新增 `lastErrorKind`，界面会标明「暂时性，插件会自动重试」。
- **结果上界。** `maxResultChars`（默认 32000）保留首尾并注明省略了多少字符；结构化内容同样受限；超大内联负载（base64 图片/blob）以大小占位。
- **调用卡片。** 每个工具提供 `presentCall`：`kind` 区分搜索/读取/写入，标题给出本次调用的对象。
- **`deferToolLoading`（默认关闭）。** 以 `defer_loading` 声明工具，支持该能力的路由可将其移出常驻 schema 块（41 个工具、约 8,424 tokens/请求的上限）。
- **开发基线。** `npm run typecheck`（JSDoc 类型校验）、提交锁文件使 `npm audit` 可用、GitHub Actions 覆盖三个受支持 DSH 版本、逐包链接脚本（避免 npm 误删运行时安装）。

### 修复

- **会话自愈。** 服务器遗忘会话（`-32001`）时自动重连一次、重新注册工具列表并重放当前调用，无需人工 `/flowus reload`。
- **`tools/list_changed` 真正重新注册**工具代次（此前只更新了一个没人读的缓存）。
- **设置页只读标签的底色**：此前使用了无填充的 `quiet` 色调，看起来像纯文本；改为 `neutral` 胶囊。
- **设置页体验**：工具目录可搜索、只读/写入标签、凭据路径与授权地址一键复制、相对时间、服务端版本、切回标签页立即刷新、等待与错误均有 `aria-live` 播报。
- **测试覆盖**：`login.js` 36.5% → 96.5%、`mcp-session.js` 43.9% → 93.7%，套件共 180 项。

### 兼容性

- 支持 DSH `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`；peer 依赖与 `0.1.0` 相同，另新增可选 peer `@deepseek-ai/dsh-atomic-write`。
- `0.2.1-alpha.3` 的**宿主半层**已在一份完整运行时上实测通过（180 项用例零失败，配对 `cordis@4.0.5-alpha.2`、`schemastery@3.18.5-alpha.2`、`dsh-tools@0.2.1-alpha.3` 均落在声明范围内）；客户端半层尚待验证，因此暂不声明支持该版本。

## 0.1.0

首个公开版本。

### 功能

- 面向 FlowUs 官方 MCP 服务器（`https://mcp.flowus.cn/message`）的 OAuth 2.1 浏览器授权：RFC 9728 元数据发现、RFC 8414 授权服务器元数据、RFC 7591 动态客户端注册与 PKCE S256，回调为 `127.0.0.1` 上的 loopback 监听，全程不使用静态令牌。
- 将服务器公布的工具注册为 DSH 原生工具，命名与内置 MCP 桥一致：`mcp__flowus__<工具名>`。
- `/flowus` 命令：`status`、`login`、`logout`、`tools`、`call <工具> [JSON]`、`reload`、`help`。
- 设置面板“FlowUs”页面：展示授权与连接状态，并提供登录、取消、重连、登出与刷新操作。
- 系统提示词段落：并入服务器 instructions 与当前工具目录，未授权时给出明确指引。

### 修复

- 工具调用按 MCP 会话串行化。FlowUs 服务端限制同一会话同时仅允许一个工具调用（并发调用返回 JSON-RPC `-32002`），现以串行队列执行并对并发拒绝进行有限次退避重试。验证结果：5 个并发调用全部成功。

### 兼容性

- 支持的 DSH 版本：`0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`。三个运行时均经实测：离线套件与联网冒烟测试零失败，具名导出集合一致。

