# Changelog

## 0.2.0

### Breaking

- Every `source.*` handler must throw `SourceError`. A plain error from a `source.*` handler is sent
  as reason `internal`. Protocol errors (method not found, invalid request, parse error) are unchanged.
- `ErrorCode.NotFound` (-32009) is new. It maps to reason `not_found`.

### Added

- `SourceError` with `reason`, `message`, `hint`, `action` and `url`. It serializes as `error.data`.
- Types `SourceReason`, `SourceProblemAction`, `SourceProblemData` and the `REASON_CODES` table.
- Actions: `openAccount`, `openSettings`, `retry` and `openUrl`. `openUrl` needs an `https://` url.
- `browser.assist` takes optional `cookies` (type `AssistCookie`: `name`, `value`, `domain`, `path?`), so the window opens signed in.
  The helper throws `TypeError` for an empty name or value, a `domain` with `://`, or a non-string `path`.
- `problemForStatus(status, label)` helper: maps a failed HTTP status to a `SourceError`.
- `cookiePairs(header)` helper: parses a `name=value; ...` Cookie header into pairs.
