# BCTRL CLI

```bash
npm install -g @bctrl/cli
bctrl auth login
```

The CLI covers the public API: browsers, sandboxes, tasks, agents, tool calls,
files, tools, secrets, subaccounts and organization resources. Its commands are
generated from the Go API contract (`backend/api/openapi.yaml`): a command is its
operation ID with spaces (`browsers create`, `toolCalls respond`). Inspect any
command with `--help`.

```bash
bctrl browsers create --body '{"name":"checkout","recording":true}' --wait 30
bctrl browsers get br_...
bctrl browsers computer br_... --body '{"actions":[{"type":"click","x":100,"y":200}]}'
bctrl browsers stop br_... --expected-session-id ses_...
```

Run an Agent in a Task and inspect the result:

```bash
bctrl tasks create --body '{"agentId":"agt_...","input":"Complete checkout"}'
bctrl tasks get task_... --wait 55
```

Upload files, read bytes, and stream events:

```bash
bctrl files create --file ./input.csv
bctrl browsers fs read br_... --path /downloads/result.csv --out ./result.csv
bctrl events stream --session-id ses_... --timeout-ms 60000 --max-events 100
```

JSON inputs accept inline JSON, `@file.json`, or `-` for stdin through `--body`,
`--query`, `--headers`, and multipart `--fields`. Only one input can consume stdin.
Query fields also have individual flags, such as `--limit` and `--wait`.
Use `--json`, `--jq`, or `--template` to format JSON responses. Binary responses
use `--out` (default: stdout), raw-byte uploads use `--file`, and streams keep
their SSE framing.

An API key belongs to one organization or one of its subaccounts, so there are no
scope or version headers; lists take `--subaccount-id` to read one subaccount's
resources. Paths take IDs; find by name with `list --name`. Destructive operations
such as `browsers delete` require `--yes`.

`browsers create --open` opens a read-only View of the Session the create started or joined; use `views create` with `takeover` for control. Use `bctrl mcp install --help` to configure an MCP client, `bctrl secrets import` to import .env values, and `bctrl run --secrets <prefix> -- <command>` to pass secrets to a local command.
