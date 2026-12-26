import React, { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  FileText,
  History,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Course,
  CourseSection,
  LessonPlan,
  LessonPlanActivity,
  LessonPlanRevision,
} from '../../types/lms';
import { generateRequestId, getApi } from '../../data/api';
import { useI18n } from '../../i18n';
import { useLMS } from '../../context/LMSContext';
import { AnimatedModal } from '../motion';

interface LessonPlanModalProps {
  open: boolean;
  onClose: () => void;
  course: Course;
  section: CourseSection | null;
  fallbackWeek?: number;
  fallbackTitle?: string;
  onSaved?: (plan: LessonPlan) => void;
}

type ModalViewTab = 'editor' | 'revisions';

export const LessonPlanModal: React.FC<LessonPlanModalProps> = ({
  open,
  onClose,
  course,
  section,
  fallbackWeek = 1,
  fallbackTitle = '',
  onSaved,
}) => {
  const { t, locale } = useI18n();
  const { pushToast } = useLMS();
  const [activeTab, setActiveTab] = useState<ModalViewTab>('editor');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [plan, setPlan] = useState<LessonPlan | null>(null);
  const [revisions, setRevisions] = useState<LessonPlanRevision[]>([]);
  const [previewRevisionId, setPreviewRevisionId] = useState<string | null>(null);

  // Editable form state
  const [title, setTitle] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(90);
  const [objectivesText, setObjectivesText] = useState('');
  const [materialsText, setMaterialsText] = useState('');
  const [activities, setActivities] = useState<LessonPlanActivity[]>([]);
  const [outcomeCodes, setOutcomeCodes] = useState<string[]>([]);
  const [customOutcome, setCustomOutcome] = useState('');
  const [changeNote, setChangeNote] = useState('');

  const sectionId = section?.id ?? `week-${fallbackWeek}`;
  const weekNumber = section?.week ?? fallbackWeek;
  const meetingTitle = section?.title || fallbackTitle || t('lessonPlan.defaultMeetingTitle', { week: weekNumber });

  const availableOutcomeCodes = useMemo(() => {
    const codes: Array<{ code: string; label: string }> = [];
    const seen = new Set<string>();
    for (const cpmk of course.cpmkOutcomes ?? []) {
      if (cpmk.code && !seen.has(cpmk.code)) {
        seen.add(cpmk.code);
        codes.push({ code: cpmk.code, label: cpmk.description });
      }
    }
    for (const sub of course.subCpmkOutcomes ?? []) {
      if (sub.code && !seen.has(sub.code)) {
        seen.add(sub.code);
        codes.push({ code: sub.code, label: sub.description });
      }
    }
    return codes;
  }, [course.cpmkOutcomes, course.subCpmkOutcomes]);

  const hydrateFormFromPlan = (loaded: LessonPlan | null) => {
    if (loaded) {
      setTitle(loaded.title || meetingTitle);
      setDurationMinutes(loaded.durationMinutes || 90);
      setObjectivesText(loaded.objectives.join('\n'));
      setMaterialsText(loaded.materials.join('\n'));
      setActivities(
        loaded.activities.length > 0
          ? loaded.activities.map((a) => ({ ...a }))
          : [{ id: 'act-1', title: '', minutes: 30, notes: '' }]
      );
      setOutcomeCodes([...loaded.outcomeCodes]);
    } else {
      setTitle(meetingTitle);
      setDurationMinutes(90);
      setObjectivesText(section?.topic ? section.topic : '');
      setMaterialsText(section?.learningActivity ? section.learningActivity : '');
      setActivities([{ id: 'act-1', title: '', minutes: 30, notes: '' }]);
      const initialCodes = section?.cpmkCodes?.length ? [...section.cpmkCodes] : [];
      setOutcomeCodes(initialCodes);
    }
    setChangeNote('');
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setActiveTab('editor');
    setPreviewRevisionId(null);
    setLoading(true);
    getApi()
      .lessonPlans.getRevisions(course.id, sectionId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setPlan(res.data.plan);
          setRevisions(res.data.revisions);
          hydrateFormFromPlan(res.data.plan);
        } else {
          hydrateFormFromPlan(null);
          pushToast(res.error.message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, course.id, sectionId]);

  const totalActivityMinutes = useMemo(
    () => activities.reduce((sum, a) => sum + (Number.isFinite(a.minutes) ? Math.max(0, a.minutes) : 0), 0),
    [activities]
  );

  const toggleOutcomeCode = (code: string) => {
    setOutcomeCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const addCustomOutcome = () => {
    const trimmed = customOutcome.trim().toUpperCase();
    if (!trimmed) return;
    if (!outcomeCodes.includes(trimmed)) {
      setOutcomeCodes((prev) => [...prev, trimmed]);
    }
    setCustomOutcome('');
  };

  const handleAddActivity = () => {
    setActivities((prev) => [
      ...prev,
      { id: `act-${Date.now().toString(36)}`, title: '', minutes: 20, notes: '' },
    ]);
  };

  const handleUpdateActivity = (
    idx: number,
    patch: Partial<LessonPlanActivity>
  ) => {
    setActivities((prev) => prev.map((a, i) => (i === idx ? { ...a, ...patch } : a)));
  };

  const handleRemoveActivity = (idx: number) => {
    setActivities((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const objectives = objectivesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const materials = materialsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const cleanActivities = activities
        .map((a, idx) => ({
          id: a.id || `act-${idx + 1}`,
          title: a.title.trim(),
          minutes: Math.max(0, Math.min(600, Math.round(Number(a.minutes) || 0))),
          ...(a.notes?.trim() ? { notes: a.notes.trim() } : {}),
        }))
        .filter((a) => a.title.length > 0);

      const res = await getApi().lessonPlans.save(
        course.id,
        sectionId,
        {
          title: title.trim() || meetingTitle,
          week: weekNumber,
          objectives,
          activities: cleanActivities,
          materials,
          durationMinutes: Math.max(0, Math.min(1440, Math.round(Number(durationMinutes) || 90))),
          outcomeCodes,
          changeNote: changeNote.trim(),
        },
        generateRequestId()
      );
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      setPlan(res.data.plan);
      setRevisions((prev) => [res.data.revision, ...prev]);
      setChangeNote('');
      onSaved?.(res.data.plan);
      pushToast(
        t('lessonPlan.savedToast', { rev: res.data.revision.revisionNumber }),
        'success'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRestore = async (rev: LessonPlanRevision) => {
    setRestoringId(rev.id);
    try {
      const res = await getApi().lessonPlans.restoreRevision(
        course.id,
        sectionId,
        rev.id,
        generateRequestId()
      );
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      setPlan(res.data.plan);
      setRevisions((prev) => [res.data.revision, ...prev]);
      hydrateFormFromPlan(res.data.plan);
      setActiveTab('editor');
      onSaved?.(res.data.plan);
      pushToast(
        t('lessonPlan.restoredToast', {
          fromRev: rev.revisionNumber,
          newRev: res.data.revision.revisionNumber,
        }),
        'success'
      );
    } finally {
      setRestoringId(null);
    }
  };

  const formatTimestamp = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const previewRevision = useMemo(
    () => revisions.find((r) => r.id === previewRevisionId) ?? null,
    [revisions, previewRevisionId]
  );

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="lesson-plan-modal-title"
      panelClassName="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[var(--bg-surface-1)] border border-[var(--border-subtle)] rounded-2xl shadow-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[calc(100%-2.75rem)] sm:basis-0">
          <div className="flex items-center gap-2 text-xs text-[var(--text-ink-3)] tabular-nums">
            <span>{course.code}</span>
            <span>·</span>
            <span>{t('lessonPlan.weekLabel', { week: weekNumber })}</span>
            {plan && (
              <>
                <span>·</span>
                <span>{t('lessonPlan.revisionBadge', { rev: plan.currentRevision })}</span>
              </>
            )}
          </div>
          <h2
            id="lesson-plan-modal-title"
            className="text-base font-semibold text-[var(--text-ink)] truncate mt-0.5"
          >
            {t('lessonPlan.modalTitle')}
          </h2>
        </div>

        {/* On phones the two tabs get their own line, so the title is not cut off */}
        <div className="contents sm:flex sm:items-center sm:gap-2 sm:shrink-0">
          <div className="order-last sm:order-none inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                activeTab === 'editor'
                  ? 'bg-[var(--bg-surface-1)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              {t('lessonPlan.tabEditor')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('revisions')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors ${
                activeTab === 'revisions'
                  ? 'bg-[var(--bg-surface-1)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {t('lessonPlan.tabRevisions')}
              <span className="tabular-nums text-[11px] opacity-80">({revisions.length})</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {loading ? (
          <div className="py-12 text-center text-sm text-[var(--text-ink-3)]">
            {t('lessonPlan.loading')}
          </div>
        ) : activeTab === 'editor' ? (
          <form id="lesson-plan-form" onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('lessonPlan.fieldTitle')}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t('lessonPlan.fieldTitlePlaceholder')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('lessonPlan.fieldDuration')}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3 py-2 pr-14 text-sm tabular-nums rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-ink-3)]">
                    {t('lessonPlan.minutesUnit')}
                  </span>
                </div>
              </div>
            </div>

            {/* Learning Objectives */}
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('lessonPlan.fieldObjectives')}
              </label>
              <textarea
                rows={3}
                value={objectivesText}
                onChange={(e) => setObjectivesText(e.target.value)}
                placeholder={t('lessonPlan.fieldObjectivesPlaceholder')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
              />
              <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                {t('lessonPlan.onePerLineHint')}
              </p>
            </div>

            {/* Activities */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-1.5">
                <label className="text-xs font-medium text-[var(--text-ink-2)]">
                  {t('lessonPlan.fieldActivities')}
                </label>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1 text-xs tabular-nums whitespace-nowrap text-[var(--text-ink-3)]">
                    <Clock className="w-3.5 h-3.5" />
                    {t('lessonPlan.activityTotalMinutes', {
                      total: totalActivityMinutes,
                      planned: durationMinutes,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddActivity}
                    className="whitespace-nowrap inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('lessonPlan.addActivity')}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {activities.map((act, idx) => (
                  <div
                    key={act.id || idx}
                    className="p-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={act.title}
                        onChange={(e) => handleUpdateActivity(idx, { title: e.target.value })}
                        placeholder={t('lessonPlan.activityTitlePlaceholder')}
                        className="min-w-0 flex-1 px-2.5 py-1.5 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
                      />
                      <div className="w-20 sm:w-24 relative shrink-0">
                        <input
                          type="number"
                          min={0}
                          max={600}
                          value={act.minutes}
                          onChange={(e) =>
                            handleUpdateActivity(idx, { minutes: Number(e.target.value) })
                          }
                          aria-label={t('lessonPlan.activityMinutesAria')}
                          className="w-full px-2.5 py-1.5 pr-9 text-sm tabular-nums rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-[var(--text-ink-3)]">
                          {t('lessonPlan.minutesShort')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveActivity(idx)}
                        aria-label={t('lessonPlan.removeActivity')}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <input
                      type="text"
                      value={act.notes ?? ''}
                      onChange={(e) => handleUpdateActivity(idx, { notes: e.target.value })}
                      placeholder={t('lessonPlan.activityNotesPlaceholder')}
                      className="w-full px-2.5 py-1 text-xs rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-1)] text-[var(--text-ink-2)] focus:outline-none focus:border-[var(--brand-action)]"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Materials */}
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('lessonPlan.fieldMaterials')}
              </label>
              <textarea
                rows={2}
                value={materialsText}
                onChange={(e) => setMaterialsText(e.target.value)}
                placeholder={t('lessonPlan.fieldMaterialsPlaceholder')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
              />
            </div>

            {/* Outcome Codes */}
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('lessonPlan.fieldOutcomeCodes')}
              </label>
              {availableOutcomeCodes.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {availableOutcomeCodes.map((item) => {
                    const selected = outcomeCodes.includes(item.code);
                    return (
                      <button
                        key={item.code}
                        type="button"
                        title={item.label}
                        onClick={() => toggleOutcomeCode(item.code)}
                        className={`px-2.5 py-1 rounded-lg text-xs tabular-nums border transition-colors ${
                          selected
                            ? 'bg-[var(--brand-action)] text-white border-[var(--brand-action)]'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50'
                        }`}
                      >
                        {item.code}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={customOutcome}
                  onChange={(e) => setCustomOutcome(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomOutcome();
                    }
                  }}
                  placeholder={t('lessonPlan.customOutcomePlaceholder')}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
                />
                <button
                  type="button"
                  onClick={addCustomOutcome}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--brand-action)]/50"
                >
                  {t('lessonPlan.addCode')}
                </button>
              </div>
              {outcomeCodes.filter((c) => !availableOutcomeCodes.some((a) => a.code === c)).length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {outcomeCodes
                    .filter((c) => !availableOutcomeCodes.some((a) => a.code === c))
                    .map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => toggleOutcomeCode(code)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs tabular-nums bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-subtle)]"
                      >
                        {code}
                        <X className="w-3 h-3 opacity-60" />
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Revision Change Note */}
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('lessonPlan.fieldChangeNote')}
              </label>
              <input
                type="text"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder={t('lessonPlan.fieldChangeNotePlaceholder')}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
              />
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            {revisions.length === 0 ? (
              <div className="py-10 text-center text-sm text-[var(--text-ink-3)]">
                {t('lessonPlan.noRevisions')}
              </div>
            ) : (
              revisions.map((rev) => {
                const isLatest = plan?.currentRevision === rev.revisionNumber;
                const isExpanded = previewRevision?.id === rev.id;
                return (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="tabular-nums text-xs font-semibold text-[var(--text-ink)]">
                            {t('lessonPlan.revisionBadge', { rev: rev.revisionNumber })}
                          </span>
                          {isLatest && (
                            <span className="text-[11px] font-medium text-[var(--brand-text)]">
                              · {t('lessonPlan.currentLabel')}
                            </span>
                          )}
                          {rev.restoredFromRevision != null && (
                            <span className="text-[11px] text-[var(--text-ink-3)]">
                              · {t('lessonPlan.restoredFromTag', { rev: rev.restoredFromRevision })}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                          {rev.createdByName || t('lessonPlan.unknownAuthor')} · {formatTimestamp(rev.createdAt)}
                        </p>
                        {rev.changeNote && (
                          <p className="text-xs text-[var(--text-ink-2)] mt-1">{rev.changeNote}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewRevisionId((cur) => (cur === rev.id ? null : rev.id))
                          }
                          className="px-2.5 py-1 text-xs font-medium rounded-lg border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                        >
                          {isExpanded ? t('lessonPlan.hideSnapshot') : t('lessonPlan.viewSnapshot')}
                        </button>
                        {!isLatest && (
                          <button
                            type="button"
                            disabled={restoringId !== null}
                            onClick={() => handleRestore(rev)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--brand-action)] text-white hover:opacity-90 disabled:opacity-50"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {restoringId === rev.id
                              ? t('lessonPlan.restoring')
                              : t('lessonPlan.restoreButton')}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2.5 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <p className="font-medium text-[var(--text-ink-2)] mb-1">
                            {t('lessonPlan.fieldObjectives')}
                          </p>
                          {rev.snapshot.objectives.length === 0 ? (
                            <p className="text-[var(--text-ink-3)]">—</p>
                          ) : (
                            <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-ink)]">
                              {rev.snapshot.objectives.map((o, i) => (
                                <li key={i}>{o}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-[var(--text-ink-2)] mb-1">
                            {t('lessonPlan.fieldActivities')} ({rev.snapshot.durationMinutes} {t('lessonPlan.minutesShort')})
                          </p>
                          {rev.snapshot.activities.length === 0 ? (
                            <p className="text-[var(--text-ink-3)]">—</p>
                          ) : (
                            <ul className="space-y-0.5 text-[var(--text-ink)]">
                              {rev.snapshot.activities.map((a, i) => (
                                <li key={i} className="tabular-nums">
                                  {a.minutes}m — {a.title}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-[var(--text-ink-2)] mb-1">
                            {t('lessonPlan.fieldMaterials')}
                          </p>
                          {rev.snapshot.materials.length === 0 ? (
                            <p className="text-[var(--text-ink-3)]">—</p>
                          ) : (
                            <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-ink)]">
                              {rev.snapshot.materials.map((m, i) => (
                                <li key={i}>{m}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <p className="font-medium text-[var(--text-ink-2)] mb-1">
                            {t('lessonPlan.fieldOutcomeCodes')}
                          </p>
                          <p className="tabular-nums text-[var(--text-ink)]">
                            {rev.snapshot.outcomeCodes.length > 0
                              ? rev.snapshot.outcomeCodes.join(', ')
                              : '—'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      {activeTab === 'editor' && (
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2 bg-[var(--bg-surface-1)]">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            form="lesson-plan-form"
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--brand-action)] text-white hover:opacity-90 disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? t('lessonPlan.saving') : t('lessonPlan.saveRevision')}
          </button>
        </div>
      )}
    </AnimatedModal>
  );
};
