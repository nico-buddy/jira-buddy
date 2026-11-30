---
name: jira-query-playbook
description: "只读访问 Jira Server / Data Center：按 issue key 或 /browse/ URL 读需求/缺陷/子任务、JQL 搜索、评论、工时(worklog)、工作流转换、附件列表与下载。Use this skill when the user asks to read a Jira issue, 看 Jira 需求/缺陷/子任务/单子内容, 打开/读取 Jira 链接, check worklogs/工时, search Jira with JQL, 查我负责的/进行中的 issue, list comments, worklogs, transitions or attachments, or download a Jira attachment. 所有读取统一走 jirab CLI。Do NOT trigger for Confluence, generic web pages, or Jira write operations."
agent_created: true
---

# Jira Read Playbook（通用基线）

`jirab` CLI 的**路由层**：决定用哪个命令、怎么分页、附件怎么交给 vision。本 skill 不实现 API；所有 Jira 读取统一走 `jirab`。

> 这是随工具分发的通用说明书，不要在里面写自己的场景。各团队的 Jira 地址、配置方式、常用项目 key 不同，写在同目录的 `scenarios/` 里（见文末「本地场景」）。

## ⚠️ 强制前置（gate）

**任何 Jira 读取任务，先加载本 skill，再走决策树；不要直接抓网页 HTML。**

- 先确认 CLI 可用：`jirab --version`。插件方式安装时 `jirab` 随包分发在插件的 `bin/`，插件启用后自动进 PATH，无需 npm link。若命令丢失，说明插件未启用或 PATH 未刷新；从源码安装时才需要 `npm run build && npm link`。
- 首次使用或环境可疑：`jirab doctor --format json`，确认 `data.healthy=true`，并看 `auth` 的来源。
- 凭据发现顺序：环境变量 > 本地配置文件 > 兜底配置。**不要读取或回显任何密码/token**；排查只跑 `doctor`。
- Jira Server / Data Center 与 Cloud 的 API 细节不同（如旧版单附件元数据不返回 `id`），CLI 已兼容，按实际版本处理。

## jirab 调用约定

| 用途 | 命令 |
|---|---|
| 读一个 issue | `jirab issue <KEY> --format json`；要评论加 `--comments` |
| 只取部分字段 | `jirab issue <KEY> --fields summary,description,attachment --format json` |
| JQL 搜索 | `jirab search '<JQL>' --limit 20 --format json` |
| 从文件/管道读 JQL | `jirab search --file q.jql` / `echo '<JQL>' \| jirab search -` |
| 分页 | `jirab search '<JQL>' --start 20 --limit 20` |
| 列评论 | `jirab comments <KEY> --limit 50 --format json` |
| 列工时 | `jirab worklog <KEY> --limit 50 --format json` |
| 列可用流转 | `jirab transitions <KEY> --format json` |
| 列附件 | `jirab attachments <KEY> --format json` |
| 下载附件 | `jirab attachment <attachmentId> --out ./downloads/ [--force]` |
| 当前账号 | `jirab me --format json` |
| 环境检查 | `jirab doctor --format json` |
| 配置文件位置 | `jirab config path` |

通用 flag：`--format auto|table|json|csv|tsv`（管道默认 JSON，TTY 默认 table）、`--fields a,b`（仅 search/issue）、`--limit <n>`（search/comments/worklog，最大 100）、`--start <n>`（search/comments/worklog）、`--comments`/`--comments-limit <n>`（仅 issue）、`--config <path>`、`--audit-log <path>`（config 不接受）。

**没有 `--timeout` flag**：超时用环境变量或配置 `guard.requestTimeoutMs`。

## 决策树

```
用户给的是什么?
├── Jira URL（.../browse/<KEY>）→ 取 /browse/ 后的 key → 按下面的 issue key 处理
├── issue key（<PROJ>-<N>）
│   ├── 只要内容/状态         → issue（默认含 summary/description/status/assignee/...）
│   ├── 要评论                → issue --comments，或 comments
│   ├── 要工时                → worklog（只读，不能登记工时）
│   ├── 要附件                → attachments → 需要文件时 attachment
│   └── 问"能流转到哪"        → transitions（只列 id/name/to，不执行）
├── "我的待办/我负责的/进行中" → search 'assignee = currentUser() AND statusCategory != done ORDER BY updated DESC'
├── 关键词 / 标题             → search 'text ~ "关键词" ORDER BY updated DESC'
├── 明确 JQL                  → search '<JQL>'
├── 明确 project/版本/时间     → search 'project = <PROJ> AND ...'
├── attachmentId              → attachment（id 从 attachments 的 data.attachments[].id 取）
└── 不知道 key                → search → 取 data.issues[0].key → issue
```

## 输出约定

- 成功 JSON：`{ ok:true, command, baseUrl, data, warnings?, durationMs }`，数据在 `data`。
- 失败 JSON：`{ ok:false, command, code, reason, durationMs }`。
- 错误码：`USAGE`/`CONFIG`（2）、`HTTP`/`NOT_FOUND`（1）、`CONNECTION`（3）、`TIMEOUT`（4）、`UNKNOWN`（1）。
- 退出码：`0` 成功、`1` Jira/HTTP、`2` 用法/配置、`3` 连接、`4` 超时、`130` 中断。
- 列表有下一页时 `warnings` 提示；**不要把 `count` 当总数**，`total` 才是命中总数（search/comments）。
- `warnings` 同时写 stderr 并出现在 JSON 中，属正常。
- 错误输出位置：`--format json` 时错误 envelope 走 **stdout**；table/csv 时走 **stderr**。以退出码为准。

## Common Pitfalls

1. **`--fields` 同时决定 JSON 内容与表格列** — 只请求 `summary,status` 就不会有 assignee/updated 列。需要描述、附件、reporter、created 时必须显式加进 `--fields`。
2. **只读** — 没有 create/update/comment/transition 写命令。用户要改状态、评论或记工时，说明 CLI 不支持，不要用别的方式绕。
3. **`--limit` 上限 100** — 出现 `warnings: showing N of M` 说明被截断；用 `--start` 翻页或收窄 JQL。`attachments`/`transitions` 不接受 `--limit`。
4. **控制 JSON 体积** — `search` 默认返回 20 条完整对象；只需要标题/状态时用 `--fields summary,status` + `--limit 5`。
5. **JQL 不是 SQL** — 用户是"我"时用 `currentUser()`；未完成用 `statusCategory != done`；文本用 `text ~ "..."`。
6. **`text ~` 很宽** — 单个中文词可能命中几千条；先 `--limit 5` 看相关性，再加 `project`、`created >= -7d` 收窄。
7. **描述是 wiki markup** — Server 返回字符串，可能含 `!image-xxx.png!`、`{code}`；CLI 原样输出，不渲染。
8. **附件只落盘** — `attachment` 返回 `data.savedTo`；看图片用 Read 工具读该路径。`--out` 是目录或带尾部 `/` 时存入目录，否则视为文件名。
9. **附件 id 与 issue key 不同** — 附件 id 是数字串，来自 `attachments` 输出。
10. **旧版单附件元数据可能没有 `id`** — 正常现象，CLI 用请求 id 兜底。
11. **内网 HTTP** — 传输可能是明文，不要把内容发到外部网络。
12. **不要读配置里的密钥** — 认证来源看 `doctor` 的 `data.auth`；不要打印密码。

## Examples

```bash
jirab doctor --format json
jirab issue <KEY> --format json
jirab issue <KEY> --comments --comments-limit 20 --format json
jirab search 'assignee = currentUser() AND statusCategory != done ORDER BY updated DESC' --limit 10 --format json
jirab search 'project = <PROJ> AND text ~ "关键词"' --limit 5 --format json
jirab search 'parent = <KEY>' --format json
jirab comments <KEY> --limit 50 --format json
jirab worklog <KEY> --limit 20 --format json
jirab transitions <KEY> --format json
jirab attachments <KEY> --format json
jirab attachment <attachmentId> --out ./downloads/
jirab me
```

## Related

- 完整命令参数与 JQL 速查见同目录 `references/`。
- Confluence 内容走对应的 confluence playbook；实时 DB 查询走 db-query playbook。

## 本地场景（可选）

本 skill 的 `scenarios/` 目录用于存放使用者自己的场景，安装和更新都不会覆盖它。

处理请求前：

1. 若 `scenarios/INDEX.md` 存在，读取它并按「触发条件」匹配当前问题；
2. 读取匹配到的场景文件，按其中的约定执行；
3. 目录不存在、索引为空或无匹配时，忽略本节，按上面的通用流程处理。

场景文件与通用说明不一致时，以场景文件为准——它更贴近使用者的实际环境。

维护场景目录（不需要任何额外工具）：

在本 skill 所在目录新建 `scenarios/`，写 `INDEX.md` 登记触发条件与场景文件，再写对应场景文件即可。目录不存在时忽略本节。

注意：从官方 marketplace 安装的插件，其目录由工具托管，插件更新会整体替换。若需要定制内容跨更新保留，请将整个 skill 目录复制到你自己的位置，用 buddy-kit 管理（场景目录在 build/update 时原样保留）。
