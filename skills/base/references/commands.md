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
  "audit": { "enabled": false, "path": "" }
}
```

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

- 列某个 issue 的工时记录（只读，**不能登记/删除工时**）。
- 默认 50，最大 100；`--start` 翻页。
- `data`：`{ issueKey, startAt, maxResults, total, count, worklogs }`。
- `worklogs[]` 关键字段：`id / author / started / timeSpent / timeSpentSeconds / created / updated / comment`。
- 表格列：`ID / AUTHOR / STARTED / TIME / CREATED / COMMENT`；`TIME` 是 Jira 的 `timeSpent`（如 `1h 30m`）。
- 想按人/日期找有工时的 issue，用 JQL：`worklogAuthor = currentUser() AND worklogDate >= -30d ORDER BY updated DESC`，再对结果调 `worklog`。

### `jirab transitions <KEY>`

- 只列可用流转，**不执行**。
- `data`：`{ issueKey, count, transitions }`；表格列 `ID / NAME / TO`。
- 用户要改状态时：给出 `ID/NAME`，说明 CLI 只读，需在 Jira 页面操作或走另行确认的写通道。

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

- 检查：config 路径、base URL、auth 类型与来源、server 版本、当前身份、只读模式。
- `data`：`{ baseUrl, configPath, auth, healthy, checks }`。
- 失败时 exit 1，`healthy=false`；`server` 或 `identity` 失败的 `detail` 里是原始错误。

### `jirab config path`

- 打印实际生效的配置文件路径；没有配置文件时 exit 2。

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
| 130 | 中断 |

`--format`：`auto|table|json|csv|tsv`；`auto` 在 TTY 下为 table，管道为 json。`csv/tsv` 仅支持 `search/comments/worklog/transitions/attachments/doctor`。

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
- 没有"列项目"命令；不知道 project key 时先用 `text ~` 搜一条已知 issue，从 `data.issues[].key` 的前缀得到 project key。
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
```
