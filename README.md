# Light Launcher plugin SDK

The SDK helps you build plugins for Light Launcher. A plugin is a separate program. The launcher
starts it, sends it messages, and stops it when it is not needed.

Package: `@light-launcher/plugin-sdk` (TypeScript, runs on Bun).

## What you need

- [Bun](https://bun.sh)
- Light Launcher, to test your plugin

## Install

The package is not on npm yet. Link a local checkout of this repo:

```bash
# in the SDK folder, once
bun install
bun link

# in your plugin folder
bun link @light-launcher/plugin-sdk
```

After the first release, run `bun add @light-launcher/plugin-sdk` instead.

> [!IMPORTANT]
> After you change the SDK, run `bun install` in each plugin folder that uses it. Bun copies a
> linked package into `node_modules`, so the plugin keeps the old copy until you install again.

## A small plugin

This plugin answers a search with no games. It compiles against the current API.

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
    ctx.host.log('info', `search: ${params.query ?? ''}`);
    return { games: [] };
  },
  'source.parseRef': () => null,
};

await servePlugin(handlers);
```

## Next steps

Create a full plugin with the `llp` command. It is installed with the package. From a checkout,
run `bun src/cli/llp.ts` instead.

```bash
llp init my-plugin
cd my-plugin
llp validate
llp dev
```

## More

| Topic | Read it when you want to |
|---|---|
| [Writing a plugin](docs/writing-a-plugin.md) | Build a source plugin step by step: manifest, handlers, lists, sidebar, settings, downloads, errors, testing and publishing |
| [Manifest](docs/manifest.md) | Look up every field in `plugin.json`, the settings keywords and the source capabilities |
| [Protocol](docs/protocol.md) | Look up every message the launcher and plugin send, and every error code |
| [Signing](docs/signing.md) | Create a trusted key, sign a package and add the key to the launcher |
| [Changelog](CHANGELOG.md) | See what changed in each SDK version |
| [Contributing](docs/contributing.md) | Work on the SDK itself: tests, typecheck and release |
