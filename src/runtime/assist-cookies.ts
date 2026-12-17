import type { AssistCookie, BrowserAssistParams } from '../types/methods';

// Config

const DEFAULT_COOKIE_PATH = '/';
const SCHEME_SEPARATOR = '://';

// Main logic

export function checkAssistParams(params: BrowserAssistParams): BrowserAssistParams {
  if (params.cookies === undefined) return params;
  return { ...params, cookies: checkCookies(params.cookies) };
}

function checkCookies(cookies: unknown): AssistCookie[] {
  if (!Array.isArray(cookies)) throw new TypeError('cookies must be an array');
  return cookies.map(checkCookie);
}

function checkCookie(cookie: unknown, index: number): AssistCookie {
  const where = `cookies[${index}]`;
  if (typeof cookie !== 'object' || cookie === null) throw new TypeError(`${where} must be an object`);
  const fields = cookie as Partial<AssistCookie>;
  return {
    name: requireText(fields.name, `${where}.name`),
    value: requireText(fields.value, `${where}.value`),
    domain: requireBareHost(fields.domain, `${where}.domain`),
    path: checkPath(fields.path, where),
  };
}

function checkPath(path: unknown, where: string): string {
  if (path === undefined) return DEFAULT_COOKIE_PATH;
  if (typeof path !== 'string') throw new TypeError(`${where}.path must be a string`);
  return path;
}

// Helpers

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new TypeError(`${field} must be a non-empty string`);
  }
  return value;
}

function requireBareHost(value: unknown, field: string): string {
  const text = requireText(value, field);
  if (text.includes(SCHEME_SEPARATOR)) {
    throw new TypeError(`${field} must be a bare host without a scheme`);
  }
  return text;
}
