import test from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../../src/data/api/index.ts';
import { resetI18nStore, setCurrentLocale } from '../../src/i18n/store.ts';
import type { Assignment, Submission } from '../../src/types/lms.ts';
import {
  formatDueLabel,
  formatFullDate,
  formatIsoTimestamp,
  formatLiveClock,
  getGreeting,
  getStudentAssignmentStatus,
  greetingName,
} from '../../src/utils/formatters.ts';

function offsetIsoDate(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function makeAssignment(dueDate: string): Assignment {
  return {
    id: 'asg-test',
    courseId: 'crs-test',
    title: 'Test Assignment',
    category: 'Assignments',
    dueDate,
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 1,
    publicToken: 'tok-test',
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
  };
}

test('greeting keeps the title and only the first real name across locales', () => {
  try {
    setCurrentLocale('id');
    assert.equal(greetingName('Dr. Elena Rostova'), 'Dr. Elena');
    assert.equal(greetingName('Prof. Dr. Budi Santoso'), 'Prof. Dr. Budi');
    assert.equal(greetingName('Maya Chen'), 'Maya');
    assert.equal(greetingName('Dr.'), 'Dr.');
    assert.equal(greetingName(''), 'Pengguna');
    assert.equal(greetingName(undefined), 'Pengguna');

    setCurrentLocale('en');
    assert.equal(greetingName(''), 'User');
    assert.equal(greetingName(undefined), 'User');
  } finally {
    resetI18nStore();
  }
});

test('getGreeting returns Indonesian wording in id and English wording in en', () => {
  const morning = new Date(2026, 4, 10, 9, 15, 0);
  const afternoon = new Date(2026, 4, 10, 14, 0, 0);
  const evening = new Date(2026, 4, 10, 20, 30, 0);

  try {
    setCurrentLocale('id');
    assert.equal(getGreeting(morning), 'Selamat pagi');
    assert.equal(getGreeting(afternoon), 'Selamat siang');
    assert.equal(getGreeting(evening), 'Selamat malam');
    assert.equal(
      `${getGreeting(morning)}, ${greetingName('Dr. Elena Rostova')}`,
      'Selamat pagi, Dr. Elena'
    );

    setCurrentLocale('en');
    assert.equal(getGreeting(morning), 'Good morning');
    assert.equal(getGreeting(afternoon), 'Good afternoon');
    assert.equal(getGreeting(evening), 'Good evening');
  } finally {
    resetI18nStore();
  }
});

test('formatDueLabel and getStudentAssignmentStatus follow active locale', () => {
  const today = api.schedule.getTodayIso();
  const tomorrow = offsetIsoDate(today, 1);
  const yesterday = offsetIsoDate(today, -1);
  const threeDaysAgo = offsetIsoDate(today, -3);
  const inThreeDays = offsetIsoDate(today, 3);

  const gradedSub: Submission = {
    id: 'sub-1',
    assignmentId: 'asg-test',
    courseId: 'crs-test',
    studentId: 'stu-1',
    status: 'graded',
    submittedAt: '2026-05-01T10:00:00Z',
    revisions: [],
    annotations: [],
    score: 88,
    released: true,
  };
  const submittedSub: Submission = {
    ...gradedSub,
    status: 'submitted',
    score: undefined,
    released: false,
  };

  try {
    setCurrentLocale('id');
    assert.equal(formatDueLabel(today), 'Tenggat hari ini');
    assert.equal(formatDueLabel(today, '23:59'), 'Hari ini, 23:59');
    assert.equal(formatDueLabel(tomorrow), 'Tenggat besok');
    assert.equal(formatDueLabel(tomorrow, '14:00'), 'Besok, 14:00');
    assert.equal(formatDueLabel(yesterday), 'Kemarin');
    assert.equal(formatDueLabel(threeDaysAgo), '3 hari lalu');

    assert.equal(getStudentAssignmentStatus(makeAssignment(today), gradedSub).label, 'Dinilai: 88%');
    assert.equal(getStudentAssignmentStatus(makeAssignment(today), submittedSub).label, 'Dikumpulkan');
    assert.equal(getStudentAssignmentStatus(makeAssignment(yesterday)).label, 'Terlewat');
    assert.equal(getStudentAssignmentStatus(makeAssignment(today)).label, 'Tenggat hari ini');
    assert.equal(getStudentAssignmentStatus(makeAssignment(inThreeDays)).label, 'Tenggat 3 hari lagi');

    setCurrentLocale('en');
    assert.equal(formatDueLabel(today), 'Due Today');
    assert.equal(formatDueLabel(today, '23:59'), 'Today, 23:59');
    assert.equal(formatDueLabel(tomorrow), 'Due Tomorrow');
    assert.equal(formatDueLabel(tomorrow, '14:00'), 'Tomorrow, 14:00');
    assert.equal(formatDueLabel(yesterday), 'Yesterday');
    assert.equal(formatDueLabel(threeDaysAgo), '3 days ago');

    assert.equal(getStudentAssignmentStatus(makeAssignment(today), gradedSub).label, 'Graded: 88%');
    assert.equal(getStudentAssignmentStatus(makeAssignment(today), submittedSub).label, 'Submitted');
    assert.equal(getStudentAssignmentStatus(makeAssignment(yesterday)).label, 'Missing');
    assert.equal(getStudentAssignmentStatus(makeAssignment(today)).label, 'Due Today');
    assert.equal(getStudentAssignmentStatus(makeAssignment(inThreeDays)).label, 'Due in 3 days');
  } finally {
    resetI18nStore();
  }
});

test('formatFullDate, formatLiveClock, and formatIsoTimestamp format according to active locale', () => {
  const sampleDate = new Date(2026, 7, 17, 15, 5, 0); // Monday, 17 Aug 2026 15:05 local time

  try {
    setCurrentLocale('id');
    const idDate = formatFullDate(sampleDate);
    const idClock = formatLiveClock(sampleDate);
    const idIso = formatIsoTimestamp('2026-08-17T08:05:00.000Z');
    assert.ok(/Senin/i.test(idDate), `expected Indonesian weekday in "${idDate}"`);
    assert.ok(idClock.length > 0);
    assert.equal(formatIsoTimestamp(undefined), '—');
    assert.equal(formatIsoTimestamp('not-a-date'), 'not-a-date');
    assert.ok(idIso.includes('2026'));

    setCurrentLocale('en');
    const enDate = formatFullDate(sampleDate);
    const enClock = formatLiveClock(sampleDate);
    const enIso = formatIsoTimestamp('2026-08-17T08:05:00.000Z');
    assert.ok(/Monday/i.test(enDate), `expected English weekday in "${enDate}"`);
    assert.ok(/PM/i.test(enClock), `expected 12h clock in en-US "${enClock}"`);
    assert.ok(enIso.includes('2026'));
    assert.notEqual(idDate, enDate);
  } finally {
    resetI18nStore();
  }
});
