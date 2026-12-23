import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLiveClassCsv,
  computeLiveSessionWindow,
  computeOpenEndedElementScores,
  computePerActivityStats,
  countActivityProgress,
  defaultLecturerLiveTab,
  evaluateSingleElement,
  formatJakartaDateShort,
  formatJakartaTime24,
  formatRemainingDuration,
  getElementBilingualCopy,
  getJakartaMondayWeek,
  isElementAnswered,
  isElementRequired,
  isLiveResultsReleased,
  isOpenEndedElement,
  liveAttemptNeedsGrading,
  parseScheduledStartJakarta,
  splitBilingualOption,
} from '../../src/shared/liveClassHelpers.ts';
import { liveAnswerIssue } from '../../src/utils/answerCompleteness.ts';
import { INITIAL_LIVE_SESSIONS, STUDENTS } from '../../src/data/seedData.ts';
import { en } from '../../src/i18n/locales/en.ts';
import { id } from '../../src/i18n/locales/id.ts';

test('live grading counts only submitted attempts without a score', () => {
  const attempt = {
    studentId: 'student-1',
    checkedInAt: '2026-11-25T03:00:00.000Z',
    lastSavedAt: '2026-11-25T03:20:00.000Z',
    answers: {},
  };
  const submitted = { ...attempt, submittedAt: attempt.lastSavedAt };
  assert.equal(liveAttemptNeedsGrading(), false);
  assert.equal(liveAttemptNeedsGrading(attempt), false);
  assert.equal(liveAttemptNeedsGrading(submitted), true);
  assert.equal(liveAttemptNeedsGrading({ ...submitted, score: 0 }), false);
});

test('lecturer live default tabs follow the session phase', () => {
  const session = { scheduledDate: '2026-11-25', startTime: '10:00 AM', joinWindowOpen: false, status: 'live' as const };
  const preStart = new Date('2026-11-25T02:50:00Z');
  const during = new Date('2026-11-25T03:20:00Z');
  const after = new Date('2026-11-25T04:45:00Z');
  assert.equal(defaultLecturerLiveTab(session, computeLiveSessionWindow(session, preStart), preStart), 'materials');
  assert.equal(defaultLecturerLiveTab(session, computeLiveSessionWindow(session, during), during), 'overview');
  assert.equal(defaultLecturerLiveTab(session, computeLiveSessionWindow(session, after), after), 'work');
  const draft = { ...session, status: 'draft' as const };
  assert.equal(defaultLecturerLiveTab(draft, computeLiveSessionWindow(draft, after), after), 'materials');
  const released = { ...session, status: 'completed' as const, resultsReleasedAt: after.toISOString() };
  assert.equal(defaultLecturerLiveTab(released, computeLiveSessionWindow(released, after), after), 'work');
});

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

test('computeLiveSessionWindow computes tunggu, checkin, tutup, cancelled, closingSoon, and duration dynamically', () => {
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

  // Cancelled session -> preClassState dibatalkan, displayStatus cancelled, join closed
  const cancelled = computeLiveSessionWindow(
    { ...baseSession, status: 'cancelled' },
    new Date('2026-11-25T02:50:00.000Z'),
    'en'
  );
  assert.equal(cancelled.preClassState, 'dibatalkan');
  assert.equal(cancelled.displayStatus, 'cancelled');
  assert.equal(cancelled.joinWindowOpen, false);
  assert.equal(cancelled.classWindowOpen, false);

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

test('isLiveResultsReleased requires completed status, explicit resultsReleasedAt, and student submission', () => {
  const submittedAttempt = {
    submittedAt: '2026-11-25T03:42:00.000Z',
    score: 36,
    feedback: 'Gut gemacht',
  };
  assert.equal(isLiveResultsReleased({ status: 'live', resultsReleasedAt: null }, submittedAttempt), false);
  assert.equal(isLiveResultsReleased({ status: 'completed', resultsReleasedAt: null }, submittedAttempt), false);
  assert.equal(isLiveResultsReleased({ status: 'cancelled', resultsReleasedAt: '2026-11-25T04:00:00.000Z' }, submittedAttempt), false);
  assert.equal(
    isLiveResultsReleased({ status: 'completed', resultsReleasedAt: '2026-11-25T04:00:00.000Z' }, submittedAttempt),
    true
  );
  assert.equal(
    isLiveResultsReleased(
      { status: 'completed', resultsReleasedAt: '2026-11-25T04:00:00.000Z' },
      { submittedAt: undefined, score: 36 }
    ),
    false
  );
});

test('open-ended elements show awaiting_grading before lecturer grades and real score once graded', () => {
  const mcqEl = {
    id: 'q-mcq',
    type: 'mcq' as const,
    title: 'MCQ',
    instruction: 'Pick one',
    instructionDe: 'Wählen Sie eine Option.',
    showGerman: true,
    points: 10,
    options: ['A', 'B'],
    correctOptionIndex: 0,
  };
  const writingEl = {
    id: 'q-writing',
    type: 'writing' as const,
    title: 'Short Essay',
    instruction: 'Write about Berlin',
    instructionDe: 'Schreiben Sie über Berlin.',
    showGerman: true,
    points: 10,
  };
  const reflectionEl = {
    id: 'q-refl',
    type: 'reflection' as const,
    title: 'Reflection',
    instruction: 'Reflect',
    instructionDe: 'Reflektieren Sie.',
    showGerman: true,
    points: 5,
  };
  const elements = [mcqEl, writingEl, reflectionEl];
  assert.equal(isOpenEndedElement(writingEl), true);
  assert.equal(isOpenEndedElement(reflectionEl), true);
  assert.equal(isOpenEndedElement(mcqEl), false);

  const answers = { 'q-mcq': 0, 'q-writing': 'Berlin ist sehr lebendig.', 'q-refl': 'Ich habe viel gelernt.' };

  // Before lecturer grading -> open-ended is awaitingGrading, NOT wrong 0/10
  const ungradedEval = evaluateSingleElement(writingEl, answers['q-writing']);
  assert.equal(ungradedEval.awaitingGrading, true);
  assert.equal(ungradedEval.isCorrect, null);

  const ungradedStats = computePerActivityStats(
    elements,
    {
      'stu-1': {
        studentId: 'stu-1',
        checkedInAt: '2026-11-25T03:00:00.000Z',
        lastSavedAt: '2026-11-25T03:10:00.000Z',
        submittedAt: '2026-11-25T03:15:00.000Z',
        answers,
        score: 10,
      },
    },
    1
  );
  const writingStatBefore = ungradedStats.find((s) => s.element.id === 'q-writing');
  assert.ok(writingStatBefore);
  assert.equal(writingStatBefore.awaitingGrading, true);
  assert.equal(writingStatBefore.averageScore, null);

  // After lecturer grades attempt (score 88 of 100 = 22 of 25 points: 10 auto + 12 open-ended across 15 pts -> 8 + 4)
  const gradedAttempt = {
    studentId: 'stu-1',
    checkedInAt: '2026-11-25T03:00:00.000Z',
    lastSavedAt: '2026-11-25T03:10:00.000Z',
    submittedAt: '2026-11-25T03:15:00.000Z',
    answers,
    score: 88,
    gradedAt: '2026-11-25T04:05:00.000Z',
  };
  const openMap = computeOpenEndedElementScores(elements, gradedAttempt);
  assert.equal(openMap['q-writing'], 8);
  assert.equal(openMap['q-refl'], 4);

  const gradedEval = evaluateSingleElement(writingEl, answers['q-writing'], {
    lecturerGraded: true,
    openEndedScore: openMap['q-writing'],
  });
  assert.equal(gradedEval.awaitingGrading, false);
  assert.equal(gradedEval.earned, 8);
  assert.equal(gradedEval.isCorrect, null);

  const gradedStats = computePerActivityStats(elements, { 'stu-1': gradedAttempt }, 1);
  const writingStatAfter = gradedStats.find((s) => s.element.id === 'q-writing');
  assert.ok(writingStatAfter);
  assert.equal(writingStatAfter.awaitingGrading, false);
  assert.equal(writingStatAfter.averageScore, 8);
});

test('sanitized gap_fill without gapAnswers still validates completeness from gapTemplate blanks', () => {
  const sanitizedGap = {
    id: 'el-gap',
    type: 'gap_fill' as const,
    title: 'Gap fill',
    instruction: 'Fill blanks',
    instructionDe: 'Ergänzen Sie die Lücken.',
    showGerman: true,
    points: 10,
    gapTemplate: 'Ich ___ nach ___ gefahren.',
    // gapAnswers stripped before results release
  };
  assert.equal(isElementAnswered(sanitizedGap, ['bin', '']), false);
  assert.equal(isElementAnswered(sanitizedGap, ['bin', 'Berlin']), true);
  assert.equal(liveAnswerIssue([sanitizedGap], { 'el-gap': ['bin', ''] }), 'incomplete');
  assert.equal(liveAnswerIssue([sanitizedGap], { 'el-gap': ['bin', 'Berlin'] }), null);
});

test('student submit toast copy does not claim results are unlocked', () => {
  assert.equal(en['lms.toast.liveSubmitted'].toLowerCase().includes('unlocked'), false);
  assert.equal(id['lms.toast.liveSubmitted'].toLowerCase().includes('terbuka'), false);
  assert.ok(en['lms.toast.liveSubmitted'].toLowerCase().includes('teacher'));
  assert.ok(id['lms.toast.liveSubmitted'].toLowerCase().includes('dosen'));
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
