import { describe, expect, test } from 'bun:test';
import { createHostClient, type HostTransport } from '../src/runtime/host-client';

// ============================
// Helpers
// ============================

function recordingHost() {
  const sent: { method: string; params: unknown }[] = [];
  const transport: HostTransport = {
    request: async <R>(method: string, params?: unknown): Promise<R> => {
      sent.push({ method, params });
      return { capturedUrl: null } as R;
    },
    notify: () => {},
  };
  return { host: createHostClient(transport), sent };
}

function assistWith(cookies: unknown) {
  const { host } = recordingHost();
  return host.browser.assist({ url: 'https://example.com/dl', cookies } as never);
}

const VALID = { name: 'session', value: 'abc', domain: 'example.com' };

// ============================
// Tests
// ============================

describe('browser.assist cookies: serialization', () => {
  test('a cookie with no path is sent with path "/"', async () => {
    const { host, sent } = recordingHost();
    await host.browser.assist({ url: 'https://example.com/dl', cookies: [VALID] });
    expect(sent[0]).toEqual({
      method: 'browser.assist',
      params: {
        url: 'https://example.com/dl',
        cookies: [{ name: 'session', value: 'abc', domain: 'example.com', path: '/' }],
      },
    });
  });

  test('a given path is kept, and other params pass through', async () => {
    const { host, sent } = recordingHost();
    await host.browser.assist({
      url: 'https://example.com/dl',
      token: 'job-1',
      timeoutMs: 5000,
      cookies: [{ ...VALID, path: '/files' }],
    });
    expect(sent[0].params).toEqual({
      url: 'https://example.com/dl',
      token: 'job-1',
      timeoutMs: 5000,
      cookies: [{ name: 'session', value: 'abc', domain: 'example.com', path: '/files' }],
    });
  });

  test('without cookies the params are sent unchanged, with no cookies key', async () => {
    const { host, sent } = recordingHost();
    await host.browser.assist({ url: 'https://example.com/dl' });
    expect(sent[0].params).toEqual({ url: 'https://example.com/dl' });
    expect(Object.keys(sent[0].params as object)).toEqual(['url']);
  });

  test('an empty cookies array is sent as an empty array', async () => {
    const { host, sent } = recordingHost();
    await host.browser.assist({ url: 'https://example.com/dl', cookies: [] });
    expect(sent[0].params).toEqual({ url: 'https://example.com/dl', cookies: [] });
  });
});

describe('browser.assist cookies: validation', () => {
  test('cookies must be an array', async () => {
    await expect(assistWith('session=abc')).rejects.toThrow(TypeError);
  });

  test('each cookie must be an object', async () => {
    await expect(assistWith([null])).rejects.toThrow('cookies[0] must be an object');
  });

  test('name and value must be non-empty strings', async () => {
    await expect(assistWith([{ ...VALID, name: '' }])).rejects.toThrow('cookies[0].name must be a non-empty string');
    await expect(assistWith([{ ...VALID, value: 42 }])).rejects.toThrow('cookies[0].value must be a non-empty string');
  });

  test('domain must be a non-empty string', async () => {
    await expect(assistWith([{ ...VALID, domain: undefined }])).rejects.toThrow(
      'cookies[0].domain must be a non-empty string',
    );
  });

  test('domain must not contain a scheme', async () => {
    await expect(assistWith([{ ...VALID, domain: 'https://example.com' }])).rejects.toThrow(
      'cookies[0].domain must be a bare host without a scheme',
    );
  });

  test('path must be a string when given', async () => {
    await expect(assistWith([{ ...VALID, path: 7 }])).rejects.toThrow('cookies[0].path must be a string');
  });

  test('the index in the message points at the bad cookie', async () => {
    await expect(assistWith([VALID, { ...VALID, name: '' }])).rejects.toThrow('cookies[1].name');
  });

  test('a bad cookie stops the call before anything is sent', async () => {
    const { host, sent } = recordingHost();
    await expect(
      host.browser.assist({ url: 'https://example.com/dl', cookies: [{ ...VALID, domain: 'x://y' }] }),
    ).rejects.toBeInstanceOf(TypeError);
    expect(sent).toEqual([]);
  });
});
