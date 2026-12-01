import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, ChevronRight, ClipboardList, Lock, Plus, Trash2, Unlock, X } from 'lucide-react';
import type {
  AcademicCalendarEvent,
  AcademicTerm,
  ClassMeeting,
  Course,
  CourseSection,
  RpsPlan,
  SpecialWeek,
} from '../../types/lms';
import { LessonPlanModal } from '../course/LessonPlanModal';
import { useI18n } from '../../i18n';
import { toggleSectionLink, weekHasLink, type RpsLinkKind } from '../../shared/rpsPlan';
import {
  addSection,
  applyGeneratedWeekDates,
  patchSection,
  removeSection,
  setSectionDate,
  unlockSectionDate,
} from '../../shared/rpsPlanEdit';
import {
  generateRpsWeekDates,
  getBlockingEventsOnDate,
  type GeneratedRpsWeekDate,
} from '../../shared/academicSchedule';
import { AnimatedModal } from '../motion';
import { SegmentedControl } from '../workspace';
import {
  AutoTextarea,
  ChipPicker,
  ConfirmDeleteButton,
  NumberField,
  ScrollFade,
  TextField,
  type PickerOption,
} from './rpsFields';
import { DateField, Select } from '../ui/controls';

export interface RpsFocusTarget {
  id: string;
  nonce: number;
}

interface RpsPlanTabProps {
  course: Course;
  plan: RpsPlan;
  update: (change: (previous: RpsPlan) => RpsPlan) => void;
  focusTarget?: RpsFocusTarget | null;
  courseTerm?: AcademicTerm | null;
  courseMeeting?: ClassMeeting | null;
  academicEvents?: AcademicCalendarEvent[];
  onOpenDetails?: () => void;
}

type PlanView = 'table' | 'matrix';

const SPECIAL_WEEKS: SpecialWeek[] = ['normal', 'uts', 'uas', 'khusus'];
/** Fits as many link pickers per line as the width allows, so nothing is squeezed or cut. */
const LINK_GRID = 'grid gap-3 grid-cols-[repeat(auto-fit,minmax(180px,1fr))]';

const sortSections = (sections: CourseSection[]) =>
  [...sections].sort((a, b) => a.week - b.week);

function useOptions(plan: RpsPlan) {
  const { t } = useI18n();
  return useMemo(() => {
    const cpmk: PickerOption[] = plan.cpmkOutcomes.map((item) => ({ code: item.code, label: item.description }));
    const sub: PickerOption[] = plan.subCpmkOutcomes.map((item) => ({
      code: item.code,
      label: item.description,
      group: item.cpmkCode || t('rps.plan.noCpmk'),
    }));
    const assessment: PickerOption[] = plan.assessmentComponents.map((item) => ({
      code: item.code,
      label: item.title,
    }));
    return { cpmk, sub, assessment };
  }, [plan.cpmkOutcomes, plan.subCpmkOutcomes, plan.assessmentComponents, t]);
}

export const RpsPlanTab: React.FC<RpsPlanTabProps> = ({
  course,
  plan,
  update,
  focusTarget,
  courseTerm = null,
  courseMeeting = null,
  academicEvents = [],
  onOpenDetails,
}) => {
  const { t } = useI18n();
  const [view, setView] = useState<PlanView>('table');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [lessonPlanSection, setLessonPlanSection] = useState<CourseSection | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [generatedRows, setGeneratedRows] = useState<GeneratedRpsWeekDate[]>([]);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const options = useOptions(plan);
  const sections = useMemo(() => sortSections(plan.sections), [plan.sections]);

  const openGeneratePreview = () => {
    if (!courseTerm || sections.length === 0) return;
    const rows = generateRpsWeekDates({
      sections,
      term: courseTerm,
      meeting: courseMeeting,
      events: academicEvents,
    });
    setGeneratedRows(rows);
    const defaultChecked = new Set<string>();
    for (const row of rows) {
      if (row.proposedDate && !row.dateManual && !row.noFreeDay && row.proposedDate !== row.currentDate) {
        defaultChecked.add(row.sectionId);
      }
    }
    setSelectedRowIds(defaultChecked);
    setGenerateOpen(true);
  };

  const toggleGeneratedRow = (sectionId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  const acceptAllGenerated = () => {
    const allApplicable = new Set<string>();
    for (const row of generatedRows) {
      if (row.proposedDate && !row.dateManual && !row.noFreeDay) {
        allApplicable.add(row.sectionId);
      }
    }
    setSelectedRowIds(allApplicable);
  };

  const applyGenerated = () => {
    const proposedBySectionId: Record<string, string> = {};
    for (const row of generatedRows) {
      if (selectedRowIds.has(row.sectionId) && row.proposedDate && !row.noFreeDay) {
        proposedBySectionId[row.sectionId] = row.proposedDate;
      }
    }
    if (Object.keys(proposedBySectionId).length > 0) {
      update((previous) => applyGeneratedWeekDates(previous, proposedBySectionId));
    }
    setGenerateOpen(false);
  };

  useEffect(() => {
    if (!focusTarget) return;
    setView('table');
    setExpanded((previous) => new Set(previous).add(focusTarget.id));
    const frame = requestAnimationFrame(() => {
      const node = document.querySelector<HTMLElement>(`[data-rps-week="${CSS.escape(focusTarget.id)}"]`);
      node?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      node?.classList.add('ring-2', 'ring-[var(--brand-action)]');
      window.setTimeout(() => node?.classList.remove('ring-2', 'ring-[var(--brand-action)]'), 1800);
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTarget]);

  const toggle = (sectionId: string, kind: RpsLinkKind, code: string) =>
    update((previous) => ({
      ...previous,
      sections: toggleSectionLink(previous.sections, previous.subCpmkOutcomes, sectionId, kind, code),
    }));

  const examToAdd: SpecialWeek | null = !plan.sections.some((s) => s.specialWeek === 'uts')
    ? 'uts'
    : !plan.sections.some((s) => s.specialWeek === 'uas')
      ? 'uas'
      : null;

  const addExamWeek = () => {
    if (!examToAdd) return;
    update((previous) =>
      addSection(previous, {
        specialWeek: examToAdd,
        title: t(examToAdd === 'uts' ? 'rps.plan.midtermTitle' : 'rps.plan.finalTitle'),
        week: examToAdd === 'uts' ? 8 : 16,
      })
    );
  };

  const toggleExpanded = (id: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="px-4 sm:px-6 pt-5 pb-28 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<PlanView>
          ariaLabel={t('rps.plan.viewAria')}
          layoutId="rps-plan-view"
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { id: 'table', label: t('rps.plan.viewTable') },
            { id: 'matrix', label: t('rps.plan.viewMatrix') },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!courseTerm || sections.length === 0}
            title={!courseTerm ? t('rps.plan.generateRequiresTerm') : t('rps.plan.generateDates')}
            onClick={openGeneratePreview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <CalendarRange className="w-3.5 h-3.5" aria-hidden="true" />
            {t('rps.plan.generateDates')}
          </button>
          <button
            type="button"
            disabled={!examToAdd}
            onClick={addExamWeek}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)] disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {t('rps.plan.addExam')}
          </button>
          <button
            type="button"
            onClick={() => update((previous) => addSection(previous))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t('rps.plan.addWeek')}
          </button>
        </div>
      </div>

      {!courseTerm && sections.length > 0 && onOpenDetails && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]">
          <span>{t('rps.plan.noTermBanner')}</span>
          <button
            type="button"
            onClick={onOpenDetails}
            className="font-semibold text-[var(--brand-text)] hover:underline shrink-0"
          >
            {t('rps.plan.selectTermAction')}
          </button>
        </div>
      )}

      {sections.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-ink-3)]">
          {t('rps.plan.empty')}
        </p>
      ) : view === 'table' ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
          {sections.map((section) => {
            const open = expanded.has(section.id);
            const details = section.details ?? {};
            const patchDetails = (patch: NonNullable<CourseSection['details']>) =>
              update((previous) => patchSection(previous, section.id, { details: { ...details, ...patch } }));
            const special = section.specialWeek && section.specialWeek !== 'normal';
            return (
              <div
                key={section.id}
                data-rps-week={section.id}
                className={`px-4 py-3.5 space-y-3 transition-shadow first:rounded-t-2xl last:rounded-b-2xl ${
                  special ? 'bg-[var(--bg-surface-2)]/60' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                    {t('rps.plan.colWeek')}
                  </span>
                  <NumberField
                    ariaLabel={t('rps.plan.weekNumberAria')}
                    value={section.week}
                    min={1}
                    max={100}
                    className="w-16"
                    inputClassName="text-center font-semibold"
                    onChange={(week) => week !== null && update((previous) => patchSection(previous, section.id, { week }))}
                  />
                  <Select
                    aria-label={t('rps.plan.weekTypeAria', { week: section.week })}
                    value={section.specialWeek ?? 'normal'}
                    onChange={(event) =>
                      update((previous) => {
                        const value = event.target.value as SpecialWeek;
                        return patchSection(previous, section.id, { specialWeek: value === 'normal' ? undefined : value });
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-ink-2)]"
                  >
                    {SPECIAL_WEEKS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`rps.plan.type.${kind}` as 'rps.plan.type.normal')}
                      </option>
                    ))}
                  </Select>
                  <div className="inline-flex items-center gap-1">
                    <DateField
                      aria-label={t('rps.plan.dateAria', { week: section.week })}
                      value={section.date ?? ''}
                      onChange={(event) =>
                        update((previous) => setSectionDate(previous, section.id, event.target.value))
                      }
                      className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35"
                    />
                    {section.date && section.dateManual && (
                      <button
                        type="button"
                        onClick={() => update((previous) => unlockSectionDate(previous, section.id))}
                        title={t('rps.plan.unlockDate')}
                        aria-label={t('rps.plan.unlockDate')}
                        className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-[var(--border-subtle)]"
                      >
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('rps.plan.manualDateTag')}</span>
                      </button>
                    )}
                    {section.date &&
                      (() => {
                        const blocking = getBlockingEventsOnDate(
                          section.date,
                          academicEvents,
                          courseTerm?.id ?? null
                        );
                        if (blocking.length === 0) return null;
                        return (
                          <span
                            title={blocking.map((e) => e.title).join(', ')}
                            className="inline-flex items-center text-[var(--semantic-warning)]"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          </span>
                        );
                      })()}
                  </div>
                  <span className="flex-1" />
                  <button
                    type="button"
                    onClick={() => setLessonPlanSection(section)}
                    title={t('lessonPlan.openButtonTooltip', { week: section.week })}
                    aria-label={t('lessonPlan.openButtonTooltip', { week: section.week })}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--brand-action)]/50 transition-colors"
                  >
                    <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('lessonPlan.shortButton')}</span>
                  </button>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={t(open ? 'rps.plan.collapseWeek' : 'rps.plan.expandWeek', { week: section.week })}
                    title={t(open ? 'rps.plan.collapseWeek' : 'rps.plan.expandWeek', { week: section.week })}
                    onClick={() => toggleExpanded(section.id)}
                    className="inline-flex items-center gap-1 h-8 px-2 rounded-lg text-[11px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                  >
                    <ChevronRight className={`w-4 h-4 transition-transform ${open ? 'rotate-90' : ''}`} aria-hidden="true" />
                    {t(open ? 'rps.lessDetails' : 'rps.moreDetails')}
                  </button>
                  <ConfirmDeleteButton
                    label={t('rps.plan.deleteWeek', { week: section.week })}
                    confirmLabel={t('rps.confirmDelete')}
                    icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    onConfirm={() => update((previous) => removeSection(previous, section.id))}
                  />
                </div>

                <div className="space-y-1.5">
                  <AutoTextarea
                    singleLine
                    ariaLabel={t('rps.plan.titleAria', { week: section.week })}
                    value={section.title}
                    placeholder={t('rps.plan.titlePlaceholder')}
                    onChange={(title) => update((previous) => patchSection(previous, section.id, { title }))}
                    className="font-semibold text-[14px]"
                  />
                  <AutoTextarea
                    singleLine
                    ariaLabel={t('rps.plan.topicAria', { week: section.week })}
                    value={section.topic}
                    placeholder={t('rps.plan.topicPlaceholder')}
                    onChange={(topic) => update((previous) => patchSection(previous, section.id, { topic }))}
                  />
                </div>

                <div className={LINK_GRID}>
                  <LinkBlock label={t('rps.plan.colCpmk')}>
                    <ChipPicker
                      options={options.cpmk}
                      selected={section.cpmkCodes}
                      onToggle={(code) => toggle(section.id, 'cpmk', code)}
                      ariaLabel={t('rps.plan.pickCpmkAria', { week: section.week })}
                      addLabel={t('rps.plan.colCpmk')}
                      emptyLabel={t('rps.plan.link')}
                    />
                  </LinkBlock>
                  <LinkBlock label={t('rps.plan.colSub')}>
                    <ChipPicker
                      options={options.sub}
                      selected={section.subCpmkCodes ?? []}
                      onToggle={(code) => toggle(section.id, 'subCpmk', code)}
                      ariaLabel={t('rps.plan.pickSubAria', { week: section.week })}
                      addLabel={t('rps.plan.colSub')}
                      emptyLabel={t('rps.plan.link')}
                    />
                  </LinkBlock>
                  <LinkBlock label={t('rps.plan.colAssessment')}>
                    <ChipPicker
                      options={options.assessment}
                      selected={section.assessmentCodes ?? []}
                      onToggle={(code) => toggle(section.id, 'assessment', code)}
                      ariaLabel={t('rps.plan.pickAssessmentAria', { week: section.week })}
                      addLabel={t('rps.plan.colAssessment')}
                      emptyLabel={t('rps.plan.link')}
                    />
                    <AutoTextarea
                      singleLine
                      ariaLabel={t('rps.plan.noteAria', { week: section.week })}
                      value={section.assessmentNote}
                      placeholder={t('rps.plan.notePlaceholder')}
                      onChange={(assessmentNote) => update((previous) => patchSection(previous, section.id, { assessmentNote }))}
                    />
                  </LinkBlock>
                </div>

                {open && (
                  <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(200px,1fr))] pt-1">
                    <TextField
                      label={t('rps.plan.objectives')}
                      value={details.objectives ?? ''}
                      multiline
                      rows={2}
                      onChange={(objectives) => patchDetails({ objectives })}
                      className="col-span-full"
                    />
                    <TextField
                      label={t('rps.plan.indicator')}
                      value={details.learningIndicator ?? ''}
                      multiline
                      rows={2}
                      onChange={(learningIndicator) => patchDetails({ learningIndicator })}
                      className="col-span-full"
                    />
                    <TextField
                      label={t('rps.plan.activity')}
                      value={section.learningActivity}
                      onChange={(learningActivity) => update((previous) => patchSection(previous, section.id, { learningActivity }))}
                    />
                    <TextField
                      label={t('rps.plan.material')}
                      value={details.learningMaterial ?? ''}
                      onChange={(learningMaterial) => patchDetails({ learningMaterial })}
                    />
                    <TextField
                      label={t('rps.plan.duration')}
                      value={details.duration ?? ''}
                      placeholder={t('rps.plan.durationPlaceholder')}
                      onChange={(duration) => patchDetails({ duration })}
                    />
                    <TextField
                      label={t('rps.plan.sync')}
                      value={details.synchronousMethod ?? ''}
                      onChange={(synchronousMethod) => patchDetails({ synchronousMethod })}
                    />
                    <TextField
                      label={t('rps.plan.async')}
                      value={details.asynchronousMethod ?? ''}
                      onChange={(asynchronousMethod) => patchDetails({ asynchronousMethod })}
                    />
                    <TextField
                      label={t('rps.plan.assessmentMethod')}
                      value={details.assessmentMethod ?? ''}
                      onChange={(assessmentMethod) => patchDetails({ assessmentMethod })}
                    />
                    <NumberField
                      label={t('rps.plan.assessmentWeight')}
                      value={details.assessmentWeight}
                      onChange={(assessmentWeight) => patchDetails({ assessmentWeight })}
                    />
                    <TextField
                      label={t('rps.plan.references')}
                      value={details.references ?? ''}
                      multiline
                      rows={2}
                      onChange={(references) => patchDetails({ references })}
                      className="col-span-full"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <PlanMatrix plan={plan} sections={sections} onToggle={toggle} />
      )}

      <AnimatedModal
        open={generateOpen}
        onBackdropClick={() => setGenerateOpen(false)}
        ariaLabel={t('rps.plan.generateModalTitle')}
        panelClassName="w-full max-w-2xl rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        <div className="flex flex-col max-h-[82vh]">
          <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-ink)]">
                {t('rps.plan.generateModalTitle')}
              </h2>
              {courseTerm && (
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('rps.plan.generateModalSubtitle', {
                    term: courseTerm.name,
                    start: courseTerm.startDate,
                    end: courseTerm.endDate,
                  })}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setGenerateOpen(false)}
              aria-label={t('calendar.modal.cancel')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-3">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-ink-3)]">
                  <th className="py-2 pr-2 w-8" />
                  <th className="py-2 pr-3">{t('rps.plan.colWeek')}</th>
                  <th className="py-2 pr-3">{t('rps.plan.genColCurrent')}</th>
                  <th className="py-2 pr-3">{t('rps.plan.genColProposed')}</th>
                  <th className="py-2">{t('rps.plan.genColNote')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]/70">
                {generatedRows.map((row) => {
                  const canSelect = Boolean(row.proposedDate && !row.dateManual && !row.noFreeDay);
                  const checked = selectedRowIds.has(row.sectionId);
                  let noteText = t('rps.plan.genReason.anchor');
                  if (row.reasonKind === 'manual') noteText = t('rps.plan.genReason.manual');
                  else if (row.reasonKind === 'holiday_shift')
                    noteText = t('rps.plan.genReason.holidayShift', {
                      holiday: row.reasonLabel || '',
                    });
                  else if (row.reasonKind === 'exam_period')
                    noteText = t('rps.plan.genReason.examPeriod', {
                      label: row.reasonLabel || '',
                    });
                  else if (row.reasonKind === 'no_free_day')
                    noteText = t('rps.plan.genReason.noFreeDay', {
                      holiday: row.reasonLabel || '',
                    });

                  return (
                    <tr key={row.sectionId} className="hover:bg-[var(--bg-surface-2)]/40">
                      <td className="py-2 pr-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!canSelect}
                          onChange={() => toggleGeneratedRow(row.sectionId)}
                          aria-label={t('rps.weekShort', { week: row.week })}
                          className="rounded border-[var(--border-strong)] accent-[var(--brand-action)]"
                        />
                      </td>
                      <td className="py-2 pr-3 font-semibold font-mono-tabular text-[var(--text-ink)] whitespace-nowrap">
                        {t('rps.weekShort', { week: row.week })}
                      </td>
                      <td className="py-2 pr-3 font-mono-tabular text-[var(--text-ink-3)] whitespace-nowrap">
                        {row.currentDate || '—'}
                      </td>
                      <td className="py-2 pr-3 font-mono-tabular font-semibold whitespace-nowrap">
                        {row.noFreeDay ? (
                          <span className="text-[var(--semantic-danger)]">—</span>
                        ) : (
                          <span
                            className={
                              row.proposedDate !== row.currentDate
                                ? 'text-[var(--brand-text)]'
                                : 'text-[var(--text-ink-2)]'
                            }
                          >
                            {row.proposedDate || '—'}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-[var(--text-ink-2)]">
                        <span className="inline-flex items-center gap-1">
                          {row.reasonKind === 'manual' && (
                            <Lock className="w-3 h-3 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                          )}
                          {(row.reasonKind === 'holiday_shift' || row.reasonKind === 'no_free_day') && (
                            <AlertTriangle
                              className={`w-3 h-3 shrink-0 ${
                                row.reasonKind === 'no_free_day'
                                  ? 'text-[var(--semantic-danger)]'
                                  : 'text-[var(--semantic-warning)]'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          {noteText}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40">
            <button
              type="button"
              onClick={acceptAllGenerated}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
            >
              <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
              {t('rps.plan.genSelectAll')}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGenerateOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('calendar.modal.cancel')}
              </button>
              <button
                type="button"
                disabled={selectedRowIds.size === 0}
                onClick={applyGenerated}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {t('rps.plan.genApply', { count: selectedRowIds.size })}
              </button>
            </div>
          </div>
        </div>
      </AnimatedModal>

      <LessonPlanModal
        open={lessonPlanSection !== null}
        onClose={() => setLessonPlanSection(null)}
        course={course}
        section={lessonPlanSection}
        fallbackWeek={lessonPlanSection?.week ?? 1}
        fallbackTitle={lessonPlanSection?.title ?? ''}
      />
    </div>
  );
};

interface PlanMatrixProps {
  plan: RpsPlan;
  sections: CourseSection[];
  onToggle: (sectionId: string, kind: RpsLinkKind, code: string) => void;
}

interface MatrixColumn {
  key: string;
  kind: RpsLinkKind;
  code: string;
  label: string;
  group: string;
  title: string;
}

const LinkBlock: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0 space-y-1.5">
    <p className="text-[11px] font-semibold text-[var(--text-ink-2)]">{label}</p>
    {children}
  </div>
);

const PlanMatrix: React.FC<PlanMatrixProps> = ({ plan, sections, onToggle }) => {
  const { t } = useI18n();

  const columns = useMemo<MatrixColumn[]>(() => {
    const out: MatrixColumn[] = [];
    for (const cpmk of plan.cpmkOutcomes) {
      out.push({ key: `c:${cpmk.code}`, kind: 'cpmk', code: cpmk.code, label: cpmk.code, group: cpmk.code, title: cpmk.description });
      for (const sub of plan.subCpmkOutcomes.filter((item) => item.cpmkCode === cpmk.code)) {
        out.push({ key: `s:${sub.code}`, kind: 'subCpmk', code: sub.code, label: sub.code, group: cpmk.code, title: sub.description });
      }
    }
    for (const asm of plan.assessmentComponents) {
      out.push({
        key: `a:${asm.code}`,
        kind: 'assessment',
        code: asm.code,
        label: asm.code,
        group: t('rps.plan.colAssessment'),
        title: asm.title,
      });
    }
    return out;
  }, [plan.cpmkOutcomes, plan.subCpmkOutcomes, plan.assessmentComponents, t]);

  if (columns.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-ink-3)]">
        {t('rps.plan.matrixEmpty')}
      </p>
    );
  }

  const groups: { name: string; span: number }[] = [];
  for (const column of columns) {
    const last = groups[groups.length - 1];
    if (last && last.name === column.group) last.span += 1;
    else groups.push({ name: column.group, span: 1 });
  }

  return (
    <ScrollFade className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <table className="border-separate border-spacing-0 text-[12px]" data-rps-matrix="">
        <thead>
          <tr>
            <th
              rowSpan={2}
              className="sticky left-0 z-10 bg-[var(--bg-surface-2)] border-b border-r border-[var(--border-subtle)] px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-ink-2)] min-w-[168px] w-[168px]"
            >
              {t('rps.plan.colWeek')}
            </th>
            {groups.map((group, index) => (
              <th
                key={`${group.name}-${index}`}
                colSpan={group.span}
                className="bg-[var(--bg-surface-2)] border-b border-l border-[var(--border-subtle)] px-2 py-1 text-center text-[11px] font-semibold text-[var(--text-ink-2)]"
              >
                {group.name}
              </th>
            ))}
          </tr>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                title={column.title || column.code}
                className="bg-[var(--bg-surface-2)] border-b border-l border-[var(--border-subtle)] px-2 py-1 text-center text-[10.5px] font-medium font-mono-tabular text-[var(--text-ink-3)] min-w-[68px] whitespace-nowrap"
              >
                {column.kind === 'cpmk' ? t('rps.plan.matrixWhole') : column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sections.map((section) => (
            <tr key={section.id}>
              <th
                scope="row"
                className="sticky left-0 z-10 bg-[var(--bg-surface)] border-b border-r border-[var(--border-subtle)] px-3 py-2 text-left font-normal"
              >
                <span className="flex items-baseline gap-2">
                  <span className="font-semibold font-mono-tabular text-[var(--text-ink)] shrink-0">
                    {t('rps.weekShort', { week: section.week })}
                  </span>
                  <span className="text-[var(--text-ink-2)] leading-snug line-clamp-2 break-words">
                    {section.title || t('rps.plan.untitled')}
                  </span>
                </span>
                {section.date && (
                  <span className="block text-[10.5px] font-mono-tabular text-[var(--text-ink-3)] mt-0.5">
                    {section.date}
                  </span>
                )}
              </th>
              {columns.map((column) => {
                const checked = weekHasLink(section, column.kind, column.code);
                return (
                  <td key={column.key} className="border-b border-l border-[var(--border-subtle)] p-0 text-center">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={t('rps.plan.matrixCellAria', { week: section.week, code: column.code })}
                      onClick={() => onToggle(section.id, column.kind, column.code)}
                      className={`w-full h-9 transition-colors ${
                        checked
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-bold'
                          : 'text-transparent hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      ✓
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollFade>
  );
};
