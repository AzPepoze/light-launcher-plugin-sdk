import { describe, expect, test } from 'bun:test';
import { categoryColor, colorEnabled, createLogger, formatLine, type LineSink } from '../src/runtime/logger';

// ============================
// Config
// ============================

const FIXED_TIME = new Date(2026, 0, 1, 9, 5, 7, 42);
// Pinned to the Go logger (shell/common/logfmt) color for "f95": both must match.
const F95_GO_COLOR = '\x1b[38;2;223;196;238m';

// ============================
// Helpers
// ============================

function memorySink(isTTY = false): LineSink & { text: string } {
  const sink = {
    text: '',
    isTTY,
    write(chunk: string) {
      sink.text += chunk;
      return true;
    },
  };
  return sink;
}

// ============================
// Main logic
// ============================

describe('formatLine', () => {
  test('writes HH:MM:SS.mmm, level, category and message with no escape codes by default', () => {
    const line = formatLine('warn', 'pack', 'careful', false, FIXED_TIME);
    expect(line).toBe('09:05:07.042 WARN  [pack] careful');
    expect(line).not.toContain('\x1b');
  });

  test('colors the time dim, the level, and the category', () => {
    const line = formatLine('info', 'f95', 'hi', true, FIXED_TIME);
    expect(line).toBe(`\x1b[2m09:05:07.042\x1b[0m \x1b[38;2;129;212;250mINFO \x1b[0m ${F95_GO_COLOR}\x1b[1m[f95]\x1b[0m hi`);
  });
});

describe('colorEnabled', () => {
  test('uses colors only on a TTY and when NO_COLOR is unset', () => {
    expect(colorEnabled(memorySink(true), {})).toBe(true);
    expect(colorEnabled(memorySink(false), {})).toBe(false);
    expect(colorEnabled(memorySink(true), { NO_COLOR: '1' })).toBe(false);
  });

  test('FORCE_COLOR turns colors on for a pipe, and FORCE_COLOR=0 does not', () => {
    expect(colorEnabled(memorySink(false), { FORCE_COLOR: '1' })).toBe(true);
    expect(colorEnabled(memorySink(false), { FORCE_COLOR: '0' })).toBe(false);
  });
});

describe('categoryColor', () => {
  test('matches the Go logger color for the same category', () => {
    expect(categoryColor('f95')).toBe(F95_GO_COLOR);
  });

  test('a category keeps the same color across calls, and different categories differ', () => {
    expect(categoryColor('pack')).toBe(categoryColor('pack'));
    expect(categoryColor('pack')).not.toBe(categoryColor('test'));
  });
});

describe('createLogger', () => {
  test('writes one line per entry and uses its own color for each level', () => {
    const sink = memorySink();
    const log = createLogger('pack', sink, true);
    log.warn('one');
    log.error('two');
    expect(sink.text.split('\n')).toHaveLength(3);
    expect(sink.text).toContain('\x1b[38;2;255;224;130m');
    expect(sink.text).toContain('\x1b[38;2;239;154;154m');
  });
});
