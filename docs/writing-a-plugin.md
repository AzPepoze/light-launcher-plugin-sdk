[Back to the README](../README.md)

# Writing a plugin

A plugin is a separate program. The launcher starts it, sends it messages, and shows the results. A source plugin adds a website or service: the launcher can search it, read games from it, and download their files. This guide builds a small one, step by step. Field lists are in [Manifest](manifest.md), [Protocol](protocol.md) and [Signing](signing.md).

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

To link a local SDK checkout, see [the README](../README.md#install).

## Write the manifest

`plugin.json` names the plugin and lists what it adds:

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
| `id` | Unique. Lowercase letters, digits and dashes |
| `apiVersion` | The protocol major version. Use `"1"` |
| `minHost` | The oldest launcher that can run the plugin |
| `permissions` | What the plugin may use. See [Declare what you use](#declare-what-you-use) |

All fields: [Manifest, top-level fields](manifest.md#top-level-fields).

## Write the handlers

Each handler answers one message from the launcher. It gets the `params` and a `ctx`. The
`ctx.host` object calls the launcher's services.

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
| Log with `ctx.host.log(level, message)` | Standard output carries the protocol. A stray `console.log` breaks the connection |
| Read settings on each call with `ctx.host.settings.get()` | The launcher does not restart the plugin when settings change |

To check params against the protocol schema, pass `servePlugin(handlers, undefined, {}, { validateParams: true })`.
A bad request gets error `-32602`, and the handler does not run.

## Declare what you use

Every host call must be allowed in `plugin.json`. Add the host to `permissions.network`:

```json
"permissions": { "network": ["demo.example"], "fs": [], "secrets": false, "browser": false, "exec": false }
```

A call to a host that is not listed fails with error `-32001`. Which service needs which
permission: [Protocol, plugin services](protocol.md#plugin-services). Folder names for `fs`:
[Manifest, fs folder names](manifest.md#fs-folder-names).

> [!WARNING]
> The launcher checks only what goes through its services. Only install plugins you trust.

## Save state

The launcher can stop a plugin at any idle time. Save what must survive with `storage.set`, or in
the `dataDir` folder that `initialize` sends. Timing: [Protocol, timeouts](protocol.md#cancel-and-timeouts).

## Use the helpers

The helpers wrap the host calls, so your code reads like normal code:

```ts
import { HttpClient, hostTransport, load } from '@light-launcher/plugin-sdk/helpers';

const http = new HttpClient(hostTransport(ctx.host));
const page = await http.request('https://demo.example/game/42');
const doc = load(page.text);
const title = doc('h1').text().trim();
```

The full helper list, HTTP options and error types are in [Protocol, SDK helpers](protocol.md#sdk-helpers).

## Use a source provider

A source with search, files and updates has many `source.*` handlers. Put them in one class
that implements `SourceProvider`, then map it with `sourceHandlers`:

```ts
import { servePlugin, sourceHandlers, type SourceProvider } from '@light-launcher/plugin-sdk/runtime';

const provider: SourceProvider = new DemoProvider(); // your class

await servePlugin({
  initialize: () => ({ pluginVersion: '0.1.0', capabilities: { demo: provider.capabilities } }),
  ...sourceHandlers(provider, 'demo'),
});
```

The required and optional methods are listed in [Protocol, SourceProvider](protocol.md#sourceprovider).

## List the user's games

A source can list every game the user owns, follows or bookmarks. Use `source.search` to browse a whole site.

1. Declare the capability and the card shape in `plugin.json`:

```json
{
  "contributes": {
    "sources": [
      { "id": "shop", "label": "Shop", "capabilities": ["browse", "listGames"], "cover": { "ratio": "4:3" } }
    ]
  }
}
```

2. Report `listGames: true` in the source's capabilities in `initialize`.
3. Implement `listGames(params)` in the provider. Return one page of `games`, and a `nextCursor`
   on every page except the last.

The request, result and paging rules are in [Protocol, source.listGames](protocol.md#sourcelistgames).
Card shapes are in [Manifest, card and cover](manifest.md#card-and-cover).

## Settings

Point `contributes.settings` at a schema file in the package:

```json
"contributes": { "settings": { "$ref": "settings.schema.json" } }
```

The launcher draws one field per top-level property. Each field needs a `title` and a `default`:

```json
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "baseUrl": { "type": "string", "title": "Base URL", "default": "https://example.test", "x-ll-group": "Site" },
    "browseFolder": { "type": "string", "title": "Folder", "default": "", "x-ll-widget": "folder" }
  }
}
```

Read the values on each call with `ctx.host.settings.get()`:

```ts
const settings = await ctx.host.settings.get();
const baseUrl = String(settings.baseUrl ?? 'https://example.test');
```

A save with a bad value is refused as a whole. The plugin is not restarted, and a running request can
listen with `ctx.onSettingsChanged(handler)`. Rules: [Manifest, settings](manifest.md#settings),
[Manifest, saving](manifest.md#saving) and [Protocol, settings.changed](protocol.md#settingschanged).

## Sign in

If your source needs a cookie or an API key, let the user type it in the launcher. The launcher
calls `source.setCredential` with the value. The plugin checks it, then stores it:

```ts
'source.setCredential': async (params, ctx) => {
  const ok = await checkKey(params.value);
  if (!ok) return { status: 'invalid', message: 'The key was rejected' };
  await ctx.host.secrets.set('apiKey', params.value);
  return { status: 'ok' };
},
```

Read it later with `ctx.host.secrets.get('apiKey')`, or `cachedSecret(ctx.host, 'apiKey')` to keep it
for the life of the process. `ctx.host.secrets.delete('apiKey')` runs when the user clears it.

> [!WARNING]
> The launcher never sends a credential in `initialize`. Your plugin must ask for it with
> `secrets.get`. The manifest needs `"secrets": true`.

To show sign-in steps on the plugin page, add a `guide` block ([Manifest, guide](manifest.md#guide)).
Messages: [Protocol, Credentials](protocol.md#credentials).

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

`reason` sets the error code, `message` is the text shown, `hint` holds guidance, and `action` picks the
button (`openAccount`, `openSettings`, `retry` or `openUrl`). Codes and actions: [Protocol, source errors](protocol.md#source-errors).
`problemForStatus(status, label)` turns a failed HTTP status into a `SourceError`.

> [!IMPORTANT]
> `message` is one short sentence. Put guidance in `hint`. Never write numbered fix steps
> such as "To fix: 1) ... 2) ..." in `message`.

## Open a page signed in

To open a page in the browser with saved login cookies, pass them to `ctx.host.browser.assist`.
Each cookie needs `name`, `value` and a bare `domain` such as `example.com`. The manifest needs `"browser": true`.

```ts
import { cachedSecret } from '@light-launcher/plugin-sdk/runtime';
import { SourceError } from '@light-launcher/plugin-sdk/types';

const session = await cachedSecret(ctx.host, 'session');
if (session === null) {
  throw new SourceError({ reason: 'auth_required', message: 'Sign in first.', action: 'openAccount' });
}
const captured = await ctx.host.browser.assist({
  url: 'https://example.com/dl/123',
  cookies: [{ name: 'session', value: session, domain: 'example.com' }],
});
```

The result has `capturedUrl` (the download link, or `null`). Fields: [Protocol, browser.assist](protocol.md#browserassist).

## Logging

Use a logger, never `console.log`. Standard output carries the protocol.

```ts
import { createLogger } from '@light-launcher/plugin-sdk/runtime';

const log = createLogger('demo-site');
log.info('search started');
```

Levels, colors and output rules are in [Protocol, logger](protocol.md#logger).

## Build the program

Compile the entry point with Bun. Put the output where the manifest's `entry` says:

```bash
bun build --compile src/main.ts --outfile bin/linux-x64/demo-site
```

For Windows, add `--target=bun-windows-x64` and a `.exe` output name.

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

`llp dev` restarts the plugin when its files change. Stop it with Ctrl+C. The `build` script must accept
`--watch`. Without a `build` script, `llp dev` only links the folder.

> [!TIP]
> `llp test` runs the program for your own OS and CPU. Build that binary first.

## Pack and sign

```bash
llp pack --out dist
llp sign dist/demo-site-0.1.0.llplugin --key keys/private.pem
```

`pack` writes `dist/demo-site-0.1.0.llplugin` and a `SHA256SUMS` file. Unsigned packages show users a
warning. Key steps: [Signing](signing.md).

## Let people install it from source

Push the plugin folder to a Git repository. The launcher can build it, so you do not need a release:

```bash
light-launcher plugin install https://github.com/<owner>/<repo> --allow-unsigned
```

People can also drop the repository folder onto the Plugins page.

| The repository needs | Why |
|---|---|
| `plugin.json` and `package.json` in the top folder | Marks it as plugin source |
| A `build:linux` or `build:windows` script, or `build` | The launcher runs the one for its system, or `build` |
| An SDK dependency that works on any computer | Use the GitHub address, not a local link |
| A new `version` for each update | The launcher skips a version it already has |

The build must write the program named in `entry`. Only `plugin.json`, the program, the settings schema, `icon.png`, `README.md`, `LICENSE`, and the `bin` and `ui` folders are installed.

## Publish on GitHub Releases

The launcher can check for updates from a GitHub repository. Add it to `plugin.json`:

```json
{ "repository": "github:owner/repo" }
```

Publish each version as a GitHub release:

- Tag the release with the plugin version, such as `v2.1.0`.
- Name the asset `<id>-<version>.llplugin`, such as `demo-site-2.1.0.llplugin`.
- Pre-releases are skipped unless the user enables them. Updates are always manual.

Users install a package file with:

```bash
light-launcher plugin install demo-site-0.1.0.llplugin
```

## More

| Topic | Read it when you want to |
|---|---|
| [Manifest](manifest.md) | Know every field in `plugin.json`, the settings keywords, the sidebar and the actions |
| [Protocol](protocol.md) | Know every message the launcher and plugin send, the timeouts and every error code |
| [Signing](signing.md) | Create a trusted key, sign a package and rotate keys |
