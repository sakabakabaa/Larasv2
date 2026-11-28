import React, { useEffect } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { Course } from '../../types/lms';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';

interface CourseAiLimitsModalProps {
  course: Course;
  open: boolean;
  onClose: () => void;
}

/** Student AI helper settings for one course. The RPS itself lives on its own page. */
export const CourseAiLimitsModal: React.FC<CourseAiLimitsModalProps> = ({ course, open, onClose }) => {
  const { role, updateCourseAILimits } = useLMS();
  const t = useT();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (role !== 'dosen') return null;

  const limits = course.studentAILimits;
  const allowed = limits.allowedFeatures ?? ['assistant', 'practice'];

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabel={t('courseOv.aiLimitsTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-xl w-full flex flex-col overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight truncate">
              {t('courseOv.aiLimitsTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)]">{t('courseOv.aiLimitsDesc')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)] shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-6 flex flex-col gap-3.5 text-xs">
        <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={limits.enabled}
            onChange={(e) => updateCourseAILimits(course.id, { ...limits, enabled: e.target.checked })}
            className="rounded text-[var(--brand-text)]"
          />
          {t('courseOv.enabled')}
        </label>
        {(['assistant', 'practice'] as const).map((feature) => (
          <label key={feature} className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={allowed.includes(feature)}
              onChange={(e) => {
                const allowedFeatures = e.target.checked
                  ? [...new Set([...allowed, feature])]
                  : allowed.filter((item) => item !== feature);
                updateCourseAILimits(course.id, { ...limits, allowedFeatures });
              }}
              className="rounded text-[var(--brand-text)]"
            />
            {feature === 'assistant' ? t('courseOv.featureAssistant') : t('courseOv.featurePractice')}
          </label>
        ))}
        <label className="inline-flex items-center gap-2 text-[var(--text-ink-2)] font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={limits.hintsOnly}
            onChange={(e) => updateCourseAILimits(course.id, { ...limits, hintsOnly: e.target.checked })}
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
            value={limits.dailyMessageLimit}
            onChange={(e) =>
              updateCourseAILimits(course.id, {
                ...limits,
                dailyMessageLimit: Math.max(1, Number(e.target.value) || 10),
              })
            }
            className="w-16 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-tabular text-xs"
          />
        </label>
      </div>
    </AnimatedModal>
  );
};
