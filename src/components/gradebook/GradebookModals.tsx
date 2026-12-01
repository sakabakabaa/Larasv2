import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AssessmentComponent,
  GradebookBulkAction,
  GradebookColumnKind,
  GradebookCsvScope,
  GradebookEntryStatus,
  StudentProfile,
} from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import {
  CourseGradebookLedger,
  ResolvedGradebookCell,
  ResolvedGradebookColumn,
} from '../../shared/gradebook';
import {
  buildExportFilename,
  buildGradebookExportModel,
  type GradebookExportFormat,
  type GradebookExportPreset,
} from '../../shared/gradebookSpreadsheet';
import type { SectionSelection } from '../../shared/penilaianSort';
import type { FinalGradeOverrideRecord } from '../../shared/penilaianWorkspace';
import { downloadGradebookExport } from '../../utils/gradebookExcelIO';
import { AnimatedModal } from '../motion';
import { useI18n, useT } from '../../i18n';
import { DateField, Select } from '../ui/controls';

// ==========================================
// 1. ADD / EDIT COLUMN MODAL
// ==========================================
export interface ColumnFormValues {
  title: string;
  kind: GradebookColumnKind;
  componentCode: string | null;
  maxPoints: number;
  weight: number | null;
  bonusMax: number | null;
  attendanceCredit: number | null;
  dueDate: string | null;
  published: boolean;
  includeInTotal: boolean;
}

const COLUMN_KIND_OPTIONS: GradebookColumnKind[] = [
  'manual',
  'assignment',
  'quiz',
  'exam',
  'participation',
  'attendance',
  'bonus',
];

interface ColumnModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialColumn?: ResolvedGradebookColumn | null;
  components: AssessmentComponent[];
  saving: boolean;
  onClose: () => void;
  onSubmit: (values: ColumnFormValues) => Promise<void>;
}

export const GradebookColumnModal: React.FC<ColumnModalProps> = ({
  open,
  mode,
  initialColumn,
  components,
  saving,
  onClose,
  onSubmit,
}) => {
  const t = useT();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<GradebookColumnKind>('manual');
  const [componentCode, setComponentCode] = useState<string>('');
  const [maxPoints, setMaxPoints] = useState<string>('100');
  const [weight, setWeight] = useState<string>('');
  const [bonusMax, setBonusMax] = useState<string>('');
  const [attendanceCredit, setAttendanceCredit] = useState<string>('');
  const [dueDate, setDueDate] = useState<string>('');
  const [published, setPublished] = useState<boolean>(false);
  const [includeInTotal, setIncludeInTotal] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isManual = mode === 'create' || initialColumn?.sourceType === 'manual';

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (mode === 'edit' && initialColumn) {
      setTitle(initialColumn.title);
      setKind(initialColumn.kind ?? 'manual');
      setComponentCode(initialColumn.componentCode ?? '');
      setMaxPoints(String(initialColumn.maxPoints));
      setWeight(initialColumn.weight !== null && initialColumn.weight !== undefined ? String(initialColumn.weight) : '');
      setBonusMax(initialColumn.bonusMax !== null && initialColumn.bonusMax !== undefined ? String(initialColumn.bonusMax) : '');
      setAttendanceCredit(
        initialColumn.attendanceCredit !== null && initialColumn.attendanceCredit !== undefined
          ? String(initialColumn.attendanceCredit)
          : ''
      );
      setDueDate(initialColumn.dueDate ?? '');
      setPublished(initialColumn.published);
      setIncludeInTotal(initialColumn.includeInTotal);
    } else {
      setTitle('');
      setKind('manual');
      setComponentCode(components[0]?.code ?? '');
      setMaxPoints('100');
      setWeight('');
      setBonusMax('');
      setAttendanceCredit('');
      setDueDate('');
      setPublished(false);
      setIncludeInTotal(true);
    }
  }, [open, mode, initialColumn, components]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setErrorMsg(t('gradebook.modal.titleRequired'));
      return;
    }
    const parsedMax = Number(maxPoints);
    if (!Number.isFinite(parsedMax) || parsedMax <= 0 || parsedMax > 10000) {
      setErrorMsg(t('gradebook.modal.maxPointsInvalid'));
      return;
    }
    let parsedWeight: number | null = null;
    if (weight.trim() !== '') {
      const w = Number(weight);
      if (!Number.isFinite(w) || w < 0 || w > 100) {
        setErrorMsg(t('gradebook.modal.weightInvalid'));
        return;
      }
      parsedWeight = Math.round(w * 100) / 100;
    }
    let parsedBonusMax: number | null = null;
    if (bonusMax.trim() !== '') {
      const b = Number(bonusMax);
      if (!Number.isFinite(b) || b < 0 || b > 1000) {
        setErrorMsg(t('gradebook.modal.bonusMaxInvalid'));
        return;
      }
      parsedBonusMax = Math.round(b * 100) / 100;
    }
    let parsedAttendanceCredit: number | null = null;
    if (attendanceCredit.trim() !== '') {
      const a = Number(attendanceCredit);
      if (!Number.isFinite(a) || a < 0 || a > 100) {
        setErrorMsg(t('gradebook.modal.attendanceCreditInvalid'));
        return;
      }
      parsedAttendanceCredit = Math.round(a * 100) / 100;
    }
    setErrorMsg(null);
    await onSubmit({
      title: trimmed,
      kind,
      componentCode: componentCode.trim() ? componentCode.trim() : null,
      maxPoints: Math.round(parsedMax * 100) / 100,
      weight: parsedWeight,
      bonusMax: parsedBonusMax,
      attendanceCredit: parsedAttendanceCredit,
      dueDate: dueDate.trim() ? dueDate.trim() : null,
      published,
      includeInTotal,
    });
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="gb-col-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-xl max-w-md w-full p-5 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <div>
          <h3 id="gb-col-modal-title" className="text-sm font-semibold text-[var(--text-ink)]">
            {mode === 'create' ? t('gradebook.modal.addColumnTitle') : t('gradebook.modal.editColumnTitle')}
          </h3>
          {mode === 'edit' && initialColumn && !isManual && (
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('gradebook.modal.linkedColumnNote')}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        <div>
          <label htmlFor="gb-col-title" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
            {t('gradebook.modal.columnName')}
          </label>
          <input
            id="gb-col-title"
            type="text"
            required
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('gradebook.modal.columnNamePlaceholder')}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="gb-col-comp" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.rpsComponent')}
            </label>
            <Select
              id="gb-col-comp"
              value={componentCode}
              onChange={(e) => setComponentCode(e.target.value)}
              className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            >
              <option value="">{t('gradebook.unmapped')}</option>
              {components.map((comp) => (
                <option key={comp.code} value={comp.code}>
                  {comp.title} ({comp.weight ?? 0}%)
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="gb-col-max" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.maxPoints')}
            </label>
            <input
              id="gb-col-max"
              type="number"
              min={1}
              max={10000}
              step="0.5"
              required
              disabled={!isManual}
              value={maxPoints}
              onChange={(e) => setMaxPoints(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm text-[var(--text-ink)] disabled:opacity-60 focus:outline-none focus:border-[var(--brand-action)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="gb-col-kind" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.kindLabel')}
            </label>
            <Select
              id="gb-col-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as GradebookColumnKind)}
              className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            >
              {COLUMN_KIND_OPTIONS.map((k) => (
                <option key={k} value={k}>
                  {t(`gradebook.kind.${k}`)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label htmlFor="gb-col-weight" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.weightLabel')}
            </label>
            <input
              id="gb-col-weight"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              placeholder={t('gradebook.modal.weightPlaceholder')}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="gb-col-bonus" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.bonusMaxLabel')}
            </label>
            <input
              id="gb-col-bonus"
              type="number"
              min={0}
              max={1000}
              step="0.5"
              value={bonusMax}
              onChange={(e) => setBonusMax(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            />
          </div>

          <div>
            <label htmlFor="gb-col-att-credit" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.attendanceCreditLabel')}
            </label>
            <input
              id="gb-col-att-credit"
              type="number"
              min={0}
              max={100}
              step="0.5"
              value={attendanceCredit}
              onChange={(e) => setAttendanceCredit(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            />
          </div>
        </div>

        {isManual && (
          <div>
            <label htmlFor="gb-col-date" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('gradebook.modal.dateOptional')}
            </label>
            <DateField
              id="gb-col-date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-sm text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            />
          </div>
        )}

        <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
          <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text-ink-2)]">
            <input
              type="checkbox"
              checked={includeInTotal}
              onChange={(e) => setIncludeInTotal(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-strong)]"
            />
            <span>
              <strong className="font-medium text-[var(--text-ink)]">
                {t('gradebook.modal.includeInTotal')}
              </strong>
              <span className="block text-[11px] text-[var(--text-ink-3)]">
                {t('gradebook.modal.includeInTotalDesc')}
              </span>
            </span>
          </label>

          <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[var(--text-ink-2)]">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              className="mt-0.5 rounded border-[var(--border-strong)]"
            />
            <span>
              <strong className="font-medium text-[var(--text-ink)]">
                {t('gradebook.modal.publishImmediately')}
              </strong>
              <span className="block text-[11px] text-[var(--text-ink-3)]">
                {t('gradebook.modal.publishImmediatelyDesc')}
              </span>
            </span>
          </label>
        </div>

        {errorMsg && (
          <p role="alert" className="text-xs text-[var(--semantic-danger)]">
            {errorMsg}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            {saving
              ? t('common.saving')
              : mode === 'create'
              ? t('gradebook.modal.createColumnBtn')
              : t('common.save')}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};

// ==========================================
// 2. CELL INSPECTOR / NOTE / STATUS MODAL
// ==========================================
interface CellDetailModalProps {
  open: boolean;
  column: ResolvedGradebookColumn | null;
  student: StudentProfile | null;
  cell: ResolvedGradebookCell | null;
  saving: boolean;
  onClose: () => void;
  onOpenAssignment?: (assignmentId: string) => void;
  onSave: (payload: {
    score: number | null;
    status: GradebookEntryStatus;
    note: string | null;
  }) => Promise<void>;
}

export const GradebookCellModal: React.FC<CellDetailModalProps> = ({
  open,
  column,
  student,
  cell,
  saving,
  onClose,
  onOpenAssignment,
  onSave,
}) => {
  const t = useT();
  const [scoreStr, setScoreStr] = useState('');
  const [status, setStatus] = useState<GradebookEntryStatus>('normal');
  const [note, setNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !cell) return;
    setErrorMsg(null);
    setStatus(cell.status);
    setScoreStr(cell.score !== null ? String(cell.score) : '');
    setNote(cell.note ?? '');
  }, [open, cell]);

  const isLocked = Boolean(column?.locked);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!column || isLocked) return;
    let parsedScore: number | null = null;
    if (status === 'excused') {
      parsedScore = null;
    } else if (scoreStr.trim() !== '') {
      const num = Number(scoreStr);
      if (!Number.isFinite(num) || num < 0 || num > column.maxPoints * 2) {
        setErrorMsg(t('gradebook.modal.scoreRangeError', { max: column.maxPoints }));
        return;
      }
      parsedScore = Math.round(num * 100) / 100;
    } else if (status === 'missing') {
      parsedScore = 0;
    }
    setErrorMsg(null);
    await onSave({
      score: parsedScore,
      status,
      note: note.trim() ? note.trim() : null,
    });
  };

  return (
    <AnimatedModal
      open={open && Boolean(column && student && cell)}
      onBackdropClick={onClose}
      ariaLabelledBy="gb-cell-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-xl max-w-md w-full p-5 space-y-4"
    >
      {column && student && cell && (
        <>
          <div className="flex items-start justify-between border-b border-[var(--border-subtle)] pb-3 gap-2">
            <div className="min-w-0">
              <h3 id="gb-cell-modal-title" className="text-sm font-semibold text-[var(--text-ink)] truncate">
                {student.name}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] font-mono tabular-nums mt-0.5 truncate">
                {student.nim} · {column.title} (/{column.maxPoints})
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {isLocked && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 flex items-center gap-2 text-xs text-[var(--text-ink-2)]">
              <Lock className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
              <span>{t('gradebook.modal.columnLockedReadOnly')}</span>
            </div>
          )}

          {cell.sourceScore !== null && column.sourceType !== 'manual' && (
            <div className="text-xs text-[var(--text-ink-2)] flex items-center justify-between">
              <span>{t('gradebook.modal.sourceScoreLabel')}</span>
              <span className="font-mono tabular-nums font-medium text-[var(--text-ink)]">
                {cell.sourceScore} / {column.maxPoints}
              </span>
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
            <div>
              <span className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('gradebook.modal.cellStatus')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['normal', 'excused', 'missing'] as GradebookEntryStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    disabled={isLocked}
                    onClick={() => {
                      setStatus(st);
                      if (st === 'excused') setScoreStr('');
                      if (st === 'missing' && scoreStr.trim() === '') setScoreStr('0');
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      status === st
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                    } disabled:opacity-50`}
                  >
                    {t(`gradebook.status.${st}`)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="gb-cell-score" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('gradebook.modal.scoreOutOf', { max: column.maxPoints })}
              </label>
              <input
                id="gb-cell-score"
                type="number"
                step="0.5"
                min={0}
                max={column.maxPoints * 2}
                disabled={isLocked || status === 'excused'}
                value={scoreStr}
                onChange={(e) => setScoreStr(e.target.value)}
                placeholder={status === 'excused' ? t('gradebook.status.excused') : '—'}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono tabular-nums text-sm text-[var(--text-ink)] disabled:opacity-50 focus:outline-none focus:border-[var(--brand-action)]"
              />
            </div>

            <div>
              <label htmlFor="gb-cell-note" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('gradebook.modal.noteLabel')}
              </label>
              <textarea
                id="gb-cell-note"
                rows={2}
                maxLength={500}
                disabled={isLocked}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('gradebook.modal.notePlaceholder')}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] disabled:opacity-50 focus:outline-none focus:border-[var(--brand-action)]"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--semantic-danger)]">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <div>
                {column.sourceType === 'assignment' && column.sourceId && onOpenAssignment && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAssignment(column.sourceId!);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {t('gradebook.modal.openAssignment')}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('common.cancel')}
                </button>
                {!isLocked && (
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                  >
                    {saving ? t('common.saving') : t('common.save')}
                  </button>
                )}
              </div>
            </div>
          </form>
        </>
      )}
    </AnimatedModal>
  );
};

// ==========================================
// 3. BULK ACTION / DELETE CONFIRMATION MODAL
// ==========================================
interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const GradebookConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  busy,
  onClose,
  onConfirm,
}) => {
  const t = useT();
  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="gb-confirm-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-xl max-w-sm w-full p-5 space-y-4"
    >
      <div className="flex items-start gap-3">
        <div
          className={`p-2 rounded-lg shrink-0 ${
            destructive
              ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
              : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
          }`}
        >
          {destructive ? <Trash2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
        </div>
        <div className="min-w-0">
          <h3 id="gb-confirm-modal-title" className="text-sm font-semibold text-[var(--text-ink)]">
            {title}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] mt-1 leading-relaxed">{description}</p>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void onConfirm()}
          className={`px-4 py-2 rounded-lg text-xs font-medium text-white disabled:opacity-50 ${
            destructive
              ? 'bg-[var(--semantic-danger)] hover:opacity-90'
              : 'bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)]'
          }`}
        >
          {busy ? t('common.saving') : confirmLabel}
        </button>
      </div>
    </AnimatedModal>
  );
};

// ==========================================
// 4. SIAK CSV EXPORT MODAL WITH LIVE PREVIEW
// ==========================================
export interface GradebookExportRequest {
  format: GradebookExportFormat;
  preset: GradebookExportPreset;
  section: SectionSelection;
  delimiter: ',' | ';';
  templatePrefill: boolean;
  includeOverrides: boolean;
}

interface ExportCsvModalProps {
  open: boolean;
  ledger: CourseGradebookLedger;
  /** Label of the class being exported, or null when the course has no classes. */
  classLabel?: string | null;
  /** Class being exported: 'all', 'unassigned' or a class id. */
  section?: SectionSelection;
  /** Optional class section list so lecturers can switch scope directly in the export dialog. */
  sections?: readonly ClassSection[];
  /** Optional active lecturer final-grade overrides for Summary & SIAKAD presets. */
  overridesByStudentId?: ReadonlyMap<string, FinalGradeOverrideRecord>;
  /** Initial preset when opening directly (e.g. 'template'). */
  initialPreset?: GradebookExportPreset;
  exporting: boolean;
  onClose: () => void;
  /** Legacy CSV callback retained for backward compatibility. */
  onDownload?: (options: { scope: GradebookCsvScope; delimiter: ',' | ';' }) => Promise<void>;
  /** Full multi-format export callback. */
  onExport?: (request: GradebookExportRequest) => Promise<void>;
}

const EXPORT_PRESETS: readonly GradebookExportPreset[] = [
  'summary',
  'detailed',
  'siakad',
  'template',
];

export const GradebookExportModal: React.FC<ExportCsvModalProps> = ({
  open,
  ledger,
  classLabel = null,
  section = 'all',
  sections = [],
  overridesByStudentId,
  initialPreset = 'summary',
  exporting,
  onClose,
  onDownload,
  onExport,
}) => {
  const t = useT();
  const { locale } = useI18n();
  const [format, setFormat] = useState<GradebookExportFormat>('xlsx');
  const [preset, setPreset] = useState<GradebookExportPreset>(initialPreset);
  const [selectedSection, setSelectedSection] = useState<SectionSelection>(section);
  const [delimiter, setDelimiter] = useState<',' | ';'>(',');
  const [templatePrefill, setTemplatePrefill] = useState<boolean>(false);
  const [includeOverrides, setIncludeOverrides] = useState<boolean>(true);
  const [internalBusy, setInternalBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setSelectedSection(section);
    setPreset(initialPreset);
  }, [open, section, initialPreset]);

  const exportLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const hasOverrides = Boolean(overridesByStudentId && overridesByStudentId.size > 0);
  const hasUnassigned = useMemo(
    () => ledger.rows.some((r) => !r.student.sectionId),
    [ledger.rows]
  );

  const exportModel = useMemo(
    () =>
      buildGradebookExportModel(ledger, {
        preset,
        section: selectedSection,
        overridesByStudentId,
        includeOverrides,
        templatePrefill,
        locale: exportLocale,
      }),
    [ledger, preset, selectedSection, overridesByStudentId, includeOverrides, templatePrefill, exportLocale]
  );

  const previewRows = useMemo(() => exportModel.rows.slice(0, 6), [exportModel.rows]);

  const resolvedSectionLabel = useMemo(() => {
    if (selectedSection === 'all') return null;
    if (selectedSection === 'unassigned') return t('penilaian.classUnassigned');
    return sections.find((s) => s.id === selectedSection)?.name ?? classLabel;
  }, [selectedSection, sections, classLabel, t]);

  const handleConfirmExport = async () => {
    const req: GradebookExportRequest = {
      format,
      preset,
      section: selectedSection,
      delimiter,
      templatePrefill,
      includeOverrides,
    };

    if (onExport) {
      await onExport(req);
      return;
    }

    if (
      onDownload &&
      format === 'csv' &&
      (preset === 'summary' || preset === 'detailed') &&
      selectedSection === section
    ) {
      await onDownload({ scope: preset, delimiter });
      return;
    }

    setInternalBusy(true);
    try {
      const filename = buildExportFilename(
        ledger.courseCode,
        preset,
        format,
        resolvedSectionLabel
      );
      await downloadGradebookExport(exportModel, {
        format,
        delimiter,
        includeBom: true,
        filename,
      });
      onClose();
    } finally {
      setInternalBusy(false);
    }
  };

  const busy = exporting || internalBusy;

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={busy ? undefined : onClose}
      ariaLabelledBy="gb-export-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-3xl w-full p-5 space-y-4 max-h-[90vh] overflow-y-auto"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div>
            <h3 id="gb-export-modal-title" className="text-sm font-semibold text-[var(--text-ink)]">
              {t('gradebook.export.titleV2')}
            </h3>
            <p className="text-[11px] text-[var(--text-ink-3)]">
              {ledger.courseCode} - {ledger.courseTitle}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Format Toggle + Class Scope Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[var(--text-ink-2)]">
            {t('gradebook.export.formatLabel')}
          </span>
          <div
            role="radiogroup"
            aria-label={t('gradebook.export.formatLabel')}
            className="inline-flex items-center p-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
          >
            {(['xlsx', 'csv'] as GradebookExportFormat[]).map((fmt) => {
              const active = format === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setFormat(fmt)}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--brand-text)] shadow-xs'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {fmt === 'xlsx'
                    ? t('gradebook.export.formatXlsx')
                    : t('gradebook.export.formatCsv')}
                </button>
              );
            })}
          </div>
        </div>

        {sections.length > 0 ? (
          <div className="flex items-center gap-2">
            <label
              htmlFor="gb-export-class-scope"
              className="text-xs font-medium text-[var(--text-ink-2)]"
            >
              {t('gradebook.export.classScopeLabel')}
            </label>
            <Select
              id="gb-export-class-scope"
              value={selectedSection}
              onChange={(e) => setSelectedSection(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
            >
              <option value="all">{t('penilaian.classAll')}</option>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.name}
                </option>
              ))}
              {hasUnassigned && (
                <option value="unassigned">{t('penilaian.classUnassigned')}</option>
              )}
            </Select>
          </div>
        ) : classLabel ? (
          <p className="text-xs text-[var(--text-ink-2)]">
            {t(selectedSection === 'all' ? 'gradebook.export.classAll' : 'gradebook.export.classOne', {
              label: classLabel,
            })}
          </p>
        ) : null}
      </div>

      {/* 4 Preset Cards (2x2) */}
      <div>
        <span className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
          {t('gradebook.export.presetLabel')}
        </span>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {EXPORT_PRESETS.map((opt) => {
            const active = preset === opt;
            return (
              <label
                key={opt}
                className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs transition-colors ${
                  active
                    ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <input
                  type="radio"
                  name="gb-export-preset"
                  checked={active}
                  onChange={() => setPreset(opt)}
                  className="mt-0.5 accent-[var(--brand-action)]"
                />
                <span className="min-w-0">
                  <strong className="font-semibold text-[var(--text-ink)] block">
                    {t(`gradebook.export.preset.${opt}`)}
                  </strong>
                  <span className="text-[11px] text-[var(--text-ink-3)] leading-snug block mt-0.5">
                    {t(`gradebook.export.presetDesc.${opt}`)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Contextual Options Row */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-2.5 text-xs">
        {format === 'csv' && (
          <div className="flex items-center gap-3">
            <span className="font-medium text-[var(--text-ink-2)]">
              {t('gradebook.export.delimiterLabel')}:
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-ink)]">
              <input
                type="radio"
                name="gb-csv-delim"
                checked={delimiter === ','}
                onChange={() => setDelimiter(',')}
                className="accent-[var(--brand-action)]"
              />
              {t('gradebook.export.comma')}
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-ink)]">
              <input
                type="radio"
                name="gb-csv-delim"
                checked={delimiter === ';'}
                onChange={() => setDelimiter(';')}
                className="accent-[var(--brand-action)]"
              />
              {t('gradebook.export.semicolon')}
            </label>
          </div>
        )}

        {preset === 'template' && (
          <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-ink)]">
            <input
              type="checkbox"
              checked={templatePrefill}
              onChange={(e) => setTemplatePrefill(e.target.checked)}
              className="rounded accent-[var(--brand-action)]"
            />
            <span>{t('gradebook.export.templatePrefillLabel')}</span>
          </label>
        )}

        {(preset === 'summary' || preset === 'siakad') && hasOverrides && (
          <label className="inline-flex items-center gap-2 cursor-pointer text-[var(--text-ink)]">
            <input
              type="checkbox"
              checked={includeOverrides}
              onChange={(e) => setIncludeOverrides(e.target.checked)}
              className="rounded accent-[var(--brand-action)]"
            />
            <span>{t('gradebook.export.includeOverridesLabel')}</span>
          </label>
        )}

        {format === 'xlsx' && preset === 'template' && (
          <span className="text-[11px] text-[var(--text-ink-3)]">
            {t('gradebook.export.guideSheetNote')}
          </span>
        )}

        {format === 'xlsx' && preset !== 'template' && !(hasOverrides && (preset === 'summary' || preset === 'siakad')) && (
          <span className="text-[11px] text-[var(--text-ink-3)]">
            {t('gradebook.export.xlsxNote')}
          </span>
        )}
      </div>

      {/* Live Tabular Preview */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)]">
          <span className="font-medium text-[var(--text-ink-2)]">
            {t('gradebook.export.previewHeadingV2')}
          </span>
          <span className="font-mono tabular-nums">
            {t('gradebook.export.previewMeta', {
              rows: exportModel.rows.length,
              cols: exportModel.headers.length,
            })}
          </span>
        </div>

        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-x-auto">
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)]">
                {exportModel.headers.map((header, idx) => (
                  <th
                    key={idx}
                    className="px-2.5 py-2 text-left font-semibold text-[var(--text-ink-2)] whitespace-nowrap"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {previewRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={exportModel.headers.length}
                    className="px-3 py-6 text-center text-[var(--text-ink-3)]"
                  >
                    {t('penilaian.state.noStudentsTitle')}
                  </td>
                </tr>
              ) : (
                previewRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[var(--bg-surface-2)]/40">
                    {row.map((cell, cIdx) => {
                      const displayVal =
                        cell.value === null || cell.value === ''
                          ? '-'
                          : cell.kind === 'number' && typeof cell.value === 'number'
                            ? cell.format === '0.00'
                              ? cell.value.toFixed(2)
                              : cell.format === '0.0'
                                ? cell.value.toFixed(1)
                                : String(cell.value)
                            : String(cell.value);
                      return (
                        <td
                          key={cIdx}
                          className={`px-2.5 py-1.5 whitespace-nowrap ${
                            cell.kind === 'number'
                              ? 'font-mono tabular-nums text-right text-[var(--text-ink)]'
                              : cell.align === 'center'
                                ? 'text-center font-medium text-[var(--text-ink)]'
                                : 'text-[var(--text-ink-2)]'
                          }`}
                        >
                          {displayVal}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
        <p className="text-[11px] text-[var(--text-ink-3)]">
          {format === 'csv'
            ? t('gradebook.export.utf8Note')
            : t('gradebook.export.formulaSafetyNote')}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy || exportModel.rows.length === 0}
            onClick={() => void handleConfirmExport()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {busy
              ? t('gradebook.export.downloadingV2')
              : format === 'xlsx'
                ? t('gradebook.export.downloadXlsxBtn')
                : t('gradebook.export.downloadBtn')}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
};

export type PendingBulkConfirmation = {
  column: ResolvedGradebookColumn;
  action: GradebookBulkAction;
  affectedCount: number;
};
