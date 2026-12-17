[Back to the README](../README.md)

# Writing a plugin

A plugin is a separate program. The launcher starts it, sends it messages, and shows the
results. A source plugin adds a website or service: the launcher can search it, read games
from it, and download their files.

This guide builds a small source plugin step by step. The reference pages are
[Manifest](manifest.md), [Protocol](protocol.md) and [Signing](signing.md).

## What a plugin package holds

| Part | What it is |
|---|---|
| `plugin.json` | The manifest. Name, version, program, and what the plugin may use |
| Program | One binary per platform, such as `bin/linux-x64/demo-site` |
| Settings schema | Optional. A JSON Schema file. The launcher builds a settings form from it |
| `SHA256SUMS` | A checksum for each file in the package |
| `SIGNATURE` | Optional. Proves who made the package. See [Signing](signing.md) |

The package is a zip file with the `.llplugin` extension.

## Create the plugin

```bash
llp init demo-site
cd demo-site
```

`llp init` makes this layout:

| Path | What it is |
|---|---|
| `plugin.json` | The manifest |
| `settings.schema.json` | Settings the user can change |
| `src/main.ts` | Your plugin code |
| `package.json` | Build script and SDK dependency |

The template already depends on the SDK. For how to link a local SDK checkout, see [the README](../README.md#install).

## Write the manifest

`plugin.json` names the plugin and lists what it adds. This is a minimal source:

```json
{
  "id": "demo-site",
  "name": "Demo Site",
  "version": "0.1.0",
  "apiVersion": "1",
  "minHost": "2.0.0",
  "entry": { "linux-x64": "bin/linux-x64/demo-site" },
  "contributes": {
    "sources": [{ "id": "demo", "label": "Demo", "capabilities": ["browse"] }]
  },
  "permissions": { "network": ["demo.example"], "fs": [], "secrets": false, "browser": false, "exec": false }
}
```

| Field | What it does |
|---|---|
| `id` | Unique. Lowercase letters, digits and dashes. 2 to 40 characters |
| `version` | Your version, in semver form such as `1.0.0` |
| `apiVersion` | The protocol major version. Use `"1"` |
| `minHost` | The oldest launcher that can run the plugin |
| `entry` | The program for each platform |
| `contributes` | Sources, settings and commands the plugin adds |
| `permissions` | What the plugin may use. See step 5 |

The full field list, the `guide` block and the source capabilities are in [Manifest](manifest.md).

## Write the handlers

Each handler answers one message from the launcher. A handler gets the params and a
context. The context has `host`, which calls the launcher's services.

```ts
import { servePlugin, type PluginHandlers } from '@light-launcher/plugin-sdk';

const handlers: PluginHandlers = {
  initialize: () => ({
    pluginVersion: '0.1.0',
    capabilities: {
      demo: { browse: true, auth: 'none', updateCheck: false, resolveFiles: false, versioned: false },
    },
  }),

  'source.search': async (params, ctx) => {
    const res = await ctx.host.http.request({ url: `https://demo.example/search?q=${encodeURIComponent(params.query ?? '')}` });
    ctx.host.log('info', `search returned ${res.status}`);
    return { games: [] };
  },

  'source.parseRef': () => null,
};

await servePlugin(handlers);
```

| Rule | Why |
|---|---|
| Logs go through `ctx.host.log(level, message)` | Standard output carries the protocol. A stray `console.log` breaks the connection |
| Read settings on each call with `ctx.host.settings.get()` | The launcher does not restart the plugin when settings change |
| Pass `{ validateParams: true }` as the fourth argument of `servePlugin` | Checks the params against the protocol schema. A bad request gets error `-32602` and the handler does not run. Off by default |

## How the launcher runs your plugin

| Step | What happens |
|---|---|
| Start | The launcher starts the program for the user's platform and sends `initialize`. The plugin has 10 seconds to answer |
| Calls | Each user action is one call. A call has 60 seconds to finish. A source's browse call has 20 seconds, and its list-filters call has 10 seconds |
| Library actions | An action has 30 seconds. See [Library actions](#library-actions) |
| Health check | The launcher pings the plugin every 15 seconds. A ping with no answer within 5 seconds kills the plugin, and the kill counts as a crash |
| Crash | The launcher restarts the plugin after a wait. The wait starts at 1 second and doubles, up to 30 seconds |
| Crash limit | Three crashes within 5 minutes turn the plugin off |
| Sleep | After 5 minutes with no call, the launcher stops the plugin. The next call starts it again. The user can change this time in the launcher settings. A time of 0 turns sleep off |
| Stop | The launcher sends `shutdown`. The plugin lets running requests finish for up to 2 seconds, then exits |

> [!IMPORTANT]
> A plugin can be stopped at any idle time. Do not keep important state only in memory. Save it
> with `storage.set` or in `dataDir` (sent in `initialize`), and read it again on each call.

## Declare what you use

Every host call must be allowed in `plugin.json`. Add the host to `permissions.network`:

```json
"permissions": { "network": ["demo.example"], "fs": [], "secrets": false, "browser": false, "exec": false }
```

A call to a host that is not listed fails with error `-32001`. The table of which service needs
which permission is in [Protocol](protocol.md#plugin-services). Folder names for `fs` are in
[Manifest](manifest.md#fs-folder-names).

> [!WARNING]
> The launcher checks only what goes through its services. A plugin that opens its own sockets
> is not blocked. Only install plugins you trust.

## Use the helpers

The helpers wrap the host calls, so your code reads like normal code.

```ts
import { HttpClient, hostTransport, load } from '@light-launcher/plugin-sdk/helpers';

const http = new HttpClient(hostTransport(ctx.host));
const page = await http.request('https://demo.example/game/42');
const doc = load(page.text);
const title = doc('h1').text().trim();
```

| Helper | Import | What it does |
|---|---|---|
| `HttpClient` with `hostTransport(ctx.host)` | `/helpers` | Sends every request through the launcher |
| `load(html)` | `/helpers` | Parses HTML with cheerio |
| `classifyLink` | `/helpers` | Decides whether a link is a download and what kind |
| `isNewer`, `sameVersion`, `versionFromText` | `/helpers` | Compares and reads version text such as `v0.8.1` |
| `parseSize`, `usableImage`, `cleanHtml` | `/helpers` | Reads sizes and cleans page HTML |
| `spacedTransport(inner, { minDelayMs })` | `/helpers` | Starts requests at least `minDelayMs` apart, in call order |
| `writeDump(dir, name, body)` | `/helpers` | Saves a raw page as `<name>.html`. Does nothing when `dir` is empty |
| `readSettings(host, parser, defaults)` | `/helpers` | Reads `settings.get` with a 5 second timeout, then falls back to the defaults |
| `parseDownloadSettings(raw)` | `/helpers` | Reads the four download settings, with defaults applied |
| `problemForStatus(status, label)` | `/helpers` | Turns a failed HTTP status into a `SourceError`. See [Errors](#errors) |
| `cookiePairs(header)` | `/helpers` | Splits a `name=value; ...` Cookie header into `{ name, value }` pairs |
| `cachedSecret(host, key)` | `/runtime` | Reads a secret once and keeps it for the life of the process |
| `createLogger(category)` | `/runtime` | Writes debug, info, warn and error lines to stderr. See [Logging](#logging) |
| `HostServices` | `/runtime` | Base type for the services a plugin passes to its providers |

### HTTP options

| Option | Where | What it does |
|---|---|---|
| `defaultHeaders` | `new HttpClient(transport, options)` | Headers sent with every request, such as `Cookie`. A request's own headers win |
| `maxBodyBytes` | `new HttpClient(transport, options)` | Size limit for a response. A request's `maxBytes` wins |
| `throwOnError` | per request | Throws `HttpError` for a status outside 2xx. A 304 still passes |

`HttpError` has `status`, `url` and `bodySnippet` (the first 200 characters of the body).
`client.json()` always throws `HttpError` on a failed status or on a body that is not JSON.

```ts
import { HttpClient, hostTransport, HttpError } from '@light-launcher/plugin-sdk/helpers';

const http = new HttpClient(hostTransport(ctx.host), { defaultHeaders: { Cookie: session } });
try {
  const data = await http.json<Listing>(url);
} catch (err) {
  if (err instanceof HttpError && err.status === 404) return { games: [] };
  throw err;
}
```

> [!NOTE]
> In tests, use `fetchTransport()` instead of `hostTransport`. It calls `fetch` directly, with no
> allow-list, retries or cache.

## Use a source provider

A source with search, files and updates has many `source.*` handlers. Put them in one class
that implements `SourceProvider`, then map it with `sourceHandlers`:

```ts
import { servePlugin, sourceHandlers, type SourceProvider } from '@light-launcher/plugin-sdk/runtime';

const provider: SourceProvider = createDemoProvider(); // your class

await servePlugin({
  initialize: () => ({ pluginVersion: '0.1.0', capabilities: { demo: provider.capabilities } }),
  ...sourceHandlers(provider, 'demo'),
});
```

| Part | What it does |
|---|---|
| `SourceProvider` | The methods a source implements: `parseRef`, `fetchList`, `fetchGame`, `resolveFiles`, `prepareDownload`, `checkUpdate`, the credential methods, and `sync` |
| `sourceHandlers(provider, sourceId)` | Returns the `source.*` handlers. A request for another source id gets error `-32602` |

> [!TIP]
> Pass a function instead of the provider when you build it in `initialize`:
> `sourceHandlers(() => provider, 'demo')`. The function is called on each request.

> [!NOTE]
> `sync` is optional. Implement it only for a source that declares `sync:games` or `sync:index`.
> `listGames`, `browse` and `listFilters` are optional too. Each needs its capability. See
> [List the user's games](#list-the-users-games) and [Browse with a sidebar](#browse-with-a-sidebar).

## Errors

Throw `SourceError` from every `source.*` handler. Import it from `@light-launcher/plugin-sdk/types`:

```ts
import { SourceError } from '@light-launcher/plugin-sdk/types';

throw new SourceError({
  reason: 'auth_required',
  message: 'Sign in to list this source.',
  hint: 'The source keeps its lists behind an account.',
  action: 'openAccount',
});
```

| Field | Required | What it does |
|---|---|---|
| `reason` | yes | One of the reasons below. Sets the protocol code |
| `message` | yes | One short sentence. The launcher shows it as the error text |
| `hint` | no | Guidance for the user. Any how-to goes here |
| `action` | no | The button the launcher shows. One of the actions below |
| `url` | with `openUrl` | An `https://` address. Any other address throws a `TypeError` when you build the error |

Reasons: `auth_required`, `permission_denied`, `canceled`, `timeout`, `rate_limited`,
`remote_error`, `not_found`, `invalid_params`, `invalid_cursor` and `internal`. Each one has a fixed
error code, listed in [Protocol](protocol.md#source-errors).

| `action` | Use it for |
|---|---|
| `openAccount` | The user must sign in to the source |
| `openSettings` | A plugin setting must change |
| `retry` | The failure may be temporary |
| `openUrl` | Send the user to a page (set `url`) |

The launcher owns the button label and what it does. The plugin only picks the action.

`problemForStatus(status, label)` maps a failed HTTP status for you: 401 and 403 become a
sign-in problem, 404 becomes not found, 429 becomes rate limited, and other codes become a
remote error.

> [!IMPORTANT]
> `message` is one short sentence. Put guidance in `hint`. Never write numbered fix steps
> such as "To fix: 1) ... 2) ..." in `message`.

## Credentials

If your source needs a cookie or an API key, let the user type it in the launcher. The launcher
calls `source.setCredential` with the value. Your plugin checks it, then stores it:

```ts
'source.setCredential': async (params, ctx) => {
  const ok = await checkKey(params.value);
  if (!ok) return { status: 'invalid', message: 'The key was rejected' };
  await ctx.host.secrets.set('apiKey', params.value);
  return { status: 'ok' };
},
```

Read the secret later with `ctx.host.secrets.get('apiKey')`, or with `cachedSecret(ctx.host, 'apiKey')`
when it does not change while the plugin runs. Remove it with `ctx.host.secrets.delete('apiKey')`,
which runs when the user clears the credential.

> [!WARNING]
> The launcher never sends a credential in `initialize`. Your plugin must ask for it with
> `secrets.get`. The manifest needs `"secrets": true` for this.

### Open a page signed in

To open a page in the browser with saved login cookies, pass them to `ctx.host.browser.assist`.
Each cookie needs `name`, `value` and `domain`. The `domain` is a bare host such as `example.com`,
with no `https://`. `path` defaults to `/`. The host accepts cookies only for the page's own host.
The manifest needs `"browser": true`.

```ts
const captured = await ctx.host.browser.assist({
  url: 'https://example.com/dl/123',
  cookies: [{ name: 'session', value: await cachedSecret(ctx.host, 'session'), domain: 'example.com' }],
});
```

The result has `capturedUrl` (the download link, or `null`), and optionally `filename`, `size`
and `headers`. While the browser is open, the launcher sends `browser.waiting` and `browser.progress`
notifications. Pass a `token` when one plugin runs several browser calls at once.

## Settings

Point `contributes.settings` at a schema file in the package:

```json
"contributes": { "settings": { "$ref": "settings.schema.json" } }
```

The launcher draws one field per top-level property. Each field needs a `title` and a `default`.
Every keyword and `x-ll-*` extension is in [Manifest](manifest.md#settings).

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "baseUrl": { "type": "string", "title": "Base URL", "default": "https://example.test", "x-ll-group": "Site" },
    "browseFolder": { "type": "string", "title": "Folder", "default": "", "x-ll-widget": "folder" },
    "timeout": { "type": "integer", "title": "Timeout", "minimum": 1, "maximum": 60, "default": 10, "x-ll-advanced": true }
  }
}
```

Read the values on each call:

```ts
'source.search': async (params, ctx) => {
  const settings = await ctx.host.settings.get();
  const baseUrl = String(settings.baseUrl ?? 'https://example.test');
  return searchSite(baseUrl, params.query);
},
```

| Event | What happens |
|---|---|
| User clicks Save | The launcher checks every value. Each bad field gets its own message. If any field is bad, nothing is saved |
| Save succeeds | The settings file is replaced in one step. A crash during the save keeps the old file |
| Plugin calls `settings.get` | It gets the saved values, with the schema `default` for each key that is not saved |
| Save succeeds, plugin runs | The plugin gets a `settings.changed` notification with the new settings. The plugin is not restarted |

While a request runs, `ctx.onSettingsChanged(handler)` calls `handler` with the new settings.
The listener is removed when the request answers. Settings field rules are in
[Manifest](manifest.md#settings) and the message is in [Protocol](protocol.md#settingschanged).

## Download hints

`source.prepareDownload` can return folder and install fields. They tell the launcher where to
save a file, and whether to install it after the download. The SDK helper builds these fields
from four user settings.

```ts
import {
  DOWNLOAD_SETTINGS_DEFAULTS,
  downloadHints,
  downloadSettingsSchemaProperties,
} from '@light-launcher/plugin-sdk/downloads';
import { parseDownloadSettings, readSettings } from '@light-launcher/plugin-sdk/helpers';

// settings schema: add the four download settings to your own fields
const properties = {
  ...downloadSettingsSchemaProperties,
  baseUrl: { type: 'string', title: 'Site address', default: 'https://demo.example' },
};

// prepareDownload: read the saved settings and turn them into hints
const settings = await readSettings(ctx.host, parseDownloadSettings, DOWNLOAD_SETTINGS_DEFAULTS);
return { url, headers, ...downloadHints(settings, { title: game.title }) };
```

| Setting | Default | What it does | Hint it sets |
|---|---|---|---|
| `downloadRoot` | `downloads` | Save in the downloads folder, or in the games folder | `root` |
| `gameSubfolder` | `true` | Put the files in a folder named after the game | `subfolder` |
| `installAfterDownload` | `false` | Unpack the archive when the download finishes | `install`, `installSubfolder` |
| `deleteArchiveAfterInstall` | `false` | Delete the archive after a good install (advanced) | `deleteArchive` |

| Settings | Hints |
|---|---|
| Folder on, no install | `root`, `subfolder` |
| Folder off, no install | `root` |
| Folder on, install | `root`, `subfolder`, `install`, `installSubfolder`, `deleteArchive` |
| Folder off, install | `root`, `install`, `deleteArchive` |

> [!NOTE]
> `deleteArchiveAfterInstall` only matters when `installAfterDownload` is on. Without install,
> the helper does not send `deleteArchive`.

> [!IMPORTANT]
> `root: "games"` and `install: true` need `"$GAMES"` in the plugin's `fs` permission. Without it,
> the download fails with a permission error.

### Folder names

Every name in `subfolder` and `installSubfolder`, and every download `filename`, must work on
Linux and Windows. `downloadHints` builds safe names for you. Use `sanitizeFolderName(title)`
when you need one yourself:

| Step | Rule | Example in | Result |
|---|---|---|---|
| 1 | Remove forbidden characters: `< > : " \| ? *`, `/`, `\` and control characters | `Dead/Cells?` | `DeadCells` |
| 2 | Make spaces, tabs and new lines single spaces | `Hades \t II` | `Hades II` |
| 3 | Remove leading and trailing dots and spaces | `.hidden.` | `hidden` |
| 4 | Keep at most 200 bytes of UTF-8, whole characters only | 300 times `a` | 200 times `a` |
| 5 | Add `_` to a Windows device name | `CON`, `nul.txt` | `CON_`, `nul_.txt` |
| 6 | Use `game` when nothing is left | `<>:` | `game` |

The launcher checks names you send yourself with these rules:

| Rule | Details |
|---|---|
| One segment | No `/` or `\`, and no drive letters. Join folders with `/` in `subfolder`, such as `Team/Demo` |
| Allowed characters | No `< > : " \| ? *`. Spaces, dots inside the name, unicode and emoji are fine |
| End of name | Must not end with a dot or a space |
| Reserved names | Not `CON`, `PRN`, `AUX`, `NUL`, `COM1` to `COM9` or `LPT1` to `LPT9`, with or without an extension |
| Length | A name is at most 255 bytes. A whole `subfolder` path is at most 240 bytes |

The raw result fields are listed in [Protocol](protocol.md#sourcepreparedownload-result).

## List the user's games

A source can list every game the user owns, follows or bookmarks. The launcher reads the list
page by page and saves the games in the library. Use this for large lists. Use `source.search`
to browse a whole site.

Declare the capability and the card shape in `plugin.json`:

```json
{
  "contributes": {
    "sources": [
      { "id": "shop", "label": "Shop", "capabilities": ["browse", "listGames"], "cover": { "ratio": "4:3" } }
    ]
  }
}
```

Report it in `initialize` too: `listGames: true` in the source's capabilities.

### Request

The launcher sends `source.listGames`:

| Param | Type | Rule |
|---|---|---|
| `source` | string | The source id, such as `shop` |
| `scope` | string | Always `mine` for now |
| `cursor` | string | Missing on the first page. Otherwise the `nextCursor` of the last page |
| `limit` | integer | From 1 to 200. The launcher asks for 100 |

### Result

| Field | Type | Rule |
|---|---|---|
| `games` | array | Games in the same shape as `source.search` results. At most `limit` games |
| `nextCursor` | string | Leave it out on the last page |
| `total` | integer | Optional. The number of games, when the plugin knows it |

```json
{
  "games": [
    { "source": "shop", "sourceId": "1042", "url": "https://shop.example/g/1042", "title": "Example Game" }
  ],
  "nextCursor": "eyJvZmZzZXQiOjEwMH0",
  "total": 250
}
```

### Paging rules

| Rule | Why |
|---|---|
| Make each cursor an opaque string that works on its own | The launcher does not read it |
| Keep a cursor valid for the whole import, which can take minutes | The launcher asks for the next page only after the last one |
| Answer a bad cursor with an invalid params error (`-32602`) | The import stops and reports the error |
| Answer a missing key or sign-in with auth required (`-32008`) | The launcher can tell this apart from a real failure |
| Do not return the same `sourceId` twice in one import | Repeated games are counted more than once |
| Never return a cursor that leads back to the same page | The launcher keeps asking until there is no `nextCursor` |
| Answer each page quickly | The launcher waits for each page before it asks for the next one |
| Cache slow upstream pages yourself | Keep them in memory, or in `storage.set` with a time limit such as 10 minutes |
| Do not hold the whole list in memory for a huge account | Fetch and answer one page at a time |

> [!IMPORTANT]
> A bad `limit` or `scope` must return an invalid params error (`-32602`). Do not clamp it silently.

### Card shape

The source's `cover` sets the box of its cards in the library. `cover` is a ratio such as `"4:3"`:
whole numbers from 1 to 32 for each side, and a width to height from 0.25 to 4.

`tile` is the older way and still works. Use it only when `cover` is missing:

| `tile` | Cover ratio | Use it for |
|---|---|---|
| `poster` | 3:4 (default) | Tall cover art |
| `wide` | 16:9 | Banner-style cover art |
| `square` | 1:1 | Icons and square covers |

If a source sets both, `cover` wins.

The `card` field picks the game fields a card shows:

| Field | Default | Allowed values |
|---|---|---|
| `title` | `title` | `sourceId`, `title`, `version`, `developer`, `engine`, `status`, `updatedAt` |
| `subtitle` | `version` | The same list as `title` |
| `badges` | none | Any of `favorite`, `updateAvailable`, `installed`. Each one at most once |

Any other name fails the manifest check.

## Library actions

An action is a button the library shows for a source. Declare them in the source's `actions` list:

```json
{ "id": "sync", "label": "Sync", "icon": "sync", "method": "demo.sync", "scope": "library" }
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique inside the source. Lowercase letters, digits and dashes |
| `label` | yes | The text on the button |
| `icon` | no | A Material icon name, such as `sync` |
| `method` | yes | The plugin method to call, such as `demo.sync` |
| `scope` | no | `library` (default): shown in the sidebar. `game`: shown in the game detail |

A source can have up to 8 actions. A duplicate `id` or an unknown field fails the manifest check.

The launcher calls `method` with:

```json
{ "source": "demo", "action": "sync", "gameId": null }
```

`gameId` is the game id for a `game` action, and `null` for a `library` action. The plugin answers with:

| Field | Meaning |
|---|---|
| `message` | Short text the launcher shows in a toast |
| `refresh` | `true` makes the launcher reload the library list |

The launcher waits 30 seconds for an action. After that it stops waiting and shows an error.

## Browse with a sidebar

A source can offer a filter sidebar and a browse page. The library asks the plugin for one page of
games at a time. Browse results are for display only: the launcher does not save them.

Add the `browse:filters` capability and a `sidebar` to the source:

```json
{
  "contributes": {
    "sources": [
      {
        "id": "shop",
        "label": "Shop",
        "capabilities": ["browse", "browse:filters"],
        "tile": "wide",
        "sidebar": [
          { "type": "search", "id": "text", "placeholder": "Search titles" },
          { "type": "multi", "id": "tags", "label": "Tags", "dynamic": true, "searchable": true },
          {
            "type": "sort",
            "id": "sort",
            "orderable": true,
            "options": [{ "value": "title", "label": "Title" }],
            "default": { "value": "title", "order": "asc" }
          }
        ]
      }
    ]
  }
}
```

Report `"browse:filters": true` in the source's capabilities in `initialize`. A source with a `sidebar`
must have the `browse:filters` capability, and the other way round. A manifest with one and not the
other fails the check.

### Sidebar groups

The order in `sidebar` is the order on screen. Every group needs an `id`. The launcher sends the
values under that id.

| `type` | What the user sees | Fields | Value sent in `filters` |
|---|---|---|---|
| `search` | A text box | `id`, `placeholder` (optional) | None. The text goes in `query` |
| `toggles` | On and off rows | `id`, `options` (`value`, `label`, `icon?`) | The list of values that are on |
| `select` | One choice from a list | `id`, `label`, and `options` or `dynamic: true` | One value |
| `multi` | Several choices from a list | `id`, `label`, `dynamic: true`, `searchable?` | The list of chosen values |
| `sort` | A sort choice and direction | `id`, `options`, `orderable?`, `default?` | Not in `filters`. Sent as `sort` and `order` |

| Rule | Why |
|---|---|
| Group ids are lowercase letters, digits or dashes, unique per source | The launcher uses them as keys |
| Options have a `value` and a `label`. Values are unique in a group | Each choice has one value to send back |
| `dynamic` takes the choices from `source.listFilters`. Do not also list `options` | The list can be large, such as all tags |
| A `default` is only for a `sort` group, and its `value` must be one of its options | Sets the sort the library starts with |
| `order` is `asc` or `desc` | The direction of a sort |

A bad group, option or default fails the manifest check with the field name.

> [!NOTE]
> A `select` or `multi` group with the id `engine` or `tags` (or the label `Engine` or `Tags`) is
> filled from the games the user already owns, with their counts. The plugin is not asked for its
> choices. Engine names are stored under one known spelling (for example `renpy` and `Ren'Py` both
> store `Ren'Py`). An engine that is not known is stored as none. Picking tags shows the games that
> have all of them. A sidebar with no tags group gets an owned Tags group at the end.

### source.browse

The launcher sends `source.browse` for each page:

| Param | Type | Rule |
|---|---|---|
| `source` | string | The source id |
| `query` | string | Optional. The text from the search group |
| `filters` | object | Optional. Keys are group ids. Values are a string, a list of strings or a boolean |
| `sort` | string | Optional. The value of a sort option |
| `order` | string | Optional. `asc` or `desc` |
| `cursor` | string | Missing on the first page. Otherwise the `nextCursor` of the last page |
| `limit` | integer | From 1 to 100 |

The result has `games` (the same shape as `source.search` results), `nextCursor` (left out on the
last page) and `total` (optional, the number of games that match).

```json
{"jsonrpc":"2.0","id":4,"method":"source.browse","params":{"source":"shop","query":"space","filters":{"tags":["rpg"]},"sort":"title","order":"asc","limit":40}}
```

| Rule | Why |
|---|---|
| Ignore filter keys that are not known groups | The launcher may send a group this plugin does not use |
| A cursor works only with the same `query`, `filters`, `sort` and `order` it came from | Changed filters would skip or repeat games |
| Answer an unknown cursor with error `-32007` (`invalid_cursor`) | The launcher then shows "start again from the first page" |
| Answer a bad `limit`, `order` or `sort` with an invalid params error (`-32602`) | Do not clamp it silently |

### source.listFilters

The launcher sends `source.listFilters` to fill a `dynamic` group, such as the tag list. `query` is the
text typed in the group's search box.

| Param | Type | Rule |
|---|---|---|
| `source` | string | The source id |
| `group` | string | The id of a `dynamic` group |
| `query` | string | Optional. The text the person typed |
| `limit` | integer | From 1 to 200 |

The result is `options`: a list of `{ "value", "label", "count" }`. `count` is optional. It counts
the whole source, not the current filters.

| Method | The launcher waits for | After that |
|---|---|---|
| `source.browse` | 20 seconds | It stops waiting and returns an error |
| `source.listFilters` | 10 seconds | It stops waiting and returns an error |

The launcher does not retry a call by itself.

## Logging

Use the logger, never `console.log`. Standard output carries the protocol.

```ts
import { createLogger } from '@light-launcher/plugin-sdk/runtime';

const log = createLogger('demo-site');
log.info('search started');
```

| Rule | Details |
|---|---|
| Levels | `debug`, `info`, `warn`, `error` |
| Output | Written to stderr, with a timestamp and the category |
| Colors | Only on a terminal, and never when `NO_COLOR` is set |
| In a handler | `ctx.host.log(level, message, data?)` sends the line to the launcher, which shows it |

## Build the program

Compile the entry point with Bun. Put the output where the manifest says:

```bash
bun build --compile src/main.ts --outfile bin/linux-x64/demo-site
```

For Windows, cross-compile to a `.exe` file:

```bash
bun build --compile --target=bun-windows-x64 src/main.ts --outfile bin/windows-x64/demo-site.exe
```

Add an `entry` path to `plugin.json` only after its file exists. `llp pack` fails for a missing file.

## Test locally

Check the manifest, run the protocol test, then try it in the launcher:

```bash
llp validate
llp test
llp dev
```

| Command | What it checks |
|---|---|
| `validate` | `plugin.json` and the settings schema match the schema |
| `test` | The program for your OS starts, answers `initialize` and `source.parseRef`, and exits within 2 seconds after `shutdown` |
| `dev` | Links the folder in the launcher and runs your `build` script in watch mode |

`llp dev` runs `light-launcher plugin dev <dir>`. If the launcher is not on `PATH`, it prints that
command for you. The launcher restarts the plugin when its files change, so you do not pack or
install it again. Stop the watch with Ctrl+C. The build script must accept `--watch`. Without a
`build` script, `llp dev` only links the folder.

> [!TIP]
> `llp test` runs the program for your own OS and CPU. Build that binary first.

## Pack and sign

```bash
llp pack --out dist
llp sign dist/demo-site-0.1.0.llplugin --key keys/private.pem
```

`pack` writes `dist/demo-site-0.1.0.llplugin`. It checks the manifest, checks that every declared
file exists, and writes a `SHA256SUMS` file with a checksum for each file.

Packages without a `SIGNATURE` are unsigned. Users see a warning and must allow them. To sign
a package, create a key and add its public key to the launcher. The steps are in [Signing](signing.md).

## Publish on GitHub Releases

The launcher can check for updates from a GitHub repository. Add it to `plugin.json`:

```json
{ "repository": "github:owner/repo" }
```

Publish each version as a GitHub release:

| Part | Rule |
|---|---|
| Tag | The plugin version, such as `v2.1.0` |
| Package | Name the asset `<id>-<version>.llplugin`, for example `demo-site-2.1.0.llplugin` |
| Checksums | Optional. Attach `SHA256SUMS` with the line `<sha256>  <id>-<version>.llplugin` |
| Notes | The release body is shown as plain text on the plugin page |

The launcher reads the latest release. A release with no `.llplugin` asset does not offer an update.
Pre-releases are skipped unless the user enables them. Updates are always manual: the user presses
Update and confirms the permissions.

The installed manifest must keep naming the same repository. An update that names another
repository still installs, but the consent screen shows a warning.

Users install a package file with:

```bash
light-launcher plugin install demo-site-0.1.0.llplugin
```

## More

| Topic | Read it when you want to |
|---|---|
| [Manifest](manifest.md) | Know every field in `plugin.json`, the settings keywords and the source capabilities |
| [Protocol](protocol.md) | Know every message the launcher and plugin send, and every error code |
| [Signing](signing.md) | Create a trusted key, sign a package and rotate keys |
