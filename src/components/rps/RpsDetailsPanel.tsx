import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { CourseDetails, WorkloadDetails } from '../../types/lms';
import { useI18n } from '../../i18n';
import { NumberField, TextField } from './rpsFields';

interface RpsDetailsPanelProps {
  details: CourseDetails;
  instructor: string;
  onChange: (patch: Partial<CourseDetails>) => void;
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

export const RpsDetailsPanel: React.FC<RpsDetailsPanelProps> = ({ details, instructor, onChange }) => {
  const { t } = useI18n();
  const workload = details.workload ?? {};
  const patchWorkload = (patch: Partial<WorkloadDetails>) => onChange({ workload: { ...workload, ...patch } });
  const partSum =
    (workload.lecture ?? 0) + (workload.tutorial ?? 0) + (workload.practice ?? 0) + (workload.independent ?? 0);

  return (
    <div data-rps-details="">
      <Group title={t('rps.details.identity')} defaultOpen>
        <p className="text-[11px] text-[var(--text-ink-3)]">{t('rps.details.lecturer', { name: instructor })}</p>
        <div className="grid grid-cols-2 gap-3">
          <NumberField
            label={t('rps.details.credits')}
            value={details.credits}
            min={0}
            max={40}
            step={0.5}
            onChange={(credits) => onChange({ credits })}
          />
          <TextField
            label={t('rps.details.academicYear')}
            value={details.academicYear ?? ''}
            placeholder="2026/2027"
            onChange={(academicYear) => onChange({ academicYear })}
          />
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
