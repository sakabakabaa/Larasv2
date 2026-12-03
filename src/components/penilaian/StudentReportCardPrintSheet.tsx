import React from 'react';
import { createPortal } from 'react-dom';
import type { Course } from '../../types/lms';
import type { ResolvedStudentRow } from '../../shared/gradebook';
import type { FinalGradeOverrideRecord } from '../../shared/penilaianWorkspace';
import type {
  ReportCardItem,
  StudentReportCardModel,
} from '../../shared/studentReportCard';
import { formatDate, formatDateTime, useI18n, useT } from '../../i18n';

interface StudentReportCardPrintSheetProps {
  course: Course;
  row: ResolvedStudentRow;
  override: FinalGradeOverrideRecord | null;
  model: StudentReportCardModel;
  generatedAt: Date;
}

export const StudentReportCardPrintSheet: React.FC<StudentReportCardPrintSheetProps> = ({
  course,
  row,
  override,
  model,
  generatedAt,
}) => {
  const t = useT();
  const { locale } = useI18n();

  if (typeof document === 'undefined') return null;

  const formattedGeneratedDate = formatDate(generatedAt, locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const formattedOverrideDate = override?.updatedAt
    ? formatDateTime(override.updatedAt, locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const formatItemStatus = (item: ReportCardItem): string => {
    if (item.status === 'excused') return t('penilaian.reportCard.itemStatusExcused');
    if (item.status === 'missing') return t('penilaian.reportCard.itemStatusMissing');
    if (item.status === 'needs_grading') return t('penilaian.reportCard.itemStatusNeedsGrading');
    if (item.status === 'not_graded') return t('penilaian.reportCard.itemStatusNotGraded');
    // Same rule as the drawer: publication is a banner, and only rows that differ get a note.
    if (item.isUnpublished && model.minorityPublication === 'unpublished') {
      return t('penilaian.reportCard.itemStatusUnpublished');
    }
    if (!item.isUnpublished && model.minorityPublication === 'published') {
      return t('penilaian.reportCard.itemPublishedMarker');
    }
    return t('penilaian.reportCard.itemStatusGraded');
  };

  const sheet = (
    <div className="report-card-print-sheet font-sans text-[#111111] bg-white">
      {/* Top document header */}
      <header className="report-card-print-avoid-break pb-4 border-b-2 border-[#111111]">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold tracking-[0.14em] uppercase text-[#555555]">
              LARAS · {t('penilaian.reportCard.eyebrow')}
            </p>
            <h1 className="text-[20px] font-bold text-[#111111] mt-1 leading-tight">
              {row.student.name}
            </h1>
          </div>
          <p className="text-[11px] text-[#444444] tabular-nums shrink-0">
            {t('penilaian.reportCard.generatedOn', { date: formattedGeneratedDate })}
          </p>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-x-6 gap-y-1 text-[11px] text-[#222222]">
          <div className="flex items-baseline gap-2">
            <span className="text-[#555555]">NIM:</span>
            <span className="font-mono tabular-nums font-medium">
              {row.student.nim?.trim() ? row.student.nim : t('penilaian.grid.nimMissing')}
            </span>
            {model.sectionLabel && (
              <>
                <span className="text-[#888888]">·</span>
                <span className="font-medium">{model.sectionLabel}</span>
              </>
            )}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[#555555]">{t('penilaian.reportCard.lecturerLabel')}:</span>
            <span className="font-medium">{course.instructor}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-mono font-semibold">{course.code}</span>
            <span className="text-[#888888]">·</span>
            <span>{course.title}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[#555555]">{course.semester}</span>
          </div>
        </div>
      </header>

      {/* Final result hero */}
      <section className="report-card-print-avoid-break mt-4 p-4 border border-[#cccccc] rounded-lg">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="text-[11px] font-medium text-[#444444]">
              {model.effective.isOverridden
                ? t('penilaian.reportCard.finalOverriddenLabel')
                : t('penilaian.reportCard.finalResultLabel')}
            </p>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="text-[32px] font-bold font-mono tabular-nums leading-none text-[#111111]">
                {model.effective.finalPercentage !== null
                  ? model.effective.finalPercentage.toFixed(1)
                  : '—'}
              </span>
              {model.effective.letterGrade && (
                <span className="px-2.5 py-0.5 border border-[#111111] rounded text-[15px] font-bold font-mono tabular-nums">
                  {model.effective.letterGrade}
                </span>
              )}
              {model.effective.mutu !== null && (
                <span className="text-[12px] font-mono tabular-nums text-[#333333]">
                  {t('penilaian.reportCard.mutuLabel', {
                    mutu: model.effective.mutu.toFixed(1),
                  })}
                </span>
              )}
            </div>

            {model.effective.isOverridden && (
              <div className="mt-2 space-y-0.5 text-[11px] text-[#444444]">
                <p className="font-mono tabular-nums">
                  {t('penilaian.reportCard.systemComputed', {
                    score: row.finalPercentage !== null ? row.finalPercentage.toFixed(1) : '—',
                  })}
                </p>
                {model.effective.overrideNote && (
                  <p className="text-[#222222] italic">&ldquo;{model.effective.overrideNote}&rdquo;</p>
                )}
                {formattedOverrideDate && (
                  <p>
                    {override?.updatedBy
                      ? t('penilaian.reportCard.overrideMetaByAt', {
                          by: override.updatedBy,
                          date: formattedOverrideDate,
                        })
                      : t('penilaian.reportCard.overrideMetaAt', {
                          date: formattedOverrideDate,
                        })}
                  </p>
                )}
              </div>
            )}

            {model.alternateEmptyMode && (
              <p className="mt-1.5 text-[11px] text-[#555555] font-mono tabular-nums">
                {model.alternateEmptyMode.mode === 'zero'
                  ? t('penilaian.reportCard.altIfZero', {
                      score: model.alternateEmptyMode.score.toFixed(1),
                    })
                  : t('penilaian.reportCard.altIfSkip', {
                      score: model.alternateEmptyMode.score.toFixed(1),
                    })}
              </p>
            )}
          </div>

          <div className="text-right space-y-1.5 shrink-0">
            <div className="flex items-center justify-end gap-2 text-[11px] font-semibold">
              <span className="px-2 py-0.5 border border-[#888888] rounded">
                {t(`penilaian.status.${model.status}`)}
              </span>
              {model.provisional && model.effective.finalPercentage !== null && (
                <span className="px-2 py-0.5 border border-[#888888] rounded font-medium text-[#444444]">
                  {t('penilaian.reportCard.provisionalBadge')}
                </span>
              )}
              {model.passed !== null && (
                <span className="px-2 py-0.5 border border-[#111111] rounded">
                  {model.passed
                    ? t('penilaian.reportCard.passBadge')
                    : t('penilaian.reportCard.failBadge')}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#444444] font-mono tabular-nums">
              {model.coverage.mode === 'weighted'
                ? t('penilaian.reportCard.coveredWeight', {
                    covered: model.coverage.covered,
                    total: model.coverage.total,
                  })
                : t('penilaian.reportCard.coveredItems', {
                    covered: model.coverage.covered,
                    total: model.coverage.total,
                  })}
            </p>
          </div>
        </div>
      </section>

      {/* Full expanded score breakdown table */}
      <section className="mt-5">
        <h2 className="text-[13px] font-bold text-[#111111] mb-2">
          {t('penilaian.reportCard.breakdownHeading')}
        </h2>
        {model.unpublishedCount > 0 && (
          <p className="text-[11px] text-[#333333] border border-[#cccccc] rounded px-2.5 py-1.5 mb-2">
            {t('penilaian.reportCard.unpublishedBanner')}
          </p>
        )}
        {model.groups.length === 0 ? (
          <p className="text-[11px] text-[#555555] py-3">
            {t('penilaian.reportCard.emptyBreakdown')}
          </p>
        ) : (
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b-2 border-[#222222] text-left text-[10px] font-semibold text-[#444444]">
                <th className="py-1.5 pr-3">{t('penilaian.reportCard.colComponent')}</th>
                <th className="py-1.5 px-2 text-right">{t('penilaian.reportCard.colScore')}</th>
                <th className="py-1.5 px-2">{t('penilaian.reportCard.colStatus')}</th>
                <th className="py-1.5 pl-2 text-right">{t('penilaian.reportCard.colWeight')}</th>
              </tr>
            </thead>
            {model.groups.map((group) => (
              <tbody key={group.groupKey}>
                <tr className="report-card-print-group-header bg-[#f3f4f6] border-t border-b border-[#cccccc]">
                  <td colSpan={4} className="py-1.5 px-2">
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-bold text-[#111111]">
                        {group.componentTitle ?? t(`penilaian.grid.group.${group.groupKey}`)}
                      </span>
                      <span className="font-mono tabular-nums text-[10.5px] text-[#333333] flex items-center gap-3">
                        {group.weightPct !== null && (
                          <span>
                            {t('penilaian.reportCard.groupWeightPct', {
                              weight: group.weightPct,
                            })}
                          </span>
                        )}
                        {group.subtotalPct !== null && (
                          <span>
                            {t('penilaian.reportCard.groupSubtotalPct', {
                              pct: group.subtotalPct.toFixed(1),
                            })}
                          </span>
                        )}
                        {group.contributionPts !== null && (
                          <span className="font-semibold text-[#111111]">
                            {group.isBonus
                              ? t('penilaian.reportCard.groupBonusPts', {
                                  pts: group.contributionPts.toFixed(1),
                                })
                              : t('penilaian.reportCard.groupContributionPts', {
                                  pts: group.contributionPts.toFixed(1),
                                })}
                          </span>
                        )}
                      </span>
                    </div>
                  </td>
                </tr>
                {group.weightSharedEqually && (
                  <tr>
                    <td colSpan={4} className="py-1 px-2 text-[10px] text-[#555555]">
                      {t('penilaian.reportCard.groupWeightShared')}
                    </td>
                  </tr>
                )}
                {group.items.map((item) => (
                  <tr
                    key={item.column.id}
                    className="report-card-print-row border-b border-[#e5e7eb]"
                  >
                    <td className="py-1.5 pr-3 pl-2 text-[#111111]">
                      {item.componentTitle && (
                        <span className="block text-[9.5px] text-[#666666]">
                          {item.componentTitle}
                        </span>
                      )}
                      {item.column.title}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                      {item.score !== null
                        ? `${item.score} / ${item.maxPoints}`
                        : '—'}
                    </td>
                    <td className="py-1.5 px-2 text-[#444444] whitespace-nowrap">
                      {formatItemStatus(item)}
                    </td>
                    <td className="py-1.5 pl-2 pr-2 text-right font-mono tabular-nums text-[#444444] whitespace-nowrap">
                      {item.itemWeightPct !== null
                        ? `${item.itemWeightPct}%`
                        : item.bonusCap !== null
                        ? `+${item.bonusCap}`
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        )}
      </section>

      {/* Optional CPMK Outcomes table */}
      {model.cpmkRows.length > 0 && (
        <section className="report-card-print-avoid-break mt-5">
          <h2 className="text-[13px] font-bold text-[#111111] mb-2">
            {t('penilaian.reportCard.outcomesHeading')}
          </h2>
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-[#222222] text-left text-[10px] font-semibold text-[#444444]">
                <th className="py-1.5 pr-3 w-24">{t('penilaian.reportCard.colOutcomeCode')}</th>
                <th className="py-1.5 px-2">{t('penilaian.reportCard.colOutcomeDesc')}</th>
                <th className="py-1.5 pl-2 text-right w-24">
                  {t('penilaian.reportCard.colOutcomePct')}
                </th>
              </tr>
            </thead>
            <tbody>
              {model.cpmkRows.map((cpmk) => (
                <tr key={cpmk.code} className="report-card-print-row border-b border-[#e5e7eb]">
                  <td className="py-1.5 pr-3 font-mono font-semibold text-[#111111] whitespace-nowrap">
                    {cpmk.code}
                  </td>
                  <td className="py-1.5 px-2 text-[#222222]">{cpmk.description}</td>
                  <td className="py-1.5 pl-2 text-right font-mono tabular-nums font-medium text-[#111111] whitespace-nowrap">
                    {cpmk.achievementPct !== null ? `${cpmk.achievementPct.toFixed(1)}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Formal print footer & signature */}
      <footer className="report-card-print-avoid-break mt-8 pt-4 border-t border-[#cccccc] flex items-end justify-between gap-8 text-[11px] text-[#444444]">
        <p>{t('penilaian.reportCard.printFooterGenerated', { date: formattedGeneratedDate })}</p>
        <div className="text-right min-w-[200px]">
          <div className="h-12 border-b border-[#444444] mb-1.5" />
          <p className="font-medium text-[#111111]">
            {t('penilaian.reportCard.printSignatureLabel', { name: course.instructor })}
          </p>
        </div>
      </footer>
    </div>
  );

  return createPortal(sheet, document.body);
};
