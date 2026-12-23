/** AI helper tools for scores and the grade table: read, prepare a card, and save what was confirmed. */
import type { AgentToolDeclaration } from '../aiService.ts';
import { buildAuthoritativeCourseGradebook, resolveGradebookClass } from '../courseGradebook.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import * as classGradebooksRepo from '../repositories/classGradebooksRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as gradebookRepo from '../repositories/gradebookRepo.ts';
import { applyGradeSetup } from '../repositories/gradeSetupRepo.ts';
import { saveUndo } from '../repositories/aiUndoRepo.ts';
import { isDeepStrictEqual } from 'node:util';
import type { ResolvedGradebookColumn } from '../../src/shared/gradebook.ts';
import { detectIdentifierColumns } from '../../src/shared/gradebookSpreadsheet.ts';
import {
  findGradeColumn,
  gradeSetupInputFrom,
  planGradeSetup,
  type GradeSetupPayload,
} from '../../src/shared/gradeSetup.ts';
import type {
  AttachedScoreTable,
  ExecutedLecturerActionResult,
  LecturerActionProposal,
} from '../../src/shared/lecturerAssistant.ts';
import {
  matchStudent,
  MAX_SCORE_BATCH_COLUMNS,
  MAX_SCORE_BATCH_ROWS,
  planScoreBatch,
  type ScoreBatchPayload,
  type ScoreBatchRow,
  type ScoreBatchStudent,
} from '../../src/shared/scoreBatch.ts';

type Args = Record<string, unknown>;
type Lecturer = { id: string; name: string };

export const CLASS_PARAM = {
  type: 'string',
  description: 'Class name as in get_course_overview (e.g. "A"). Required when the course has classes; "none" for students without a class.',
};

export const GRADE_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'get_gradebook',
    description:
      'Read the grade table of one class: columns with maximum, weight and state, and every student with all scores and the final grade. Use it for any question about scores (who has no UAS score, who is below 60, averages) and before changing columns or weights. Scores in the list are in the same order as columns; "-" means no score, "excused" means excused.',
    parameters: { type: 'object', properties: { class: CLASS_PARAM } },
  },
  {
    name: 'propose_scores',
    description:
      'Prepare scores for one or more students of ONE class for the lecturer to check and save: a typed sentence, a pasted list, or the attached table. Pass everything exactly as written: never correct a name, look up a NIM, choose between two students, convert a score or leave a row out. LARAS matches the students and marks anything unclear. Also use it for a single score, to mark a student excused ("izin"), or to clear a score ("hapus").',
    parameters: {
      type: 'object',
      properties: {
        class: CLASS_PARAM,
        columns: {
          type: 'array',
          description: 'Grade columns the scores go into, in the order of the scores in list.',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string', description: 'Title of the existing grade column, e.g. "UTS".' },
              header: { type: 'string', description: 'Only with useAttachedTable: header of the matching column in the attached table.' },
            },
            required: ['column'],
          },
        },
        list: {
          type: 'string',
          description:
            'One student per line: NIM | name | score | score. Leave NIM or name empty when it was not given, but keep the bars. Example: " | Budi | 80". Use "izin" for excused and "hapus" to clear.',
        },
        useAttachedTable: { type: 'boolean', description: 'true to take all rows from the attached table instead of list.' },
        nimHeader: { type: 'string', description: 'Only if the attached table has an unusual NIM header.' },
        nameHeader: { type: 'string', description: 'Only if the attached table has an unusual name header.' },
        replaceExisting: {
          type: 'boolean',
          description: 'true only when the lecturer clearly wants to change scores that are already there. Default false: only empty scores are filled.',
        },
      },
      required: ['columns'],
    },
  },
  {
    name: 'propose_grade_table_changes',
    description:
      'Prepare changes to the grade table of ONE class: add, rename or delete columns, change a maximum score, change weights. Put everything that belongs together in one call so the weights are checked together. Call get_gradebook first. Only columns the lecturer made by hand (UTS, UAS, Keaktivan and similar) can be renamed or deleted. Deleting a column also deletes its scores; it can be undone for one hour.',
    parameters: {
      type: 'object',
      properties: {
        class: CLASS_PARAM,
        add: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              maxPoints: { type: 'number', description: 'Maximum score, usually 100.' },
              weight: { type: 'number', description: 'Percent of the final grade when it counts on its own.' },
              group: { type: 'string', description: 'Existing grade part it belongs to (e.g. "Tugas") instead of an own weight.' },
              bonus: { type: 'boolean', description: 'true for bonus points on top of the final grade.' },
            },
            required: ['title', 'maxPoints'],
          },
        },
        edit: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              column: { type: 'string', description: 'Current title.' },
              title: { type: 'string', description: 'New title.' },
              maxPoints: { type: 'number', description: 'New maximum score.' },
            },
            required: ['column'],
          },
        },
        remove: { type: 'array', items: { type: 'string' }, description: 'Titles of columns to delete.' },
        weights: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              component: { type: 'string', description: 'Grade part, e.g. "UAS" or "Tugas".' },
              weight: { type: 'number', description: 'New percent of the final grade.' },
            },
            required: ['component', 'weight'],
          },
        },
      },
    },
  },
];

export const text = (value: unknown, max = 200) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
export const list = (value: unknown): Args[] =>
  Array.isArray(value) ? value.filter((v): v is Args => Boolean(v) && typeof v === 'object').slice(0, 60) : [];
export const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

async function openBook(courseId: string, sectionId: string | null, className: string | null) {
  const built = await buildAuthoritativeCourseGradebook(courseId, sectionId);
  if (!built) throw new Error('Course not found.');
  return { ...built, sectionId, className };
}
export type Book = Awaited<ReturnType<typeof openBook>>;

/** The grade table of the class the lecturer named. Never picks a class by itself. */
export async function bookForClassName(courseId: string, raw: unknown): Promise<Book> {
  const { sections } = await courseSectionsRepo.listSectionsWithCounts(courseId);
  const wanted = text(raw, 120).toLowerCase();
  if (sections.length === 0) return openBook(courseId, null, null);
  if (['none', 'unassigned', 'tanpa kelas'].includes(wanted)) return openBook(courseId, null, null);
  const strip = (s: string) => s.toLowerCase().replace(/^(kelas|class|klasse)\s+/, '').trim();
  const hit = sections.find((s) => s.name.toLowerCase() === wanted) ?? sections.find((s) => strip(s.name) === strip(wanted));
  if (!hit) {
    throw new Error(`Ask which class: every class has its own grade table. Classes: ${sections.map((s) => s.name).join(', ')}.`);
  }
  await classGradebooksRepo.openClassGradebooks(courseId, hit.id);
  return openBook(courseId, hit.id, hit.name);
}

/** The grade table a confirmed card belongs to. */
export async function bookForPayload(courseId: string, sectionId: unknown): Promise<Book> {
  const resolved = await resolveGradebookClass(courseId, sectionId ?? null);
  if (!resolved.ok) throw new Error(resolved.error);
  const section = resolved.sectionId ? await courseSectionsRepo.findSectionById(resolved.sectionId) : null;
  return openBook(courseId, resolved.sectionId, section?.name ?? null);
}

function scoreStudents(book: Book, columns: readonly ResolvedGradebookColumn[]): ScoreBatchStudent[] {
  return book.ledger.rows.map(({ student, cellsByColumnId }) => ({
    id: student.id,
    name: student.name,
    nim: student.nim ?? '',
    current: Object.fromEntries(
      columns.flatMap((col) => {
        const cell = cellsByColumnId[col.id];
        return cell && !cell.notApplicable && (cell.score !== null || cell.status === 'excused')
          ? [[col.id, { score: cell.score, status: cell.status === 'excused' ? ('excused' as const) : ('normal' as const) }]]
          : [];
      })
    ),
  }));
}

function assertScorable(col: ResolvedGradebookColumn) {
  if (col.sourceType === 'attendance') throw new Error(`"${col.title}" is calculated from the attendance list. Change the attendance instead.`);
  if (col.locked) throw new Error(`"${col.title}" is locked. Unlock it on the Grades page first.`);
}

function readRows(args: Args, table: AttachedScoreTable | null, columnCount: number) {
  if (args.useAttachedTable !== true) {
    return text(args.list, 40_000)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [nim = '', name = '', ...scores] = line.split('|').map((part) => part.trim());
        return { nim, name, scores };
      });
  }
  if (!table) throw new Error('There is no attached table in this chat. Ask the lecturer to attach the file.');
  const find = (header: string) => table.headers.findIndex((h) => h.trim().toLowerCase() === header.toLowerCase());
  const auto = detectIdentifierColumns(table.headers);
  const nimAt = text(args.nimHeader) ? find(text(args.nimHeader)) : auto.nimColIndex ?? -1;
  const nameAt = text(args.nameHeader) ? find(text(args.nameHeader)) : auto.nameColIndex ?? -1;
  if (nimAt < 0 && nameAt < 0) throw new Error(`No NIM or name column found. Headers: ${table.headers.join(', ')}.`);
  const scoreAt = list(args.columns).slice(0, columnCount).map((c) => {
    const header = text(c.header) || text(c.column);
    const at = find(header);
    if (at < 0) throw new Error(`The attached table has no column "${header}". Headers: ${table.headers.join(', ')}.`);
    return at;
  });
  return table.rows
    .map((row) => ({ nim: (row[nimAt] ?? '').trim(), name: (row[nameAt] ?? '').trim(), scores: scoreAt.map((at) => (row[at] ?? '').trim()) }))
    .filter((row) => row.nim || row.name);
}

function buildScorePayload(book: Book, args: Args, table: AttachedScoreTable | null): ScoreBatchPayload {
  const wanted = list(args.columns);
  if (wanted.length === 0) throw new Error('Ask which grade column the scores are for.');
  if (wanted.length > MAX_SCORE_BATCH_COLUMNS) throw new Error(`Use at most ${MAX_SCORE_BATCH_COLUMNS} columns at once.`);
  const columns = wanted.map((c) => findGradeColumn(book.ledger.columns, text(c.column)));
  if (new Set(columns).size !== columns.length) throw new Error('The same grade column is listed twice.');
  columns.forEach(assertScorable);

  const written = readRows(args, table, columns.length);
  if (written.length === 0) throw new Error('No students found in the list.');
  if (written.length > MAX_SCORE_BATCH_ROWS) throw new Error(`A list can have at most ${MAX_SCORE_BATCH_ROWS} students.`);

  const students = scoreStudents(book, columns);
  const rows = written.map((row, index): ScoreBatchRow => ({
    key: `r${index + 1}`,
    source: [row.name, row.nim].filter(Boolean).join(' · ').slice(0, 200),
    ...matchStudent(row, students),
    values: Object.fromEntries(columns.map((col, i) => [col.id, (row.scores[i] ?? '').slice(0, 40)])),
  }));
  return {
    sectionId: book.sectionId,
    className: book.className,
    columns: columns.map(({ id, sourceType, sourceId, title, maxPoints }) => ({ id, sourceType, sourceId, title, maxPoints })),
    students,
    rows,
    replaceExisting: args.replaceExisting === true,
  };
}

function planSetup(book: Book, input: Parameters<typeof planGradeSetup>[1]) {
  return planGradeSetup(
    {
      sectionId: book.sectionId,
      className: book.className,
      columns: book.ledger.columns,
      components: book.course.assessmentComponents ?? [],
      scores: (columnId) => {
        const values = book.ledger.rows.map((r) => r.cellsByColumnId[columnId]).filter((c) => c && (c.score !== null || c.status === 'excused'));
        return { count: values.length, highest: Math.max(0, ...values.map((c) => c.score ?? 0)) };
      },
    },
    input
  );
}

const inClass = (className: string | null) => (className ? ` (${className})` : '');

/** Runs one of the grade tools. Returns null when the tool is not one of these. */
export async function runGradeTool(
  name: string,
  args: Args,
  ctx: {
    courseId: string;
    table: AttachedScoreTable | null;
    propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string;
  }
): Promise<Record<string, unknown> | null> {
  if (!GRADE_TOOLS.some((t) => t.name === name)) return null;
  const book = await bookForClassName(ctx.courseId, args.class);

  if (name === 'get_gradebook') {
    const { columns, rows } = book.ledger;
    return {
      class: book.className,
      columns: columns.map((c) => ({
        title: c.title,
        maxPoints: c.maxPoints,
        part: c.componentCode,
        from: c.sourceType,
        ...(c.kind === 'bonus' ? { bonus: true } : {}),
        ...(c.locked ? { locked: true } : {}),
        visibleToStudents: c.published,
      })),
      weights: (book.course.assessmentComponents ?? []).map((c) => `${c.title}: ${c.weight ?? 0}%`),
      studentsFormat: 'NIM | name | scores in column order | final percent | letter',
      students: rows.map((r) =>
        [
          r.student.nim,
          r.student.name,
          ...columns.map((c) => {
            const cell = r.cellsByColumnId[c.id];
            return cell?.status === 'excused' ? 'excused' : cell?.score ?? '-';
          }),
          r.finalPercentage ?? '-',
          r.letterGrade ?? '-',
        ].join(' | ')
      ),
    };
  }

  if (name === 'propose_scores') {
    const payload = buildScorePayload(book, args, ctx.table);
    const plan = planScoreBatch(payload);
    const proposalId = ctx.propose({
      actionType: 'update_scores',
      summary: `Scores for ${payload.columns.map((c) => c.title).join(', ')}${inClass(book.className)}`,
      payload,
    });
    return {
      status: 'proposed',
      proposalId,
      willSave: plan.saveCount,
      alreadyHaveAScoreAndAreKept: plan.keptCount,
      unchanged: plan.sameCount,
      needAttention: plan.rows
        .filter((r) => r.cells.some((c) => ['over_max', 'invalid', 'duplicate', 'no_student'].includes(c.state)))
        .slice(0, 20)
        .map((r) => ({ written: r.row.source, why: r.row.problem ?? r.cells.map((c) => c.state).join(', ') })),
      message: 'The card is shown. Nothing is saved yet. Tell the lecturer in one or two sentences what needs attention; do not repeat the list.',
    };
  }

  const { payload } = planSetup(book, {
    add: list(args.add).map((a) => ({
      title: text(a.title, 160),
      maxPoints: num(a.maxPoints) ?? 100,
      weight: num(a.weight) ?? null,
      group: text(a.group, 160) || null,
      bonus: a.bonus === true,
    })),
    edit: list(args.edit).map((e) => ({ column: text(e.column), title: text(e.title, 160) || undefined, maxPoints: num(e.maxPoints) })),
    remove: Array.isArray(args.remove) ? args.remove.map((r) => text(r)).filter(Boolean).slice(0, 20) : [],
    weights: list(args.weights).map((w) => ({ component: text(w.component), weight: num(w.weight) ?? NaN })),
  });
  const proposalId = ctx.propose({
    actionType: 'update_grade_setup',
    summary: `Grade table changes${inClass(book.className)}`,
    payload,
  });
  return {
    status: 'proposed',
    proposalId,
    weightsAddUpTo: payload.totalAfter,
    message: 'The card is shown. Nothing is changed yet.',
  };
}

const CHANGED = 'Nothing was saved. The grade table changed after this card was made. Ask the helper again.';

/** Id of the column in the database. One that only exists by calculation is saved with its present settings. */
export async function ensureSavedColumn(courseId: string, sectionId: string | null, col: ResolvedGradebookColumn): Promise<string> {
  if (col.persistedId) return col.persistedId;
  const saved = await gradebookRepo.createOrUpsertGradebookColumn({
    courseId,
    sectionId,
    sourceType: col.sourceType,
    sourceId: col.sourceId,
    title: col.title,
    componentCode: col.componentCode,
    kind: col.kind,
    weight: col.weight,
    maxPoints: col.maxPoints,
    bonusMax: col.bonusMax,
    attendanceCredit: col.attendanceCredit,
    sortOrder: col.sortOrder,
    published: col.published,
    locked: col.locked,
    includeInTotal: col.includeInTotal,
    dueDate: col.dueDate,
  });
  return saved.id;
}

export async function executeScores(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as ScoreBatchPayload;
  if (!Array.isArray(shown.columns) || !Array.isArray(shown.rows) || !Array.isArray(shown.students)) throw new Error('Invalid score list.');
  if (shown.rows.length > MAX_SCORE_BATCH_ROWS || shown.columns.length > MAX_SCORE_BATCH_COLUMNS) throw new Error('The score list is too long.');
  const book = await bookForPayload(courseId, shown.sectionId);

  // Columns, students and present scores always come from the database, never from the card.
  const live = new Map<string, ResolvedGradebookColumn>();
  for (const col of shown.columns) {
    const now =
      book.ledger.columns.find((c) => c.id === col.id) ??
      (col.sourceType !== 'manual'
        ? book.ledger.columns.find((c) => c.sourceType === col.sourceType && c.sourceId === col.sourceId)
        : undefined);
    if (!now || now.maxPoints !== col.maxPoints) throw new Error(CHANGED);
    assertScorable(now);
    live.set(String(col.id), now);
  }
  const columns = [...live.values()];
  const students = scoreStudents(book, columns);
  const payload: ScoreBatchPayload = {
    sectionId: book.sectionId,
    className: book.className,
    columns: columns.map(({ id, sourceType, sourceId, title, maxPoints }) => ({ id, sourceType, sourceId, title, maxPoints })),
    students,
    rows: shown.rows.map((row, i) => ({
      key: `r${i + 1}`,
      source: text(row?.source),
      studentId: typeof row?.studentId === 'string' ? row.studentId : null,
      values: Object.fromEntries([...live].map(([shownId, col]) => [col.id, text(row?.values?.[shownId], 40)])),
    })),
    replaceExisting: shown.replaceExisting === true,
  };
  const shownStudents = new Map(shown.students.map((s) => [s?.id, s]));
  const shownIdOf = new Map([...live].map(([shownId, col]) => [col.id, shownId]));
  const plan = planScoreBatch(payload);
  const items: Array<{ column: ResolvedGradebookColumn; studentId: string; studentName: string; score: number | null; status: 'normal' | 'excused' }> = [];
  const changed: string[] = [];
  for (const { student, cells } of plan.rows) {
    for (const cell of cells) {
      if (!student || !cell.after) continue;
      const seen = shownStudents.get(student.id)?.current?.[shownIdOf.get(cell.columnId) ?? ''] ?? null;
      const same = (seen?.score ?? null) === (cell.before?.score ?? null) && (seen?.status ?? 'normal') === (cell.before?.status ?? 'normal');
      if (!same) changed.push(student.name);
      if (cell.state !== 'save') continue;
      items.push({
        column: columns.find((c) => c.id === cell.columnId)!,
        studentId: student.id,
        studentName: student.name,
        score: cell.after.score,
        status: cell.after.status === 'excused' ? 'excused' : 'normal',
      });
    }
  }
  if (changed.length > 0) {
    throw new Error(`Nothing was saved. These scores changed after this card was made: ${[...new Set(changed)].slice(0, 5).join(', ')}. Ask the helper again.`);
  }
  if (items.length === 0) throw new Error('There is nothing to save in this list.');

  // A task or live class column gets its own row in the grade table the first time it is used.
  const savedId = new Map<string, string>();
  for (const col of new Set(items.map((i) => i.column))) {
    savedId.set(col.id, await ensureSavedColumn(courseId, book.sectionId, col));
  }
  const notes = new Map(book.persistedEntries.map((e) => [`${e.columnId}:${e.studentId}`, e.note ?? null]));
  const actor = { actorId: lecturer.id, actorName: lecturer.name, actorRole: 'dosen' };
  const title = `${payload.columns.map((c) => c.title).join(', ')}${inClass(book.className)}`;
  const changeSet = await gradebookRepo.createGradebookChangeSet({
    courseId,
    title,
    reason: 'AI helper',
    submitForApproval: false,
    items: items.map((i) => {
      const columnId = savedId.get(i.column.id)!;
      return {
        columnId,
        columnTitle: i.column.title,
        studentId: i.studentId,
        studentName: i.studentName,
        score: i.score,
        status: i.status,
        note: notes.get(`${columnId}:${i.studentId}`) ?? null,
      };
    }),
    ...actor,
  });
  const applied = await gradebookRepo.approveAndApplyGradebookChangeSet({ courseId, changeSetId: changeSet.id, ...actor });
  if (!applied.ok) {
    await gradebookRepo.rejectGradebookChangeSet({ courseId, changeSetId: changeSet.id, ...actor });
    throw new Error(applied.error);
  }
  const undo = await saveUndo({ courseId, actorId: lecturer.id, kind: 'scores', title, data: { changeSetId: changeSet.id } });
  await auditRepo.appendAudit({
    category: 'ai',
    ...actor,
    courseId,
    action: 'AI Action: Saved Scores',
    target: title,
    targetId: changeSet.id,
    details: `Confirmed AI proposal: ${items.length} score(s) saved.`,
  });
  return {
    ok: true, actionType: 'update_scores', courseId, createdId: changeSet.id, title, entityKind: 'gradebook', count: items.length, undo,
  };
}

export async function executeGradeSetup(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as GradeSetupPayload;
  if (![shown.add, shown.edit, shown.remove, shown.weights].every(Array.isArray)) throw new Error('Invalid grade table change.');
  const book = await bookForPayload(courseId, shown.sectionId);
  const { payload, writes } = planSetup(book, gradeSetupInputFrom(shown));
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(payload)), JSON.parse(JSON.stringify(shown)))) throw new Error(CHANGED);

  const title = [
    ...payload.add.map((a) => a.title),
    ...payload.edit.map((e) => e.title),
    ...payload.remove.map((r) => r.title),
    ...payload.weights.map((w) => w.title),
  ]
    .filter((t, i, all) => all.indexOf(t) === i)
    .join(', ')
    .slice(0, 160);
  const undo = await applyGradeSetup({ courseId, sectionId: book.sectionId, actorId: lecturer.id, title, writes });
  await auditRepo.appendAudit({
    category: 'ai',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId,
    action: payload.remove.length > 0 ? 'AI Action: Deleted Grade Column' : 'AI Action: Changed Grade Table',
    target: title,
    targetId: book.sectionId ?? courseId,
    details: `Confirmed AI proposal: added ${payload.add.length}, changed ${payload.edit.length}, deleted ${payload.remove.length} column(s) with ${payload.remove.reduce((n, r) => n + r.scoreCount, 0)} score(s), ${payload.weights.length} weight(s), total ${payload.totalAfter}%.`,
  });
  return { ok: true, actionType: 'update_grade_setup', courseId, createdId: book.sectionId ?? courseId, title, entityKind: 'gradebook', undo };
}
