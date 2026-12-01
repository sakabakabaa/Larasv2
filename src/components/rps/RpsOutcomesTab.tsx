import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { CPMKOutcome, RpsPlan } from '../../types/lms';
import { useI18n } from '../../i18n';
import {
  addCpl,
  addCpmk,
  addSubCpmk,
  patchCpl,
  patchCpmk,
  patchSubCpmk,
  removeOutcome,
  renameCode,
} from '../../shared/rpsPlanEdit';
import {
  CodeInput,
  ConfirmDeleteButton,
  MoreDetails,
  NumberField,
  TextField,
  WeekChips,
  countFilled,
} from './rpsFields';
import { Select } from '../ui/controls';

interface RpsOutcomesTabProps {
  plan: RpsPlan;
  update: (change: (previous: RpsPlan) => RpsPlan) => void;
}

const TAXONOMY_LEVELS = [1, 2, 3, 4, 5, 6] as const;

export const RpsOutcomesTab: React.FC<RpsOutcomesTabProps> = ({ plan, update }) => {
  const { t } = useI18n();

  const weeksFor = (field: 'cpmkCodes' | 'subCpmkCodes', code: string) =>
    plan.sections
      .filter((section) => (section[field] ?? []).includes(code))
      .map((section) => section.week)
      .sort((a, b) => a - b);
  const weekLabel = (week: number) => t('rps.weekShort', { week });

  const cplCodes = new Set(plan.cplOutcomes.map((item) => item.code));
  const strayCpmk = plan.cpmkOutcomes.filter((item) => !cplCodes.has(item.cplCode));
  const details = plan.courseDetails;
  const patchDetails = (patch: Partial<RpsPlan['courseDetails']>) =>
    update((previous) => ({ ...previous, courseDetails: { ...previous.courseDetails, ...patch } }));

  const renderCpmk = (cpmk: CPMKOutcome) => {
    const subs = plan.subCpmkOutcomes.filter((item) => item.cpmkCode === cpmk.code);
    return (
      <div
        key={cpmk.code}
        data-rps-cpmk={cpmk.code}
        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-3"
      >
        <div className="flex items-start gap-2">
          <CodeInput
            value={cpmk.code}
            ariaLabel={t('rps.outcomes.codeAria', { code: cpmk.code })}
            onCommit={(next) => update((previous) => renameCode(previous, 'cpmk', cpmk.code, next))}
            className="w-24 shrink-0"
          />
          <TextField
            ariaLabel={t('rps.outcomes.cpmkDescAria', { code: cpmk.code })}
            value={cpmk.description}
            multiline
            rows={2}
            placeholder={t('rps.outcomes.cpmkPlaceholder')}
            onChange={(description) => update((previous) => patchCpmk(previous, cpmk.code, { description }))}
            className="flex-1"
          />
          <ConfirmDeleteButton
            label={t('rps.outcomes.deleteCpmk', { code: cpmk.code })}
            confirmLabel={t('rps.confirmDelete')}
            icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
            onConfirm={() => update((previous) => removeOutcome(previous, 'cpmk', cpmk.code))}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 pl-[104px]">
          <span className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('rps.outcomes.taughtIn')}</span>
          <WeekChips weeks={weeksFor('cpmkCodes', cpmk.code)} emptyLabel={t('rps.outcomes.noWeeks')} weekLabel={weekLabel} />
        </div>

        <div className="pl-[104px]">
          <MoreDetails filled={countFilled([cpmk.taxonomy, cpmk.weight, cpmk.criteria])}>
            <div className="space-y-1">
              <label className="block text-[11px] font-semibold text-[var(--text-ink-2)]" htmlFor={`tax-${cpmk.code}`}>
                {t('rps.outcomes.taxonomy')}
              </label>
              <Select
                id={`tax-${cpmk.code}`}
                value={cpmk.taxonomy ?? ''}
                onChange={(event) =>
                  update((previous) =>
                    patchCpmk(previous, cpmk.code, {
                      taxonomy: event.target.value === '' ? null : Number(event.target.value),
                    })
                  )
                }
                className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] text-[var(--text-ink)]"
              >
                <option value="">{t('rps.outcomes.taxonomyNone')}</option>
                {TAXONOMY_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {t(`rps.outcomes.bloom${level}` as 'rps.outcomes.bloom1')}
                  </option>
                ))}
              </Select>
            </div>
            <NumberField
              label={t('rps.outcomes.weight')}
              hint={t('rps.outcomes.weightHint')}
              value={cpmk.weight}
              onChange={(weight) => update((previous) => patchCpmk(previous, cpmk.code, { weight }))}
            />
            <TextField
              label={t('rps.outcomes.criteria')}
              value={cpmk.criteria ?? ''}
              multiline
              rows={2}
              className="sm:col-span-2"
              onChange={(criteria) => update((previous) => patchCpmk(previous, cpmk.code, { criteria }))}
            />
          </MoreDetails>
        </div>

        <div className="pl-6 space-y-2 border-l-2 border-[var(--border-subtle)] ml-3">
          {subs.map((sub) => (
            <div key={sub.code} data-rps-sub={sub.code} className="flex items-start gap-2">
              <CodeInput
                value={sub.code}
                ariaLabel={t('rps.outcomes.codeAria', { code: sub.code })}
                onCommit={(next) => update((previous) => renameCode(previous, 'subCpmk', sub.code, next))}
                className="w-24 shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-1.5">
                <TextField
                  ariaLabel={t('rps.outcomes.subDescAria', { code: sub.code })}
                  value={sub.description}
                  placeholder={t('rps.outcomes.subPlaceholder')}
                  onChange={(description) => update((previous) => patchSubCpmk(previous, sub.code, { description }))}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-ink-3)]">{t('rps.outcomes.taughtIn')}</span>
                  <WeekChips
                    weeks={weeksFor('subCpmkCodes', sub.code)}
                    emptyLabel={t('rps.outcomes.noWeeks')}
                    weekLabel={weekLabel}
                  />
                </div>
              </div>
              <ConfirmDeleteButton
                label={t('rps.outcomes.deleteSub', { code: sub.code })}
                confirmLabel={t('rps.confirmDelete')}
                icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                onConfirm={() => update((previous) => removeOutcome(previous, 'subCpmk', sub.code))}
              />
            </div>
          ))}
          <button
            type="button"
            onClick={() => update((previous) => addSubCpmk(previous, cpmk.code))}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            {t('rps.outcomes.addSub')}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-ink-3)]">
          {t('rps.outcomes.summary', {
            cpl: plan.cplOutcomes.length,
            cpmk: plan.cpmkOutcomes.length,
            sub: plan.subCpmkOutcomes.length,
          })}
        </p>
        <button
          type="button"
          onClick={() => update(addCpl)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          {t('rps.outcomes.addCpl')}
        </button>
      </div>

      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2">
        <p className="text-xs font-semibold text-[var(--text-ink)]">{t('rps.outcomes.courseDescription')}</p>
        <TextField
          ariaLabel={t('rps.outcomes.courseDescription')}
          value={details.description ?? ''}
          multiline
          rows={2}
          placeholder={t('rps.outcomes.courseDescriptionPlaceholder')}
          onChange={(description) => patchDetails({ description })}
        />
        <MoreDetails filled={countFilled([details.demonstrableOutcomes])}>
          <TextField
            label={t('rps.outcomes.demonstrable')}
            value={details.demonstrableOutcomes ?? ''}
            multiline
            rows={3}
            className="sm:col-span-2"
            onChange={(demonstrableOutcomes) => patchDetails({ demonstrableOutcomes })}
          />
        </MoreDetails>
      </div>

      {plan.cplOutcomes.length === 0 && plan.cpmkOutcomes.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-sm text-[var(--text-ink-3)]">
          {t('rps.outcomes.empty')}
        </p>
      )}

      {plan.cplOutcomes.map((cpl) => (
        <section
          key={cpl.code}
          data-rps-cpl={cpl.code}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-4 space-y-3"
        >
          <div className="flex items-start gap-2">
            <CodeInput
              value={cpl.code}
              ariaLabel={t('rps.outcomes.codeAria', { code: cpl.code })}
              onCommit={(next) => update((previous) => renameCode(previous, 'cpl', cpl.code, next))}
              className="w-24 shrink-0"
            />
            <TextField
              ariaLabel={t('rps.outcomes.cplDescAria', { code: cpl.code })}
              value={cpl.description}
              multiline
              rows={2}
              placeholder={t('rps.outcomes.cplPlaceholder')}
              onChange={(description) => update((previous) => patchCpl(previous, cpl.code, { description }))}
              className="flex-1"
            />
            <ConfirmDeleteButton
              label={t('rps.outcomes.deleteCpl', { code: cpl.code })}
              confirmLabel={t('rps.confirmDelete')}
              icon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
              onConfirm={() => update((previous) => removeOutcome(previous, 'cpl', cpl.code))}
            />
          </div>
          <div className="space-y-2.5 pl-4 sm:pl-8">
            {plan.cpmkOutcomes.filter((item) => item.cplCode === cpl.code).map(renderCpmk)}
            <button
              type="button"
              onClick={() => update((previous) => addCpmk(previous, cpl.code))}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {t('rps.outcomes.addCpmk')}
            </button>
          </div>
        </section>
      ))}

      {strayCpmk.length > 0 && (
        <section className="rounded-2xl border border-dashed border-[var(--semantic-warning)]/50 p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[var(--semantic-warning)]">{t('rps.outcomes.noCpl')}</p>
          {strayCpmk.map(renderCpmk)}
        </section>
      )}
    </div>
  );
};
