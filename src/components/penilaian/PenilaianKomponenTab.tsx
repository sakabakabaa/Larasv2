import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Minus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Assignment,
  Course,
  GradebookColumnSourceType,
} from '../../types/lms';
import type {
  CourseGradebookLedger,
  ResolvedGradebookColumn,
} from '../../shared/gradebook';
import {
  BONUS_COLOR,
  buildKomponenModel,
  computeContributionPoints,
  formatContributionTag,
  formatIndonesianDecimal,
  formatWeightNumber,
  getLinkableAssignments,
  resolveComponentModalMode,
  roundWeight,
  validateMainWeightChange,
  type KomponenBonusItem,
  type KomponenMainItem,
  type KomponenSourceBadge,
} from '../../shared/penilaianComponents';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { Select } from '../ui/controls';
import { WeightDonutCard } from './WeightDonutCard';

// ==========================================
// 1. ADD / EDIT COMPONENT MODAL
// ==========================================
export type ComponentModalSource = 'manual' | 'assignment' | 'attendance';

export interface ComponentModalSavePayload {
  mode: 'create' | 'edit';
  category: 'main' | 'bonus';
  title: string;
  source: ComponentModalSource;
  assignment?: Assignment;
  maxPoints: number;
  weight: number;
  bonusMax: number;
  /** Optional target main item key whose weight should be reduced automatically to fit 100% cap. */
  reduceOtherKey?: string;
  reduceOtherBy?: number;
  /** When editing an existing main group or standalone column. */
  editingMainItem?: KomponenMainItem | null;
  editingBonusItem?: KomponenBonusItem | null;
  editingColumn?: ResolvedGradebookColumn | null;
}

export interface AddComponentModalProps {
  open: boolean;
  course: Course;
  existingColumns: readonly ResolvedGradebookColumn[];
  mainItems: readonly KomponenMainItem[];
  totalMainWeightPct: number;
  courseAssignments: readonly Assignment[];
  saving: boolean;
  editingMainItem?: KomponenMainItem | null;
  editingBonusItem?: KomponenBonusItem | null;
  editingColumn?: ResolvedGradebookColumn | null;
  onClose: () => void;
  onSave: (payload: ComponentModalSavePayload) => Promise<void>;
}

export const AddComponentModal: React.FC<AddComponentModalProps> = ({
  open,
  existingColumns,
  mainItems,
  totalMainWeightPct,
  courseAssignments,
  saving,
  editingMainItem = null,
  editingBonusItem = null,
  editingColumn = null,
  onClose,
  onSave,
}) => {
  const t = useT();
  const {
    isEditing,
    isEditingGroup,
    isEditingSubItem,
    canSwitchCategory,
  } = resolveComponentModalMode({
    editingMainItem,
    editingBonusItem,
    editingColumn,
  });

  const parentMainItem = useMemo(() => {
    if (!editingColumn) return null;
    return mainItems.find((m) => m.columns.some((c) => c.id === editingColumn.id)) ?? null;
  }, [editingColumn, mainItems]);

  const [category, setCategory] = useState<'main' | 'bonus'>('main');
  const [source, setSource] = useState<ComponentModalSource>('manual');
  const [title, setTitle] = useState('');
  const [maxPoints, setMaxPoints] = useState('100');
  const [weight, setWeight] = useState('');
  const [bonusMax, setBonusMax] = useState('5');
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');
  const [reduceOtherKey, setReduceOtherKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const linkableAssignments = useMemo(
    () => getLinkableAssignments(courseAssignments, existingColumns, mainItems),
    [courseAssignments, existingColumns, mainItems]
  );

  const groupedAssignmentParentByAsgId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of mainItems) {
      if (!item.isGroup) continue;
      for (const col of item.columns) {
        if (col.sourceType === 'assignment' && col.sourceId) {
          map.set(col.sourceId, item.title);
        }
      }
    }
    return map;
  }, [mainItems]);

  const hasAttendanceColumn = useMemo(
    () => existingColumns.some((c) => c.sourceType === 'attendance'),
    [existingColumns]
  );

  // Sync form state when modal opens
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setReduceOtherKey(null);

    if (editingMainItem) {
      setCategory('main');
      setSource(
        editingMainItem.source === 'attendance'
          ? 'attendance'
          : editingMainItem.source === 'assignment'
          ? 'assignment'
          : 'manual'
      );
      setTitle(editingMainItem.title);
      setMaxPoints(String(editingMainItem.maxPoints || 100));
      setWeight(String(editingMainItem.weight));
      setBonusMax('5');
      return;
    }

    if (editingBonusItem) {
      setCategory('bonus');
      setSource('manual');
      setTitle(editingBonusItem.title);
      setMaxPoints(String(editingBonusItem.maxBonus));
      setWeight('0');
      setBonusMax(String(editingBonusItem.maxBonus));
      return;
    }

    if (editingColumn) {
      const isBonus = editingColumn.kind === 'bonus';
      setCategory(isBonus ? 'bonus' : 'main');
      setSource(
        editingColumn.sourceType === 'attendance'
          ? 'attendance'
          : editingColumn.sourceType === 'assignment'
          ? 'assignment'
          : 'manual'
      );
      setTitle(editingColumn.title);
      setMaxPoints(String(editingColumn.maxPoints || 100));
      setWeight(String(editingColumn.weight ?? 0));
      setBonusMax(String(editingColumn.bonusMax > 0 ? editingColumn.bonusMax : editingColumn.maxPoints || 5));
      return;
    }

    // Fresh create defaults
    const remaining = Math.max(0, roundWeight(100 - totalMainWeightPct));
    setCategory('main');
    setSource('manual');
    setTitle('');
    setMaxPoints('100');
    setWeight(remaining > 0 ? String(Math.min(10, remaining)) : '5');
    setBonusMax('5');
    setSelectedAssignmentId(linkableAssignments[0]?.id ?? '');
  }, [open, editingMainItem, editingBonusItem, editingColumn, totalMainWeightPct, linkableAssignments]);

  // Weight budget excluding the item currently being edited
  const currentEditingWeight = useMemo(() => {
    if (editingMainItem) return editingMainItem.weight;
    if (editingColumn && editingColumn.kind !== 'bonus') {
      const parent = mainItems.find((m) => m.columns.some((c) => c.id === editingColumn.id));
      return parent ? parent.weight : editingColumn.weight ?? 0;
    }
    return 0;
  }, [editingMainItem, editingColumn, mainItems]);

  const otherMainWeight = useMemo(
    () => Math.max(0, roundWeight(totalMainWeightPct - currentEditingWeight)),
    [totalMainWeightPct, currentEditingWeight]
  );

  const parsedWeight = useMemo(() => {
    const num = Number(weight.replace(',', '.'));
    return Number.isFinite(num) && num >= 0 ? roundWeight(num) : 0;
  }, [weight]);

  const parsedMaxPoints = useMemo(() => {
    if (source === 'assignment' && !isEditing) {
      const picked =
        linkableAssignments.find((a) => a.id === selectedAssignmentId) ?? linkableAssignments[0];
      return picked?.points ?? 100;
    }
    const num = Number(maxPoints.replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 100;
  }, [source, isEditing, linkableAssignments, selectedAssignmentId, maxPoints]);

  const parsedBonusMax = useMemo(() => {
    const num = Number(bonusMax.replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
  }, [bonusMax]);

  const weightCheck = useMemo(
    () => validateMainWeightChange(otherMainWeight, parsedWeight),
    [otherMainWeight, parsedWeight]
  );

  // Donor main item that can absorb excess weight in one click
  const suggestedDonor = useMemo(() => {
    if (weightCheck.ok) return null;
    const editingKey = editingMainItem?.key ?? null;
    const candidates = mainItems
      .filter((item) => item.key !== editingKey && item.weight >= weightCheck.exceededBy)
      .sort((a, b) => b.weight - a.weight);
    return candidates[0] ?? null;
  }, [weightCheck, mainItems, editingMainItem]);

  const effectiveWeightFits =
    isEditingSubItem ||
    category === 'bonus' ||
    weightCheck.ok ||
    Boolean(
      reduceOtherKey &&
        mainItems.some((m) => m.key === reduceOtherKey && m.weight >= weightCheck.exceededBy)
    );

  // Live single-line math preview
  const liveMathPreview = useMemo(() => {
    if (isEditingSubItem) {
      return parentMainItem
        ? t('penilaian.addModal.subItemWeightNote', {
            parent: parentMainItem.title,
            weight: formatWeightNumber(parentMainItem.weight),
          })
        : t('penilaian.addModal.subItemWeightNoteGeneric');
    }
    if (category === 'bonus') {
      const cap = parsedBonusMax > 0 ? parsedBonusMax : 5;
      return t('penilaian.addModal.livePreviewBonus', { max: formatWeightNumber(cap) });
    }
    const maxVal = parsedMaxPoints > 0 ? parsedMaxPoints : 100;
    const halfVal = Math.round((maxVal / 2) * 10) / 10;
    const fullPts = computeContributionPoints(maxVal, maxVal, parsedWeight);
    const halfPts = computeContributionPoints(halfVal, maxVal, parsedWeight);
    return t('penilaian.addModal.livePreviewMain', {
      max: formatWeightNumber(maxVal),
      full: formatIndonesianDecimal(fullPts, 1),
      half: formatWeightNumber(halfVal),
      halfPts: formatIndonesianDecimal(halfPts, 1),
    });
  }, [isEditingSubItem, parentMainItem, category, parsedBonusMax, parsedMaxPoints, parsedWeight, t]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    let resolvedTitle = title.trim();
    let pickedAssignment: Assignment | undefined;

    if (!isEditing && source === 'assignment') {
      pickedAssignment =
        linkableAssignments.find((a) => a.id === selectedAssignmentId) ?? linkableAssignments[0];
      if (!pickedAssignment) {
        setErrorMsg(t('penilaian.addModal.noUnlinkedAssignments'));
        return;
      }
      if (!resolvedTitle) resolvedTitle = pickedAssignment.title;
    } else if (!isEditing && source === 'attendance' && !resolvedTitle) {
      resolvedTitle = 'Kehadiran';
    }

    if (!resolvedTitle) {
      setErrorMsg(t('gradebook.modal.titleRequired'));
      return;
    }

    if (category === 'main') {
      if (parsedMaxPoints <= 0 || parsedMaxPoints > 10_000) {
        setErrorMsg(t('gradebook.modal.maxPointsInvalid'));
        return;
      }
      if (!effectiveWeightFits) {
        setErrorMsg(
          t('penilaian.addModal.capExceeded', {
            remaining: formatWeightNumber(weightCheck.maxAllowed),
          })
        );
        return;
      }
    } else if (parsedBonusMax <= 0 || parsedBonusMax > 1000) {
      setErrorMsg(t('gradebook.modal.maxPointsInvalid'));
      return;
    }

    await onSave({
      mode: isEditing ? 'edit' : 'create',
      category,
      title: resolvedTitle,
      source,
      assignment: pickedAssignment,
      maxPoints: category === 'bonus' ? parsedBonusMax : parsedMaxPoints,
      weight: isEditingSubItem
        ? editingColumn?.weight ?? 0
        : category === 'bonus'
        ? 0
        : parsedWeight,
      bonusMax: category === 'bonus' ? parsedBonusMax : 0,
      ...(reduceOtherKey && !weightCheck.ok && !isEditingSubItem
        ? { reduceOtherKey, reduceOtherBy: weightCheck.exceededBy }
        : {}),
      editingMainItem,
      editingBonusItem,
      editingColumn,
    });
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="penilaian-add-component-title"
      scrimClassName="bg-slate-950/40 backdrop-blur-[2px]"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full p-5 sm:p-6 space-y-4"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <h3 id="penilaian-add-component-title" className="text-base font-semibold text-[var(--text-ink)]">
          {isEditing ? t('penilaian.addModal.editTitle') : t('penilaian.addModal.title')}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Category Toggle: Komponen Utama vs Bonus */}
      {canSwitchCategory && (
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => {
              setCategory('main');
              setErrorMsg(null);
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              category === 'main'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {t('penilaian.addModal.typeMain')}
          </button>
          <button
            type="button"
            onClick={() => {
              setCategory('bonus');
              setSource('manual');
              setErrorMsg(null);
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              category === 'bonus'
                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {t('penilaian.addModal.typeBonus')}
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl bg-[#dc2626]/8 border border-[#dc2626]/30 px-3.5 py-2.5 text-xs font-medium text-[#dc2626]"
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {/* Source Pill Selector (Create mode for Main) */}
        {!isEditing && category === 'main' && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[var(--text-ink-2)]">
              {t('penilaian.addModal.sourceLabel')}
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'manual', label: t('penilaian.addModal.sourceManual'), disabled: false },
                  {
                    id: 'assignment',
                    label: t('penilaian.addModal.sourceAssignment'),
                    disabled: linkableAssignments.length === 0,
                  },
                  {
                    id: 'attendance',
                    label: t('penilaian.addModal.sourceAttendance'),
                    disabled: hasAttendanceColumn,
                  },
                ] as const
              ).map((opt) => {
                const active = source === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.disabled}
                    onClick={() => {
                      setSource(opt.id);
                      setErrorMsg(null);
                      if (opt.id === 'attendance' && !title.trim()) {
                        setTitle('Kehadiran');
                      } else if (opt.id === 'assignment') {
                        const first = linkableAssignments[0];
                        if (first) {
                          setSelectedAssignmentId(first.id);
                          setTitle(first.title);
                          setMaxPoints(String(first.points || 100));
                        }
                      }
                    }}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${
                      active
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--border-strong)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Assignment Picker when Source = Dari Tugas */}
        {!isEditing && source === 'assignment' && linkableAssignments.length > 0 && (
          <div>
            <label
              htmlFor="penilaian-link-assignment"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
            >
              {t('penilaian.addModal.selectAssignment')}
            </label>
            <Select
              id="penilaian-link-assignment"
              value={selectedAssignmentId || linkableAssignments[0]?.id || ''}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedAssignmentId(nextId);
                const found = linkableAssignments.find((a) => a.id === nextId);
                if (found) {
                  setTitle(found.title);
                  setMaxPoints(String(found.points || 100));
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            >
              {linkableAssignments.map((a) => {
                const groupTitle = groupedAssignmentParentByAsgId.get(a.id);
                const maxText = t('penilaian.komponen.maxShort', { max: a.points });
                return (
                  <option key={a.id} value={a.id}>
                    {groupTitle
                      ? `${a.title} (${t('penilaian.addModal.groupedAssignmentHint', { group: groupTitle })} · ${maxText})`
                      : `${a.title} (${maxText})`}
                  </option>
                );
              })}
            </Select>
          </div>
        )}

        {/* Name */}
        <div>
          <label
            htmlFor="penilaian-comp-name"
            className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
          >
            {t('penilaian.addModal.nameLabel')}
          </label>
          <input
            id="penilaian-comp-name"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('penilaian.addModal.namePlaceholder')}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)] focus:ring-2 focus:ring-[var(--brand-action)]/20"
          />
        </div>

        {/* Numeric Fields */}
        {category === 'main' ? (
          <div className="grid grid-cols-2 gap-3">
            {!isEditingGroup && (
              <div className={isEditingSubItem ? 'col-span-2' : ''}>
                <label
                  htmlFor="penilaian-comp-max"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('penilaian.addModal.maxScoreLabel')}
                </label>
                <input
                  id="penilaian-comp-max"
                  type="number"
                  min={1}
                  max={10000}
                  step="any"
                  value={maxPoints}
                  onChange={(e) => setMaxPoints(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)] focus:ring-2 focus:ring-[var(--brand-action)]/20"
                />
              </div>
            )}

            {!isEditingSubItem && (
              <div className={isEditingGroup ? 'col-span-2' : ''}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label
                    htmlFor="penilaian-comp-weight"
                    className="text-xs font-medium text-[var(--text-ink-2)]"
                  >
                    {t('penilaian.addModal.weightLabel')}
                  </label>
                  <span
                    className={`text-[11px] font-mono tabular-nums font-semibold ${
                      !weightCheck.ok && !reduceOtherKey
                        ? 'text-[#dc2626]'
                        : weightCheck.maxAllowed === 0
                        ? 'text-[#d97706]'
                        : 'text-[var(--text-ink-3)]'
                    }`}
                  >
                    {t('penilaian.addModal.remainingBadge', {
                      remaining: formatWeightNumber(weightCheck.maxAllowed),
                    })}
                  </span>
                </div>
                <input
                  id="penilaian-comp-weight"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={weight}
                  onChange={(e) => {
                    setWeight(e.target.value);
                    setReduceOtherKey(null);
                    setErrorMsg(null);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 ${
                    !weightCheck.ok && !reduceOtherKey
                      ? 'border-[#dc2626] bg-[#dc2626]/5 focus:ring-[#dc2626]/20'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] focus:border-[var(--brand-action)] focus:ring-[var(--brand-action)]/20'
                  }`}
                />
              </div>
            )}
          </div>
        ) : (
          <div>
            <label
              htmlFor="penilaian-comp-bonus-max"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
            >
              {t('penilaian.addModal.bonusMaxLabel')}
            </label>
            <input
              id="penilaian-comp-bonus-max"
              type="number"
              min={1}
              max={1000}
              step="0.5"
              value={bonusMax}
              onChange={(e) => setBonusMax(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)] focus:ring-2 focus:ring-[var(--brand-action)]/20"
            />
          </div>
        )}

        {/* Hard 100% Cap Helper Actions when exceeding remaining budget */}
        {category === 'main' && !isEditingSubItem && !weightCheck.ok && (
          <div className="rounded-xl border border-[#dc2626]/30 bg-[#dc2626]/6 px-3.5 py-2.5 space-y-2">
            <p className="text-xs font-medium text-[#dc2626]">
              {t('penilaian.addModal.capExceeded', {
                remaining: formatWeightNumber(weightCheck.maxAllowed),
              })}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {weightCheck.maxAllowed > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setWeight(String(weightCheck.maxAllowed));
                    setReduceOtherKey(null);
                    setErrorMsg(null);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-ink)] hover:border-[var(--border-strong)]"
                >
                  {t('penilaian.addModal.useRemainingBtn', {
                    remaining: formatWeightNumber(weightCheck.maxAllowed),
                  })}
                </button>
              )}
              {suggestedDonor && (
                <button
                  type="button"
                  onClick={() => {
                    setReduceOtherKey((prev) =>
                      prev === suggestedDonor.key ? null : suggestedDonor.key
                    );
                    setErrorMsg(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                    reduceOtherKey === suggestedDonor.key
                      ? 'border-[#16a34a] bg-[#16a34a]/10 text-[#16a34a]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {t('penilaian.addModal.adjustOtherBtn', {
                    name: suggestedDonor.title,
                    weight: formatWeightNumber(
                      roundWeight(suggestedDonor.weight - weightCheck.exceededBy)
                    ),
                  })}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Single-line Live Math Preview (or parent-weight inheritance note for sub-items) */}
        <div
          className={`rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-xs text-[var(--text-ink-2)] truncate ${
            isEditingSubItem ? '' : 'font-mono tabular-nums'
          }`}
        >
          {liveMathPreview}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={saving || !effectiveWeightFits}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {!isEditing && <Plus className="w-3.5 h-3.5" />}
            {isEditing
              ? t('penilaian.addModal.saveChanges')
              : t('penilaian.addModal.submitManual')}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};

// ==========================================
// 2. REDESIGNED KOMPONEN TAB (2-COLUMN LAYOUT)
// ==========================================
export interface PenilaianKomponenTabProps {
  course: Course;
  ledger: CourseGradebookLedger;
  applyingPreset: boolean;
  savingComponents: boolean;
  onOpenAddModal: () => void;
  onApplyStandardPreset: () => Promise<void>;
  onUpdateMainWeight: (item: KomponenMainItem, nextWeight: number) => Promise<void>;
  onUpdateBonusMax: (item: KomponenBonusItem, nextMax: number) => Promise<void>;
  onAutoFillRemaining: () => Promise<void>;
  onReorderMainItems: (fromKey: string, toKey: string) => Promise<void>;
  onReorderGroupSubItems: (
    groupKey: string,
    fromColId: string,
    toColId: string
  ) => Promise<void>;
  onEditMainItem: (item: KomponenMainItem) => void;
  onEditBonusItem: (item: KomponenBonusItem) => void;
  onEditColumn: (col: ResolvedGradebookColumn) => void;
  onRequestDeleteColumn: (col: ResolvedGradebookColumn) => void;
  onRequestDeleteMainItem?: (item: KomponenMainItem) => void;
}

export const PenilaianKomponenTab: React.FC<PenilaianKomponenTabProps> = ({
  course,
  ledger,
  applyingPreset,
  savingComponents,
  onOpenAddModal,
  onApplyStandardPreset,
  onUpdateMainWeight,
  onUpdateBonusMax,
  onAutoFillRemaining,
  onReorderMainItems,
  onReorderGroupSubItems,
  onEditMainItem,
  onEditBonusItem,
  onEditColumn,
  onRequestDeleteColumn,
  onRequestDeleteMainItem,
}) => {
  const t = useT();
  const model = useMemo(() => buildKomponenModel(course, ledger), [course, ledger]);

  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [weightDrafts, setWeightDrafts] = useState<Record<string, string>>({});
  const [bonusDrafts, setBonusDrafts] = useState<Record<string, string>>({});
  const [capHintByKey, setCapHintByKey] = useState<Record<string, string>>({});

  // Drag state for main items and sub-items
  const [draggingMainKey, setDraggingMainKey] = useState<string | null>(null);
  const [dragOverMainKey, setDragOverMainKey] = useState<string | null>(null);
  const [draggingSub, setDraggingSub] = useState<{ groupKey: string; colId: string } | null>(null);
  const [dragOverSubId, setDragOverSubId] = useState<string | null>(null);

  const sourceLabel = (src: KomponenSourceBadge): string => {
    if (src === 'attendance') return t('penilaian.addModal.sourceAttendance');
    if (src === 'assignment') return t('penilaian.grid.sourceAssignment');
    if (src === 'live_session') return t('penilaian.grid.sourceLive');
    return t('penilaian.addModal.sourceManual');
  };

  const flashCapHint = (key: string, remaining: number) => {
    setCapHintByKey((prev) => ({
      ...prev,
      [key]: t('penilaian.komponen.capHint', { remaining: formatWeightNumber(remaining) }),
    }));
    window.setTimeout(() => {
      setCapHintByKey((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 2400);
  };

  const commitMainWeight = async (item: KomponenMainItem, rawNext: number) => {
    const otherWeight = Math.max(0, roundWeight(model.totalMainWeightPct - item.weight));
    const check = validateMainWeightChange(otherWeight, rawNext);
    if (!check.ok) {
      flashCapHint(item.key, check.maxAllowed);
      setWeightDrafts((prev) => {
        const next = { ...prev };
        delete next[item.key];
        return next;
      });
      if (check.clampedWeight !== item.weight) {
        await onUpdateMainWeight(item, check.clampedWeight);
      }
      return;
    }
    setWeightDrafts((prev) => {
      const next = { ...prev };
      delete next[item.key];
      return next;
    });
    if (Math.abs(check.clampedWeight - item.weight) > 0.001) {
      await onUpdateMainWeight(item, check.clampedWeight);
    }
  };

  const commitBonusMax = async (item: KomponenBonusItem, rawNext: number) => {
    const safe = Number.isFinite(rawNext) ? Math.max(1, Math.min(1000, Math.round(rawNext * 10) / 10)) : item.maxBonus;
    setBonusDrafts((prev) => {
      const next = { ...prev };
      delete next[item.key];
      return next;
    });
    if (Math.abs(safe - item.maxBonus) > 0.001) {
      await onUpdateBonusMax(item, safe);
    }
  };

  const hasAnyComponents = model.mainItems.length > 0 || model.bonusItems.length > 0;

  if (!hasAnyComponents) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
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
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {t('penilaian.komponen.presetBtn')}
          </button>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('penilaian.action.addGrade')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[336px_minmax(0,1fr)] gap-5 items-start">
      {/* LEFT COLUMN: STICKY INTERACTIVE DONUT CARD */}
      <WeightDonutCard
        mainItems={model.mainItems}
        totalMainWeightPct={model.totalMainWeightPct}
        remainingWeightPct={model.remainingWeightPct}
        isBalanced={model.isBalanced}
        totalBonusMax={model.totalBonusMax}
        hoveredKey={hoveredKey}
        onHoverChange={setHoveredKey}
      />

      {/* RIGHT COLUMN: DRAGGABLE MAIN COMPONENTS + BONUS */}
      <div className="space-y-5 min-w-0">
        {/* Main Components Section Header */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('penilaian.komponen.mainSectionTitle')}
            </h2>
            <div className="flex items-center gap-3">
              {model.remainingWeightPct > 0.05 && model.mainItems.length > 0 && (
                <button
                  type="button"
                  disabled={savingComponents}
                  onClick={() => void onAutoFillRemaining()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)] transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('penilaian.komponen.autoFillRemaining')}
                </button>
              )}
              <span className="text-[11px] text-[var(--text-ink-3)] hidden sm:inline">
                {t('penilaian.komponen.dragHint')}
              </span>
            </div>
          </div>

          {/* Main Component Rows */}
          <div className="space-y-2">
            {model.mainItems.map((item, idx) => {
              const isHovered = hoveredKey === item.key;
              const isExpanded = Boolean(expandedGroups[item.key]);
              const isDragTarget = dragOverMainKey === item.key && draggingMainKey !== item.key;
              const progressPct =
                item.totalStudents > 0
                  ? Math.min(100, Math.round((item.filledCount / item.totalStudents) * 100))
                  : 0;
              const contributionTag = !item.isGroup
                ? formatContributionTag(item.maxPoints, item.weight)
                : null;
              const canDeleteSingle =
                !item.isGroup &&
                (item.columns.length === 0 || item.columns[0]?.sourceType === 'manual');
              const weightInputVal =
                weightDrafts[item.key] !== undefined
                  ? weightDrafts[item.key]
                  : formatWeightNumber(item.weight);
              const capHint = capHintByKey[item.key];

              return (
                <div
                  key={item.key}
                  draggable
                  onDragStart={(e) => {
                    setDraggingMainKey(item.key);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.key);
                  }}
                  onDragOver={(e) => {
                    if (!draggingMainKey || draggingMainKey === item.key) return;
                    e.preventDefault();
                    setDragOverMainKey(item.key);
                  }}
                  onDragLeave={() => {
                    if (dragOverMainKey === item.key) setDragOverMainKey(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const fromKey = draggingMainKey;
                    setDraggingMainKey(null);
                    setDragOverMainKey(null);
                    if (fromKey && fromKey !== item.key) {
                      void onReorderMainItems(fromKey, item.key);
                    }
                  }}
                  onDragEnd={() => {
                    setDraggingMainKey(null);
                    setDragOverMainKey(null);
                  }}
                  onMouseEnter={() => setHoveredKey(item.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={`rounded-2xl border bg-[var(--bg-surface)] transition-colors ${
                    isDragTarget
                      ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/15'
                      : isHovered
                      ? 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                      : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="px-3.5 py-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
                    {/* Drag Handle + Up/Down Arrows */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      <span
                        className="p-1 cursor-grab active:cursor-grabbing text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                        title={t('penilaian.komponen.dragHint')}
                      >
                        <GripVertical className="w-4 h-4" aria-hidden="true" />
                      </span>
                      <div className="flex flex-col">
                        <button
                          type="button"
                          disabled={idx === 0 || savingComponents}
                          onClick={() =>
                            void onReorderMainItems(item.key, model.mainItems[idx - 1].key)
                          }
                          aria-label={t('penilaian.komponen.moveUp')}
                          className="p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-25"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === model.mainItems.length - 1 || savingComponents}
                          onClick={() =>
                            void onReorderMainItems(item.key, model.mainItems[idx + 1].key)
                          }
                          aria-label={t('penilaian.komponen.moveDown')}
                          className="p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-25"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Expand chevron (group) + Color dot + Title & Metadata */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {item.isGroup && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedGroups((prev) => ({
                              ...prev,
                              [item.key]: !prev[item.key],
                            }))
                          }
                          aria-expanded={isExpanded}
                          aria-label={
                            isExpanded
                              ? t('penilaian.komponen.collapseGroup')
                              : t('penilaian.komponen.expandGroup')
                          }
                          className="p-1 -ml-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
                        >
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      )}

                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm font-semibold text-[var(--text-ink)] truncate">
                            {item.title}
                          </span>
                          {item.isGroup && (
                            <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">
                              {t('penilaian.komponen.subItemsCount', {
                                count: item.columns.length,
                              })}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--text-ink-3)] mt-0.5">
                          <span>{sourceLabel(item.source)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {t('penilaian.komponen.maxShort', { max: item.maxPoints })}
                          </span>
                          {contributionTag && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums font-medium text-[var(--text-ink-2)]">
                                {contributionTag}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Compact Inline Progress */}
                    <div className="hidden md:flex items-center gap-2 w-24 shrink-0">
                      <div className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{ width: `${progressPct}%`, backgroundColor: item.color }}
                        />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] w-11 text-right">
                        {item.filledCount}/{item.totalStudents}
                      </span>
                    </div>

                    {/* Inline Editable Weight Stepper (- / input / +) */}
                    <div className="flex flex-col items-end shrink-0">
                      <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 overflow-hidden">
                        <button
                          type="button"
                          disabled={item.weight <= 0 || savingComponents}
                          onClick={() =>
                            void commitMainWeight(item, Math.max(0, roundWeight(item.weight - 5)))
                          }
                          aria-label="-5%"
                          className="w-7 h-8 flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] disabled:opacity-30"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <div className="relative flex items-center">
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`${item.title} %`}
                            value={weightInputVal}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (/^[0-9.,]*$/.test(raw)) {
                                setWeightDrafts((prev) => ({ ...prev, [item.key]: raw }));
                              }
                            }}
                            onBlur={() => {
                              const raw = weightDrafts[item.key];
                              if (raw === undefined) return;
                              const parsed = Number(raw.replace(',', '.'));
                              if (Number.isFinite(parsed)) {
                                void commitMainWeight(item, parsed);
                              } else {
                                setWeightDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[item.key];
                                  return next;
                                });
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              } else if (e.key === 'Escape') {
                                setWeightDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[item.key];
                                  return next;
                                });
                              }
                            }}
                            className="w-12 h-8 bg-[var(--bg-surface)] text-center font-mono tabular-nums text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--brand-action)]"
                          />
                          <span className="pr-1.5 bg-[var(--bg-surface)] h-8 flex items-center font-mono text-[11px] text-[var(--text-ink-3)]">
                            %
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={savingComponents}
                          onClick={() => void commitMainWeight(item, roundWeight(item.weight + 5))}
                          aria-label="+5%"
                          className="w-7 h-8 flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] disabled:opacity-30"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      {capHint && (
                        <span className="mt-1 text-[10.5px] font-medium text-[#dc2626] whitespace-nowrap">
                          {capHint}
                        </span>
                      )}
                    </div>

                    {/* Edit & Delete Icon Buttons */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditMainItem(item)}
                        aria-label={t('common.edit')}
                        title={t('common.edit')}
                        className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {canDeleteSingle && (
                        <button
                          type="button"
                          onClick={() => {
                            if (item.columns.length > 0) {
                              onRequestDeleteColumn(item.columns[0]);
                            } else {
                              onRequestDeleteMainItem?.(item);
                            }
                          }}
                          aria-label={t('penilaian.colMenu.delete')}
                          title={t('penilaian.colMenu.delete')}
                          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[#dc2626] hover:bg-[#dc2626]/8"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expandable Sub-Items List (e.g. Tugas -> TP1..TP6) */}
                  {item.isGroup && isExpanded && (
                    <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 px-4 py-2.5 space-y-1.5 rounded-b-2xl">
                      {item.subItems.map((sub, subIdx) => {
                        const subCol = sub.column;
                        const subPct =
                          sub.totalStudents > 0
                            ? Math.min(100, Math.round((sub.filledCount / sub.totalStudents) * 100))
                            : 0;
                        const isSubDragTarget =
                          dragOverSubId === subCol.id && draggingSub?.colId !== subCol.id;

                        return (
                          <div
                            key={subCol.id}
                            draggable
                            onDragStart={(e) => {
                              e.stopPropagation();
                              setDraggingSub({ groupKey: item.key, colId: subCol.id });
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', subCol.id);
                            }}
                            onDragOver={(e) => {
                              if (!draggingSub || draggingSub.groupKey !== item.key) return;
                              e.preventDefault();
                              e.stopPropagation();
                              setDragOverSubId(subCol.id);
                            }}
                            onDragLeave={() => {
                              if (dragOverSubId === subCol.id) setDragOverSubId(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const from = draggingSub;
                              setDraggingSub(null);
                              setDragOverSubId(null);
                              if (from && from.groupKey === item.key && from.colId !== subCol.id) {
                                void onReorderGroupSubItems(item.key, from.colId, subCol.id);
                              }
                            }}
                            onDragEnd={() => {
                              setDraggingSub(null);
                              setDragOverSubId(null);
                            }}
                            className={`flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border bg-[var(--bg-surface)] text-xs transition-colors ${
                              isSubDragTarget
                                ? 'border-[var(--brand-action)]'
                                : 'border-[var(--border-subtle)]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span className="cursor-grab text-[var(--text-ink-3)] hover:text-[var(--text-ink)]">
                                <GripVertical className="w-3.5 h-3.5" aria-hidden="true" />
                              </span>
                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={subIdx === 0 || savingComponents}
                                  onClick={() =>
                                    void onReorderGroupSubItems(
                                      item.key,
                                      subCol.id,
                                      item.subItems[subIdx - 1].column.id
                                    )
                                  }
                                  aria-label={t('penilaian.komponen.moveUp')}
                                  className="p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-25"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={subIdx === item.subItems.length - 1 || savingComponents}
                                  onClick={() =>
                                    void onReorderGroupSubItems(
                                      item.key,
                                      subCol.id,
                                      item.subItems[subIdx + 1].column.id
                                    )
                                  }
                                  aria-label={t('penilaian.komponen.moveDown')}
                                  className="p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-25"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                              </div>
                              <span className="font-medium text-[var(--text-ink)] truncate">
                                {subCol.title}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">
                                {t('penilaian.komponen.maxShort', { max: subCol.maxPoints })}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <div className="hidden sm:flex items-center gap-1.5 w-20">
                                <div className="h-1 flex-1 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                                  <div
                                    className="h-full rounded-full"
                                    style={{ width: `${subPct}%`, backgroundColor: item.color }}
                                  />
                                </div>
                                <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                                  {sub.filledCount}/{sub.totalStudents}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => onEditColumn(subCol)}
                                aria-label={t('common.edit')}
                                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bonus Section (Outside 100%) */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--text-ink-2)]">
              {t('penilaian.komponen.bonusSectionTitle')}
            </h3>
          </div>

          {model.bonusItems.length === 0 ? (
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('penilaian.komponen.bonusEmpty')}
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {model.bonusItems.map((bonus) => {
                const progressPct =
                  bonus.totalStudents > 0
                    ? Math.min(100, Math.round((bonus.filledCount / bonus.totalStudents) * 100))
                    : 0;
                const draftVal =
                  bonusDrafts[bonus.key] !== undefined
                    ? bonusDrafts[bonus.key]
                    : formatWeightNumber(bonus.maxBonus);

                return (
                  <div
                    key={bonus.key}
                    className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: BONUS_COLOR }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                          {bonus.title}
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)] font-mono tabular-nums">
                          {sourceLabel(bonus.source)} ·{' '}
                          {t('penilaian.komponen.maxBonusShort', {
                            max: formatWeightNumber(bonus.maxBonus),
                          })}
                        </p>
                      </div>
                    </div>

                    {/* Inline progress */}
                    <div className="hidden md:flex items-center gap-2 w-24 shrink-0">
                      <div className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${progressPct}%`, backgroundColor: BONUS_COLOR }}
                        />
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)] w-11 text-right">
                        {bonus.filledCount}/{bonus.totalStudents}
                      </span>
                    </div>

                    {/* Inline Bonus Max Points Edit */}
                    <div className="inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 overflow-hidden shrink-0">
                      <button
                        type="button"
                        disabled={bonus.maxBonus <= 1 || savingComponents}
                        onClick={() => void commitBonusMax(bonus, Math.max(1, bonus.maxBonus - 1))}
                        aria-label="-1"
                        className="w-7 h-8 flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <div className="flex items-center bg-[var(--bg-surface)] h-8 px-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[#16a34a]">+</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`${bonus.title} max`}
                          value={draftVal}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (/^[0-9.,]*$/.test(raw)) {
                              setBonusDrafts((prev) => ({ ...prev, [bonus.key]: raw }));
                            }
                          }}
                          onBlur={() => {
                            const raw = bonusDrafts[bonus.key];
                            if (raw === undefined) return;
                            const parsed = Number(raw.replace(',', '.'));
                            if (Number.isFinite(parsed) && parsed > 0) {
                              void commitBonusMax(bonus, parsed);
                            } else {
                              setBonusDrafts((prev) => {
                                const next = { ...prev };
                                delete next[bonus.key];
                                return next;
                              });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                          }}
                          className="w-9 h-7 text-center font-mono tabular-nums text-xs font-semibold text-[var(--text-ink)] bg-transparent focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingComponents}
                        onClick={() => void commitBonusMax(bonus, bonus.maxBonus + 1)}
                        aria-label="+1"
                        className="w-7 h-8 flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-30"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditBonusItem(bonus)}
                        aria-label={t('common.edit')}
                        className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {bonus.column.sourceType === 'manual' && (
                        <button
                          type="button"
                          onClick={() => onRequestDeleteColumn(bonus.column)}
                          aria-label={t('penilaian.colMenu.delete')}
                          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[#dc2626] hover:bg-[#dc2626]/8"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
