import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useT } from '../../../i18n';
import { LanguageSwitcher } from '../../LanguageSwitcher';
import { ThemeToggle } from '../../ThemeToggle';
import { Select } from './Select';
import { DateField } from './DateField';
import { TimeField } from './TimeField';
import { DateTimeField } from './DateTimeField';

interface ControlsLabProps {
  onClose?: () => void;
}

export const ControlsLab: React.FC<ControlsLabProps> = ({ onClose }) => {
  const t = useT();
  const [basic, setBasic] = useState('a1');
  const [comfortable, setComfortable] = useState('b1');
  const [grouped, setGrouped] = useState('berlin');
  const [longVal, setLongVal] = useState('item-120');
  const [narrow, setNarrow] = useState('id');
  const [tableVals, setTableVals] = useState<Record<number, string>>({
    0: 'present',
    1: 'late',
    2: 'absent',
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [modalVal, setModalVal] = useState('draft');
  const [dateVal, setDateVal] = useState('2026-12-01');
  const [dateBounded, setDateBounded] = useState('2026-12-10');
  const [timeVal, setTimeVal] = useState('14:30');
  const [dateTimeVal, setDateTimeVal] = useState('2026-12-15T09:00');
  const [checkedA, setCheckedA] = useState(true);
  const [checkedB, setCheckedB] = useState(false);
  const [radioVal, setRadioVal] = useState('a');
  const [numVal, setNumVal] = useState('85');
  const [switchOn, setSwitchOn] = useState(true);
  const indetRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (indetRef.current) indetRef.current.indeterminate = true;
  }, []);

  const longItems = useMemo(
    () =>
      Array.from({ length: 200 }, (_, i) => ({
        value: `item-${i + 1}`,
        label: t('controls.lab.longItem', { index: i + 1 }),
      })),
    [t]
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] p-6 sm:p-8 space-y-6">
      <header className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('controls.lab.back')}</span>
            </button>
          )}
          <div>
            <h1 className="text-xl font-bold tracking-tight">{t('controls.lab.title')}</h1>
            <p className="text-xs text-[var(--text-ink-3)]">{t('controls.lab.subtitle')}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </header>

      <main className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="bento-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">{t('controls.lab.basicTitle')}</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-basic" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.compactLabel')}
              </label>
              <Select
                id="lab-basic"
                value={basic}
                onChange={(e) => setBasic(e.target.value)}
                className="w-48"
              >
                <option value="a1">Anfänger A1</option>
                <option value="a2" disabled>
                  Aufbau A2 ({t('controls.lab.disabledTag')})
                </option>
                <option value="b1">Brücke B1</option>
                <option value="b2">Mittelstufe B2</option>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-comfortable" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.comfortableLabel')}
              </label>
              <Select
                id="lab-comfortable"
                sizeVariant="comfortable"
                value={comfortable}
                onChange={(e) => setComfortable(e.target.value)}
                className="w-48"
              >
                <option value="a1">Anfänger A1</option>
                <option value="b1">Brücke B1</option>
                <option value="c1">Oberstufe C1</option>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-disabled" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.disabledLabel')}
              </label>
              <Select id="lab-disabled" value="a1" disabled className="w-48">
                <option value="a1">Anfänger A1</option>
              </Select>
            </div>
          </div>
        </section>

        <section className="bento-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">{t('controls.lab.groupsAndLongTitle')}</h2>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-grouped" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.optgroupLabel')}
              </label>
              <Select
                id="lab-grouped"
                value={grouped}
                onChange={(e) => setGrouped(e.target.value)}
                className="w-52"
              >
                <optgroup label="Deutschland">
                  <option value="berlin">Berlin</option>
                  <option value="munich">München</option>
                  <option value="hamburg">Hamburg</option>
                </optgroup>
                <optgroup label="Indonesia">
                  <option value="bandung">Bandung</option>
                  <option value="jakarta">Jakarta</option>
                  <option value="yogyakarta" disabled>
                    Yogyakarta
                  </option>
                </optgroup>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-long" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.longListLabel')}
              </label>
              <Select
                id="lab-long"
                value={longVal}
                onChange={(e) => setLongVal(e.target.value)}
                className="w-52"
              >
                {longItems.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-narrow" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.narrowLabel')}
              </label>
              <Select
                id="lab-narrow"
                value={narrow}
                onChange={(e) => setNarrow(e.target.value)}
                className="w-24"
              >
                <option value="id">ID</option>
                <option value="en">EN</option>
                <option value="de">DE</option>
              </Select>
            </div>
          </div>
        </section>

        <section className="bento-card p-5 space-y-3 md:col-span-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">{t('controls.lab.tableTitle')}</h2>
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="btn-brand px-3.5 py-1.5 rounded-full text-xs font-semibold"
            >
              {t('controls.lab.openModalBtn')}
            </button>
          </div>
          <div className="overflow-x-auto max-h-48 border border-[var(--border-subtle)] rounded-xl">
            <table className="min-w-[760px] w-full text-xs border-collapse">
              <thead className="sticky top-0 z-20 bg-[var(--bg-surface-2)]">
                <tr>
                  <th className="text-left px-3 py-2 font-semibold">Student</th>
                  <th className="text-left px-3 py-2 font-semibold">Session 1</th>
                  <th className="text-left px-3 py-2 font-semibold">Session 2</th>
                  <th className="text-left px-3 py-2 font-semibold">Session 3</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {[0, 1, 2].map((row) => (
                  <tr key={row} className="bg-[var(--bg-surface)]">
                    <td className="px-3 py-2 font-medium">Student {row + 1}</td>
                    <td className="px-3 py-2">
                      <Select
                        aria-label={`Student ${row + 1} status`}
                        value={tableVals[row]}
                        onChange={(e) =>
                          setTableVals((prev) => ({ ...prev, [row]: e.target.value }))
                        }
                        className="w-36"
                      >
                        <option value="present">Present</option>
                        <option value="late">Late</option>
                        <option value="absent">Absent</option>
                      </Select>
                    </td>
                    <td className="px-3 py-2 text-[var(--text-ink-3)]">OK</td>
                    <td className="px-3 py-2 text-[var(--text-ink-3)]">OK</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bento-card p-5 space-y-3 md:col-span-2">
          <h2 className="text-sm font-semibold">{t('controls.lab.dateTimeTitle')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-date" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.dateLabel')} ({dateVal || 'empty'})
              </label>
              <DateField
                id="lab-date"
                value={dateVal}
                onChange={(e) => setDateVal(e.target.value)}
                className="w-44"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-date-minmax" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.dateMinMaxLabel')}
              </label>
              <DateField
                id="lab-date-minmax"
                value={dateBounded}
                min="2026-12-01"
                max="2026-12-20"
                onChange={(e) => setDateBounded(e.target.value)}
                className="w-44"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-time" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.timeLabel')} ({timeVal || 'empty'})
              </label>
              <TimeField
                id="lab-time"
                value={timeVal}
                step={300}
                onChange={(e) => setTimeVal(e.target.value)}
                className="w-36"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-datetime" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.dateTimeLabel')} ({dateTimeVal || 'empty'})
              </label>
              <DateTimeField
                id="lab-datetime"
                value={dateTimeVal}
                onChange={(e) => setDateTimeVal(e.target.value)}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="lab-date-disabled" className="text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.disabledLabel')}
              </label>
              <DateField
                id="lab-date-disabled"
                value="2026-12-01"
                disabled
                className="w-44"
              />
            </div>
          </div>
        </section>

        <section className="bento-card p-5 space-y-4 md:col-span-2">
          <h2 className="text-sm font-semibold">{t('controls.lab.cssControlsTitle')}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[var(--text-ink-2)]">
            <div className="space-y-2">
              <p className="font-semibold text-[var(--text-ink)]">{t('controls.lab.checkboxRadioLabel')}</p>
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={checkedA} onChange={(e) => setCheckedA(e.target.checked)} />
                  <span>Checked</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={checkedB} onChange={(e) => setCheckedB(e.target.checked)} />
                  <span>Unchecked</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input ref={indetRef} type="checkbox" readOnly />
                  <span>Indeterminate</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked disabled readOnly />
                  <span>Disabled</span>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="lab-radio" checked={radioVal === 'a'} onChange={() => setRadioVal('a')} />
                  <span>Option A</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="lab-radio" checked={radioVal === 'b'} onChange={() => setRadioVal('b')} />
                  <span>Option B</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="lab-radio-d" checked disabled readOnly />
                  <span>Disabled</span>
                </label>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor="lab-number" className="font-semibold text-[var(--text-ink)]">
                  {t('controls.lab.numberLabel')}
                </label>
                <input
                  id="lab-number"
                  type="number"
                  value={numVal}
                  onChange={(e) => setNumVal(e.target.value)}
                  className="w-28 h-7 px-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] font-mono-tabular"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-[var(--text-ink)]">{t('controls.lab.switchLabel')}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={switchOn}
                  aria-label={t('controls.lab.switchLabel')}
                  onClick={() => setSwitchOn((v) => !v)}
                  className="ctl-switch"
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <label htmlFor="lab-file" className="font-semibold text-[var(--text-ink)]">
                  {t('controls.lab.fileLabel')}
                </label>
                <input id="lab-file" type="file" className="text-xs max-w-[220px]" />
              </div>
            </div>
          </div>
        </section>
      </main>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('controls.lab.modalTitle')}
          className="fixed inset-0 z-50 bg-[var(--scrim)] flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div className="bento-card w-full max-w-md p-6 space-y-4">
            <h3 className="text-sm font-semibold">{t('controls.lab.modalTitle')}</h3>
            <div className="space-y-1.5">
              <label htmlFor="lab-modal-select" className="block text-xs text-[var(--text-ink-2)]">
                {t('controls.lab.modalFieldLabel')}
              </label>
              <Select
                id="lab-modal-select"
                sizeVariant="comfortable"
                value={modalVal}
                onChange={(e) => setModalVal(e.target.value)}
                className="w-full"
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </Select>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
              >
                {t('controls.lab.closeModalBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
