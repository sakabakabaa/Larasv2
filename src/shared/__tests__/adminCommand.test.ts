import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  interpretAdminCommandDeterministic,
  mergeAiAdminCommandResponse,
} from '../adminCommand';

describe('Admin AI Command Bar (Phase 3)', () => {
  const baseOverview = {
    openTickets: 3,
    unreadMessages: 2,
    notActivated: 5,
    errors24h: 4,
    failedAiCalls24h: 1,
  };
  const terms = [
    { id: 't1', name: 'Ganjil 2026/2027', semester: 'ganjil', academicYear: '2026/2027', isCurrent: true },
  ];
  const courses = [
    {
      id: 'c1',
      code: 'JR241',
      title: 'Lesen A1',
      semester: '',
      termId: null,
      curriculumSemester: 1,
      studentCount: 30,
      unassignedStudentCount: 4,
      archivedAt: null,
    },
    {
      id: 'c2',
      code: 'JR242',
      title: 'Schreiben A1',
      semester: 'Ganjil 2026/2027',
      termId: 't1',
      curriculumSemester: 1,
      studentCount: 32,
      unassignedStudentCount: 0,
      archivedAt: null,
    },
  ];

  it('proposes bulk assign_courses_term mutation when admin asks to assign unlinked courses', () => {
    const res = interpretAdminCommandDeterministic({
      query: 'Assign all unlinked courses to Ganjil 2026/2027',
      locale: 'en',
      overview: baseOverview,
      courses,
      terms,
      tickets: [],
      users: [],
    });

    assert.ok(res.proposedMutation);
    assert.equal(res.proposedMutation?.action.kind, 'assign_courses_term');
    if (res.proposedMutation?.action.kind === 'assign_courses_term') {
      assert.deepEqual(res.proposedMutation.action.courseIds, ['c1']);
      assert.equal(res.proposedMutation.action.termId, 't1');
    }
  });

  it('finds courses with unassigned students and open support tickets', () => {
    const unassigned = interpretAdminCommandDeterministic({
      query: 'courses with unassigned students',
      locale: 'en',
      overview: baseOverview,
      courses,
      terms,
      tickets: [],
      users: [],
    });
    assert.equal(unassigned.items.length, 1);
    assert.ok(unassigned.items[0]?.title.includes('JR241'));

    const ticketRes = interpretAdminCommandDeterministic({
      query: 'open support tickets',
      locale: 'en',
      overview: baseOverview,
      courses,
      terms,
      tickets: [
        {
          ref: 'SUP-42',
          subject: 'Forgot password',
          pipelineStatus: 'baru',
          priority: 'high',
          source: 'student',
          unreadCount: 1,
        },
      ],
      users: [],
    });
    assert.equal(ticketRes.items.length, 1);
    assert.deepEqual(ticketRes.items[0]?.action, {
      kind: 'navigate',
      view: 'dukungan',
      ticketRef: 'SUP-42',
    });
  });

  it('rejects hallucinated courseIds or termIds from AI command JSON', () => {
    const fallback = interpretAdminCommandDeterministic({
      query: 'status',
      locale: 'en',
      overview: baseOverview,
      courses,
      terms,
      tickets: [],
      users: [],
    });

    const merged = mergeAiAdminCommandResponse(
      JSON.stringify({
        answer: 'AI summary',
        proposedMutation: {
          label: 'Bad mutation',
          summary: 'Should be rejected',
          action: {
            kind: 'assign_courses_term',
            courseIds: ['fake-course'],
            courseCodes: ['FAKE'],
            termId: 'fake-term',
            termLabel: 'Fake Term',
          },
        },
      }),
      fallback,
      new Set(['c1', 'c2']),
      new Set(['t1']),
      { modelUsed: 'gemini-2.5-flash', providerName: 'Gemini' }
    );

    assert.equal(merged.source, 'ai');
    assert.equal(merged.answer, 'AI summary');
    assert.equal(merged.proposedMutation, null);
  });
});
