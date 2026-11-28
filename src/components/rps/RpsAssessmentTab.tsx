import React, { useMemo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AssessmentComponent, AssessmentDetails, RpsPlan } from '../../types/lms';
import { useI18n } from '../../i18n';
import { weightTotals } from '../../shared/rpsPlan';
import { addAssessment, patchAssessment, removeOutcome, renameCode } from '../../shared/rpsPlanEdit';
import {
  ChipPicker,
  CodeInput,
  ConfirmDeleteButton,
  MoreDetails,
  AutoTextarea,
  NumberField,
  TextField,
  WeekChips,
  countFilled,
  type PickerOption,
} from './rpsFields';

interface RpsAssessmentTabProps {
  plan: RpsPlan;
  update: (change: (previous: RpsPlan) => RpsPlan) => void;
}

const TYPE_SUGGESTIONS = ['Kuis', 'Tugas', 'Proyek', 'Praktik', 'UTS', 'UAS', 'Kehadiran', 'Keaktifan', 'Bonus'];

const DETAIL_FIELDS: { key: keyof AssessmentDetails; labelKey: string; multiline: boolean; wide?: boolean }[] = [
  { key: 'description', labelKey: 'rps.assess.description', multiline: true, wide: true },
  { key: 'objectives', labelKey: 'rps.assess.objectives', multiline: true },
  { key: 'indicators', labelKey: 'rps.assess.indicators', multiline: true },
  { key: 'schedule', labelKey: 'rps.assess.schedule', multiline: false },
  { key: 'groupInfo', labelKey: 'rps.assess.groupInfo', multiline: false },
  { key: 'method', labelKey: 'rps.assess.method', multiline: false },
  { key: 'subCpmkNote', labelKey: 'rps.assess.subCpmkNote', multiline: false },
  { key: 'steps', labelKey: 'rps.assess.steps', multiline: true },
  { key: 'outputs', labelKey: 'rps.assess.outputs', multiline: true },
  { key: 'notes', labelKey: 'rps.assess.notes', multiline: true, wide: true },
];

export const RpsAssessmentTab: React.FC<RpsAssessmentTabProps> = ({ plan, update }) => {
  const { t } = useI18n();
  const { total, remaining } = useMemo(() => weightTotals(plan.assessmentComponents), [plan.assessmentComponents]);
  const subOptions = useMemo<PickerOption[]>(
    () => plan.subCpmkOutcomes.map((item) => ({ code: item.code, label: item.description, group: item.cpmkCode })),
    [plan.subCpmkOutcomes]
  );

  const weeksFor = (code: string) =>
    plan.sections
      .filter((section) => (section.assessmentCodes ?? []).includes(code))
      .map((section) => section.week)
      .sort((a, b) => a - b);

  const hasAnyWeight = plan.assessmentComponents.some((item) => item.weight !== null);
  const tone =
    !hasAnyWeight || total === 100
      ? total === 100
        ? 'ok'
        : 'idle'
      : total > 100
        ? 'over'
        : 'under';
  const barColor =
    tone === 'ok'
      ? 'bg-[var(--semantic-success)]'
      : tone === 'over'
        ? 'bg-[var(--semantic-danger)]'
        : 'bg-[var(--brand-action)]';

  const renderRow = (item: AssessmentComponent) => {
    const details = item.details ?? {};
    const patchDetails = (patch: AssessmentDetails) =>
      update((previous) => patchAssessment(previous, item.code, { details: { ...details, ...patch } }));
    const filled = countFilled([
      item.bonusMax,
      ...(item.subCpmkCodes?.length ? ['x'] : []),
      ...DETAIL_FIELDS.map((field) => details[field.key]),
    ]);
    return (
      <div
        key={item.code}
        data-rps-assessment={item.code}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-3"
      >
        <div className="flex items-start gap-2">
          <CodeInput
            value={item.code}
            ariaLabel={t('rps.outcomes.codeAria', { code: item.code })}
            onCommit={(next) => update((previous) => renameCode(previous, 'assessment', item.code, next))}
            className="w-24 shrink-0"
          />
          <div className="flex-1 min-w-0">
            <AutoTextarea
              singleLine
              ariaLabel={t('rps.assess.titleAria', { code: item.code })}
              value={item.title}
              placeholder={t(item.kind === 'task' ? 'rps.assess.taskPlaceholder' : 'rps.assess.titlePlaceholder')}
              onChange={(title) => update((previous) => patchAssessment(previous, item.code, { title }))}
              className="font-semibold text-[14px]"
            />
          </div>
          <span
            className={`mt-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap ${
              item.kind === 'task'
                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
            }`}
          >
            {t(item.kind === 'task' ? 'rps.assess.kindTask' : 'rps.assess.kindComponent')}
          </span>
          <ConfirmDeleteButton
            label={t('rps.assess.delete', { code: item.code })}
            confirmLabel={t('rps.confirmDelete')}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            onConfirm={() => update((previous) => removeOutcome(previous, 'assessment', item.code))}
          />
        </div>

        <div className="grid gap-3 grid-cols-[minmax(0,1fr)_120px]">
          <TextField
            label={t('rps.assess.typeLabel')}
            list="rps-assessment-types"
            ariaLabel={t('rps.assess.typeAria', { code: item.code })}
            value={item.componentType ?? ''}
            placeholder={t('rps.assess.typePlaceholder')}
            onChange={(value) =>
              update((previous) => patchAssessment(previous, item.code, { componentType: value || undefined }))
            }
          />
          <NumberField
            label={t('rps.assess.weightLabel')}
            ariaLabel={t('rps.assess.weightAria', { code: item.code })}
            value={item.weight}
            step={0.5}
            placeholder="%"
            onChange={(weight) => update((previous) => patchAssessment(previous, item.code, { weight }))}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('rps.assess.usedIn')}</span>
          <WeekChips
            weeks={weeksFor(item.code)}
            emptyLabel={t('rps.assess.noWeeks')}
            weekLabel={(week) => t('rps.weekShort', { week })}
          />
        </div>

        <MoreDetails filled={filled} defaultOpen={item.kind === 'task' && filled === 0}>
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-[var(--text-ink-2)]">{t('rps.assess.linkedSub')}</p>
            <ChipPicker
              options={subOptions}
              selected={item.subCpmkCodes ?? []}
              ariaLabel={t('rps.assess.pickSubAria', { code: item.code })}
              addLabel={t('rps.plan.colSub')}
              emptyLabel={t('rps.plan.link')}
              onToggle={(code) =>
                update((previous) => {
                  const current = item.subCpmkCodes ?? [];
                  const next = current.includes(code) ? current.filter((c) => c !== code) : [...current, code];
                  const { subCpmkCodes: _drop, ...rest } = previous.assessmentComponents.find((a) => a.code === item.code) ?? item;
                  return {
                    ...previous,
                    assessmentComponents: previous.assessmentComponents.map((a) =>
                      a.code === item.code ? (next.length ? { ...rest, subCpmkCodes: next } : rest) : a
                    ),
                  };
                })
              }
            />
          </div>
          <NumberField
            label={t('rps.assess.bonusMax')}
            hint={t('rps.assess.bonusHint')}
            value={item.bonusMax}
            onChange={(bonusMax) =>
              update((previous) => patchAssessment(previous, item.code, { bonusMax: bonusMax ?? undefined }))
            }
          />
          {DETAIL_FIELDS.map((field) => (
            <TextField
              key={field.key}
              label={t(field.labelKey as 'rps.assess.description')}
              value={details[field.key] ?? ''}
              multiline={field.multiline}
              rows={2}
              className={field.wide ? 'sm:col-span-2' : undefined}
              onChange={(value) => patchDetails({ [field.key]: value })}
            />
          ))}
        </MoreDetails>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-24 space-y-4">
      <div
        data-rps-weight-total={total}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2"
      >
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm font-semibold text-[var(--text-ink)]">{t('rps.assess.totalTitle')}</p>
          <p
            role="status"
            className={`text-sm font-mono-tabular font-semibold ${
              tone === 'over'
                ? 'text-[var(--semantic-danger)]'
                : tone === 'ok'
                  ? 'text-[var(--semantic-success)]'
                  : 'text-[var(--text-ink)]'
            }`}
          >
            {t('rps.assess.totalValue', { total })}
            <span className="ml-2 text-xs font-normal text-[var(--text-ink-3)]">
              {remaining >= 0
                ? t('rps.assess.remaining', { remaining })
                : t('rps.assess.over', { over: Math.abs(remaining) })}
            </span>
          </p>
        </div>
        <div className="h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden" aria-hidden="true">
          <div className={`h-full ${barColor} transition-all`} style={{ width: `${Math.min(100, Math.max(0, total))}%` }} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => update((previous) => addAssessment(previous, 'task'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          {t('rps.assess.addTask')}
        </button>
        <button
          type="button"
          onClick={() => update((previous) => addAssessment(previous, 'component'))}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          {t('rps.assess.addComponent')}
        </button>
      </div>

      <datalist id="rps-assessment-types">
        {TYPE_SUGGESTIONS.map((type) => (
          <option key={type} value={type} />
        ))}
      </datalist>

      {plan.assessmentComponents.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-ink-3)]">
          {t('rps.assess.empty')}
        </p>
      ) : (
        <div className="space-y-2.5">{plan.assessmentComponents.map(renderRow)}</div>
      )}
    </div>
  );
};
