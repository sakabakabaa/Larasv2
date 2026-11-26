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
