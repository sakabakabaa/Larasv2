import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Edit3,
  Info,
  PenLine,
  Plus,
  Radio,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Assignment,
  Course,
  GradebookColumnKind,
} from '../../types/lms';
import type {
  CourseGradebookLedger,
  ResolvedGradebookColumn,
} from '../../shared/gradebook';
import {
  computeActiveWeightSummary,
  STANDARD_GRADEBOOK_PRESET,
} from '../../shared/penilaianWorkspace';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { Select } from '../ui/controls';

// ==========================================
// ADD COMPONENT MODAL (Manual vs From Assignment)
// ==========================================
export interface AddComponentModalProps {
  open: boolean;
  course: Course;
  existingColumns: readonly ResolvedGradebookColumn[];
  courseAssignments: readonly Assignment[];
  saving: boolean;
  onClose: () => void;
  onCreateManual: (input: {
    title: string;
    kind: GradebookColumnKind;
    maxPoints: number;
    weight: number | null;
  }) => Promise<void>;
  onLinkAssignment: (input: {
    assignment: Assignment;
    weight: number | null;
  }) => Promise<void>;
}

const MANUAL_KINDS: GradebookColumnKind[] = [
  'manual',
  'exam',
  'quiz',
  'assignment',
  'attendance',
  'participation',
  'bonus',
];

export const AddComponentModal: React.FC<AddComponentModalProps> = ({
  open,
  existingColumns,
  courseAssignments,
  saving,
  onClose,
  onCreateManual,
  onLinkAssignment,
}) => {
  const t = useT();
  const [mode, setMode] = useState<'manual' | 'assignment'>('manual');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<GradebookColumnKind>('manual');
  const [maxPoints, setMaxPoints] = useState('100');
  const [weight, setWeight] = useState('');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const unlinkedAssignments = useMemo(() => {
    const linkedIds = new Set(
      existingColumns
        .filter((c) => c.sourceType === 'assignment' && c.sourceId)
        .map((c) => c.sourceId!)
    );
    return courseAssignments.filter((a) => !linkedIds.has(a.id));
  }, [existingColumns, courseAssignments]);

  const resetForm = () => {
    setTitle('');
    setKind('manual');
    setMaxPoints('100');
    setWeight('');
    setSelectedAssignmentId(unlinkedAssignments[0]?.id ?? '');
    setErrorMsg(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    let parsedWeight: number | null = null;
    if (weight.trim() !== '') {
      const w = Number(weight.replace(',', '.'));
      if (!Number.isFinite(w) || w < 0 || w > 100) {
        setErrorMsg(t('gradebook.modal.weightInvalid'));
        return;
      }
      parsedWeight = Math.round(w * 100) / 100;
    }

    if (mode === 'manual') {
      const trimmed = title.trim();
      if (!trimmed) {
        setErrorMsg(t('gradebook.modal.titleRequired'));
        return;
      }
      const parsedMax = Number(maxPoints.replace(',', '.'));
      if (!Number.isFinite(parsedMax) || parsedMax <= 0 || parsedMax > 10000) {
        setErrorMsg(t('gradebook.modal.maxPointsInvalid'));
        return;
      }
      await onCreateManual({
        title: trimmed,
        kind,
        maxPoints: parsedMax,
        weight: parsedWeight,
      });
      resetForm();
      return;
    }

    const picked =
      unlinkedAssignments.find((a) => a.id === selectedAssignmentId) ??
      unlinkedAssignments[0];
    if (!picked) return;
    await onLinkAssignment({ assignment: picked, weight: parsedWeight });
    resetForm();
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={handleClose}
      ariaLabelledBy="penilaian-add-component-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full p-5 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <h3 id="penilaian-add-component-title" className="text-sm font-bold text-[var(--text-ink)]">
          {t('penilaian.addModal.title')}
        </h3>
        <button
          type="button"
          onClick={handleClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Mode tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
        <button
          type="button"
          onClick={() => {
            setMode('manual');
            setErrorMsg(null);
          }}
          className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
            mode === 'manual'
              ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
              : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {t('penilaian.addModal.tabManual')}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('assignment');
            setErrorMsg(null);
            if (!selectedAssignmentId && unlinkedAssignments[0]) {
              setSelectedAssignmentId(unlinkedAssignments[0].id);
            }
          }}
          className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
            mode === 'assignment'
              ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
              : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {t('penilaian.addModal.tabAssignment')}
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 px-3 py-2 text-xs text-[var(--semantic-danger)]"
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
        {mode === 'manual' ? (
          <>
            <div>
              <label
                htmlFor="penilaian-add-title"
                className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
              >
                {t('penilaian.addModal.titleLabel')}
              </label>
              <input
                id="penilaian-add-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('penilaian.addModal.titlePlaceholder')}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="penilaian-add-kind"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('penilaian.addModal.kindLabel')}
                </label>
                <Select
                  id="penilaian-add-kind"
                  value={kind}
                  onChange={(e) => setKind(e.target.value as GradebookColumnKind)}
                  className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                >
                  {MANUAL_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`gradebook.kind.${k}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label
                  htmlFor="penilaian-add-max"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('penilaian.addModal.maxPointsLabel')}
                </label>
                <input
                  id="penilaian-add-max"
                  type="number"
                  min={1}
                  max={10000}
                  value={maxPoints}
                  onChange={(e) => setMaxPoints(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>
              <div>
                <label
                  htmlFor="penilaian-add-weight"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('penilaian.addModal.weightLabel')}
                </label>
                <input
                  id="penilaian-add-weight"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>
            </div>
          </>
        ) : unlinkedAssignments.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 text-center space-y-1.5">
            <p className="text-sm font-medium text-[var(--text-ink)]">
              {t('penilaian.addModal.noUnlinkedAssignments')}
            </p>
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('penilaian.addModal.noUnlinkedHelp')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="penilaian-link-assignment"
                className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
              >
                {t('penilaian.addModal.selectAssignment')}
              </label>
              <Select
                id="penilaian-link-assignment"
                value={selectedAssignmentId || unlinkedAssignments[0]?.id || ''}
                onChange={(e) => setSelectedAssignmentId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              >
                {unlinkedAssignments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({t('penilaian.grid.maxShort', { max: a.points })})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label
                htmlFor="penilaian-link-weight"
                className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
              >
                {t('penilaian.addModal.weightLabel')}
              </label>
              <input
                id="penilaian-link-weight"
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="20"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={saving}
            onClick={handleClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={saving || (mode === 'assignment' && unlinkedAssignments.length === 0)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            {mode === 'manual'
              ? t('penilaian.addModal.submitManual')
              : t('penilaian.addModal.submitAssignment')}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};

// ==========================================
// KOMPONEN TAB
// ==========================================
export interface PenilaianKomponenTabProps {
  course: Course;
  ledger: CourseGradebookLedger;
  applyingPreset: boolean;
  syncingRps: boolean;
  onOpenAddModal: () => void;
  onApplyStandardPreset: () => Promise<void>;
  onSyncRps: () => Promise<void>;
  onEditColumn: (col: ResolvedGradebookColumn) => void;
  onRequestDeleteColumn: (col: ResolvedGradebookColumn) => void;
}

export const PenilaianKomponenTab: React.FC<PenilaianKomponenTabProps> = ({
  ledger,
  applyingPreset,
  syncingRps,
  onOpenAddModal,
  onApplyStandardPreset,
  onSyncRps,
  onEditColumn,
  onRequestDeleteColumn,
}) => {
  const t = useT();
  const weightSummary = useMemo(() => computeActiveWeightSummary(ledger), [ledger]);
  const hasComponents = ledger.columns.length > 0;
  const totalStudents = ledger.rows.length;

  const sourceBadge = (col: ResolvedGradebookColumn) => {
    if (col.sourceType === 'assignment') {
      return {
        icon: BookOpen,
        label: t('penilaian.grid.sourceAssignment'),
        cls: 'bg-[var(--brand-tint)] text-[var(--brand-text)]',
      };
    }
    if (col.sourceType === 'live_session') {
      return {
        icon: Radio,
        label: t('penilaian.grid.sourceLive'),
        cls: 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]',
      };
    }
    if (col.sourceType === 'attendance') {
      return {
        icon: UserCheck,
        label: t('penilaian.grid.sourceAttendance'),
        cls: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]',
      };
    }
    return {
      icon: PenLine,
      label: t('penilaian.grid.sourceManual'),
      cls: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]',
    };
  };

  return (
    <div className="space-y-5">
      {/* Top weight summary + quick actions */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {weightSummary.isBalanced ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />
            )}
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('penilaian.komponen.totalWeight', { total: weightSummary.totalWeightPct })}
            </h2>
          </div>
          <p className="text-xs text-[var(--text-ink-3)]">
            {t('penilaian.komponen.weightExplainer')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncingRps}
            onClick={() => void onSyncRps()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingRps ? 'animate-spin' : ''}`} />
            {syncingRps ? t('penilaian.action.syncingRps') : t('penilaian.action.syncRps')}
          </button>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('penilaian.action.addGrade')}
          </button>
        </div>
      </div>

      {/* Formula + Standard Preset panels */}
      <div className="grid lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
            <Calculator className="w-4 h-4 text-[var(--brand-text)]" />
            {t('penilaian.komponen.formulaTitle')}
          </div>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {weightSummary.hasAnyWeights
              ? t('penilaian.komponen.formulaWeighted', {
                  total: weightSummary.totalWeightPct,
                })
              : t('penilaian.komponen.formulaPoints')}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] flex items-start gap-1.5 pt-1">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{t('penilaian.komponen.cpmkHint')}</span>
          </p>
        </section>

        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
              <Sparkles className="w-4 h-4 text-[var(--brand-text)]" />
              <span>{t('penilaian.komponen.presetBtn')}</span>
            </div>
            <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
              {t('penilaian.komponen.presetDesc')}
            </p>
          </div>
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={hasComponents || applyingPreset}
              onClick={() => void onApplyStandardPreset()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t('penilaian.komponen.presetBtn')}
            </button>
            {hasComponents && (
              <p className="text-[11px] text-[var(--text-ink-3)]">
                {t('penilaian.komponen.presetDisabledReason')}
              </p>
            )}
          </div>
        </section>
      </div>

      {/* Component Cards or Empty State */}
      {!hasComponents ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center space-y-3">
          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
            {t('penilaian.komponen.emptyTitle')}
          </h3>
          <p className="text-xs text-[var(--text-ink-3)] max-w-md mx-auto">
            {t('penilaian.komponen.emptyBody')}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              disabled={applyingPreset}
              onClick={() => void onApplyStandardPreset()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {t('penilaian.komponen.presetBtn')}
            </button>
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('penilaian.action.addGrade')}
            </button>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-2 text-[11px] text-[var(--text-ink-3)]">
            {STANDARD_GRADEBOOK_PRESET.map((item) => (
              <span
                key={item.title}
                className="px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-mono tabular-nums"
              >
                {item.title}: {item.weight}%
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {ledger.columns.map((col) => {
            const badge = sourceBadge(col);
            const SourceIcon = badge.icon;
            let graded = 0;
            for (const row of ledger.rows) {
              const cell = row.cellsByColumnId[col.id];
              if (cell && (cell.score !== null || cell.status === 'excused')) {
                graded += 1;
              }
            }
            const pct = totalStudents > 0 ? Math.round((graded / totalStudents) * 100) : 0;

            return (
              <article
                key={col.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col justify-between gap-3 hover:border-[var(--border-strong)] transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate" title={col.title}>
                        {col.title}
                      </h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${badge.cls}`}
                        >
                          <SourceIcon className="w-3 h-3" />
                          {badge.label}
                        </span>
                        {col.componentCode && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-surface-2)] text-[10.5px] font-mono text-[var(--text-ink-3)]">
                            {col.componentCode}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <span className="text-sm font-bold text-[var(--text-ink)]">
                        {col.weight !== null && col.weight !== undefined ? `${col.weight}%` : '-'}
                      </span>
                      <span className="block text-[11px] text-[var(--text-ink-3)]">
                        {t('penilaian.grid.maxShort', { max: col.maxPoints })}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)]">
                      <span>
                        {t('penilaian.komponen.gradedCount', {
                          graded,
                          total: totalStudents,
                        })}
                      </span>
                      <span className="font-mono tabular-nums">{pct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--brand-action)] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => onEditColumn(col)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {t('common.edit')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteColumn(col)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('penilaian.colMenu.delete')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
