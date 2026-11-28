import React, { useMemo, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { CourseSection } from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { api, generateRequestId, unwrapResult } from '../../data/api';
import { useI18n } from '../../i18n';
import { parseOutline, type OutlineRow } from '../../shared/rpsPlanEdit';
import { AnimatedModal } from '../motion';
import { RPS_INPUT_CLASS } from './rpsFields';

interface RpsImportDialogProps {
  open: boolean;
  courseId: string;
  sections: CourseSection[];
  onClose: () => void;
  onApply: (rows: OutlineRow[]) => void;
}

export const RpsImportDialog: React.FC<RpsImportDialogProps> = ({ open, courseId, sections, onClose, onApply }) => {
  const { t } = useI18n();
  const { pushToast } = useLMS();
  const [text, setText] = useState('');
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState<string | null>(null);

  const rows = useMemo(() => parseOutline(text, sections), [text, sections]);
  const chosen = rows.filter((row) => !skipped.has(row.key));

  const close = () => {
    setText('');
    setSkipped(new Set());
    setAiDraft(null);
    onClose();
  };

  const askAi = async () => {
    setAiBusy(true);
    setAiDraft(null);
    try {
      const data = unwrapResult(await api.ai.fileSuggestions({ courseId, mode: 'rps' }, generateRequestId()));
      setAiDraft(data.output);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('courseOv.aiFailed'), 'error');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={close}
      ariaLabel={t('rps.import.title')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-2xl w-full max-h-[86vh] flex flex-col overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-[var(--text-ink)]">{t('rps.import.title')}</h2>
          <p className="text-xs text-[var(--text-ink-3)]">{t('rps.import.hint')}</p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)]"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto space-y-4">
        <textarea
          value={text}
          rows={6}
          aria-label={t('rps.import.title')}
          placeholder={t('rps.import.placeholder')}
          onChange={(event) => {
            setText(event.target.value);
            setSkipped(new Set());
          }}
          className={`${RPS_INPUT_CLASS} font-mono-tabular text-xs`}
        />

        {rows.length > 0 && (
          <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
            {rows.map((row) => {
              const included = !skipped.has(row.key);
              return (
                <label key={row.key} className="flex items-start gap-3 px-3 py-2.5 cursor-pointer hover:bg-[var(--bg-surface-2)]">
                  <input
                    type="checkbox"
                    checked={included}
                    onChange={() =>
                      setSkipped((previous) => {
                        const next = new Set(previous);
                        if (included) next.add(row.key);
                        else next.delete(row.key);
                        return next;
                      })
                    }
                    className="mt-1"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="text-xs font-semibold font-mono-tabular text-[var(--text-ink)]">
                        {t('rps.weekShort', { week: row.week })}
                      </span>
                      <span
                        className={`px-1.5 py-px rounded-md text-[10px] font-semibold ${
                          row.existingId
                            ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                        }`}
                      >
                        {t(row.existingId ? 'rps.import.update' : 'rps.import.new')}
                      </span>
                    </span>
                    <span className="block text-sm text-[var(--text-ink)] truncate">{row.title || row.topic}</span>
                    {row.title && row.topic && (
                      <span className="block text-xs text-[var(--text-ink-3)] truncate">{row.topic}</span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={aiBusy}
            onClick={askAi}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)] hover:opacity-90 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            {aiBusy ? t('courseOv.drafting') : t('courseOv.aiSuggestions')}
          </button>
        </div>
        {aiDraft && (
          <p className="p-3 rounded-xl bg-[var(--brand-tint-soft)] border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
            {aiDraft}
          </p>
        )}
      </div>

      <div className="px-5 py-3 border-t border-[var(--border-subtle)] flex items-center justify-end gap-2">
        <button type="button" onClick={close} className="px-3 py-2 rounded-lg text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]">
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() => {
            onApply(chosen);
            close();
          }}
          className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {t('rps.import.apply', { count: chosen.length })}
        </button>
      </div>
    </AnimatedModal>
  );
};
