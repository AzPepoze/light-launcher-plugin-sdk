import { describe, expect, test } from 'bun:test';
import {
  classifyLink,
  cookiePairs,
  fetchTransport,
  guessFilename,
  HttpClient,
  HttpError,
  hostTransport,
  isNewer,
  matchHost,
  parseSize,
  platformOf,
  problemForStatus,
  sameVersion,
  versionFromText,
} from '../src/helpers';
import type { HostClient } from '../src/runtime/host-client';
import type { HttpRequestParams, HttpRequestResult } from '../src/types/methods';
import { ErrorCode, RpcFailure } from '../src/types/protocol';

describe('version', () => {
  test('isNewer compares numbers part by part', () => {
    expect(isNewer('0.8.1', '0.7')).toBe(true);
    expect(isNewer('1.10', '1.9')).toBe(true);
    expect(isNewer('1.0.2', '1.0.1')).toBe(true);
    expect(isNewer('1.0.1', '1.0.1')).toBe(false);
    expect(isNewer('1.0.1', null)).toBe(true);
  });

  test('treats trailing zeros and the v prefix as the same version', () => {
    expect(sameVersion('0.7', 'v0.7.0')).toBe(true);
    expect(sameVersion('0.7', '0.8')).toBe(false);
  });

  test('reads a version out of free text, skipping years', () => {
    expect(versionFromText('My Game Version 1.4.2 Win')).toBe('1.4.2');
    expect(versionFromText('Released 2024')).toBeNull();
  });
});

describe('size helper', () => {
  test('parses sizes with decimal and binary units', () => {
    expect(parseSize('1.5 GB')).toBe(1_500_000_000);
    expect(parseSize('512 MiB')).toBe(512 * 1024 * 1024);
    expect(parseSize('1,234.5 MB')).toBe(1_234_500_000);
    expect(parseSize('no size here')).toBeNull();
  });
});

describe('link classification', () => {
  test('a mapped host is a mirror, and its label names the platform', () => {
    const info = classifyLink({
      url: 'https://pixeldrain.com/u/xyz',
      label: 'Build Win',
      hosts: { 'pixeldrain.com': 'mirror' },
      baseUrl: 'https://forum.test/',
    });
    expect(info).toMatchObject({ kind: 'mirror', platform: 'windows', requiresAuth: false });
  });

  test('an unknown host only counts when the link looks like a binary', () => {
    const base = { baseUrl: 'https://forum.test/' };
    expect(classifyLink({ url: 'https://unknown.test/page.html', label: 'read', ...base })).toBeNull();
    expect(classifyLink({ url: 'https://unknown.test/game.zip', ...base })?.kind).toBe('external');
  });

  test('a host listed as an attachment host requires auth', () => {
    const info = classifyLink({
      url: 'https://attachments.test/1.zip',
      baseUrl: 'https://forum.test/',
      knownAttachmentHosts: ['attachments.test'],
    });
    expect(info).toMatchObject({ kind: 'attachment', requiresAuth: true });
  });

  test('the longest host key wins', () => {
    expect(matchHost('cdn.files.test', { 'test': 'external', 'files.test': 'mirror' })).toEqual({ kind: 'mirror' });
  });

  test('platform typos are recognised', () => {
    expect(platformOf('Andorid build')).toBe('android');
    expect(platformOf('nothing')).toBe('unknown');
  });

  test('guessFilename removes unsafe characters', () => {
    const link = { url: 'x', host: 'h', label: 'x', kind: 'mirror' as const, platform: 'unknown' as const, filename: null, requiresAuth: false };
    expect(guessFilename(link, 'abc')).toBe('h-abc');
  });
});

describe('http client', () => {
  function fakeHost(respond: (params: HttpRequestParams) => Partial<HttpRequestResult>) {
    const calls: HttpRequestParams[] = [];
    const host = {
      http: {
        request: async (params: HttpRequestParams): Promise<HttpRequestResult> => {
          calls.push(params);
          return { status: 200, url: params.url, text: '{"ok":true}', headers: {}, notModified: false, ...respond(params) };
        },
      },
    } as unknown as HostClient;
    return { host, calls };
  }

  test('routes every request through the host http.request service', async () => {
    const { host, calls } = fakeHost(() => ({}));
    const client = new HttpClient(hostTransport(host));
    await client.request('https://forum.test/thread');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://forum.test/thread');
    expect(calls[0].headers?.['User-Agent']).toContain('Mozilla');
  });

  test('json parses the body', async () => {
    const { host } = fakeHost(() => ({}));
    const client = new HttpClient(hostTransport(host));
    expect(await client.json<{ ok: boolean }>('https://api.test/x')).toEqual({ ok: true });
  });

  test('the local fetch transport maps 429 to a rate-limit error', async () => {
    const fakeFetch = (async () => new Response('slow down', { status: 429 })) as unknown as typeof fetch;
    const client = new HttpClient(fetchTransport(fakeFetch));
    const err = await client.request('https://site.test/').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(RpcFailure);
    expect((err as RpcFailure).code).toBe(ErrorCode.RateLimited);
  });

  test('throwOnError throws HttpError with the status, url and body start', async () => {
    const { host } = fakeHost(() => ({ status: 500, text: 'boom' }));
    const client = new HttpClient(hostTransport(host));
    const err = await client.request('https://api.test/x', { throwOnError: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toBeInstanceOf(RpcFailure);
    expect(err).toMatchObject({ status: 500, url: 'https://api.test/x', bodySnippet: 'boom', code: ErrorCode.RemoteError });
  });

  test('throwOnError lets a 304 through and maps 429 to a rate-limit code', async () => {
    const { host } = fakeHost((params) =>
      params.url.endsWith('/cached') ? { status: 304, text: '', notModified: true } : { status: 429 },
    );
    const client = new HttpClient(hostTransport(host));
    expect((await client.request('https://api.test/cached', { throwOnError: true })).notModified).toBe(true);
    const err = await client.request('https://api.test/x', { throwOnError: true }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429, code: ErrorCode.RateLimited });
  });

  test('without throwOnError a failed status is returned as a result', async () => {
    const { host } = fakeHost(() => ({ status: 404, text: 'gone' }));
    const client = new HttpClient(hostTransport(host));
    expect((await client.request('https://api.test/x')).status).toBe(404);
  });

  test('json keeps the status when the call fails', async () => {
    const { host } = fakeHost(() => ({ status: 403, text: '{"error":"no"}' }));
    const client = new HttpClient(hostTransport(host));
    const err = await client.json('https://api.test/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 403, bodySnippet: '{"error":"no"}' });
  });

  test('json keeps the status when the body is not JSON', async () => {
    const { host } = fakeHost(() => ({ status: 200, text: '<html>maintenance</html>' }));
    const client = new HttpClient(hostTransport(host));
    const err = await client.json('https://api.test/x').catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 200, message: 'invalid JSON from https://api.test/x' });
    expect(err).toBeInstanceOf(HttpError);
  });

  test('defaultHeaders such as a cookie go out with every request, and per-request headers win', async () => {
    const { host, calls } = fakeHost(() => ({}));
    const client = new HttpClient(hostTransport(host), { defaultHeaders: { Cookie: 'session=1' } });
    await client.request('https://forum.test/a');
    await client.request('https://forum.test/b', { headers: { Cookie: 'session=2' } });
    expect(calls[0].headers?.Cookie).toBe('session=1');
    expect(calls[1].headers?.Cookie).toBe('session=2');
  });

  test('maxBodyBytes applies unless a request sets its own maxBytes', async () => {
    const { host, calls } = fakeHost(() => ({}));
    const client = new HttpClient(hostTransport(host), { maxBodyBytes: 1000 });
    await client.request('https://files.test/a');
    await client.request('https://files.test/b', { maxBytes: 50 });
    expect(calls[0].maxBytes).toBe(1000);
    expect(calls[1].maxBytes).toBe(50);
  });
});

describe('problemForStatus', () => {
  test('401 and 403 ask for an account', () => {
    for (const status of [401, 403]) {
      expect(problemForStatus(status, 'F95')).toMatchObject({
        code: ErrorCode.AuthRequired,
        message: `F95 refused the request (HTTP ${status}).`,
        data: { reason: 'auth_required', action: 'openAccount' },
      });
    }
  });

  test('404 is not_found with no action', () => {
    const problem = problemForStatus(404, 'itch.io');
    expect(problem.message).toBe('itch.io has no page at this link.');
    expect(problem.data).toEqual({ reason: 'not_found' });
  });

  test('429 is rate_limited and retries', () => {
    expect(problemForStatus(429, 'F95')).toMatchObject({
      code: ErrorCode.RateLimited,
      data: { reason: 'rate_limited', action: 'retry' },
    });
  });

  test('other statuses are remote_error and retry', () => {
    expect(problemForStatus(503, 'F95')).toMatchObject({
      message: 'F95 answered with HTTP 503.',
      data: { reason: 'remote_error', action: 'retry' },
    });
  });
});

describe('cookiePairs', () => {
  test('parses name=value pairs and trims them', () => {
    expect(cookiePairs('a=1; b = 2 ;c=3')).toEqual([
      { name: 'a', value: '1' },
      { name: 'b', value: '2' },
      { name: 'c', value: '3' },
    ]);
  });

  test('keeps = inside a value', () => {
    expect(cookiePairs('xf_user=a=b')).toEqual([{ name: 'xf_user', value: 'a=b' }]);
  });

  test('skips parts without a name, a value or an = sign', () => {
    expect(cookiePairs('novalue; =orphan; empty=; ; ok=1')).toEqual([{ name: 'ok', value: '1' }]);
  });

  test('empty header gives no pairs', () => {
    expect(cookiePairs('')).toEqual([]);
  });
});
