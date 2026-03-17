import { describe, it, expect, vi } from 'vitest';
import { signal, computed } from '../../src/reactivity';
import {
  isSignal,
  isComputed,
  assertSignal,
  assertNotSignal,
  validateColumns,
} from '../../src/dev';

describe('isSignal / isComputed', () => {
  it('detects Signal', () => {
    expect(isSignal(signal(0))).toBe(true);
    expect(isSignal(42)).toBe(false);
    expect(isSignal(null)).toBe(false);
    expect(isSignal(computed(() => 1))).toBe(true); // Computed extends Signal
  });

  it('detects Computed', () => {
    expect(isComputed(computed(() => 1))).toBe(true);
    expect(isComputed(signal(0))).toBe(false);
    expect(isComputed(42)).toBe(false);
  });
});

describe('assertSignal', () => {
  it('passes for Signal', () => {
    expect(() => assertSignal(signal(0))).not.toThrow();
  });

  it('throws for non-Signal', () => {
    expect(() => assertSignal(42, 'count')).toThrow('Expected Signal for "count"');
    expect(() => assertSignal(null)).toThrow('Expected Signal');
    expect(() => assertSignal('hello')).toThrow('Expected Signal');
  });
});

describe('assertNotSignal', () => {
  it('warns when Signal is passed where value expected', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    assertNotSignal(signal(0), 'test');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('forget .value'));
    warn.mockRestore();
  });

  it('does nothing for plain values', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    assertNotSignal(42);
    assertNotSignal('hello');
    assertNotSignal(null);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('validateColumns', () => {
  it('accepts valid columns', () => {
    expect(validateColumns([
      { key: 'id', label: 'ID' },
      { key: 'name', label: 'Name', editable: true },
    ])).toBe(true);
  });

  it('rejects missing key', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(validateColumns([{ label: 'No Key' }])).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('missing required "key"'));
    error.mockRestore();
  });

  it('rejects select without options', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(validateColumns([
      { key: 'status', label: 'Status', editable: true, editorType: 'select' },
    ])).toBe(false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('no options provided'));
    error.mockRestore();
  });

  it('rejects negative width', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(validateColumns([
      { key: 'id', label: 'ID', width: -10 },
    ])).toBe(false);
    error.mockRestore();
  });

  it('rejects non-array', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(validateColumns('not array' as any)).toBe(false);
    error.mockRestore();
  });
});
