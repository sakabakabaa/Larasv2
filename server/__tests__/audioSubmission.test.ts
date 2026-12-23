import test from 'node:test';
import assert from 'node:assert/strict';

test('audio submissions validate MIME, normalize codecs, reject empty/unsafe payloads, and stream back', async () => {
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

  await db.insert(schema.users).values([
    { id: 'aud-lec', role: 'dosen', name: 'Dr. Audio Lec', email: 'aud-lec@example.test', initials: 'AL' },
    { id: 'aud-stu', role: 'mahasiswa', name: 'Audio Student', email: 'aud-stu@example.test', nim: '299001', initials: 'AS' },
  ]);

  await db.insert(schema.courses).values({
    id: 'aud-course',
    lecturerId: 'aud-lec',
    code: 'AUD-101',
    title: 'Audio Course',
    instructor: 'Dr. Audio Lec',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: false, dailyMessageLimit: 0, usedToday: 0, hintsOnly: true, allowedFeatures: [] },
  });

  const now = new Date();

  await db.insert(schema.enrollments).values({
    id: 'aud-enr',
    courseId: 'aud-course',
    studentId: 'aud-stu',
  });

  await db.insert(schema.assignments).values({
    id: 'aud-asg',
    courseId: 'aud-course',
    title: 'Oral Speaking Task',
    category: 'Assignments',
    dueDate: '2099-12-31',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 5,
    publicToken: 'aud-pub',
    published: true,
    brief: 'Record your voice answer.',
    instructions: [],
    rubric: [],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  const sessStu = await createSession('aud-stu');
  const sessLec = await createSession('aud-lec');

  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const req = (token: string, method: string, urlPath: string, body?: unknown) =>
    fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  try {
    // 1. Disallowed MIME type for mode:'audio' must be rejected with 415
    const badMimeRes = await req(sessStu.token, 'POST', '/api/assignments/aud-asg/submit', {
      mode: 'audio',
      attachmentName: 'evil.html',
      attachmentMimeType: 'text/html',
      attachmentContentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      audioDurationSec: 3,
    });
    assert.equal(badMimeRes.status, 415, 'non-audio MIME must be rejected on audio submit');

    // A recording must be present: a name and a duration alone are not a submission
    const missingAudioRes = await req(sessStu.token, 'POST', '/api/assignments/aud-asg/submit', {
      mode: 'audio',
      attachmentName: 'oral_recording_12s.webm',
      audioDurationSec: 12,
    });
    assert.equal(missingAudioRes.status, 400, 'audio submit without audio must be rejected');

    // 2. Empty audio payload must be rejected with 400
    const emptyAudioRes = await req(sessStu.token, 'POST', '/api/assignments/aud-asg/submit', {
      mode: 'audio',
      attachmentName: 'oral.webm',
      attachmentMimeType: 'audio/webm;codecs=opus',
      attachmentContentBase64: '   ',
      audioDurationSec: 1,
    });
    assert.equal(emptyAudioRes.status, 400, 'empty audio payload must be rejected');

    // 3. Real WebM bytes with codec suffix should save and stream back as audio/webm
    const webmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);
    const webmRes = await req(sessStu.token, 'POST', '/api/assignments/aud-asg/submit', {
      mode: 'audio',
      attachmentName: 'oral_recording_1001.webm',
      attachmentMimeType: 'audio/webm;codecs=opus',
      attachmentContentBase64: webmBytes.toString('base64'),
      audioDurationSec: 4,
    });
    assert.equal(webmRes.status, 200);
    const webmBody = (await webmRes.json()) as { submission: { id: string; attachmentName: string } };
    assert.equal(webmBody.submission.attachmentName, 'oral_recording_1001.webm');

    const lecStreamWebm = await req(sessLec.token, 'GET', `/api/submissions/${webmBody.submission.id}/attachment-content`);
    assert.equal(lecStreamWebm.status, 200);
    assert.equal(lecStreamWebm.headers.get('content-type')?.split(';')[0], 'audio/webm');
    const streamedWebm = Buffer.from(await lecStreamWebm.arrayBuffer());
    assert.deepEqual(streamedWebm, webmBytes);

    // 4. Safari audio/mp4 saved as .m4a should save and stream back as audio/mp4
    const mp4Bytes = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
    const m4aRes = await req(sessStu.token, 'POST', '/api/assignments/aud-asg/submit', {
      mode: 'audio',
      attachmentName: 'oral_recording_1002.m4a',
      attachmentMimeType: 'audio/mp4',
      attachmentContentBase64: mp4Bytes.toString('base64'),
      audioDurationSec: 5,
    });
    assert.equal(m4aRes.status, 200);
    const m4aBody = (await m4aRes.json()) as { submission: { id: string; attachmentName: string } };

    const lecStreamM4a = await req(sessLec.token, 'GET', `/api/submissions/${m4aBody.submission.id}/attachment-content`);
    assert.equal(lecStreamM4a.status, 200);
    assert.equal(lecStreamM4a.headers.get('content-type')?.split(';')[0], 'audio/mp4');
    assert.deepEqual(Buffer.from(await lecStreamM4a.arrayBuffer()), mp4Bytes);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }
});
