# jirab — Jira CLI for humans and AI agents (read by default, writes gated)

A small, dependency-light command-line client for Jira Server / Data Center.
Read commands are enabled by default; write commands are opt-in and guarded by
a permissions gate. Built to be called by humans in a terminal and by AI agents
in a pipeline.

## Install

```bash
npm install -g .
```

Requires Node.js >= 20.12 (uses native `fetch` and `node:util.parseArgs`).

## Commands

| Command | Description |
|---------|-------------|
| `search <jql\|->` | Run a JQL search (pass JQL, `-` for stdin, or `--file`) |
| `issue <KEY>` | Show one issue (alias: `get`) |
| `comments <KEY>` | List comments on an issue |
| `worklog <KEY>` | List worklogs (time tracking) on an issue |
| `changelog <KEY>` | Show the change history (changelog) of an issue |
| `transitions <KEY>` | List available workflow transitions |
| `attachments <KEY>` | List attachments on an issue |
| `attachment <ID>` | Download one attachment by id |
| `me` | Show the Jira account in use |
| `filters` | List saved filters |
| `projects` | List projects |
| `users <query>` | Search users by query |
| `versions <PROJECT>` | List versions of a project |
| `doctor` | Check config, connectivity, authentication and permission mode |
| `config path` | Print the config file in use |
| `completion <shell>` | Print shell completion script (bash, zsh, fish) |
| `create --project <KEY> --summary <text> [--issue-type <name>] [--description ...] [--priority ...] [--assignee ...] [--labels a,b]` | Create an issue (write; dry-run by default) |
| `transition <KEY> --to <id> [--body <comment>]` | Transition an issue (write; dry-run by default) |
| `comment <KEY> --body <text>` | Add a comment (write; dry-run by default) |
| `assign <KEY> --to <user\|none>` | Assign an issue (write; dry-run by default) |
| `worklog-add <KEY> --time <2h> [--body <comment>] [--started <iso>]` | Add a worklog entry (write; dry-run by default) |

## Configuration

jirab resolves credentials from **four sources**, in priority order:

1. **Environment variables** — `JIRAB_BASE_URL`, `JIRAB_TOKEN` (or `JIRAB_USERNAME` + `JIRAB_PASSWORD`).
   Legacy `JIRA_*` variables are accepted as fallback.
2. **Local config file** — `./jirab.config.json` in the current directory.
3. **`~/.zcode/cli/config.json`** — reads `mcp.servers.jira.env` as a fallback.
4. **`%APPDATA%\dock\config.json`** — reads the MCP app named "Jira" as a last resort.

`.env` in the current directory is loaded automatically.

### Config file format

See `jirab.config.example.json`. The file is a flat JSON object:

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

`tokenEnv` / `usernameEnv` / `passwordEnv` reference environment variable names
rather than embedding secrets in the file.

### No profiles support

jirab deliberately does **not** support a `profiles` key in the config file.
If you need multiple environments, use `--config <path>` or set `JIRAB_CONFIG`
to point at a different config file per environment.

### Config discovery order

```
--config <path>  >  $JIRAB_CONFIG  >  ./jirab.config.json  >  user config
```

User config location:
- **Windows**: `%APPDATA%\jirab\config.json`
- **Linux/macOS**: `$XDG_CONFIG_HOME/jirab/config.json` or `~/.config/jirab/config.json`

## Write operations and permissions

jirab is **read by default**: read commands work with credentials alone, while
write commands are gated by the top-level `permissions` block in the config file.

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

- `mode` is `readonly` (the default) or `readwrite`. With `readonly`, every write
  command exits with code `5` and `code: "PERMISSION"` in JSON output, and sends
  **zero HTTP requests**.
- `allow` and `deny` are lists of operation ids; `*` is a wildcard and `deny`
  always wins. With `mode: "readwrite"`, writes are permitted unless denied; a
  non-empty `allow` narrows this to just the listed ids (`allow: []` adds no
  restriction).
- Operation ids: `issue.create`, `issue.transition`, `issue.comment`,
  `issue.assign`, `worklog.add`.
- A `401` response is never replayed — the CLI fails fast instead of retrying
  with credentials.
- `jirab doctor` reports the effective permission mode.

All write commands are **dry-run by default**: they print the request body that
would be sent and change nothing. Add `--yes` to actually submit.

```bash
jirab create --project <KEY> --summary "Example summary"           # preview only
jirab comment <KEY> --body "Example comment" --yes                 # submit
```

| Write command | Operation id |
|---------------|--------------|
| `create` | `issue.create` |
| `transition <KEY>` | `issue.transition` |
| `comment <KEY>` | `issue.comment` |
| `assign <KEY>` | `issue.assign` |
| `worklog-add <KEY>` | `worklog.add` |

## Output formats

`--format auto|table|json|csv|tsv` (default: `auto`)

- `auto` — table when stdout is a TTY, JSON otherwise.
- `table` — aligned columns for list commands, labeled detail for single issues.
- `json` — structured envelope with `ok`, `command`, `baseUrl`, `data`, `warnings`, `durationMs`.
- `csv` / `tsv` — delimited output, only valid for list commands.

`--json-compact` — emit JSON as a single line with no indentation. Saves tokens
when the output is consumed by AI agents in a pipeline. Only affects `--format json`.

JSON is the recommended format for AI agent consumption.

## Search expansion

`--expand <fields>` — pass Jira `expand` parameters to the search endpoint.
Example: `jirab search "key = DEMO-1" --expand changelog` returns issue change history.

## Audit log rotation

`audit.maxBytes` (default: 10 MB, `0` = never rotate) — when the audit log
exceeds this size, it is rotated to `<path>.1` before the next record is written,
keeping a single generation of history.

## Exit codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | Jira request failed |
| 2 | Usage / config error |
| 3 | Connection error |
| 4 | Timeout |
| 5 | Permission denied (write command blocked by permissions) |
| 130 | Interrupted (SIGINT) |

## Examples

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

## Development

```bash
npm test              # run the test suite (107 tests)
npm run typecheck     # tsc --noEmit
npm run build         # compile to dist/
```

## License

ISC
