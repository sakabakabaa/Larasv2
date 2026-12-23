import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  EyeOff,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Assignment,
  AssignmentCategory,
  RubricCriterion,
} from '../../types/lms';
import type { AssignmentBuilderMetaUpdate } from '../../data/api';
import {
  buildRubricCriterion,
  computeRubricTotalPoints,
  normalizeRubricSignature,
  resolveRubricMaxPointsCommit,
  shouldSyncRubricDraft,
} from '../../shared/assignmentBuilder';
import { useT } from '../../i18n';
import { DateField, Select } from '../ui/controls';

interface AssignmentPageSettingsPanelProps {
  assignment: Assignment;
  blocksTotalPoints: number;
  submissionCount: number;
  /** The course's classes; empty when it has none, and then there is nothing to choose. */
  classes: ReadonlyArray<{ id: string; name: string }>;
  onPatchMeta: (meta: AssignmentBuilderMetaUpdate) => Promise<void> | void;
  onRequestUnpublish: () => void;
  onRequestDiscardDraft: () => void;
}

export const AssignmentPageSettingsPanel: React.FC<AssignmentPageSettingsPanelProps> = ({
  assignment,
  blocksTotalPoints,
  submissionCount,
  classes,
  onPatchMeta,
  onRequestUnpublish,
  onRequestDiscardDraft,
}) => {
  const t = useT();

  const [attemptsDraft, setAttemptsDraft] = useState(String(assignment.allowedAttempts));
  const [dueTimeDraft, setDueTimeDraft] = useState(assignment.dueTime);
  const [pointsDraft, setPointsDraft] = useState(String(assignment.points));
  const [briefDraft, setBriefDraft] = useState(assignment.brief);
  const assignmentInstructionsJoined = assignment.instructions.join('\n');
  const [instructionsDraft, setInstructionsDraft] = useState(assignmentInstructionsJoined);
  const [rubricDraft, setRubricDraft] = useState<RubricCriterion[]>(assignment.rubric);
  const [maxPointsDrafts, setMaxPointsDrafts] = useState<Record<string, string>>({});
  const [expandedCriterionId, setExpandedCriterionId] = useState<string | null>(null);

  const attemptsInputRef = useRef<HTMLInputElement | null>(null);
  const dueTimeInputRef = useRef<HTMLInputElement | null>(null);
  const pointsInputRef = useRef<HTMLInputElement | null>(null);
  const briefInputRef = useRef<HTMLTextAreaElement | null>(null);
  const instructionsInputRef = useRef<HTMLTextAreaElement | null>(null);
  const rubricContainerRef = useRef<HTMLDivElement | null>(null);

  const rubricDraftRef = useRef<RubricCriterion[]>(assignment.rubric);
  const maxPointsDraftsRef = useRef<Record<string, string>>({});
  const rubricDirtyRef = useRef(false);
  const pendingRubricCommitsRef = useRef(0);
  const prevAssignmentIdRef = useRef(assignment.id);
  const prevPropRubricSigRef = useRef(normalizeRubricSignature(assignment.rubric));

  const updateRubricDraft = (next: RubricCriterion[], dirty: boolean) => {
    rubricDraftRef.current = next;
    rubricDirtyRef.current = dirty;
    setRubricDraft(next);
  };

  const updateMaxPointsDrafts = (
    updater: (prev: Record<string, string>) => Record<string, string>
  ) => {
    const next = updater(maxPointsDraftsRef.current);
    maxPointsDraftsRef.current = next;
    setMaxPointsDrafts(next);
  };

  useEffect(() => {
    if (
      assignment.id === prevAssignmentIdRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement === attemptsInputRef.current
    ) {
      return;
    }
    setAttemptsDraft(String(assignment.allowedAttempts));
  }, [assignment.id, assignment.allowedAttempts]);

  useEffect(() => {
    if (
      assignment.id === prevAssignmentIdRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement === dueTimeInputRef.current
    ) {
      return;
    }
    setDueTimeDraft(assignment.dueTime);
  }, [assignment.id, assignment.dueTime]);

  useEffect(() => {
    if (
      assignment.id === prevAssignmentIdRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement === pointsInputRef.current
    ) {
      return;
    }
    setPointsDraft(String(assignment.points));
  }, [assignment.id, assignment.points]);

  useEffect(() => {
    if (
      assignment.id === prevAssignmentIdRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement === briefInputRef.current
    ) {
      return;
    }
    setBriefDraft(assignment.brief);
  }, [assignment.id, assignment.brief]);

  useEffect(() => {
    if (
      assignment.id === prevAssignmentIdRef.current &&
      typeof document !== 'undefined' &&
      document.activeElement === instructionsInputRef.current
    ) {
      return;
    }
    setInstructionsDraft(assignmentInstructionsJoined);
  }, [assignment.id, assignmentInstructionsJoined]);

  useEffect(() => {
    const assignmentChanged = assignment.id !== prevAssignmentIdRef.current;
    const incomingSig = normalizeRubricSignature(assignment.rubric);
    const draftSig = normalizeRubricSignature(rubricDraftRef.current);
    const isRubricFocused = Boolean(
      rubricContainerRef.current &&
        typeof document !== 'undefined' &&
        document.activeElement &&
        rubricContainerRef.current.contains(document.activeElement)
    );

    const shouldSync = shouldSyncRubricDraft({
      assignmentChanged,
      isRubricFocused,
      pendingCommits: pendingRubricCommitsRef.current,
      isDirty: rubricDirtyRef.current,
      incomingSignature: incomingSig,
      draftSignature: draftSig,
      prevPropSignature: prevPropRubricSigRef.current,
    });

    prevAssignmentIdRef.current = assignment.id;
    prevPropRubricSigRef.current = incomingSig;

    if (shouldSync) {
      updateRubricDraft(assignment.rubric, false);
      updateMaxPointsDrafts(() => ({}));
    }
  }, [assignment.id, assignment.rubric]);

  const rubricTotal = computeRubricTotalPoints(rubricDraft);
  const hasRubric = rubricDraft.length > 0;
  const rubricMismatch = hasRubric && rubricTotal !== assignment.points;

  const commitAttempts = () => {
    const trimmed = attemptsDraft.trim();
    if (!trimmed) {
      setAttemptsDraft(String(assignment.allowedAttempts));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setAttemptsDraft(String(assignment.allowedAttempts));
      return;
    }
    const clamped = Math.max(1, Math.min(100, Math.round(parsed)));
    setAttemptsDraft(String(clamped));
    if (clamped !== assignment.allowedAttempts) {
      void onPatchMeta({ allowedAttempts: clamped });
    }
  };

  const commitDueTime = () => {
    const trimmed = dueTimeDraft.trim();
    if (trimmed !== assignment.dueTime) {
      setDueTimeDraft(trimmed);
      void onPatchMeta({ dueTime: trimmed });
    }
  };

  const commitPoints = () => {
    const trimmed = pointsDraft.trim();
    if (!trimmed) {
      setPointsDraft(String(assignment.points));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setPointsDraft(String(assignment.points));
      return;
    }
    const clamped = Math.max(0, Math.min(10000, Math.round(parsed)));
    setPointsDraft(String(clamped));
    if (clamped !== assignment.points) {
      void onPatchMeta({ points: clamped });
    }
  };

  const commitBrief = (value: string) => {
    if (value !== assignment.brief) {
      void onPatchMeta({ brief: value });
    }
  };

  const commitInstructions = (value: string) => {
    const parsed = value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const prevJoined = assignment.instructions.join('\n');
    const nextJoined = parsed.join('\n');
    if (prevJoined !== nextJoined) {
      void onPatchMeta({ instructions: parsed });
    }
  };

  const commitRubric = (next: RubricCriterion[]) => {
    const valid = next.every((c) => c.title.trim().length > 0 && c.maxPoints > 0);
    if (!(valid || next.length === 0)) {
      updateRubricDraft(next, true);
      return;
    }
    const nextSig = normalizeRubricSignature(next);
    if (nextSig === prevPropRubricSigRef.current && pendingRubricCommitsRef.current === 0) {
      updateRubricDraft(next, false);
      return;
    }
    updateRubricDraft(next, true);
    pendingRubricCommitsRef.current += 1;
    void Promise.resolve(onPatchMeta({ rubric: next })).finally(() => {
      pendingRubricCommitsRef.current = Math.max(0, pendingRubricCommitsRef.current - 1);
      if (
        pendingRubricCommitsRef.current === 0 &&
        normalizeRubricSignature(rubricDraftRef.current) === prevPropRubricSigRef.current
      ) {
        rubricDirtyRef.current = false;
      }
    });
  };

  const handleAddCriterion = () => {
    const current = rubricDraftRef.current;
    const currentTotal = computeRubricTotalPoints(current);
    const remaining = Math.max(5, assignment.points - currentTotal);
    const created = buildRubricCriterion({
      title: t('builder.assignment.newCriterionTitle', { n: current.length + 1 }),
      maxPoints: remaining,
    });
    const next = [...current, created];
    commitRubric(next);
  };

  const handleRemoveCriterion = (id: string) => {
    const next = rubricDraftRef.current.filter((c) => c.id !== id);
    if (expandedCriterionId === id) setExpandedCriterionId(null);
    updateMaxPointsDrafts((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    commitRubric(next);
  };

  const withUpdatedMaxPoints = (
    criterion: RubricCriterion,
    nextMax: number
  ): RubricCriterion => {
    const nextLevels =
      criterion.levels.length === 3
        ? [
            { ...criterion.levels[0], points: nextMax },
            { ...criterion.levels[1], points: Math.round(nextMax * 0.8) },
            { ...criterion.levels[2], points: Math.round(nextMax * 0.55) },
          ]
        : criterion.levels;
    return {
      ...criterion,
      maxPoints: nextMax,
      levels: nextLevels,
    };
  };

  const handleCriterionTitleChange = (id: string, title: string) => {
    const next = rubricDraftRef.current.map((c) =>
      c.id === id ? { ...c, title } : c
    );
    updateRubricDraft(next, true);
  };

  const handleCriterionMaxPointsChange = (id: string, rawValue: string) => {
    updateMaxPointsDrafts((prev) => ({ ...prev, [id]: rawValue }));
    const trimmed = rawValue.trim();
    if (!trimmed) {
      rubricDirtyRef.current = true;
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 1) {
      rubricDirtyRef.current = true;
      return;
    }
    const clamped = Math.min(10000, Math.round(parsed));
    const next = rubricDraftRef.current.map((c) =>
      c.id === id ? withUpdatedMaxPoints(c, clamped) : c
    );
    updateRubricDraft(next, true);
  };

  const commitCriterionMaxPoints = (id: string) => {
    const current = rubricDraftRef.current.find((c) => c.id === id);
    if (!current) return;
    const raw = maxPointsDraftsRef.current[id] ?? String(current.maxPoints);
    const { maxPoints: resolved } = resolveRubricMaxPointsCommit(raw, current.maxPoints);
    updateMaxPointsDrafts((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
    const next =
      resolved !== current.maxPoints
        ? rubricDraftRef.current.map((c) =>
            c.id === id ? withUpdatedMaxPoints(c, resolved) : c
          )
        : rubricDraftRef.current;
    commitRubric(next);
  };

  const handleCriterionLevelDesc = (id: string, levelIndex: number, description: string) => {
    const next = rubricDraftRef.current.map((c) => {
      if (c.id !== id) return c;
      return {
        ...c,
        levels: c.levels.map((lvl, idx) =>
          idx === levelIndex ? { ...lvl, description } : lvl
        ),
      };
    });
    updateRubricDraft(next, true);
  };

  return (
    <div className="space-y-4">
      {/* Status Pill */}
      <div className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
        <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
          {t('builder.assignment.statusLabel')}
        </span>
        {assignment.published ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" aria-hidden="true" />
            {t('builder.assignment.statusPublished')}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
            {t('builder.assignment.statusDraft')}
          </span>
        )}
      </div>

      {/* Category & Attempts */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('courseAsg.fieldCategory')}
          </label>
          <Select
            value={assignment.category}
            onChange={(e) =>
              onPatchMeta({ category: e.target.value as AssignmentCategory })
            }
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
          >
            <option value="Assignments">{t('courseAsg.category.assignments')}</option>
            <option value="Quizzes">{t('courseAsg.category.quizzes')}</option>
            <option value="Labs">{t('courseAsg.category.labs')}</option>
            <option value="Essays">{t('courseAsg.category.essays')}</option>
            <option value="Midterm">{t('courseAsg.category.midterm')}</option>
            <option value="Final">{t('courseAsg.category.final')}</option>
          </Select>
        </div>
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('courseAsg.fieldAttempts')}
          </label>
          <input
            ref={attemptsInputRef}
            type="number"
            min={1}
            max={100}
            value={attemptsDraft}
            onChange={(e) => setAttemptsDraft(e.target.value)}
            onBlur={commitAttempts}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitAttempts();
                e.currentTarget.blur();
              }
            }}
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular"
          />
        </div>
      </div>

      {classes.length > 0 && (
        <div>
          <label htmlFor="task-class" className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('sections.colClass')}
          </label>
          <Select
            id="task-class"
            value={assignment.sectionId ?? ''}
            onChange={(e) => void onPatchMeta({ sectionId: e.target.value || null })}
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
          >
            <option value="">{t('courseAsg.classAll')}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {t('courseAsg.classOnly', { name: c.name })}
              </option>
            ))}
          </Select>
        </div>
      )}

      {/* Due Date & Time */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.pageSettings.dueDate')}
          </label>
          <DateField
            value={assignment.dueDate}
            onChange={(e) => onPatchMeta({ dueDate: e.target.value })}
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
          />
        </div>
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.pageSettings.dueTime')}
          </label>
          <input
            ref={dueTimeInputRef}
            value={dueTimeDraft}
            onChange={(e) => setDueTimeDraft(e.target.value)}
            onBlur={commitDueTime}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitDueTime();
                e.currentTarget.blur();
              }
            }}
            placeholder="23:59"
            className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-mono-tabular"
          />
        </div>
      </div>

      {/* Total Points + Sync Helpers */}
      <div className="p-3 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.pageSettings.totalPoints')}
          </label>
          <input
            ref={pointsInputRef}
            type="number"
            min={1}
            max={10000}
            value={pointsDraft}
            onChange={(e) => setPointsDraft(e.target.value)}
            onBlur={commitPoints}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitPoints();
                e.currentTarget.blur();
              }
            }}
            className="w-24 px-2.5 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular text-right font-semibold"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
          <span>
            {t('builder.assignment.blocksPtsSummary', { count: blocksTotalPoints })}
          </span>
          <span aria-hidden="true">·</span>
          <span className={rubricMismatch ? 'text-[var(--semantic-danger)] font-semibold' : ''}>
            {t('builder.assignment.rubricPtsSummary', { count: rubricTotal })}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {hasRubric && rubricTotal > 0 && rubricTotal !== assignment.points && (
            <button
              type="button"
              onClick={() => {
                setPointsDraft(String(rubricTotal));
                onPatchMeta({ points: rubricTotal });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--brand-text)] transition-colors"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              {t('builder.assignment.syncFromRubric', { count: rubricTotal })}
            </button>
          )}
          {blocksTotalPoints > 0 && blocksTotalPoints !== assignment.points && (
            <button
              type="button"
              onClick={() => {
                setPointsDraft(String(blocksTotalPoints));
                onPatchMeta({ points: blocksTotalPoints });
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50 text-[11px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] transition-colors"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              {t('builder.assignment.syncFromBlocks', { count: blocksTotalPoints })}
            </button>
          )}
        </div>
      </div>

      {/* Brief */}
      <div>
        <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
          {t('courseAsg.fieldBrief')}
        </label>
        <textarea
          ref={briefInputRef}
          rows={3}
          value={briefDraft}
          onChange={(e) => setBriefDraft(e.target.value)}
          onBlur={() => commitBrief(briefDraft)}
          placeholder={t('builder.assignment.briefPlaceholder')}
          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs leading-relaxed"
        />
      </div>

      {/* Instructions */}
      <div>
        <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
          {t('courseAsg.fieldInstructions')}
        </label>
        <textarea
          ref={instructionsInputRef}
          rows={3}
          value={instructionsDraft}
          onChange={(e) => setInstructionsDraft(e.target.value)}
          onBlur={() => commitInstructions(instructionsDraft)}
          placeholder={t('courseAsg.instructionsPlaceholder')}
          className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs leading-relaxed"
        />
      </div>

      {/* Rubric Criteria Editor */}
      <div
        ref={rubricContainerRef}
        className="space-y-2 pt-2 border-t border-[var(--border-subtle)]"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[var(--text-ink-2)]">
            {t('courseAsg.rubric')}
          </span>
          <button
            type="button"
            onClick={handleAddCriterion}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            {t('builder.assignment.addCriterion')}
          </button>
        </div>

        {rubricMismatch && (
          <div className="p-2.5 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-[11px] text-[var(--semantic-danger)] flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              {t('builder.assignment.rubricMismatchAlert', {
                rubricTotal,
                points: assignment.points,
              })}
            </span>
          </div>
        )}

        {rubricDraft.length === 0 ? (
          <p className="text-[11px] text-[var(--text-ink-3)]">
            {t('builder.assignment.rubricEmpty')}
          </p>
        ) : (
          <div className="space-y-2">
            {rubricDraft.map((criterion) => {
              const expanded = expandedCriterionId === criterion.id;
              return (
                <div
                  key={criterion.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 space-y-2"
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCriterionId(expanded ? null : criterion.id)
                      }
                      aria-expanded={expanded}
                      aria-label={t('builder.assignment.toggleLevelsAria')}
                      className="w-5 h-5 rounded-md flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] shrink-0"
                    >
                      {expanded ? (
                        <ChevronDown className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <input
                      value={criterion.title}
                      onChange={(e) =>
                        handleCriterionTitleChange(criterion.id, e.target.value)
                      }
                      onBlur={() => commitRubric(rubricDraftRef.current)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitRubric(rubricDraftRef.current);
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder={t('builder.assignment.criterionPlaceholder')}
                      className={`flex-1 min-w-0 px-2 py-1 rounded-lg border bg-[var(--bg-surface)] text-xs ${
                        criterion.title.trim()
                          ? 'border-[var(--border-subtle)]'
                          : 'border-[var(--semantic-danger)]'
                      }`}
                    />
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      value={
                        criterion.id in maxPointsDrafts
                          ? maxPointsDrafts[criterion.id]
                          : String(criterion.maxPoints)
                      }
                      onChange={(e) =>
                        handleCriterionMaxPointsChange(criterion.id, e.target.value)
                      }
                      onBlur={() => commitCriterionMaxPoints(criterion.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          commitCriterionMaxPoints(criterion.id);
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular text-right"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveCriterion(criterion.id)}
                      aria-label={t('builder.assignment.removeCriterionAria')}
                      className="p-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {expanded && (
                    <div className="pl-6 pr-1 pb-1 space-y-1.5">
                      {criterion.levels.map((lvl, lvlIdx) => (
                        <div key={`${criterion.id}-lvl-${lvlIdx}`} className="space-y-0.5">
                          <label className="block text-[10.5px] font-semibold text-[var(--text-ink-3)]">
                            {lvl.label} ({lvl.points})
                          </label>
                          <input
                            value={lvl.description}
                            onChange={(e) =>
                              handleCriterionLevelDesc(
                                criterion.id,
                                lvlIdx,
                                e.target.value
                              )
                            }
                            onBlur={() => commitRubric(rubricDraftRef.current)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitRubric(rubricDraftRef.current);
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px]"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lifecycle Danger Actions */}
      <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
        {assignment.published ? (
          <button
            type="button"
            disabled={submissionCount > 0}
            onClick={onRequestUnpublish}
            title={
              submissionCount > 0
                ? t('builder.assignment.cannotUnpublishHint', { count: submissionCount })
                : undefined
            }
            className="w-full py-2 px-3 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] inline-flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
            {t('builder.assignment.unpublishBtn')}
          </button>
        ) : (
          <button
            type="button"
            onClick={onRequestDiscardDraft}
            className="w-full py-2 px-3 rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-xs font-semibold text-[var(--semantic-danger)] hover:opacity-90 inline-flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {t('builder.assignment.discardDraftBtn')}
          </button>
        )}
      </div>
    </div>
  );
};
