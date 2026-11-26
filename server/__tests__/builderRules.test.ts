import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPublishIssues, importDocumentText, mergeDraftElements, validateBuilderText } from '../../src/shared/publishIssues.ts';

test('publish checker blocks missing alt text and answer keys', () => {
  const report = checkPublishIssues([{ id:'im', type:'image', altText:'' }, { id:'q', type:'mcq', options:['A'] }]);
  assert.equal(report.mustFix.length, 3);
});

test('draft merge combines separate field edits and reports overlapping edits', () => {
  const base = [{ id:'a', title:'Old', instruction:'Question' }];
  const result = mergeDraftElements(base, [{ id:'a', title:'Current', instruction:'Question' }], [{ id:'a', title:'Old', instruction:'Incoming' }]);
  assert.deepEqual(result.elements[0], { id:'a', title:'Current', instruction:'Incoming' });
  const overlap = mergeDraftElements(base, [{ id:'a', title:'A', instruction:'Question' }], [{ id:'a', title:'B', instruction:'Question' }]);
  assert.equal(overlap.conflicts[0].field, 'title');
});

test('draft merge keeps unmodified block deleted when deleted on one side, and conflicts when modified on the other', () => {
  const base = [
    { id: 'a', title: 'Keep', instruction: 'Stay' },
    { id: 'b', title: 'Drop', instruction: 'Original' },
  ];
  // Deleted on current (server) side, untouched on incoming (client) side -> stays deleted
  const deletedOnCurrent = mergeDraftElements(base, [{ id: 'a', title: 'Keep', instruction: 'Stay' }], base);
  assert.deepEqual(deletedOnCurrent.conflicts, []);
  assert.deepEqual(deletedOnCurrent.elements, [{ id: 'a', title: 'Keep', instruction: 'Stay' }]);

  // Deleted on incoming (client) side, untouched on current (server) side -> stays deleted
  const deletedOnIncoming = mergeDraftElements(base, base, [{ id: 'a', title: 'Keep', instruction: 'Stay' }]);
  assert.deepEqual(deletedOnIncoming.conflicts, []);
  assert.deepEqual(deletedOnIncoming.elements, [{ id: 'a', title: 'Keep', instruction: 'Stay' }]);

  // Deleted on incoming side, modified on current side -> reports $element conflict
  const deleteVsModifyCurrent = mergeDraftElements(
    base,
    [{ id: 'a', title: 'Keep', instruction: 'Stay' }, { id: 'b', title: 'Edited', instruction: 'Original' }],
    [{ id: 'a', title: 'Keep', instruction: 'Stay' }]
  );
  assert.equal(deleteVsModifyCurrent.conflicts.length, 1);
  assert.equal(deleteVsModifyCurrent.conflicts[0].elementId, 'b');
  assert.equal(deleteVsModifyCurrent.conflicts[0].field, '$element');

  // Deleted on current side, modified on incoming side -> reports $element conflict
  const deleteVsModifyIncoming = mergeDraftElements(
    base,
    [{ id: 'a', title: 'Keep', instruction: 'Stay' }],
    [{ id: 'a', title: 'Keep', instruction: 'Stay' }, { id: 'b', title: 'Drop', instruction: 'Client edited' }]
  );
  assert.equal(deleteVsModifyIncoming.conflicts.length, 1);
  assert.equal(deleteVsModifyIncoming.conflicts[0].elementId, 'b');
  assert.equal(deleteVsModifyIncoming.conflicts[0].field, '$element');
});

test('document importer turns headings and paragraphs into draft elements', () => {
  const elements = importDocumentText('# Topic\nA paragraph.');
  assert.equal(elements[0].title, 'Topic');
  assert.equal(elements[1].type, 'passage');
});

test('builder subtitle fields accept strings and reject invalid or oversized values', () => {
  assert.equal(validateBuilderText([{ id: 'a', instructionDe: 'Hallo', instructionId: 'Halo', showIndonesianSubtitle: false }]), null);
  assert.match(validateBuilderText([{ id: 'a', instructionId: 3 }]) ?? '', /must be text/);
  assert.match(validateBuilderText([{ id: 'a', instructionId: 'x'.repeat(10001) }]) ?? '', /too long/);
});
