import test from 'node:test';
import assert from 'node:assert/strict';
import { foldersLeadingToFiles } from '../fileVisibility';
import { getCourseTabs, getSidebarSections } from '../navigation';

const navIds = (options?: { studentHasFiles?: boolean }) =>
  getSidebarSections('mahasiswa', options).flatMap((s) => s.items.map((i) => i.id));

test('students get the Files menu and tab only when something is shared with them', () => {
  assert.ok(!navIds().includes('berkas'));
  assert.ok(!getCourseTabs('mahasiswa').some((t) => t.id === 'berkas'));
  assert.ok(navIds({ studentHasFiles: true }).includes('berkas'));
  assert.ok(getCourseTabs('mahasiswa', { studentHasFiles: true }).some((t) => t.id === 'berkas'));
});

test('lecturers always keep the Files menu and tab', () => {
  assert.ok(getSidebarSections('dosen').some((s) => s.items.some((i) => i.id === 'berkas')));
  assert.ok(getCourseTabs('dosen').some((t) => t.id === 'berkas'));
});

test('students get only the folders that lead to a file they can see', () => {
  const folders = [
    { id: 'a', parentId: null },
    { id: 'b', parentId: 'a' },
    { id: 'secret', parentId: null },
    { id: 'secret-child', parentId: 'a' },
  ];
  assert.deepEqual(foldersLeadingToFiles(folders, []), []);
  assert.deepEqual(foldersLeadingToFiles(folders, [{ folderId: 'b' }, { folderId: null }]).map((f) => f.id), ['a', 'b']);
});
