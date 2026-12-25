import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  History,
  ListChecks,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type {
  ActivityElement,
  AnnotationSeverity,
  Assignment,
  StudentElementMediaRef,
  Submission,
  TextAnnotation,
} from '../../types/lms';
import { isAiAnnotationAuthor, type ScriptMarkItem } from '../../shared/markedScript';
import {
  getRequiredInteractiveElements,
  scoreInteractiveAssignment,
} from '../../shared/interactiveAssignment';
import { groupIntoActivities } from '../../shared/activities';
import { segmentTextWithAnnotations } from '../../shared/submissionRevisions';
import { formatIsoTimestamp } from '../../utils/formatters';
import { VisualBlocksRenderer } from '../VisualBlocksRenderer';
import { MarkedAnswerScript } from './MarkedAnswerScript';
import { StudentMediaPreview } from './StudentMediaPreview';
import { useT } from '../../i18n';
import { Select } from '../ui/controls';

const ARCHIVED_MARK_CLASS: Record<AnnotationSeverity | 'none', string> = {
  major: 'bg-[var(--semantic-danger-tint)] border-b-2 border-[var(--semantic-danger)]',
  minor: 'bg-[var(--semantic-warning-tint)] border-b-2 border-[var(--semantic-warning)]',
  positive: 'bg-[var(--semantic-success-tint)] border-b-2 border-[var(--semantic-success)]',
  none: '',
};

interface InteractiveSubmissionViewProps {
  assignment: Assignment;
  submission: Submission;
  scriptMarks: ScriptMarkItem[];
  activeMarkId: string | null;
  onSelectMark: (markId: string | null) => void;
  onAddAnnotation: (quote: string, comment: string, severity: AnnotationSeverity) => Promise<void>;
  onUpdateAnnotation: (
    annId: string,
    payload: { quote?: string; comment?: string; severity?: AnnotationSeverity }
  ) => Promise<void>;
  onDeleteAnnotation: (annId: string) => Promise<void>;
  onShowToStudent?: (mark: ScriptMarkItem, show: boolean) => void;
  onReviewAiFinding: (payload: {
    action: 'approve' | 'edit' | 'reject' | 'approve_all';
    findingId?: string;
    editedComment?: string;
  }) => Promise<void>;
  onFocusFeedback: () => void;
  onOpenManualNote: () => void;
  reviewBusy: boolean;
  onApplyAutoScore?: (score: number) => void;
}

export const InteractiveSubmissionView: React.FC<InteractiveSubmissionViewProps> = ({
  assignment,
  submission,
  scriptMarks,
  activeMarkId,
  onSelectMark,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReviewAiFinding,
  onShowToStudent,
  onFocusFeedback,
  onOpenManualNote,
  reviewBusy,
  onApplyAutoScore,
}) => {
  const t = useT();
  const [viewMode, setViewMode] = useState<'structured' | 'mirror'>('structured');
  const latestVersion =
    submission.revisions.length > 0
      ? submission.revisions[submission.revisions.length - 1].version
      : 1;
  const [selectedVersion, setSelectedVersion] = useState<number>(latestVersion);

  // Keep selectedVersion synced when switching submissions
  const effectiveVersion = useMemo(() => {
    if (submission.revisions.some((r) => r.version === selectedVersion)) {
      return selectedVersion;
    }
    return latestVersion;
  }, [latestVersion, selectedVersion, submission.revisions]);

  const activeRevision = useMemo(
    () => submission.revisions.find((r) => r.version === effectiveVersion) ?? null,
    [effectiveVersion, submission.revisions]
  );

  const isLatestRevision = effectiveVersion === latestVersion;
  const activeAnswers: Record<string, unknown> = useMemo(() => {
    if (activeRevision?.elementAnswers) return activeRevision.elementAnswers;
    if (isLatestRevision && submission.elementAnswers) return submission.elementAnswers;
    return {};
  }, [activeRevision, isLatestRevision, submission.elementAnswers]);

  const elements = assignment.elements ?? [];
  const requiredEntries = useMemo(() => getRequiredInteractiveElements(elements), [elements]);
  const scoring = useMemo(
    () => scoreInteractiveAssignment(elements, activeAnswers, assignment.points),
    [activeAnswers, assignment.points, elements]
  );

  const openEndedTextsById = useMemo(() => {
    const map = new Map<string, string>();
    for (const { element } of requiredEntries) {
      if (!scoring.perElement[element.id]?.needsLecturerGrading) continue;
      const ans = activeAnswers[element.id];
      map.set(element.id, typeof ans === 'string' ? ans.trim() : '');
    }
    return map;
  }, [activeAnswers, requiredEntries, scoring.perElement]);

  const primaryWritingElementId = useMemo(() => {
    const openEntries = requiredEntries.filter(
      ({ element }) => scoring.perElement[element.id]?.needsLecturerGrading
    );
    const writingEntry = openEntries.find(({ element }) => element.type === 'writing');
    if (writingEntry) return writingEntry.element.id;
    return openEntries[openEntries.length - 1]?.element.id ?? null;
  }, [requiredEntries, scoring.perElement]);

  const scopeMarksToElement = <T extends { quote: string }>(
    items: T[],
    elementId: string,
    openText: string
  ): T[] => {
    if (!items.length || !openText) return [];
    return items.filter((item) => {
      if (!item.quote) return false;
      if (openText.includes(item.quote)) return true;
      if (elementId !== primaryWritingElementId) return false;
      for (const [otherId, otherText] of openEndedTextsById.entries()) {
        if (otherId !== elementId && otherText && otherText.includes(item.quote)) {
          return false;
        }
      }
      return true;
    });
  };

  const archivedGrade = !isLatestRevision ? activeRevision?.grade : undefined;
  const archivedAnnotations: TextAnnotation[] = archivedGrade?.annotations ?? [];
  const archivedScore = archivedGrade
    ? (archivedGrade.overrideScore ?? archivedGrade.score)
    : undefined;

  const hasMultiPart =
    Array.isArray(assignment.activities) && assignment.activities.length > 0;
  const structuredSections = useMemo(() => {
    if (!hasMultiPart) return [];
    const entryById = new Map(requiredEntries.map((entry) => [entry.element.id, entry]));
    return groupIntoActivities(elements, assignment.activities, { legacy: 'single' })
      .map((group) => ({
        ...group,
        entries: group.elements
          .map((el) => entryById.get(el.id))
          .filter((e): e is NonNullable<typeof e> => Boolean(e)),
      }))
      .filter((group) => group.entries.length > 0);
  }, [assignment.activities, elements, hasMultiPart, requiredEntries]);

  const renderObjectiveAnswer = (element: ActivityElement, answer: unknown) => {
    switch (element.type) {
      case 'mcq': {
        const chosenIdx = typeof answer === 'number' ? answer : -1;
        const correctIdx = element.correctOptionIndex;
        return (
          <div className="space-y-1.5">
            {(element.options ?? []).map((opt, idx) => {
              const isChosen = idx === chosenIdx;
              const isCorrect = idx === correctIdx;
              const letter = String.fromCharCode(65 + idx);
              return (
                <div
                  key={idx}
                  className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    isChosen && isCorrect
                      ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/40 text-[var(--text-ink)] font-medium'
                      : isChosen && !isCorrect
                      ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/40 text-[var(--text-ink)] font-medium'
                      : isCorrect
                      ? 'bg-[var(--semantic-success-tint)]/50 border-[var(--semantic-success)]/30 text-[var(--text-ink-2)]'
                      : 'bg-[var(--bg-surface-2)]/50 border-[var(--border-subtle)] text-[var(--text-ink-3)]'
                  }`}
                >
                  <span className="min-w-0 break-words">
                    <span className="font-mono font-semibold mr-2">{letter}.</span>
                    {opt}
                  </span>
                  <span className="shrink-0 flex items-center gap-1 text-[11px]">
                    {isChosen && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                        {t('gradingQueue.interactive.studentPick')}
                      </span>
                    )}
                    {isCorrect && (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[var(--semantic-success)]"
                        aria-label={t('gradingQueue.interactive.correctKey')}
                      />
                    )}
                    {isChosen && !isCorrect && (
                      <XCircle
                        className="w-3.5 h-3.5 text-[var(--semantic-danger)]"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        );
      }

      case 'gap_fill': {
        const studentGaps = Array.isArray(answer) ? answer.map((v) => String(v ?? '')) : [];
        const expectedGaps = element.gapAnswers ?? [];
        const total = Math.max(studentGaps.length, expectedGaps.length);
        return (
          <div className="space-y-2">
            {element.gapTemplate && (
              <p className="text-xs text-[var(--text-ink-2)] bg-[var(--bg-surface-2)]/60 px-3 py-2 rounded-lg border border-[var(--border-subtle)]">
                {element.gapTemplate}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {Array.from({ length: total }).map((_, idx) => {
                const given = (studentGaps[idx] ?? '').trim();
                const expected = (expectedGaps[idx] ?? '').trim();
                const match =
                  expected.length > 0 && given.toLowerCase() === expected.toLowerCase();
                return (
                  <div
                    key={idx}
                    className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                      match
                        ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/35'
                        : 'bg-[var(--semantic-danger-tint)]/70 border-[var(--semantic-danger)]/35'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[10.5px] text-[var(--text-ink-3)] mr-1.5">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-[var(--text-ink)]">
                        {given || '—'}
                      </span>
                      {expected && !match && (
                        <span className="ml-2 text-[11px] text-[var(--text-ink-2)]">
                          ({t('gradingQueue.interactive.expected')}: {expected})
                        </span>
                      )}
                    </div>
                    {match ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      }

      case 'pair_match': {
        const studentMap =
          answer && typeof answer === 'object' && !Array.isArray(answer)
            ? (answer as Record<string, string>)
            : {};
        return (
          <div className="space-y-1.5">
            {(element.pairs ?? []).map((pair, idx) => {
              const given = (studentMap[pair.left] ?? '').trim();
              const match = given === pair.right;
              return (
                <div
                  key={idx}
                  className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    match
                      ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/35'
                      : 'bg-[var(--semantic-danger-tint)]/70 border-[var(--semantic-danger)]/35'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-[var(--text-ink)]">{pair.left}</span>
                    <span className="text-[var(--text-ink-3)]">→</span>
                    <span className="font-medium text-[var(--text-ink)]">{given || '—'}</span>
                    {!match && (
                      <span className="text-[11px] text-[var(--text-ink-2)]">
                        ({t('gradingQueue.interactive.expected')}: {pair.right})
                      </span>
                    )}
                  </div>
                  {match ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
        );
      }

      case 'sort_list': {
        const studentArr = Array.isArray(answer) ? answer.map((v) => String(v ?? '')) : [];
        const items = element.sortItems ?? [];
        const expectedKeys = (element.answerKeyText ?? '')
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean);
        return (
          <div className="space-y-1.5">
            {items.map((item, idx) => {
              const given = (studentArr[idx] ?? '').trim();
              const expected = expectedKeys[idx] ?? item;
              const match =
                expectedKeys.length > 0
                  ? given.toUpperCase() === expected
                  : given.toLowerCase() === item.toLowerCase();
              return (
                <div
                  key={idx}
                  className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    match
                      ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/35'
                      : 'bg-[var(--semantic-danger-tint)]/70 border-[var(--semantic-danger)]/35'
                  }`}
                >
                  <div className="min-w-0">
                    <span className="font-mono text-[10.5px] text-[var(--text-ink-3)] mr-1.5">
                      {idx + 1}.
                    </span>
                    <span className="text-[var(--text-ink)]">{item}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-semibold text-[var(--text-ink)]">
                      {given || '—'}
                    </span>
                    {!match && expected && (
                      <span className="text-[11px] text-[var(--text-ink-2)]">
                        ({t('gradingQueue.interactive.expected')}: {expected})
                      </span>
                    )}
                    {match ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)]" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case 'multi_select': {
        const chosenSet = new Set(
          Array.isArray(answer)
            ? answer.filter((v): v is number => typeof v === 'number')
            : []
        );
        const correctSet = new Set(element.correctOptionIndices ?? []);
        return (
          <div className="space-y-1.5">
            {(element.options ?? []).map((opt, idx) => {
              const isChosen = chosenSet.has(idx);
              const isCorrect = correctSet.has(idx);
              const letter = String.fromCharCode(65 + idx);
              return (
                <div
                  key={idx}
                  className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    isChosen && isCorrect
                      ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/40 text-[var(--text-ink)] font-medium'
                      : isChosen && !isCorrect
                      ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/40 text-[var(--text-ink)] font-medium'
                      : isCorrect
                      ? 'bg-[var(--semantic-success-tint)]/50 border-[var(--semantic-success)]/30 text-[var(--text-ink-2)]'
                      : 'bg-[var(--bg-surface-2)]/50 border-[var(--border-subtle)] text-[var(--text-ink-3)]'
                  }`}
                >
                  <span className="min-w-0 break-words">
                    <span className="font-mono font-semibold mr-2">{letter}.</span>
                    {opt}
                  </span>
                  <span className="shrink-0 flex items-center gap-1 text-[11px]">
                    {isChosen && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                        {t('gradingQueue.interactive.studentPick')}
                      </span>
                    )}
                    {isCorrect && (
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-[var(--semantic-success)]"
                        aria-label={t('gradingQueue.interactive.correctKey')}
                      />
                    )}
                    {isChosen && !isCorrect && (
                      <XCircle
                        className="w-3.5 h-3.5 text-[var(--semantic-danger)]"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        );
      }

      case 'categorize': {
        const studentMap =
          answer && typeof answer === 'object' && !Array.isArray(answer)
            ? (answer as Record<string, string>)
            : {};
        const catLabels = new Map((element.categories ?? []).map((c) => [c.id, c.label]));
        return (
          <div className="space-y-1.5">
            {(element.categorizeItems ?? []).map((item) => {
              const givenId = studentMap[item.id] ?? '';
              const givenLabel = catLabels.get(givenId) ?? '—';
              const expectedLabel = item.categoryId
                ? (catLabels.get(item.categoryId) ?? '—')
                : '—';
              const match = Boolean(givenId) && givenId === item.categoryId;
              return (
                <div
                  key={item.id}
                  className={`px-3 py-2 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    match
                      ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/35'
                      : 'bg-[var(--semantic-danger-tint)]/70 border-[var(--semantic-danger)]/35'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="font-semibold text-[var(--text-ink)]">{item.text}</span>
                    <span className="text-[var(--text-ink-3)]">→</span>
                    <span className="font-medium text-[var(--text-ink)]">{givenLabel}</span>
                    {!match && (
                      <span className="text-[11px] text-[var(--text-ink-2)]">
                        ({t('gradingQueue.interactive.expected')}: {expectedLabel})
                      </span>
                    )}
                  </div>
                  {match ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0" />
                  )}
                </div>
              );
            })}
          </div>
        );
      }

      case 'hotspot': {
        const click =
          answer && typeof answer === 'object' && !Array.isArray(answer)
            ? (answer as { xPct?: unknown; yPct?: unknown })
            : null;
        const hasCoord =
          click && typeof click.xPct === 'number' && typeof click.yPct === 'number';
        const targets = (element.hotspots ?? []).filter((h) => h.isTarget);
        const hit =
          hasCoord &&
          targets.some((z) => {
            const dx = (click.xPct as number) - z.xPct;
            const dy = (click.yPct as number) - z.yPct;
            const r = Math.max(2, z.radiusPct ?? 8);
            return dx * dx + dy * dy <= r * r;
          });
        return (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-xs">
            <div className="space-y-0.5">
              <p className="font-mono-tabular font-semibold text-[var(--text-ink)]">
                {hasCoord
                  ? `(${Math.round(click.xPct as number)}%, ${Math.round(click.yPct as number)}%)`
                  : t('gradingQueue.interactive.emptyAnswer')}
              </p>
              {targets.length > 0 && (
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('gradingQueue.interactive.expected')}:{' '}
                  {targets.map((z) => `${z.label} (${z.xPct}%, ${z.yPct}%)`).join(', ')}
                </p>
              )}
            </div>
            {hasCoord &&
              (hit ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" />
              ))}
          </div>
        );
      }

      case 'likert_poll': {
        const statements = (element.scaleStatements ?? []).filter((s) => s.trim().length > 0);
        const max = element.scaleMax ?? 5;
        if (statements.length > 0 && Array.isArray(answer)) {
          return (
            <div className="space-y-1.5">
              {statements.map((st, idx) => (
                <div
                  key={idx}
                  className="px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-xs flex items-center justify-between gap-2"
                >
                  <span className="text-[var(--text-ink-2)]">{st}</span>
                  <span className="font-mono-tabular font-semibold text-[var(--brand-text)] shrink-0">
                    {typeof answer[idx] === 'number' ? `${answer[idx]}/${max}` : '—'}
                  </span>
                </div>
              ))}
            </div>
          );
        }
        return (
          <p className="text-xs font-mono-tabular font-semibold text-[var(--brand-text)]">
            {typeof answer === 'number'
              ? `${answer} / ${max}`
              : t('gradingQueue.interactive.emptyAnswer')}
          </p>
        );
      }

      case 'read_confirm':
        return (
          <p className="text-xs font-medium text-[var(--text-ink-2)]">
            {answer === true
              ? t('gradingQueue.interactive.confirmed')
              : t('gradingQueue.interactive.notConfirmed')}
          </p>
        );

      default:
        return null;
    }
  };

  return (
    <div className="divide-y divide-[var(--border-subtle)]/80">
      {/* Toolbar Strip: View Switcher + Revision Switcher + Auto-Score Summary */}
      <div className="px-5 py-3 bg-[var(--bg-surface-2)]/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface-3)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('structured')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                viewMode === 'structured'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
              {t('gradingQueue.interactive.structuredView')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mirror')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                viewMode === 'mirror'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                  : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              {t('gradingQueue.interactive.studentMirror')}
            </button>
          </div>

          {submission.revisions.length > 1 && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink-2)]">
              <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
              <Select
                aria-label={t('gradingQueue.interactive.selectRevisionAria')}
                value={effectiveVersion}
                onChange={(e) => setSelectedVersion(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-ink)]"
              >
                {submission.revisions.map((rev) => (
                  <option key={rev.version} value={rev.version}>
                    Rev #{rev.version} · {formatIsoTimestamp(rev.submittedAt)}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>

        {/* Auto-score summary chips */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
          {scoring.hasAutoGradable && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/25 font-semibold">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              {t('gradingQueue.interactive.autoScoreSummary', {
                earned: scoring.autoScore,
                max: scoring.autoMaxPoints,
              })}
            </span>
          )}
          {scoring.hasOpenEnded && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/25 font-semibold">
              <ClipboardCheck className="w-3 h-3" aria-hidden="true" />
              {t('gradingQueue.interactive.openEndedPending', {
                points: scoring.openEndedMaxPoints,
              })}
            </span>
          )}
          {scoring.isPurelyAutoGradable &&
            scoring.scaledFinalScore !== null &&
            isLatestRevision &&
            onApplyAutoScore && (
              <button
                type="button"
                onClick={() => onApplyAutoScore(scoring.scaledFinalScore!)}
                className="px-2.5 py-1 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold hover:opacity-85 transition-opacity"
              >
                {t('gradingQueue.interactive.applyAutoScore', {
                  score: scoring.scaledFinalScore,
                })}
              </button>
            )}
        </div>
      </div>

      {/* Archived Round Summary Strip (read-only) */}
      {!isLatestRevision && (
        <div className="px-5 py-3 bg-[var(--bg-surface-2)]/80 border-b border-[var(--border-subtle)]/70 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[var(--text-ink)]">
              {t('gradingQueue.interactive.archivedRoundTitle', { version: effectiveVersion })}
            </span>
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-ink)]">
                {archivedScore !== undefined
                  ? t('gradingQueue.interactive.archivedScore', {
                      score: archivedScore,
                      max: assignment.points,
                    })
                  : t('gradingQueue.interactive.archivedNotGraded')}
              </span>
              {archivedAnnotations.length > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold">
                  {t('gradingQueue.interactive.archivedInlineNotes', {
                    count: archivedAnnotations.length,
                  })}
                </span>
              )}
            </div>
          </div>
          {archivedGrade?.feedback?.trim() && (
            <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
              {archivedGrade.feedback}
            </p>
          )}
        </div>
      )}

      {/* Body */}
      {viewMode === 'mirror' ? (
        <div className="p-5 space-y-4">
          <div className="px-3.5 py-2 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] flex items-center gap-2">
            <Eye className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
            <span>{t('gradingQueue.interactive.mirrorNotice')}</span>
          </div>
          <VisualBlocksRenderer
            elements={elements}
            courseId={assignment.courseId}
            answers={activeAnswers}
            readOnly
            showResults
          />
        </div>
      ) : (
        <div className="p-5 space-y-5">
          {(() => {
            const renderQuestionCard = ({
              element,
              questionNumber,
            }: (typeof requiredEntries)[number]) => {
              const breakdown = scoring.perElement[element.id];
              const answer = activeAnswers[element.id];
              const isOpenEnded = Boolean(breakdown?.needsLecturerGrading);
              const isAuto = Boolean(breakdown?.autoGradable);
              const openText = typeof answer === 'string' ? answer.trim() : '';
              const scopedMarks = isLatestRevision
                ? scopeMarksToElement(scriptMarks, element.id, openText)
                : [];
              const scopedArchivedAnnotations = !isLatestRevision
                ? scopeMarksToElement(archivedAnnotations, element.id, openText)
                : [];

              return (
                <div
                  key={element.id}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
                >
                  {/* Question Header */}
                  <div className="px-4 py-3 bg-[var(--bg-surface-2)]/55 border-b border-[var(--border-subtle)]/70 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-mono font-bold text-[var(--brand-text)]">
                          Q{questionNumber}
                        </span>
                        <h3 className="text-xs font-semibold text-[var(--text-ink)]">
                          {element.title}
                        </h3>
                      </div>
                      {element.showGerman && element.instructionDe && (
                        <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                          {element.instructionDe}
                        </p>
                      )}
                      {element.instruction && (
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {element.instruction}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      {isAuto && breakdown && breakdown.max > 0 ? (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold tabular-nums border ${
                            breakdown.earned === breakdown.max
                              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/35'
                              : (breakdown.earned ?? 0) > 0
                              ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/35'
                              : 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/35'
                          }`}
                        >
                          {t('gradingQueue.interactive.autoPoints', {
                            earned: breakdown.earned ?? 0,
                            max: breakdown.max,
                          })}
                        </span>
                      ) : isOpenEnded ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30">
                          {t('gradingQueue.interactive.needsGradingBadge', {
                            max: breakdown?.max ?? element.points ?? 0,
                          })}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Question Answer Body */}
                  <div className="p-4">
                    {element.type === 'file_upload' ? (
                      answer &&
                      typeof answer === 'object' &&
                      !Array.isArray(answer) &&
                      typeof (answer as StudentElementMediaRef).mediaId === 'string' ? (
                        <StudentMediaPreview
                          courseId={assignment.courseId}
                          media={answer as StudentElementMediaRef}
                        />
                      ) : (
                        <p className="text-xs italic text-[var(--text-ink-3)]">
                          {t('gradingQueue.interactive.emptyAnswer')}
                        </p>
                      )
                    ) : isOpenEnded ? (
                      <div className="space-y-3">
                        {openText ? (
                          isLatestRevision ? (
                            <div className="-mx-4 -my-4">
                              <MarkedAnswerScript
                                embedded
                                text={openText}
                                marks={scopedMarks}
                                activeMarkId={activeMarkId}
                                onSelectMark={onSelectMark}
                                onAddAnnotation={onAddAnnotation}
                                onUpdateAnnotation={onUpdateAnnotation}
                                onDeleteAnnotation={onDeleteAnnotation}
                                onReviewAiFinding={onReviewAiFinding}
                                onShowToStudent={onShowToStudent}
                                onFocusFeedback={onFocusFeedback}
                                onOpenManualNote={onOpenManualNote}
                                reviewBusy={reviewBusy}
                              />
                            </div>
                          ) : scopedArchivedAnnotations.length > 0 ? (
                            <div className="space-y-3">
                              <p className="text-sm text-[var(--text-ink)] whitespace-pre-wrap leading-relaxed break-words">
                                {segmentTextWithAnnotations(openText, scopedArchivedAnnotations).map(
                                  (seg, idx) =>
                                    seg.annotation ? (
                                      <mark
                                        key={idx}
                                        title={seg.annotation.comment}
                                        className={`rounded-sm px-0.5 text-[var(--text-ink)] ${
                                          ARCHIVED_MARK_CLASS[seg.annotation.severity ?? 'minor']
                                        }`}
                                      >
                                        {seg.text}
                                      </mark>
                                    ) : (
                                      <React.Fragment key={idx}>{seg.text}</React.Fragment>
                                    )
                                )}
                              </p>
                              <ul className="space-y-1.5 pt-2 border-t border-[var(--border-subtle)]/70">
                                {scopedArchivedAnnotations.map((ann) => (
                                  <li
                                    key={ann.id}
                                    className="text-xs text-[var(--text-ink-2)] bg-[var(--bg-surface-2)]/60 rounded-lg px-3 py-2 border border-[var(--border-subtle)]"
                                  >
                                    <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                                      &ldquo;{ann.quote}&rdquo;
                                    </span>
                                    {ann.author && (
                                      <span className="ml-1.5 text-[10.5px] text-[var(--text-ink-3)]">
                                        ·{' '}
                                        {isAiAnnotationAuthor(ann.author)
                                          ? t('markedScript.source.ai')
                                          : ann.author}
                                      </span>
                                    )}
                                    <p className="mt-0.5 text-[var(--text-ink)]">{ann.comment}</p>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ) : (
                            <p className="text-sm text-[var(--text-ink)] whitespace-pre-wrap leading-relaxed">
                              {openText}
                            </p>
                          )
                        ) : (
                          <p className="text-xs italic text-[var(--text-ink-3)]">
                            {t('gradingQueue.interactive.emptyAnswer')}
                          </p>
                        )}

                        {element.answerKeyText && (
                          <div className="mt-2 p-2.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)]">
                            <span className="font-semibold text-[var(--text-ink)] mr-1.5">
                              {t('gradingQueue.interactive.referenceKey')}:
                            </span>
                            <span>{element.answerKeyText}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      renderObjectiveAnswer(element, answer)
                    )}
                  </div>
                </div>
              );
            };

            if (hasMultiPart && structuredSections.length > 0) {
              return structuredSections.map((section, secIdx) => (
                <div key={section.id} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-bold font-mono-tabular flex items-center justify-center shrink-0">
                        {secIdx + 1}
                      </span>
                      <h2 className="text-xs font-semibold text-[var(--text-ink)] truncate">
                        {section.title || t('builder.activity.label', { n: secIdx + 1 })}
                      </h2>
                    </div>
                    {section.points > 0 && (
                      <span className="text-[11px] font-mono-tabular font-semibold text-[var(--brand-text)] shrink-0">
                        {t('activity.pointsShort', { count: section.points })}
                      </span>
                    )}
                  </div>
                  <div className="space-y-3.5">{section.entries.map(renderQuestionCard)}</div>
                </div>
              ));
            }

            return <div className="space-y-4">{requiredEntries.map(renderQuestionCard)}</div>;
          })()}
        </div>
      )}
    </div>
  );
};
