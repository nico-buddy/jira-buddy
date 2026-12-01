# jirab Troubleshooting

## 先跑 doctor

```bash
jirab doctor --format json
```

按 `data.checks[].check/status/detail` 定位：

| check | fail 时的常见原因 |
|---|---|
| config | 没有配置文件；`jirab config path` 确认。环境变量/dock 也能提供凭据，`environment only` 是正常值 |
| base URL | baseUrl 写错、不是 http/https、或来自 dock 的地址不对 |
| auth | 缺 token 或用户名/密码；`token`/`basic` 后面括号里是来源（`env`/`jirab.config.json`/`~/.zcode`/`dock`/`mixed`） |
| server | 内网/VPN 不通，或 Jira 版本接口不可达 |
| identity | 凭据错误、账号被禁用、或 REST 权限受限 |
| mode | 显示当前权限模式与 allow/deny：`readonly`（默认，不是错误）/ `readwrite`，已配置时附带 `allow:` / `deny:` 列表；写命令前必须是 `readwrite` |

## 按错误码/退出码

### `CONFIG` / `USAGE` / exit 2

- 缺 `baseUrl`：设 `JIRAB_BASE_URL`，或在配置写 `baseUrl`。
- 缺凭据：token（`JIRAB_TOKEN`）或 `JIRAB_USERNAME`+`JIRAB_PASSWORD` 二选一。
- 配置里出现 `profiles`：jirab 只支持单实例，把字段平铺到顶层。
- `--limit` 超过 100、非正整数，或对不支持的命令使用 `--limit/--start/--fields/--comments/--comments-limit/--file/--out/--force`。
- `--format csv|tsv` 只能用于列表命令（详见 command reference）；`issue`/`attachment`/`config` 是详情类命令，只支持 table/json。写命令也只支持 table/json。
- 下载目标已存在且没给 `--force`。
- 注意：exit 2 且 `--format json` 时错误 envelope 在 **stdout**；table/csv 时在 **stderr**。

### `HTTP` / exit 1

- **401**：凭据错误或过期。更新来源（dock 的 Jira 应用、`jirab.config.json` 的 `passwordEnv`、或环境变量），不要回显密码；改完再 `doctor`。**CLI 不会自动重放失败的请求**，尤其写命令不要在脚本里循环重试。
- **403**：账号能登录但无 issue/项目权限。不要循环重试；告知用户缺权限或换有权限的账号。
- **404 / `NOT_FOUND`**：issue key、附件 id 不存在，或指向了别的 Jira 实例。先用 `search` 确认 key。
- **400**：JQL 语法/字段错误。Jira 的 `errorMessages` 会带原因，例如字段名拼错、`parent` 用在不支持的 issue 类型。
- **5xx/429**：重试一次；仍失败报告原始 `reason`。

### `CONNECTION` / exit 3

- `fetch failed`、`ECONNREFUSED`、`ENOTFOUND`、`EAI_AGAIN`：内网未连通。先连 VPN/内网，再 `doctor`。
- 目标是 `<jira-base-url>`，必须在内网可达。
- 当前 CLI 不读取系统代理；需要代理时应在同网段/VPN 直连。

### `TIMEOUT` / exit 4

- 默认 30s，覆盖到响应 body 读完。
- **没有 `--timeout` flag**。临时调大：`JIRAB_REQUEST_TIMEOUT_MS=60000 jirab ...`；长期改配置 `guard.requestTimeoutMs`。
- 大附件下载超时会失败，不会留下半文件（先整块读完再写盘）。
- 反复超时先收窄 JQL 或换更小的时间范围，而不是无限调大超时。

### `PERMISSION` / exit 5（写命令被拒绝）

- 写命令（`create` / `transition` / `comment` / `assign` / `worklog-add`）在 `permissions.mode=readonly`（默认）下会被直接拒绝。**这是预期的安全行为，不是 bug**，而且**不会发任何 HTTP 请求**；不要重试或换写法绕过。
- 先 `jirab doctor --format json`，看 `data.checks` 的 `mode` 行确认当前模式与 allow/deny 列表。
- 检查配置文件顶层的 `permissions`：
  - 放开写入：`{ "mode": "readwrite", "allow": [], "deny": [] }`；
  - `allow` 非空时只允许列出的操作 id：`issue.create` / `issue.transition` / `issue.comment` / `issue.assign` / `worklog.add`；
  - `deny` 优先于 allow，支持 `*` 通配（如 `worklog.*`、`*`），命中即拒绝；
  - 模式值写错（如 `read-write`）会按配置错误 exit 2，不是 exit 5，用 `doctor` 确认是否生效。
- 权限通过也不代表会提交：写命令默认仍是 dry-run，还要 `--yes`。

## 写命令问题

### dry-run 没有生效（命令成功但 Jira 没变化）

- 写命令**默认 dry-run**：不加 `--yes` 时只返回 `data.request.body` 预览，**不发任何写请求**，返回 `dryRun:true` 和 `message: "dry-run: ..."`。
- 真正提交要加 `--yes`；提交成功返回 `dryRun:false` 和 `result`。
- 不要把 dry-run 的成功输出当成"已创建/已修改"。加 `--yes` 前应先让用户确认 `request.body`。

### 提交后报错但不确定是否生效

- 写请求可能已经到达 Jira，**不要盲目重试**（会造成重复 issue / 评论 / 工时，或重复流转）。
- 先用只读命令读回确认：`jirab issue <KEY> --format json`；必要时再看 `jirab comments <KEY>` / `jirab worklog <KEY>` / `jirab changelog <KEY>`。
- 确认确实未生效再决定是否重做；原始错误看失败 JSON 的 `reason`。
- 401 不会自动重放：更新凭据来源后重新 `doctor`，不要在脚本里循环重试写命令。

## 结果不符合预期

- **`count: 0` 但 `total > 0`**：本页没数据，用 `--start` 翻页。
- **`warnings: showing N of M`**：被 `--limit` 截断；`total` 才是总数。用 `--start` 或收窄 JQL，最大 limit 100。
- **JSON 里没有某字段**：没请求，不是字段为空。`--fields` 会**覆盖**默认列表；需要描述/附件/reporter/自定义字段时显式加上。
- **字段值是 `-`**：字段已请求但值为空（例如无 resolution/components/labels）。
- **assignee 显示 Unassigned**：只有在 `assignee` 被请求且确实为 null 时才会出现；未请求时不会输出该列/行。
- **JQL 搜不到**：`text ~` 只覆盖 summary/description/comments；中文关键词检查引号；状态用 `statusCategory` 更稳（不同项目状态名不同）。
- **`text ~` 命中上千条**：词太宽。加 `project`、`created >= -7d` 等条件，或先 `--limit 5` 判断相关性，不要直接翻几百页。
- **`issue` 的 Description 带 `!image-xxx.png!`**：Jira Server 的 wiki markup，CLI 不渲染。需要图片走 `attachments` → `attachment`。
- **评论数为 0**：Jira 不返回被删除/无权限的评论；确认 key 正确。
- **工时数为 0**：该 issue 没登记过工时，或项目关闭了时间跟踪/无 `Work On Issues` 权限。需要补登记用写命令 `worklog-add`（需 `mode=readwrite` 并在用户确认后加 `--yes`）。

## 附件问题

- **下载成功但查看报错**：用 Read 工具读 `data.savedTo`；CLI 不返回 base64。
- **`File already exists`（exit 2）**：换名字或加 `--force`。
- **`attachment is N bytes, above the ... byte limit`**：默认 50MB；调 `guard.maxAttachmentBytes` 或换文件。
- **`server returned an HTML page instead of the file`**：通常是 SSO/登录页或凭据失效。先 `doctor`，不要把这个 HTML 当附件使用。
- **`attachment ... has no content URL`**：Jira 元数据缺少 `content`；换 issue 的附件列表重新取 id。
- **7.8.1 单附件元数据没有 `id`**：正常，CLI 用请求 id 兜底；不要重复下载。
- **跨域附件 401**：CLI 只向与 `baseUrl` 同 origin 的附件地址发送凭据。若附件确实托管在别的域名，需要单独配置/代理，不要改代码绕过。

## 凭据与配置

- 发现顺序：`JIRAB_*`/`JIRA_*` > `jirab.config.json` > `~/.zcode/cli/config.json` > `%APPDATA%\dock\config.json` 的 `Jira` 应用。
- 当前稳定配置：`<user-config>`，内容为 `baseUrl` + `username` + `passwordEnv: <PASSWORD_ENV>`（密码只在环境变量里）。
- **dock 配置可能被重置**：如果 dock 里没有 `Jira` 应用（`config.json` 的 `apps[]` 找不到带 `JIRA_BASE_URL` 的条目），CLI 会跳过 dock 兜底并报缺 baseUrl。改用用户配置或显式环境变量，不要依赖 dock 作为唯一来源。
- `doctor` 报 `auth: basic (user, mixed)`：用户名和密码来自不同来源（例如用户名来自 `jirab.config.json`、密码来自 `<PASSWORD_ENV>`），不是错误。
- Windows `set VAR="value"` 会把引号带进值；CLI 会自动剥掉首尾引号。
- **不要读取/打印** dock 配置、`jirab.config.json`、`.env` 里的密码或 token；排查认证只看 `doctor`。
- dock 配置有多个带 `JIRA_BASE_URL` 的应用且没有名为 `Jira` 的条目时，CLI 会忽略 dock 兜底；此时显式设 `JIRAB_*`。

## CLI 不可用

```bash
jirab --version
# command not found:
cd /d <project-root> && npm link
# 或直接用绝对路径:
node <project-root>\dist\cli.js --version
```

源码改动后重新构建：`cd /d <project-root> && npm run build`。
