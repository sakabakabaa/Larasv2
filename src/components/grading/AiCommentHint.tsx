import React from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';

/** Eye toggle that decides whether the student may see one AI comment. */
export const ShowToStudentButton: React.FC<{
  shown: boolean;
  disabled?: boolean;
  onToggle: (show: boolean) => void;
}> = ({ shown, disabled, onToggle }) => {
  const t = useT();
  const Icon = shown ? EyeOff : Eye;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onToggle(!shown)}
      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)] disabled:opacity-45 whitespace-nowrap"
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      {t(shown ? 'grading.hideFromStudent' : 'grading.showToStudent')}
    </button>
  );
};

/** What the student gets to read for one AI note. */
export const StudentNotePreview: React.FC<{ text: string | null | undefined }> = ({ text }) => {
  const t = useT();
  return (
    <p className="text-[11px] text-[var(--text-ink-3)]">
      {text
        ? t('grading.studentReads', { text })
        : t(text === '' ? 'grading.studentSeesMark' : 'grading.onlyYouSeeThis')}
    </p>
  );
};

/** Shown next to feedback that holds AI text: students get it only when the lecturer shows it. */
export const AiCommentHint: React.FC<{
  aiText: string | null;
  /** The saved grade this feedback belongs to; without it the AI part always stays hidden. */
  submission?: { id: string; feedback?: string; aiFeedback?: string; aiFeedbackShown?: boolean };
  feedback?: string;
}> = ({ aiText, submission, feedback }) => {
  const t = useT();
  const { showAiComments } = useLMS();
  if (!aiText) return null;
  const isSaved = Boolean(submission?.aiFeedback) && submission?.feedback === feedback;
  const shown = isSaved && Boolean(submission?.aiFeedbackShown);
  const Icon = shown ? Eye : EyeOff;
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {t(shown ? 'grading.aiCommentShown' : 'grading.aiCommentHidden')}
      </p>
      {isSaved && (
        <ShowToStudentButton
          shown={shown}
          onToggle={(show) => void showAiComments(submission!.id, { show, feedback: true })}
        />
      )}
    </div>
  );
};
