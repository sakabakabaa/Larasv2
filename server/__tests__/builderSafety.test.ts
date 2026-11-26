import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  checkPublishIssues,
  importDocumentText,
  isSafeBuilderUrl,
  validateBuilderText,
} from '../../src/shared/publishIssues.ts';

test('builder validation and publish issues block unsafe URLs and oversized fields, and importDocumentText emits unique IDs', () => {
  assert.equal(isSafeBuilderUrl('https://example.com/file.pdf'), true);
  assert.equal(isSafeBuilderUrl('http://localhost:5173/test'), true);
  assert.equal(isSafeBuilderUrl('/api/files/signed/abc123'), true);
  assert.equal(isSafeBuilderUrl('/src/assets/images/course_data_science_1795599364191.jpg'), true);
  assert.equal(isSafeBuilderUrl('javascript:alert(1)'), false);
  assert.equal(isSafeBuilderUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeBuilderUrl('data:image/png;base64,AAAA'), false);
  assert.equal(isSafeBuilderUrl('//evil.example/x'), false);

  assert.match(validateBuilderText([{ id: '1', linkUrl: 'javascript:alert(1)' }]) ?? '', /valid http\(s\)/);
  assert.match(validateBuilderText([{ id: '2', mediaUrl: 'data:image/png;base64,AAAA' }]) ?? '', /valid http\(s\)/);
  assert.equal(validateBuilderText([{ id: '3', linkUrl: '/api/files/signed/tok', mediaUrl: 'https://cdn.example.com/a.png' }]), null);

  assert.match(validateBuilderText([{ id: '4', title: 'x'.repeat(501) }]) ?? '', /too long/);
  assert.match(validateBuilderText([{ id: '5', bodyText: 'x'.repeat(50001) }]) ?? '', /too long/);
  assert.match(validateBuilderText([{ id: '6', options: ['x'.repeat(2001)] }]) ?? '', /too long/);
  assert.match(validateBuilderText([{ id: '7', pairs: [{ left: 'x'.repeat(2001), right: 'ok' }] }]) ?? '', /too long/);
  assert.match(validateBuilderText([{ id: '8', explainerSteps: [{ heading: 'ok', detail: 'x'.repeat(10001) }] }]) ?? '', /too long/);

  const issues = checkPublishIssues([
    { id: 'u1', type: 'link_file', title: 'Bad Link', linkUrl: 'javascript:alert(1)' },
    { id: 'u2', type: 'image', title: 'Bad Img', altText: 'Img', mediaUrl: 'data:text/html,hi' },
  ]);
  assert.equal(issues.mustFix.length, 2);

  const firstImport = importDocumentText('# Heading\nParagraph');
  const secondImport = importDocumentText('# Heading\nParagraph');
  assert.equal(firstImport.length, 2);
  assert.notEqual(firstImport[0].id, firstImport[1].id);
  assert.notEqual(firstImport[0].id, secondImport[0].id);
  assert.notEqual(firstImport[1].id, secondImport[1].id);
});

test('builder Express routes reject unsafe URLs, bound raw contentBase64, and emit non-colliding import IDs', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  await db.insert(schema.users).values({
    id: 'bs-lec',
    role: 'dosen',
    name: 'BS Lec',
    email: 'bs-lec@example.test',
    initials: 'BL',
  });

  await db.insert(schema.courses).values({
    id: 'bs-course',
    lecturerId: 'bs-lec',
    code: 'BS-101',
    title: 'Builder Safety',
    instructor: 'BS Lec',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  });

  await db.insert(schema.liveSessions).values({
    id: 'bs-sess',
    courseId: 'bs-course',
    title: 'BS Session',
    scheduledDate: '2026-12-01',
    startTime: '10:00',
    joinWindowLabel: '10:00',
    elements: [],
    versions: [],
  });

  const lecSession = await createSession('bs-lec');
  const server = app.listen(0);
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;

  const call = (path: string, method: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${lecSession.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    const jsUrlSave = await call('/api/live-sessions/bs-sess/elements', 'PATCH', {
      elements: [{ id: 'e1', type: 'link_file', title: 'L', linkUrl: 'javascript:alert(1)' }],
    });
    assert.equal(jsUrlSave.status, 400);

    const dataUrlSave = await call('/api/live-sessions/bs-sess/elements', 'PATCH', {
      elements: [{ id: 'e2', type: 'image', title: 'I', altText: 'A', mediaUrl: 'data:image/svg+xml,<svg/>' }],
    });
    assert.equal(dataUrlSave.status, 400);

    // Even if an unsafe URL existed in DB, publish rejects with 422
    await db
      .update(schema.liveSessions)
      .set({ elements: [{ id: 'e3', type: 'link_file', title: 'Bad', linkUrl: 'javascript:void(0)' }] })
      .where(eq(schema.liveSessions.id, 'bs-sess'));
    const publishBad = await call('/api/live-sessions/bs-sess/publish', 'POST', { status: 'live' });
    assert.equal(publishBad.status, 422);

    // Huge whitespace-padded contentBase64 is bounded BEFORE stripping whitespace or decoding
    const paddedB64 = `${' '.repeat(1600000)}${Buffer.from('hello').toString('base64')}`;
    const paddedRes = await call('/api/builder/import-document', 'POST', {
      fileName: 'notes.txt',
      mimeType: 'text/plain',
      contentBase64: paddedB64,
    });
    assert.equal(paddedRes.status, 413);

    // Repeat imports return unique IDs
    const imp1 = await (await call('/api/builder/import-document', 'POST', { text: '# One\nTwo' })).json() as {
      elements: { id: string }[];
    };
    const imp2 = await (await call('/api/builder/import-document', 'POST', { text: '# One\nTwo' })).json() as {
      elements: { id: string }[];
    };
    assert.notEqual(imp1.elements[0].id, imp2.elements[0].id);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
