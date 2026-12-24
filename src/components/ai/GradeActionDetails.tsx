import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Undo2 } from 'lucide-react';
import type { CourseItemChangePayload } from '../../shared/courseItemChange';
import type { TidyFilesActionPayload } from '../../shared/lecturerAssistant';
import { TidyFilesModal } from '../files/TidyFilesModal';
import type { PeopleStepPayload } from '../../shared/peopleStep';
import type { GradingActionPayload } from '../../shared/gradingAction';
import type { GradeSetupPayload } from '../../shared/gradeSetup';
import {
  planScoreBatch,
  type PlannedScoreCell,
  type PlannedScoreRow,
  type ScoreBatchPayload,
  type ScoreValue,
} from '../../shared/scoreBatch';
import { useI18n } from '../../i18n';

const FIELD =
  'rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs px-2 py-1.5 min-h-9 sm:min-h-0';

const isProblem = (cell: PlannedScoreCell) =>
  cell.state === 'over_max' || cell.state === 'invalid' || cell.state === 'duplicate' || cell.state === 'no_student';

/** Scores the helper prepared: who gets what, what is there now, and what still needs a decision. */
export const ScoreBatchDetails: React.FC<{
  payload: ScoreBatchPayload;
  editing: boolean;
  readOnly: boolean;
  saved: boolean;
  onChange: (next: ScoreBatchPayload) => void;
}> = ({ payload, editing, readOnly, saved, onChange }) => {
  const { t } = useI18n();
  const plan = useMemo(() => planScoreBatch(payload), [payload]);
  const problemsFirst = useMemo(() => {
    const rank = (r: PlannedScoreRow) => (r.cells.some(isProblem) || r.row.problem ? 0 : 1);
    return [...plan.rows].sort((a, b) => rank(a) - rank(b));
    // The order stays put while the lecturer fixes rows, so a row does not jump away under the cursor.
  }, [payload.rows.length]);
  const planned = new Map(plan.rows.map((r) => [r.row.key, r]));
  const nameOf = new Map(payload.students.map((s) => [s.id, s.nim ? `${s.name} (${s.nim})` : s.name]));

  const setRow = (key: string, patch: Partial<ScoreBatchPayload['rows'][number]>) =>
    onChange({ ...payload, rows: payload.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) });

  const show = (value: ScoreValue | null) =>
    value?.status === 'excused' ? t('aiStudio.scores.excused') : value?.score ?? t('aiStudio.scores.empty');

  const note = (cell: PlannedScoreCell, max: number) => {
    if (cell.state === 'over_max') return t('aiStudio.scores.overMax', { max });
    if (cell.state === 'invalid') return t('aiStudio.scores.invalid');
    if (cell.state === 'no_student' && saved) return t('aiStudio.scores.notSaved');
    if (cell.state === 'duplicate') return t('aiStudio.scores.duplicate');
    if (cell.state === 'kept') return t('aiStudio.scores.kept');
    if (cell.state === 'same') return t('aiStudio.scores.same');
    return null;
  };

  return (
    <div className="space-y-2.5 text-xs">
      <p className="font-semibold text-sm text-[var(--text-ink)]">
        {payload.columns.map((c) => c.title).join(', ')}
        {payload.className ? ` · ${t('aiStudio.scores.class', { name: payload.className })}` : ''}
      </p>
      <p className="text-[var(--text-ink-2)]">
        {t(saved ? 'aiStudio.scores.savedCount' : 'aiStudio.scores.willSave', { count: plan.saveCount })}
        {plan.keptCount > 0 ? ` · ${t('aiStudio.scores.keptCount', { count: plan.keptCount })}` : ''}
        {plan.sameCount > 0 ? ` · ${t('aiStudio.scores.sameCount', { count: plan.sameCount })}` : ''}
        {plan.problemCount > 0 ? (
          <span className="text-[var(--semantic-warning)] font-semibold">
            {' · '}
            {t(saved ? 'aiStudio.scores.notSavedCount' : 'aiStudio.scores.problemCount', { count: plan.problemCount })}
          </span>
        ) : null}
      </p>
      {!readOnly && (plan.keptCount > 0 || payload.replaceExisting) && (
        <label className="flex items-center gap-2 min-h-9 sm:min-h-0 text-[var(--text-ink)]">
          <input
            type="checkbox"
            checked={payload.replaceExisting}
            onChange={(e) => onChange({ ...payload, replaceExisting: e.target.checked })}
          />
          {t('aiStudio.scores.replace')}
        </label>
      )}

      <div className="max-h-80 overflow-auto rounded-lg border border-[var(--border-subtle)]">
        <table className="w-full text-left">
          <thead className="text-[11px] text-[var(--text-ink-3)]">
            <tr className="border-b border-[var(--border-subtle)]">
              <th className="px-2.5 py-1.5 font-medium">{t('aiStudio.scores.student')}</th>
              {payload.columns.map((c) => (
                <th key={c.id} className="px-2.5 py-1.5 font-medium">
                  {c.title} <span className="whitespace-nowrap">({t('aiStudio.scores.max', { max: c.maxPoints })})</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {problemsFirst.map(({ row: { key } }) => {
              const item = planned.get(key);
              if (!item) return null;
              const { row, student, cells } = item;
              const others = payload.students.filter((s) => !row.candidates?.includes(s.id));
              return (
                <tr key={key} className="align-top">
                  <td className="px-2.5 py-1.5 min-w-40">
                    {row.problem && !readOnly ? (
                      <div className="space-y-1">
                        <p className="text-[var(--semantic-warning)] font-medium">
                          {t(`aiStudio.scores.problem.${row.problem}`, { name: row.source })}
                        </p>
                        <select
                          value={row.studentId ?? ''}
                          aria-label={t('aiStudio.scores.choose')}
                          onChange={(e) => setRow(key, { studentId: e.target.value || null })}
                          className={`${FIELD} w-full`}
                        >
                          <option value="">{t('aiStudio.scores.choose')}</option>
                          {row.candidates?.map((id) => (
                            <option key={id} value={id}>
                              {nameOf.get(id)}
                            </option>
                          ))}
                          {others.length > 0 && (
                            <optgroup label={t('aiStudio.scores.allStudents')}>
                              {others.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {nameOf.get(s.id)}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    ) : (
                      <>
                        <p className="font-medium text-[var(--text-ink)]">{student?.name ?? row.source}</p>
                        {student?.nim ? <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular">{student.nim}</p> : null}
                      </>
                    )}
                  </td>
                  {cells.map((cell, i) => {
                    const col = payload.columns[i];
                    const why = note(cell, col.maxPoints);
                    return (
                      <td key={cell.columnId} className="px-2.5 py-1.5">
                        {(editing || cell.state === 'over_max' || cell.state === 'invalid') && !readOnly ? (
                          <input
                            value={row.values[cell.columnId] ?? ''}
                            aria-label={`${col.title}, ${student?.name ?? row.source}`}
                            onChange={(e) => setRow(key, { values: { ...row.values, [cell.columnId]: e.target.value } })}
                            className={`${FIELD} w-20`}
                          />
                        ) : cell.state === 'blank' ? (
                          <span className="text-[var(--text-ink-3)]">{t('aiStudio.scores.empty')}</span>
                        ) : cell.state === 'save' ? (
                          <span className="inline-flex items-center gap-1 font-mono-tabular whitespace-nowrap">
                            {cell.before && (
                              <>
                                <span className="text-[var(--text-ink-3)]">{show(cell.before)}</span>
                                <ArrowRight className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                              </>
                            )}
                            <span className="font-semibold text-[var(--text-ink)]">{show(cell.after)}</span>
                          </span>
                        ) : (
                          <span className="font-mono-tabular text-[var(--text-ink-2)]">
                            {isProblem(cell) ? row.values[cell.columnId] : show(cell.state === 'kept' ? cell.before : cell.after)}
                          </span>
                        )}
                        {why && (
                          <p className={`text-[11px] ${isProblem(cell) ? 'text-[var(--semantic-warning)]' : 'text-[var(--text-ink-3)]'}`}>
                            {cell.state === 'kept' ? `${why} (${show(cell.after)})` : why}
                          </p>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/** Column and weight changes, one line each. */
export const GradeSetupDetails: React.FC<{ payload: GradeSetupPayload }> = ({ payload }) => {
  const { t } = useI18n();
  const lines: Array<{ key: string; text: string; danger?: boolean }> = [
    ...payload.remove.map((r) => ({
      key: `r-${r.column}`,
      danger: true,
      text: t('aiStudio.gradeTable.remove', { title: r.title, count: r.scoreCount }),
    })),
    ...payload.edit.flatMap((e) => [
      ...(e.title !== e.before.title
        ? [{ key: `t-${e.column}`, text: t('aiStudio.gradeTable.rename', { from: e.before.title, to: e.title }) }]
        : []),
      ...(e.maxPoints !== e.before.maxPoints
        ? [{ key: `m-${e.column}`, text: t('aiStudio.gradeTable.max', { title: e.title, from: e.before.maxPoints, to: e.maxPoints }) }]
        : []),
    ]),
    ...payload.add.map((a) => ({
      key: `a-${a.title}`,
      text: a.bonus
        ? t('aiStudio.gradeTable.addBonus', { title: a.title, max: a.maxPoints })
        : a.group
          ? t('aiStudio.gradeTable.addInGroup', { title: a.title, max: a.maxPoints, group: a.group })
          : t('aiStudio.gradeTable.add', { title: a.title, max: a.maxPoints, weight: a.weight ?? 0 }),
    })),
    ...payload.weights.map((w) => ({
      key: `w-${w.component}`,
      text: t('aiStudio.gradeTable.weight', { title: w.title, from: w.before, to: w.weight }),
    })),
  ];
  return (
    <div className="space-y-2 text-xs">
      {payload.className && (
        <p className="font-semibold text-sm text-[var(--text-ink)]">{t('aiStudio.gradeTable.onlyClass', { name: payload.className })}</p>
      )}
      <ul className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
        {lines.map((line) => (
          <li key={line.key} className={`px-2.5 py-2 ${line.danger ? 'text-[var(--semantic-danger)] font-medium' : 'text-[var(--text-ink)]'}`}>
            {line.text}
          </li>
        ))}
      </ul>
      <p className={payload.totalAfter === 100 ? 'text-[var(--text-ink-3)]' : 'text-[var(--semantic-warning)] font-medium'}>
        {t('aiStudio.gradeTable.total', { total: payload.totalAfter })}
      </p>
    </div>
  );
};

/** A grading step: who it touches, and for sharing exactly which scores students will see. */
export const GradingStepDetails: React.FC<{
  payload: GradingActionPayload;
  readOnly: boolean;
  onChange: (next: GradingActionPayload) => void;
}> = ({ payload, readOnly, onChange }) => {
  const { t, formatDate } = useI18n();
  const { kind, rows } = payload;
  // Sharing and hiding always count for the whole class, so there is nothing to pick.
  const canPick = kind !== 'share' && kind !== 'hide';
  const chosen = rows.filter((r) => r.include).length;
  const unsure = rows.filter((r) => r.uncertain).length;
  const score = (value: number | null) => value ?? t('aiStudio.scores.empty');

  return (
    <div className="space-y-2 text-xs">
      <div>
        <p className="font-semibold text-sm text-[var(--text-ink)]">{payload.title}</p>
        <p className="text-[var(--text-ink-3)]">
          {payload.className ? t('aiStudio.scores.class', { name: payload.className }) : t('aiStudio.grading.allClasses')}
        </p>
      </div>
      <p className={kind === 'share' ? 'font-medium text-[var(--semantic-warning)]' : 'text-[var(--text-ink-2)]'}>
        {t(`aiStudio.grading.about.${kind}`, { count: kind === 'start_ai' ? payload.readCount ?? 0 : chosen })}
      </p>
      {kind === 'start_ai' && (payload.skippedCount ?? 0) > 0 && (
        <p className="text-[var(--text-ink-3)]">{t('aiStudio.grading.skipped', { count: payload.skippedCount ?? 0 })}</p>
      )}
      {kind === 'start_ai' && payload.costUsd !== undefined && (
        <p className="text-[var(--text-ink-3)]">{t('aiStudio.grading.cost', { cost: payload.costUsd.toFixed(2) })}</p>
      )}
      {unsure > 0 && <p className="text-[var(--semantic-warning)]">{t('aiStudio.grading.unsureCount', { count: unsure })}</p>}
      {payload.rubricMissing && <p className="text-[var(--semantic-warning)]">{t('aiStudio.grading.rubricMissing')}</p>}
      {payload.note && (
        <p className="text-[var(--text-ink)] whitespace-pre-wrap">
          {payload.note}
          {payload.dueAt ? ` (${t('aiStudio.grading.due', { date: formatDate(payload.dueAt) })})` : ''}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.id} className={`px-2.5 py-2 ${row.include ? '' : 'text-[var(--text-ink-3)]'}`}>
              <div className="flex items-start justify-between gap-3">
                <label className="flex items-start gap-2 min-w-0">
                  {canPick && (
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={row.include}
                      disabled={readOnly}
                      onChange={(e) =>
                        onChange({ ...payload, rows: rows.map((r) => (r.id === row.id ? { ...r, include: e.target.checked } : r)) })
                      }
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{row.name}</span>
                    <span className="block text-[var(--text-ink-3)]">{row.nim}</span>
                    {row.blocked && <span className="block text-[var(--semantic-warning)]">{t('aiStudio.grading.blocked')}</span>}
                    {row.uncertain && <span className="block text-[var(--semantic-warning)]">{t('aiStudio.grading.unsure')}</span>}
                  </span>
                </label>
                {kind !== 'request_revision' && (
                  <span className="shrink-0 font-mono-tabular">
                    {row.before !== null && row.before !== row.after ? `${row.before} → ` : ''}
                    {score(row.after)}
                    {row.after !== null ? ` / ${payload.maxPoints}` : ''}
                  </span>
                )}
              </div>
              {row.feedback && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-[var(--text-ink-3)]">{t('aiStudio.grading.feedback')}</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words text-[var(--text-ink-2)]">{row.feedback}</p>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** What changes on a task or live class that already exists. */
export const CourseItemDetails: React.FC<{ payload: CourseItemChangePayload }> = ({ payload }) => {
  const { t, formatDate } = useI18n();
  const show = (c: CourseItemChangePayload['changes'][number], side: 'before' | 'after') => {
    const value = c[side];
    if (c.field === 'class') return c[`${side}Name`] ?? t('aiStudio.grading.allClasses');
    if (c.field === 'posted') return t(value ? 'aiStudio.item.posted' : 'aiStudio.item.draft');
    if (c.field === 'results') return t(value ? 'aiStudio.item.shown' : 'aiStudio.item.hidden');
    if (c.field === 'inTrash') return t(value ? 'aiStudio.item.inTrash' : 'aiStudio.item.notInTrash');
    if (c.field === 'folder') return c[`${side}Name`] ?? t('aiStudio.item.noFolder');
    if (c.field === 'visibleTo') {
      return value === 'all' ? t('aiStudio.item.everyone') : value === 'lecturer_only' ? t('aiStudio.item.onlyMe') : c[`${side}Name`] ?? '-';
    }
    if (c.field === 'status') return t(`aiStudio.item.status.${value as 'draft' | 'scheduled' | 'live' | 'completed' | 'cancelled'}`);
    if ((c.field === 'dueDate' || c.field === 'date') && value) return formatDate(`${value}T12:00:00`);
    return value === null || value === '' ? '-' : String(value);
  };
  return (
    <div className="space-y-2 text-xs">
      <div>
        <p className="font-semibold text-sm text-[var(--text-ink)]">{payload.title}</p>
        {(payload.kind === 'task' || payload.kind === 'live_class') && (
          <p className="text-[var(--text-ink-3)]">
            {payload.className ? t('aiStudio.scores.class', { name: payload.className }) : t('aiStudio.grading.allClasses')}
          </p>
        )}
      </div>
      {payload.remove ? (
        <p className="font-medium text-[var(--semantic-danger)]">
          {t(`aiStudio.item.remove.${payload.kind}`)}
          {payload.answerCount > 0 ? ` ${t('aiStudio.item.removeAnswers', { count: payload.answerCount })}` : ''}
        </p>
      ) : (
        <ul className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
          {payload.changes.map((c) => (
            <li key={c.field} className="px-2.5 py-2 flex flex-wrap justify-between gap-x-3 text-[var(--text-ink)]">
              <span className="text-[var(--text-ink-3)]">{t(`aiStudio.item.field.${c.field}`)}</span>
              <span className="break-words min-w-0">
                {show(c, 'before')} → <span className="font-medium">{show(c, 'after')}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Students who change class or course, or an answer to a question. The answer can be edited before it is posted. */
export const PeopleStepDetails: React.FC<{
  payload: PeopleStepPayload;
  readOnly: boolean;
  onChange: (next: PeopleStepPayload) => void;
}> = ({ payload, readOnly, onChange }) => {
  const { t } = useI18n();
  if (payload.kind === 'answer_question') {
    return (
      <div className="space-y-2 text-xs">
        <p className="font-semibold text-sm text-[var(--text-ink)]">{payload.question?.title}</p>
        <p className="text-[var(--text-ink-3)]">{payload.question?.author}</p>
        <p className="whitespace-pre-wrap break-words text-[var(--text-ink-2)]">{payload.question?.body}</p>
        <label className="block space-y-1">
          <span className="text-[var(--text-ink-3)]">{t('aiStudio.people.answer')}</span>
          <textarea
            className={`${FIELD} w-full`}
            rows={5}
            maxLength={5000}
            value={payload.answer ?? ''}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...payload, answer: e.target.value })}
          />
        </label>
        <p className="text-[var(--text-ink-3)]">{t('aiStudio.people.answerNote')}</p>
      </div>
    );
  }
  const noClass = t('aiStudio.people.noClass');
  return (
    <div className="space-y-2 text-xs">
      <p className={payload.kind === 'remove_students' ? 'font-medium text-[var(--semantic-danger)]' : 'font-semibold text-sm text-[var(--text-ink)]'}>
        {t(`aiStudio.people.about.${payload.kind}`, { count: payload.students.length, name: payload.task?.title ?? payload.toName ?? noClass })}
      </p>
      {payload.kind === 'remind_students' && <p className="text-[var(--text-ink-3)]">{t('aiStudio.people.remindNote')}</p>}
      {payload.kind === 'move_students' && <p className="text-[var(--text-ink-3)]">{t('aiStudio.people.scoresStay')}</p>}
      <ul className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
        {payload.students.map((s) => (
          <li key={s.id} className="px-2.5 py-2 flex justify-between gap-3">
            <span className="min-w-0">
              <span className="block font-medium break-words text-[var(--text-ink)]">{s.name}</span>
              <span className="block text-[var(--text-ink-3)]">{s.nim}</span>
            </span>
            {payload.kind === 'move_students' && (
              <span className="shrink-0">
                {s.from ?? noClass} → {payload.toName ?? noClass}
              </span>
            )}
          </li>
        ))}
      </ul>
      {payload.unknownNims.length > 0 && (
        <p className="text-[var(--semantic-warning)]">{t('aiStudio.people.unknown', { names: payload.unknownNims.join(', ') })}</p>
      )}
    </div>
  );
};

/** How many files go where, with the full before and after list one tap away. */
export const TidyFilesDetails: React.FC<{ payload: TidyFilesActionPayload; courseId: string; canOpen: boolean }> = ({ payload, courseId, canOpen }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2 text-xs">
      <p className="font-semibold text-sm text-[var(--text-ink)]">
        {t('files.tidy.summary', { files: payload.files, folders: payload.folders.length, renamed: payload.renamed })}
      </p>
      <ul className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto text-[var(--text-ink)]">
        {[...payload.folders, ...(payload.copies > 0 ? [{ name: t('files.tidy.duplicates'), count: payload.copies }] : [])].map((f) => (
          <li key={f.name} className="px-2.5 py-2 flex justify-between gap-3">
            <span className="min-w-0 break-words">{f.name}</span>
            <span className="shrink-0 font-mono-tabular text-[var(--text-ink-3)]">{f.count}</span>
          </li>
        ))}
      </ul>
      {canOpen && (
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-[var(--brand-text)] underline underline-offset-2 min-h-9 sm:min-h-0">
          {t('files.tidy.seeAll')}
        </button>
      )}
      <TidyFilesModal open={open} courseId={courseId} onClose={() => setOpen(false)} viewOnly />
    </div>
  );
};

/** Take back a saved action, for as long as that is possible. */
export const UndoAction: React.FC<{
  expiresAt: string;
  undone?: { skipped: string[] };
  busy: boolean;
  onUndo: () => void;
}> = ({ expiresAt, undone, busy, onUndo }) => {
  const { t, formatTime, formatDateTime } = useI18n();
  const [expired, setExpired] = useState(() => Date.parse(expiresAt) <= Date.now());
  useEffect(() => {
    if (expired) return;
    const id = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(expiresAt) - Date.now()));
    return () => window.clearTimeout(id);
  }, [expired, expiresAt]);

  if (undone) {
    return (
      <p className="text-xs text-[var(--text-ink-2)]">
        {t('aiStudio.undo.done')}
        {undone.skipped.length > 0 ? ` ${t('aiStudio.undo.skipped', { names: undone.skipped.join(', ') })}` : ''}
      </p>
    );
  }
  if (expired) return null;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onUndo}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 sm:min-h-0 rounded-lg text-xs font-semibold border border-[var(--border-strong)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
    >
      <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
      {t('aiStudio.undo.button', {
        time: Date.parse(expiresAt) - Date.now() > 24 * 3_600_000 ? formatDateTime(expiresAt) : formatTime(expiresAt, { hour: '2-digit', minute: '2-digit' }),
      })}
    </button>
  );
};
