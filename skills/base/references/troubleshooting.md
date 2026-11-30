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
| mode | 固定为 `read-only`，不是错误 |

## 按错误码/退出码

### `CONFIG` / `USAGE` / exit 2

- 缺 `baseUrl`：设 `JIRAB_BASE_URL`，或在配置写 `baseUrl`。
- 缺凭据：token（`JIRAB_TOKEN`）或 `JIRAB_USERNAME`+`JIRAB_PASSWORD` 二选一。
- 配置里出现 `profiles`：jirab 只支持单实例，把字段平铺到顶层。
- `--limit` 超过 100、非正整数，或对不支持的命令使用 `--limit/--start/--fields/--comments/--comments-limit/--file/--out/--force`。
- `--format csv|tsv` 用于 `issue/me/attachment/config`：这些是详情类命令，只支持 table/json。
- 下载目标已存在且没给 `--force`。
- 注意：exit 2 且 `--format json` 时错误 envelope 在 **stdout**；table/csv 时在 **stderr**。

### `HTTP` / exit 1

- **401**：凭据错误或过期。更新来源（dock 的 Jira 应用、`jirab.config.json` 的 `passwordEnv`、或环境变量），不要回显密码；改完再 `doctor`。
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
- **工时数为 0**：该 issue 没登记过工时，或项目关闭了时间跟踪/无 `Work On Issues` 权限。CLI 只读，不能补登记。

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
cd /d D:\workspace\tools\jiraBuddy && npm link
# 或直接用绝对路径:
node D:\workspace\tools\jiraBuddy\dist\cli.js --version
```

源码改动后重新构建：`cd /d D:\workspace\tools\jiraBuddy && npm run build`。
