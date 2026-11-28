import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityElement } from '../../src/types/lms.ts';
import {
  addActivity,
  appendDocs,
  buildDocFromGroups,
  duplicateActivity,
  materializeDoc,
  moveActivity,
  moveElementByDelta,
  placeElement,
  pruneEmptiedActivities,
  removeActivity,
  removeElementFromDoc,
  sectionStats,
  toSections,
  updateActivity,
} from '../../src/shared/activityBuilder.ts';
import { groupIntoActivities, validateActivities } from '../../src/shared/activities.ts';

const el = (id: string, extra: Partial<ActivityElement> = {}): ActivityElement => ({
  id,
  type: 'text',
  title: `T-${id}`,
  instruction: '',
  instructionDe: '',
  showGerman: false,
  points: 5,
  ...extra,
});

const ids = (doc: { elements: ActivityElement[] }) => doc.elements.map((e) => e.id);
const layout = (doc: ReturnType<typeof materializeDoc>) =>
  toSections(doc).map((s) => `${s.meta.id}:[${s.elements.map((e) => e.id).join(',')}]`);

test('materialize legacy live class: one activity per element, order and ids stable', () => {
  const doc = materializeDoc([el('a'), el('b'), el('c')], undefined, 'per-element');
  assert.equal(doc.activities.length, 3);
  assert.deepEqual(ids(doc), ['a', 'b', 'c']);
  assert.deepEqual(
    doc.activities.map((m) => m.id),
    ['act-a', 'act-b', 'act-c']
  );
  assert.deepEqual(
    doc.elements.map((e) => e.activityId),
    ['act-a', 'act-b', 'act-c']
  );
  assert.equal(doc.activities[0].title, 'T-a');
});

test('materialize legacy lesson: everything becomes a single activity', () => {
  const doc = materializeDoc([el('a'), el('b')], [], 'single');
  assert.deepEqual(layout(doc), ['act-main:[a,b]']);
});

test('materialized structure matches what students get from groupIntoActivities', () => {
  const elements = [
    el('a', { activityId: 'x' }),
    el('b', { activityId: 'y' }),
    el('c', { activityId: 'x' }),
  ];
  const meta = [
    { id: 'x', title: 'X' },
    { id: 'y', title: 'Y', plannedMinutes: 7 },
  ];
  const doc = materializeDoc(elements, meta, 'per-element');
  const student = groupIntoActivities(elements, meta, { legacy: 'per-element' });
  assert.deepEqual(
    toSections(doc).map((s) => s.elements.map((e) => e.id)),
    student.map((g) => g.elements.map((e) => e.id))
  );
  assert.deepEqual(layout(doc), ['x:[a,c]', 'y:[b]']);
  assert.equal(doc.activities[1].plannedMinutes, 7);
});

test('empty activities survive materialize at their meta position', () => {
  const doc = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'z' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Empty' },
      { id: 'z', title: 'Z' },
    ],
    'per-element'
  );
  assert.deepEqual(layout(doc), ['x:[a]', 'y:[]', 'z:[b]']);
});

test('addActivity inserts an empty container and result passes validation', () => {
  const base = materializeDoc([el('a'), el('b')], undefined, 'per-element');
  const next = addActivity(base, { id: 'new', title: 'Fresh' }, 1);
  assert.deepEqual(next.activities.map((m) => m.id), ['act-a', 'new', 'act-b']);
  assert.equal(validateActivities(next.elements, next.activities).ok, true);
  assert.equal(validateActivities(next.elements, next.activities, { allowEmptyActivities: false }).ok, false);
  // duplicate id is ignored
  assert.equal(addActivity(next, { id: 'new', title: 'dup' }), next);
});

test('placeElement: new element at end of an activity, before/after a neighbour, into a new activity', () => {
  const base = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'y' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ],
    'per-element'
  );
  let doc = placeElement(base, el('n1'), { kind: 'end', activityId: 'x' });
  assert.deepEqual(layout(doc), ['x:[a,n1]', 'y:[b]']);
  doc = placeElement(doc, el('n2'), { kind: 'before', elementId: 'b' });
  assert.deepEqual(layout(doc), ['x:[a,n1]', 'y:[n2,b]']);
  doc = placeElement(doc, el('n3'), { kind: 'after', elementId: 'a' });
  assert.deepEqual(layout(doc), ['x:[a,n3,n1]', 'y:[n2,b]']);
  doc = placeElement(doc, el('n4'), {
    kind: 'new-activity',
    meta: { id: 'z', title: 'Z' },
    index: 1,
  });
  assert.deepEqual(layout(doc), ['x:[a,n3,n1]', 'z:[n4]', 'y:[n2,b]']);
  assert.equal(doc.elements.find((e) => e.id === 'n4')?.activityId, 'z');
});

test('placeElement moves an existing element between activities (drag across containers)', () => {
  const base = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'x' }), el('c', { activityId: 'y' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ],
    'per-element'
  );
  const moved = base.elements.find((e) => e.id === 'a')!;
  const doc = placeElement(base, moved, { kind: 'after', elementId: 'c' });
  assert.deepEqual(layout(doc), ['x:[b]', 'y:[c,a]']);
  assert.equal(doc.elements.length, 3);
  assert.equal(doc.elements.find((e) => e.id === 'a')?.activityId, 'y');
});

test('moving the last element out leaves an empty container, not a deleted one', () => {
  const base = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'y' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ],
    'per-element'
  );
  const doc = placeElement(base, base.elements[0], { kind: 'end', activityId: 'y' });
  assert.deepEqual(layout(doc), ['x:[]', 'y:[b,a]']);
});

test('moveElementByDelta crosses activity boundaries', () => {
  const base = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'x' }), el('c', { activityId: 'y' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ],
    'per-element'
  );
  let doc = moveElementByDelta(base, 'b', -1);
  assert.deepEqual(layout(doc), ['x:[b,a]', 'y:[c]']);
  doc = moveElementByDelta(base, 'b', 1);
  assert.deepEqual(layout(doc), ['x:[a]', 'y:[b,c]']);
  doc = moveElementByDelta(base, 'c', -1);
  assert.deepEqual(layout(doc), ['x:[a,b,c]', 'y:[]']);
  // top and bottom of the whole doc are no-ops
  assert.equal(moveElementByDelta(base, 'a', -1), base);
  assert.equal(moveElementByDelta(base, 'c', 1), base);
});

test('moveActivity reorders containers and keeps elements contiguous', () => {
  const base = materializeDoc([el('a'), el('b'), el('c')], undefined, 'per-element');
  const doc = moveActivity(base, 'act-c', -2);
  assert.deepEqual(ids(doc), ['c', 'a', 'b']);
  assert.equal(moveActivity(base, 'act-a', -1), base);
});

test('removeActivity: merge keeps elements in the previous (or next) activity; delete drops them', () => {
  const base = materializeDoc([el('a'), el('b'), el('c')], undefined, 'per-element');
  assert.deepEqual(layout(removeActivity(base, 'act-b', 'merge')), ['act-a:[a,b]', 'act-c:[c]']);
  assert.deepEqual(layout(removeActivity(base, 'act-a', 'merge')), ['act-b:[a,b]', 'act-c:[c]']);
  assert.deepEqual(layout(removeActivity(base, 'act-b', 'delete')), ['act-a:[a]', 'act-c:[c]']);
  const only = materializeDoc([el('a')], undefined, 'per-element');
  const emptied = removeActivity(only, 'act-a', 'delete');
  assert.equal(emptied.elements.length, 0);
  assert.equal(emptied.activities.length, 0);
});

test('updateActivity trims optional fields and removeElementFromDoc keeps containers', () => {
  const base = materializeDoc([el('a', { activityId: 'x' })], [{ id: 'x', title: 'X' }], 'per-element');
  const named = updateActivity(base, 'x', { title: 'New', titleDe: 'Neu', plannedMinutes: 9 });
  assert.deepEqual(named.activities[0], { id: 'x', title: 'New', titleDe: 'Neu', plannedMinutes: 9 });
  const cleared = updateActivity(named, 'x', { titleDe: '  ', plannedMinutes: undefined });
  assert.deepEqual(cleared.activities[0], { id: 'x', title: 'New' });
  const removed = removeElementFromDoc(cleared, 'a');
  assert.equal(removed.elements.length, 0);
  assert.equal(removed.activities.length, 1);
});

test('duplicateActivity clones elements with fresh ids into a new container right after', () => {
  const base = materializeDoc(
    [el('a', { activityId: 'x' }), el('b', { activityId: 'x' }), el('c', { activityId: 'y' })],
    [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ],
    'per-element'
  );
  let n = 0;
  const doc = duplicateActivity(base, 'x', { activityId: 'x2', makeElementId: () => `dup${++n}` });
  assert.deepEqual(layout(doc), ['x:[a,b]', 'x2:[dup1,dup2]', 'y:[c]']);
  assert.equal(doc.activities[1].title, 'X (Copy)');
  assert.equal(new Set(ids(doc)).size, ids(doc).length);
});

test('buildDocFromGroups splits template elements into activities; leftovers go to the last group', () => {
  const elements = [el('1'), el('2'), el('3'), el('4'), el('5')];
  let n = 0;
  const doc = buildDocFromGroups(
    elements,
    [
      { title: 'Intro', count: 1 },
      { title: 'Read', titleDe: 'Lesen', count: 2 },
      { title: 'Check', count: 1 },
    ],
    () => `g${++n}`
  );
  assert.deepEqual(layout(doc), ['g1:[1]', 'g2:[2,3]', 'g3:[4,5]']);
  assert.equal(doc.activities[1].titleDe, 'Lesen');
  const single = buildDocFromGroups([el('1'), el('2')], undefined, () => 'only');
  assert.deepEqual(layout(single), ['only:[1,2]']);
});

test('appendDocs concatenates activities and respects order', () => {
  const a = materializeDoc([el('a')], undefined, 'per-element');
  const b = buildDocFromGroups([el('b'), el('c')], [{ title: 'B', count: 2 }], () => 'bb');
  const doc = appendDocs(a, b);
  assert.deepEqual(layout(doc), ['act-a:[a]', 'bb:[b,c]']);
  assert.equal(validateActivities(doc.elements, doc.activities).ok, true);
});

test('sectionStats uses explicit minutes over the element sum', () => {
  const doc = materializeDoc(
    [el('a', { activityId: 'x', plannedMinutes: 3, points: 2 }), el('b', { activityId: 'x', plannedMinutes: 4, points: 3 })],
    [{ id: 'x', title: 'X' }],
    'per-element'
  );
  const stats = sectionStats(toSections(doc)[0]);
  assert.deepEqual(stats, { elementCount: 2, points: 5, minutes: 7 });
  const withMeta = updateActivity(doc, 'x', { plannedMinutes: 20 });
  assert.equal(sectionStats(toSections(withMeta)[0]).minutes, 20);
});

test('pruneEmptiedActivities drops containers emptied by an op but keeps ones added on purpose', () => {
  const base = addActivity(
    materializeDoc([el('a', { activityId: 'x' }), el('b', { activityId: 'y' })], [
      { id: 'x', title: 'X' },
      { id: 'y', title: 'Y' },
    ], 'per-element'),
    { id: 'blank', title: 'Blank' }
  );
  const moved = placeElement(base, base.elements[0], { kind: 'end', activityId: 'y' });
  assert.deepEqual(layout(moved), ['x:[]', 'y:[b,a]', 'blank:[]']);
  assert.deepEqual(layout(pruneEmptiedActivities(base, moved)), ['y:[b,a]', 'blank:[]']);
  const removed = removeElementFromDoc(base, 'b');
  assert.deepEqual(layout(pruneEmptiedActivities(base, removed)), ['x:[a]', 'blank:[]']);
  const untouched = pruneEmptiedActivities(base, base);
  assert.equal(untouched, base);
});

test('importGroupDefs: a heading starts an activity and paragraphs join it', async () => {
  const { importGroupDefs, buildDocFromGroups } = await import('../../src/shared/activityBuilder.ts');
  const el = (id: string, type: 'text' | 'passage', title: string) =>
    ({ id, type, title, instruction: '', instructionDe: '', showGerman: true, points: 0 }) as never;
  const imported = [
    el('a', 'text', 'Im Restaurant'),
    el('b', 'passage', 'p1'),
    el('c', 'passage', 'p2'),
    el('d', 'text', 'Bezahlen'),
    el('e', 'passage', 'p3'),
  ];
  const defs = importGroupDefs(imported);
  assert.deepEqual(defs, [
    { title: 'Im Restaurant', count: 3 },
    { title: 'Bezahlen', count: 2 },
  ]);
  const doc = buildDocFromGroups(imported, defs, (() => { let n = 0; return () => `act-${++n}`; })());
  assert.deepEqual(doc.activities.map((a) => a.title), ['Im Restaurant', 'Bezahlen']);
  assert.deepEqual(doc.elements.map((e) => e.activityId), ['act-1', 'act-1', 'act-1', 'act-2', 'act-2']);

  // paragraphs before any heading still get an activity of their own
  const lead = importGroupDefs([el('x', 'passage', 'intro'), el('y', 'text', 'Heading')]);
  assert.deepEqual(lead, [{ title: 'intro', count: 1 }, { title: 'Heading', count: 1 }]);
});
