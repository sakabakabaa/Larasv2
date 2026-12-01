import React, { useId, useState } from 'react';
import { KeyRound, Save } from 'lucide-react';
import { generateRequestId, getApi } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import type { SelfEnrollMode } from '../../types/lms';
import { DateTimeField, Select } from '../ui/controls';

export interface SelfEnrollmentSectionOption {
  id: string;
  name: string;
  capacity?: number | null;
  scheduleNote?: string | null;
}

export interface SelfEnrollmentSettingsCardProps {
  courseId: string;
  initialMode?: SelfEnrollMode;
  initialCode?: string | null;
  initialClosesAt?: string | null;
  initialStudentsChooseClass?: boolean;
  sections?: SelfEnrollmentSectionOption[];
  onSaved?: () => void;
}

/** Converts an ISO timestamp string to local YYYY-MM-DDTHH:mm expected by DateTimeField. */
function isoToLocalDateTimeInput(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}T${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export const SelfEnrollmentSettingsCard: React.FC<SelfEnrollmentSettingsCardProps> = ({
  courseId,
  initialMode = 'closed',
  initialCode = '',
  initialClosesAt = '',
  initialStudentsChooseClass = false,
  sections = [],
  onSaved,
}) => {
  const { pushToast, refreshWorkspace } = useLMS();
  const { t } = useI18n();
  const idPrefix = useId();
  const [mode, setMode] = useState<SelfEnrollMode>(initialMode);
  const [enrollCode, setEnrollCode] = useState(initialCode ?? '');
  const [closesAt, setClosesAt] = useState(() => isoToLocalDateTimeInput(initialClosesAt));
  const [studentsChooseClass, setStudentsChooseClass] = useState<boolean>(
    Boolean(initialStudentsChooseClass)
  );
  const [capacities, setCapacities] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const sec of sections) {
      initial[sec.id] = sec.capacity != null ? String(sec.capacity) : '';
    }
    return initial;
  });
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const sectionCapacities = sections.map((sec) => {
        const raw = (capacities[sec.id] ?? '').trim();
        const parsed = raw ? Number.parseInt(raw, 10) : null;
        return {
          sectionId: sec.id,
          capacity: parsed !== null && Number.isFinite(parsed) && parsed > 0 ? parsed : null,
          scheduleNote: sec.scheduleNote ?? null,
        };
      });

      let enrollClosesAt: string | null = null;
      if (closesAt.trim()) {
        const parsedDate = new Date(closesAt);
        if (!Number.isNaN(parsedDate.getTime())) {
          enrollClosesAt = parsedDate.toISOString();
        }
      }

      const res = await getApi().courses.updateEnrollmentSettings(
        courseId,
        {
          selfEnrollMode: mode,
          enrollCode: mode === 'code_required' ? enrollCode.trim() || null : null,
          enrollClosesAt,
          studentsChooseClass,
          sectionCapacities,
        },
        generateRequestId()
      );
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      pushToast(t('selfEnroll.settingsSavedToast'), 'success');
      await refreshWorkspace();
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const modeId = `${idPrefix}-mode`;
  const closesAtId = `${idPrefix}-closes-at`;
  const closesAtLabelId = `${idPrefix}-closes-at-label`;
  const codeId = `${idPrefix}-code`;

  return (
    <form onSubmit={handleSave} className="bento-card p-5 space-y-4">
      <div>
        <h3 className="text-sm font-bold text-[var(--text-ink)] flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
          <span>{t('selfEnroll.settingsTitle')}</span>
        </h3>
        <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
          {t('selfEnroll.settingsSubtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
        <div>
          <label htmlFor={modeId} className="block font-medium text-[var(--text-ink-2)] mb-1">
            {t('selfEnroll.modeLabel')}
          </label>
          <Select
            id={modeId}
            value={mode}
            onChange={(e) => setMode(e.target.value as SelfEnrollMode)}
            className="w-full"
          >
            <option value="closed">{t('selfEnroll.modeClosed')}</option>
            <option value="open">{t('selfEnroll.modeOpen')}</option>
            <option value="code_required">{t('selfEnroll.modeCodeRequired')}</option>
          </Select>
        </div>

        <div>
          <label
            id={closesAtLabelId}
            htmlFor={closesAtId}
            className="block font-medium text-[var(--text-ink-2)] mb-1"
          >
            {t('selfEnroll.closesAtLabel')}
          </label>
          <DateTimeField
            id={closesAtId}
            aria-labelledby={closesAtLabelId}
            value={closesAt}
            onChange={(e) => setClosesAt(e.target.value)}
            className="w-full"
          />
        </div>
      </div>

      {mode === 'code_required' && (
        <div className="text-xs">
          <label htmlFor={codeId} className="block font-medium text-[var(--text-ink-2)] mb-1">
            {t('selfEnroll.codeLabel')}
          </label>
          <input
            id={codeId}
            type="text"
            required
            value={enrollCode}
            onChange={(e) => setEnrollCode(e.target.value)}
            placeholder={t('selfEnroll.codeInputPlaceholder')}
            className="w-full sm:max-w-xs px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
          />
        </div>
      )}

      {sections.length > 0 && (
        <div className="space-y-3 text-xs">
          <div className="flex items-start justify-between gap-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
            <div className="min-w-0 space-y-0.5">
              <p
                id={`${idPrefix}-choose-class-label`}
                className="font-medium text-[var(--text-ink)]"
              >
                {t('selfEnroll.studentsChooseClassLabel')}
              </p>
              <p
                id={`${idPrefix}-choose-class-hint`}
                className="text-[11px] text-[var(--text-ink-3)] leading-relaxed"
              >
                {t('selfEnroll.studentsChooseClassHint')}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={studentsChooseClass}
              aria-labelledby={`${idPrefix}-choose-class-label`}
              aria-describedby={`${idPrefix}-choose-class-hint`}
              onClick={() => setStudentsChooseClass((prev) => !prev)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 ${
                studentsChooseClass
                  ? 'bg-[var(--brand-action)]'
                  : 'bg-[var(--bg-surface-3)] border border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  studentsChooseClass ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <p className="font-medium text-[var(--text-ink-2)]">
            {t('selfEnroll.sectionCapacitiesLabel')}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {sections.map((sec) => {
              const capId = `${idPrefix}-cap-${sec.id}`;
              return (
                <div
                  key={sec.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2"
                >
                  <label htmlFor={capId} className="font-medium text-[var(--text-ink)] truncate">
                    {sec.name}
                  </label>
                  <input
                    id={capId}
                    type="number"
                    min={1}
                    value={capacities[sec.id] ?? ''}
                    onChange={(e) =>
                      setCapacities((prev) => ({ ...prev, [sec.id]: e.target.value }))
                    }
                    placeholder={t('selfEnroll.capacityUnlimitedPlaceholder')}
                    className="w-24 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-right font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold btn-brand disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
        >
          <Save className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{saving ? t('selfEnroll.savingSettings') : t('selfEnroll.saveSettings')}</span>
        </button>
      </div>
    </form>
  );
};
