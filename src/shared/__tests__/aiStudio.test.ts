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
import {
  chartSpecToCsv,
  extractThreadArtifacts,
  parseChartBlock,
  sanitizeSvgMarkup,
} from '../../components/ai-studio/studioArtifacts.ts';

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

test('studioArtifacts parses charts, sanitizes SVG diagrams, exports CSV, and extracts thread artifacts', () => {
  const chartJson = JSON.stringify({
    type: 'bar',
    title: 'Class Average Scores',
    unit: '%',
    labels: ['TP1', 'TP2'],
    series: [{ name: 'Class 1A', values: [82, 88] }],
  });
  const parsed = parseChartBlock(chartJson);
  assert.ok(parsed);
  assert.equal(parsed.title, 'Class Average Scores');
  assert.equal(parsed.series[0].values[1], 88);
  assert.equal(chartSpecToCsv(parsed), 'Label,Class 1A\nTP1,82\nTP2,88');

  const dirtySvg =
    '<svg viewBox="0 0 100 100" onload="alert(1)"><title>Flow</title><script>alert(1)</script><rect width="50" height="50" onclick="evil()"/></svg>';
  const cleanSvg = sanitizeSvgMarkup(dirtySvg);
  assert.ok(cleanSvg);
  assert.equal(cleanSvg.includes('<script'), false);
  assert.equal(cleanSvg.includes('onload='), false);
  assert.equal(cleanSvg.includes('onclick='), false);

  const extracted = extractThreadArtifacts([
    {
      id: 'a-1',
      role: 'ai',
      text: `Here is your graph:\n\`\`\`chart\n${chartJson}\n\`\`\`\nAnd diagram:\n\`\`\`svg\n${dirtySvg}\n\`\`\``,
    },
  ]);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].kind, 'chart');
  assert.equal(extracted[1].kind, 'svg');
  assert.equal(extracted[1].title, 'Flow');
});

test('studioEntityCards extracts clickable preview cards for mentioned courses and assignments', async () => {
  const { extractReferencedEntityCards } = await import(
    '../../components/ai-studio/studioEntityCards.ts'
  );
  const cards = extractReferencedEntityCards({
    text: 'In JR241, students performed strongly on Tugas Menulis A1 while Modul Struktur Kalimat needs review.',
    activeCourseId: 'crs-1',
    courses: [
      {
        id: 'crs-1',
        code: 'JR241',
        title: 'Verstehen A1',
        semester: 'Ganjil 2026/2027',
        enrolledCount: 39,
      } as any,
    ],
    assignments: [
      {
        id: 'asg-1',
        courseId: 'crs-1',
        title: 'Tugas Menulis A1',
        category: 'Assignments',
        dueDate: '2026-12-10',
        points: 100,
      } as any,
    ],
    lessons: [
      {
        id: 'les-1',
        courseId: 'crs-1',
        title: 'Modul Struktur Kalimat',
        week: 4,
        topic: 'Syntax',
        type: 'reading',
        duration: '20 min',
      } as any,
    ],
    liveSessions: [],
  });
  assert.equal(cards.length, 3);
  assert.deepEqual(
    cards.map((c) => c.kind),
    ['course', 'assignment', 'lesson']
  );
  assert.deepEqual(cards[0].route, { view: 'course', courseId: 'crs-1', tab: 'materi' });
  assert.deepEqual(cards[1].route, { view: 'assignment', courseId: 'crs-1', assignmentId: 'asg-1' });
});
