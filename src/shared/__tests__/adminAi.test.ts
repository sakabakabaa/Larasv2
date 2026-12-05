import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicCourseProposals,
  buildDeterministicOpsDigest,
  mergeAiCourseProposalsResponse,
  mergeAiOpsDigestResponse,
} from '../adminAi';

describe('Admin AI Phase 1 helpers', () => {
  it('builds a deterministic ops digest with clustered error routes and prioritized actions', () => {
    const digest = buildDeterministicOpsDigest({
      locale: 'en',
      overview: {
        openTickets: 3,
        unreadMessages: 2,
        notActivated: 4,
        errors24h: 12,
        failedAiCalls24h: 1,
        aiStatus: { configured: true, defaultProvider: 'Gemini' },
      },
      courses: [
        {
          id: 'c1',
          code: 'JR241',
          title: 'Lesen A1',
          termId: null,
          archivedAt: null,
          studentCount: 25,
          unassignedStudentCount: 3,
          enrollment: { mode: 'closed', closesAt: null },
          lastActivityAt: '2026-12-01T00:00:00Z',
        },
      ],
      terms: [
        {
          id: 't1',
          name: 'Ganjil 2026/2027',
          semester: 'ganjil',
          academicYear: '2026/2027',
          isCurrent: true,
          startDate: '2026-09-01',
          endDate: '2027-01-31',
        },
      ],
      recentErrors: [
        { route: '/api/ai/student/chat', statusCode: 500, message: 'Timeout', source: 'server' },
        { route: '/api/ai/student/chat', statusCode: 500, message: 'Timeout', source: 'server' },
        { route: '/api/courses', statusCode: 400, message: 'Bad request', source: 'server' },
      ],
      now: new Date('2026-12-05T00:00:00Z'),
    });

    assert.equal(digest.source, 'rules');
    assert.equal(digest.healthStatus, 'critical');
    assert.equal(digest.errorClusters[0]?.route, '/api/ai/student/chat');
    assert.equal(digest.errorClusters[0]?.count, 2);
    assert.ok(digest.actionItems.some((a) => a.targetView === 'galat'));
    assert.ok(digest.actionItems.some((a) => a.targetView === 'admin_courses'));
  });

  it('proposes term links for unlinked courses and archives for stale empty courses', () => {
    const res = buildDeterministicCourseProposals(
      [
        {
          id: 'c1',
          code: 'JR101',
          title: 'Deutsch I',
          semester: 'Ganjil 2026/2027',
          termId: null,
          curriculumSemester: null,
          archivedAt: null,
          studentCount: 20,
          unassignedStudentCount: 0,
          enrollment: { mode: 'closed', closesAt: null },
          lastActivityAt: '2026-12-01T00:00:00Z',
        },
        {
          id: 'c2',
          code: 'OLD01',
          title: 'Legacy Course',
          semester: 'Genap 2024/2025',
          termId: 't-old',
          curriculumSemester: 2,
          archivedAt: null,
          studentCount: 0,
          unassignedStudentCount: 0,
          enrollment: { mode: 'closed', closesAt: null },
          lastActivityAt: '2025-05-01T00:00:00Z',
        },
      ],
      [
        {
          id: 't1',
          name: 'Ganjil 2026/2027',
          semester: 'ganjil',
          academicYear: '2026/2027',
          isCurrent: true,
          startDate: '2026-09-01',
          endDate: '2027-01-31',
        },
      ],
      'en',
      new Date('2026-12-05T00:00:00Z')
    );

    assert.equal(res.proposals.length, 2);
    assert.equal(res.proposals[0]?.kind, 'link_term');
    assert.equal(res.proposals[0]?.proposedTermId, 't1');
    assert.equal(res.proposals[0]?.proposedCurriculumSemester, 1);
    assert.equal(res.proposals[1]?.kind, 'archive');
    assert.equal(res.proposals[1]?.courseId, 'c2');
  });

  it('rejects hallucinated courseIds, termIds, and invalid targetViews from AI JSON', () => {
    const fallbackDigest = buildDeterministicOpsDigest({
      locale: 'en',
      overview: {
        openTickets: 0,
        unreadMessages: 0,
        notActivated: 0,
        errors24h: 0,
        failedAiCalls24h: 0,
        aiStatus: { configured: true, defaultProvider: 'Gemini' },
      },
      courses: [],
      terms: [
        {
          id: 't1',
          name: 'Ganjil 2026/2027',
          semester: 'ganjil',
          academicYear: '2026/2027',
          isCurrent: true,
          startDate: '2026-09-01',
          endDate: '2027-01-31',
        },
      ],
      recentErrors: [],
    });

    const mergedDigest = mergeAiOpsDigestResponse(
      JSON.stringify({
        healthStatus: 'attention',
        headline: 'AI headline',
        summary: 'AI summary',
        actionItems: [
          { severity: 'high', title: 'Valid', detail: 'Check logs', targetView: 'galat' },
          { severity: 'high', title: 'Invalid route', detail: 'Nope', targetView: 'rm_rf_root' },
        ],
      }),
      fallbackDigest,
      { modelUsed: 'gemini-2.5-flash', providerName: 'Gemini' }
    );
    assert.equal(mergedDigest.source, 'ai');
    assert.equal(mergedDigest.actionItems.length, 1);
    assert.equal(mergedDigest.actionItems[0]?.targetView, 'galat');

    const fallbackProposals = buildDeterministicCourseProposals([], [], 'en');
    const mergedProposals = mergeAiCourseProposalsResponse(
      JSON.stringify({
        summary: 'Cleaned up',
        proposals: [
          {
            courseId: 'c1',
            kind: 'link_term',
            proposedTermId: 't1',
            proposedCurriculumSemester: 3,
            reason: 'Matches term',
            confidence: 'high',
          },
          {
            courseId: 'nonexistent',
            kind: 'archive',
            reason: 'Hallucinated course',
            confidence: 'high',
          },
          {
            courseId: 'c2',
            kind: 'link_term',
            proposedTermId: 'nonexistent-term',
            reason: 'Hallucinated term',
            confidence: 'high',
          },
        ],
      }),
      fallbackProposals,
      new Map([
        ['c1', { id: 'c1', code: 'JR101', title: 'Deutsch', semester: 'Ganjil' }],
        ['c2', { id: 'c2', code: 'JR102', title: 'Lesen', semester: 'Ganjil' }],
      ]),
      new Map([['t1', { id: 't1', name: 'Ganjil 2026/2027' }]]),
      { modelUsed: 'gemini-2.5-flash', providerName: 'Gemini' }
    );

    assert.equal(mergedProposals.source, 'ai');
    assert.equal(mergedProposals.proposals.length, 1);
    assert.equal(mergedProposals.proposals[0]?.courseId, 'c1');
    assert.equal(mergedProposals.proposals[0]?.proposedTermId, 't1');
  });
});
