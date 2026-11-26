import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { AttendanceStatus, Course, LanguageCode, StudentProfile } from '../types/lms';
import { apiRequest } from '../utils/apiClient';
import { downloadTextFile } from '../utils/formatters';
import {
  IssuedOtpEntry,
  ParsedRosterRow,
  ROSTER_BATCH_LIMIT,
  buildCredentialsCsv,
  formatRosterRowLine,
  parseRosterInputText,
} from '../utils/rosterClient';
import { api } from '../data/api';

type RosterRowStatus = 'created' | 'already_active' | 'invalid' | 'failed';
type ActivationState = 'pending_first_login' | 'active';

interface RosterRowResult {
  rowIndex: number;
  nim: string;
  name: string;
  email?: string;
  language: LanguageCode;
  status: RosterRowStatus;
  studentId?: string;
  activationState?: ActivationState;
  oneTimePassword?: string;
  reason?: string;
}

interface RosterBatchResponse {
  results: RosterRowResult[];
  summary: {
    total: number;
    created: number;
    alreadyActive: number;
    invalid: number;
    failed: number;
  };
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  activated: Partial<StudentProfile>[];
}

interface VerifiedNimStatus {
  nim: string;
  state: 'not_created' | ActivationState;
  studentId?: string;
  name?: string;
  email?: string;
  enrolledInScope: boolean;
  canRetryCreate: boolean;
  canReissuePassword: boolean;
}

interface RosterStatusItem {
  id: string;
  nim: string;
  name: string;
  email: string;
  major: string;
  year: string;
  initials: string;
  language: LanguageCode;
  mustChangePassword: boolean;
  activationState: ActivationState;
  activatedBy: string | null;
  activatedAt: string | null;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
}

interface PaginatedRosterResponse {
  items: RosterStatusItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasPrev: boolean;
    hasNext: boolean;
  };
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
    refreshWorkspace,
    pushToast,
  } = useLMS();

  const [subTab, setSubTab] = useState<'roster' | 'attendance'>('roster');

  // Paginated Roster Status state (server-backed)
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterItems, setRosterItems] = useState<RosterStatusItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 25,
    total: students.length,
    totalPages: 1,
    hasPrev: false,
    hasNext: false,
  });

  // Bulk NIM Activation state (200-row batches + continuation cursor + partial retry + uncertain recovery)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState(
    '2401008, Nadira Putri, nadira@laraslernen.com, id\n2401009, Lukas Weber, lukas@laraslernen.com, de\nBAD, Invalid Row, bad@laraslernen.com, en'
  );
  const [bulkBusy, setBulkBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [batchSummary, setBatchSummary] = useState<{
    created: number;
    alreadyActive: number;
    invalid: number;
    failed: number;
  } | null>(null);
  const [failedOrInvalidRows, setFailedOrInvalidRows] = useState<RosterRowResult[]>([]);
  const [uncertainRows, setUncertainRows] = useState<ParsedRosterRow[]>([]);
  const [strandedToReissue, setStrandedToReissue] = useState<VerifiedNimStatus[]>([]);
  const [issuedPasswords, setIssuedPasswords] = useState<IssuedOtpEntry[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // One-time reset link display
  const [issuedReset, setIssuedReset] = useState<{
    studentName: string;
    nim: string;
    token: string;
    expiresAt: string;
  } | null>(null);

  // Selected student profile drawer
  const [profileStudent, setProfileStudent] = useState<RosterStatusItem | null>(null);

  // Attendance creation
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttDate, setNewAttDate] = useState(() => api.schedule.getTodayIso());
  const [addingAtt, setAddingAtt] = useState(false);

  const courseAttendance = attendance.filter((a) => a.courseId === course.id);
  const [selectedAttId, setSelectedAttId] = useState<string>(courseAttendance[0]?.id ?? '');
  const activeAtt = courseAttendance.find((a) => a.id === selectedAttId) ?? courseAttendance[0];

  const loadPaginatedRoster = useCallback(
    async (page: number, search: string) => {
      setRosterLoading(true);
      try {
        const params = new URLSearchParams({
          courseId: course.id,
          page: String(page),
          pageSize: '25',
        });
        if (search.trim()) params.set('search', search.trim());
        const data = await apiRequest<PaginatedRosterResponse>(
          `/api/roster/status?${params.toString()}`
        );
        setRosterItems(data.items);
        setPagination(data.pagination);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to load roster status.', 'error');
      } finally {
        setRosterLoading(false);
      }
    },
    [course.id, pushToast]
  );

  useEffect(() => {
    void loadPaginatedRoster(rosterPage, rosterSearch);
  }, [loadPaginatedRoster, rosterPage, rosterSearch]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setBulkText(content);
      const parsed = parseRosterInputText(content);
      pushToast(`Loaded ${parsed.length} row(s) from ${file.name}`, 'info');
    } catch {
      pushToast('Could not read uploaded roster file.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const runBatchedActivation = async (rowsToRun: ParsedRosterRow[]) => {
    if (rowsToRun.length === 0) return;

    setBulkBusy(true);
    setUncertainRows([]);
    setStrandedToReissue([]);

    const totalRows = rowsToRun.length;
    const totalBatches = Math.ceil(totalRows / ROSTER_BATCH_LIMIT);
    let cursor: string | null = null;
    let aggCreated = 0;
    let aggAlready = 0;
    let aggInvalid = 0;
    let aggFailed = 0;
    const aggProblems: RosterRowResult[] = [];
    const newPasswords: IssuedOtpEntry[] = [];
    const newlyUncertain: ParsedRosterRow[] = [];

    try {
      for (let b = 0; b < totalBatches; b++) {
        const start = b * ROSTER_BATCH_LIMIT;
        const slice = rowsToRun.slice(start, start + ROSTER_BATCH_LIMIT);
        setBatchProgress(`Processing batch ${b + 1} of ${totalBatches} (${slice.length} rows)…`);

        try {
          const data: RosterBatchResponse = await apiRequest<RosterBatchResponse>('/api/roster/bulk-activate', {
            method: 'POST',
            body: {
              courseId: course.id,
              rows: slice,
              cursor,
              totalRows,
            },
          });

          cursor = data.nextCursor;
          aggCreated += data.summary.created;
          aggAlready += data.summary.alreadyActive;
          aggInvalid += data.summary.invalid;
          aggFailed += data.summary.failed;

          if (data.activated.length > 0) {
            syncStudentsFromRoster(data.activated);
          }

          for (const r of data.results) {
            if (r.status === 'created' && r.oneTimePassword) {
              newPasswords.push({
                nim: r.nim,
                name: r.name,
                email: r.email ?? `${r.nim.toLowerCase()}@laraslernen.com`,
                oneTimePassword: r.oneTimePassword,
              });
            } else if (r.status === 'invalid' || r.status === 'failed') {
              aggProblems.push(r);
            }
          }
        } catch {
          // Network timeout or lost response: mark this slice as uncertain so DB verification checks it before retry/reissue
          newlyUncertain.push(...slice);
          pushToast(
            `Batch ${b + 1} response was lost or timed out. Verify against database before retrying.`,
            'error'
          );
        }
      }

      setBatchSummary({
        created: aggCreated,
        alreadyActive: aggAlready,
        invalid: aggInvalid,
        failed: aggFailed,
      });
      setFailedOrInvalidRows(aggProblems);
      setUncertainRows(newlyUncertain);

      if (newPasswords.length > 0) {
        setIssuedPasswords((prev) => [...newPasswords, ...prev]);
      }

      if (aggProblems.length > 0) {
        setBulkText(aggProblems.map((r) => formatRosterRowLine(r)).join('\n'));
      } else if (newlyUncertain.length === 0) {
        setBulkText('');
      }

      await loadPaginatedRoster(1, rosterSearch);
      setRosterPage(1);
      void refreshWorkspace();

      if (newlyUncertain.length === 0 && aggProblems.length === 0) {
        pushToast(
          `Done: ${aggCreated} created, ${aggAlready} already active.`,
          'success'
        );
      } else if (aggProblems.length > 0) {
        pushToast(
          `${aggCreated} created, ${aggAlready} already active, ${aggProblems.length} failed/invalid loaded for partial retry.`,
          'info'
        );
      }
    } finally {
      setBatchProgress(null);
      setBulkBusy(false);
    }
  };

  const handleBulkSubmit = async () => {
    const parsed = parseRosterInputText(bulkText);
    if (parsed.length === 0) return;
    await runBatchedActivation(parsed);
  };

  const handleVerifyUncertainRows = async () => {
    if (uncertainRows.length === 0) return;
    setBulkBusy(true);
    try {
      const allStatuses: VerifiedNimStatus[] = [];
      for (let i = 0; i < uncertainRows.length; i += ROSTER_BATCH_LIMIT) {
        const chunk = uncertainRows.slice(i, i + ROSTER_BATCH_LIMIT);
        const res = await apiRequest<{ statuses: VerifiedNimStatus[] }>(
          '/api/roster/verify-status',
          {
            method: 'POST',
            body: { courseId: course.id, nims: chunk.map((r) => r.nim) },
          }
        );
        allStatuses.push(...res.statuses);
      }

      const byLowerNim = new Map(allStatuses.map((s) => [s.nim.toLowerCase(), s]));
      const toRetryCreate: ParsedRosterRow[] = [];
      const stranded: VerifiedNimStatus[] = [];

      for (const row of uncertainRows) {
        const st = byLowerNim.get(row.nim.toLowerCase());
        if (!st || st.canRetryCreate) {
          toRetryCreate.push(row);
        } else if (st.canReissuePassword) {
          stranded.push(st);
        }
      }

      setUncertainRows([]);
      setStrandedToReissue(stranded);

      if (toRetryCreate.length > 0) {
        await runBatchedActivation(toRetryCreate);
      }
      if (stranded.length > 0) {
        pushToast(
          `${stranded.length} account(s) were created before the timeout. Click Reissue Stranded Passwords to recover them.`,
          'info'
        );
      } else if (toRetryCreate.length === 0) {
        pushToast('All uncertain rows are already active in the database.', 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Verification failed.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleReissueStrandedBatch = async () => {
    const ids = strandedToReissue.map((s) => s.studentId).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const data = await apiRequest<{ reissued: IssuedOtpEntry[] }>('/api/roster/reissue-passwords', {
        method: 'POST',
        body: { studentIds: ids },
      });
      if (data.reissued.length > 0) {
        setIssuedPasswords((prev) => [...data.reissued, ...prev]);
        pushToast(`Reissued ${data.reissued.length} stranded one-time password(s).`, 'success');
      }
      setStrandedToReissue([]);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not reissue passwords.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleReissueSinglePassword = async (student: RosterStatusItem) => {
    try {
      const data = await apiRequest<IssuedOtpEntry & { studentId: string }>(
        `/api/roster/student/${encodeURIComponent(student.id)}/reissue-password`,
        { method: 'POST' }
      );
      setIssuedPasswords((prev) => [
        {
          nim: data.nim,
          name: data.name,
          email: data.email,
          oneTimePassword: data.oneTimePassword,
        },
        ...prev,
      ]);
      setBulkOpen(true);
      pushToast(`Reissued one-time password for ${student.name}. Shown once below.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not reissue password.', 'error');
    }
  };

  const handleDownloadPasswordsCsv = () => {
    if (issuedPasswords.length === 0) return;
    const csv = buildCredentialsCsv(issuedPasswords);
    downloadTextFile(
      `${course.code.toLowerCase().replace(/\s+/g, '-')}-one-time-passwords.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    pushToast(`Downloaded ${issuedPasswords.length} one-time password(s) CSV`, 'success');
  };

  const handleLanguageChange = async (studentId: string, language: LanguageCode) => {
    const prevItems = rosterItems;
    setRosterItems((prev) => prev.map((s) => (s.id === studentId ? { ...s, language } : s)));
    updateStudentLanguageLocal(studentId, language);
    try {
      await apiRequest(`/api/roster/student/${encodeURIComponent(studentId)}/language`, {
        method: 'PATCH',
        body: { language },
      });
      pushToast(`Updated student language to ${language.toUpperCase()}`, 'success');
    } catch (err) {
      setRosterItems(prevItems);
      pushToast(err instanceof Error ? err.message : 'Failed to update language.', 'error');
    }
  };

  const handleIssueResetLink = async (student: { id: string; name: string }) => {
    try {
      const data = await apiRequest<{
        token: string;
        expiresAt: string;
        studentName: string;
        nim: string;
      }>(`/api/roster/student/${encodeURIComponent(student.id)}/reset-link`, { method: 'POST' });
      setIssuedReset(data);
      void loadPaginatedRoster(rosterPage, rosterSearch);
      pushToast(`Issued one-time reset link for ${student.name}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not issue reset link.', 'error');
    }
  };

  const handleCreateAttendance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttTitle.trim()) return;
    void createAttendanceSession(course.id, newAttTitle.trim(), newAttDate);
    setAddingAtt(false);
    setNewAttTitle('');
  };

  const parsedRowCount = parseRosterInputText(bulkText).length;

  return (
    <div className="space-y-5">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setSubTab('roster')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'roster' ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            NIM Roster ({pagination.total})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('attendance')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'attendance' ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            Attendance ({courseAttendance.length} sessions)
          </button>
        </div>

        {subTab === 'roster' ? (
          <button
            type="button"
            onClick={() => setBulkOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Bulk Activate by NIM
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAddingAtt((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            New Attendance Sheet
          </button>
        )}
      </div>

      {/* Issued Reset Link Banner */}
      {issuedReset && (
        <div className="bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-[var(--semantic-success)]">
              One-Time Password Reset Link · {issuedReset.studentName} (NIM {issuedReset.nim})
            </p>
            <p className="text-xs font-mono text-[var(--semantic-success)] truncate">
              {`${window.location.origin}/?reset=${issuedReset.token}`}
            </p>
            <p className="text-[11px] text-[var(--semantic-success)]">
              Valid for 30 minutes. Single-use link & recorded in Audit Logs (token omitted).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/?reset=${issuedReset.token}`);
                pushToast('Reset link copied', 'success');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30 hover:bg-[var(--semantic-success-tint)] whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              Copy Link
            </button>
            <button
              type="button"
              onClick={() => setIssuedReset(null)}
              className="p-1.5 rounded-lg text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bulk NIM Upload Drawer */}
      {subTab === 'roster' && bulkOpen && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                Bulk Roster Activation by NIM (200 rows per batch)
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                Paste or upload CSV: <code className="font-mono">NIM, Full Name, Email (optional), Language (id|en|de)</code>. Lists over 200 rows are automatically processed in sequential batches.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                <FileUp className="w-3.5 h-3.5" />
                Upload CSV
              </button>
              <button
                type="button"
                onClick={() => setBulkOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <textarea
            rows={5}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder="2401008, Nadira Putri, nadira@laraslernen.com, id"
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
          />

          {/* Batch Summary */}
          {batchSummary && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] font-medium">
                Created: {batchSummary.created}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] font-medium">
                Already active: {batchSummary.alreadyActive}
              </span>
              {batchSummary.invalid > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-medium">
                  Invalid: {batchSummary.invalid}
                </span>
              )}
              {batchSummary.failed > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-medium">
                  Failed: {batchSummary.failed}
                </span>
              )}
            </div>
          )}

          {/* Shown-Once One-Time Passwords Export Panel */}
          {issuedPasswords.length > 0 && (
            <div className="p-4 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--semantic-success)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                    One-Time Passwords ({issuedPasswords.length}) - Shown Once Only
                  </p>
                  <p className="text-[11px] text-[var(--semantic-success)] mt-0.5">
                    Download this CSV now. Passwords are stored hashed on the server and cannot be viewed again.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadPasswordsCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setIssuedPasswords([])}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]"
                  >
                    Dismiss
                  </button>
                </div>
              </div>

              <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--semantic-success)]/30 bg-[var(--bg-surface)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-b border-[var(--semantic-success)]/30">
                    <tr>
                      <th className="py-1.5 px-3 font-medium">NIM</th>
                      <th className="py-1.5 px-3 font-medium">Name</th>
                      <th className="py-1.5 px-3 font-medium">One-Time Password</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--semantic-success)]/20">
                    {issuedPasswords.slice(0, 50).map((entry, i) => (
                      <tr key={`${entry.nim}-${i}`}>
                        <td className="py-1.5 px-3 font-mono text-[var(--text-ink)]">{entry.nim}</td>
                        <td className="py-1.5 px-3 text-[var(--text-ink-2)]">{entry.name}</td>
                        <td className="py-1.5 px-3 font-mono font-semibold text-[var(--semantic-success)]">
                          {entry.oneTimePassword}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {issuedPasswords.length > 50 && (
                  <p className="px-3 py-1.5 text-[11px] text-[var(--text-ink-3)] bg-[var(--bg-surface-2)]">
                    Showing first 50 of {issuedPasswords.length}. Download CSV for the full list.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Uncertain (Timed-out) Rows Recovery */}
          {uncertainRows.length > 0 && (
            <div className="p-3.5 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--semantic-danger)]">
                <p className="font-semibold">
                  {uncertainRows.length} row(s) had an uncertain outcome (timeout / lost response).
                </p>
                <p className="text-[var(--semantic-danger)] mt-0.5">
                  Verify against the database first to avoid duplicates and recover any stranded passwords.
                </p>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleVerifyUncertainRows}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Verify & Retry Uncertain Rows
              </button>
            </div>
          )}

          {/* Stranded Accounts Detected by DB Verification */}
          {strandedToReissue.length > 0 && (
            <div className="p-3.5 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--semantic-warning)]">
                <p className="font-semibold">
                  {strandedToReissue.length} stranded account(s) were created before the timeout.
                </p>
                <p className="text-[var(--semantic-warning)] mt-0.5">
                  Reissue fresh one-time passwords for these students (only available before their first login).
                </p>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleReissueStrandedBatch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reissue Stranded Passwords
              </button>
            </div>
          )}

          {/* Failed / Invalid Subset for Partial Retry */}
          {failedOrInvalidRows.length > 0 && (
            <div className="p-3.5 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--semantic-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {failedOrInvalidRows.length} row(s) failed or invalid — fix above and retry only this subset
              </div>
              <div className="max-h-28 overflow-y-auto space-y-1">
                {failedOrInvalidRows.map((f, idx) => (
                  <p key={`${f.rowIndex}-${idx}`} className="text-xs text-[var(--semantic-warning)]">
                    Row {f.rowIndex} ({f.nim || 'empty'} · {f.status}): {f.reason}
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-ink-3)]">
              {batchProgress
                ? batchProgress
                : parsedRowCount > 0
                ? `${parsedRowCount} row(s) ready (${Math.ceil(parsedRowCount / ROSTER_BATCH_LIMIT)} batch${
                    parsedRowCount > ROSTER_BATCH_LIMIT ? 'es' : ''
                  })`
                : 'Paste or upload student rows'}
            </span>
            <button
              type="button"
              disabled={bulkBusy || parsedRowCount === 0}
              onClick={handleBulkSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {failedOrInvalidRows.length > 0 ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" />
              )}
              {bulkBusy
                ? 'Processing...'
                : failedOrInvalidRows.length > 0
                ? 'Retry Failed Subset'
                : 'Activate Students'}
            </button>
          </div>
        </div>
      )}

      {/* PAGINATED ROSTER STATUS TABLE */}
      {subTab === 'roster' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-48 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => {
                  setRosterSearch(e.target.value);
                  setRosterPage(1);
                }}
                placeholder="Search NIM, name, or email..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-ink-3)]">
              <span>
                Page <strong className="text-[var(--text-ink-2)]">{pagination.page}</strong> of{' '}
                <strong className="text-[var(--text-ink-2)]">{pagination.totalPages}</strong> ·{' '}
                {pagination.total} student(s)
              </span>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={!pagination.hasPrev || rosterLoading}
                  onClick={() => setRosterPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="p-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!pagination.hasNext || rosterLoading}
                  onClick={() => setRosterPage((p) => p + 1)}
                  aria-label="Next page"
                  className="p-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">NIM</th>
                  <th className="py-3 px-4 font-medium">Student</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium">Language</th>
                  <th className="py-3 px-4 font-medium">Course Avg</th>
                  <th className="py-3 px-4 font-medium">Activated By</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rosterLoading && rosterItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--text-ink-3)]">
                      Loading roster...
                    </td>
                  </tr>
                ) : rosterItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[var(--text-ink-3)]">
                      No matching students found.
                    </td>
                  </tr>
                ) : (
                  rosterItems.map((stu) => {
                    const avg = getCourseStudentAverage(course.id, stu.id, true);
                    const isPending = stu.activationState === 'pending_first_login';
                    return (
                      <tr key={stu.id} className="hover:bg-[var(--bg-surface-2)]/80">
                        <td className="py-3 px-4 font-mono font-medium text-[var(--text-ink)] tabular-nums whitespace-nowrap">
                          {stu.nim}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setProfileStudent(stu)}
                            className="text-left hover:underline"
                          >
                            <p className="font-medium text-[var(--text-ink)]">{stu.name}</p>
                            <p className="text-[var(--text-ink-3)]">{stu.email}</p>
                          </button>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                              isPending
                                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30'
                                : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30'
                            }`}
                          >
                            {isPending ? 'Pending First Login' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <select
                            aria-label={`Language for ${stu.name}`}
                            value={stu.language}
                            onChange={(e) => handleLanguageChange(stu.id, e.target.value as LanguageCode)}
                            className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
                          >
                            <option value="id">Indonesian (ID)</option>
                            <option value="en">English (EN)</option>
                            <option value="de">Deutsch (DE)</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 font-mono font-medium text-[var(--text-ink)] tabular-nums">
                          {avg !== null ? `${avg}%` : '—'}
                        </td>
                        <td className="py-3 px-4 text-[var(--text-ink-2)]">
                          <p>{stu.activatedBy ?? 'Dr. Elena Rostova'}</p>
                          <p className="text-[11px] text-[var(--text-ink-3)]">
                            {stu.activatedAt
                              ? new Date(stu.activatedAt).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })
                              : '—'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          {isPending && (
                            <button
                              type="button"
                              onClick={() => handleReissueSinglePassword(stu)}
                              title="Reissue stranded one-time password before first login"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reissue OTP
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleIssueResetLink(stu)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                            Reset Link
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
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
              className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 flex flex-wrap items-end gap-3"
            >
              <div className="flex-1 min-w-52">
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Session title</label>
                <input
                  required
                  value={newAttTitle}
                  onChange={(e) => setNewAttTitle(e.target.value)}
                  placeholder="Week 5 · Regression Lab"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Date</label>
                <input
                  type="date"
                  value={newAttDate}
                  onChange={(e) => setNewAttDate(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                Create Sheet
              </button>
            </form>
          )}

          {courseAttendance.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-8 text-center">
              <CalendarCheck className="w-6 h-6 text-[var(--text-ink-3)] mx-auto" />
              <p className="text-sm text-[var(--text-ink-2)] mt-2">No attendance sheets recorded yet.</p>
            </div>
          ) : (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {courseAttendance.map((sess) => (
                    <button
                      key={sess.id}
                      type="button"
                      onClick={() => setSelectedAttId(sess.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                        activeAtt?.id === sess.id
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25/80'
                          : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                      }`}
                    >
                      {sess.title} ({sess.date})
                    </button>
                  ))}
                </div>
              </div>

              {activeAtt && (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {students.map((stu) => {
                    const currentStatus: AttendanceStatus = activeAtt.records[stu.id] ?? 'present';
                    const statuses: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];
                    return (
                      <div
                        key={stu.id}
                        className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-medium text-[var(--text-ink)]">
                            {stu.name}{' '}
                            <span className="font-mono text-xs text-[var(--text-ink-3)]">({stu.nim})</span>
                          </p>
                          <p className="text-xs text-[var(--text-ink-3)]">{stu.major}</p>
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
                                    ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]'
                                    : st === 'late'
                                    ? 'bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)]'
                                    : st === 'absent'
                                    ? 'bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)]'
                                    : 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                                  : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] hover:bg-[var(--border-strong)]'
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
        <div className="fixed inset-0 z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[var(--brand-text)]">NIM {profileStudent.nim}</p>
                <h3 className="text-lg font-semibold text-[var(--text-ink)] mt-0.5">{profileStudent.name}</h3>
                <p className="text-xs text-[var(--text-ink-3)]">
                  {profileStudent.major} · {profileStudent.year} · {profileStudent.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {getCourseStudentAverage(course.id, profileStudent.id, true) ?? '—'}%
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Course Avg</p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {profileStudent.practiceSessionsCount}
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Practice</p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {profileStudent.feedbackUptakeRate}%
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Feedback Read</p>
              </div>
            </div>
            <div className="text-xs text-[var(--text-ink-2)] space-y-1">
              <p>
                <strong>Activation Status:</strong>{' '}
                {profileStudent.activationState === 'pending_first_login'
                  ? 'Pending First Login'
                  : 'Active'}
              </p>
              <p>
                <strong>Preferred Language:</strong> {profileStudent.language.toUpperCase()}
              </p>
              <p>
                <strong>Activated by:</strong> {profileStudent.activatedBy ?? 'Dr. Elena Rostova'}
              </p>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  void handleIssueResetLink(profileStudent);
                  setProfileStudent(null);
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                Issue Reset Link
              </button>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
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
