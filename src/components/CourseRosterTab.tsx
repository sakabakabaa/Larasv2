import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AttendanceStatus, Course, LanguageCode, StudentProfile } from '../types/lms';
import { apiRequest } from '../utils/apiClient';
import { TODAY_ISO } from '../data/seedData';

interface FailedRow {
  rowIndex: number;
  nim: string;
  name: string;
  reason: string;
}

export const CourseRosterTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    students,
    attendance,
    syncStudentsFromRoster,
    updateStudentLanguageLocal,
    updateAttendanceStatus,
    createAttendanceSession,
    getCourseStudentAverage,
    pushToast,
  } = useLMS();

  const [subTab, setSubTab] = useState<'roster' | 'attendance'>('roster');

  // Bulk NIM Activation state (up to 200 rows + partial retry)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState(
    '2401008, Nadira Putri, nadira@alder.ac.id, Data Science, id\n2401009, Lukas Weber, lukas@alder.ac.id, Informatics, de\nBAD, Invalid Row, bad@alder.ac.id, General, en'
  );
  const [bulkBusy, setBulkBusy] = useState(false);
  const [failedRows, setFailedRows] = useState<FailedRow[]>([]);
  const [lastActivatedCount, setLastActivatedCount] = useState<number | null>(null);

  // One-time reset link display
  const [issuedReset, setIssuedReset] = useState<{
    studentName: string;
    nim: string;
    token: string;
    expiresAt: string;
  } | null>(null);

  // Selected student profile drawer
  const [profileStudent, setProfileStudent] = useState<StudentProfile | null>(null);

  // Attendance creation
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttDate, setNewAttDate] = useState(TODAY_ISO);
  const [addingAtt, setAddingAtt] = useState(false);

  const courseAttendance = attendance.filter((a) => a.courseId === course.id);
  const [selectedAttId, setSelectedAttId] = useState<string>(courseAttendance[0]?.id ?? '');
  const activeAtt = courseAttendance.find((a) => a.id === selectedAttId) ?? courseAttendance[0];

  const runBulkActivate = async (rawText: string) => {
    const lines = rawText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    if (lines.length > 200) {
      pushToast('Maximum 200 rows per bulk activation batch.', 'error');
      return;
    }

    const rows = lines.map((line) => {
      const [nim = '', name = '', email = '', major = '', lang = 'id'] = line.split(',').map((s) => s.trim());
      return {
        nim,
        name,
        email: email || undefined,
        major: major || undefined,
        language: (['id', 'en', 'de'].includes(lang) ? lang : 'id') as LanguageCode,
      };
    });

    setBulkBusy(true);
    try {
      const data = await apiRequest<{
        activated: Partial<StudentProfile>[];
        failed: FailedRow[];
      }>('/api/roster/bulk-activate', {
        method: 'POST',
        body: { rows },
      });

      if (data.activated.length > 0) {
        syncStudentsFromRoster(data.activated);
      }
      setFailedRows(data.failed);
      setLastActivatedCount(data.activated.length);
      if (data.failed.length > 0) {
        setBulkText(
          data.failed.map((f) => `${f.nim}, ${f.name}, , Data Science, id`).join('\n')
        );
        pushToast(
          `Activated ${data.activated.length} student(s). ${data.failed.length} failed row(s) loaded for retry.`,
          'info'
        );
      } else {
        setBulkText('');
        pushToast(`Activated all ${data.activated.length} student(s) successfully.`, 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Bulk activation failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleLanguageChange = async (studentId: string, language: LanguageCode) => {
    updateStudentLanguageLocal(studentId, language);
    try {
      await apiRequest(`/api/roster/student/${studentId}/language`, {
        method: 'PATCH',
        body: { language },
      });
      pushToast(`Updated student language to ${language.toUpperCase()}`, 'success');
    } catch {
      // keep local state if newly added demo student
    }
  };

  const handleIssueResetLink = async (student: StudentProfile) => {
    try {
      const data = await apiRequest<{
        token: string;
        expiresAt: string;
        studentName: string;
        nim: string;
      }>(`/api/roster/student/${student.id}/reset-link`, { method: 'POST' });
      setIssuedReset(data);
      pushToast(`Issued one-time reset link for ${student.name}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not issue reset link.', 'error');
    }
  };

  const handleCreateAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttTitle.trim()) return;
    createAttendanceSession(course.id, newAttTitle.trim(), newAttDate);
    setAddingAtt(false);
    setNewAttTitle('');
  };

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-1">
          <button
            type="button"
            onClick={() => setSubTab('roster')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'roster' ? 'bg-indigo-700 text-white' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            NIM Roster ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('attendance')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'attendance' ? 'bg-indigo-700 text-white' : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Attendance ({courseAttendance.length} sessions)
          </button>
        </div>

        {subTab === 'roster' ? (
          <button
            type="button"
            onClick={() => setBulkOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk Activate by NIM (up to 200)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAddingAtt((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Attendance Sheet
          </button>
        )}
      </div>

      {/* Issued Reset Link Banner */}
      {issuedReset && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-emerald-900">
              One-Time Password Reset Link · {issuedReset.studentName} (NIM {issuedReset.nim})
            </p>
            <p className="text-xs font-mono text-emerald-800 truncate">
              {`${window.location.origin}/?reset=${issuedReset.token}`}
            </p>
            <p className="text-[11px] text-emerald-700">
              Valid for 30 minutes. Forces password change on next login & logged in Audit Logs.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/?reset=${issuedReset.token}`);
                pushToast('Reset link copied', 'success');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-emerald-900 border border-emerald-300 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Link
            </button>
            <button
              type="button"
              onClick={() => setIssuedReset(null)}
              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bulk NIM Upload Drawer */}
      {subTab === 'roster' && bulkOpen && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-gray-900">
                Bulk Roster Activation by NIM (Max 200 rows)
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Format: <code className="font-mono">NIM, Full Name, Email, Major, Language (id|en|de)</code>. Failed rows can be fixed and retried partially.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBulkOpen(false)}
              className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <textarea
            rows={5}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-gray-300 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
          />

          {failedRows.length > 0 && (
            <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {failedRows.length} row(s) failed — edit the box above and click Partial Retry
              </div>
              {failedRows.map((f) => (
                <p key={f.rowIndex} className="text-xs text-amber-800">
                  Row {f.rowIndex} ({f.nim || 'empty'}): {f.reason}
                </p>
              ))}
            </div>
          )}

          {lastActivatedCount !== null && failedRows.length === 0 && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Activated {lastActivatedCount} student(s). Audit trail updated.
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={bulkBusy || !bulkText.trim()}
              onClick={() => runBulkActivate(bulkText)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50"
            >
              {failedRows.length > 0 ? <RefreshCw className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
              {bulkBusy
                ? 'Activating...'
                : failedRows.length > 0
                ? 'Partial Retry Failed Rows'
                : 'Activate Students'}
            </button>
          </div>
        </div>
      )}

      {/* ROSTER TABLE */}
      {subTab === 'roster' && (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">NIM</th>
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Language</th>
                  <th className="py-3 px-4 font-medium">Course Avg</th>
                  <th className="py-3 px-4 font-medium">Activated By</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {students.map((stu) => {
                  const avg = getCourseStudentAverage(course.id, stu.id, true);
                  return (
                    <tr key={stu.id} className="hover:bg-gray-50/80">
                      <td className="py-3 px-4 font-mono font-medium text-gray-900 tabular-nums whitespace-nowrap">
                        {stu.nim}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => setProfileStudent(stu)}
                          className="text-left hover:underline"
                        >
                          <p className="font-medium text-gray-900">{stu.name}</p>
                          <p className="text-gray-500">{stu.email}</p>
                        </button>
                      </td>
                      <td className="py-3 px-4">
                        <select
                          aria-label={`Language for ${stu.name}`}
                          value={stu.language}
                          onChange={(e) => handleLanguageChange(stu.id, e.target.value as LanguageCode)}
                          className="px-2 py-1 rounded border border-gray-200 bg-white text-xs font-medium text-gray-800"
                        >
                          <option value="id">Indonesian (ID)</option>
                          <option value="en">English (EN)</option>
                          <option value="de">Deutsch (DE)</option>
                        </select>
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-gray-900 tabular-nums">
                        {avg !== null ? `${avg}%` : '—'}
                      </td>
                      <td className="py-3 px-4 text-gray-600">
                        <p>{stu.activatedBy ?? 'Dr. Elena Rostova'}</p>
                        <p className="text-[11px] text-gray-400">{stu.activatedAt ?? 'Sep 2026'}</p>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleIssueResetLink(stu)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-indigo-700" />
                          Reset Link
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ATTENDANCE SUB-TAB */}
      {subTab === 'attendance' && (
        <div className="space-y-4">
          {addingAtt && (
            <form
              onSubmit={handleCreateAttendance}
              className="bg-white border border-gray-200 rounded-xl p-4 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-52">
                <label className="block text-xs font-medium text-gray-700 mb-1">Session title</label>
                <input
                  required
                  value={newAttTitle}
                  onChange={(e) => setNewAttTitle(e.target.value)}
                  placeholder="Week 5 · Regression Lab"
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Date</label>
                <input
                  type="date"
                  value={newAttDate}
                  onChange={(e) => setNewAttDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-gray-300 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
              >
                Create Sheet
              </button>
            </form>
          )}

          {courseAttendance.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-xl p-8 text-center">
              <CalendarCheck className="w-6 h-6 text-gray-400 mx-auto" />
              <p className="text-sm text-gray-600 mt-2">No attendance sheets recorded yet.</p>
            </div>
          ) : (
            <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {courseAttendance.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => setSelectedAttId(sess.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        activeAtt?.id === sess.id
                          ? 'bg-indigo-50 text-indigo-800 border border-indigo-200/80'
                          : 'text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      {sess.title} ({sess.date})
                    </button>
                  ))}
                </div>
              </div>

              {activeAtt && (
                <div className="divide-y divide-gray-100">
                  {students.map((stu) => {
                    const currentStatus: AttendanceStatus = activeAtt.records[stu.id] ?? 'present';
                    const statuses: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];
                    return (
                      <div
                        key={stu.id}
                        className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-gray-900">
                            {stu.name}{' '}
                            <span className="font-mono text-xs text-gray-500">({stu.nim})</span>
                          </p>
                          <p className="text-xs text-gray-500">{stu.major}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {statuses.map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateAttendanceStatus(activeAtt.id, stu.id, st)}
                              className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                                currentStatus === st
                                  ? st === 'present'
                                    ? 'bg-emerald-600 text-white'
                                    : st === 'late'
                                    ? 'bg-amber-600 text-white'
                                    : st === 'absent'
                                    ? 'bg-rose-600 text-white'
                                    : 'bg-indigo-600 text-white'
                                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Per-Course Student Profile Modal */}
      {profileStudent && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-indigo-700">NIM {profileStudent.nim}</p>
                <h3 className="text-lg font-semibold text-gray-900 mt-0.5">{profileStudent.name}</h3>
                <p className="text-xs text-gray-500">
                  {profileStudent.major} · {profileStudent.year} · {profileStudent.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <p className="text-lg font-mono font-semibold text-gray-900 tabular-nums">
                  {getCourseStudentAverage(course.id, profileStudent.id, true) ?? '—'}%
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">Course Avg</p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <p className="text-lg font-mono font-semibold text-gray-900 tabular-nums">
                  {profileStudent.practiceSessionsCount}
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">Practice</p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                <p className="text-lg font-mono font-semibold text-gray-900 tabular-nums">
                  {profileStudent.feedbackUptakeRate}%
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">Feedback Read</p>
              </div>
            </div>
            <div className="text-xs text-gray-600 space-y-1">
              <p>
                <strong>Preferred Language:</strong> {profileStudent.language.toUpperCase()}
              </p>
              <p>
                <strong>Activated by:</strong> {profileStudent.activatedBy ?? 'Dr. Elena Rostova'} ({profileStudent.activatedAt ?? 'Sep 2026'})
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  handleIssueResetLink(profileStudent);
                  setProfileStudent(null);
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50"
              >
                Issue Reset Link
              </button>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
