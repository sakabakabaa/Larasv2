import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getSidebarSections,
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../navigation.ts';
import { isSameRoute, routeToPath } from '../navigationHistory.ts';
import {
  bucketThreadsByDate,
  createEmptyStudioThread,
  deriveThreadTitleFromPrompt,
} from '../../components/ai-studio/studioThreadStore.ts';

test('lecturer sidebar Asisten item navigates directly to full-page asisten route', () => {
  const sections = getSidebarSections('dosen');
  const allItems = sections.flatMap((s) => s.items);
  const asisten = allItems.find((item) => item.id === 'asisten');
  assert.ok(asisten);
  assert.equal(asisten.action, undefined);
  assert.deepEqual(asisten.route, { view: 'asisten' });
});

test('asisten and legacy ai_hub routes resolve to full-page AI Studio for lecturers', () => {
  const direct = resolveRouteRedirect({ view: 'asisten', courseId: 'crs-1' }, 'dosen');
  assert.deepEqual(direct.route, { view: 'asisten', courseId: 'crs-1' });
  assert.equal(direct.openAssistantPanel, false);

  const legacy = resolveRouteRedirect({ view: 'ai_hub' }, 'dosen');
  assert.deepEqual(legacy.route, { view: 'asisten' });
  assert.equal(legacy.openAssistantPanel, false);

  const deep = resolvePathDeepLink('/asisten/crs-241', '', 'dosen');
  assert.deepEqual(deep?.route, { view: 'asisten', courseId: 'crs-241' });

  assert.equal(routeToPath({ view: 'asisten' }), '/asisten');
  assert.equal(routeToPath({ view: 'asisten', courseId: 'crs-1' }), '/asisten/crs-1');
  assert.equal(isSameRoute({ view: 'asisten', courseId: 'a' }, { view: 'asisten', courseId: 'a' }), true);
  assert.equal(isSameRoute({ view: 'asisten', courseId: 'a' }, { view: 'asisten', courseId: 'b' }), false);

  // Role isolation: admin -> ai_providers, student -> latihan
  assert.deepEqual(resolveRouteRedirect({ view: 'asisten' }, 'admin').route, { view: 'ai_providers' });
  assert.deepEqual(resolveRouteRedirect({ view: 'asisten' }, 'mahasiswa').route, { view: 'latihan' });
});

test('studioThreadStore title derivation and date bucketing', () => {
  assert.equal(deriveThreadTitleFromPrompt('   Buat tugas   A1   '), 'Buat tugas A1');
  const long = deriveThreadTitleFromPrompt('A'.repeat(60));
  assert.equal(long.endsWith('…'), true);
  assert.ok(long.length <= 49);

  const now = new Date('2026-12-04T15:00:00');
  const tToday = { ...createEmptyStudioThread('c1', 'Today'), updatedAt: '2026-12-04T09:00:00' };
  const tYesterday = { ...createEmptyStudioThread('c1', 'Yesterday'), updatedAt: '2026-12-03T18:00:00' };
  const tEarlier = { ...createEmptyStudioThread('c1', 'Earlier'), updatedAt: '2026-11-28T10:00:00' };

  const buckets = bucketThreadsByDate([tToday, tYesterday, tEarlier], now);
  assert.deepEqual(buckets.today.map((t) => t.title), ['Today']);
  assert.deepEqual(buckets.yesterday.map((t) => t.title), ['Yesterday']);
  assert.deepEqual(buckets.earlier.map((t) => t.title), ['Earlier']);
});
