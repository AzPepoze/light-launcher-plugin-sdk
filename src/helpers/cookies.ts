export interface CookiePair {
  name: string;
  value: string;
}

export function cookiePairs(header: string): CookiePair[] {
  return header.split(';').flatMap((part) => {
    const pair = cookiePair(part);
    return pair ? [pair] : [];
  });
}

function cookiePair(part: string): CookiePair | null {
  const separator = part.indexOf('=');
  if (separator === -1) return null;
  const name = part.slice(0, separator).trim();
  const value = part.slice(separator + 1).trim();
  if (!name || !value) return null;
  return { name, value };
}
