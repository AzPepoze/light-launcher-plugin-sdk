/**
 * Plugin-side HTTP client. Requests go to the host (`http.request`), which applies the
 * network allow-list, rate limit, retries and ETag cache. A local fetch transport is
 * kept for tests and for running a plugin outside the host.
 */
import type { HostClient } from '../runtime/host-client';
import type { HttpRequestParams, HttpRequestResult } from '../types/methods';
import { ErrorCode, RpcFailure, SourceError } from '../types/protocol';

export interface HttpTransport {
  request(params: HttpRequestParams, options?: { signal?: AbortSignal }): Promise<HttpRequestResult>;
}

export interface HttpOptions {
  method?: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  retries?: number;
  cacheKey?: string;
  maxBytes?: number;
  allowStatus?: number[];
  signal?: AbortSignal;
  /** throw HttpError for any status outside 2xx. A 304 still passes. */
  throwOnError?: boolean;
}

export interface HttpClientOptions {
  /** sent with every request, such as a Cookie header. Per-request headers win. */
  defaultHeaders?: Record<string, string>;
  /** response size limit used when a request sets no maxBytes */
  maxBodyBytes?: number;
}

/** A failed HTTP call. Keeps the status, the url and the start of the body. */
export class HttpError extends RpcFailure {
  constructor(
    readonly status: number,
    readonly url: string,
    readonly bodySnippet: string,
    message: string,
  ) {
    super(status === 429 ? ErrorCode.RateLimited : ErrorCode.RemoteError, message, { status, url });
    this.name = 'HttpError';
  }
}

const BODY_SNIPPET_LENGTH = 200;
const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const TOO_MANY_REQUESTS = 429;

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const DEFAULT_HEADERS: Record<string, string> = {
  'User-Agent': DEFAULT_USER_AGENT,
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

/** Sends every request through the host. */
export function hostTransport(host: HostClient): HttpTransport {
  return {
    request: (params, options) => host.http.request(params, options),
  };
}

/**
 * Starts each request at least `minDelayMs` after the previous one. A promise chain keeps
 * the call order, so concurrent calls wait their turn instead of polling.
 */
export function spacedTransport(inner: HttpTransport, options: { minDelayMs: number }): HttpTransport {
  if (options.minDelayMs <= 0) return inner;
  let chain = Promise.resolve(0);
  return {
    request(params, requestOptions) {
      const start = chain.then(async (nextStart) => {
        const wait = nextStart - Date.now();
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        return Date.now();
      });
      chain = start.then((at) => at + options.minDelayMs);
      return start.then(() => inner.request(params, requestOptions));
    },
  };
}

/** Local fallback. No allow-list, no retries and no cache, so use it only for tests. */
export function fetchTransport(fetchImpl: typeof fetch = fetch): HttpTransport {
  return {
    async request(params, options) {
      const signals = [AbortSignal.timeout(params.timeoutMs ?? 45_000)];
      if (options?.signal) signals.push(options.signal);
      const res = await fetchImpl(params.url, {
        method: params.method ?? 'GET',
        headers: params.headers,
        body: params.body,
        redirect: 'follow',
        signal: AbortSignal.any(signals),
      });
      const text = res.status === 204 || res.status === 304 ? '' : await res.text();
      checkStatus(res.status, params.url, text, { allowed: params.allowStatus ?? [] });
      return {
        status: res.status,
        url: res.url || params.url,
        text,
        headers: headersToRecord(res.headers),
        notModified: res.status === 304,
      };
    },
  };
}

function checkStatus(
  status: number,
  url: string,
  body: string,
  options: { allowed?: number[]; throwOnError?: boolean } = {},
): void {
  if (options.allowed?.includes(status)) return;
  if (options.throwOnError) {
    if (status === 304 || (status >= 200 && status < 300)) return;
    throw new HttpError(status, url, body.slice(0, BODY_SNIPPET_LENGTH), `HTTP ${status} from ${url}`);
  }
  if (status === TOO_MANY_REQUESTS) throw new RpcFailure(ErrorCode.RateLimited, `rate limited: ${url}`);
  if (status >= 500) throw new RpcFailure(ErrorCode.RemoteError, `HTTP ${status}: ${url}`);
}

/** The source problem for a failed HTTP status. `label` names the page or request in the message. */
export function problemForStatus(status: number, label: string): SourceError {
  if (status === UNAUTHORIZED || status === FORBIDDEN) {
    return new SourceError({
      reason: 'auth_required',
      message: `${label} refused the request (HTTP ${status}).`,
      hint: 'The page may need a sign-in, or the site may block automated requests.',
      action: 'openAccount',
    });
  }
  if (status === NOT_FOUND) return new SourceError({ reason: 'not_found', message: `${label} has no page at this link.` });
  if (status === TOO_MANY_REQUESTS) {
    return new SourceError({ reason: 'rate_limited', message: `${label} is limiting requests (HTTP 429).`, action: 'retry' });
  }
  return new SourceError({ reason: 'remote_error', message: `${label} answered with HTTP ${status}.`, action: 'retry' });
}

function headersToRecord(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

export class HttpClient {
  constructor(
    private readonly transport: HttpTransport,
    private readonly options: HttpClientOptions = {},
  ) {}

  async request(url: string, options: HttpOptions = {}): Promise<HttpRequestResult> {
    const { signal, throwOnError, ...params } = options;
    const res = await this.transport.request(
      {
        url,
        ...params,
        headers: { ...DEFAULT_HEADERS, ...this.options.defaultHeaders, ...options.headers },
        maxBytes: options.maxBytes ?? this.options.maxBodyBytes,
      },
      { signal },
    );
    if (throwOnError) checkStatus(res.status, res.url || url, res.text, { throwOnError: true });
    return res;
  }

  /** Throws HttpError with the status for a failed call or a body that is not JSON. */
  async json<T>(url: string, options: HttpOptions = {}): Promise<T> {
    const res = await this.request(url, {
      ...options,
      throwOnError: true,
      headers: { Accept: 'application/json', ...options.headers },
    });
    try {
      return JSON.parse(res.text) as T;
    } catch {
      throw new HttpError(res.status, res.url || url, res.text.slice(0, BODY_SNIPPET_LENGTH), `invalid JSON from ${url}`);
    }
  }
}
