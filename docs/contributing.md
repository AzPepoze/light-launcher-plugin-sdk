[Back to the README](../README.md)

# Contributing

For people who change the SDK. To write a plugin, read [Writing a plugin](writing-a-plugin.md).

## Layout

| Path | What it holds |
|---|---|
| `src/types/` | Types that match the schemas: manifest, protocol, methods |
| `src/runtime/` | `servePlugin`, the RPC peer, the host client, `sourceHandlers`, the logger |
| `src/helpers/` | HTTP client, HTML, versions, links, cookies, settings readers |
| `src/downloads/` | Download hints and folder-name rules |
| `src/schema/` | Manifest and params checks |
| `src/cli/` | The `llp` command: `init`, `validate`, `test`, `dev`, `pack`, `keygen`, `sign` |
| `schema/` | JSON Schema files for the manifest, the messages and settings |
| `templates/plugin/` | The starter plugin that `llp init` copies |

## Commands

```bash
bun install               # install dependencies
bun test                  # run the tests
bun run typecheck         # check the types
bun src/cli/llp.ts help   # list the CLI commands
```

## Release

The package publishes to npm from a version tag. `.github/workflows/publish.yml` runs on each
`v*` tag. It runs `bun install --frozen-lockfile`, `bun test`, `bun run typecheck`, then
`npm publish --access public --provenance`. It uses the `NPM_TOKEN` repository secret.

1. Bump `version` in `package.json`.
2. Push a matching tag, such as `v0.2.1`.
3. Check the tarball first with `npm pack --dry-run`.
