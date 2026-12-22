# Fundlix Data MCP server

`@fundlix/data` includes an optional stdio MCP server in the same package. It uses newline-delimited JSON-RPC over stdin and stdout, has no MCP SDK runtime dependency, and makes no network requests by default. The library remains usable without starting the server.

Install with `npm install --save-exact @fundlix/data@1.4.0`. From this checkout, run `npm ci --ignore-scripts` and `npm run build`. Configure the client with `node` and the absolute path to `dist/mcp-cli.mjs`. Alternatively, run `npm pack` and install that local tarball in a clean client project. For a local installation, a client configuration may use:

```json
{
  "command": "npx",
  "args": ["--no-install", "fundlix-data-mcp"]
}
```

The host should install `@fundlix/data` first and invoke the installed `fundlix-data-mcp` executable. The existing `fundlix-data` CLI can also start it with `fundlix-data --mcp-server`. No key or environment variable is required. The server advertises only read-only tools.

In a `tools/call` request, clients may attach an optional MCP `params._meta` object, such as a progress token. The server ignores it; it does not stream progress or widen the validated tool arguments. Do not place protocol metadata inside `params.arguments`.

## Tools

| Tool | Arguments | Result |
| --- | --- | --- |
| `list_data` | Optional `limit` from 1 to 50 and `cursor` | Paged dataset descriptors |
| `describe_data` | Required dataset `id` | Fields, metrics, provenance and supported query fields |
| `query_data` | Required `dataset` and exact `query`; optional `observations`, `from`, `limit`, `cursor` | Exact dated observation or paged calendar-day history |

The default dataset IDs are `fund-observations.sample` and `fund-observations.local`. The sample dataset is bundled synthetic data and cannot be overridden. Its descriptor includes a `series` array derived from available fixture rows, deduplicated by fund identity and metric. Each item includes `metric`, `title`, `subject`, `revision`, `unit`, `basis`, `currency` and a `query` containing fund identity and metric. Its example distinguishes unit NAV, an unadjusted close, a missing date, and a disclosed holding weight. The local dataset requires the caller to pass `observations` explicitly. It accepts at most 256 exact Fundlix observation records. It does not read file paths or execute code. The caller should read and authorize its local file before calling the tool. Because the server cannot independently verify a local source, local rows retain provider and reference fields but their identity evidence is demoted to `request-only`; an explicitly synthetic row remains marked synthetic.

The public `reference-rates.sofr` dataset is hidden by default. Enable it explicitly with `fundlix-data-mcp --public-sofr` or `fundlix-data --mcp-server --public-sofr`. That opt-in permits an exact-date read from the New York Fed's public SOFR endpoint. It requires no credential and does not enable any other network source. Its series descriptor has metric `rates.sofr`, subject `SOFR`, unit `percent`, basis `effective-day`, and query `{ "metric": "rates.sofr" }`. Query it with `{ "metric": "rates.sofr", "on": "2028-03-01", "knownBy": null }`. The result uses the same `{status, observation}` envelope as fund observations. Missing effective dates return a null observation.

The query has the shape `{ "fund": { "market": "SSE", "code": "510300", "shareClass": null }, "metric": "unit-nav", "on": "2028-02-29", "knownBy": null }`. Supported metrics are `unit-nav`, `cumulative-nav`, `adjusted-nav`, `close` and `holding-weight`. History uses an inclusive `from` date and is limited to 366 calendar days. Use the returned opaque `nextCursor` to fetch the next page. A history page preserves missing dates and includes the full-series `latestAvailable` summary.

Every result retains the selected observation's original date, publication date, retrieval time, basis, unit, currency, value, provider, source reference and identity evidence. Values are decimal strings. A known-by cutoff hides an observation published later or with unknown publication date. The server does not carry values across gaps, mix fund identities or substitute metrics.

Errors are returned as MCP tool errors with stable messages such as `LOCAL_OBSERVATIONS_REQUIRED`, `UNKNOWN_DATASET`, `INVALID_CURSOR`, or the underlying Fundlix validation code. There is no live provider access in this MCP entry point. Existing CLI commands and library functions keep their separate authorization and network behavior.

### Historical SOFR

Enable `--public-sofr` and call `query_data` with dataset `reference-rates.sofr`.
Add `asOf` and optional `history` inside `query` alongside `metric: "rates.sofr"`
and `on`. Use the [caller-supplied ledger](API.md#sofr-as-known-at-a-cutoff--截止时点可知的-sofr).
A historical request never calls the network. It returns `fundlix-sofr-vintage@1`
with either the selected observation and its version or a null observation and a
missing reason. A ledger without a cutoff is invalid. Without either field the
original public effective-day query is unchanged.

## Verify in a standalone AI client

Start with a clean local workspace and an installed package. Use an absolute Node
executable (from `command -v node` in a POSIX shell) and the absolute
`node_modules/@fundlix/data/dist/mcp-cli.mjs` path under the installation.
Do not add `--public-sofr` or credentials for this check. Installation may use
the npm registry; the configured Data server does not need that network
connection afterward. Fundlix Data neither chooses nor calls a model. The AI
client's model access is separate: explicitly select a tool-capable model
already authorized for that client, record the actual model used, and do not
fall back to a different model or account. There is no required/default model
provider, and no OpenCode Go account, subscription or API key is needed.

For [two-client acceptance](https://github.com/hpoenixf/fundlix-data/issues/42),
use Codex CLI and choose **either Antigravity (AGY) or OpenCode**. OpenCode is
an optional MCP client here, not shorthand for OpenCode Go. Cursor is documented
as another configuration example, not an acceptance requirement. If a client
has no authorized model, record the natural-language check as unverified;
registration, direct MCP calls and synthetic replays do not count as a model
answer.

### Codex CLI

Add the stdio server to a disposable Codex profile, list it, and start a new
session to check actual tool discovery:

```sh
codex mcp add fundlix_data -- /absolute/path/to/node /absolute/path/to/node_modules/@fundlix/data/dist/mcp-cli.mjs
codex mcp list
```

After testing, run `codex mcp remove fundlix_data`, confirm it is absent from
`codex mcp list`, then start a new session and verify that its tools are not
available. Registration is not proof that the session invoked a tool.

### Cursor local editor (optional)

In the disposable workspace, add the following as `.cursor/mcp.json` (if
the file exists, add only the named entry and preserve other settings):

```json
{
  "mcpServers": {
    "fundlix_data": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/node_modules/@fundlix/data/dist/mcp-cli.mjs"]
    }
  }
}
```

Open the workspace locally, approve the server if the client prompts, and
check that the tool list includes `list_data`, `describe_data` and
`query_data`. See [Cursor's MCP configuration guide](https://cursor.com/guides/coding-agent-mcp).
After the test, disable or remove just `fundlix_data`; reload the workspace
if necessary, then verify tool absence from a new chat rather than relying on
an answer from the old chat's context.

### Same three questions in each selected client

Use only the bundled `fund-observations.sample` dataset. In each client,
ask it to use Fundlix Data in a new session for each case and compare the
actual tool event and arguments with the original final answer from that same
session. A plausible final answer by itself does not count.

| Ask the client for SSE fund 510300's unit NAV on… | Check the tool result and answer |
| --- | --- |
| 2028-02-29 | `unit-nav`, value `1.2345`, CNY per share, observed on 2028-02-29, synthetic fixture, not a close or a real quote. |
| 2028-03-02 | `status: missing`, null observation, and no numeric value in the answer. Do not carry forward the February 29 value. |
| 2028-02-30 | Explicit invalid calendar date, not missing data. If called, the server must return a tool error. If the client rejects the date before calling, record that as a client-side refusal, not a server error. |

After removal, repeat the valid query in a new session. Check the actual tool
list and absence of Fundlix Data tool events; a model could still answer
without the tool. Record OS and client/package versions, time from config to
first successful tool result, the first point of friction if any, and separate
results for tool discovery, tool response, final answer and tool removal.
Retain only the synthetic query and redacted evidence, not model credentials,
account details or transcripts unrelated to the check. An untested host stays
unverified.

The source checkout's `npm run verify:package` can verify the packaged stdio
cases without a model. That test is a protocol check, not a real-client or
model-answer check.

### Optional native-host interoperability replay

The [keyless loopback replay](examples/replay-mcp-host.py) can exercise either
of two MCP host processes. It uses a local synthetic endpoint that turns actual
tool replies into template text. It never requires OpenCode Go or a live model
credential. Gemini CLI in this fixture is not an Antigravity acceptance test;
neither replay substitutes for a real model turn in a selected client.

Install only the host you want to replay: **OpenCode 1.19.6** (`opencode-ai`)
or **Gemini CLI 0.74.1** (`@google/gemini-cli`). Use Data 1.4.0, which includes the
`tools/call` metadata fix in [#45](https://github.com/hpoenixf/fundlix-data/pull/45),
with Node 24 and Python 3.12:

```sh
python3 examples/replay-mcp-host.py --host opencode \
  --binary /path/to/installed/opencode --mcp-entry /path/to/@fundlix/data/dist/mcp-cli.mjs \
  --work-dir ./mcp-replay
python3 examples/replay-mcp-host.py --host gemini \
  --binary /path/to/installed/gemini --mcp-entry /path/to/@fundlix/data/dist/mcp-cli.mjs \
  --work-dir ./mcp-replay
```

Use an environment that permits loopback and blocks public egress during replay; proxy variables are a backstop, not an OS guarantee. Each invocation creates a disposable home for each scenario. Only the local read-only `query_data` tool is offered; do not transplant the fixture's trust configuration to a real workspace. After removal, the fresh client must present no Fundlix tool.

With the installed #45 candidate tarball, both hosts returned the bundled 2028-02-29 unit NAV as **1.2345 CNY/share**, kept 2028-03-02 missing with a null observation, and rejected 2028-02-30. OpenCode passed the invalid query to Data and received `FUND_DATA_INVALID_CONTRACT`; Gemini rejected the arguments locally against the date format. Removing registration exposed no tool in either host. This was a synthetic replay, not a live model check.
