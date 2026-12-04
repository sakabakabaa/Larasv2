import React, { useId, useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import type { AcademicTerm, CourseDetails, WorkloadDetails } from '../../types/lms';
import { useI18n } from '../../i18n';
import { isCurriculumSemesterParityMismatch } from '../../shared/academicSchedule';
import { FieldShell, NumberField, RPS_INPUT_CLASS, TextField } from './rpsFields';
import { Select } from '../ui/controls';

interface RpsDetailsPanelProps {
  details: CourseDetails;
  instructor: string;
  onChange: (patch: Partial<CourseDetails>) => void;
  terms?: AcademicTerm[];
  selectedTermId?: string | null;
  savingTerm?: boolean;
  onChangeTerm?: (termId: string | null) => Promise<void> | void;
  curriculumSemester?: number | null;
  onChangeCurriculumSemester?: (curriculumSemester: number | null) => Promise<void> | void;
}

const Group: React.FC<{ title: string; defaultOpen?: boolean; children: React.ReactNode }> = ({
  title,
  defaultOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-b border-[var(--border-subtle)] last:border-b-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
      >
        <span>{title}</span>
        <ChevronDown className={`w-4 h-4 text-[var(--text-ink-3)] transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </section>
  );
};

export const RpsDetailsPanel: React.FC<RpsDetailsPanelProps> = ({
  details,
  instructor,
  onChange,
  terms = [],
  selectedTermId = null,
  savingTerm = false,
  onChangeTerm,
  curriculumSemester = null,
  onChangeCurriculumSemester,
}) => {
  const { t } = useI18n();
  const termSelectId = useId();
  const currSemSelectId = useId();
  const workload = details.workload ?? {};
  const patchWorkload = (patch: Partial<WorkloadDetails>) => onChange({ workload: { ...workload, ...patch } });
  const partSum =
    (workload.lecture ?? 0) + (workload.tutorial ?? 0) + (workload.practice ?? 0) + (workload.independent ?? 0);

  const selectedTerm = selectedTermId ? terms.find((item) => item.id === selectedTermId) ?? null : null;
  const parityMismatch =
    curriculumSemester && selectedTerm
      ? isCurriculumSemesterParityMismatch(curriculumSemester, selectedTerm.semester)
      : false;

  return (
    <div data-rps-details="">
      <Group title={t('rps.details.identity')} defaultOpen>
        <p className="text-[11px] text-[var(--text-ink-3)]">{t('rps.details.lecturer', { name: instructor })}</p>

        {onChangeTerm && (
          <FieldShell
            htmlFor={termSelectId}
            label={t('rps.details.term')}
            hint={
              selectedTerm
                ? `${selectedTerm.startDate} – ${selectedTerm.endDate} · ${t('rps.details.termWeeks', {
                    weeks: selectedTerm.teachingWeeks,
                  })}`
                : terms.length === 0
                ? t('rps.details.noTermsConfigured')
                : t('rps.details.noTermHint')
            }
          >
            <Select
              id={termSelectId}
              value={selectedTermId ?? ''}
              disabled={savingTerm}
              onChange={(event) => {
                const next = event.target.value.trim();
                void onChangeTerm(next || null);
              }}
              className={`${RPS_INPUT_CLASS} disabled:opacity-60`}
            >
              <option value="">{t('rps.details.termNone')}</option>
              {terms.map((term) => (
                <option key={term.id} value={term.id}>
                  {term.name}
                  {term.isCurrent ? ` (${t('academicCalendar.term.currentBadge')})` : ''}
                </option>
              ))}
            </Select>
          </FieldShell>
        )}

        {onChangeCurriculumSemester && (
          <FieldShell
            htmlFor={currSemSelectId}
            label={t('coursesDir.curriculumSemester')}
            hint={
              parityMismatch && curriculumSemester
                ? t('coursesDir.curriculumSemesterParityHint', {
                    n: curriculumSemester,
                    expected:
                      curriculumSemester % 2 === 1
                        ? t('academicCalendar.semester.ganjil')
                        : t('academicCalendar.semester.genap'),
                  })
                : undefined
            }
          >
            <Select
              id={currSemSelectId}
              value={curriculumSemester ? String(curriculumSemester) : ''}
              disabled={savingTerm}
              onChange={(event) => {
                const raw = event.target.value.trim();
                void onChangeCurriculumSemester(raw ? Number(raw) : null);
              }}
              className={`${RPS_INPUT_CLASS} disabled:opacity-60`}
            >
              <option value="">{t('coursesDir.curriculumSemesterNone')}</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={String(n)}>
                  {t('coursesDir.curriculumSemesterOption', { n })}
                </option>
              ))}
            </Select>
          </FieldShell>
        )}

        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label={t('rps.details.credits')}
            value={details.credits}
            min={0}
            max={40}
            step={0.5}
            onChange={(credits) => onChange({ credits })}
          />
          {selectedTerm ? (
            <FieldShell
              label={t('rps.details.academicYear')}
              hint={t('rps.details.academicYearLocked')}
            >
              <div className={`${RPS_INPUT_CLASS} bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-between gap-1.5`}>
                <span className="font-mono-tabular truncate">{selectedTerm.academicYear}</span>
                <Lock className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
              </div>
            </FieldShell>
          ) : (
            <TextField
              label={t('rps.details.academicYear')}
              value={details.academicYear ?? ''}
              placeholder="2026/2027"
              onChange={(academicYear) => onChange({ academicYear })}
            />
          )}
        </div>
        <TextField
          label={t('rps.details.prerequisites')}
          value={details.prerequisites ?? ''}
          onChange={(prerequisites) => onChange({ prerequisites })}
        />
        <TextField
          label={t('rps.details.courseGroup')}
          value={details.courseGroup ?? ''}
          onChange={(courseGroup) => onChange({ courseGroup })}
        />
        <TextField
          label={t('rps.details.publishedAt')}
          value={details.publishedAt ?? ''}
          placeholder="2026-08-01"
          onChange={(publishedAt) => onChange({ publishedAt })}
        />
      </Group>

      <Group title={t('rps.details.workload')}>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label={t('rps.details.lecture')} value={workload.lecture} max={100000} onChange={(lecture) => patchWorkload({ lecture })} />
          <NumberField label={t('rps.details.tutorial')} value={workload.tutorial} max={100000} onChange={(tutorial) => patchWorkload({ tutorial })} />
          <NumberField label={t('rps.details.practice')} value={workload.practice} max={100000} onChange={(practice) => patchWorkload({ practice })} />
          <NumberField label={t('rps.details.independent')} value={workload.independent} max={100000} onChange={(independent) => patchWorkload({ independent })} />
          <NumberField label={t('rps.details.total')} value={workload.total} max={100000} onChange={(total) => patchWorkload({ total })} />
          <NumberField label={t('rps.details.ideal')} value={workload.ideal} max={100000} onChange={(ideal) => patchWorkload({ ideal })} />
        </div>
        <button
          type="button"
          disabled={partSum === 0}
          onClick={() => patchWorkload({ total: partSum })}
          className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline disabled:opacity-45 disabled:no-underline"
        >
          {t('rps.details.sumTotal', { sum: partSum })}
        </button>
        <TextField
          label={t('rps.details.breakdown')}
          value={workload.breakdown ?? ''}
          multiline
          rows={3}
          onChange={(breakdown) => patchWorkload({ breakdown })}
        />
      </Group>

      <Group title={t('rps.details.texts')}>
        <TextField label={t('rps.details.syllabus')} value={details.syllabus ?? ''} multiline rows={3} onChange={(syllabus) => onChange({ syllabus })} />
        <TextField label={t('rps.details.strategies')} value={details.strategies ?? ''} multiline rows={3} onChange={(strategies) => onChange({ strategies })} />
        <TextField label={t('rps.details.learningSteps')} value={details.learningSteps ?? ''} multiline rows={3} onChange={(learningSteps) => onChange({ learningSteps })} />
        <TextField label={t('rps.details.references')} value={details.references ?? ''} multiline rows={3} onChange={(references) => onChange({ references })} />
        <TextField label={t('rps.details.assessmentNotes')} value={details.assessmentNotes ?? ''} multiline rows={3} onChange={(assessmentNotes) => onChange({ assessmentNotes })} />
      </Group>

      <Group title={t('rps.details.approval')}>
        <TextField label={t('rps.details.reviewer')} value={details.reviewerName ?? ''} onChange={(reviewerName) => onChange({ reviewerName })} />
        <TextField label={t('rps.details.approver')} value={details.approverName ?? ''} onChange={(approverName) => onChange({ approverName })} />
      </Group>
    </div>
  );
};
