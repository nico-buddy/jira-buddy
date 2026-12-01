# jirab — 面向人和 AI agent 的 Jira CLI（默认只读，写操作受权限闸门控制）

一个轻量、低依赖的 Jira Server / Data Center 命令行客户端。读命令默认可用；写命令默认关闭，需通过权限闸门显式开启。既能在终端被人直接使用，也能被流水线里的 AI agent 调用。

## 安装

需要 Node.js >= 20.12（使用原生 `fetch` 和 `node:util.parseArgs`）。

### 方式一：作为 plugin 安装（推荐给 AI agent 用户）

`jirab` CLI 随 plugin 包一起分发在插件根目录 `bin/`，插件启用后自动进入 PATH，无需 `npm link`。同时附带 `jira-query-playbook` skill，让 agent 知道在什么场景用哪个命令。

发布包由 GitHub Actions 构建（tag `v*` 或手动触发 CI），四种格式同时产出：

| 目标 | Manifest 位置 |
|---|---|
| WorkBuddy / CodeBuddy | `.codebuddy-plugin/plugin.json` |
| Claude Code | `.claude-plugin/plugin.json` |
| Cursor | `.cursor-plugin/plugin.json` |
| Agent Plugins 开放标准 | 根目录 `plugin.json` |

CI 只上传构建产物 artifact（`buddy-plugin-packages`），不推送市场仓库。

### 方式二：通过 buddy-kit 从市场安装

同时拿到 CLI 和 playbook，且用户场景目录在更新时会被保留：

```bash
npm install -g github:nico-buddy/buddy-kit
buddy-kit catalog add gh https://github.com/nico-buddy --scan
buddy-kit install jira-query@gh
```

### 方式三：源码安装（自己改代码时用）

```bash
npm install
npm run build
npm link        # 让 jirab 命令全局可用
```

## 命令

| 命令 | 说明 |
|---------|-------------|
| `search <jql\|->` | 执行 JQL 搜索（直接传 JQL、`-` 从 stdin 读，或 `--file`） |
| `issue <KEY>` | 查看单个 issue（别名：`get`） |
| `comments <KEY>` | 列出 issue 评论 |
| `worklog <KEY>` | 列出 issue 工作日志（时间跟踪） |
| `changelog <KEY>` | 查看 issue 变更历史（changelog） |
| `transitions <KEY>` | 列出可用的工作流流转 |
| `attachments <KEY>` | 列出 issue 附件 |
| `attachment <ID>` | 按 id 下载单个附件 |
| `me` | 显示当前 Jira 账号 |
| `filters` | 列出已保存的过滤器 |
| `projects` | 列出项目 |
| `users <query>` | 按查询搜索用户 |
| `versions <PROJECT>` | 列出项目的版本 |
| `doctor` | 检查配置、连通性、认证和权限模式 |
| `config path` | 打印生效的配置文件路径 |
| `completion <shell>` | 输出 shell 补全脚本（bash、zsh、fish） |
| `create --project <KEY> --summary <text> [--issue-type <name>] [--description ...] [--priority ...] [--assignee ...] [--labels a,b]` | 创建 issue（写操作；默认 dry-run） |
| `transition <KEY> --to <id> [--body <comment>]` | 流转 issue（写操作；默认 dry-run） |
| `comment <KEY> --body <text>` | 添加评论（写操作；默认 dry-run） |
| `assign <KEY> --to <user\|none>` | 指派 issue（写操作；默认 dry-run） |
| `worklog-add <KEY> --time <2h> [--body <comment>] [--started <iso>]` | 添加工作日志（写操作；默认 dry-run） |

## 配置

jirab 按**四个来源**解析凭据，优先级从高到低：

1. **环境变量** — `JIRAB_BASE_URL`、`JIRAB_TOKEN`（或 `JIRAB_USERNAME` + `JIRAB_PASSWORD`）。
   旧版 `JIRA_*` 变量作为回退仍可使用。
2. **本地配置文件** — 当前目录的 `./jirab.config.json`。
3. **`~/.zcode/cli/config.json`** — 回退读取 `mcp.servers.jira.env`。
4. **`%APPDATA%\dock\config.json`** — 最后读取名为 "Jira" 的 MCP 应用。

当前目录的 `.env` 会自动加载。

### 配置文件格式

参见 `jirab.config.example.json`。文件是扁平 JSON 对象：

```json
{
  "baseUrl": "http://jira.example.com:8080",
  "tokenEnv": "JIRAB_TOKEN",
  "defaultFields": ["summary", "status", "issuetype", "priority", "assignee", "updated"],
  "guard": {
    "defaultLimit": 20,
    "maxLimit": 100,
    "maxAttachmentBytes": 52428800,
    "requestTimeoutMs": 30000
  },
  "output": { "format": "auto", "maxColWidth": 60 },
  "audit": { "enabled": false, "path": "" },
  "permissions": { "mode": "readonly", "allow": [], "deny": [] }
}
```

`tokenEnv` / `usernameEnv` / `passwordEnv` 引用环境变量名，而不是把密钥写进文件。

### 不支持 profiles

jirab 刻意**不**支持配置文件里的 `profiles` 键。需要多环境时，用 `--config <path>` 或设置 `JIRAB_CONFIG` 指向各环境自己的配置文件。

### 配置发现顺序

```
--config <path>  >  $JIRAB_CONFIG  >  ./jirab.config.json  >  用户级配置
```

用户级配置位置：
- **Windows**：`%APPDATA%\jirab\config.json`
- **Linux/macOS**：`$XDG_CONFIG_HOME/jirab/config.json` 或 `~/.config/jirab/config.json`

## 写操作与权限

jirab **默认只读**：读命令只需凭据即可使用；写命令默认关闭，由配置文件顶层的 `permissions` 块统一管控。

```json
{
  "baseUrl": "<jira-base-url>",
  "tokenEnv": "JIRAB_TOKEN",
  "permissions": {
    "mode": "readwrite",
    "allow": ["issue.create", "issue.comment", "worklog.add"],
    "deny": ["issue.transition"]
  }
}
```

- `mode` 取 `readonly`（默认）或 `readwrite`。在 `readonly` 下，任何写命令都会以退出码 `5` 结束，JSON 输出中 `code` 为 `"PERMISSION"`，并且**不会发出任何 HTTP 请求**。
- `allow` / `deny` 是操作 id 列表，`*` 表示通配；`deny` 始终优先。在 `mode: "readwrite"` 下，写操作默认放行（被 `deny` 命中的除外）；非空的 `allow` 会把范围收窄到列出的 id（`allow: []` 不施加额外限制）。
- 操作 id：`issue.create`、`issue.transition`、`issue.comment`、`issue.assign`、`worklog.add`。
- `401` 响应不会被重放——CLI 直接失败，不会拿凭据重试。
- `jirab doctor` 会显示当前生效的权限模式。

所有写命令**默认 dry-run**：只打印将要发送的请求体，不做任何修改。加 `--yes` 才会真正提交。

```bash
jirab create --project <KEY> --summary "示例摘要"           # 仅预览
jirab comment <KEY> --body "示例评论" --yes                 # 真正提交
```

| 写命令 | 操作 id |
|---------|-------------|
| `create` | `issue.create` |
| `transition <KEY>` | `issue.transition` |
| `comment <KEY>` | `issue.comment` |
| `assign <KEY>` | `issue.assign` |
| `worklog-add <KEY>` | `worklog.add` |

## 输出格式

`--format auto|table|json|csv|tsv`（默认 `auto`）

- `auto` — stdout 是 TTY 时输出表格，否则输出 JSON。
- `table` — 列表命令输出对齐列，单个 issue 输出带标签的详情。
- `json` — 结构化信封，含 `ok`、`command`、`baseUrl`、`data`、`warnings`、`durationMs`。
- `csv` / `tsv` — 分隔符输出，仅列表命令可用。

`--json-compact` — 以单行无缩进输出 JSON。AI agent 在流水线里消费输出时可节省 token。仅对 `--format json` 生效。

推荐 AI agent 使用 JSON 格式。

## 搜索展开

`--expand <fields>` — 给搜索接口传 Jira `expand` 参数。示例：`jirab search "key = DEMO-1" --expand changelog` 返回 issue 变更历史。

## 审计日志轮转

`audit.maxBytes`（默认 10 MB，`0` = 永不轮转）——审计日志超过该大小时，在写下一条记录前轮转为 `<path>.1`，只保留一代历史。

## 退出码

| 码 | 含义 |
|------|---------|
| 0 | 成功 |
| 1 | Jira 请求失败 |
| 2 | 用法 / 配置错误 |
| 3 | 连接错误 |
| 4 | 超时 |
| 5 | 权限被拒（写命令被权限配置拦截） |
| 130 | 中断（SIGINT） |

## 示例

```bash
jirab me
jirab search "assignee = currentUser() AND statusCategory != done ORDER BY updated DESC" --limit 10
echo "project = DEMO AND status = Open" | jirab search -
jirab issue DEMO-28645
jirab issue DEMO-28645 --comments --comments-limit 20
jirab comments DEMO-28645 --limit 20 --format csv
jirab worklog DEMO-28645 --limit 20 --format json
jirab changelog <KEY>
jirab transitions DEMO-28645
jirab filters --format json
jirab projects
jirab users <query>
jirab versions <PROJECT>
jirab attachments DEMO-28645
jirab attachment 42301 --out ./downloads/
jirab doctor --format json
```

## Playbook 与本地场景

skill 名 `jira-query-playbook`，通用说明书在 `skills/base/SKILL.md`（路由决策树、命令约定、常见坑）。它只描述通用流程；各团队自己的 Jira 地址、常用项目 key、特殊排查流程放在同目录的 `scenarios/` 里，不写进说明书。

skill 安装/更新时只替换产品文件（`SKILL.md` / `references/`），`scenarios/` 原样保留。发布包里只带空的 `INDEX.md` / `README.md` 模板，你本地写的场景不会被打包出去。

运行时场景目录：

```bash
buddy-kit scenario path jira-query   # ~/.agents/skills/jira-query-playbook/scenarios
buddy-kit scenario list jira-query
```

在 `scenarios/` 新建 `xxx.md`，并在 `INDEX.md` 登记触发条件即可，无需改 `SKILL.md`。注意：从官方 marketplace 安装的插件由工具托管，更新会整体替换目录；要让定制跨更新保留，请用 buddy-kit 管理安装。

## 开发

```bash
npm test              # 运行测试套件（107 个测试）
npm run typecheck     # tsc --noEmit
npm run build         # 编译到 dist/
npm run bundle        # esbuild 打成单文件 dist/jirab（CI 用）
```

## 许可证

ISC
