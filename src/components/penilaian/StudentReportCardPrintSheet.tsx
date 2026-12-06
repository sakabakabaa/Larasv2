import React from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff } from 'lucide-react';
import type { Course } from '../../types/lms';
import type { ResolvedStudentRow } from '../../shared/gradebook';
import type { FinalGradeOverrideRecord } from '../../shared/penilaianWorkspace';
import type {
  ReportCardAudience,
  ReportCardItem,
  StudentReportCardModel,
} from '../../shared/studentReportCard';
import { formatDate, formatDateTime, useI18n, useT } from '../../i18n';

interface StudentReportCardPrintSheetProps {
  course: Course;
  row: ResolvedStudentRow;
  override?: FinalGradeOverrideRecord | null;
  model: StudentReportCardModel;
  generatedAt: Date;
  audience?: ReportCardAudience;
}

// One layout for both audiences. The audience only changes labels and which data is shown.
export const StudentReportCardPrintSheet: React.FC<StudentReportCardPrintSheetProps> = ({
  course,
  row,
  override = null,
  model,
  generatedAt,
  audience,
}) => {
  const t = useT();
  const { locale } = useI18n();

  if (typeof document === 'undefined') return null;

  const isStudent = (audience ?? model.audience) === 'student';

  const formattedGeneratedDate = formatDate(generatedAt, locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const formattedOverrideDate =
    !isStudent && override?.updatedAt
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
    if (item.status === 'graded') return t('penilaian.reportCard.itemStatusGraded');
    if (!isStudent) {
      if (item.status === 'missing') return t('penilaian.reportCard.itemStatusMissing');
      if (item.status === 'needs_grading') return t('penilaian.reportCard.itemStatusNeedsGrading');
    }
    return t('penilaian.reportCard.itemStatusNotGraded');
  };

  // Lecturer only. Publication is one banner above the table; a graded row gets an icon marker
  // only when its publication state is the minority among graded rows.
  const renderPublicationMarker = (item: ReportCardItem) => {
    if (isStudent || item.status !== 'graded' || model.minorityPublication === null) return null;
    const marked = item.isUnpublished
      ? model.minorityPublication === 'unpublished'
      : model.minorityPublication === 'published';
    if (!marked) return null;
    const label = item.isUnpublished
      ? t('penilaian.reportCard.itemStatusUnpublished')
      : t('penilaian.reportCard.itemPublishedMarker');
    const Icon = item.isUnpublished ? EyeOff : Eye;
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className="inline-flex align-middle ml-1 text-[#555555]"
      >
        <Icon className="w-2.5 h-2.5" aria-hidden="true" />
      </span>
    );
  };

  const renderItemStatus = (item: ReportCardItem) => (
    <>
      {formatItemStatus(item)}
      {renderPublicationMarker(item)}
    </>
  );

  const itemWeightLabel = (item: ReportCardItem): string =>
    item.itemWeightPct !== null
      ? `${item.itemWeightPct}%`
      : item.bonusCap !== null
      ? `+${item.bonusCap}`
      : '—';

  const sheet = (
    <div className="report-card-print-sheet font-sans text-[#111111] bg-white">
      {/* Top document header */}
      <header className="report-card-print-avoid-break pb-2.5 border-b-2 border-[#111111]">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <p className="text-[9.5px] font-semibold tracking-[0.14em] uppercase text-[#555555]">
              {isStudent
                ? t('penilaian.reportCard.studentEyebrow')
                : `LARAS · ${t('penilaian.reportCard.eyebrow')}`}
            </p>
            <h1 className="text-[18px] font-bold text-[#111111] mt-0.5 leading-tight">
              {row.student.name}
            </h1>
          </div>
          <p className="text-[10px] text-[#444444] tabular-nums shrink-0">
            {t('penilaian.reportCard.generatedOn', { date: formattedGeneratedDate })}
          </p>
        </div>

        {isStudent && (
          <p className="mt-1 text-[9.5px] text-[#444444] italic">
            {t('penilaian.reportCard.studentUnofficialNotice')}
          </p>
        )}

        <div className="mt-1.5 grid grid-cols-2 gap-x-6 gap-y-0.5 text-[10.5px] text-[#222222]">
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
      <section className="report-card-print-avoid-break mt-2.5 px-3.5 py-2.5 border border-[#cccccc] rounded-md">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="text-[10px] font-medium text-[#444444]">
              {!isStudent && model.effective.isOverridden
                ? t('penilaian.reportCard.finalOverriddenLabel')
                : t('penilaian.reportCard.finalResultLabel')}
            </p>
            <div className="mt-0.5 flex items-baseline gap-2.5">
              {model.effective.finalPercentage !== null ? (
                <span className="text-[26px] font-bold font-mono tabular-nums leading-none text-[#111111]">
                  {model.effective.finalPercentage.toFixed(1)}
                </span>
              ) : isStudent ? (
                <span className="text-[14px] font-semibold leading-tight text-[#444444]">
                  {t('penilaian.reportCard.studentFinalUnavailable')}
                </span>
              ) : (
                <span className="text-[26px] font-bold font-mono tabular-nums leading-none text-[#111111]">
                  —
                </span>
              )}
              {model.effective.letterGrade && (
                <span className="px-2 py-0.5 border border-[#111111] rounded text-[13px] font-bold font-mono tabular-nums">
                  {model.effective.letterGrade}
                </span>
              )}
              {model.effective.mutu !== null && (
                <span className="text-[11px] font-mono tabular-nums text-[#333333]">
                  {t('penilaian.reportCard.mutuLabel', {
                    mutu: model.effective.mutu.toFixed(1),
                  })}
                </span>
              )}
            </div>

            {!isStudent && model.effective.isOverridden && (
              <div className="mt-1 space-y-0.5 text-[10px] text-[#444444]">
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

            {!isStudent && model.alternateEmptyMode && (
              <p className="mt-1 text-[10px] text-[#555555] font-mono tabular-nums">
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

          <div className="text-right space-y-1 shrink-0">
            <div className="flex items-center justify-end gap-1.5 text-[10px] font-semibold">
              {isStudent ? (
                <>
                  <span className="px-1.5 py-0.5 border border-[#888888] rounded">
                    {model.provisional
                      ? t('penilaian.reportCard.provisionalBadge')
                      : t('penilaian.status.published')}
                  </span>
                  {!model.provisional && model.passed !== null && (
                    <span className="px-1.5 py-0.5 border border-[#111111] rounded">
                      {model.passed
                        ? t('penilaian.reportCard.passBadge')
                        : t('penilaian.reportCard.failBadge')}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <span className="px-1.5 py-0.5 border border-[#888888] rounded">
                    {t(`penilaian.status.${model.status}`)}
                  </span>
                  {model.provisional && model.effective.finalPercentage !== null && (
                    <span className="px-1.5 py-0.5 border border-[#888888] rounded font-medium text-[#444444]">
                      {t('penilaian.reportCard.provisionalBadge')}
                    </span>
                  )}
                  {model.passed !== null && (
                    <span className="px-1.5 py-0.5 border border-[#111111] rounded">
                      {model.passed
                        ? t('penilaian.reportCard.passBadge')
                        : t('penilaian.reportCard.failBadge')}
                    </span>
                  )}
                </>
              )}
            </div>
            <p className="text-[10px] text-[#444444] font-mono tabular-nums">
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
      <section className="mt-3">
        <h2 className="report-card-print-group-header text-[12px] font-bold text-[#111111] mb-1.5">
          {t('penilaian.reportCard.breakdownHeading')}
        </h2>
        {isStudent && model.hasUnpublishedNotice && (
          <p className="text-[10px] text-[#333333] border border-[#cccccc] bg-[#f8f9fa] rounded px-2.5 py-1 mb-1.5">
            {t('penilaian.reportCard.studentSomeUnpublished')}
          </p>
        )}
        {!isStudent && model.unpublishedCount > 0 && (
          <p className="text-[10px] text-[#333333] border border-[#cccccc] rounded px-2.5 py-1 mb-1.5">
            {t('penilaian.reportCard.unpublishedBanner')}
          </p>
        )}
        {model.groups.length === 0 ? (
          <p className="text-[10px] text-[#555555] py-2">
            {t('penilaian.reportCard.emptyBreakdown')}
          </p>
        ) : (
          <table className="w-full border-collapse text-[10px] leading-[1.35]">
            <thead>
              <tr className="border-b-2 border-[#222222] text-left text-[9.5px] font-semibold text-[#444444]">
                <th className="py-1 pr-3">{t('penilaian.reportCard.colComponent')}</th>
                <th className="py-1 px-2 text-right whitespace-nowrap">{t('penilaian.reportCard.colScore')}</th>
                <th className="py-1 px-2">{t('penilaian.reportCard.colStatus')}</th>
                <th className="py-1 pl-2 text-right whitespace-nowrap">{t('penilaian.reportCard.colWeight')}</th>
              </tr>
            </thead>
            {model.groups.map((group) => {
              const sectionTitle =
                group.componentTitle ?? t(`penilaian.grid.group.${group.groupKey}`);
              const singleItem = group.items.length === 1 ? group.items[0] : null;

              if (singleItem) {
                // One-line section: the header carries the name, weight, subtotal, points,
                // score and status, so a single-item component prints on one line.
                const showItemTitle =
                  !group.compactItem &&
                  singleItem.column.title.trim().length > 0 &&
                  singleItem.column.title.trim().toLowerCase() !==
                    sectionTitle.trim().toLowerCase();
                const sectionWeightPct = group.weightPct ?? singleItem.itemWeightPct;
                const hasGroupSummary =
                  sectionWeightPct !== null ||
                  group.subtotalPct !== null ||
                  group.contributionPts !== null;

                return (
                  <tbody key={group.sectionKey}>
                    <tr className="report-card-print-row bg-[#f3f4f6] border-t border-b border-[#cccccc]">
                      <td colSpan={4} className="py-[4px] px-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0">
                            <span className="font-bold text-[#111111]">{sectionTitle}</span>
                            {showItemTitle && (
                              <span className="font-normal text-[#444444]">
                                {' '}· {singleItem.column.title}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 flex items-center gap-2.5 text-[9.5px] text-[#333333] whitespace-nowrap">
                            <span className="font-mono tabular-nums font-medium text-[#111111]">
                              {singleItem.score !== null
                                ? `${singleItem.score} / ${singleItem.maxPoints}`
                                : '—'}
                            </span>
                            <span className="text-[#444444]">{renderItemStatus(singleItem)}</span>
                            {hasGroupSummary && (
                              <span className="text-[#bbbbbb]" aria-hidden="true">
                                |
                              </span>
                            )}
                            {hasGroupSummary && (
                              <span className="font-mono tabular-nums flex items-center gap-2.5">
                                {sectionWeightPct !== null && (
                                  <span>
                                    {t('penilaian.reportCard.groupWeightPct', {
                                      weight: sectionWeightPct,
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
                            )}
                          </span>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                );
              }

              return (
                <tbody key={group.sectionKey}>
                  <tr className="report-card-print-group-header bg-[#f3f4f6] border-t border-b border-[#cccccc]">
                    <td colSpan={4} className="py-[4px] px-2">
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-bold text-[#111111]">{sectionTitle}</span>
                        <span className="font-mono tabular-nums text-[9.5px] text-[#333333] flex items-center gap-2.5 whitespace-nowrap">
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
                    <tr className="report-card-print-group-header">
                      <td colSpan={4} className="py-[2.5px] px-2 text-[9px] text-[#555555]">
                        {t('penilaian.reportCard.groupWeightShared')}
                      </td>
                    </tr>
                  )}
                  {group.items.map((item) => (
                    <tr
                      key={item.column.id}
                      className="report-card-print-row border-b border-[#e5e7eb]"
                    >
                      <td className="py-[3.5px] pr-3 pl-2 text-[#111111]">{item.column.title}</td>
                      <td className="py-[3.5px] px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {item.score !== null ? `${item.score} / ${item.maxPoints}` : '—'}
                      </td>
                      <td className="py-[3.5px] px-2 text-[#444444] whitespace-nowrap">
                        {renderItemStatus(item)}
                      </td>
                      <td className="py-[3.5px] pl-2 pr-2 text-right font-mono tabular-nums text-[#444444] whitespace-nowrap">
                        {itemWeightLabel(item)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        )}
      </section>

      {/* Optional CPMK Outcomes table (lecturer only; omitted on student print sheet) */}
      {!isStudent && model.cpmkRows.length > 0 && (
        <section className="report-card-print-avoid-break mt-3">
          <h2 className="report-card-print-group-header text-[12px] font-bold text-[#111111] mb-1.5">
            {t('penilaian.reportCard.outcomesHeading')}
          </h2>
          <table className="w-full border-collapse text-[10px] leading-[1.35]">
            <thead>
              <tr className="border-b border-[#222222] text-left text-[9.5px] font-semibold text-[#444444]">
                <th className="py-1 pr-3 w-24">{t('penilaian.reportCard.colOutcomeCode')}</th>
                <th className="py-1 px-2">{t('penilaian.reportCard.colOutcomeDesc')}</th>
                <th className="py-1 pl-2 text-right w-24">
                  {t('penilaian.reportCard.colOutcomePct')}
                </th>
              </tr>
            </thead>
            <tbody>
              {model.cpmkRows.map((cpmk) => (
                <tr key={cpmk.code} className="report-card-print-row border-b border-[#e5e7eb]">
                  <td className="py-[3.5px] pr-3 font-mono font-semibold text-[#111111] whitespace-nowrap">
                    {cpmk.code}
                  </td>
                  <td className="py-[3.5px] px-2 text-[#222222]">{cpmk.description}</td>
                  <td className="py-[3.5px] pl-2 text-right font-mono tabular-nums font-medium text-[#111111] whitespace-nowrap">
                    {cpmk.achievementPct !== null ? `${cpmk.achievementPct.toFixed(1)}%` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Print footer: flows after the content, so it is never pushed onto its own page */}
      <footer className="report-card-print-avoid-break report-card-print-footer mt-4 pt-2.5 border-t border-[#cccccc] text-[10px] text-[#444444]">
        {isStudent ? (
          <div className="space-y-0.5">
            <p className="font-medium text-[#222222]">
              {t('penilaian.reportCard.printFooterGenerated', { date: formattedGeneratedDate })}
            </p>
            <p className="italic">{t('penilaian.reportCard.studentUnofficialNotice')}</p>
          </div>
        ) : (
          <div className="flex items-end justify-between gap-8">
            <p>{t('penilaian.reportCard.printFooterGenerated', { date: formattedGeneratedDate })}</p>
            <div className="text-right min-w-[200px]">
              <div className="h-10 border-b border-[#444444] mb-1" />
              <p className="font-medium text-[#111111]">
                {t('penilaian.reportCard.printSignatureLabel', { name: course.instructor })}
              </p>
            </div>
          </div>
        )}
      </footer>
    </div>
  );

  return createPortal(sheet, document.body);
};
