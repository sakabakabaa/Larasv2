import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveClassCsv,
  computeLiveSessionWindow,
  computePerActivityStats,
  countActivityProgress,
  formatJakartaDateShort,
  formatJakartaTime24,
  formatRemainingDuration,
  getElementBilingualCopy,
  getJakartaMondayWeek,
  isElementAnswered,
  isElementRequired,
  isLiveResultsReleased,
  parseScheduledStartJakarta,
  splitBilingualOption,
} from '../../src/shared/liveClassHelpers.ts';
import { INITIAL_LIVE_SESSIONS, STUDENTS } from '../../src/data/seedData.ts';

test('Asia/Jakarta date and 24-hour time formatting match LARAS spec', () => {
  assert.equal(formatJakartaDateShort('2026-11-25', 'id'), 'Rabu, 25 Nov');
  assert.equal(formatJakartaTime24('10:00 AM'), '10.00');
  assert.equal(formatJakartaTime24('2:00 PM'), '14.00');
  assert.equal(formatJakartaTime24('23:59'), '23.59');

  const utcStart = parseScheduledStartJakarta('2026-11-25', '10:00 AM');
  assert.ok(utcStart);
  assert.equal(utcStart.toISOString(), '2026-11-25T03:00:00.000Z');
  assert.equal(formatJakartaTime24(utcStart), '10.00');
});

test('getJakartaMondayWeek returns a Monday-to-Sunday 7-day range', () => {
  const week = getJakartaMondayWeek('2026-11-25', 'id', new Date('2026-11-25T03:00:00.000Z'));
  assert.equal(week.mondayIso, '2026-11-23');
  assert.equal(week.sundayIso, '2026-11-29');
  assert.equal(week.days.length, 7);
  assert.equal(week.days[2].iso, '2026-11-25');
  assert.equal(week.days[2].isToday, true);
  assert.equal(week.days[2].label, 'Rabu, 25 Nov');
});

test('computeLiveSessionWindow computes tunggu, checkin, tutup, closingSoon, and duration dynamically', () => {
  const baseSession = {
    scheduledDate: '2026-11-25',
    startTime: '10:00 AM',
    status: 'live' as const,
    joinWindowOpen: false,
  };

  // 09:30 WIB -> before 09:45 join open -> tunggu
  const before = computeLiveSessionWindow(baseSession, new Date('2026-11-25T02:30:00.000Z'), 'id');
  assert.equal(before.preClassState, 'tunggu');
  assert.equal(before.joinWindowOpen, false);
  assert.equal(before.untilOpenMs, 15 * 60_000);

  // 09:50 WIB -> within 09:45..10:15 -> checkin
  const duringJoin = computeLiveSessionWindow(baseSession, new Date('2026-11-25T02:50:00.000Z'), 'id');
  assert.equal(duringJoin.preClassState, 'checkin');
  assert.equal(duringJoin.joinWindowOpen, true);
  assert.equal(duringJoin.isClosingSoon, false);
  assert.equal(duringJoin.joinRangeText, '09.45 – 10.15 WIB');

  // 11:22 WIB -> 8 minutes left before 11:30 end -> closingSoon true, join closed
  const closingSoon = computeLiveSessionWindow(baseSession, new Date('2026-11-25T04:22:00.000Z'), 'id');
  assert.equal(closingSoon.preClassState, 'tutup');
  assert.equal(closingSoon.classWindowOpen, true);
  assert.equal(closingSoon.isClosingSoon, true);
  assert.equal(formatRemainingDuration(closingSoon.remainingMs, 'id'), '8 m');

  // 2h 49m remaining formatting
  assert.equal(formatRemainingDuration((2 * 60 + 49) * 60_000, 'id'), '2 j 49 m');
  assert.equal(formatRemainingDuration((2 * 60 + 49) * 60_000, 'en'), '2 h 49 m');
});

test('getElementBilingualCopy enforces German first + Indonesian subtitle toggle per element and per activity', () => {
  const el = {
    instruction: 'Pilih kalimat yang benar.',
    instructionDe: 'Welcher Satz ist richtig?',
    instructionId: 'Pilih kalimat yang benar.',
    showIndonesianSubtitle: true,
  };

  const both = getElementBilingualCopy(el, true);
  assert.equal(both.german, 'Welcher Satz ist richtig?');
  assert.equal(both.indonesian, 'Pilih kalimat yang benar.');
  assert.equal(both.showSubtitle, true);

  const activityOff = getElementBilingualCopy(el, false);
  assert.equal(activityOff.german, 'Welcher Satz ist richtig?');
  assert.equal(activityOff.showSubtitle, false);

  const elementOff = getElementBilingualCopy({ ...el, showIndonesianSubtitle: false }, true);
  assert.equal(elementOff.german, 'Welcher Satz ist richtig?');
  assert.equal(elementOff.showSubtitle, false);

  const mcqOpt = splitBilingualOption('der Bahnsteig — peron kereta');
  assert.equal(mcqOpt.german, 'der Bahnsteig');
  assert.equal(mcqOpt.indonesian, 'peron kereta');
});

test('isLiveResultsReleased stays false while session is live even after student submission', () => {
  const submittedAttempt = {
    submittedAt: '2026-11-25T03:42:00.000Z',
    score: 36,
    feedback: 'Gut gemacht',
  };
  assert.equal(isLiveResultsReleased({ status: 'live' }, submittedAttempt), false);
  assert.equal(isLiveResultsReleased({ status: 'completed' }, submittedAttempt), true);
  assert.equal(isLiveResultsReleased({ status: 'completed' }, { submittedAt: undefined, score: 36 }), false);
});

test('sort_list JA/NEIN answers satisfy completeness and per-activity stats / CSV work end to end', () => {
  const liveData = INITIAL_LIVE_SESSIONS.find((s) => s.id === 'live-data-w4');
  assert.ok(liveData);

  // Dynamic joinWindowLabel (no legacy static strings)
  assert.notEqual(liveData.joinWindowLabel, 'Open now · 09:45 – 11:20 AM');

  // Seed content has German-first instructionDe & Indonesian instructionId
  for (const el of liveData.elements) {
    assert.ok(el.instructionDe.length > 0, `Missing instructionDe on ${el.id}`);
    assert.ok((el.instructionId ?? '').length > 0, `Missing instructionId on ${el.id}`);
  }
  const el11 = liveData.elements.find((e) => e.id === 'el-11');
  assert.equal(el11?.showIndonesianSubtitle, false);

  const sortEl = liveData.elements.find((e) => e.type === 'sort_list');
  assert.ok(sortEl);
  assert.equal(isElementRequired(sortEl), true);
  assert.equal(isElementAnswered(sortEl, ['JA', 'NEIN', '', '']), false);
  assert.equal(isElementAnswered(sortEl, ['JA', 'NEIN', 'JA', 'NEIN']), true);

  const progress = countActivityProgress(liveData.elements, liveData.attempts['stu-chloe'].answers);
  assert.equal(progress.totalAll, 15);
  assert.equal(progress.totalRequired, 9);
  assert.ok(progress.doneRequired >= 5);

  const stats = computePerActivityStats(liveData.elements, liveData.attempts, STUDENTS.length);
  assert.equal(stats.length, 15);
  const mcqStat = stats.find((row) => row.element.id === 'el-5');
  assert.ok(mcqStat);
  assert.equal(mcqStat.completedCount, 2);
  assert.equal(mcqStat.averageScore, 5);

  const csv = buildLiveClassCsv({
    session: liveData,
    students: STUDENTS,
    startsAt: parseScheduledStartJakarta(liveData.scheduledDate, liveData.startTime),
    statusLabels: {
      not_checked_in: 'Belum presensi',
      present: 'Hadir',
      late: 'Terlambat',
      excused: 'Izin',
      absent: 'Alpa',
    },
    submissionLabels: { submitted: 'Terkumpul', saved: 'Tersimpan', notStarted: 'Belum mulai' },
    headers: ['NIM', 'Mahasiswa', 'Status', 'Presensi', 'Terakhir aktif', 'Progres', 'Status jawaban', 'Nilai'],
  });
  assert.ok(csv.includes('230610042'));
  assert.ok(csv.includes('Terkumpul'));
});
