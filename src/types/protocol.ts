/** JSON-RPC 2.0 envelopes and error codes. One JSON object per line on stdio. */

export const JSONRPC_VERSION = '2.0';

export type RequestId = string | number;

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface RpcRequest<P = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  id: RequestId;
  method: string;
  params?: P;
}

export interface RpcResponse<R = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  /** null only when the request line could not be parsed */
  id: RequestId | null;
  result?: R;
  error?: RpcError;
}

export interface RpcNotification<P = unknown> {
  jsonrpc: typeof JSONRPC_VERSION;
  method: string;
  params?: P;
}

export type RpcMessage = RpcRequest | RpcResponse | RpcNotification;

export const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  PermissionDenied: -32001,
  Canceled: -32002,
  Timeout: -32003,
  RateLimited: -32004,
  RemoteError: -32005,
  NotModified: -32006,
  /** The message is "invalid_cursor". The cursor is not one this query issued. */
  InvalidCursor: -32007,
  /** the source needs a key or sign in before it can answer */
  AuthRequired: -32008,
  /** the source has no item for this id or url */
  NotFound: -32009,
} as const;

/** Error thrown by the host or plugin with a protocol error code. */
export class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = 'RpcFailure';
  }
}

export type SourceReason =
  | 'auth_required'
  | 'permission_denied'
  | 'canceled'
  | 'timeout'
  | 'rate_limited'
  | 'remote_error'
  | 'not_found'
  | 'invalid_params'
  | 'invalid_cursor'
  | 'internal';

export type SourceProblemAction = 'openAccount' | 'openSettings' | 'retry' | 'openUrl';

/** The JSON-RPC error.data of a source error. */
export interface SourceProblemData {
  reason: SourceReason;
  hint?: string;
  action?: SourceProblemAction;
  url?: string;
}

/** The protocol code of each reason. */
export const REASON_CODES: Record<SourceReason, number> = {
  auth_required: ErrorCode.AuthRequired,
  permission_denied: ErrorCode.PermissionDenied,
  canceled: ErrorCode.Canceled,
  timeout: ErrorCode.Timeout,
  rate_limited: ErrorCode.RateLimited,
  remote_error: ErrorCode.RemoteError,
  not_found: ErrorCode.NotFound,
  invalid_params: ErrorCode.InvalidParams,
  invalid_cursor: ErrorCode.InvalidCursor,
  internal: ErrorCode.InternalError,
};

export function reasonForCode(code: number): SourceReason | undefined {
  return (Object.keys(REASON_CODES) as SourceReason[]).find((reason) => REASON_CODES[reason] === code);
}

export interface SourceErrorInit extends SourceProblemData {
  /** one short sentence; put guidance in hint */
  message: string;
}

/**
 * The error every source.* handler throws. The launcher shows its reason, hint and
 * action. The plugin picks the action; the app owns its label and behaviour.
 */
export class SourceError extends RpcFailure {
  constructor(init: SourceErrorInit) {
    assertActionUrl(init);
    super(REASON_CODES[init.reason], init.message, problemData(init));
    this.name = 'SourceError';
  }
}

function assertActionUrl({ action, url }: SourceProblemData): void {
  if (action === 'openUrl' && !isHttpsUrl(url)) {
    throw new TypeError('SourceError with action openUrl needs an https url');
  }
}

function isHttpsUrl(url: string | undefined): boolean {
  if (url === undefined) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

function problemData({ reason, hint, action, url }: SourceProblemData): SourceProblemData {
  const data: SourceProblemData = { reason };
  if (hint !== undefined) data.hint = hint;
  if (action !== undefined) data.action = action;
  if (url !== undefined) data.url = url;
  return data;
}
