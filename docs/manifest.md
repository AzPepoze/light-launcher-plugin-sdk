[Back to the README](../README.md)

# Manifest (plugin.json)

Every plugin has a `plugin.json` file at its root. The launcher reads it before it starts
the plugin. The file must match [schema/plugin.schema.json](../schema/plugin.schema.json).
Unknown keys are errors, so a typo shows up at once.

## Top-level fields

| Field | Type | Required | What it means |
|---|---|---|---|
| `id` | text | yes | Unique id. Lowercase letters, digits and dashes. 2 to 40 characters |
| `name` | text | yes | Name shown to users |
| `author` | text | no | Who wrote the plugin |
| `description` | text | no | What the plugin does, in a sentence or two |
| `homepage` | text | no | Web page for the plugin, such as its repository. Must start with `http://` or `https://` |
| `repository` | text | no | GitHub repository for the planned updater, in `github:owner/repo` form |
| `guide` | object | no | Setup guide shown on the plugin's page: an `intro`, numbered `steps` and optional `account` steps. See [Setup guide](#guide) |
| `version` | text | yes | Your plugin version, in [semver](https://semver.org) form, such as `1.0.0` |
| `apiVersion` | text | yes | Major protocol version you target. Today: `"1"` |
| `minHost` | text | yes | Oldest launcher version that can run the plugin, such as `2.0.0` |
| `entry` | object | yes | The program to start, one path per platform |
| `contributes` | object | yes | What the plugin adds to the launcher |
| `permissions` | object | yes | What the plugin may use |

## guide

`guide` tells the user how to set the plugin up. Every key is optional. `intro` is plain text.
A step `body` supports **bold** and `code`, and nothing else: no other Markdown and no HTML.
Use `code` only for UI names the reader must find, such as a button, tab or field name.

| Key | Type | Limit | What it means |
|---|---|---|---|
| `intro` | text | 600 characters | Shown above the steps |
| `steps` | list | 20 steps | Numbered steps. Each step has a `title` (required), a `body` and a `link` |
| `account` | object | | Holds its own `intro`, `actions` and `steps`, for signing in or linking an account |

A step `link` must start with `https://`.

Inside `account`, `intro` is text shown above the steps (600 characters). `actions` is a list
of up to 4 command ids. Each id must match an `id` in this plugin's own `contributes.commands`.
The Account tab shows one button per action; a button runs that command.

If the guide breaks a rule (including an `actions` id that is not a command of this plugin),
the launcher drops the guide and logs a warning. The plugin still loads.

```json
"guide": {
  "intro": "You need a demo account first.",
  "steps": [
    { "title": "Open the site", "body": "Go to the demo site and sign up.", "link": "https://demo-site.test" },
    { "title": "Copy your key", "body": "Paste it into the settings form." }
  ]
}
```

With account actions (the command `import-key` must exist in `contributes.commands`):

```json
"guide": {
  "account": {
    "intro": "If the demo app is installed, press Import key first.",
    "actions": ["import-key"],
    "steps": [{ "title": "Paste it here", "body": "Paste the key into the settings form." }]
  }
}
```

## entry

Map each platform to a file inside the package. Keys: `linux-x64`, `linux-arm64`,
`windows-x64`, `windows-arm64`, `mac-x64`, `mac-arm64`.

```json
"entry": {
  "linux-x64": "bin/linux-x64/my-plugin",
  "windows-x64": "bin/windows-x64/my-plugin.exe"
}
```

> [!IMPORTANT]
> Paths are relative to the package root. They cannot start with `/` or contain `..`.
> `llp pack` fails if a declared file is missing.

## contributes

| Key | What it adds | Shape |
|---|---|---|
| `sources` | A game source: search, fetch, files, updates | `{ id, label, tile?, cover?, card?, actions?, sidebar?, capabilities[] }` |
| `settings` | A settings form, built from a JSON Schema file | `{ "$ref": "settings.schema.json" }` |
| `commands` | An action in the command palette | `{ id, label, method? }` |

### settings

`contributes.settings.$ref` names a JSON Schema file inside the package, such as
`settings.schema.json`. The launcher draws one field per top-level property. The file must
match [schema/settings.schema.json](../schema/settings.schema.json). Every property needs a
`title` and a `default`; `llp validate` checks both.

The top level must be an object. `properties` holds the fields, `required` lists the fields
the user must fill, and `additionalProperties` may only be `false`.

Supported field types: `string`, `number`, `integer`, `boolean` and `array`. The UI does not
draw nested objects, so keep every field at the top level.

| Keyword | Applies to | What it does |
|---|---|---|
| `title` | every field | Label shown in the form. Required |
| `description` | every field | Help text under the field |
| `x-ll-help` | every field | Longer help text. The form shows it behind a (?) button. Optional |
| `default` | every field | Starting value. Required |
| `examples` | every field | Example values |
| `enum` | string, number, integer, boolean | The allowed values |
| `minimum`, `maximum` | number, integer | Smallest and largest value |
| `minLength`, `maxLength` | string | Length limits |
| `items` | array | The item type: `{ "type": "string" }` or `{ "enum": [...] }`. Required |
| `minItems`, `maxItems` | array | Number of items |
| `uniqueItems` | array | `true` when items must not repeat |
| `required` | top level | Names of the fields the user must fill |
| `additionalProperties` | top level | Only `false` is supported |

The extensions below are optional. See [Writing a plugin](writing-a-plugin.md#settings) for an example.

| Extension | Type | What it does |
|---|---|---|
| `x-ll-group` | string | Fields with the same group are drawn together |
| `x-ll-widget` | `"folder"` or `"file"` | Adds a folder or file picker. String fields only |
| `x-ll-advanced` | `true` | Hides the field under advanced settings |

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["baseUrl"],
  "properties": {
    "baseUrl": { "type": "string", "title": "Base URL", "default": "https://example.test" },
    "browseFolder": { "type": "string", "title": "Folder", "default": "", "x-ll-widget": "folder" },
    "useProxy": { "type": "boolean", "title": "Use a proxy", "default": false, "x-ll-advanced": true }
  }
}
```

> [!IMPORTANT]
> The plugin is not restarted when settings change. Read them on each call with
> `ctx.host.settings.get()`. See [Protocol](protocol.md#settingschanged).

### Saving

| Event | What happens |
|---|---|
| User clicks Save | The launcher checks every value. Each bad field gets its own message. If any field is bad, nothing is saved |
| Save succeeds | The settings file is replaced in one step. A crash during the save keeps the old file |
| Plugin calls `settings.get` | It gets the saved values, with the schema `default` for each key that is not saved |
| Save succeeds, plugin runs | The plugin gets `settings.changed` with the new values. See [Protocol](protocol.md#settingschanged) |

### commands

| Field | Required | What it means |
|---|---|---|
| `id` | yes | Lowercase letters, digits and dashes |
| `label` | yes | Text shown in the command palette |
| `method` | no | The plugin method that runs the command, such as `demo-site.importKey` |

When the user runs a command, the launcher calls its `method`. A method name is two parts
joined by a dot: a lowercase prefix, then letters and digits. By convention the prefix is
the plugin id. The schema checks only the shape. The plugin answers the method like any
other. See [Plugin-defined methods](protocol.md#plugin-defined-methods).

```json
"commands": [{ "id": "import-key", "label": "Import key", "method": "demo-site.importKey" }]
```

Source capabilities:

| Capability | The launcher may call |
|---|---|
| `browse` | `source.search`, `source.fetchGame` |
| `browse:filters` | `source.browse`, `source.listFilters`. Needs a `sidebar`. See [Sidebar](#sidebar) |
| `auth` | `source.authStatus`, `source.setCredential`, `source.clearCredential` |
| `updateCheck` | `source.checkUpdate` |
| `resolveFiles` | `source.resolveFiles`, `source.prepareDownload` |
| `sync:games` | `source.sync`, which returns an array of games |
| `sync:index` | `source.sync`, which returns a status object: `count`, `syncedAt`, `running` |
| `listGames` | `source.listGames`, the games the user owns, follows or bookmarks. See [Protocol](protocol.md#sourcelistgames) |

Card shape: see [Card and cover](#card-and-cover).

> [!IMPORTANT]
> Declare `sync:games` or `sync:index`, never both. The two names tell the launcher what
> `source.sync` returns. See [Protocol](protocol.md#sourcesync-result).

```json
"sources": [{ "id": "demo", "label": "Demo", "capabilities": ["browse", "auth", "sync:index"] }]
```

### Card and cover

`cover` sets the box of each card in the library. It is a ratio such as `"4:3"`: whole numbers
from 1 to 32 for each side, and a width to height from 0.25 to 4.

```json
"cover": { "ratio": "4:3" }
```

`tile` is the older way and still works. Use it only when `cover` is missing:

| `tile` | Cover ratio | Use it for |
|---|---|---|
| `poster` | 3:4 (default) | Tall cover art |
| `wide` | 16:9 | Banner-style cover art |
| `square` | 1:1 | Icons and square covers |

If a source sets both, `cover` wins.

`card` picks the game fields a card shows:

| Field | Default | Allowed values |
|---|---|---|
| `title` | `title` | `sourceId`, `title`, `version`, `developer`, `engine`, `status`, `updatedAt` |
| `subtitle` | `version` | The same list as `title` |
| `badges` | none | Any of `favorite`, `updateAvailable`, `installed`. Each one at most once |

Any other name fails the manifest check.

### Sidebar

A filter sidebar and a browse page need both `browse:filters` and a `sidebar`. A source with one
and not the other fails the check. The order in `sidebar` is the order on screen. Every group needs an
`id`, and the launcher sends the values under that id.

```json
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
```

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

The launcher's requests for these groups are in [Protocol](protocol.md#sourcebrowse).

### Actions

An action is a button the library shows for a source. Up to 8 per source. Ids must be unique
inside the source, and a duplicate id or an unknown field fails the manifest check.

```json
"actions": [{ "id": "sync", "label": "Sync", "icon": "sync", "method": "demo.sync", "scope": "library" }]
```

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Unique inside the source. Lowercase letters, digits and dashes |
| `label` | yes | The text on the button |
| `icon` | no | A Material icon name, such as `sync` |
| `method` | yes | The plugin method to call, such as `demo.sync` |
| `scope` | no | `library` (default): shown in the sidebar. `game`: shown in the game detail |

The launcher calls `method` with `{ "source": "demo", "action": "sync", "gameId": null }`. `gameId`
is the game id for a `game` action, and `null` for a `library` action. The plugin answers with:

| Field | Meaning |
|---|---|
| `message` | Short text the launcher shows in a toast |
| `refresh` | `true` makes the launcher reload the library list |

The launcher waits 30 seconds for an action. After that it stops waiting and shows an error.

## permissions

| Field | Type | What it allows |
|---|---|---|
| `network` | list of hosts | Requests to these hosts. Use `*.example.com` for subdomains |
| `fs` | list of folder names | Access to named folders. See the table below |
| `secrets` | yes or no | Store and read secrets in the system keyring |
| `browser` | yes or no | Open the browser and capture a download link |
| `exec` | yes or no | Start other programs |

### fs folder names

| Name | Folder |
|---|---|
| `$GAMES` | The games folder |
| `$DOWNLOADS` | The downloads folder |
| `$DATA` | The launcher's data folder |
| `$APPDATA_<NAME>` | The data folder of another app, such as `$APPDATA_ITCH` |

> [!IMPORTANT]
> The launcher maps only these names. Any other name is refused, so a name such as
> `$ITCH_APP_DATA` must be written as `$APPDATA_ITCH`.

> [!WARNING]
> The launcher blocks what goes through its services. A plugin that opens its own sockets
> is not blocked by the launcher. Only install plugins you trust.

## Example

```json
{
  "id": "demo-site",
  "name": "Demo Site",
  "version": "0.1.0",
  "apiVersion": "1",
  "minHost": "2.0.0",
  "entry": { "linux-x64": "bin/linux-x64/demo-site" },
  "contributes": {
    "sources": [{ "id": "demo", "label": "Demo", "capabilities": ["browse"] }],
    "settings": { "$ref": "settings.schema.json" }
  },
  "permissions": { "network": ["demo.example"], "fs": [], "secrets": false, "browser": false, "exec": false }
}
```

Check a file with `llp validate`.
