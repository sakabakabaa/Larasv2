import React, { useEffect, useState } from 'react';
import { Plus, SlidersHorizontal, Sparkles, Upload, X } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { Course, CourseSection } from '../../types/lms';
import { TERM_EXPLANATION_KEYS } from '../../shared/navigation';
import { api, generateRequestId, unwrapResult } from '../../data/api';
import { useT } from '../../i18n';
import { AnimatedAccordion, AnimatedModal } from '../motion';

interface CourseRpsModalProps {
  course: Course;
  open: boolean;
  onClose: () => void;
}

export const CourseRpsModal: React.FC<CourseRpsModalProps> = ({ course, open, onClose }) => {
  const { role, updateCourseRPS, resolveCourseRpsDiff, updateCourseAILimits, pushToast } = useLMS();
  const t = useT();

  const [importSyllabusOpen, setImportSyllabusOpen] = useState(false);
  const [importSyllabusText, setImportSyllabusText] = useState('');
  const [rpsDiffChanges, setRpsDiffChanges] = useState<
    { id: string; before?: CourseSection; after?: CourseSection }[]
  >([]);
  const [rpsProposedSections, setRpsProposedSections] = useState<CourseSection[]>([]);
  const [rpsDecisions, setRpsDecisions] = useState<Record<string, 'accept' | 'reject'>>({});
  const [coverageRows, setCoverageRows] = useState<
    | {
        code: string;
        cplCode: string;
        description: string;
        assessed: boolean;
        sections: { id: string; week: number; assessmentNote: string }[];
      }[]
    | null
  >(null);
  const [aiSyllabusBusy, setAiSyllabusBusy] = useState(false);
  const [aiSyllabusDraft, setAiSyllabusDraft] = useState<string | null>(null);
  const [aiSyllabusSources, setAiSyllabusSources] = useState<{ fileId: string; fileName: string }[]>([]);
  const [addingWeek, setAddingWeek] = useState(false);
  const [weekTitle, setWeekTitle] = useState('');
  const [weekTopic, setWeekTopic] = useState('');
  const [weekGoal, setWeekGoal] = useState(course.cpmkOutcomes[0]?.code ?? 'Goal-1');

  useEffect(() => {
    if (!open || role !== 'dosen') return;
    let cancelled = false;
    api.courses
      .getRpsCoverage(course.id)
      .then((res) => {
        if (!cancelled) setCoverageRows(res.ok ? res.data.coverage : null);
      })
      .catch(() => {
        if (!cancelled) setCoverageRows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, role, course.id, course.sections]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (role !== 'dosen') return null;

  const handleImportSyllabus = () => {
    if (!importSyllabusText.trim()) return;
    const lines = importSyllabusText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const imported: CourseSection[] = lines.map((line, i) => {
      const [titlePart, topicPart] = line.split('|').map((s) => s.trim());
      return {
        id: `sec-imp-${Date.now()}-${i}`,
        week: course.sections.length + i + 1,
        title: titlePart || `Week ${course.sections.length + i + 1}`,
        topic: topicPart || 'Imported from course outline',
        cpmkCodes: [course.cpmkOutcomes[0]?.code ?? 'Goal-1'],
        learningActivity: 'Live class & guided exercise',
        assessmentNote: 'Quick check-in',
      };
    });
    updateCourseRPS(course.id, [...course.sections, ...imported]);
    setImportSyllabusOpen(false);
    setImportSyllabusText('');
  };

  const handlePreviewRpsDiff = async () => {
    if (!importSyllabusText.trim()) return;
    const lines = importSyllabusText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const nextSections = [...course.sections];
    lines.forEach((line, i) => {
      const [titlePart, topicPart, assessPart] = line.split('|').map((s) => s.trim());
      if (i < nextSections.length) {
        nextSections[i] = {
          ...nextSections[i],
          title: titlePart || nextSections[i].title,
          topic: topicPart || nextSections[i].topic,
          ...(assessPart !== undefined ? { assessmentNote: assessPart } : {}),
        };
      } else {
        nextSections.push({
          id: `sec-diff-${Date.now()}-${i}`,
          week: nextSections.length + 1,
          title: titlePart || `Week ${nextSections.length + 1}`,
          topic: topicPart || 'Proposed update',
          cpmkCodes: [course.cpmkOutcomes[0]?.code ?? 'Goal-1'],
          learningActivity: 'Live class & guided exercise',
          assessmentNote: assessPart ?? 'Quick check-in',
        });
      }
    });
    try {
      const data = unwrapResult(
        await api.courses.diffRps(course.id, nextSections, generateRequestId())
      );
      setRpsProposedSections(nextSections);
      setRpsDiffChanges(data.changes);
      setRpsDecisions(Object.fromEntries(data.changes.map((c) => [c.id, 'accept'])));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('courseOv.diffFailed'), 'error');
    }
  };

  const handleApplyRpsDiff = async () => {
    const applied = await resolveCourseRpsDiff(course.id, rpsProposedSections, rpsDecisions);
    if (applied) {
      setRpsDiffChanges([]);
      setRpsProposedSections([]);
      setRpsDecisions({});
      setImportSyllabusOpen(false);
      setImportSyllabusText('');
    }
  };

  const handleAddSyllabusSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!weekTitle.trim()) return;
    const nextWeek = course.sections.length + 1;
    const nextSec: CourseSection = {
      id: `sec-${Date.now()}`,
      week: nextWeek,
      title: weekTitle.trim(),
      topic: weekTopic.trim() || 'Core reading and class practice',
      cpmkCodes: [weekGoal],
      learningActivity: 'Interactive live session',
      assessmentNote: 'Quiz / Discussion',
    };
    updateCourseRPS(course.id, [...course.sections, nextSec]);
    setAddingWeek(false);
    setWeekTitle('');
    setWeekTopic('');
  };

  const handleAiEditSyllabus = async () => {
    setAiSyllabusBusy(true);
    setAiSyllabusDraft(null);
    setAiSyllabusSources([]);
    try {
      const data = unwrapResult(
        await api.ai.fileSuggestions(
          {
            courseId: course.id,
            mode: 'rps',
          },
          generateRequestId()
        )
      );
      setAiSyllabusDraft(data.output);
      setAiSyllabusSources(data.sources ?? []);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('courseOv.aiFailed'), 'error');
    } finally {
      setAiSyllabusBusy(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabel={t('courseOv.rpsTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-3xl w-full max-h-[86vh] flex flex-col overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h2
              className="text-base font-bold text-[var(--text-ink)] tracking-tight truncate"
              title={t(TERM_EXPLANATION_KEYS.RPS)}
            >
              {t('courseOv.rpsTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] truncate">
              {t('courseOv.summary', {
                topics: course.sections.length,
                cpmk: course.cpmkOutcomes.length,
                status: course.studentAILimits.enabled
                  ? t('courseOv.active')
                  : t('courseOv.inactive'),
              })}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)] shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-6 overflow-y-auto space-y-5">
        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportSyllabusOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t('courseOv.importOutline')}</span>
          </button>
          <button
            type="button"
            disabled={aiSyllabusBusy}
            onClick={handleAiEditSyllabus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)] hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{aiSyllabusBusy ? t('courseOv.drafting') : t('courseOv.aiSuggestions')}</span>
          </button>
          <button
            type="button"
            onClick={() => setAddingWeek((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('courseOv.addWeek')}</span>
          </button>
        </div>

        <AnimatedAccordion open={importSyllabusOpen}>
          <div className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
            <label className="block text-xs font-semibold text-[var(--text-ink-2)]">
              {t('courseOv.importLabel')}
            </label>
            <textarea
              rows={3}
              value={importSyllabusText}
              onChange={(e) => setImportSyllabusText(e.target.value)}
              placeholder={
                'Einkaufen & Dativ | Artikel, Mengenangaben & Dialog | Grammatik-Quiz\nGesundheit & Arzttermin | Modalverben & Körperteile'
              }
              className="w-full px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportSyllabusOpen(false);
                  setRpsDiffChanges([]);
                }}
                className="px-3 py-1.5 rounded-lg text-xs text-[var(--text-ink-3)] hover:bg-[var(--bg-surface)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handlePreviewRpsDiff}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]"
              >
                {t('courseOv.previewDiff')}
              </button>
              <button
                type="button"
                onClick={handleImportSyllabus}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white"
              >
                {t('courseOv.import')}
              </button>
            </div>

            {rpsDiffChanges.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                <p className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('courseOv.reviewDiff', { count: rpsDiffChanges.length })}
                </p>
                {rpsDiffChanges.map((change) => (
                  <div
                    key={change.id}
                    className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text-ink)] truncate">
                        {change.after
                          ? `${t('courseOv.weekShort', { week: change.after.week })}: ${change.after.title}`
                          : t('courseOv.removeChange', { title: change.before?.title ?? '' })}
                      </p>
                      {change.before && change.after && (
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {t('courseOv.was', {
                            title: change.before.title,
                            topic: change.before.topic,
                          })}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setRpsDecisions((prev) => ({ ...prev, [change.id]: 'accept' }))
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                          rpsDecisions[change.id] === 'accept'
                            ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-ink-3)]'
                        }`}
                      >
                        {t('courseOv.accept')}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRpsDecisions((prev) => ({ ...prev, [change.id]: 'reject' }))
                        }
                        className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                          rpsDecisions[change.id] === 'reject'
                            ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-ink-3)]'
                        }`}
                      >
                        {t('courseOv.reject')}
                      </button>
                    </div>
                  </div>
                ))}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleApplyRpsDiff}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white"
                  >
                    {t('courseOv.applyDecisions')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </AnimatedAccordion>

        <AnimatedAccordion open={addingWeek}>
          <form
            onSubmit={handleAddSyllabusSection}
            className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-4 gap-2.5"
          >
            <input
              required
              value={weekTitle}
              onChange={(e) => setWeekTitle(e.target.value)}
              placeholder={t('courseOv.weekTitlePlaceholder')}
              className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            />
            <input
              value={weekTopic}
              onChange={(e) => setWeekTopic(e.target.value)}
              placeholder={t('courseOv.keyConceptsPlaceholder')}
              className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            />
            <select
              value={weekGoal}
              onChange={(e) => setWeekGoal(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            >
              {course.cpmkOutcomes.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.code}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white"
              >
                {t('common.save')}
              </button>
              <button
                type="button"
                onClick={() => setAddingWeek(false)}
                className="px-2.5 py-2 rounded-lg text-xs text-[var(--text-ink-3)]"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        </AnimatedAccordion>

        {aiSyllabusDraft && (
          <div className="p-4 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--brand-900)]">
                {t('courseOv.aiSuggestionsTitle')}
              </span>
              <button
                type="button"
                onClick={() => setAiSyllabusDraft(null)}
                className="text-xs font-semibold text-[var(--brand-text)]"
              >
                {t('common.close')}
              </button>
            </div>
            <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
              {aiSyllabusDraft}
            </p>
            {aiSyllabusSources.length > 0 && (
              <p className="text-[11px] text-[var(--text-ink-3)] pt-1 border-t border-[var(--border-subtle)]">
                {t('courseOv.sources', {
                  files: aiSyllabusSources.map((s) => s.fileName).join(', '),
                })}
              </p>
            )}
          </div>
        )}

        {/* CPL / CPMK Assessment Mapping */}
        <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
          <table className="w-full text-left text-xs">
            <caption className="px-3 py-2 text-left font-semibold text-[var(--text-ink-2)]">
              {t('courseOv.mappingCaption')}{' '}
              <abbr title={t(TERM_EXPLANATION_KEYS.CPL)} className="underline decoration-dotted cursor-help">
                CPL
              </abbr>{' '}
              /{' '}
              <abbr title={t(TERM_EXPLANATION_KEYS.CPMK)} className="underline decoration-dotted cursor-help">
                CPMK
              </abbr>
            </caption>
            <thead className="bg-[var(--bg-canvas)] text-[var(--text-ink-3)]">
              <tr>
                <th className="px-3 py-2" title={t(TERM_EXPLANATION_KEYS.CPMK)}>
                  CPMK
                </th>
                <th className="px-3 py-2" title={t(TERM_EXPLANATION_KEYS.CPL)}>
                  CPL
                </th>
                <th className="px-3 py-2">{t('courseOv.weeks')}</th>
                <th className="px-3 py-2">{t('courseOv.coverage')}</th>
              </tr>
            </thead>
            <tbody>
              {(
                coverageRows ??
                course.cpmkOutcomes.map((outcome) => {
                  const linked = course.sections.filter(
                    (section) =>
                      outcome.linkedSectionIds.includes(section.id) ||
                      section.cpmkCodes?.includes(outcome.code)
                  );
                  return {
                    code: outcome.code,
                    cplCode: outcome.cplCode,
                    description: outcome.description,
                    assessed: linked.some((section) => Boolean(section.assessmentNote?.trim())),
                    sections: linked.map((section) => ({
                      id: section.id,
                      week: section.week,
                      assessmentNote: section.assessmentNote,
                    })),
                  };
                })
              ).map((row) => (
                <tr key={row.code} className="border-t border-[var(--border-subtle)]">
                  <th className="px-3 py-2 font-medium">{row.code}</th>
                  <td className="px-3 py-2">{row.cplCode}</td>
                  <td className="px-3 py-2 font-mono-tabular">
                    {row.sections.length > 0
                      ? row.sections.map((s) => t('courseOv.weekShort', { week: s.week })).join(', ')
                      : '-'}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`text-[11px] font-semibold ${
                        row.assessed
                          ? 'text-[var(--semantic-success)]'
                          : 'text-[var(--semantic-warning)]'
                      }`}
                    >
                      {row.assessed ? t('courseOv.assessed') : t('courseOv.noAssessment')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Weekly Outline List */}
        <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 px-4">
          {course.sections.map((sec) => (
            <div
              key={sec.id}
              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span className="font-mono-tabular font-bold text-[var(--brand-text)] shrink-0">
                  {t('courseOv.weekShort', { week: sec.week })}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--text-ink)]">{sec.title}</p>
                  <p className="text-[var(--text-ink-3)] mt-0.5">{sec.topic}</p>
                </div>
              </div>
              <span className="text-[11px] font-medium text-[var(--text-ink-3)] shrink-0">
                {sec.learningActivity}
              </span>
            </div>
          ))}
        </div>

        {/* Student AI Helper Settings */}
        <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[var(--text-ink)]">{t('courseOv.aiLimitsTitle')}</p>
            <p className="text-[11px] text-[var(--text-ink-3)]">{t('courseOv.aiLimitsDesc')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 text-xs">
            <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={course.studentAILimits.enabled}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    enabled: e.target.checked,
                  })
                }
                className="rounded text-[var(--brand-text)]"
              />
              {t('courseOv.enabled')}
            </label>
            {(['assistant', 'practice'] as const).map((feature) => (
              <label
                key={feature}
                className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={(course.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes(
                    feature
                  )}
                  onChange={(e) => {
                    const current = course.studentAILimits.allowedFeatures ?? [
                      'assistant',
                      'practice',
                    ];
                    const allowedFeatures = e.target.checked
                      ? [...new Set([...current, feature])]
                      : current.filter((item) => item !== feature);
                    updateCourseAILimits(course.id, {
                      ...course.studentAILimits,
                      allowedFeatures,
                    });
                  }}
                  className="rounded text-[var(--brand-text)]"
                />
                {feature === 'assistant'
                  ? t('courseOv.featureAssistant')
                  : t('courseOv.featurePractice')}
              </label>
            ))}
            <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={course.studentAILimits.hintsOnly}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    hintsOnly: e.target.checked,
                  })
                }
                className="rounded text-[var(--brand-text)]"
              />
              {t('courseOv.hintsOnly')}
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--text-ink-2)]">
              {t('courseOv.dailyCap')}
              <input
                type="number"
                min={1}
                max={50}
                value={course.studentAILimits.dailyMessageLimit}
                onChange={(e) =>
                  updateCourseAILimits(course.id, {
                    ...course.studentAILimits,
                    dailyMessageLimit: Math.max(1, Number(e.target.value) || 10),
                  })
                }
                className="w-16 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-tabular text-xs"
              />
            </label>
          </div>
        </div>
      </div>
    </AnimatedModal>
  );
};
