import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileUp,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import { LanguageCode } from '../../types/lms';
import { downloadTextFile } from '../../utils/formatters';
import {
  IssuedOtpEntry,
  ParsedRosterRow,
  ROSTER_BATCH_LIMIT,
  buildCredentialsCsv,
  formatRosterRowLine,
  parseRosterInputText,
} from '../../utils/rosterClient';
import {
  ApiError,
  RosterBatchResponse,
  RosterRowResult,
  RosterStatusItem,
  VerifiedNimStatus,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../../data/api';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from '../states';
import { AnimatedAccordion, AnimatedModal } from '../motion';
import { Select } from '../ui/controls';

export interface RosterManagerPanelProps {
  courseId?: string;
  courseCode?: string;
  onChanged?: () => void;
}

export const RosterManagerPanel: React.FC<RosterManagerPanelProps> = ({
  courseId,
  courseCode,
  onChanged,
}) => {
  const {
    role,
    navigate,
    syncStudentsFromRoster,
    updateStudentLanguageLocal,
    getCourseStudentAverage,
    pushToast,
  } = useLMS();
  const { t, formatDate, formatNumber } = useI18n();

  // Paginated Roster Status state (server-backed)
  const [rosterPage, setRosterPage] = useState(1);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<ApiError | null>(null);
  const [rosterItems, setRosterItems] = useState<RosterStatusItem[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 25,
    total: 0,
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
  const [otpSavedConfirmed, setOtpSavedConfirmed] = useState(false);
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

  const loadPaginatedRoster = useCallback(
    async (page: number, search: string) => {
      if (role !== 'admin') return;
      setRosterLoading(true);
      setRosterError(null);
      try {
        const data = unwrapResult(
          await api.roster.listStatus({
            ...(courseId ? { courseId } : {}),
            page,
            pageSize: 25,
            search: search.trim() || undefined,
          })
        );
        setRosterItems(data.items);
        setPagination(data.pagination);
      } catch (err) {
        const apiErr = toApiError(err);
        setRosterError(apiErr);
        pushToast(apiErr.message || t('rosterManager.toast.loadFailed'), 'error');
      } finally {
        setRosterLoading(false);
      }
    },
    [courseId, pushToast, role, t]
  );

  useEffect(() => {
    void loadPaginatedRoster(rosterPage, rosterSearch);
  }, [loadPaginatedRoster, rosterPage, rosterSearch]);

  if (role !== 'admin') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setBulkText(content);
      const parsed = parseRosterInputText(content);
      pushToast(
        t('rosterManager.toast.fileLoaded', { count: parsed.length, fileName: file.name }),
        'info'
      );
    } catch {
      pushToast(t('rosterManager.toast.fileReadFailed'), 'error');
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
        setBatchProgress(
          t('rosterManager.progress.batch', {
            current: b + 1,
            total: totalBatches,
            count: slice.length,
          })
        );

        try {
          const data: RosterBatchResponse = unwrapResult(
            await api.roster.bulkActivate(
              {
                ...(courseId ? { courseId } : {}),
                rows: slice,
                cursor,
                totalRows,
              },
              generateRequestId()
            )
          );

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
          newlyUncertain.push(...slice);
          pushToast(t('rosterManager.toast.batchTimeout', { batch: b + 1 }), 'error');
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
        setOtpSavedConfirmed(false);
      }

      if (aggProblems.length > 0) {
        setBulkText(aggProblems.map((r) => formatRosterRowLine(r)).join('\n'));
      } else if (newlyUncertain.length === 0) {
        setBulkText('');
      }

      await loadPaginatedRoster(1, rosterSearch);
      setRosterPage(1);
      onChanged?.();

      if (newlyUncertain.length === 0 && aggProblems.length === 0) {
        pushToast(
          t('rosterManager.toast.bulkDone', {
            created: aggCreated,
            alreadyActive: aggAlready,
          }),
          'success'
        );
      } else if (aggProblems.length > 0) {
        pushToast(
          t('rosterManager.toast.bulkPartial', {
            created: aggCreated,
            alreadyActive: aggAlready,
            count: aggProblems.length,
          }),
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

  const handleRetryFailedRowsOnly = async () => {
    if (failedOrInvalidRows.length === 0 || bulkBusy) return;
    const parsedFromTextarea = parseRosterInputText(bulkText);
    const failedNimSet = new Set(failedOrInvalidRows.map((r) => r.nim.trim().toLowerCase()));
    const failedRows: ParsedRosterRow[] =
      parsedFromTextarea.length > 0 &&
      parsedFromTextarea.every((r) => failedNimSet.has(r.nim.trim().toLowerCase()))
        ? parsedFromTextarea
        : failedOrInvalidRows.map((r) => ({
            rowIndex: r.rowIndex,
            nim: r.nim,
            name: r.name,
            email: r.email,
            language: r.language,
          }));
    await runBatchedActivation(failedRows);
  };

  const handleVerifyUncertainRows = async () => {
    if (uncertainRows.length === 0) return;
    setBulkBusy(true);
    try {
      const allStatuses: VerifiedNimStatus[] = [];
      for (let i = 0; i < uncertainRows.length; i += ROSTER_BATCH_LIMIT) {
        const chunk = uncertainRows.slice(i, i + ROSTER_BATCH_LIMIT);
        const res = unwrapResult(
          await api.roster.verifyStatus(
            { ...(courseId ? { courseId } : {}), nims: chunk.map((r) => r.nim) },
            generateRequestId()
          )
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
        pushToast(t('rosterManager.toast.strandedDetected', { count: stranded.length }), 'info');
      } else if (toRetryCreate.length === 0) {
        pushToast(t('rosterManager.toast.uncertainAllActive'), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('rosterManager.toast.verifyFailed'), 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleReissueStrandedBatch = async () => {
    const ids = strandedToReissue.map((s) => s.studentId).filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      const data = unwrapResult(
        await api.roster.reissuePasswords(ids, generateRequestId())
      );
      if (data.reissued.length > 0) {
        setIssuedPasswords((prev) => [...data.reissued, ...prev]);
        setOtpSavedConfirmed(false);
        pushToast(
          t('rosterManager.toast.reissuedBatch', { count: data.reissued.length }),
          'success'
        );
      }
      setStrandedToReissue([]);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('rosterManager.toast.reissueFailed'),
        'error'
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const handleReissueSinglePassword = async (student: RosterStatusItem) => {
    try {
      const data = unwrapResult(
        await api.roster.reissueStudentPassword(student.id, generateRequestId())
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
      setOtpSavedConfirmed(false);
      setBulkOpen(true);
      pushToast(t('rosterManager.toast.reissuedSingle', { name: student.name }), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('rosterManager.toast.reissueFailed'),
        'error'
      );
    }
  };

  const handleDownloadPasswordsCsv = () => {
    if (issuedPasswords.length === 0) return;
    const csv = buildCredentialsCsv(issuedPasswords);
    const filename = courseCode
      ? `${courseCode.toLowerCase().replace(/\s+/g, '-')}-one-time-passwords.csv`
      : 'laras-one-time-passwords.csv';
    downloadTextFile(filename, csv, 'text/csv;charset=utf-8');
    setOtpSavedConfirmed(true);
    pushToast(
      t('rosterManager.toast.otpDownloaded', { count: issuedPasswords.length }),
      'success'
    );
  };

  const handleCopyPasswords = async () => {
    if (issuedPasswords.length === 0) return;
    const text = issuedPasswords
      .map((entry) => `${entry.nim}\t${entry.name}\t${entry.oneTimePassword}`)
      .join('\n');
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // ignore clipboard permission issues in headless environments
    }
    setOtpSavedConfirmed(true);
    pushToast(
      t('rosterManager.toast.otpCopied', { count: issuedPasswords.length }),
      'success'
    );
  };

  const handleLanguageChange = async (studentId: string, language: LanguageCode) => {
    const prevItems = rosterItems;
    setRosterItems((prev) => prev.map((s) => (s.id === studentId ? { ...s, language } : s)));
    updateStudentLanguageLocal(studentId, language);
    try {
      unwrapResult(
        await api.roster.updateStudentLanguage(studentId, language, generateRequestId())
      );
      pushToast(
        t('rosterManager.toast.languageUpdated', { language: language.toUpperCase() }),
        'success'
      );
    } catch (err) {
      setRosterItems(prevItems);
      pushToast(
        err instanceof Error ? err.message : t('rosterManager.toast.languageUpdateFailed'),
        'error'
      );
    }
  };

  const handleIssueResetLink = async (student: { id: string; name: string }) => {
    try {
      const data = unwrapResult(
        await api.roster.issueResetLink(student.id, generateRequestId())
      );
      setIssuedReset(data);
      void loadPaginatedRoster(rosterPage, rosterSearch);
      pushToast(t('rosterManager.toast.resetLinkIssued', { name: student.name }), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('rosterManager.toast.resetLinkFailed'),
        'error'
      );
    }
  };

  const parsedRowCount = parseRosterInputText(bulkText).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--text-ink-2)]">
          {t('rosterManager.intro')}
        </p>
        <button
          type="button"
          onClick={() => setBulkOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          {t('rosterManager.bulkOpenBtn')}
        </button>
      </div>

      {/* Issued Reset Link Banner */}
      {issuedReset && (
        <div className="bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-[var(--semantic-success)]">
              {t('rosterManager.resetBanner.title', {
                name: issuedReset.studentName,
                nim: issuedReset.nim,
              })}
            </p>
            <p className="text-xs font-mono text-[var(--semantic-success)] truncate">
              {`${window.location.origin}/?reset=${issuedReset.token}`}
            </p>
            <p className="text-[11px] text-[var(--semantic-success)]">
              {t('rosterManager.resetBanner.hint')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(`${window.location.origin}/?reset=${issuedReset.token}`);
                pushToast(t('rosterManager.toast.resetLinkCopied'), 'success');
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30 hover:bg-[var(--semantic-success-tint)] whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              {t('rosterManager.resetBanner.copyLink')}
            </button>
            <button
              type="button"
              aria-label={t('rosterManager.resetBanner.closeAria')}
              onClick={() => setIssuedReset(null)}
              className="p-1.5 rounded-lg text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Bulk NIM Upload Drawer */}
      <AnimatedAccordion open={bulkOpen}>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('rosterManager.bulk.title', { limit: ROSTER_BATCH_LIMIT })}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('rosterManager.bulk.hintPrefix')}{' '}
                <code className="font-mono">{t('rosterManager.bulk.hintFormat')}</code>
                {t('rosterManager.bulk.hintSuffix', { limit: ROSTER_BATCH_LIMIT })}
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
                <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                {t('rosterManager.bulk.uploadCsv')}
              </button>
              <button
                type="button"
                aria-label={t('rosterManager.bulk.closeAria')}
                onClick={() => setBulkOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <textarea
            rows={5}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder="2401008, Nadira Putri, nadira@laraslernen.com, id"
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] font-mono text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
          />

          {batchSummary && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] font-medium">
                {t('rosterManager.summary.created', { count: formatNumber(batchSummary.created) })}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] font-medium">
                {t('rosterManager.summary.alreadyActive', {
                  count: formatNumber(batchSummary.alreadyActive),
                })}
              </span>
              {batchSummary.invalid > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-medium">
                  {t('rosterManager.summary.invalid', { count: formatNumber(batchSummary.invalid) })}
                </span>
              )}
              {batchSummary.failed > 0 && (
                <span className="px-2.5 py-1 rounded-md bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-medium">
                  {t('rosterManager.summary.failed', { count: formatNumber(batchSummary.failed) })}
                </span>
              )}
            </div>
          )}

          {issuedPasswords.length > 0 && (
            <div
              role="region"
              aria-label={t('rosterManager.otp.regionAria')}
              className="p-4 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/35 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--semantic-success)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" aria-hidden="true" />
                    {t('rosterManager.otp.heading', { count: formatNumber(issuedPasswords.length) })}
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-2)] mt-0.5">
                    {t('rosterManager.otp.description')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadPasswordsCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('rosterManager.otp.downloadCsv')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyPasswords()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] border border-[var(--semantic-success)]/40 text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                  >
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('rosterManager.otp.copyAll')}
                  </button>
                  <button
                    type="button"
                    disabled={!otpSavedConfirmed}
                    aria-disabled={!otpSavedConfirmed}
                    title={
                      otpSavedConfirmed
                        ? t('rosterManager.otp.closeUnlockedTitle')
                        : t('rosterManager.otp.closeLockedTitle')
                    }
                    onClick={() => {
                      if (!otpSavedConfirmed) return;
                      setIssuedPasswords([]);
                      setOtpSavedConfirmed(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {!otpSavedConfirmed && <Lock className="w-3 h-3" aria-hidden="true" />}
                    {t('common.close')}
                  </button>
                </div>
              </div>

              {!otpSavedConfirmed && (
                <p className="text-[11px] font-medium text-[var(--semantic-warning)] flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {t('rosterManager.otp.lockedHint')}
                </p>
              )}

              <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--semantic-success)]/30 bg-[var(--bg-surface)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-b border-[var(--semantic-success)]/30">
                    <tr>
                      <th className="py-1.5 px-3 font-medium">NIM</th>
                      <th className="py-1.5 px-3 font-medium">{t('rosterManager.otp.colName')}</th>
                      <th className="py-1.5 px-3 font-medium">{t('rosterManager.otp.colOtp')}</th>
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
                    {t('rosterManager.otp.truncatedHint', {
                      shown: 50,
                      total: formatNumber(issuedPasswords.length),
                    })}
                  </p>
                )}
              </div>
            </div>
          )}

          {uncertainRows.length > 0 && (
            <div className="p-3.5 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--semantic-danger)]">
                <p className="font-semibold">
                  {t('rosterManager.uncertain.heading', { count: uncertainRows.length })}
                </p>
                <p className="text-[var(--semantic-danger)] mt-0.5">
                  {t('rosterManager.uncertain.desc')}
                </p>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleVerifyUncertainRows}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-strong)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                {t('rosterManager.uncertain.verifyBtn')}
              </button>
            </div>
          )}

          {strandedToReissue.length > 0 && (
            <div className="p-3.5 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--semantic-warning)]">
                <p className="font-semibold">
                  {t('rosterManager.stranded.heading', { count: strandedToReissue.length })}
                </p>
                <p className="text-[var(--semantic-warning)] mt-0.5">
                  {t('rosterManager.stranded.desc')}
                </p>
              </div>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleReissueStrandedBatch}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {t('rosterManager.stranded.reissueBtn')}
              </button>
            </div>
          )}

          {failedOrInvalidRows.length > 0 && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--semantic-warning)]">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {t('rosterManager.failed.heading', { count: failedOrInvalidRows.length })}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleRetryFailedRowsOnly()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--semantic-warning-solid)] text-[var(--on-warning-solid)] hover:bg-[var(--semantic-warning-solid-hover)] disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('rosterManager.failed.retryWithCount', {
                    count: formatNumber(failedOrInvalidRows.length),
                  })}
                </button>
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {failedOrInvalidRows.map((f, idx) => (
                  <p key={`${f.rowIndex}-${idx}`} className="text-xs text-[var(--text-ink-2)]">
                    {t('rosterManager.failed.rowDetail', {
                      row: f.rowIndex,
                      nim: f.nim || t('rosterManager.failed.emptyNim'),
                      status:
                        f.status === 'invalid'
                          ? t('rosterManager.failed.statusInvalid')
                          : t('rosterManager.failed.statusFailed'),
                      reason: f.reason ?? '',
                    })}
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
                ? t('rosterManager.bulk.readyCount', {
                    count: parsedRowCount,
                    batches: t('rosterManager.bulk.batchCount', {
                      count: Math.ceil(parsedRowCount / ROSTER_BATCH_LIMIT),
                    }),
                  })
                : t('rosterManager.bulk.emptyHint')}
            </span>
            <button
              type="button"
              disabled={bulkBusy || parsedRowCount === 0}
              onClick={handleBulkSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {failedOrInvalidRows.length > 0 ? (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {bulkBusy
                ? t('common.processing')
                : failedOrInvalidRows.length > 0
                ? t('rosterManager.bulk.retryFailedBtn')
                : t('rosterManager.bulk.activateBtn')}
            </button>
          </div>
        </div>
      </AnimatedAccordion>

      {/* Paginated Roster Status Table */}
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
              placeholder={t('courseRoster.searchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--text-ink-3)]">
            <span>
              {t('rosterManager.pagination.pagePrefix')}{' '}
              <strong className="text-[var(--text-ink-2)]">{formatNumber(pagination.page)}</strong>{' '}
              {t('rosterManager.pagination.of')}{' '}
              <strong className="text-[var(--text-ink-2)]">{formatNumber(pagination.totalPages)}</strong> ·{' '}
              {t('rosterManager.pagination.studentCount', { count: pagination.total })}
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={!pagination.hasPrev || rosterLoading}
                onClick={() => setRosterPage((p) => Math.max(1, p - 1))}
                aria-label={t('rosterManager.pagination.prevAria')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!pagination.hasNext || rosterLoading}
                onClick={() => setRosterPage((p) => p + 1)}
                aria-label={t('rosterManager.pagination.nextAria')}
                className="p-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {rosterLoading && rosterItems.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="list" count={4} label={t('courseRoster.loadingList')} />
          </div>
        ) : rosterError && rosterItems.length === 0 ? (
          <div className="p-4">
            <ErrorState
              error={rosterError}
              contextLabel={t('rosterManager.contextLabel')}
              onRetry={() => loadPaginatedRoster(rosterPage, rosterSearch)}
            />
          </div>
        ) : rosterItems.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={Users}
              title={rosterSearch ? t('courseRoster.emptyNoMatch') : t('rosterManager.empty.title')}
              description={
                rosterSearch
                  ? t('courseRoster.emptySearchHint')
                  : t('rosterManager.empty.desc')
              }
              action={
                rosterSearch
                  ? { label: t('courseRoster.resetSearch'), onClick: () => setRosterSearch('') }
                  : { label: t('rosterManager.empty.activateAction'), onClick: () => setBulkOpen(true) }
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">NIM</th>
                  <th className="py-3 px-4 font-medium">{t('courseRoster.colStudent')}</th>
                  <th className="py-3 px-4 font-medium">{t('courseRoster.colStatus')}</th>
                  <th className="py-3 px-4 font-medium">{t('courseRoster.colLanguage')}</th>
                  {courseId && <th className="py-3 px-4 font-medium">{t('courseRoster.colAverage')}</th>}
                  <th className="py-3 px-4 font-medium">{t('rosterManager.col.activatedBy')}</th>
                  <th className="py-3 px-4 font-medium text-right">{t('rosterManager.col.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rosterItems.map((stu) => {
                  const avg = courseId ? getCourseStudentAverage(courseId, stu.id, true) : null;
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
                          {isPending ? t('courseRoster.statusPending') : t('courseRoster.statusActive')}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <Select
                          aria-label={t('rosterManager.languageSelectAria', { name: stu.name })}
                          value={stu.language}
                          onChange={(e) => handleLanguageChange(stu.id, e.target.value as LanguageCode)}
                          className="px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
                        >
                          <option value="id">Bahasa Indonesia (ID)</option>
                          <option value="en">English (EN)</option>
                          <option value="de">Deutsch (DE)</option>
                        </Select>
                      </td>
                      {courseId && (
                        <td className="py-3 px-4 font-mono font-medium text-[var(--text-ink)] tabular-nums">
                          {avg !== null ? `${avg}%` : '-'}
                        </td>
                      )}
                      <td className="py-3 px-4 text-[var(--text-ink-2)]">
                        <p>{stu.activatedBy ?? t('auth.role.admin')}</p>
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {stu.activatedAt ? formatDate(stu.activatedAt) : '-'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {isPending && (
                            <button
                              type="button"
                              onClick={() => handleReissueSinglePassword(stu)}
                              title={t('rosterManager.action.reissueOtpTitle')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              {t('rosterManager.action.issueOtp')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleIssueResetLink(stu)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                            {t('rosterManager.action.resetLink')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Student Profile Modal */}
      <AnimatedModal
        open={Boolean(profileStudent)}
        onBackdropClick={() => setProfileStudent(null)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4"
      >
        {profileStudent && (
          <>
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
                aria-label={t('courseRoster.closeProfile')}
                onClick={() => setProfileStudent(null)}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className={`grid ${courseId ? 'grid-cols-3' : 'grid-cols-2'} gap-2.5 text-center`}>
              {courseId && (
                <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                    {getCourseStudentAverage(courseId, profileStudent.id, true) ?? '-'}%
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.colAverage')}</p>
                </div>
              )}
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {formatNumber(profileStudent.practiceSessionsCount)}
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.practice')}</p>
              </div>
              <div className="p-3 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                  {profileStudent.feedbackUptakeRate}%
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">{t('courseRoster.feedbackRead')}</p>
              </div>
            </div>
            <div className="text-xs text-[var(--text-ink-2)] space-y-1">
              <p>
                <strong>{t('rosterManager.profile.activationStatus')}</strong>{' '}
                {profileStudent.activationState === 'pending_first_login'
                  ? t('courseRoster.statusPending')
                  : t('courseRoster.statusActive')}
              </p>
              <p>
                <strong>{t('courseRoster.preferredLanguage')}</strong> {profileStudent.language.toUpperCase()}
              </p>
              <p>
                <strong>{t('rosterManager.profile.activatedBy')}</strong>{' '}
                {profileStudent.activatedBy ?? t('auth.role.admin')}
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
                {t('rosterManager.profile.issueResetLink')}
              </button>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white"
              >
                {t('common.done')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>
    </div>
  );
};
