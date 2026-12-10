import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../cache.ts';

describe('TtlCache unit tests', () => {
  it('stores and retrieves values until TTL expiration', () => {
    vi.useFakeTimers();
    const cache = new TtlCache();
    cache.set('categories:active', [{ id: 1 }], 1000);
    expect(cache.get('categories:active')).toEqual([{ id: 1 }]);

    vi.advanceTimersByTime(1500);
    expect(cache.get('categories:active')).toBeUndefined();
    vi.useRealTimers();
  });

  it('invalidates keys by prefix or clears entire cache', () => {
    const cache = new TtlCache();
    cache.set('locations:active', [1], 5000);
    cache.set('locations:all', [2], 5000);
    cache.set('categories:active', [3], 5000);

    cache.invalidate('locations:');
    expect(cache.get('locations:active')).toBeUndefined();
    expect(cache.get('locations:all')).toBeUndefined();
    expect(cache.get('categories:active')).toEqual([3]);

    cache.invalidate();
    expect(cache.get('categories:active')).toBeUndefined();
  });

  it('deduplicates concurrent in-flight getOrSet loader calls', async () => {
    const cache = new TtlCache();
    let resolveLoader!: (val: string[]) => void;
    const loader = vi.fn(
      () =>
        new Promise<string[]>((resolve) => {
          resolveLoader = resolve;
        }),
    );

    const p1 = cache.getOrSet('zones', 5000, loader);
    const p2 = cache.getOrSet('zones', 5000, loader);

    expect(loader).toHaveBeenCalledTimes(1);
    resolveLoader(['LIB-01', 'REC-01']);

    await expect(p1).resolves.toEqual(['LIB-01', 'REC-01']);
    await expect(p2).resolves.toEqual(['LIB-01', 'REC-01']);

    // Subsequent call uses warm cache without invoking loader
    const p3 = await cache.getOrSet('zones', 5000, loader);
    expect(p3).toEqual(['LIB-01', 'REC-01']);
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
