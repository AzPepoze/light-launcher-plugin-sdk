// ============================
// Config
// ============================

const RESET = "\x1b[0m";
const DIM = "\x1b[2m";
const BOLD = "\x1b[1m";
const LEVEL_TAG_WIDTH = 5;
const HUE_DEGREES = 360;
const SECTOR_DEGREES = 60;
const PASTEL_SATURATION = 0.55;
const PASTEL_LIGHTNESS = 0.85;
const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const LEVEL_RGB: Record<LogLevel, RGB> = {
  debug: [176, 190, 197],
  info: [129, 212, 250],
  warn: [255, 224, 130],
  error: [239, 154, 154],
};

// ============================
// Types
// ============================

export type LogLevel = "debug" | "info" | "warn" | "error";
export type RGB = [number, number, number];
export type LineSink = { write(text: string): unknown; isTTY?: boolean };
export type Env = Record<string, string | undefined>;

export type Logger = {
  debug(message: string): void;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
};

// ============================
// Helpers
// ============================

function ansiRgb(rgb: RGB): string {
  return `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m`;
}

function padNumber(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

function formatTime(at: Date): string {
  const clock = [at.getHours(), at.getMinutes(), at.getSeconds()].map((part) => padNumber(part, 2));
  return `${clock.join(":")}.${padNumber(at.getMilliseconds(), 3)}`;
}

function channel(value: number): number {
  return Math.round(value * 255);
}

function sectorRgb(hue: number, chroma: number, secondary: number): RGB {
  if (hue < 60) {
    return [chroma, secondary, 0];
  }
  if (hue < 120) {
    return [secondary, chroma, 0];
  }
  if (hue < 180) {
    return [0, chroma, secondary];
  }
  if (hue < 240) {
    return [0, secondary, chroma];
  }
  if (hue < 300) {
    return [secondary, 0, chroma];
  }
  return [chroma, 0, secondary];
}

function hslToRgb(hue: number, saturation: number, lightness: number): RGB {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const sector = hue / SECTOR_DEGREES;
  const secondary = chroma * (1 - Math.abs((sector % 2) - 1));
  const [r, g, b] = sectorRgb(hue, chroma, secondary);
  const offset = lightness - chroma / 2;
  return [channel(r + offset), channel(g + offset), channel(b + offset)];
}

// FNV-1a 32-bit over the UTF-8 bytes, same as the Go logger.
function fnv1a32(text: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of new TextEncoder().encode(text)) {
    hash = Math.imul(hash ^ byte, FNV_PRIME) >>> 0;
  }
  return hash;
}

// ============================
// Main logic
// ============================

export function categoryColor(category: string): string {
  const hue = fnv1a32(category) % HUE_DEGREES;
  return ansiRgb(hslToRgb(hue, PASTEL_SATURATION, PASTEL_LIGHTNESS));
}

export function colorEnabled(stream: LineSink = process.stderr, env: Env = process.env): boolean {
  if (env.NO_COLOR) {
    return false;
  }
  if (env.FORCE_COLOR && env.FORCE_COLOR !== "0") {
    return true;
  }
  return Boolean(stream.isTTY);
}

export function formatLine(
  level: LogLevel,
  category: string,
  message: string,
  color: boolean,
  at: Date,
): string {
  const time = formatTime(at);
  const tag = level.toUpperCase().padEnd(LEVEL_TAG_WIDTH);
  if (!color) {
    return `${time} ${tag} [${category}] ${message}`;
  }
  const dimTime = `${DIM}${time}${RESET}`;
  const levelTag = `${ansiRgb(LEVEL_RGB[level])}${tag}${RESET}`;
  const categoryTag = `${categoryColor(category)}${BOLD}[${category}]${RESET}`;
  return `${dimTime} ${levelTag} ${categoryTag} ${message}`;
}

function levelWriter(stream: LineSink, level: LogLevel, category: string, color: boolean) {
  return (message: string): void => {
    stream.write(`${formatLine(level, category, message, color, new Date())}\n`);
  };
}

export function createLogger(
  category: string,
  stream: LineSink = process.stderr,
  color: boolean = colorEnabled(stream),
): Logger {
  return {
    debug: levelWriter(stream, "debug", category, color),
    info: levelWriter(stream, "info", category, color),
    warn: levelWriter(stream, "warn", category, color),
    error: levelWriter(stream, "error", category, color),
  };
}
