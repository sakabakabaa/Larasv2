import { AttendanceSession, StudentProfile } from '../../../types/lms';
import { applyAttendanceChangesLocally } from '../../../shared/attendanceMatrix';
import { ApiError, RosterApi, RosterRowResult, RosterStatusItem } from '../types';
import { MOCK_LECTURER_USER, MockStore, studentToAuthUser } from './state';

export function createMockRosterApi(store: MockStore): RosterApi {
  return {
    listUsers() {
      return store.runQuery(() => {
        store.assertAdmin();
        if (store.isEmptyMode()) {
          return { students: [], lecturers: [] };
        }
        return {
          students: store.workspace.students.map((s) =>
            studentToAuthUser(s, store.studentAccountOverrides.get(s.id))
          ),
          lecturers: store.lecturers.map((l) => ({ ...l })),
        };
      });
    },
    listStatus(params) {
      return store.runQuery(() => {
        store.assertAdmin();
        if (store.isEmptyMode()) {
          return {
            items: [],
            pagination: {
              page: 1,
              pageSize: Math.max(1, params.pageSize ?? params.limit ?? 25),
              total: 0,
              totalPages: 1,
              hasPrev: false,
              hasNext: false,
            },
            nextCursor: null,
          };
        }
        const search = params.search?.trim().toLowerCase() ?? '';
        const filtered = store.workspace.students.filter(
          (s) =>
            !search ||
            s.name.toLowerCase().includes(search) ||
            s.nim.toLowerCase().includes(search) ||
            s.email.toLowerCase().includes(search)
        );
        const pageSize = Math.max(1, params.pageSize ?? params.limit ?? 25);
        const page = Math.max(1, params.page ?? 1);
        const total = filtered.length;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        const start = (page - 1) * pageSize;
        const items: RosterStatusItem[] = filtered.slice(start, start + pageSize).map((s) => ({
          id: s.id,
          nim: s.nim,
          name: s.name,
          email: s.email,
          major: s.major,
          year: s.year,
          initials: s.initials,
          avatarUrl: s.avatarUrl ?? null,
          language: s.language,
          mustChangePassword: Boolean(s.mustChangePassword),
          activationState: s.mustChangePassword ? 'pending_first_login' : 'active',
          activatedBy: s.activatedBy ?? null,
          activatedAt: s.activatedAt ?? null,
          practiceSessionsCount: s.practiceSessionsCount,
          feedbackUptakeRate: s.feedbackUptakeRate,
        }));
        return {
          items,
          pagination: {
            page,
            pageSize,
            total,
            totalPages,
            hasPrev: page > 1,
            hasNext: page < totalPages,
          },
          nextCursor: page < totalPages ? String(page + 1) : null,
        };
      });
    },
    bulkActivate(payload, requestId) {
      return store.runMutation('roster.bulkActivate', requestId, () => {
        store.assertAdmin();
        const results: RosterRowResult[] = [];
        const activated: Partial<StudentProfile>[] = [];
        let created = 0;
        let alreadyActive = 0;
        let invalid = 0;
        let failed = 0;

        for (const row of payload.rows) {
          const nimTrim = row.nim.trim();
          const nameTrim = row.name.trim();
          if (!nimTrim || !nameTrim || !/^[A-Za-z0-9_-]{4,20}$/.test(nimTrim)) {
            invalid += 1;
            results.push({
              rowIndex: row.rowIndex,
              nim: row.nim,
              name: row.name,
              email: row.email,
              language: row.language,
              status: 'invalid',
              reason: !nimTrim || !nameTrim
                ? 'NIM dan nama lengkap wajib diisi.'
                : 'Format NIM minimal 4 karakter alfanumerik.',
            });
            continue;
          }
          if (nimTrim.toLowerCase().includes('fail')) {
            failed += 1;
            results.push({
              rowIndex: row.rowIndex,
              nim: row.nim,
              name: row.name,
              email: row.email,
              language: row.language,
              status: 'failed',
              reason: 'Gagal memproses aktivasi baris ini sementara waktu.',
            });
            continue;
          }
          const existing = store.workspace.students.find(
            (s) => s.nim.toLowerCase() === row.nim.trim().toLowerCase()
          );
          if (existing) {
            alreadyActive += 1;
            results.push({
              rowIndex: row.rowIndex,
              nim: existing.nim,
              name: existing.name,
              email: existing.email,
              language: existing.language,
              status: 'already_active',
              studentId: existing.id,
              activationState: existing.mustChangePassword ? 'pending_first_login' : 'active',
            });
            continue;
          }

          const newStudent: StudentProfile = {
            id: `stu-${row.nim.trim()}`,
            nim: row.nim.trim(),
            name: row.name.trim(),
            email: row.email ?? `${row.nim.trim().toLowerCase()}@larasv2.test`,
            major: row.major ?? 'General Studies',
            year: 'Semester 1',
            initials: row.name
              .trim()
              .split(/\s+/)
              .slice(0, 2)
              .map((p) => p[0]?.toUpperCase() ?? '')
              .join('') || 'ST',
            language: row.language,
            mustChangePassword: true,
            activatedBy: store.currentUser?.name ?? 'Lecturer',
            activatedAt: store.todayIso,
            practiceSessionsCount: 0,
            feedbackUptakeRate: 100,
          };
          store.workspace.students.push(newStudent);
          activated.push(newStudent);
          created += 1;
          results.push({
            rowIndex: row.rowIndex,
            nim: newStudent.nim,
            name: newStudent.name,
            email: newStudent.email,
            language: newStudent.language,
            status: 'created',
            studentId: newStudent.id,
            activationState: 'pending_first_login',
            oneTimePassword: `MockOtp-${newStudent.nim.slice(-4)}`,
          });
        }

        return {
          results,
          summary: {
            total: payload.rows.length,
            created,
            alreadyActive,
            invalid,
            failed,
          },
          cursor: payload.cursor,
          nextCursor: null,
          hasMore: false,
          activated,
        };
      });
    },
    verifyStatus(payload, requestId) {
      return store.runMutation('roster.verifyStatus', requestId, () => {
        store.assertAdmin();
        return {
          statuses: payload.nims.map((nim) => {
            const match = store.workspace.students.find(
              (s) => s.nim.toLowerCase() === nim.toLowerCase()
            );
            if (!match) {
              return {
                nim,
                state: 'not_created' as const,
                enrolledInScope: false,
                canRetryCreate: true,
                canReissuePassword: false,
              };
            }
            return {
              nim: match.nim,
              state: match.mustChangePassword ? ('pending_first_login' as const) : ('active' as const),
              studentId: match.id,
              name: match.name,
              email: match.email,
              enrolledInScope: true,
              canRetryCreate: false,
              canReissuePassword: Boolean(match.mustChangePassword),
            };
          }),
        };
      });
    },
    reissuePasswords(studentIds, requestId) {
      return store.runMutation('roster.reissuePasswords', requestId, () => {
        store.assertAdmin();
        return {
          reissued: studentIds
            .map((id) => store.workspace.students.find((s) => s.id === id))
            .filter((s): s is StudentProfile => Boolean(s))
            .map((s) => ({
              nim: s.nim,
              name: s.name,
              email: s.email,
              oneTimePassword: `Reissue-${s.nim.slice(-4)}`,
            })),
        };
      });
    },
    reissueStudentPassword(studentId, requestId) {
      return store.runMutation('roster.reissueStudentPassword', requestId, () => {
        store.assertAdmin();
        const stu = store.workspace.students.find((s) => s.id === studentId);
        if (!stu) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Student not found.' });
        return {
          studentId: stu.id,
          nim: stu.nim,
          name: stu.name,
          email: stu.email,
          oneTimePassword: `Reissue-${stu.nim.slice(-4)}`,
        };
      });
    },
    updateStudentLanguage(studentId, language, requestId) {
      return store.runMutation('roster.updateStudentLanguage', requestId, () => {
        store.assertAdmin();
        const stu = store.workspace.students.find((s) => s.id === studentId);
        if (!stu) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Student not found.' });
        stu.language = language;
        return { ok: true };
      });
    },
    issueResetLink(studentId, requestId) {
      return store.runMutation('roster.issueResetLink', requestId, () => {
        store.assertAdmin();
        const stu = store.workspace.students.find((s) => s.id === studentId);
        if (!stu) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Student not found.' });
        return {
          token: `mock-reset-${stu.nim}-${Date.now().toString(36)}`,
          expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          studentName: stu.name,
          nim: stu.nim,
        };
      });
    },
    createAttendanceSession(courseId, input, requestId) {
      return store.runMutation('roster.createAttendanceSession', requestId, () => {
        store.assertDosen();
        const session: AttendanceSession = {
          id: `att-sess-${Date.now().toString(36)}`,
          courseId,
          title: input.title,
          date: input.date,
          sectionId: input.sectionId ?? null,
          records: {},
        };
        store.workspace.attendance = [session, ...store.workspace.attendance];
        return { session };
      });
    },
    updateAttendanceStatus(sessionId, input, requestId) {
      return store.runMutation('roster.updateAttendanceStatus', requestId, () => {
        store.assertDosen();
        const sess = store.workspace.attendance.find((a) => a.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attendance session not found.' });
        sess.records = { ...sess.records, [input.studentId]: input.status };
        return { sessionId, studentId: input.studentId, status: input.status };
      });
    },
    bulkSetAttendance(courseId, changes, requestId) {
      return store.runMutation('roster.bulkSetAttendance', requestId, () => {
        store.assertDosen();
        for (const change of changes) {
          const sess = store.workspace.attendance.find((a) => a.id === change.sessionId);
          if (!sess || sess.courseId !== courseId) {
            throw new ApiError({
              code: 'BAD_REQUEST',
              status: 400,
              message: `Attendance session ${change.sessionId} does not belong to this class.`,
            });
          }
        }
        const touched = new Set(changes.map((c) => c.sessionId));
        store.workspace.attendance = applyAttendanceChangesLocally(store.workspace.attendance, changes);
        const sessions = store.workspace.attendance.filter((a) => touched.has(a.id));
        return { sessions };
      });
    },
    createAttendanceBatch(courseId, input, requestId) {
      return store.runMutation('roster.createAttendanceBatch', requestId, () => {
        store.assertDosen();
        const sectionId = input.sectionId ?? null;
        const prefill = input.prefill ?? 'present';
        const taken = new Set(
          store.workspace.attendance
            .filter((a) => a.courseId === courseId && (a.sectionId ?? null) === sectionId)
            .map((a) => a.date)
        );
        const classStudents = store.workspace.students.filter(
          (s) => sectionId === null || s.sectionId === sectionId
        );
        const sessions: AttendanceSession[] = [];
        const skipped: { title: string; date: string }[] = [];
        for (const item of input.sessions) {
          if (taken.has(item.date)) {
            skipped.push({ title: item.title, date: item.date });
            continue;
          }
          taken.add(item.date);
          const records: AttendanceSession['records'] = {};
          if (prefill === 'present') {
            for (const s of classStudents) records[s.id] = 'present';
          }
          sessions.push({
            id: `att-sess-${Date.now().toString(36)}-${sessions.length}`,
            courseId,
            title: item.title,
            date: item.date,
            sectionId,
            records,
          });
        }
        store.workspace.attendance = [...sessions, ...store.workspace.attendance];
        return { sessions, skipped };
      });
    },
  };
}
