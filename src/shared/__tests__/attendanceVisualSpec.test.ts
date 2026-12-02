import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTENDANCE_STATUS_ORDER,
  ATTENDANCE_VISUAL_SPEC,
  nextRollAttendanceStatus,
  resolveAttendanceVisualKind,
  shouldAnimateAttendanceChange,
} from '../attendanceVisualSpec';
import { parseAttendanceCell } from '../attendanceMatrix';
import { cellKeyEdit } from '../attendanceMatrixEditing';

describe('attendanceVisualSpec', () => {
  it('maps each attendance status to its canonical visual glyph kind', () => {
    assert.equal(resolveAttendanceVisualKind('present'), 'check');
    assert.equal(resolveAttendanceVisualKind('late'), 'clock');
    assert.equal(resolveAttendanceVisualKind('excused'), 'sick');
    assert.equal(resolveAttendanceVisualKind('absent'), 'cross');
    assert.equal(resolveAttendanceVisualKind(null), 'empty');
    assert.equal(resolveAttendanceVisualKind(undefined), 'empty');
  });

  it('keeps S glyph text for Sick/Excused and preserves canonical export codes', () => {
    assert.equal(ATTENDANCE_VISUAL_SPEC.excused.glyphText, 'S');
    assert.deepEqual(
      ATTENDANCE_STATUS_ORDER.map((s) => ATTENDANCE_VISUAL_SPEC[s].exportCode),
      ['H', 'T', 'S', 'A']
    );
  });

  it('rolls click-to-cycle attendance cleanly through Blank -> Checkmark -> Cross -> S -> Checkmark', () => {
    assert.equal(nextRollAttendanceStatus(null), 'present');
    assert.equal(nextRollAttendanceStatus(undefined), 'present');
    assert.equal(nextRollAttendanceStatus('present'), 'absent');
    assert.equal(nextRollAttendanceStatus('absent'), 'excused');
    assert.equal(nextRollAttendanceStatus('excused'), 'present');
    assert.equal(nextRollAttendanceStatus('late'), 'present');
  });

  it('triggers change animation only when status genuinely changes', () => {
    assert.equal(shouldAnimateAttendanceChange(null, null), false);
    assert.equal(shouldAnimateAttendanceChange('present', 'present'), false);
    assert.equal(shouldAnimateAttendanceChange(null, 'present'), true);
    assert.equal(shouldAnimateAttendanceChange('present', 'absent'), true);
    assert.equal(shouldAnimateAttendanceChange('excused', null), true);
  });

  it('supports X / × shortcuts and paste aliases for Cross (absent) without breaking H/T/S/A', () => {
    assert.deepEqual(cellKeyEdit('x'), { status: 'absent' });
    assert.deepEqual(cellKeyEdit('X'), { status: 'absent' });
    assert.deepEqual(cellKeyEdit('a'), { status: 'absent' });
    assert.deepEqual(cellKeyEdit('s'), { status: 'excused' });
    assert.deepEqual(parseAttendanceCell('x'), { status: 'absent' });
    assert.deepEqual(parseAttendanceCell('×'), { status: 'absent' });
    assert.deepEqual(parseAttendanceCell('✓'), { status: 'present' });
  });
});
