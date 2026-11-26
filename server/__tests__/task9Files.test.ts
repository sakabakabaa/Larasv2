import test from 'node:test';
import assert from 'node:assert/strict';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { courses, courseFiles, users } from '../db/schema.ts';
import * as filesRepo from '../repositories/filesRepo.ts';

test('file soft delete hides it from lists and AI context, then restores it', async (t) => {
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  await runMigrations();
  t.after(async () => closeDatabase());
  const db = getDb();
  await db.insert(users).values({ id: 'f-lecturer', role: 'dosen', name: 'Lecturer', email: 'f@example.test', initials: 'F', passwordHash: 'hash', emailVerified: true });
  await db.insert(courses).values({ id: 'f-course', lecturerId: 'f-lecturer', code: 'F', title: 'Files', instructor: 'Lecturer', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(courseFiles).values({ id: 'f-file', courseId: 'f-course', name: 'Notes', kind: 'doc', size: '1 KB', sizeBytes: 10, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'trusted', attachedToAI: true, tags: [], versions: [], trashed: false });
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 1);
  const deleted = await filesRepo.softDeleteFileRecord('f-file');
  assert.ok(deleted?.deletedAt);
  assert.equal((await filesRepo.listFilesForCourses(['f-course'])).length, 0);
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 0);
  await filesRepo.restoreFileRecord('f-file');
  assert.equal((await filesRepo.listCourseContextFiles('f-course')).length, 1);
});
