[Back to the README](../README.md)

# Protocol

The launcher and a plugin talk with JSON-RPC 2.0. JSON-RPC is a simple format for
requests, answers and notifications. Each message is one JSON object on one line.
The launcher writes to the plugin's stdin. The plugin writes to its stdout.
The full rules are in [schema/protocol.schema.json](../schema/protocol.schema.json).

> [!IMPORTANT]
> stdout carries protocol messages only. Write logs with `ctx.host.log(...)`, not with
> `console.log`. A stray line on stdout breaks the connection.

## Message kinds

| Kind | Has `id` | Gets an answer | Example |
|---|---|---|---|
| Request | yes | yes, a result or an error | `source.search` |
| Notification | no | no | `progress`, `log`, `cancel` |

## Direction

| Direction | Methods |
|---|---|
| Launcher to plugin | `initialize`, `shutdown`, `source.*`, `settings.changed` |
| Plugin to launcher | `http.request`, `secrets.*`, `storage.*`, `downloads.enqueue`, `extract`, `library.upsert`, `settings.get`, `browser.assist` |
| Either way (notifications) | `cancel`, `progress`, `log`, `notify`, `browser.progress`, `browser.waiting` |

## Message flow

```text
  Launcher                                   Plugin program
  --------                                   --------------
  initialize      ------------------------>
                  <------------------------  result: version, capabilities
  source.search   ------------------------>
                  <------------------------  http.request   (plugin asks the host)
  result: page    ------------------------>
                  <------------------------  result: games
  shutdown        ------------------------>
                  <------------------------  result: null, then the plugin exits
```

## Lifecycle

1. The launcher sends `initialize`. The plugin answers with its version and capabilities.
2. The launcher sends `source.*` requests as the user works.
3. The launcher sends `shutdown`. The plugin lets running requests finish for up to 2 seconds,
   answers `shutdown`, then exits.

> [!IMPORTANT]
> The launcher never sends a credential in `initialize`. The plugin reads and saves its
> own secrets with `secrets.get`, `secrets.set` and `secrets.delete`.

## Launcher methods

| Method | Params | Result |
|---|---|---|
| `initialize` | `hostVersion`, `apiVersion`, `platform`, `grantedPermissions`, `dataDir` | `pluginVersion`, `capabilities` |
| `shutdown` | none | `null` |
| `source.search` | `source`, `url?`, `query?`, `page?` | `games[]` |
| `source.fetchGame` | `source`, `ref` | `game` |
| `source.resolveFiles` | `source`, `game` | `files[]` |
| `source.prepareDownload` | `source`, `file`, `game` | `url`, `headers`, `filename?`, `size?`, download hints (see below) |
| `source.checkUpdate` | `source`, `game` | `update` or `null` |
| `source.sync` | `source` | `games[]` or `SyncStatus` (see below) |
| `source.listGames` | `source`, `scope`, `cursor?`, `limit` | `games[]`, `nextCursor?`, `total?` (see [List the user's games](writing-a-plugin.md#list-the-users-games)) |
| `source.browse` | `source`, `query?`, `filters?`, `sort?`, `order?`, `cursor?`, `limit` | `games[]`, `nextCursor?`, `total?` (see [Browse with a sidebar](writing-a-plugin.md#browse-with-a-sidebar)) |
| `source.listFilters` | `source`, `group`, `query?`, `limit` | `options[]` (see [Browse with a sidebar](writing-a-plugin.md#browse-with-a-sidebar)) |
| `source.authStatus` | `source` | `AuthState` |
| `source.setCredential` | `source`, `value` | `AuthState` |
| `source.clearCredential` | `source` | `AuthState` |
| `source.parseRef` | `url` | `Ref` or `null` |

### GameRef

The launcher sends a `GameRef` as `game` in `source.resolveFiles`, `source.prepareDownload`
and `source.checkUpdate`.

| Field | Type | What it is |
|---|---|---|
| `id` | integer, optional | The launcher's own id for the game, when it has one |
| `source`, `sourceId`, `url`, `title` | string | The game as the source reported it |
| `version`, `updatedAt` | string or null, optional | The version and date the launcher has |
| `extra` | object or null, optional | Extra data the source stored |

### initialize

| Field | Type | What it is |
|---|---|---|
| `hostVersion` | string | The launcher version |
| `apiVersion` | string | The protocol major version |
| `platform` | string | `windows`, `linux`, `mac`, `android` or `unknown` |
| `grantedPermissions` | object | The permissions the user allowed |
| `dataDir` | string | A private folder for this plugin. Put caches and indexes here |

### source.sync result

`source.sync` returns one of two shapes. The `syncMode` is set by the source's
`sync:games` or `sync:index` capability in `plugin.json`. See [Manifest](manifest.md).

| Capability | Result |
|---|---|
| `sync:games` | An array of games: `GameDTO[]` |
| `sync:index` | A status object: `{ count, syncedAt, running }` |

```json
{"count": 1250, "syncedAt": "2026-11-10T08:00:00Z", "running": false}
```

| Field | Type | Meaning |
|---|---|---|
| `count` | integer | How many entries the index holds |
| `syncedAt` | string or null | When the last sync finished |
| `running` | boolean | `true` while a sync is still running |

### Credentials

| Method | Result | What the plugin does |
|---|---|---|
| `source.setCredential` | `AuthState` | Checks the value, then calls `secrets.set` when it works |
| `source.authStatus` | `AuthState` | Reads the secret with `secrets.get` and checks it |
| `source.clearCredential` | `AuthState` | Calls `secrets.delete` |

`AuthState` has `status` (`unconfigured`, `ok`, `expired`, `invalid` or `error`), and
optional `user`, `message` and `checkedAt`.

### parseRef

`source.parseRef` takes a URL and returns the `Ref` for it (`kind`, `id`, `url`), or `null`
when the URL is not one the source knows.

### Plugin-defined methods

A plugin can add its own methods, such as one that runs a command. The launcher calls them
the same way as `source.*` methods, with a request and an answer.

| Where it is named | What it does |
|---|---|
| `contributes.commands[].method` in `plugin.json` | The method the launcher calls when the user runs the command |

```ts
type PluginMethods = {
  'demo-site.importKey': { params: Record<string, never>; result: { found: boolean } };
};

const handlers: PluginHandlers<PluginMethods> = {
  'demo-site.importKey': async () => ({ found: true }),
};
```

> [!NOTE]
> The type argument of `PluginHandlers` types each plugin method. A handler with the wrong
> result type does not compile.

## Plugin services

The launcher checks the permission in the manifest before it runs a service.

| Method | Needs permission | Params | Result |
|---|---|---|---|
| `http.request` | `network` host | `url`, `method?`, `headers?`, `body?`, `timeoutMs?`, `retries?`, `cacheKey?`, `maxBytes?`, `allowStatus?` | `status`, `url`, `text`, `headers`, `notModified` |
| `secrets.get` | `secrets` | `key` | `value` or `null` |
| `secrets.set` | `secrets` | `key`, `value` | `null` |
| `secrets.delete` | `secrets` | `key` | `null` |
| `storage.get` | none | `key` | `value` |
| `storage.set` | none | `key`, `value` | `null` |
| `downloads.enqueue` | none, or `fs` for `$GAMES` (see below) | `url`, `filename`, `title?`, `size?`, `headers?`, `gameId?`, `root?`, `subfolder?`, `install?`, `installSubfolder?`, `deleteArchive?` | `id` (integer) |
| `extract` | `fs` | `archive`, `destination` | `destination` |
| `library.upsert` | none | `games[]` | `upserted`, `ids` |
| `settings.get` | none | none | `settings` |
| `browser.assist` | `browser` | `url`, `timeoutMs?`, `token?`, `cookies?` | `capturedUrl`, `filename?`, `size?`, `headers?` |

> [!NOTE]
> `http.request` does the rate limit, the retries and the ETag cache for the plugin.

### downloads.enqueue folder options

Every option except `url` and `filename` is optional. Without them, the file goes to the launcher's downloads folder.

| Option | Meaning |
|---|---|
| `root` | `downloads` (default) or `games` |
| `subfolder` | Folder under `root`, such as `Team/Demo` |
| `install` | Install the archive after the download finishes |
| `installSubfolder` | Folder under the games folder for the game. Needs `install` |
| `deleteArchive` | Delete the archive after a good install. Leave it out to use the launcher setting. Needs `install` |
| `gameId` | Library id of the game. `library.upsert` returns the ids in `ids` |

> [!IMPORTANT]
> `root: "games"` and `install: true` need `"$GAMES"` in the plugin's `fs` permission. Otherwise the call fails with a permission error.

Folder paths:

- Use `/` between names, such as `Team/Demo`.
- No drive letters (`C:`), no `\`, no leading `/`.
- No `.`, `..` or empty names.
- A folder that is a link is refused.

A bad path fails with an invalid params error. The launcher creates the folders it needs.

### browser.assist

The launcher opens the system browser at `url` and waits for a download link.

| Field | Params or result | Meaning |
|---|---|---|
| `url` | param | The page to open |
| `timeoutMs` | param, optional | How long to wait |
| `token` | param, optional | A string the launcher echoes in `browser.waiting` and `browser.progress` |
| `cookies` | param, optional | Saved login cookies, each `{ name, value, domain, path? }`. `domain` is a bare host such as `example.com`, with no scheme. `path` defaults to `/` |
| `capturedUrl` | result | The download link, or `null` when nothing was caught |
| `filename` | result, optional | The file name the browser reported |
| `size` | result, optional | The file size in bytes |
| `headers` | result, optional | Headers the download needs, such as `Cookie` |

While the browser is open, the launcher sends `browser.waiting` and `browser.progress`.
Their `token` is the `token` you sent, or the request id as a string when you sent none.
Use a `token` when one plugin runs several browser calls at once. In a handler, `ctx.id`
is the id of the request being answered, so you can use it as the token.

### source.prepareDownload result

| Field | Type | Meaning |
|---|---|---|
| `url` | string | The link to download |
| `headers` | object | Headers the download must send |
| `filename` | string, optional | The file name, when the plugin knows it |
| `size` | integer, optional | The size in bytes, when the plugin knows it |
| `root` | string, optional | `downloads` (default) or `games` |
| `subfolder` | string, optional | Folder under `root`, such as `Team/Demo` |
| `install` | boolean, optional | Install the archive after the download |
| `installSubfolder` | string, optional | Folder under the games folder for the installed game. Needs `install` |
| `deleteArchive` | boolean, optional | Delete the archive after a good install. Leave it out to use the launcher setting. Needs `install` |
| `decrypt` | object, optional | `{ algorithm: "aes-128-ctr", key: "<base64 16 bytes>", nonce: "<base64 8 bytes>" }` for an encrypted file. The host decrypts the finished download before install. |

> [!NOTE]
> AES-CTR has no authentication tag, so a wrong key is only detected for installs (the host
> checks the decrypted archive magic). A non-install download with a wrong key produces
> unreadable bytes.

> [!NOTE]
> The hints are a backwards-compatible minor addition. A plugin that returns only
> `url` and `headers` still works, and an older launcher ignores the new fields.

#### Download hints

Fill these fields from the plugin's settings so the user chooses where files go. For
example, a `downloadFolder` setting maps to `subfolder`, `installAfterDownload` to
`install`, `installFolder` to `installSubfolder`, and `deleteArchive` to `deleteArchive`.
Use `root: "games"` when the user picked a folder in the games folder. Read the settings
on each call with `ctx.host.settings.get()`. The SDK helper `downloadHints` builds these fields
from the settings. See [Download hints](writing-a-plugin.md#download-hints) for the helper and
the folder-name rules.

## Notifications

| Notification | Sent by | Params |
|---|---|---|
| `cancel` | launcher | `id`: the request to stop |
| `browser.progress` | launcher | `token`, `percent` (0 to 100), `message?` |
| `browser.waiting` | launcher | `token`, `message`: the user must act, such as press a download button |
| `settings.changed` | launcher | `settings`: the new settings object |
| `progress` | plugin | `id`, `done?`, `total?`, `message?` |
| `log` | plugin | `level`, `message`, `data?` |
| `notify` | plugin | `level`, `message` |

### settings.changed

The launcher sends `settings.changed` after the user saves the plugin's settings. The
schema defaults are already applied, so `settings` has the same shape as the result of
`settings.get`.

```json
{"jsonrpc":"2.0","method":"settings.changed","params":{"settings":{"baseUrl":"https://demo.example","useProxy":false}}}
```

The plugin is **not** restarted. Settings can change between calls, so read them on each
call with `ctx.host.settings.get()`. While a request is running, `ctx.onSettingsChanged(handler)`
calls `handler` with the new settings. The listener is removed when the request answers.
See [Writing a plugin](writing-a-plugin.md#settings) for how plugins use it, and [Manifest](manifest.md#settings) for the field rules and the `x-ll-*` extensions.


## Cancel and timeouts

- The launcher sends `cancel` with the request id. The plugin should stop and answer with error `-32002`.
- A plugin request can have a timeout. When it runs out, the caller gets error `-32003`.

## Errors

| Code | Name | Meaning |
|---|---|---|
| -32700 | Parse error | The line is not JSON |
| -32600 | Invalid request | Not a JSON-RPC 2.0 message |
| -32601 | Method not found | No handler for this method |
| -32602 | Invalid params | Params do not match the schema |
| -32603 | Internal error | Something broke inside the plugin or the launcher |
| -32001 | Permission denied | The manifest does not grant this service |
| -32002 | Canceled | The request was canceled |
| -32003 | Timeout | The request took too long |
| -32004 | Rate limited | The site returned 429 |
| -32005 | Remote error | The site returned an error the plugin did not allow |
| -32006 | Not modified | The site answered 304. Keep the old data |
| -32007 | `invalid_cursor` | The cursor does not match this query, filters, sort and order |
| -32008 | Auth required | The source needs a key or sign in before it can answer |
| -32009 | `not_found` | The source has no item for this id or url |

### Source errors

Every `source.*` error carries `error.data.reason`, a hint and an optional action. The plugin throws
`SourceError` to send them. See [Writing a plugin](writing-a-plugin.md#errors) for the fields.

```json
{"jsonrpc":"2.0","id":4,"error":{"code":-32008,"message":"Sign in to list this source.","data":{"reason":"auth_required","hint":"The source keeps its lists behind an account.","action":"openAccount"}}}
```

| `reason` | Code |
|---|---|
| `auth_required` | -32008 |
| `permission_denied` | -32001 |
| `canceled` | -32002 |
| `timeout` | -32003 |
| `rate_limited` | -32004 |
| `remote_error` | -32005 |
| `not_found` | -32009 |
| `invalid_params` | -32602 |
| `invalid_cursor` | -32007 |
| `internal` | -32603 |

`error.message` is one short sentence. Put guidance in `hint`. A plain error from a `source.*`
handler is sent as reason `internal`. Protocol errors (-32700, -32600, -32601) and not modified (-32006) are sent as they are, with no `data.reason`.

## Example

Launcher sends a search:

```json
{"jsonrpc":"2.0","id":1,"method":"source.search","params":{"source":"demo","query":"space"}}
```

Plugin asks the launcher for a page:

```json
{"jsonrpc":"2.0","id":7,"method":"http.request","params":{"url":"https://demo.example/search?q=space"}}
```

Launcher answers the page request:

```json
{"jsonrpc":"2.0","id":7,"result":{"status":200,"url":"https://demo.example/search?q=space","text":"...","headers":{},"notModified":false}}
```

Plugin answers the search:

```json
{"jsonrpc":"2.0","id":1,"result":{"games":[]}}
```
