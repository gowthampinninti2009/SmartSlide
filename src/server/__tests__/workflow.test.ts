import { describe, expect, it, vi } from 'vitest';
import {
  analyzeClaimOverlapForStaff,
  draftBlindVerificationQuestions,
  recordWorkflowStage,
} from '../workflow.ts';
import { db } from '../../db/index.ts';

describe('AI workflow helpers unit tests', () => {
  it('returns fallback question when no private attributes exist', async () => {
    const res = await draftBlindVerificationQuestions({
      itemTitle: 'Blue backpack',
      categoryName: 'Bags & Backpacks',
      foundPrivateAttributes: [],
    });

    expect(res).toHaveLength(1);
    expect(res[0].sourceType).toBe('SYSTEM_TEMPLATE');
    expect(res[0].questionText).toContain('Blue backpack');
  });

  it('generates deterministic blind template questions without leaking expected answers when offline', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const res = await draftBlindVerificationQuestions({
      itemTitle: 'Insulated bottle',
      categoryName: 'Water Bottles',
      foundPrivateAttributes: [
        { label: 'Sticker artwork', value: 'Green sea turtle sticker' },
        { label: 'Dent location', value: 'Lower right rim' },
      ],
    });

    expect(res).toHaveLength(2);
    expect(res[0].expectedAnswerRef).toBe('Sticker artwork: Green sea turtle sticker');
    expect(res[0].questionText.toLowerCase()).not.toContain('turtle');
    expect(res[1].questionText.toLowerCase()).not.toContain('lower right rim');
  });

  it('performs token-based staff overlap comparison when offline', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const aligned = await analyzeClaimOverlapForStaff({
      itemTitle: 'Insulated bottle',
      qaPairs: [
        {
          questionText: 'What sticker is on the bottle?',
          expectedAnswerRef: 'Sticker artwork: Green sea turtle',
          claimantResponse: 'It has a green turtle sticker on the side.',
        },
      ],
    });
    expect(aligned.overlapPoints).toHaveLength(1);
    expect(aligned.discrepancyPoints).toHaveLength(0);

    const mismatched = await analyzeClaimOverlapForStaff({
      itemTitle: 'Insulated bottle',
      qaPairs: [
        {
          questionText: 'What sticker is on the bottle?',
          expectedAnswerRef: 'Sticker artwork: Green sea turtle',
          claimantResponse: 'Plain silver with nothing on it.',
        },
      ],
    });
    expect(mismatched.overlapPoints).toHaveLength(0);
    expect(mismatched.discrepancyPoints).toHaveLength(1);
  });

  it('records workflow stages safely even if DB insert fails', async () => {
    const valuesSpy = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(db, 'insert').mockReturnValue({ values: valuesSpy } as never);

    await recordWorkflowStage({
      triggerType: 'MATCHING_PIPELINE',
      entityType: 'REPORT',
      entityId: 5,
      currentStage: '2. Candidate Matching',
      stagesCompleted: ['1. Report Intake', '2. Candidate Matching'],
      requiresHumanGate: true,
      gateStatus: 'WAITING_HUMAN',
      summary: 'Ranked candidate matches ready for review.',
    });
    expect(valuesSpy).toHaveBeenCalledTimes(1);

    // Should swallow DB error cleanly without crashing caller
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(db, 'insert').mockReturnValue({
      values: vi.fn().mockRejectedValue(new Error('db offline')),
    } as never);
    await expect(
      recordWorkflowStage({
        triggerType: 'TEST',
        entityType: 'REPORT',
        entityId: 1,
        currentStage: '1',
        stagesCompleted: [],
        requiresHumanGate: false,
        gateStatus: 'PASS',
        summary: 'Test',
      }),
    ).resolves.toBeUndefined();
    expect(errSpy).toHaveBeenCalled();
  });

  it('uses Gemini AI draft and overlap summary when API key is present and falls back on errors', async () => {
    vi.resetModules();
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    const generateSpy = vi
      .fn()
      .mockResolvedValueOnce({
        text: JSON.stringify([
          { questionText: 'What sticker is placed on the bottle?', attributeIndex: 0 },
        ]),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          summary: 'Claimant description aligns with stored bottle cue.',
          overlapPoints: ['Turtle sticker mentioned'],
          discrepancyPoints: [],
        }),
      })
      .mockRejectedValueOnce(new Error('timeout'));

    vi.doMock('@google/genai', () => ({
      GoogleGenAI: class {
        models = { generateContent: generateSpy };
      },
      ThinkingLevel: { LOW: 'LOW' },
      Type: { ARRAY: 'ARRAY', OBJECT: 'OBJECT', STRING: 'STRING', INTEGER: 'INTEGER' },
    }));

    const freshWorkflow = await import('../workflow.ts');
    const questions = await freshWorkflow.draftBlindVerificationQuestions({
      itemTitle: 'Hydro Flask',
      categoryName: 'Water Bottles',
      foundPrivateAttributes: [{ label: 'Sticker', value: 'Sea turtle' }],
    });
    expect(questions[0].sourceType).toBe('AGENT_DRAFT');
    expect(questions[0].questionText).toBe('What sticker is placed on the bottle?');

    const overlap = await freshWorkflow.analyzeClaimOverlapForStaff({
      itemTitle: 'Hydro Flask',
      qaPairs: [
        {
          questionText: 'What sticker?',
          expectedAnswerRef: 'Sticker: Sea turtle',
          claimantResponse: 'Sea turtle',
        },
      ],
    });
    expect(overlap.summary).toContain('aligns');
    expect(overlap.overlapPoints).toEqual(['Turtle sticker mentioned']);

    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallbackDraft = await freshWorkflow.draftBlindVerificationQuestions({
      itemTitle: 'Hydro Flask',
      categoryName: 'Water Bottles',
      foundPrivateAttributes: [{ label: 'Sticker', value: 'Sea turtle' }],
    });
    expect(fallbackDraft[0].sourceType).toBe('SYSTEM_TEMPLATE');
  });
});
