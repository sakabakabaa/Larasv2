import React, { useId, useMemo, useState } from 'react';
import type { AttendanceCellChange } from '../../types/lms';
import {
  parseIsoDate,
  planWeekForDate,
  suggestMeetingTitle,
  type AttendancePlanRow,
  type AttendancePlannedSession,
} from '../../shared/attendanceMatrix';
import type { AttendancePastePlan } from '../../shared/attendanceMatrixEditing';
import { isValidIsoDate } from '../../shared/calendarLayout';
import { useI18n, useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { DateField } from '../ui/controls';

export interface CreateMeetingsInput {
  sectionId: string | null;
  prefill: 'present' | 'none';
  sessions: { title: string; date: string }[];
}

export interface CreateMeetingsResult {
  created: number;
  skipped: number;
}

type TranslateFn = ReturnType<typeof useT>;

const PANEL = 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl w-full p-5 space-y-4 max-h-[85vh] overflow-auto';
const INPUT =
  'w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40';
const BTN_SECONDARY =
  'px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-50';
const BTN_PRIMARY =
  'px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';

/** Alert text for pasted codes that were not applied. Names the first three values. */
export function unrecognisedMessage(t: TranslateFn, values: string[]): string {
  const shown = values.slice(0, 3).map((v) => `"${v}"`).join(', ');
  const more = values.length > 3 ? t('attendanceMatrix.paste.more', { count: values.length - 3 }) : '';
  return t('attendanceMatrix.paste.unrecognised', { values: `${shown}${more}` });
}

// ---------------------------------------------------------------------------
// + Meeting: one session for the displayed class, prefilled present or blank.
// ---------------------------------------------------------------------------

interface MeetingDialogProps {
  open: boolean;
  onClose: () => void;
  /** Class name, or null when the course has no classes. */
  className: string | null;
  sectionId: string | null;
  planWeeks: AttendancePlanRow[];
  todayIso: string;
  onCreate: (input: CreateMeetingsInput) => Promise<CreateMeetingsResult>;
}

export const MeetingDialog: React.FC<MeetingDialogProps> = (props) => {
  const t = useT();
  return (
    <AnimatedModal
      open={props.open}
      onBackdropClick={props.onClose}
      ariaLabel={t('attendanceMatrix.meeting.title')}
      panelClassName={`${PANEL} max-w-md`}
    >
      <MeetingForm {...props} />
    </AnimatedModal>
  );
};

const MeetingForm: React.FC<MeetingDialogProps> = ({
  onClose,
  className,
  sectionId,
  planWeeks,
  todayIso,
  onCreate,
}) => {
  const t = useT();
  const { formatDate } = useI18n();
  const dateId = useId();
  const titleId = useId();
  const [date, setDate] = useState(todayIso);
  const [title, setTitle] = useState(() =>
    suggestMeetingTitle({ week: planWeekForDate(planWeeks, todayIso), className })
  );
  const [titleEdited, setTitleEdited] = useState(false);
  const [markPresent, setMarkPresent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const dateValid = isValidIsoDate(date);
  const canSubmit = dateValid && title.trim() !== '' && !busy;
  const parsed = dateValid ? parseIsoDate(date) : null;

  const changeDate = (value: string) => {
    setDate(value);
    setMessage(null);
    if (!titleEdited && isValidIsoDate(value)) {
      setTitle(suggestMeetingTitle({ week: planWeekForDate(planWeeks, value), className }));
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    const result = await onCreate({
      sectionId,
      prefill: markPresent ? 'present' : 'none',
      sessions: [{ title: title.trim(), date }],
    });
    setBusy(false);
    if (result.created > 0) onClose();
    else if (result.skipped > 0) setMessage(t('attendanceMatrix.meeting.exists'));
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('attendanceMatrix.meeting.title')}</h3>

      <div className="space-y-1.5">
        <label htmlFor={dateId} className="block text-xs font-medium text-[var(--text-ink-2)]">
          {t('attendanceMatrix.meeting.date')}
          {parsed ? <span className="ml-2 font-normal text-[var(--text-ink-3)]">{formatDate(parsed, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</span> : null}
        </label>
        <DateField id={dateId} required value={date} onChange={(e) => changeDate(e.target.value)} className={`${INPUT} font-mono`} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={titleId} className="block text-xs font-medium text-[var(--text-ink-2)]">
          {t('attendanceMatrix.meeting.titleLabel')}
        </label>
        <input
          id={titleId}
          required
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setTitleEdited(true);
          }}
          className={INPUT}
        />
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-medium text-[var(--text-ink-2)]">{t('attendanceMatrix.meeting.classLabel')}</p>
        <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-sm text-[var(--text-ink)]">
          {className ?? t('attendanceMatrix.meeting.wholeCourse')}
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm text-[var(--text-ink)]">
        <input type="checkbox" checked={markPresent} onChange={(e) => setMarkPresent(e.target.checked)} className="h-4 w-4 accent-[var(--brand-action)]" />
        {t('attendanceMatrix.meeting.markPresent')}
      </label>

      {message ? (
        <p role="alert" className="text-xs text-[var(--semantic-warning)]">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={!canSubmit} className={BTN_PRIMARY}>
          {t('attendanceMatrix.meeting.submit')}
        </button>
      </div>
    </form>
  );
};

// ---------------------------------------------------------------------------
// From weekly plan: checklist of plan dates that have no sheet for this class yet.
// ---------------------------------------------------------------------------

interface PlanDialogProps {
  open: boolean;
  onClose: () => void;
  sectionId: string | null;
  planned: AttendancePlannedSession[];
  todayIso: string;
  onCreate: (input: CreateMeetingsInput) => Promise<CreateMeetingsResult>;
}

export const PlanMeetingsDialog: React.FC<PlanDialogProps> = (props) => {
  const t = useT();
  return (
    <AnimatedModal
      open={props.open}
      onBackdropClick={props.onClose}
      ariaLabel={t('attendanceMatrix.plan.title')}
      panelClassName={`${PANEL} max-w-lg`}
    >
      <PlanForm {...props} />
    </AnimatedModal>
  );
};

const PlanForm: React.FC<PlanDialogProps> = ({ onClose, sectionId, planned, todayIso, onCreate }) => {
  const t = useT();
  const { formatDate } = useI18n();
  // Dates up to and including today start checked; later dates can still be picked.
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(planned.filter((p) => p.date <= todayIso).map((p) => p.date))
  );
  const [busy, setBusy] = useState(false);

  const allSelected = planned.length > 0 && planned.every((p) => selected.has(p.date));
  const toggleDate = (date: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(planned.map((p) => p.date)));

  const chosen = planned.filter((p) => selected.has(p.date));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (chosen.length === 0 || busy) return;
    setBusy(true);
    await onCreate({
      sectionId,
      prefill: 'none',
      sessions: chosen.map((p) => ({ title: p.title, date: p.date })),
    });
    setBusy(false);
    onClose();
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('attendanceMatrix.plan.title')}</h3>

      {planned.length === 0 ? (
        <>
          <p className="text-sm text-[var(--text-ink-2)]">{t('attendanceMatrix.plan.empty')}</p>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className={BTN_SECONDARY}>
              {t('attendanceMatrix.close')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-[var(--text-ink-3)]">{t('attendanceMatrix.plan.note')}</p>

          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={toggleAll} className="text-xs font-medium text-[var(--brand-text)] hover:underline">
              {allSelected ? t('attendanceMatrix.plan.clearAll') : t('attendanceMatrix.plan.selectAll')}
            </button>
            <span className="text-xs tabular-nums text-[var(--text-ink-3)]">
              {t('attendanceMatrix.plan.selectedCount', { count: chosen.length })}
            </span>
          </div>

          <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
            {planned.map((p) => {
              const d = parseIsoDate(p.date);
              const upcoming = p.date > todayIso;
              return (
                <li key={p.date}>
                  <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-[var(--bg-surface-3)]">
                    <input
                      type="checkbox"
                      checked={selected.has(p.date)}
                      onChange={() => toggleDate(p.date)}
                      className="mt-0.5 h-4 w-4 accent-[var(--brand-action)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[var(--text-ink)]">
                        {d ? formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' }) : p.date}
                        {d ? <span className="ml-2 font-normal text-[var(--text-ink-3)]">{formatDate(d, { weekday: 'long' })}</span> : null}
                      </span>
                      <span className="block truncate text-xs text-[var(--text-ink-2)]">{p.title}</span>
                      <span className="block text-[11px] text-[var(--text-ink-3)]">
                        {t('attendanceMatrix.weekLabel', { n: p.week })}
                        {upcoming ? ` · ${t('attendanceMatrix.plan.upcoming')}` : ''}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className={BTN_SECONDARY}>
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={chosen.length === 0 || busy} className={BTN_PRIMARY}>
              {t('attendanceMatrix.plan.submit')}
            </button>
          </div>
        </>
      )}
    </form>
  );
};

// ---------------------------------------------------------------------------
// Paste from spreadsheet: textarea with a live preview. Applies the same plan as Ctrl+V.
// ---------------------------------------------------------------------------

interface PasteDialogProps {
  open: boolean;
  onClose: () => void;
  /** Plans the paste against the current anchor and grid. */
  planFor: (text: string) => AttendancePastePlan;
  onApply: (changes: AttendanceCellChange[]) => void;
}

export const PasteDialog: React.FC<PasteDialogProps> = (props) => {
  const t = useT();
  return (
    <AnimatedModal
      open={props.open}
      onBackdropClick={props.onClose}
      ariaLabel={t('attendanceMatrix.paste.title')}
      panelClassName={`${PANEL} max-w-lg`}
    >
      <PasteForm {...props} />
    </AnimatedModal>
  );
};

const PasteForm: React.FC<PasteDialogProps> = ({ onClose, planFor, onApply }) => {
  const t = useT();
  const [text, setText] = useState('');
  const plan = useMemo(() => planFor(text), [planFor, text]);
  const hasText = text.trim() !== '';
  const blocked = plan.unrecognised.length > 0;
  const canApply = hasText && !blocked && plan.changes.length > 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canApply) return;
        onApply(plan.changes);
        onClose();
      }}
    >
      <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('attendanceMatrix.paste.title')}</h3>
      <p className="text-xs text-[var(--text-ink-3)]">{t('attendanceMatrix.paste.hint')}</p>
      <p className="text-xs text-[var(--text-ink-3)]">{t('attendanceMatrix.paste.anchorHint')}</p>

      <label className="sr-only" htmlFor="attendance-paste-text">
        {t('attendanceMatrix.paste.title')}
      </label>
      <textarea
        id="attendance-paste-text"
        autoFocus
        rows={8}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('attendanceMatrix.paste.placeholder')}
        className={`${INPUT} font-mono text-xs`}
      />

      <div className="space-y-1 text-xs" aria-live="polite">
        {hasText ? (
          <p className="text-[var(--text-ink-2)]">
            {t('attendanceMatrix.paste.preview', {
              changes: plan.changes.length,
              unchanged: plan.unchanged,
              unrecognised: plan.unrecognised.length,
            })}
          </p>
        ) : (
          <p className="text-[var(--text-ink-3)]">{t('attendanceMatrix.paste.placeholder')}</p>
        )}
        {hasText && plan.outside > 0 ? (
          <p className="text-[var(--text-ink-3)]">{t('attendanceMatrix.paste.outside', { count: plan.outside })}</p>
        ) : null}
        {blocked ? (
          <p role="alert" className="text-[var(--semantic-danger)]">
            {unrecognisedMessage(t, plan.unrecognised)}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onClose} className={BTN_SECONDARY}>
          {t('common.cancel')}
        </button>
        <button type="submit" disabled={!canApply} className={BTN_PRIMARY}>
          {t('attendanceMatrix.paste.apply')}
        </button>
      </div>
    </form>
  );
};
