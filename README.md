# @blksword/dsh-flowus

[English](./README.en.md) | 中文

DeepSeek Harness（DSH）的 FlowUs 集成插件。该插件在宿主进程内完成面向 FlowUs 官方 MCP 服务器（`https://mcp.flowus.cn/message`）的 OAuth 2.1 授权（RFC 9728 元数据发现、RFC 7591 动态客户端注册、PKCE S256），将服务器公布的工具注册为 Agent 原生工具，并提供 `/flowus` 命令、写操作护栏、附件上传与设置面板页面。授权过程不使用静态令牌。

## 功能范围

- **浏览器授权。** 面向 FlowUs 官方 MCP 服务器完成 OAuth 2.1 授权码流程，回调地址为 `127.0.0.1` 上的 loopback 监听。访问令牌与刷新令牌保存在插件私有状态文件中，由插件自动续期。
- **原生工具。** 将 FlowUs MCP 服务器公布的工具注册至 DSH 工具注册表，命名规则与 DSH 内置 MCP 桥一致，即 `mcp__flowus__<工具名>`。
- **`/flowus` 命令。** 提供状态查询、授权、登出、工具列表、直接调用、附件上传、重连与帮助。
- **写操作护栏。** `readOnly` 让写工具不上线并拒绝直接写入；`writeApproval` 通过宿主 `tools/pre-execute` 与审批服务，在覆盖式更新、移动、回收站恢复等「危险写入」（或全部写入）前要求用户确认，补上仅靠提示词约束的缺口。
- **附件上传通道。** 在输入框附带文件后运行 `/flowus upload <page_id>`，上传事务（申请地址 → 上传字节 → 追加文件块）全部在宿主内完成，上传 URL 与 headers 不进入模型上下文、命令输出或日志。
- **设置面板页面。** 设置面板中的独立 FlowUs 页面：授权与连接状态、写入策略、随包 Skills、服务器版本、工具目录（可按名称或描述搜索，并标注只读/写入），以及授权、重连、登出、刷新操作；凭据路径与授权地址可一键复制，登录等待期间自动轮询，切回标签页时立即刷新。
- **对话内工具调用行。** 0.5.0 起 FlowUs 工具调用采用与宿主 ToolRow 一致的紧凑行：前置文档图标、稳定的 `FlowUs · 动作` 标题、弱化摘要与状态标签；页面结果给一个圆角「在 FlowUs 中打开」胶囊，搜索/列表结果给最多 5 个圆角标题胶囊，工作区目录给条目数。对话里不再显示原始输出、JSON、ID 或裸 URL，完整结果仍返回给模型。
- **按会话的 FlowUs 页面范围。** 输入框工具行左侧的 `FlowUs 页面` 圆角控件打开可搜索的页面清单，按当前对话勾选 Agent 可见的页面；默认 `都不选`（任何页面都不可见），可勾选或点「全选」。宿主在工具边界强制执行：直接调用必须命中已选页面，搜索/列表/目录结果按所选页面过滤，无法确认目标的调用会被拒绝；选择保存在 `<DSH_HOME>/flowus/scopes.json`，不影响其他对话。宿主还会把当前会话所选页面（或 `都不选`）写入系统提示词，模型知道当前范围。
- **系统提示词段落。** 将服务器 instructions、当前工具目录与生效的写入策略并入系统提示词；未授权时给出明确的操作指引。
- **随包发布的 FlowUs Skills。** 根目录的 `SKILL.md`（操作总则）与 `skills/` 下的三个工作流（周报、会议纪要、回收站与恢复）随包发布；宿主提供 `ctx.skills` 时注册为运行时 skill（`source: bundled`），在 0.3.0 中同时可被模型调用和用户在技能菜单中直接调用。项目内同名 skill 优先级更高，可覆盖它们。

## 背景

DSH 内置的 `@deepseek-ai/dsh-mcp-client` 支持 `stdio` 与 `streamable-http`（自定义请求头）两种接入方式，不支持 MCP OAuth。FlowUs 官方 MCP 服务器采用 OAuth 2.1，并要求客户端在无法完成授权流程时明确报告，而非退回静态令牌。本插件实现该 OAuth 客户端流程，并将发现的工具桥接至 `ctx.tools`。

## 环境要求

| 项 | 要求 |
| --- | --- |
| DSH | `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`（见“兼容性”） |
| Node.js | 插件自身 `>= 22`；DSH 0.2.2 要求 `>= 24.9.0`，DSH 0.3.0 要求 `^24.22.3 \|\| >=26.13.1` |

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
dsh plugin --profile web add @blksword/dsh-flowus@0.5.1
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
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.5.1.tgz"
```

> Windows 说明：pnpm 会将 `link:D:/...`、`file:D:/...` 形式的绝对路径按相对路径解析，从而生成指向 `...\profiles\web\D:\...` 的无效链接。因此应先将 tarball 打包至 profile 目录，再使用上述相对 `file:` 说明符。

### 安装后操作

重启 `dsh web` 并刷新浏览器页面。客户端入口图（`window.__DSH_BOOT__`）在进程启动时组装，默认配置下 `dsh-hmr` 的 `root: []` 仅保留显式配置监视点，因此新增插件不会热加载进正在运行的进程。重启后可通过 `/flowus status` 或“设置 → FlowUs”确认加载结果。

## 兼容性

本版本（0.5.1）支持的 DSH 版本为 `0.2.0-rc.2`、`0.2.1-alpha.1`、`0.2.1-alpha.2`、`0.2.2-rc.5`、`0.3.0-rc.2`、`0.3.0-rc.3`、`0.3.0-rc.4`，不支持其他版本。peer 依赖与兼容性记录仅声明这七个版本。

| DSH 版本 | `@deepseek-ai/cordis` | `@deepseek-ai/schemastery` |
| --- | --- | --- |
| `0.2.0-rc.2` | `~4.0.4` | `~3.18.4` |
| `0.2.1-alpha.1` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.1-alpha.2` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.2-rc.5` | `~4.1.0` | `~3.19.0` |
| `0.3.0-rc.2` | `~4.2.0` | `~3.20.0` |
| `0.3.0-rc.3` | `~4.2.0` | `~3.20.0` |
| `0.3.0-rc.4` | `~4.2.0` | `~3.20.0` |

peer 依赖声明方式：`@deepseek-ai/dsh-*` 采用精确版本析取 `0.2.0-rc.2 || 0.2.1-alpha.1 || 0.2.1-alpha.2 || 0.2.2-rc.5 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4`（`dsh-mcp-resources` 是 0.4.0 新增的可选 peer）；`@deepseek-ai/cordis` 与 `@deepseek-ai/schemastery` 采用成对范围 `~4.0.4 || ~4.0.5-alpha.1 || ~4.1.0 || ~4.2.0` 与 `~3.18.4 || ~3.18.5-alpha.1 || ~3.19.0 || ~3.20.0`。上述 `@deepseek-ai/*` 包均由当前 dsh profile 提供，不应另行添加依赖。

预发布版本的范围分支是必需项：预发布版本仅在比较符于同一 `major.minor.patch` 上带预发布标识时才满足范围，因此 `~4.0.4` 不接受 `4.0.5-alpha.1`，`0.2.0-rc.2` 亦不接受 `0.2.1-alpha.1`。

**0.4.0 的能力。** MCP resources（经宿主共享的 `list_mcp_resources` / `read_mcp_resource` 工具读取，默认开启，`publishResources: false` 可关）、通过 `/flowus prompt [name] [jsonArgs]` 人工查看的 MCP prompts、以及 Web 端 FlowUs 工具调用卡片（`tool.call.toolview` 注册全部 `mcp__flowus__*` 工具，结果元数据由 `buildPresentationMeta` 投影）。兼容范围从 0.3.0-rc.2 扩到 0.3.0-rc.3 与 0.3.0-rc.4；CI 矩阵也加入二者（Node 24.22.3）。资源与 prompts 路径只有离线测试覆盖，本次未对真实 FlowUs 工作区做联网验证。

**0.3.0 线的适配记录（保留）。** 在 `0.3.0-rc.2`（配套 `cordis@4.2.0`、`schemastery@3.20.0`、`dsh-tools@0.3.0-rc.2`）上：两个类型检查程序均通过，离线套件 254 项、251 通过、0 失败、3 项联网跳过；五个声明版本的类型检查与离线套件全部通过；真实 DSH 0.3.0-rc.2 上完成了 tarball 安装、`dsh web` 启动、设置页（中/英文）与 Plugins 页的无头 Chrome 实测，控制台零错误。这条线带来以下宿主变化，本版已适配：

- **路由信任栅栏。** 0.3.0 移除了 `ctx.connection.requestRejection()`；WebServer 路由改为声明 `auth: 'required'`，在 handler 前完成 Host/Origin 与登录认证并把准入的 `peer` 作为第三个参数传入。插件在 0.3.0 上以 `auth: 'required'` 注册路由，并在 handler 中要求 `peer.principal.kind === 'owner'`（只有本机所有者能触发登录/登出/读取状态）；在 0.2.x 上继续调用旧的 `requestRejection`。未授权请求返回 401、跨源返回 403，真实运行已实测。
- **工具管线。** 原生执行器改名为 `@deepseek-ai/dsh-tool-registry-native`（`setRoot` 取代 `setExecutor`）；`ctx.tools.schemas()` 被移除，`ctx.tools.getAll()` 直接返回定义；`ctx.tools.get()` 在没有选中 root 时会抛 `TOOL_REGISTRY_UNAVAILABLE`（0.2.x 为 `TOOL_EXECUTOR_UNAVAILABLE`），插件的占位检查因此对该错误容错，不再中断工具同步。集成测试按已安装 `dsh-tools` 的版本选择执行器/根注册表，并对两套 dispatch 契约都做了适配。
- **提示词装配。** 0.3.0 的 `SystemPrompt` 注入 `sessionProjections`、`ToolsService` 注入 `systemPrompt`；插件只消费 section 注册接口，集成测试为前者提供最小替身，使真实服务链路可以激活。
- **远程执行主机。** 0.3.0 的 `ToolDefinition.host` 声明工具与机器目标的关系；FlowUs 工具是云端调用，因此声明为 `host: 'independent'`，在 SSH/远程执行主机 profile 下不再因「不支持该主机」被拒绝（旧版本忽略该字段）。
- **兼容性门禁。** 0.3.0 安装时只读 `engines.dsh`（不是 `dsh.compatibility`）；两者以及 peer 范围、CI 矩阵都已同步。Node 要求来自 DSH 本身：0.2.2 要求 `>= 24.9.0`，0.3.0 要求 `^24.22.3 || >=26.13.1`；本地 24.14.0 实测可跑，但 CI 为 0.3.0 单独固定 24.22.3。
- **客户端半层无需改动。** `lib/client.js` 的 `__ModuleLoader__` 注册、`settings.section` 槽位、`Button/Tag/StateDot/Input` 用法和字典在 0.3.0（React 19、动态 `ui-primitives`）上保持有效；`dsh.client.inject` 列表无需增删。真实浏览器中设置页同时出现在设置侧栏与本插件的 Plugins 页条目中。客户端仍只用 root 相对的 `/flowus/api`，在 Desktop `file://` 或带路径前缀的挂载下不适用（0.2.2 起即如此，非 0.3.0 回归）。

**0.2.2 线的适配记录（保留）。** 在 `0.2.2-rc.5` 上本版同样通过两个类型检查程序与离线套件。0.2.2 带来的批式 `execute({ calls })`、显式执行器插件、`ctx.skills.register()` 与服务类型增强继续保留；0.2.2 的客户端半层沿用同一个 `lib/client.js`，未单独做真实浏览器验证。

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
| `/flowus call <工具> [JSON]` | 直接调用指定工具，例如 `/flowus call search_pages {"query":"周报"}`；只读模式下拒绝写入工具 |
| `/flowus upload <page_id>` | 把输入框里附带的文件/图片上传到指定页面（宿主内完成整笔上传事务） |
| `/flowus prompt [name] [jsonArgs]` | 列出 FlowUs 服务器的 prompts，或显示某个 prompt 的文本（需带扁平 JSON 字符串参数）；prompt 文本仅由用户主动读取，不自动注入模型 |
| `/flowus reload` | 重新连接并同步工具列表 |
| `/flowus help` | 显示用法 |

## 设置页

插件通过 `settings.section` 槽位（`id: flowus`）向设置面板贡献一个独立页面，用于查看状态并执行授权相关操作：

- **状态指示**：未授权、等待浏览器授权、已授权未连接、已连接（含工具数量）四种状态，使用 `StateDot` 与 `Tag` 呈现。
- **状态明细**：MCP 地址、工具命名空间、凭据文件路径、授权 scope、令牌过期时间、是否包含刷新令牌、上次同步时间、最近错误。`/flowus status` 还会报告 MCP Resources 与 prompts 的能力与已发现数量。
- **写入策略与 Skills**：显示 `readOnly` / `writeApproval` 的生效策略，以及已注册的随包 skill 数量与名称。
- **操作按钮**：登录（未授权时）、重新授权（已授权时）、取消（授权进行中）、重新连接、退出登录、刷新。
- **工具列表**：当前注册至模型侧的 `mcp__flowus__*` 工具及其简述。

页面数据来自宿主路由 `GET /flowus/api/status`；按钮分别向 `/flowus/api/login`、`/flowus/api/login-cancel`、`/flowus/api/logout`、`/flowus/api/reload` 发送 POST 请求。全部响应均为同一份状态快照（`{ ok, snapshot }`），因此单一渲染路径即可覆盖所有操作。

上述路由与 DSH 其他 Web 接口一致，先经由连接服务的信任栅栏（Host/Origin 校验与登录令牌 Cookie）：未认证请求直接返回 401，无法读取状态或触发授权。

授权采用先返回后轮询的方式：`POST /flowus/api/login` 立即返回，浏览器授权在后台执行（上限为 `loginTimeoutMs`）；页面在等待期间每 1.5 秒刷新一次状态，因此不会长时间占用 HTTP 请求。

## 对话内页面范围

输入框工具行左侧的 `FlowUs 页面` 圆角控件用于按会话限定 Agent 可见的 FlowUs 页面：

1. 点击控件，宿主读取当前 FlowUs 工作区目录（`flowus_list_workspace_directory`），弹出可搜索的页面清单。
2. 勾选页面即保存到当前会话；控件显示 `FlowUs 页面 · N`。不勾选任何页面时显示 `FlowUs 页面 · 都不选`，表示任何页面都不可见；底部「全选」可一次选中当前可用页面。
3. 范围始终生效（包括 `都不选`）：宿主在 `tools/pre-execute` 拒绝目标不在所选页面的 FlowUs 调用，在 `tools/post-execute` 过滤搜索/列表/工作区目录结果；`都不选` 时页面调用被拒绝、列表结果为空，全局元数据读取仍可用。模型与展示元数据都看不到范围外页面。
4. 选择按会话保存在 `<DSH_HOME>/flowus/scopes.json`，不会影响其他对话。清除范围后回到 `都不选`。
5. 宿主把当前会话所选页面的标题/ID（或 `都不选`）写入系统提示词，模型知道当前范围；选择变化后提示词随之更新。

当前限制：范围按页面/数据库/脑图 ID 精确匹配；块级工具只允许所选页面 ID 作为 `block_id`（页面根块），嵌套块 ID 会被拒绝，读取页面正文可用 `flowus_get_page_markdown`；无法确认目标的调用会被拒绝。范围只控制可见性，写入仍受 `readOnly` / `writeApproval` 约束。

## 写操作护栏

FlowUs 工具里有一半会改数据：`trash_*` / `restore_*` 是软删除，可以恢复；`update_page`、`update_block`、`edit_page_text`、`mutate_database`、`update_database_view`（整字段替换、`page_sort` 全量替换）与 `move_page` 属于覆盖式或结构性修改，FlowUs 侧没有版本历史。两个配置项构成运行时护栏（默认都关闭，不改变现有行为）：

```yaml
- id: flowus
  config:
    readOnly: false
    writeApproval: dangerous   # off | dangerous | all
    dangerousTools:
      - "*update*"
      - "*mutate*"
      - "*edit*"
      - "*move*"
      - "*trash*"
      - "*restore*"
```

- **`readOnly: true`**：写工具（`readOnlyHint !== true` 的工具）不再发布给模型，`/flowus tools` 不再列出；`/flowus call` 调用写工具与 `/flowus upload` 都会被拒绝。设置页与 `/flowus status` 显示「只读」。
- **`writeApproval: 'dangerous' | 'all'`**：模型发起的写入在 `tools/pre-execute` 阶段被拦下，返回宿主的 `ask` 决策，由 `ctx.approval` 与 Web/Desktop 审批界面处理。`dangerous` 只命中 `dangerousTools` 模式（公开名或原始名、`*` 通配、大小写不敏感，与 `disabledTools` 同一语法；默认覆盖覆盖式更新、移动、回收站恢复等），`all` 命中全部非只读工具。
- **审批语义**：只有携带 Agent 的模型调用会被询问；`/flowus call` 是用户亲手输入的命令，不弹审批。宿主没有审批通道、或会话策略为 `approvalPolicy: never` 时，`ask` 会确定性拒绝（fail closed，错误码 `APPROVAL_UNAVAILABLE` / `APPROVAL_REJECTED`）；开启前请确认运行环境有审批界面，或改用 `readOnly`。
- 被拒绝或被取消的调用不会自动重试；系统提示词会提醒模型不要静默重试，而是向用户说明被拦下的操作。
- 读工具（`readOnlyHint === true`）始终放行；未带 Agent 的独立服务调用不受审批约束（`readOnly` 仍会拒绝写入）。

## 附件上传

FlowUs 的 `flowus_create_file_upload` 返回一次性上传事务（`method`、`upload_url`、`headers`、`oss_name`、`size`），要求 MCP Client 上传字节后再用同一次响应的 `oss_name`/`size` 调 `flowus_append_hosted_file`。插件把这个事务做成一条用户命令：

```
在输入框附上文件/图片 → /flowus upload <page_id>
```

1. 命令声明 `input.attachments: true`，宿主把附件作为 `ImageBlock` / `FileBlock` 交给处理器；只有 `upload` 子命令接受附件，其他子命令携带附件会直接报错（不消耗原件）。
2. 插件经 `ctx.attachments` 读取附件字节（图片走 `readImage`，文件优先 `readFileStream`，必要时回退到 `fileHostPath`），然后顺序执行：`create_file_upload` → 按返回的 `method`/`headers` 把字节上传到 `upload_url` 并要求 2xx → 用同一响应的 `oss_name`/`size` 调 `append_hosted_file`。`size` 与实际字节数不一致、或缺少事务字段时会拒绝继续。
3. `upload_url` 与 `headers` 只存在于宿主闭包中：不写日志、不进模型上下文、不出现在命令输出和错误文本里；错误信息会把 URL 与 headers 值替换为占位符并截断。
4. 多附件逐个上传：某个失败不重试，继续处理后续附件；部分成功时输出成功清单与失败原因，全部失败则命令返回错误。`readOnly` 下拒绝上传。
5. 限制：`uploadMaxBytes` 默认 20 MiB（读取前与读取中都检查），`uploadTimeoutMs` 默认 120 秒且覆盖每个附件的整笔事务；取消信号会中止进行中的上传与后续附件。

## 随包 Skills

宿主提供 `ctx.skills` 时，插件把以下文档注册为运行时 skill（`source: bundled`、`resourceBase` 为不透明描述），装好插件即可使用；项目内同名 skill 优先级更高，可以覆盖任意一个。`publishSkill: false` 关闭全部注册。

| Skill | 用途 |
| --- | --- |
| `flowus`（根目录 `SKILL.md`） | 操作总则：先查参数、一次一个调用、每个 ID 都要有来源、写前确认、回收站与恢复语义 |
| `flowus-weekly-report` | 从页面/数据库收集本周进展，整理成结构化周报，可在确认后写回 FlowUs |
| `flowus-meeting-notes` | 把会议记录/转写整理成含结论、待办与负责人的 FlowUs 页面 |
| `flowus-trash-restore` | 安全地回收/恢复页面与块：先读目标、确认父级不在回收站、区分软删除与不可逆覆盖 |

在 0.3.0 中 skill 默认可被模型调用，也出现在用户技能目录/菜单中（`userInvocable` 默认开启）；0.2.x 宿主按各自的 skill 入口展示。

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
| `disabledTools` | `[]` | 不发布给模型的工具；模式匹配公开名或服务器原始名，`*` 为通配（如 `flowus_trash*`） |
| `readOnly` | `false` | 只读模式：写工具不发布，`/flowus call` 写入与 `/flowus upload` 被拒绝 |
| `writeApproval` | `off` | 写前确认：`off`、`dangerous`（只拦 `dangerousTools` 命中项）或 `all`（全部非只读工具）；经宿主审批界面确认 |
| `dangerousTools` | `["*update*","*mutate*","*edit*","*move*","*trash*","*restore*"]` | `writeApproval: dangerous` 的模式列表；匹配公开名或原始名，`*` 为通配 |
| `uploadMaxBytes` | `20971520`（20 MiB） | `/flowus upload` 单个附件允许读取/上传的最大字节数 |
| `uploadTimeoutMs` | `120000` | 单个附件整笔上传事务（申请地址 → 上传字节 → 追加文件块）的超时 |
| `publishSkill` | `true` | 把随包的 `SKILL.md` 与 `skills/` 工作流注册到宿主的 skill 注册表 |
| `publishResources` | `true` | 将 FlowUs 服务器注册到宿主共享的 MCP resource provider（`list_mcp_resources` / `read_mcp_resource`）；宿主没有 `ctx.mcpResources` 时静默跳过 |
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
- **设置页路由鉴权。** 0.3.0 上路由以 `auth: 'required'` 注册，host 先做 Host/Origin 与登录认证，handler 再要求准入 peer 是本地 owner（`principal.kind === 'owner'`）；0.2.x 上由 `ctx.connection.requestRejection` 完成同样的信任栅栏与认证。实测同源 200、无会话 401、跨源 403。
- **上传事务不泄露。** `/flowus upload` 的 `upload_url` 与 `headers` 仅存在于宿主闭包；错误文本会把 URL 与 header 值替换为占位符并截断，日志只记录文件名、字节数与结果。上传成功后模型只看到文件名、大小与 block id。
- **写操作护栏。** `writeApproval` 的 `ask` 走 DSH 自身审批通道并写入会话审计；无审批通道或 `approvalPolicy: never` 时默认拒绝（fail closed）。`readOnly` 在发布层与执行层双重拦截。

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
- **结果上界与调用行。** 单个结果转发给模型前按 `maxResultChars` 截断：保留首尾并注明省略了多少字符，结构化内容同样受限，超大内联负载（base64 图片/blob）在保存的原始块中以大小占位。每个工具仍提供 `presentCall` 调用卡片（`kind` 区分读取/搜索与写入，标题给出本次调用的对象）；0.4.0 起每个工具定义带 `output.presentationMeta`（`buildPresentationMeta` 只读结果的 `structuredContent` 或完整 JSON 文本，不读参数与正文；标题 120、id 80、url 300 上限，仅接受 http(s) 链接，序列化后不超过 1,500 字符）。0.5.0 起客户端通过 `tool.call.toolview` 把每个 `mcp__flowus__*` 调用渲染为与宿主 ToolRow 一致的紧凑行：前置文档图标、稳定的 `FlowUs · 动作` 标题、弱化摘要与状态标签；页面/数据库/块/脑图结果给一个圆角「在 FlowUs 中打开」胶囊，搜索/列表给最多 5 个圆角标题胶囊，工作区目录给条目数；不再渲染原始输出、JSON、ID 或裸 URL，完整结果仍返回给模型。
- **调用串行化。** FlowUs 服务端限制同一 MCP 会话同时仅允许一个工具调用（并发调用返回 JSON-RPC `-32002`）。插件在会话内以串行队列执行调用，并对并发拒绝执行有限次退避重试，因此模型并行发起多个只读调用不会失败（验证结果：5 个并发调用全部成功）。
- **命名冲突。** 若 `mcp__flowus__*` 已被其他插件占用，则该次同步整体拒绝，不产生部分发布。
- **回调校验。** 回调监听只接受 `GET`，并要求唯一且匹配的 `state`（常量时间比较）；不满足者只作答、不结束登录，因此本机任意进程或页面无法取消进行中的授权。监听地址强制为 loopback（RFC 8252 §7.3），帮助页回显的服务器文本经转义并截断。
- **凭据绑定。** 存储的凭据记录其所属资源 URL；当配置的 `serverUrl` 指向另一资源时，插件拒绝出示令牌并提示重新授权，而不会把 FlowUs 令牌发给第三方端点。
- **工具可见性。** `disabledTools` 与 `readOnly` 在发布前按模式过滤一整代工具，公开名与服务器原始名都参与匹配，`*` 为通配；过滤发生在 `maxTools` 截断之前，被隐藏的工具在日志中逐个列出。这让「只读工作区」不再需要靠 `maxTools` 切断工具表。
- **写操作护栏。** `readOnly` 在发布层隐藏写工具，并在 `tools/pre-execute` 对漏网写入返回 `deny`；`writeApproval` 对模型发起的命中写入返回 `ask`，由宿主审批服务处理。两个开关默认关闭；设置页与 `/flowus status` 显示当前生效策略。
- **按会话页面范围。** 输入框 `conversation.input.left` 的 `FlowUs 页面` 控件通过 `/flowus/api/scope*` 读写当前会话选择，持久化到 `<DSH_HOME>/flowus/scopes.json`。`tools/pre-execute` 在范围启用时要求 FlowUs 调用的目标 ID 属于所选页面（含嵌套 body 的 `parent_id` 等），无法确认目标则拒绝；`tools/post-execute` 对搜索、列表、工作区目录结果按所选页面过滤并重建 `text`/`blocks`/`structuredContent`，使模型与展示元数据都看不到范围外页面。全局元数据读取（help/get_space/用户查询）保持可用；未选择任何页面时按 `都不选` 处理：页面调用被拒绝、列表结果为空。系统提示词按会话列出所选页面或 `都不选`，模型知道当前范围。
- **附件上传。** `/flowus upload <page_id>` 在宿主内完成 `create_file_upload` → 字节上传 → `append_hosted_file` 的整笔事务；上传地址与 headers 不离开宿主闭包，错误文本做脱敏，字节数与事务 `size` 不一致时拒绝追加。附件读取走 `ctx.attachments`，不读取任意本地路径。
- **随包 Skills。** 宿主提供 `ctx.skills` 时，插件把根 `SKILL.md` 与 `skills/` 下的三个工作流注册为运行时 skill（`source: bundled`、`resourceBase` 为不透明描述）；单个注册失败、宿主没有 skill 服务或注册表拒绝重复名，都只记日志，绝不影响其余 skill 与工具加载。
- **设置页实现与鉴权。** 宿主侧通过 `ctx.webServer.register` 注册 `/flowus/api/*`；0.3.0 上路由声明 `auth: 'required'` 并由 handler 校验准入 peer 为本地 owner，0.2.x 上沿用 `connection.requestRejection`。客户端侧为 `window.__ModuleLoader__` 形式的 classic script（`lib/client.js`，无需构建步骤），注册至 `settings.section` 槽位；两侧通过 `fetch` 与 JSON 快照通信，未引入自定义 RPC 协议。

## 开发与测试

本地开发从锁文件安装，再把一份 DSH 运行时链接进来（`node_modules` 不入库）：

```powershell
npm ci --ignore-scripts --legacy-peer-deps                    # 按锁文件安装（含 typescript / @types/node）
npm install --no-save --no-package-lock --ignore-scripts --legacy-peer-deps @deepseek-ai/dsh@0.3.0-rc.2
npm run link-runtime                                          # 逐包软链到上面这份运行时

npm run check                                                 # 两个类型检查程序 + 离线套件：325 项用例，322 项通过，3 项联网用例跳过
npm audit                                                     # 有锁文件后才能审计依赖
$env:DSH_FLOWUS_LIVE=1; node --test tests/flowus-live.test.js  # 联网冒烟：3 项
```

> **链接方式与顺序。** `scripts/link-runtime-packages.mjs` 为每个 `@deepseek-ai/*` 包各建一条软链（Windows 用 junction），而不是把整个 scope 目录链成一个。实测差别：`npm install` 会删掉逐包软链本身、但**保留**其指向的真实包；整目录 junction 则会让 npm 穿过链接删掉运行时里的包（本仓库被这样毁过一次）。顺序上仍是**先跑完所有 npm 命令、再链接**；链接之后任何 npm/pnpm 命令都要重跑 `npm run link-runtime`。需要在 0.2.x 与 0.3.x 运行时之间来回切换时，脚本会删除上一个运行时留下、本次不再需要的软链（只删软链，不删真实目录），避免旧版本独有包污染解析。

测试构成：

| 文件 | 覆盖范围 |
| --- | --- |
| `tests/tool-names.test.js` | 工具命名契约（与官方 MCP 桥一致） |
| `tests/version.test.js` | 版本与包名只来自 `package.json`；声明矩阵与 `engines.dsh` 一致 |
| `tests/tool-filter.test.js` | `disabledTools` 模式匹配（通配、字面量、大小写）与一代工具的分区 |
| `tests/skill.test.js` | 随包 `SKILL.md` 与 `skills/` 工作流的解析、多 skill 注册/释放、重复名与失败态兜底 |
| `tests/command-grammar.test.js` | `/flowus` 语法解析（含 `upload <page_id>`） |
| `tests/tool-policy.test.js` | 写操作护栏决策：只读拦截、危险模式匹配、全部写入审批、无 Agent 与读工具放行 |
| `tests/upload.test.js` | 附件读取（图片/文件/回退/上限/取消）与上传事务（create → 存储上传 → append、事务校验、脱敏、超时、部分失败继续） |
| `tests/store.test.js` | 状态文件的原子写入（宿主原语与本地回退）、跨实例串行、损坏隔离与残留清理 |
| `tests/oauth-provider.test.js` | `OAuthClientProvider` 语义、issuer 绑定（凭据不跨授权服务器出示）与状态裁剪 |
| `tests/callback-server.test.js` | 回调校验（state、code、error、端口回退、abort） |
| `tests/login.test.js` | 两条腿的授权交换（注入 `authImpl`，不触网）：成功、已授权短路、无授权 URL、未完成交换、浏览器关闭、取消、超时、redirect 变更失效 |
| `tests/browser.test.js` | 不依赖 shell 的浏览器启动与候选回退 |
| `tests/tool-bridge.test.js` | MCP JSON Schema 至 DSH 参数 DSL 的转换与输出契约（以 DSH 自身的 schema 编译器校验） |
| `tests/text-bound.test.js` | 结果与 instructions 的截断边界：保留首尾、注明省略量、不劈开代理对、`0` 表示不限制 |
| `tests/http-api.test.js` | 设置页宿主 API：`auth: 'required'` 路由、owner peer 校验、旧式 guard、方法校验、`{ ok, snapshot }` 封装与错误路径 |
| `tests/scope.test.js` | 按会话页面范围：清洗与去重、持久化文档、目标 ID 提取、调用允许/拒绝决策、搜索/列表/目录结果过滤与 canonical value 重建 |
| `tests/scope-api.test.js` | 页面范围宿主 API：`auth: 'required'`、方法校验、sessionId 校验、GET/POST 解析、`{ ok, snapshot }` 封装与错误路径 |
| `tests/client-bundle.test.js` | 浏览器半：`__ModuleLoader__` 注册契约、中英文字典键一致性、槽位注册（设置页、工具行、输入框页面范围控件）、与宿主路由的路径交叉校验、写入策略/Skills 视图模型、完整渲染与旧快照兼容 |
| `tests/mcp-session.test.js` | 结果归一化、并发拒绝识别、串行队列（顺序、并发上限、失败不影响后续）与授权错误分类 |
| `tests/plugin-apply.test.js` | 真实 cordis 上下文中的装载、配置默认值与校验、命令面（含附件限制与 upload 错误路径）、多 skill 注册与释放、页面范围路由与持久化 |
| `tests/plugin-real-services.test.js` | 装载真实的 `ToolRuntime`、宿主工具根注册表（0.3.0）/执行器（0.2.x）、`CommandRuntime`、`SystemPrompt`：命令注册、提示词段落组装、工具注册与完整执行管线（参数校验、输出契约、错误路径），并对 0.2.2 前后与 0.3.0 的 dispatch 契约都做了适配 |
| `tests/flowus-live.test.js` | 真实端点的元数据发现、PKCE 授权 URL 与未授权连接的错误映射 |

源码修改后的本地分发方式：

```powershell
npm pack --pack-destination "$env:USERPROFILE\.dsh\profiles\web"
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.5.1.tgz"
```

正式发布参见“发布”。

### 在另一运行时上验证

测试通过 `node_modules\@deepseek-ai` 下的逐包软链解析 `@deepseek-ai/*`。更换运行时进行验证时，用 `node scripts/link-runtime-packages.mjs <path-to-dsh>` 指向目标版本（脚本会清理上一个运行时留下、本次不需要的软链），然后重新执行 `npm run typecheck` 与 `node --test`。各版本差异需注意：

- **依赖布局。** `0.2.0-rc.2` 与 `0.2.2-rc.5` 将依赖嵌套于 `<dsh>\node_modules\@deepseek-ai\...`；`0.2.1-alpha.1`、`0.2.1-alpha.2` 与 `0.3.0-rc.2` 提升至 `<runtime>\node_modules\@deepseek-ai\...`，不存在嵌套目录。脚本已内置两种布局的回退。
- **`./invariant` 子路径已移除。** `@deepseek-ai/dsh-tools/invariant`、`dsh-commands/invariant`、`dsh-system-prompt/invariant`（及其 `lib/invariant.js`）在 `0.2.0-rc.2` 中存在，自 `0.2.1-alpha.1` 起被移除。本插件仅从包根导入，不应新增此类深层路径引用。
- **0.3.0 的 Node 下限。** 0.3.0 声明 `^24.22.3 || >=26.13.1`；CI 为它单独固定 Node 24.22.3，其余版本仍用 Node 22。本地 24.14.0 也能通过测试与启动（仅 npm 引擎警告），但不应据此降低下限。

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
git push origin v0.5.1
```

`dsh plugin add` 是唯一受支持的安装路径：加载器从 profile 的 `node_modules` 解析该包，客户端半由包内 `exports["./client"]` 提供。

## 故障排查

| 现象 | 处理方式 |
| --- | --- |
| `/flowus` 命令不存在 | 插件未加载。确认 `dsh.profile.bundles` 包含 `@blksword/dsh-flowus`，随后重启 `dsh web` |
| 设置面板中没有 FlowUs 页面 | 原因同上：客户端入口图在启动时组装。重启 `dsh web` 并刷新浏览器页面 |
| 设置页操作返回 401 | 页面请求需携带登录 Cookie。请使用 `dsh web` 输出的、含 `?token=` 的地址打开 GUI |
| 设置页操作返回 403 | 0.3.0 上设置 API 只允许本地 owner peer；不要从跨源页面或共享视图访问，用本机浏览器打开设置页 |
| 写入被拒绝（`APPROVAL_UNAVAILABLE` / `APPROVAL_REJECTED`） | 当前会话没有审批通道（headless/CI）或 `approvalPolicy` 为 `never`。关闭 `writeApproval`、改用 `readOnly`，或在带审批界面的 Web/Desktop 会话中使用 |
| 授权完成后没有工具 | 执行 `/flowus reload`，再查看 `/flowus status` 或设置页中的错误信息；若开了 `readOnly` 或 `disabledTools`，写工具本来就不会发布 |
| `/flowus upload` 提示没有附件 | 先在输入框附上文件/图片，再发送 `/flowus upload <page_id>`；只有 `upload` 子命令接受附件，其他子命令携带附件会被拒绝 |
| `/flowus upload` 失败 | 查看失败清单里的短错误；超出 `uploadMaxBytes` / `uploadTimeoutMs` 或 FlowUs 存储拒绝都会显示状态码。上传 URL 与 headers 被刻意隐藏，不会打印 |
| 端口 42813 被占用 | 插件会改用临时端口，并在日志、`/flowus login` 输出与设置页中明确标注「端口已回退」。重定向地址随端口变化，因此本次必须重新注册客户端（可能触及注册限流）。建议在配置中指定其他固定 `callbackPort` |
| 注册被限流（`too_many_requests`） | 稍后重试授权。插件复用已注册客户端，通常仅需注册一次 |
| 浏览器未打开 | 命令输出与设置页均会显示授权 URL，可手动打开 |
| 工具命名冲突 | 修改 `serverName`（例如 `flowus2`），工具命名空间随之变化 |

## 已知限制

- 图片、音频等富内容块不内联渲染，以占位文本呈现。FlowUs 的工具以文本与 JSON 为主。
- 不支持 MCP 任务扩展：`execution.taskSupport === "required"` 的工具将被跳过，并在日志中说明原因。
- MCP prompts 不注册为宿主的原生 prompts（0.3.0 宿主没有共享 prompts 面），只通过 `/flowus prompt` 由用户查看；MCP resources 在宿主提供 `ctx.mcpResources` 时注册，0.2.x 等没有该服务的宿主上自动跳过。
- 设置页仅提供状态展示与授权、连接操作；不提供逐工具的交互式开关，工具可见性与写入策略通过 `disabledTools`、`maxTools`、`readOnly`、`writeApproval` 在配置层决定。
- `writeApproval` 依赖宿主审批通道；headless/CI 等没有审批界面的组合会 fail closed（拒绝写入），请改用 `readOnly` 或关闭该开关。
- `/flowus upload` 只接受 composer 附件（不读取任意本地路径，也不提供模型可直接调用的上传工具）；一次命令写一个目标页面，附件按顺序上传，暂不支持从 FlowUs 导出到工作区。
- Web 端 FlowUs 工具行依赖宿主的 `tool.call.toolview` 槽位（0.3.0 起）；较老宿主会退回通用工具行。0.5.0 起对话行不再显示原始输出、JSON、ID 或裸 URL，完整结果仍返回给模型。
- 页面范围按页面/数据库/脑图 ID 精确匹配；块级工具只允许所选页面 ID 作为 `block_id`（页面根块），嵌套块 ID 会被拒绝，读取页面正文可用 `flowus_get_page_markdown`；无法确认目标的调用会被拒绝。范围只控制可见性，写入仍受 `readOnly` / `writeApproval` 约束。
- 设置页使用 root 相对的 `/flowus/api`，在 Desktop `file://` 或带路径前缀的挂载下不可用（自 0.2.2 起如此）。
- 随包 skill 依赖宿主的 `ctx.skills.register()`；没有该服务的宿主上插件照常工作，只是模型看不到这些操作手册。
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
├─ skills/               # 随包工作流 skills（weekly-report / meeting-notes / trash-restore）
├─ lib/
│  ├─ index.js           # 插件入口：Config、apply、工具发布、/flowus 命令、提示词段落、设置页路由
│  ├─ http-api.js        # 设置页宿主 JSON API（/flowus/api/*；0.3.0 auth:required + owner peer，0.2.x requestRejection）
│  ├─ scope-api.js       # 输入框页面范围宿主 API（/flowus/api/scope*）
│  ├─ scope.js           # 按会话页面范围：清洗、目标提取、调用决策与结果过滤
│  ├─ client.js          # 浏览器半：__ModuleLoader__ bundle，注册设置页、FlowUs 工具行与输入框页面范围控件
│  ├─ login.js           # 两段式授权码流程编排
│  ├─ oauth-provider.js  # SDK 的 OAuthClientProvider 实现与令牌摘要、过期判断
│  ├─ callback-server.js # 一次性 loopback 回调监听
│  ├─ browser.js         # 不依赖 shell 的浏览器启动（含 Windows 候选回退）
│  ├─ mcp-session.js     # MCP 会话：连接、发现、调用、resources/prompts 与结果归一化
│  ├─ mcp-resources.js   # MCP resource provider 与 prompts 格式化（供 /flowus prompt）
│  ├─ tool-bridge.js     # MCP JSON Schema 至 DSH defineTool 定义的转换（含 host: independent）
│  ├─ tool-names.js      # mcp__<server>__<raw> 命名契约
│  ├─ command-grammar.js # /flowus 语法解析（含 upload）
│  ├─ store.js           # 私有状态文件（原子写入、串行化）
│  ├─ skill.js           # 随包 SKILL.md + skills/ 工作流注册为运行时 skill
│  ├─ tool-filter.js     # 工具可见性：disabledTools 匹配与分区
│  ├─ tool-policy.js     # 写操作护栏：readOnly / writeApproval 决策
│  ├─ upload.js          # 附件读取与 FlowUs 上传事务（create → 字节上传 → append）
│  ├─ version.js         # 版本唯一来源（读取 package.json）
│  └─ services.d.ts      # 宿主服务的类型增强引用（仅类型检查）
├─ types/browser-shims/  # 浏览器半的类型替身（react / primitives / window）
├─ tsconfig.client.json  # 浏览器半的独立类型检查程序
└─ tests/                # 离线测试与可选联网冒烟测试
```

## 许可证

Apache-2.0，详见 [LICENSE](./LICENSE)。
