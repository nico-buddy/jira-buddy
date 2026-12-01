# jirab Command Reference

## 配置与凭据

- 配置文件（单实例，**没有 profiles**）：`./jirab.config.json` 或 `<user-config>`（Linux/macOS：`~/.config/jirab/config.json`）。
- 当前机器使用 `<user-config>`：`baseUrl` + `username` + `passwordEnv: <PASSWORD_ENV>`（密码不落盘）。
- 发现顺序：`--config` > `$JIRAB_CONFIG` > `./jirab.config.json` > 用户配置。
- 凭据发现顺序：`JIRAB_*` / `JIRA_*` 环境变量 > 配置文件 > `~/.zcode/cli/config.json` 的 `mcp.servers.jira.env` > `%APPDATA%\dock\config.json` 中名为 `Jira` 的应用条目。
- 认证二选一：`JIRAB_TOKEN`（Bearer）或 `JIRAB_USERNAME` + `JIRAB_PASSWORD`（Basic）。同时存在时 token 优先。
- 配置文件里可用 `tokenEnv` / `usernameEnv` / `passwordEnv` 指向环境变量，避免明文。
- `jirab doctor` 的 `data.auth` 会标注来源：`env` / `jirab.config.json` / `~/.zcode` / `dock` / `mixed`。
- 配置含 `profiles` 会直接报错：jirab 只支持单实例。

配置样例：

```json
{
  "baseUrl": "<jira-base-url>",
  "usernameEnv": "JIRAB_USERNAME",
  "passwordEnv": "JIRAB_PASSWORD",
  "defaultFields": ["summary", "status", "issuetype", "priority", "assignee", "updated"],
  "guard": {
    "defaultLimit": 20,
    "maxLimit": 100,
    "defaultCommentLimit": 50,
    "maxCommentLimit": 100,
    "defaultWorklogLimit": 50,
    "maxWorklogLimit": 100,
    "maxAttachmentBytes": 52428800,
    "requestTimeoutMs": 30000
  },
  "output": { "format": "auto", "maxColWidth": 60 },
  "audit": { "enabled": false, "path": "" },
  "permissions": { "mode": "readonly", "allow": [], "deny": [] }
}
```

## 权限配置（写操作闸门）

读命令始终开放；写命令受顶层 `permissions` 配置约束。**默认 `readonly`，写命令直接拒绝。**

配置样例（占位符，模式按需改）：

```json
{
  "baseUrl": "<jira-base-url>",
  "permissions": {
    "mode": "readonly",
    "allow": ["issue.create", "issue.comment"],
    "deny": ["issue.transition", "worklog.*"]
  }
}
```

- `mode`（`readonly` | `readwrite`，默认 `readonly`）：只有 `readwrite` 才允许写；`readonly` 下所有写命令在发任何 HTTP 请求之前就被拒绝。
- `allow`：非空时**只允许**列出的操作 id（白名单）；为空表示不按 allow 限制。
- `deny`：**优先于 allow**，命中即拒绝；支持 `*` 通配符（如 `worklog.*`、`*`）。
- 模式串支持 `*`/`.`/`:`/`-` 等字符，`*` 匹配任意字符；匹配大小写不敏感。
- 没有 `permissions` 块时按默认（`readonly`、allow/deny 空）处理；配置格式错误会按配置错误（exit 2）报出。
- `jirab doctor` 的 `data.checks` 中 `mode` 行会显示当前 `mode`，以及 `allow:` / `deny:` 列表；未配置时显示 `readonly (default; ...)`。

写操作 id（稳定标识，用于 allow/deny）：

| 操作 id | 对应写命令 |
|---|---|
| `issue.create` | `create` |
| `issue.transition` | `transition` |
| `issue.comment` | `comment` |
| `issue.assign` | `assign` |
| `worklog.add` | `worklog-add` |

读命令也有内部 id（如 `search.run`、`issue.read`、`worklog.read`、`issue.changelog.read` 等），但**不受闸门限制**，无需写入 allow/deny。

**权限被拒**：失败 JSON 的 `code` 为 `PERMISSION`，**exit code 为 5**，不发任何 HTTP 请求。这是预期的安全行为，不是 bug。

## Issue 标识

| 形式 | 示例 |
|---|---|
| 标准 key | `<KEY>` |
| 子任务 key | `<KEY>`（`issue` 读取方式相同） |
| URL | 不支持直接传 URL；从 URL 里取最后一段 key |

Jira 7.8.1 的附件 id 是纯数字（如 `<attachmentId>`），与 issue key 无关。

## 命令

### `jirab issue <KEY> [--fields a,b] [--comments] [--comments-limit N]`

默认字段：`summary, description, status, issuetype, priority, assignee, reporter, created, updated, labels, components, fixVersions, resolution, attachment, parent`。

- `--fields` 覆盖默认列表；未请求的字段既不出现在 JSON，也不出现在表格。
- `--comments` 附带评论（默认 50，最大 100）。
- `data`：`{ issue, comments? }`（`issue` 为 Jira 原始对象）。
- table 模式只输出已请求的字段（未请求的字段整行省略）；已请求但为空的值显示 `-`；`Resolution` 为空显示 `Unresolved`。
- 别名：`jirab get <KEY>`。

### `jirab search <JQL|-> [--fields a,b] [--limit N] [--start N] [--file path]`

- `-` 从 stdin 读 JQL；`--file` 从文件读；两者与位置参数互斥。
- 默认字段取配置 `defaultFields`（默认 `summary,status,issuetype,priority,assignee,updated`）。
- `--limit` 默认 20，最大 100；`--start` 为非负整数。
- `data`：`{ jql, fields, startAt, maxResults, total, count, issues }`。
- `total` 是命中总数，`count` 是本页条数；还有下一页时 `warnings` 提示 `--start` 值。
- 表格列随 `--fields` 变化：`KEY` 恒有，其余按请求字段映射（issuetype→TYPE、status→STATUS、priority→PRIORITY、assignee→ASSIGNEE、updated→UPDATED、summary→SUMMARY）。
- 自定义字段（`customfield_*`）只出现在 JSON 的 `issues[].fields` 里，没有表格列；需要时用 `--format json`。
- JQL 走 `POST /rest/api/2/search`，但语义只读。

### `jirab comments <KEY> [--limit N] [--start N]`

- 默认 50，最大 100；`--start` 翻页。
- `data`：`{ issueKey, startAt, maxResults, total, count, comments }`。
- 表格列：`AUTHOR / CREATED / UPDATED / BODY`；BODY 是 wiki markup 原文（换行在表格里显示为 `\n`）。
- 评论正文里的附件引用不会单独返回；Jira 没有按评论列附件的接口，用 `attachments <KEY>` 看整个 issue 的附件列表。

### `jirab worklog <KEY> [--limit N] [--start N]`

- 列某个 issue 的工时记录（只读明细；登记工时用写命令 `worklog-add`，仍需权限闸门与 `--yes`）。
- 默认 50，最大 100；`--start` 翻页。
- `data`：`{ issueKey, startAt, maxResults, total, count, worklogs }`。
- `worklogs[]` 关键字段：`id / author / started / timeSpent / timeSpentSeconds / created / updated / comment`。
- 表格列：`ID / AUTHOR / STARTED / TIME / CREATED / COMMENT`；`TIME` 是 Jira 的 `timeSpent`（如 `1h 30m`）。
- 想按人/日期找有工时的 issue，用 JQL：`worklogAuthor = currentUser() AND worklogDate >= -30d ORDER BY updated DESC`，再对结果调 `worklog`。

### `jirab changelog <KEY> [--limit N] [--start N]`

- 列某个 issue 的变更历史（只读）。
- `--limit` 默认取 `guard.defaultLimit`（默认 20），最大 100；`--start` 为非负整数，默认 0。
- `data`：`{ issueKey, startAt, maxResults, total, count, histories }`。
- `histories[]` 是 Jira 原始 change history 对象（`created` / `author` / `items[]` 等）。
- 表格列：`CREATED / AUTHOR / CHANGES`；`CHANGES` 由 `items[]` 拼成 `field: old → new`，多条用 `; ` 分隔。
- 还有下一页时 `warnings` 提示 `showing N of M history entries; use --start ...`；`total` 是总条数，`count` 是本页条数。

### `jirab filters`

- 列当前账号收藏的保存 JQL 过滤（只读，无参数）。
- `data`：`{ count, filters }`；`filters[]` 为 Jira 原始 filter 对象（`id` / `name` / `owner` / `jql` 等）。
- 表格列：`ID / NAME / OWNER / JQL`；`JQL` 可直接复制给 `jirab search '<JQL>'`。

### `jirab projects`

- 列当前账号可见的项目（只读，无参数）。
- `data`：`{ count, projects }`；`projects[]` 为 Jira 原始 project 对象（`key` / `name` / `projectTypeKey` / `lead` 等）。
- 表格列：`KEY / NAME / TYPE / LEAD`。不知道 project key 时可用本命令查。

### `jirab users <query> [--limit N]`

- 按用户名或姓名搜用户（只读）。`<query>` 为必填位置参数。
- `--limit` 默认取 `guard.defaultLimit`（默认 20），最大 100。
- `data`：`{ query, count, users }`；`users[]` 为 Jira 原始 user 对象（`name` / `key` / `displayName` / `emailAddress` / `active` 等）。
- 表格列：`NAME / DISPLAY / EMAIL / ACTIVE`；`NAME` 取 `name`（缺失时用 `key`）。
- 可用于给 `create --assignee`、`assign --to` 查准确的用户名。

### `jirab versions <PROJECT>`

- 列某个项目的版本（只读）。`<PROJECT>` 为 project key。
- `data`：`{ projectKey, count, versions }`；`versions[]` 为 Jira 原始 version 对象（`name` / `released` / `archived` / `releaseDate` 等）。
- 表格列：`NAME / RELEASED / ARCHIVED / DATE`。

### `jirab transitions <KEY>`

- 只列可用流转，**不执行**。
- `data`：`{ issueKey, count, transitions }`；表格列 `ID / NAME / TO`。
- 用户要改状态时：给出 `ID/NAME`；可用写命令 `transition <KEY> --to <id>`，但需先满足权限闸门（`mode=readwrite`）并在用户确认请求体后加 `--yes` 提交。

### `jirab attachments <KEY>`

- `data`：`{ issueKey, summary, status, count, attachments }`。
- 表格列：`ID / FILENAME / MIME / SIZE / CREATED / AUTHOR`。
- `attachments[].id` 即 `attachment` 命令要的参数。
- 无附件时 `warnings` 提示。

### `jirab attachment <ID> [-o|--out <path>] [--force]`

- 先 `GET /rest/api/2/attachment/{id}` 取元数据，再下载 `content`。
- `--out`：已存在目录或以 `/`、`\` 结尾 → 存入该目录并保留原文件名；否则视为目标文件路径。默认写到当前目录下的原文件名。
- 目标文件已存在且无 `--force`：exit 2。
- 默认上限 50MB（`guard.maxAttachmentBytes`）；超限 exit 1。
- 只向与 `baseUrl` 同 origin 的 `content` URL 发送凭据。
- 若服务端返回 HTML（登录页/SSO 跳转）而非文件：exit 1，不写盘。
- `data`：`{ attachment, savedTo, bytes, mimeType }`；table 模式输出 `Attachment/Filename/MIME type/Size/Created/Author/Saved to`。
- 文件名会清洗 Windows 非法字符；`attachment.id` 缺失时用请求 id 兜底（Jira 7.x 正常现象）。

### `jirab me`

- `data`：`{ user }`，table 输出 `Name/Display name/Email/Active/Time zone`。

### `jirab doctor`

- 检查：config 路径、base URL、auth 类型与来源、server 版本、当前身份、权限模式（`mode` / `allow` / `deny`）。
- `data`：`{ baseUrl, configPath, auth, healthy, checks }`；`checks[].check` 含 `config` / `base URL` / `auth` / `server` / `identity` / `mode`。
- `mode` 行的 `detail`：已配置时显示 `readonly`/`readwrite`，并附带非空 `allow:` / `deny:` 列表；未配置时显示 `readonly (default; no permissions block configured)`。
- 失败时 exit 1，`healthy=false`；`server` 或 `identity` 失败的 `detail` 里是原始错误。写操作前务必先确认 `mode` 为 `readwrite`。

### `jirab config path`

- 打印实际生效的配置文件路径；没有配置文件时 exit 2。

## 写命令（默认 dry-run，需 `permissions.mode=readwrite`）

通用语义（适用于下面全部 5 个写命令）：

- **权限闸门**：先检查 `permissions`；`readonly`（默认）或操作被 `deny`/未被 `allow` 允许时，报 `PERMISSION`、exit 5，**不发任何 HTTP 请求**。
- **默认 dry-run**：不加 `--yes` 时只构造请求体并返回，**不发送任何写请求**，exit 0。
- **`--yes` 才提交**：加 `--yes` 后真正发送；提交成功返回 `result`。
- **通用返回 `data`**：`{ command, target, operation, dryRun, request: { method, path, body }, result?, message? }`。
  - `dryRun:true` 时无 `result`，带 `message: "dry-run: nothing was sent. Re-run with --yes to submit."`；
  - `dryRun:false` 时带 `result`；`warnings` 会提示 `write operation submitted; do not retry blindly on error`。
- **401 不自动重放**；提交后报错不要盲目重试（可能已生效），先用只读命令读回确认。
- 下表 `path` 中的 `<KEY>` / `<PROJECT>` / `<user>` / `<transition-id>` 均为占位符。

### `jirab create --project <KEY> --summary <text> [flags]`

- 操作 id：`issue.create`；`POST /rest/api/2/issue`；`target` 为 project key。
- 必填：`--project <KEY>`、`--summary <text>`。
- 可选：
  - `--issue-type <name>`：问题类型名，默认 `Task`；
  - `--description <text>`：描述；
  - `--priority <name>`：优先级名；
  - `--assignee <user>`：分配人（用户名）；`none` 表示不指定，字段省略；
  - `--labels <a,b>`：标签，逗号分隔、去空格后作为数组。
- `request.body`：`{ "fields": { "project": { "key": "<KEY>" }, "issuetype": { "name": "Task" }, "summary": "<text>", ... } }`；可选字段仅在提供时出现。
- 提交成功后 `result` 为 Jira 返回的创建结果（含新 issue 的 `key`/`id`）

### `jirab transition <KEY> --to <transition-id> [--body <comment>] [--yes]`

- 操作 id：`issue.transition`；`POST /rest/api/2/issue/<KEY>/transitions`；`target` 为 issue key。
- 必填：`--to <transition-id>`（流转 id，先用 `jirab transitions <KEY>` 查 id/name/to）。
- 可选：`--body <comment>`：随流转附带的评论。
- `request.body`：`{ "transition": { "id": "<transition-id>" }, "comment": { "body": "<comment>" } }`（未提供 `--body` 时不含 `comment`）。
- 提交成功后 `result`：`{ issueKey, transitionId, submitted: true }`。

### `jirab comment <KEY> --body <text> [--yes]`

- 操作 id：`issue.comment`；`POST /rest/api/2/issue/<KEY>/comment`；`target` 为 issue key。
- 必填：`--body <text>`（评论正文）。
- `request.body`：`{ "body": "<text>" }`。

### `jirab assign <KEY> --to <user|none> [--yes]`

- 操作 id：`issue.assign`；`PUT /rest/api/2/issue/<KEY>/assignee`；`target` 为 issue key。
- 必填：`--to <user|none>`；`none`（大小写不敏感）表示取消分配。
- `request.body`：`{ "name": "<user>" }`；`--to none` 时为 `null`。
- 提交成功后 `result`：`{ issueKey, assignee, submitted: true }`（取消分配时 `assignee` 为 `null`）。

### `jirab worklog-add <KEY> --time <2h> [--body <comment>] [--started <iso>] [--yes]`

- 操作 id：`worklog.add`；`POST /rest/api/2/issue/<KEY>/worklog`；`target` 为 issue key。
- 必填：`--time <2h>`（Jira 时长格式，如 `2h`、`1h 30m`）。
- 可选：`--body <comment>`（工时说明）、`--started <iso>`（开始时间，ISO 格式）。
- `request.body`：`{ "timeSpent": "<2h>", "comment": "<comment>", "started": "<iso>" }`（可选字段仅在提供时出现）。

## 输出与退出码

成功：

```json
{
  "ok": true,
  "command": "issue",
  "baseUrl": "<jira-base-url>",
  "data": { "issue": { "key": "<KEY>", "fields": { "...": "..." } } },
  "durationMs": 120
}
```

失败：

```json
{ "ok": false, "command": "issue", "code": "NOT_FOUND", "reason": "Jira request failed (404 Not Found) ...", "durationMs": 40 }
```

| 退出码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | Jira/HTTP 错误（401/403/404/5xx）、下载失败 |
| 2 | 用法/配置错误（含文件已存在且无 `--force`） |
| 3 | 网络连接失败 |
| 4 | 超时 |
| 5 | 权限被拒（`PERMISSION`，写命令未满足 permissions 闸门；不发 HTTP 请求） |
| 130 | 中断 |

`--format`：`auto|table|json|csv|tsv`；`auto` 在 TTY 下为 table，管道为 json。`csv/tsv` 仅支持列表命令：`search/comments/worklog/changelog/transitions/attachments/filters/projects/users/versions/me/doctor`；写命令只支持 table/json。

## JQL 速查

```text
assignee = currentUser() AND statusCategory != done ORDER BY updated DESC
project = CRMW AND status != Done
project = CRMW AND text ~ "生产加工单"
parent = <KEY>
issuetype = 子任务 AND assignee = currentUser()
status = "需求已评审"
statusCategory = done
resolution = Unresolved
created >= -7d
updated >= startOfDay(-1d)
worklogAuthor = currentUser() AND worklogDate >= -30d
key in (<KEY>, <KEY>)
reporter = currentUser() AND created >= -30d
```

- `text ~` 搜 summary/description/comments；中文关键词建议加引号。
- 不知道 project key 时用 `jirab projects` 列可见项目；也可先用 `text ~` 搜一条已知 issue，从 `data.issues[].key` 的前缀得到 project key。
- 状态等中文值建议加引号；排序用 `ORDER BY updated DESC`。
- 不要写 SQL 的 `LIMIT`；用 `--limit`。

## 常用组合

```bash
# 我的未完成事项
jirab search 'assignee = currentUser() AND statusCategory != done ORDER BY updated DESC' --limit 20 --format json

# 关键词 → 读第一个结果
jirab search 'text ~ "生产加工单"' --limit 5 --format json
jirab issue <data.issues[0].key> --format json

# 读需求全文 + 评论
jirab issue <KEY> --comments --comments-limit 100 --format json

# 子任务
jirab search 'parent = <KEY>' --format json

# 工时：先找有工时的 issue，再看明细
jirab search 'worklogAuthor = currentUser() AND worklogDate >= -30d ORDER BY updated DESC' --limit 10 --format json
jirab worklog <KEY> --format json

# 附件 → 下载 → 看图
jirab attachments <KEY> --format json
jirab attachment <attachmentId> --out ./downloads/
# 然后用 Read 工具读取 data.savedTo

# 分页
jirab search '<JQL>' --limit 20 --start 20 --format json

# 写操作：先验权限 → dry-run 预览 → 用户确认 → --yes 提交
jirab doctor --format json                                  # 确认 mode=readwrite
jirab create --project <KEY> --summary "<summary>"          # dry-run，看 data.request.body
jirab create --project <KEY> --summary "<summary>" --yes    # 用户确认请求体后提交
jirab issue <KEY> --format json                             # 提交后读回核对
```
