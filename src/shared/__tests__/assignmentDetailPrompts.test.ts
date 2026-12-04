import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActivityElement } from '../../types/lms';
import {
  filterRedundantPromptElements,
  getVisibleBriefData,
  isDuplicateBriefBlock,
  isGenericDefaultWritingMinWords,
} from '../assignmentDetailPrompts';

describe('getVisibleBriefData', () => {
  it('removes instructions that verbatim repeat the brief while preserving distinct steps', () => {
    const res = getVisibleBriefData({
      brief: 'Schreiben Sie eine E-Mail an Frau Weber (60–80 Wörter).',
      instructions: [
        'Schreiben Sie eine E-Mail an Frau Weber (60–80 Wörter).',
        'Verwenden Sie passende Konnektoren.',
        'Verwenden Sie passende Konnektoren.',
      ],
      elements: [],
    });

    assert.equal(res.briefText, 'Schreiben Sie eine E-Mail an Frau Weber (60–80 Wörter).');
    assert.deepEqual(res.instructions, ['Verwenden Sie passende Konnektoren.']);
  });

  it('falls back to elements only when allowElementFallback is true and brief is empty', () => {
    const elements: ActivityElement[] = [
      {
        id: 'el-txt',
        type: 'text',
        title: 'Aufgabenstellung',
        instruction: 'Lesen Sie aufmerksam.',
        instructionDe: '',
        showGerman: false,
        points: 0,
        bodyText: 'Beschreiben Sie Ihren Tagesablauf auf Deutsch.',
      },
    ];

    assert.equal(
      getVisibleBriefData({ brief: '', instructions: [], elements }).briefText,
      ''
    );
    assert.equal(
      getVisibleBriefData(
        { brief: '', instructions: [], elements },
        { allowElementFallback: true }
      ).briefText,
      'Beschreiben Sie Ihren Tagesablauf auf Deutsch.'
    );
  });
});

describe('isDuplicateBriefBlock & filterRedundantPromptElements', () => {
  it('filters a hydrated asg-brief block that duplicates assignment brief and instructions', () => {
    const assignment = {
      brief: 'Schreiben Sie einen kurzen Aufsatz über Verkehrsmittel.',
      instructions: ['Nennen Sie zwei Vorteile.', 'Nennen Sie einen Nachteil.'],
    };

    const briefBlock: ActivityElement = {
      id: 'asg-brief-123',
      type: 'text',
      title: 'Assignment Brief',
      instruction: 'Review the goal and deliverable expectations carefully.',
      instructionDe: '',
      showGerman: false,
      points: 0,
      bodyText:
        'Schreiben Sie einen kurzen Aufsatz über Verkehrsmittel.\n\n1. Nennen Sie zwei Vorteile.\n2. Nennen Sie einen Nachteil.',
    };

    const writeBlock: ActivityElement = {
      id: 'asg-write-456',
      type: 'writing',
      title: 'Your Submission Response',
      instruction: 'Draft your complete solution or analysis below.',
      instructionDe: '',
      showGerman: false,
      points: 100,
      minWords: 100,
    };

    assert.equal(isDuplicateBriefBlock(briefBlock, assignment), true);
    const filtered = filterRedundantPromptElements([briefBlock, writeBlock], assignment);
    assert.deepEqual(filtered.map((el) => el.id), ['asg-write-456']);
  });

  it('preserves text blocks with distinct German content or unique bodyText', () => {
    const assignment = {
      brief: 'Schreiben Sie eine Nachricht.',
      instructions: [],
    };

    const helperVocabBlock: ActivityElement = {
      id: 'el-vocab',
      type: 'text',
      title: 'Wortschatz-Hilfe',
      instruction: 'Nutzen Sie diese Redemittel.',
      instructionDe: 'Nutzen Sie diese Redemittel für Ihren Brief.',
      showGerman: true,
      points: 0,
      bodyText: 'Sehr geehrte Frau Weber, leider muss ich...',
    };

    assert.equal(isDuplicateBriefBlock(helperVocabBlock, assignment), false);
    const filtered = filterRedundantPromptElements([helperVocabBlock], assignment);
    assert.equal(filtered.length, 1);
  });
});

describe('isGenericDefaultWritingMinWords', () => {
  it('flags unedited hydrated asg-write and AI draft generic 100-word defaults', () => {
    assert.equal(
      isGenericDefaultWritingMinWords({
        id: 'asg-write-abc',
        type: 'writing',
        title: 'Your Submission Response',
        instruction: 'Draft your complete solution or analysis below.',
        instructionDe: '',
        minWords: 100,
      }),
      true
    );

    assert.equal(
      isGenericDefaultWritingMinWords({
        id: 'el-ai-1',
        type: 'writing',
        title: 'Written Submission',
        instruction: 'Compose your complete response below.',
        instructionDe: '',
        minWords: 100,
      }),
      true
    );
  });

  it('preserves actual configured word constraints and German-instructed blocks', () => {
    // Non-100 configured constraint even on hydrated block
    assert.equal(
      isGenericDefaultWritingMinWords({
        id: 'asg-write-abc',
        type: 'writing',
        title: 'Your Submission Response',
        instruction: 'Draft your complete solution or analysis below.',
        instructionDe: '',
        minWords: 60,
      }),
      false
    );

    // Explicitly configured 100 words on a custom or German-titled block
    assert.equal(
      isGenericDefaultWritingMinWords({
        id: 'el-custom-tp',
        type: 'writing',
        title: 'Textproduktion',
        instruction: 'Schreiben Sie ca. 100 Wörter.',
        instructionDe: 'Schreiben Sie ca. 100 Wörter.',
        minWords: 100,
      }),
      false
    );

    // Customized title on hydrated block
    assert.equal(
      isGenericDefaultWritingMinWords({
        id: 'asg-write-abc',
        type: 'writing',
        title: 'Aufsatz (100 Wörter)',
        instruction: 'Draft your complete solution or analysis below.',
        instructionDe: '',
        minWords: 100,
      }),
      false
    );
  });
});
