/**
 * Changes to a class's grade table (columns and weights) worked out before anything is saved.
 * Run once to show the lecturer what will change and again on save: a different outcome means the
 * table changed in between, and nothing is saved.
 */
import type { AssessmentComponent } from '../types/lms';
import type { ResolvedGradebookColumn } from './gradebook';

export interface GradeSetupInput {
  add: Array<{ title: string; maxPoints: number; bonus?: boolean; weight?: number | null; group?: string | null }>;
  edit: Array<{ column: string; title?: string; maxPoints?: number }>;
  remove: string[];
  weights: Array<{ component: string; weight: number }>;
}

export interface GradeSetupPayload {
  sectionId: string | null;
  className: string | null;
  add: Array<{ title: string; maxPoints: number; bonus: boolean; weight: number | null; group: string | null }>;
  edit: Array<{ column: string; before: { title: string; maxPoints: number }; title: string; maxPoints: number }>;
  remove: Array<{ column: string; title: string; scoreCount: number; weight: number | null }>;
  weights: Array<{ component: string; title: string; before: number; weight: number }>;
  totalBefore: number;
  totalAfter: number;
}

export interface GradeSetupColumnInsert {
  title: string;
  maxPoints: number;
  bonus: boolean;
  componentCode: string | null;
  weight: number | null;
}

/** What to write to the database. */
export interface GradeSetupWrites {
  removeColumnIds: string[];
  updateColumns: Array<{ id: string; title?: string; maxPoints?: number; bonusMax?: number; weight?: number | null }>;
  insertColumns: GradeSetupColumnInsert[];
  /** null: the weights stay as they are. */
  components: AssessmentComponent[] | null;
}

const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const round1 = (n: number) => Math.round(n * 10) / 10;
const total = (components: readonly AssessmentComponent[]) => round1(components.reduce((sum, c) => sum + Math.max(0, Number(c.weight ?? 0)), 0));

function onlyOne<T extends { title: string }>(items: readonly T[], wanted: string, what: string, id: (item: T) => string): T {
  const byId = items.find((i) => id(i) === wanted);
  if (byId) return byId;
  const hits = items.filter((i) => key(i.title) === key(wanted));
  if (hits.length === 1) return hits[0];
  const names = items.map((i) => i.title).join(', ');
  throw new Error(
    hits.length > 1 ? `More than one ${what} is called "${wanted}".` : `No ${what} is called "${wanted}". There are: ${names || 'none'}.`
  );
}

/** Finds a grade column by id or title. */
export const findGradeColumn = (columns: readonly ResolvedGradebookColumn[], wanted: string) =>
  onlyOne(columns, wanted, 'grade column', (c) => c.id);

export function planGradeSetup(
  book: {
    sectionId: string | null;
    className: string | null;
    columns: readonly ResolvedGradebookColumn[];
    components: readonly AssessmentComponent[];
    /** Number of students with a score, and the highest score, per column. */
    scores: (columnId: string) => { count: number; highest: number };
  },
  input: GradeSetupInput
): { payload: GradeSetupPayload; writes: GradeSetupWrites } {
  let columns = [...book.columns];
  let components = book.components.map((c) => ({ ...c }));
  const totalBefore = total(components);
  const payload: GradeSetupPayload = {
    sectionId: book.sectionId, className: book.className, add: [], edit: [], remove: [], weights: [], totalBefore, totalAfter: totalBefore,
  };
  const updates = new Map<string, GradeSetupWrites['updateColumns'][number]>();
  const update = (id: string, patch: Partial<GradeSetupWrites['updateColumns'][number]>) =>
    updates.set(id, { ...updates.get(id), ...patch, id });
  const inserts: GradeSetupColumnInsert[] = [];
  const removeIds: string[] = [];
  let componentsChanged = false;

  const regularIn = (code: string) => columns.filter((c) => c.kind !== 'bonus' && c.componentCode === code);
  const editable = (wanted: string) => {
    const col = findGradeColumn(columns, wanted);
    if (col.sourceType !== 'manual' || !col.persistedId) {
      throw new Error(`"${col.title}" comes from a task, live class or attendance, so it cannot be changed or deleted in the grade table.`);
    }
    if (col.locked) throw new Error(`"${col.title}" is locked. Unlock it on the Grades page first.`);
    return { col, id: col.persistedId };
  };

  for (const wanted of input.remove) {
    const { col, id } = editable(wanted);
    columns = columns.filter((c) => c.id !== col.id);
    const component = components.find((c) => c.code === col.componentCode);
    const emptied = component && col.kind !== 'bonus' && regularIn(component.code).length === 0;
    if (emptied) {
      components = components.filter((c) => c !== component);
      componentsChanged = true;
    }
    removeIds.push(id);
    payload.remove.push({
      column: id, title: col.title, scoreCount: book.scores(col.id).count, weight: emptied ? Number(component.weight ?? 0) : null,
    });
  }

  for (const item of input.edit) {
    const { col, id } = editable(item.column);
    const title = item.title?.trim().slice(0, 160) || col.title;
    const maxPoints = item.maxPoints ?? col.maxPoints;
    if (!(maxPoints > 0 && maxPoints <= 10_000)) throw new Error('The maximum score must be between 1 and 10000.');
    if (book.scores(col.id).highest > maxPoints) throw new Error(`"${col.title}" already has a score above ${maxPoints}.`);
    if (title === col.title && maxPoints === col.maxPoints) continue;
    update(id, { title, maxPoints, ...(col.kind === 'bonus' ? { bonusMax: maxPoints } : {}) });
    const component = components.find((c) => c.code === col.componentCode);
    if (component && title !== col.title && key(component.title) === key(col.title) && regularIn(component.code).length === 1) {
      component.title = title;
      componentsChanged = true;
    }
    payload.edit.push({ column: id, before: { title: col.title, maxPoints: col.maxPoints }, title, maxPoints });
  }

  for (const item of input.weights) {
    const component = onlyOne(components, item.component, 'grade part', (c) => c.code);
    if (!(item.weight >= 0 && item.weight <= 100)) throw new Error('A weight must be between 0 and 100.');
    const weight = round1(item.weight);
    const before = Number(component.weight ?? 0);
    if (weight === before) continue;
    component.weight = weight;
    componentsChanged = true;
    const [only, ...others] = regularIn(component.code);
    if (only?.persistedId && others.length === 0 && only.weight !== null) update(only.persistedId, { weight });
    payload.weights.push({ component: component.code, title: component.title, before, weight });
  }

  for (const item of input.add) {
    const title = item.title.trim().slice(0, 160);
    if (!title) throw new Error('A new column needs a name.');
    if (!(item.maxPoints > 0 && item.maxPoints <= 10_000)) throw new Error('The maximum score must be between 1 and 10000.');
    if (columns.some((c) => key(c.title) === key(title)) || inserts.some((c) => key(c.title) === key(title))) {
      throw new Error(`There is already a column called "${title}".`);
    }
    let componentCode: string | null = null;
    let weight: number | null = null;
    let group: string | null = null;
    if (item.bonus) {
      weight = 0;
    } else if (item.group) {
      const component = onlyOne(components, item.group, 'grade part', (c) => c.code);
      componentCode = component.code;
      group = component.title;
      const own = regularIn(component.code).filter((c) => c.weight);
      // Mixing columns with and without their own weight would let one of them drown the others.
      if (own.length > 1) throw new Error(`The columns in "${component.title}" have their own weights. Add this one on the Grades page.`);
      if (own[0]?.persistedId) update(own[0].persistedId, { weight: null });
    } else {
      if (item.weight === undefined || item.weight === null) {
        throw new Error(`Ask how much "${title}" counts: its own weight in percent, inside an existing part, or as bonus points.`);
      }
      if (!(item.weight >= 0 && item.weight <= 100)) throw new Error('A weight must be between 0 and 100.');
      weight = round1(item.weight);
      const base = title.slice(0, 50);
      componentCode = base;
      for (let n = 2; components.some((c) => c.code === componentCode); n += 1) componentCode = `${base} ${n}`;
      components.push({ code: componentCode, title, weight, kind: 'component' });
      componentsChanged = true;
    }
    inserts.push({ title, maxPoints: item.maxPoints, bonus: Boolean(item.bonus), componentCode, weight });
    payload.add.push({ title, maxPoints: item.maxPoints, bonus: Boolean(item.bonus), weight: item.bonus || group ? null : weight, group });
  }

  payload.totalAfter = total(components);
  if (payload.totalAfter > 100 && payload.totalAfter > totalBefore) {
    const list = components.map((c) => `${c.title} ${c.weight ?? 0}%`).join(', ');
    throw new Error(`The weights would add up to ${payload.totalAfter}%, more than 100%: ${list}. Ask which weight should go down.`);
  }
  if (payload.add.length + payload.edit.length + payload.remove.length + payload.weights.length === 0) {
    throw new Error('Nothing would change: the grade table already looks like this.');
  }
  return {
    payload,
    writes: {
      removeColumnIds: removeIds,
      updateColumns: [...updates.values()].filter((u) => !removeIds.includes(u.id)),
      insertColumns: inserts,
      components: componentsChanged ? components : null,
    },
  };
}

/** The request a shown card stands for, so it can be worked out again on save. */
export function gradeSetupInputFrom(payload: GradeSetupPayload): GradeSetupInput {
  return {
    add: payload.add.map((a) => ({ ...a })),
    edit: payload.edit.map((e) => ({ column: e.column, title: e.title, maxPoints: e.maxPoints })),
    remove: payload.remove.map((r) => r.column),
    weights: payload.weights.map((w) => ({ component: w.component, weight: w.weight })),
  };
}
