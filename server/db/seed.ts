import 'dotenv/config';
import { sql } from 'drizzle-orm';
import { closeDatabase, getDb, runMigrations } from './client.ts';
import * as s from './schema.ts';
import { hashPassword } from '../security.ts';
import {
  INITIAL_AGENT_TASKS,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_COURSES,
  INITIAL_EXAMS,
  INITIAL_FILES,
  INITIAL_FOLDERS,
  INITIAL_LESSONS,
  INITIAL_LIVE_SESSIONS,
  INITIAL_QA_POSTS,
  INITIAL_RECOMMENDATIONS,
  INITIAL_RELEASE_HISTORY,
  INITIAL_SUBMISSIONS,
  STUDENTS,
} from '../../src/data/seedData.ts';

const SEED_MARKER_KEY = 'initial_seed_completed';

/**
 * One-time database seed from src/data/seedData.ts.
 * Runs ONLY when explicitly opted-in via SEED_DB=true AND the database is empty.
 * Never reseeds on restart.
 */
export async function runOneTimeSeedIfEnabled(): Promise<{ seeded: boolean; reason: string }> {
  if (process.env.SEED_DB !== 'true') {
    return { seeded: false, reason: 'SEED_DB flag is not enabled.' };
  }

  const db = getDb();

  return await db.transaction(async (tx) => {
    const existingMarker = await tx
      .select()
      .from(s.appMeta)
      .where(sql`${s.appMeta.id} = ${SEED_MARKER_KEY}`)
      .limit(1);

    if (existingMarker.length > 0) {
      return { seeded: false, reason: 'Database was already seeded previously.' };
    }

    const userCountRes = await tx.select({ count: sql<number>`count(*)::int` }).from(s.users);
    const courseCountRes = await tx.select({ count: sql<number>`count(*)::int` }).from(s.courses);

    if ((userCountRes[0]?.count ?? 0) > 0 || (courseCountRes[0]?.count ?? 0) > 0) {
      await tx
        .insert(s.appMeta)
        .values({ id: SEED_MARKER_KEY, value: new Date().toISOString() })
        .onConflictDoNothing();
      return { seeded: false, reason: 'Database is not empty; skipping one-time seed.' };
    }

    const initialLecturerPassword = process.env.DEMO_LECTURER_PASSWORD?.trim() || '';
    const initialStudentPassword = process.env.DEMO_STUDENT_PASSWORD?.trim() || '';
    const isProd = process.env.NODE_ENV === 'production';
    const initialAdminPassword =
      process.env.DEMO_ADMIN_PASSWORD?.trim() || (!isProd ? initialLecturerPassword : '');
    const hasEnvAdminBootstrap = Boolean(
      process.env.ADMIN_BOOTSTRAP_EMAIL?.trim() &&
        process.env.ADMIN_BOOTSTRAP_PASSWORD &&
        process.env.ADMIN_BOOTSTRAP_PASSWORD.trim().length > 0
    );
    const lecturerHash = initialLecturerPassword ? hashPassword(initialLecturerPassword) : null;
    const studentHash = initialStudentPassword ? hashPassword(initialStudentPassword) : null;
    const adminHash = initialAdminPassword ? hashPassword(initialAdminPassword) : null;

    if (initialLecturerPassword || initialAdminPassword) {
      await tx
        .insert(s.appMeta)
        .values({ id: 'workspace_claimed', value: 'true' })
        .onConflictDoNothing();
    }

    // 1. Seed admin (unless ADMIN_BOOTSTRAP_* will provision it), faculty & student users
    const seededUsers: (typeof s.users.$inferInsert)[] = [
      ...(!hasEnvAdminBootstrap
        ? [
            {
              id: 'adm-platform',
              role: 'admin' as const,
              status: 'active' as const,
              name: 'Platform Administrator',
              email: 'admin@larasv2.test',
              initials: 'PA',
              language: 'id',
              passwordHash: adminHash,
              passwordHashAlgo: 'scrypt' as const,
              mustChangePassword: false,
              emailVerified: true,
              recoveryPromptDismissed: true,
              welcomeTourSeen: true,
            },
          ]
        : []),
      {
        id: 'dos-rostova',
        role: 'dosen',
        name: 'Dr. Elena Rostova',
        email: 'elena.rostova@larasv2.test',
        initials: 'ER',
        language: 'en',
        passwordHash: lecturerHash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: false,
        emailVerified: true,
        recoveryEmail: 'elena.backup@faculty.larasv2.test',
        recoveryPromptDismissed: true,
        welcomeTourSeen: false,
      },
      {
        id: 'dos-vance',
        role: 'dosen',
        name: 'Prof. Marcus Vance',
        email: 'marcus.vance@larasv2.test',
        initials: 'MV',
        language: 'id',
        passwordHash: lecturerHash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: false,
        emailVerified: true,
        recoveryPromptDismissed: true,
        welcomeTourSeen: true,
      },
      {
        id: 'dos-nair',
        role: 'dosen',
        name: 'Prof. Priya Nair',
        email: 'priya.nair@larasv2.test',
        initials: 'PN',
        language: 'en',
        passwordHash: lecturerHash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: false,
        emailVerified: true,
        recoveryPromptDismissed: true,
        welcomeTourSeen: true,
      },
      ...STUDENTS.map((stu) => ({
        id: stu.id,
        role: 'mahasiswa' as const,
        name: stu.name,
        email: stu.email,
        nim: stu.nim,
        major: stu.major,
        year: stu.year,
        initials: stu.initials,
        language: stu.language,
        passwordHash: studentHash,
        passwordHashAlgo: 'scrypt' as const,
        mustChangePassword: Boolean(stu.mustChangePassword),
        emailVerified: stu.id !== 'stu-maya' && stu.id !== 'stu-ethan',
        recoveryEmail: stu.id === 'stu-liam' ? 'liam.personal@mail.edu' : null,
        recoveryPromptDismissed: stu.id !== 'stu-maya' && stu.id !== 'stu-ethan',
        welcomeTourSeen: stu.id !== 'stu-maya' && stu.id !== 'stu-ethan',
        activatedBy: stu.activatedBy ?? 'Dr. Elena Rostova',
        activatedAt: stu.activatedAt ? new Date(stu.activatedAt) : new Date(),
        practiceSessionsCount: stu.practiceSessionsCount,
        feedbackUptakeRate: stu.feedbackUptakeRate,
      })),
    ];

    await tx.insert(s.users).values(seededUsers);

    // 2. Seed courses (owned by Dr. Elena Rostova except DAF 304 owned by Prof. Marcus Vance)
    const courseOwnerMap: Record<string, string> = {
      'data-101': 'dos-rostova',
      'psyc-215': 'dos-rostova',
      'econ-102': 'dos-rostova',
      'hist-204': 'dos-vance',
    };

    await tx.insert(s.courses).values(
      INITIAL_COURSES.map((c) => ({
        id: c.id,
        lecturerId: courseOwnerMap[c.id] ?? 'dos-rostova',
        code: c.code,
        title: c.title,
        instructor: c.instructor,
        semester: c.semester,
        accentColor: c.accentColor,
        coverImage: c.coverImage,
        scheduleLabel: c.scheduleLabel,
        nextClassLabel: c.nextClassLabel,
        meeting: c.meeting,
        weights: c.weights,
        cplOutcomes: c.cplOutcomes,
        cpmkOutcomes: c.cpmkOutcomes,
        subCpmkOutcomes: c.subCpmkOutcomes,
        sections: c.sections,
        assessmentComponents: c.assessmentComponents,
        courseDetails: c.courseDetails,
        classGroups: ['A', 'B'],
        studentAILimits: c.studentAILimits,
      }))
    );

    // 3. Seed enrollments (all seeded students enrolled in all 4 seeded courses, split across Class A / B)
    const enrollmentRows: (typeof s.enrollments.$inferInsert)[] = [];
    const halfIdx = Math.ceil(STUDENTS.length / 2);
    for (const c of INITIAL_COURSES) {
      STUDENTS.forEach((stu, idx) => {
        enrollmentRows.push({
          id: `enr-${c.id}-${stu.id}`,
          courseId: c.id,
          studentId: stu.id,
          status: 'active',
          classGroup: idx < halfIdx ? 'A' : 'B',
        });
      });
    }
    await tx.insert(s.enrollments).values(enrollmentRows);

    // 4. Seed exams
    if (INITIAL_EXAMS.length > 0) {
      await tx.insert(s.courseExams).values(
        INITIAL_EXAMS.map((e) => ({
          id: e.id,
          courseId: e.courseId,
          title: e.title,
          date: e.date,
          time: e.time,
          room: e.room,
        }))
      );
    }

    // 5. Seed lessons + initial completions for Maya Chen
    if (INITIAL_LESSONS.length > 0) {
      await tx.insert(s.lessons).values(
        INITIAL_LESSONS.map((l) => ({
          id: l.id,
          courseId: l.courseId,
          week: l.week,
          topic: l.topic,
          title: l.title,
          type: l.type,
          duration: l.duration,
          summary: l.summary,
          contentBlocks: l.contentBlocks,
          slides: l.slides ?? null,
          videoDuration: l.videoDuration ?? null,
          videoTranscript: l.videoTranscript ?? null,
          attachments: l.attachments,
          baseCompletedCount: Math.max(0, l.studentsCompletedCount - (l.completed ? 1 : 0)),
          elements: l.elements ?? null,
          activities: l.activities ?? null,
          versions: l.versions ?? null,
        }))
      );

      const completedLessons = INITIAL_LESSONS.filter((l) => l.completed);
      if (completedLessons.length > 0) {
        await tx.insert(s.lessonCompletions).values(
          completedLessons.map((l) => ({
            id: `lc-${l.id}-stu-maya`,
            lessonId: l.id,
            studentId: 'stu-maya',
          }))
        );
      }
    }

    // 6. Seed attendance sessions & records
    for (const att of INITIAL_ATTENDANCE) {
      await tx.insert(s.attendanceSessions).values({
        id: att.id,
        courseId: att.courseId,
        title: att.title,
        date: att.date,
      });
      const recEntries = Object.entries(att.records);
      if (recEntries.length > 0) {
        await tx.insert(s.attendanceRecords).values(
          recEntries.map(([studentId, status]) => ({
            id: `ar-${att.id}-${studentId}`,
            sessionId: att.id,
            studentId,
            status,
          }))
        );
      }
    }

    // 7. Seed live sessions & attempts
    for (const sess of INITIAL_LIVE_SESSIONS) {
      const start = new Date(`${sess.scheduledDate} ${sess.startTime}`);
      await tx.insert(s.liveSessions).values({
        id: sess.id,
        courseId: sess.courseId,
        title: sess.title,
        scheduledDate: sess.scheduledDate,
        startTime: sess.startTime,
        joinWindowLabel: sess.joinWindowLabel,
        joinWindowOpen: sess.joinWindowOpen,
        joinUntil: new Date((Number.isNaN(start.getTime()) ? Date.now() : start.getTime()) + 15 * 60_000),
        status: sess.status,
        resultsReleasedAt:
          sess.resultsReleasedAt != null
            ? new Date(sess.resultsReleasedAt)
            : sess.status === 'completed'
              ? new Date()
              : null,
        elements: sess.elements,
        activities: sess.activities ?? null,
        versions: sess.versions,
      });
      const attemptEntries = Object.values(sess.attempts);
      if (attemptEntries.length > 0) {
        await tx.insert(s.liveAttempts).values(
          attemptEntries.map((a) => ({
            id: `la-${sess.id}-${a.studentId}`,
            sessionId: sess.id,
            studentId: a.studentId,
            checkedInAt: a.checkedInAt,
            submittedAt: a.submittedAt ?? null,
            lastSavedAt: a.lastSavedAt,
            answers: a.answers,
            revision: a.revision ?? 0,
            feedback: a.feedback ?? null,
            score: a.score ?? null,
            gradedAt: a.gradedAt ? new Date(a.gradedAt) : a.feedback ? new Date() : null,
          }))
        );
      }
    }

    // 8. Seed assignments, submissions & release history
    if (INITIAL_ASSIGNMENTS.length > 0) {
      await tx.insert(s.assignments).values(
        INITIAL_ASSIGNMENTS.map((a) => ({
          id: a.id,
          courseId: a.courseId,
          title: a.title,
          category: a.category,
          dueDate: a.dueDate,
          dueTime: a.dueTime,
          points: a.points,
          allowedAttempts: a.allowedAttempts,
          publicToken: a.publicToken,
          published: a.published,
          brief: a.brief,
          instructions: a.instructions,
          rubric: a.rubric,
          attachments: a.attachments,
          commonErrors: a.commonErrors,
          elements: a.elements ?? null,
          versions: a.versions ?? null,
        }))
      );
    }

    if (INITIAL_SUBMISSIONS.length > 0) {
      await tx.insert(s.submissions).values(
        INITIAL_SUBMISSIONS.map((sub) => ({
          id: sub.id,
          assignmentId: sub.assignmentId,
          courseId: sub.courseId,
          studentId: sub.studentId,
          status: sub.status,
          submittedAt: sub.submittedAt ?? null,
          submissionMode: sub.submissionMode ?? null,
          textResponse: sub.textResponse ?? null,
          attachmentName: sub.attachmentName ?? null,
          audioDurationSec: sub.audioDurationSec ?? null,
          revisions: sub.revisions,
          score: sub.score ?? null,
          overrideScore: sub.overrideScore ?? null,
          overrideReason: sub.overrideReason ?? null,
          rubricScores: sub.rubricScores ?? null,
          annotations: sub.annotations,
          feedback: sub.feedback ?? null,
          gradedAt: sub.gradedAt ?? null,
          released: sub.released,
          releasedAt: sub.released ? new Date() : null,
          releasedAtLabel: sub.releasedAt ?? null,
          isLate: Boolean(sub.isLate),
          aiDraft: sub.aiDraft ?? null,
          feedbackReadAt: sub.feedbackReadAt ?? null,
          feedbackActedOn: Boolean(sub.feedbackActedOn),
        }))
      );
    }

    if (INITIAL_RELEASE_HISTORY.length > 0) {
      await tx.insert(s.gradeReleases).values(
        INITIAL_RELEASE_HISTORY.map((r) => ({
          id: r.id,
          courseId: r.courseId,
          assignmentId: null,
          assignmentTitle: r.assignmentTitle,
          count: r.count,
          releasedById: 'dos-rostova',
          releasedBy: r.releasedBy,
          releasedAtLabel: r.releasedAt,
        }))
      );
    }

    // 9. Seed folders & course files
    if (INITIAL_FOLDERS.length > 0) {
      await tx.insert(s.courseFolders).values(
        INITIAL_FOLDERS.map((f) => ({
          id: f.id,
          courseId: f.courseId,
          parentId: f.parentId,
          name: f.name,
          createdAtLabel: f.createdAt,
          starred: Boolean(f.starred),
        }))
      );
    }

    if (INITIAL_FILES.length > 0) {
      await tx.insert(s.courseFiles).values(
        INITIAL_FILES.map((f) => ({
          id: f.id,
          courseId: f.courseId,
          folderId: f.folderId,
          name: f.name,
          kind: f.kind,
          size: f.size,
          sizeBytes: Buffer.byteLength(f.extractedText || f.name, 'utf8'),
          mimeType:
            f.kind === 'pdf'
              ? 'application/pdf'
              : f.kind === 'dataset'
              ? 'text/csv'
              : f.kind === 'image'
              ? 'image/png'
              : 'text/plain',
          storagePath: null,
          checksumSha256: null,
          uploadedAt: f.uploadedAt,
          extractedText: f.extractedText,
          attachedToAI: f.attachedToAI,
          aiSuggestions: f.aiSuggestions ?? null,
          starred: Boolean(f.starred),
          tags: f.tags ?? [],
          trashed: Boolean(f.trashed),
          versions: f.versions,
        }))
      );
    }

    // 10. Seed announcements, Q&A, AI recommendations & agent tasks
    if (INITIAL_ANNOUNCEMENTS.length > 0) {
      await tx.insert(s.announcements).values(
        INITIAL_ANNOUNCEMENTS.map((a) => ({
          id: a.id,
          courseId: a.courseId,
          authorId: a.courseId === 'hist-204' ? 'dos-vance' : 'dos-rostova',
          author: a.author,
          title: a.title,
          body: a.body,
          postedAt: a.postedAt,
        }))
      );
      const readAnns = INITIAL_ANNOUNCEMENTS.filter((a) => !a.unread);
      if (readAnns.length > 0) {
        await tx.insert(s.announcementReads).values(
          readAnns.map((a) => ({
            id: `annr-${a.id}-stu-maya`,
            announcementId: a.id,
            userId: 'stu-maya',
          }))
        );
      }
    }

    for (const q of INITIAL_QA_POSTS) {
      await tx.insert(s.qaPosts).values({
        id: q.id,
        courseId: q.courseId,
        lessonId: q.lessonId ?? null,
        authorId: q.authorId,
        authorName: q.authorName,
        title: q.title,
        body: q.body,
        postedAt: q.postedAt,
      });
      if (q.replies.length > 0) {
        await tx.insert(s.qaReplies).values(
          q.replies.map((r) => ({
            id: r.id,
            postId: q.id,
            authorId: r.authorId,
            authorName: r.authorName,
            authorRole: r.authorRole,
            body: r.body,
            postedAt: r.postedAt,
            verifiedByInstructor: r.verifiedByInstructor,
          }))
        );
      }
    }

    if (INITIAL_RECOMMENDATIONS.length > 0) {
      await tx.insert(s.aiRecommendations).values(
        INITIAL_RECOMMENDATIONS.map((r) => ({
          id: r.id,
          courseId: r.courseId,
          kind: r.kind,
          title: r.title,
          detail: r.detail,
          status: r.status,
        }))
      );
    }

    if (INITIAL_AGENT_TASKS.length > 0) {
      await tx.insert(s.agentTasks).values(
        INITIAL_AGENT_TASKS.map((t) => ({
          id: t.id,
          courseId: t.courseId,
          title: t.title,
          status: t.status,
          progressPct: t.progressPct,
          summary: t.summary,
          createdAtLabel: t.createdAt,
        }))
      );
    }

    // 11. Seed initial live chat threads & messages
    const nowMs = Date.now();
    const allUserIds = seededUsers.filter((u) => u.role !== 'admin').map((u) => u.id);
    const seedThreads: (typeof s.chatThreads.$inferInsert)[] = [
      {
        id: 'chat-course-data-101',
        kind: 'course',
        title: 'DAF 101 · Deutsch A1',
        subtitle: 'Gruppenchat · 7 Mahasiswa',
        courseId: 'data-101',
        courseCode: 'DAF 101',
        participantIds: allUserIds,
        updatedAtLabel: 'Today, 09:48',
        updatedAtMs: nowMs - 1000 * 60 * 12,
        unreadByGuest: 0,
      },
      {
        id: 'chat-course-psyc-215',
        kind: 'course',
        title: 'DAF 215 · Schreiben & Grammatik B1',
        subtitle: 'Gruppenchat · 7 Mahasiswa',
        courseId: 'psyc-215',
        courseCode: 'DAF 215',
        participantIds: allUserIds,
        updatedAtLabel: 'Yesterday, 16:20',
        updatedAtMs: nowMs - 1000 * 60 * 60 * 14,
        unreadByGuest: 0,
      },
      {
        id: 'chat-course-hist-204',
        kind: 'course',
        title: 'DAF 304 · Sprechen & Landeskunde B1/B2',
        subtitle: 'Gruppenchat · 7 Mahasiswa',
        courseId: 'hist-204',
        courseCode: 'DAF 304',
        participantIds: allUserIds,
        updatedAtLabel: 'Yesterday, 11:05',
        updatedAtMs: nowMs - 1000 * 60 * 60 * 20,
        unreadByGuest: 0,
      },
      {
        id: 'chat-dm-stu-maya',
        kind: 'dm',
        title: 'Maya Chen',
        subtitle: 'NIM 230610042 · DAF 101',
        courseId: 'data-101',
        courseCode: 'DAF 101',
        studentId: 'stu-maya',
        studentNim: '230610042',
        participantIds: ['dos-rostova', 'stu-maya'],
        updatedAtLabel: 'Today, 09:52',
        updatedAtMs: nowMs - 1000 * 60 * 8,
        unreadByGuest: 0,
      },
      {
        id: 'chat-guest-stu-ethan',
        kind: 'guest',
        title: 'Ethan Brooks (Login Help)',
        subtitle: 'Guest · NIM 230610089',
        courseId: 'data-101',
        studentId: 'stu-ethan',
        studentNim: '230610089',
        participantIds: ['dos-rostova', 'dos-vance', 'stu-ethan'],
        updatedAtLabel: 'Today, 09:15',
        updatedAtMs: nowMs - 1000 * 60 * 45,
        unreadByGuest: 0,
      },
    ];
    await tx.insert(s.chatThreads).values(seedThreads);

    await tx.insert(s.chatMessages).values([
      {
        id: 'cm-seed-1',
        threadId: 'chat-course-data-101',
        senderId: 'dos-rostova',
        senderName: 'Dr. Elena Rostova',
        senderRole: 'dosen',
        body: 'Guten Morgen! Daftar kosakata Am Bahnhof (bahnhof-wortschatz-a1.csv) sudah tersedia di Berkas. Silakan tanya di sini kalau ada kendala.',
        createdAtLabel: 'Today, 09:40',
      },
      {
        id: 'cm-seed-2',
        threadId: 'chat-course-data-101',
        senderId: 'stu-sofia',
        senderName: 'Sofia Alvarez',
        senderRole: 'mahasiswa',
        body: 'Danke, Frau Dr. Rostova! Untuk kalimat dengan modalverb „müssen“, apakah „umsteigen“ tetap ditulis di paling akhir tanpa dipisah?',
        createdAtLabel: 'Today, 09:46',
      },
      {
        id: 'cm-seed-3',
        threadId: 'chat-course-data-101',
        senderId: 'dos-rostova',
        senderName: 'Dr. Elena Rostova',
        senderRole: 'dosen',
        body: 'Betul sekali, Sofia! Jika ada modalverb („Ich muss in Mannheim umsteigen“), „umsteigen“ tetap berbentuk infinitiv utuh di akhir kalimat.',
        createdAtLabel: 'Today, 09:48',
      },
      {
        id: 'cm-seed-4',
        threadId: 'chat-course-psyc-215',
        senderId: 'dos-rostova',
        senderName: 'Dr. Elena Rostova',
        senderRole: 'dosen',
        body: 'Pengingat: siapkan lembar latihan Textkorrektur B1 (Nebensätze mit weil/dass) untuk diskusi seminar besok.',
        createdAtLabel: 'Yesterday, 16:20',
      },
      {
        id: 'cm-seed-5',
        threadId: 'chat-course-hist-204',
        senderId: 'dos-vance',
        senderName: 'Prof. Marcus Vance',
        senderRole: 'dosen',
        body: 'Teks bacaan DACH (Verkehrswende Berlin & Wien B2) sudah diunggah di menu Materi.',
        createdAtLabel: 'Yesterday, 11:05',
      },
      {
        id: 'cm-seed-6',
        threadId: 'chat-dm-stu-maya',
        senderId: 'stu-maya',
        senderName: 'Maya Chen',
        senderRole: 'mahasiswa',
        body: 'Halo Dr. Rostova, untuk tugas Schreiben Am Bahnhof, bolehkah saya melampirkan catatan kosakata PDF beserta jawaban teks saya?',
        createdAtLabel: 'Today, 09:52',
      },
      {
        id: 'cm-seed-7',
        threadId: 'chat-guest-stu-ethan',
        senderId: 'stu-ethan',
        senderName: 'Ethan Brooks (230610089)',
        senderRole: 'guest',
        body: 'Halo, saya lupa kata sandi awal sebelum sempat mengatur email pemulihan. Bisakah saya mendapatkan tautan reset sekali pakai?',
        createdAtLabel: 'Today, 09:15',
      },
    ]);

    await tx.insert(s.chatThreadReads).values([
      { id: 'ctr-1', threadId: 'chat-course-data-101', userId: 'stu-maya', unreadCount: 1 },
      { id: 'ctr-2', threadId: 'chat-dm-stu-maya', userId: 'dos-rostova', unreadCount: 1 },
      { id: 'ctr-3', threadId: 'chat-guest-stu-ethan', userId: 'dos-rostova', unreadCount: 1 },
      { id: 'ctr-4', threadId: 'chat-guest-stu-ethan', userId: 'dos-vance', unreadCount: 1 },
    ]);

    // 12. Seed AI provider & settings
    await tx.insert(s.aiProviders).values({
      id: 'builtin-gemini',
      name: 'LARAS Built-In Gemini',
      kind: 'gemini-builtin',
      model: 'gemini-4-hydrogen',
    });

    await tx.insert(s.aiSettings).values({
      id: 'default',
      routing: {
        lecturerAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
        studentAssistant: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
        gradingDraft: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
        practiceAndQuiz: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
        rpsAndActivity: { providerId: 'builtin-gemini', model: 'gemini-4-hydrogen' },
      },
      usage: {
        totalRequests: 18,
        estimatedTokens: 24680,
        byFeature: {
          lecturerAssistant: 5,
          studentAssistant: 6,
          gradingDraft: 3,
          practiceAndQuiz: 3,
          rpsAndActivity: 1,
        },
      },
    });

    // 13. Seed initial audit trail
    await tx.insert(s.auditLogs).values([
      {
        id: 'aud-seed-1',
        category: 'roster',
        actorId: 'dos-rostova',
        actorName: 'Dr. Elena Rostova',
        actorRole: 'dosen',
        action: 'Bulk NIM Activation',
        target: 'DAF 101 (7 students)',
        targetId: 'data-101',
        details: 'Activated 7 student accounts via CSV roster upload (0 failed).',
      },
      {
        id: 'aud-seed-2',
        category: 'grades',
        actorId: 'dos-rostova',
        actorName: 'Dr. Elena Rostova',
        actorRole: 'dosen',
        action: 'Released Grade Batch',
        target: 'DAF 304 · Leseverstehen & Stellungnahme (B1)',
        targetId: 'hist-204',
        details: 'Published 6 graded submissions to students.',
      },
      {
        id: 'aud-seed-3',
        category: 'ai',
        actorId: 'dos-rostova',
        actorName: 'Dr. Elena Rostova',
        actorRole: 'dosen',
        action: 'Approved AI Draft Evaluation',
        target: 'Maya Chen · Perfekt-Übung: Mein letztes Wochenende (A2)',
        targetId: 'stu-maya',
        details: 'Reviewed rubric scores and edited instructor feedback before publishing.',
      },
    ]);

    // 14. Mark one-time seed permanently complete so restarts never reseed
    await tx.insert(s.appMeta).values({
      id: SEED_MARKER_KEY,
      value: new Date().toISOString(),
    });

    return { seeded: true, reason: 'Initial seed applied to empty database.' };
  });
}

// Allow running directly via `npm run db:seed`
const isDirectExecution =
  process.argv[1] && process.argv[1].endsWith('seed.ts');

if (isDirectExecution) {
  (async () => {
    await runMigrations();
    const res = await runOneTimeSeedIfEnabled();
    console.log(res.reason);
    await closeDatabase();
  })().catch((err) => {
    console.error('Seed failed.');
    process.exit(1);
  });
}
