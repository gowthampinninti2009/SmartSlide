import { describe, expect, it, vi } from 'vitest';
import path from 'node:path';
import {
  BASE_WEIGHTS,
  computeLocationScore,
  computeMissingAwareScore,
  computeTimeScore,
  cosineSimilarity,
  deterministicTextVector,
  generateImageEmbedding,
  generateTextEmbedding,
  lexicalSimilarityScore,
  loadStaticSeedImageBuffer,
  tokenize,
} from '../matching.ts';

describe('matching engine unit tests', () => {
  it('computes weighted score when all five signals are present', () => {
    const result = computeMissingAwareScore(90, 80, 100, 85, 100);
    const expected =
      90 * BASE_WEIGHTS.image +
      80 * BASE_WEIGHTS.text +
      100 * BASE_WEIGHTS.category +
      85 * BASE_WEIGHTS.location +
      100 * BASE_WEIGHTS.time;
    expect(result.totalScore).toBeCloseTo(expected, 1);
    expect(result.availableSignals).toEqual(['image', 'text', 'category', 'location', 'time']);
    expect(result.confidenceTier).toBe('HIGH');
  });

  it('dynamically renormalizes weights when image signal is missing', () => {
    const result = computeMissingAwareScore(null, 80, 100, 80, 100);
    expect(result.availableSignals).toEqual(['text', 'category', 'location', 'time']);
    const weightSum = Object.values(result.appliedWeights).reduce((s, w) => s + w, 0);
    expect(weightSum).toBeCloseTo(1, 3);
    // Without image signal, confidence tier caps at MEDIUM even when score >= 75
    expect(result.confidenceTier).toBe('MEDIUM');
  });

  it('assigns LOW tier below 55 and throws if all signals are null', () => {
    const low = computeMissingAwareScore(null, 20, 40, 20, 10);
    expect(low.confidenceTier).toBe('LOW');
    expect(() => computeMissingAwareScore(null, null, null, null, null)).toThrow(
      /At least one matching signal/,
    );
  });

  it('tokenizes text by removing stopwords, punctuation, and 1-char tokens', () => {
    expect(tokenize('The black Sony WH-1000XM5 headphones near a desk!')).toEqual([
      'black',
      'sony',
      'wh',
      '1000xm5',
      'headphones',
      'desk',
    ]);
  });

  it('produces normalized deterministic text vectors and accurate cosine similarity', () => {
    const v1 = deterministicTextVector('Matte black Hydro Flask water bottle');
    const v2 = deterministicTextVector('Black Hydro Flask insulated bottle');
    const v3 = deterministicTextVector('Silver MacBook charger cable');
    const empty = deterministicTextVector('the a in on');

    expect(v1).toHaveLength(64);
    expect(empty.every((n) => n === 0)).toBe(true);
    expect(cosineSimilarity(v1, v2)).toBeGreaterThan(cosineSimilarity(v1, v3));
    expect(cosineSimilarity([], v1)).toBe(0);
    expect(cosineSimilarity(empty, v1)).toBe(0);
  });

  it('computes lexicalSimilarityScore accurately', () => {
    const high = lexicalSimilarityScore(
      'Navy Nike commuter backpack',
      'Navy Nike commuter backpack',
    );
    const low = lexicalSimilarityScore('Leather wallet', 'Silver laptop power brick');
    const empty = lexicalSimilarityScore('the a', 'in on');
    expect(high).toBe(100);
    expect(low).toBeLessThan(35);
    expect(empty).toBe(0);
  });

  it('computes location scores across identical zone, parent zone, coordinates, same venue, and distant zones', () => {
    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: 37.42, longitude: -122.16 },
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: 37.42, longitude: -122.16 },
      ),
    ).toBe(100);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: 10, venueId: 'v1', latitude: null, longitude: null },
        { id: 2, parentZoneId: 10, venueId: 'v1', latitude: null, longitude: null },
      ),
    ).toBe(78);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: 37.4275, longitude: -122.1697 },
        { id: 2, parentZoneId: null, venueId: 'v1', latitude: 37.428, longitude: -122.1697 },
      ),
    ).toBe(85);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: 37.4275, longitude: -122.1697 },
        { id: 2, parentZoneId: null, venueId: 'v1', latitude: 37.4298, longitude: -122.1697 },
      ),
    ).toBe(65);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: 37.4275, longitude: -122.1697 },
        { id: 2, parentZoneId: null, venueId: 'v1', latitude: 37.4325, longitude: -122.1697 },
      ),
    ).toBe(45);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: null, longitude: null },
        { id: 2, parentZoneId: null, venueId: 'v1', latitude: null, longitude: null },
      ),
    ).toBe(35);

    expect(
      computeLocationScore(
        { id: 1, parentZoneId: null, venueId: 'v1', latitude: null, longitude: null },
        { id: 2, parentZoneId: null, venueId: 'v2', latitude: null, longitude: null },
      ),
    ).toBe(10);
  });

  it('computes time proximity score across windows', () => {
    const base = new Date('2026-12-01T12:00:00Z');
    expect(computeTimeScore(base, new Date('2026-11-29T10:00:00Z'))).toBe(5);
    expect(computeTimeScore(base, new Date('2026-12-01T06:00:00Z'))).toBe(65);
    expect(computeTimeScore(base, new Date('2026-12-01T14:00:00Z'))).toBe(100);
    expect(computeTimeScore(base, new Date('2026-12-02T00:00:00Z'))).toBe(88);
    expect(computeTimeScore(base, new Date('2026-12-03T00:00:00Z'))).toBe(72);
    expect(computeTimeScore(base, new Date('2026-12-04T12:00:00Z'))).toBe(52);
    expect(computeTimeScore(base, new Date('2026-12-07T12:00:00Z'))).toBe(35);
    expect(computeTimeScore(base, new Date('2026-12-20T12:00:00Z'))).toBe(15);
  });

  it('falls back to deterministic embeddings when GEMINI_API_KEY is unset and handles Gemini responses when configured', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const textEmb = await generateTextEmbedding('Black leather wallet');
    expect(textEmb.vector.length).toBeGreaterThan(0);

    const imgEmb = await generateImageEmbedding(Buffer.from([1, 2, 3, 4, 5]), 'image/jpeg');
    expect(imgEmb).not.toBeNull();
    expect(imgEmb!.vector.length).toBeGreaterThan(0);

    // Verify Gemini client branch via fresh module import with @google/genai mocked
    vi.resetModules();
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    const embedSpy = vi
      .fn()
      .mockResolvedValueOnce({ embeddings: [{ values: [0.1, 0.2, 0.3] }] })
      .mockResolvedValueOnce({ embeddings: [{ values: [0.4, 0.5, 0.6] }] })
      .mockRejectedValueOnce(new Error('rate limited'));

    vi.doMock('@google/genai', () => ({
      GoogleGenAI: class {
        models = { embedContent: embedSpy };
      },
    }));

    const freshMatching = await import('../matching.ts');
    const aiText = await freshMatching.generateTextEmbedding('Silver laptop');
    expect(aiText.modelName).toBe('gemini-embedding-2');
    expect(aiText.vector).toEqual([0.1, 0.2, 0.3]);

    const aiImg = await freshMatching.generateImageEmbedding(Buffer.from([9, 8, 7]), 'image/png');
    expect(aiImg?.modelName).toBe('gemini-embedding-2-vision');
    expect(aiImg?.vector).toEqual([0.4, 0.5, 0.6]);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errImg = await freshMatching.generateImageEmbedding(Buffer.from([9, 8, 7]), 'image/png');
    expect(errImg).toBeNull();
  });

  it('blocks path traversal and returns null for missing static seed images', () => {
    expect(loadStaticSeedImageBuffer('/../../etc/passwd')).toBeNull();
    expect(loadStaticSeedImageBuffer('/src/assets/images/nonexistent.jpg')).toBeNull();
    const expectedMissing = path.join('/src/assets', 'missing.jpg');
    expect(loadStaticSeedImageBuffer(expectedMissing)).toBeNull();
  });
});
