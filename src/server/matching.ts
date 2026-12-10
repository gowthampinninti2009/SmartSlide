import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';

export const BASE_WEIGHTS: Record<string, number> = {
  image: 0.35,
  text: 0.3,
  category: 0.15,
  location: 0.1,
  time: 0.1,
};

export interface MatchScoreResult {
  totalScore: number;
  availableSignals: string[];
  appliedWeights: Record<string, number>;
  componentScores: {
    image: number | null;
    text: number | null;
    category: number | null;
    location: number | null;
    time: number | null;
  };
  confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW';
}

export function computeMissingAwareScore(
  imageScore: number | null,
  textScore: number | null,
  categoryScore: number | null,
  locationScore: number | null,
  timeScore: number | null,
): MatchScoreResult {
  const rawScores: Record<string, number | null> = {
    image: imageScore,
    text: textScore,
    category: categoryScore,
    location: locationScore,
    time: timeScore,
  };

  const availableSignals = Object.entries(rawScores)
    .filter(([, v]) => v !== null)
    .map(([k]) => k);

  if (availableSignals.length === 0) {
    throw new Error('At least one matching signal must be present.');
  }

  const activeWeightSum = availableSignals.reduce(
    (sum, sig) => sum + BASE_WEIGHTS[sig],
    0,
  );

  const appliedWeights: Record<string, number> = {};
  for (const sig of availableSignals) {
    appliedWeights[sig] = Number((BASE_WEIGHTS[sig] / activeWeightSum).toFixed(4));
  }

  const total = availableSignals.reduce(
    (sum, sig) => sum + appliedWeights[sig] * Number(rawScores[sig]),
    0,
  );

  const roundedTotal = Number(total.toFixed(2));
  const confidenceTier: 'HIGH' | 'MEDIUM' | 'LOW' =
    availableSignals.includes('image') && roundedTotal >= 75
      ? 'HIGH'
      : roundedTotal >= 55
        ? 'MEDIUM'
        : 'LOW';

  return {
    totalScore: roundedTotal,
    availableSignals,
    appliedWeights,
    componentScores: {
      image: imageScore,
      text: textScore,
      category: categoryScore,
      location: locationScore,
      time: timeScore,
    },
    confidenceTier,
  };
}

let cachedAiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  const key = process.env['GEMINI_API_KEY'];
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'in', 'on', 'at', 'to', 'of', 'for', 'with',
  'is', 'was', 'near', 'around', 'left', 'lost', 'found', 'my', 'item', 'inside',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

export function deterministicTextVector(text: string, dims = 64): number[] {
  const vec = new Array<number>(dims).fill(0);
  const tokens = tokenize(text);
  for (const token of tokens) {
    let h = 2166136261;
    for (let i = 0; i < token.length; i++) {
      h ^= token.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % dims;
    vec[idx] += 1;
    if (token.length >= 4) {
      for (let i = 0; i <= token.length - 3; i++) {
        const trigram = token.slice(i, i + 3);
        let th = 2166136261;
        for (let j = 0; j < trigram.length; j++) {
          th ^= trigram.charCodeAt(j);
          th = Math.imul(th, 16777619);
        }
        vec[Math.abs(th) % dims] += 0.35;
      }
    }
  }
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  return norm > 0 ? vec.map((v) => v / norm) : vec;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

export function lexicalSimilarityScore(textA: string, textB: string): number {
  const setA = new Set(tokenize(textA));
  const setB = new Set(tokenize(textB));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const jaccard = intersection / (setA.size + setB.size - intersection);
  const cos = cosineSimilarity(
    deterministicTextVector(textA),
    deterministicTextVector(textB),
  );
  return Number((((jaccard * 0.45) + (cos * 0.55)) * 100).toFixed(2));
}

export async function generateTextEmbedding(text: string): Promise<{
  vector: number[];
  modelName: string;
  modelVersion: string;
}> {
  const ai = getAiClient();
  if (ai) {
    try {
      const res = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text,
      });
      const values = res.embeddings?.[0]?.values;
      if (values && values.length > 0) {
        return {
          vector: values,
          modelName: 'gemini-embedding-2',
          modelVersion: '2026-12',
        };
      }
    } catch (err) {
      console.warn('Gemini text embedding fallback to deterministic vector:', err);
    }
  }
  return {
    vector: deterministicTextVector(text),
    modelName: 'deterministic-tfidf-64',
    modelVersion: '1.1',
  };
}

export async function generateImageEmbedding(
  imageBuffer: Buffer,
  mimeType: string,
): Promise<{
  vector: number[];
  modelName: string;
  modelVersion: string;
} | null> {
  const ai = getAiClient();
  if (!ai) {
    // Deterministic coarse byte-histogram fallback when offline so seeded/local images still compute
    const hist = new Array<number>(32).fill(0);
    const step = Math.max(1, Math.floor(imageBuffer.length / 2048));
    for (let i = 0; i < imageBuffer.length; i += step) {
      hist[imageBuffer[i] % 32] += 1;
    }
    const norm = Math.sqrt(hist.reduce((s, v) => s + v * v, 0));
    return {
      vector: norm > 0 ? hist.map((v) => v / norm) : hist,
      modelName: 'deterministic-img-hist-32',
      modelVersion: '1.1',
    };
  }
  try {
    const res = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: [
        {
          inlineData: {
            data: imageBuffer.toString('base64'),
            mimeType,
          },
        },
      ],
    });
    const values = res.embeddings?.[0]?.values;
    if (values && values.length > 0) {
      return {
        vector: values,
        modelName: 'gemini-embedding-2-vision',
        modelVersion: '2026-12',
      };
    }
  } catch (err) {
    console.warn('Gemini image embedding fallback:', err);
  }
  return null;
}

export function loadStaticSeedImageBuffer(assetUrl: string): { buffer: Buffer; mimeType: string } | null {
  const cleanRel = assetUrl.replace(/^\/+/, '');
  const resolved = path.resolve(process.cwd(), cleanRel);
  if (!resolved.startsWith(path.resolve(process.cwd(), 'src') + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) return null;
  return {
    buffer: fs.readFileSync(resolved),
    mimeType: 'image/jpeg',
  };
}

export function computeLocationScore(
  lostLocation: { id: number; parentZoneId: number | null; venueId: string; latitude: number | null; longitude: number | null },
  foundLocation: { id: number; parentZoneId: number | null; venueId: string; latitude: number | null; longitude: number | null },
): number {
  if (lostLocation.id === foundLocation.id) return 100;
  if (
    lostLocation.parentZoneId !== null &&
    lostLocation.parentZoneId === foundLocation.parentZoneId
  ) {
    return 78;
  }
  if (
    lostLocation.latitude !== null &&
    lostLocation.longitude !== null &&
    foundLocation.latitude !== null &&
    foundLocation.longitude !== null
  ) {
    const dx = (lostLocation.latitude - foundLocation.latitude) * 111000;
    const dy = (lostLocation.longitude - foundLocation.longitude) * 111000 * Math.cos((lostLocation.latitude * Math.PI) / 180);
    const meters = Math.sqrt(dx * dx + dy * dy);
    if (meters <= 120) return 85;
    if (meters <= 350) return 65;
    if (meters <= 800) return 45;
  }
  if (lostLocation.venueId === foundLocation.venueId) return 35;
  return 10;
}

export function computeTimeScore(lostAt: Date, foundAt: Date): number {
  const diffHours = (foundAt.getTime() - lostAt.getTime()) / (1000 * 60 * 60);
  // Found more than 24h before lost timestamp is unlikely (report delay tolerance = 24h)
  if (diffHours < -24) return 5;
  if (diffHours < 0) return 65; // minor clock/reporting discrepancy within 24h
  if (diffHours <= 4) return 100;
  if (diffHours <= 24) return 88;
  if (diffHours <= 48) return 72;
  if (diffHours <= 96) return 52;
  if (diffHours <= 168) return 35;
  return 15;
}
