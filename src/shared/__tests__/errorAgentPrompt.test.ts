import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCodingAgentErrorPrompt,
  inferLikelyErrorFiles,
} from '../errorAgentPrompt';

describe('buildCodingAgentErrorPrompt', () => {
  it('infers likely server files for AI and admin routes', () => {
    const aiFiles = inferLikelyErrorFiles({
      source: 'server',
      route: '/api/ai/student/chat',
      aiProviderId: 'prov-1',
    });
    assert.ok(aiFiles.includes('server.ts'));
    assert.ok(aiFiles.includes('server/aiService.ts'));

    const ticketFiles = inferLikelyErrorFiles({
      source: 'server',
      route: '/api/admin/tickets/SUP-1/reply',
      aiProviderId: null,
    });
    assert.ok(ticketFiles.includes('server/repositories/guestSupportRepo.ts'));
  });

  it('builds a structured Markdown prompt with metadata, notes, and verification steps', () => {
    const prompt = buildCodingAgentErrorPrompt(
      {
        id: 'err-1',
        source: 'server',
        route: '/api/courses/c1/term',
        method: 'PATCH',
        status: 500,
        requestId: 'req-123',
        errorCode: 'INTERNAL_ERROR',
        summary: 'Cannot read properties of undefined',
        occurrences: 4,
        redactedUserId: 'usr_***9a',
        userRole: 'admin',
        linkedTicketRef: 'SUP-42',
        aiProviderId: null,
        createdAt: '2026-12-05T10:00:00Z',
      },
      'Triggered right after clicking bulk assign'
    );

    assert.ok(prompt.includes('PATCH /api/courses/c1/term'));
    assert.ok(prompt.includes('`500` (`INTERNAL_ERROR`)'));
    assert.ok(prompt.includes('SUP-42'));
    assert.ok(prompt.includes('Triggered right after clicking bulk assign'));
    assert.ok(prompt.includes('server/repositories/coursesRepo.ts'));
    assert.ok(prompt.includes('npx tsc --noEmit'));
  });
});
