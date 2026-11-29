import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GraduationCap,
  Lock,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import {
  CourseGradebookLedger,
  INDONESIAN_GRADE_SCALE,
  ResolvedGradebookColumn,
  UNMAPPED_COMPONENT_CODE,
} from '../../shared/gradebook';
import { useT } from '../../i18n';
import { EmptyState } from '../states';

interface GradebookStudentViewProps {
  course: Course;
  ledger: CourseGradebookLedger;
  onOpenAssignment: (assignmentId: string) => void;
}

export const GradebookStudentView: React.FC<GradebookStudentViewProps> = ({
  course,
  ledger,
  onOpenAssignment,
}) => {
  const t = useT();
  const [scaleOpen, setScaleOpen] = useState(false);

  const row = ledger.rows[0];
  const publishedGroups = ledger.groups.filter((g) => g.columns.length > 0);

  const sourceLabel = (col: ResolvedGradebookColumn): string => {
    switch (col.sourceType) {
      case 'assignment':
        return t('gradebook.source.assignment');
      case 'live_session':
        return t('gradebook.source.live_session');
      case 'attendance':
        return t('gradebook.source.attendance');
      default:
        return t('gradebook.source.manual');
    }
  };

  return (
    <div className="space-y-5">
      {/* Privacy Notice when grades exist but are not yet published */}
      {row?.hasHiddenGraded && (
        <div
          role="status"
          className="rounded-xl border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-tint)] px-4 py-3 flex items-start gap-2.5 text-xs"
        >
          <Lock className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[var(--text-ink)]">{t('courseGrades.hiddenTitle')}</p>
            <p className="text-[var(--text-ink-2)] mt-0.5">{t('courseGrades.hiddenDesc')}</p>
          </div>
        </div>
      )}

      {/* Published Summary Strip — single elevation, crisp tabular numerals */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('courseGrades.published')}
              </p>
              {row && row.finalPercentage !== null ? (
                <div className="flex items-baseline gap-3 mt-1 font-mono tabular-nums">
                  <span className="text-3xl font-semibold text-[var(--text-ink)]">
                    {row.finalPercentage}%
                  </span>
                  <span className="text-xl font-semibold text-[var(--brand-text)]">
                    {row.letterGrade}
                  </span>
                  {row.mutu !== null && (
                    <span className="text-xs text-[var(--text-ink-3)]">
                      {t('gradebook.mutuShort', { mutu: row.mutu.toFixed(2) })}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-base font-medium text-[var(--text-ink-2)] mt-1">
                  {t('courseGrades.awaitingRelease')}
                </p>
              )}
            </div>

            {ledger.calculationMode === 'rps_weighted' && (
              <div className="border-l border-[var(--border-subtle)] pl-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('gradebook.student.weightCovered')}
                </p>
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
                  {row ? row.coveredWeightPct : 0}%{' '}
                  <span className="text-xs font-normal text-[var(--text-ink-3)]">
                    / {ledger.configuredWeightPct}%
                  </span>
                </p>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setScaleOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] self-start md:self-center"
          >
            <span>{t('gradebook.scale.toggle')}</span>
            {scaleOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Component Weight Breakdown Line (unboxed typographic separators) */}
        {ledger.calculationMode === 'rps_weighted' && ledger.components.length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-ink-2)]">
            <span className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
              {t('gradebook.rpsWeightsLabel')}
            </span>
            {ledger.components.map((comp, idx) => {
              const sub = row?.componentSubtotals[comp.code];
              return (
                <span key={comp.code} className="inline-flex items-center gap-1.5 tabular-nums">
                  {idx > 0 && <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>}
                  <span className="font-medium text-[var(--text-ink)]">{comp.title}</span>
                  <span className="font-mono text-[var(--text-ink-3)]">{comp.weight ?? 0}%</span>
                  {sub?.percentage !== null && sub?.percentage !== undefined && (
                    <span className="font-mono text-[var(--brand-text)] font-medium">
                      ({sub.percentage}%)
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {/* Collapsible Indonesian University Scale Reference */}
        {scaleOpen && (
          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)]">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)] mb-2">
              {t('gradebook.scale.heading')}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-xs font-mono tabular-nums">
              {INDONESIAN_GRADE_SCALE.map((tier) => (
                <div
                  key={tier.letter}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-center"
                >
                  <div className="font-semibold text-[var(--text-ink)]">{tier.letter}</div>
                  <div className="text-[11px] text-[var(--text-ink-2)]">
                    {tier.minPct > 0 ? `≥ ${tier.minPct}` : '< 55'}
                  </div>
                  <div className="text-[10px] text-[var(--text-ink-3)]">{tier.mutu.toFixed(1)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Published Items Ledger */}
      {publishedGroups.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title={t('gradebook.student.emptyTitle')}
          description={t('gradebook.student.emptyDesc', { course: course.title })}
        />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">{t('gradebook.col.item')}</th>
                  <th className="py-2.5 px-3 font-medium">{t('gradebook.col.source')}</th>
                  <th className="py-2.5 px-3 font-medium text-right">{t('courseGrades.colScore')}</th>
                  <th className="py-2.5 px-4 font-medium">{t('courseGrades.colFeedback')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {publishedGroups.map((group) => {
                  const sub =
                    !group.isUnmapped && row
                      ? row.componentSubtotals[group.code]
                      : undefined;
                  return (
                    <React.Fragment key={group.code}>
                      {/* Component Group Sub-header Row */}
                      <tr className="bg-[var(--bg-surface-2)]/60">
                        <td
                          colSpan={4}
                          className="py-2 px-4 text-[11px] font-semibold text-[var(--text-ink-2)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              {group.code === UNMAPPED_COMPONENT_CODE
                                ? t('gradebook.unmapped')
                                : group.title}
                              {group.weight > 0 && (
                                <span className="font-mono text-[var(--text-ink-3)] font-normal ml-2">
                                  {t('gradebook.weightLabel', { weight: group.weight })}
                                </span>
                              )}
                            </span>
                            {sub && sub.percentage !== null && (
                              <span className="font-mono tabular-nums text-[var(--text-ink)]">
                                {sub.percentage}% ({sub.earnedPoints}/{sub.possiblePoints})
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {group.columns.map((col) => {
                        const cell = row?.cellsByColumnId[col.id];
                        const clickable = col.sourceType === 'assignment' && Boolean(col.sourceId);
                        const pct =
                          cell && cell.score !== null && col.maxPoints > 0
                            ? Math.round((cell.score / col.maxPoints) * 1000) / 10
                            : null;
                        return (
                          <tr
                            key={col.id}
                            onClick={
                              clickable ? () => onOpenAssignment(col.sourceId!) : undefined
                            }
                            className={`h-10 ${
                              clickable ? 'hover:bg-[var(--bg-surface-2)] cursor-pointer' : ''
                            }`}
                          >
                            <td className="py-2 px-4">
                              <span className="font-medium text-[var(--text-ink)]">
                                {col.title}
                              </span>
                              {!col.includeInTotal && (
                                <span className="ml-2 text-[11px] text-[var(--text-ink-3)]">
                                  · {t('gradebook.excludedShort')}
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[var(--text-ink-3)]">
                              {sourceLabel(col)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              {cell?.status === 'excused' ? (
                                <span className="text-[var(--text-ink-3)] font-sans">
                                  {t('gradebook.status.excused')}
                                </span>
                              ) : cell && cell.published && cell.score !== null ? (
                                <span>
                                  <span className="font-semibold text-[var(--text-ink)]">
                                    {cell.score}
                                  </span>
                                  <span className="text-[var(--text-ink-3)]">
                                    {' '}
                                    / {col.maxPoints}
                                  </span>
                                  {pct !== null && (
                                    <span className="text-[var(--text-ink-3)] ml-1.5">
                                      ({pct}%)
                                    </span>
                                  )}
                                </span>
                              ) : cell?.needsGrading ? (
                                <span className="inline-flex items-center gap-1 text-[var(--text-ink-3)] font-sans">
                                  <Clock className="w-3 h-3" aria-hidden="true" />
                                  {t('courseGrades.hiddenUntilReleased')}
                                </span>
                              ) : cell?.status === 'missing' ? (
                                <span className="text-[var(--semantic-danger)] font-sans font-medium">
                                  {t('gradebook.status.missing')}
                                </span>
                              ) : (
                                <span className="text-[var(--text-ink-3)]">—</span>
                              )}
                            </td>
                            <td className="py-2 px-4 whitespace-nowrap">
                              {cell?.published && cell.hasFeedback ? (
                                cell.feedbackActedOn ? (
                                  <span className="text-[var(--semantic-success)] font-medium inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {t('courseGrades.readActed')}
                                  </span>
                                ) : cell.feedbackReadAt ? (
                                  <span className="text-[var(--brand-text)]">
                                    {t('courseGrades.read')}
                                  </span>
                                ) : (
                                  <span className="text-[var(--semantic-warning)] font-medium">
                                    {t('courseGrades.unread')}
                                  </span>
                                )
                              ) : (
                                <span className="text-[var(--text-ink-3)]">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
