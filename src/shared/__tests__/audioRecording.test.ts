import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_AUDIO_RECORDING_BYTES,
  audioExtensionForMimeType,
  buildAudioRecordingFileName,
  isAllowedAudioMimeType,
  normalizeAudioMimeType,
  pickSupportedAudioMimeType,
  validateAudioRecordingSubmit,
} from '../audioRecording.ts';

test('normalizeAudioMimeType strips codec parameters and normalizes aliases', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('Audio/MP4; codecs="mp4a.40.2"'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/m4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/wave'), 'audio/wav');
  assert.equal(normalizeAudioMimeType(''), '');
  assert.equal(normalizeAudioMimeType(null), '');
});

test('isAllowedAudioMimeType accepts supported audio formats and rejects unsafe ones', () => {
  assert.equal(isAllowedAudioMimeType('audio/webm;codecs=opus'), true);
  assert.equal(isAllowedAudioMimeType('audio/mp4'), true);
  assert.equal(isAllowedAudioMimeType('audio/ogg;codecs=opus'), true);
  assert.equal(isAllowedAudioMimeType('audio/mpeg'), true);
  assert.equal(isAllowedAudioMimeType('audio/x-m4a'), true);
  assert.equal(isAllowedAudioMimeType('audio/wav'), true);
  assert.equal(isAllowedAudioMimeType('audio/aac'), true);
  assert.equal(isAllowedAudioMimeType('audio/flac'), true);

  assert.equal(isAllowedAudioMimeType('text/html'), false);
  assert.equal(isAllowedAudioMimeType('image/svg+xml'), false);
  assert.equal(isAllowedAudioMimeType('video/mp4'), false);
  assert.equal(isAllowedAudioMimeType('application/octet-stream'), false);
  assert.equal(isAllowedAudioMimeType(''), false);
});

test('audioExtensionForMimeType matches MIME including Safari mp4', () => {
  assert.equal(audioExtensionForMimeType('audio/webm;codecs=opus'), 'webm');
  assert.equal(audioExtensionForMimeType('audio/webm'), 'webm');
  assert.equal(audioExtensionForMimeType('audio/mp4'), 'm4a');
  assert.equal(audioExtensionForMimeType('audio/x-m4a'), 'm4a');
  assert.equal(audioExtensionForMimeType('audio/ogg;codecs=opus'), 'ogg');
  assert.equal(audioExtensionForMimeType('audio/mpeg'), 'mp3');
  assert.equal(audioExtensionForMimeType('audio/wav'), 'wav');
  assert.equal(audioExtensionForMimeType('audio/aac'), 'aac');
  assert.equal(audioExtensionForMimeType('audio/flac'), 'flac');
  assert.equal(audioExtensionForMimeType(''), 'webm');
});

test('pickSupportedAudioMimeType selects first supported browser MIME', () => {
  assert.equal(
    pickSupportedAudioMimeType((mime) => mime === 'audio/mp4'),
    'audio/mp4'
  );
  assert.equal(
    pickSupportedAudioMimeType((mime) => mime === 'audio/webm;codecs=opus' || mime === 'audio/webm'),
    'audio/webm;codecs=opus'
  );
  assert.equal(
    pickSupportedAudioMimeType((mime) => mime === 'audio/ogg'),
    'audio/ogg'
  );
  assert.equal(
    pickSupportedAudioMimeType(() => false),
    ''
  );
});

test('buildAudioRecordingFileName uses extension matching the MIME type', () => {
  assert.equal(
    buildAudioRecordingFileName('oral_recording', 'audio/mp4', 1700000000000),
    'oral_recording_1700000000000.m4a'
  );
  assert.equal(
    buildAudioRecordingFileName('voice-note', 'audio/webm;codecs=opus', 123),
    'voice-note-123.webm'
  );
});

test('validateAudioRecordingSubmit blocks while recording, empty, or over size limit', () => {
  assert.deepEqual(
    validateAudioRecordingSubmit({ recording: true, byteLength: 1024 }),
    { ok: false, reason: 'recording' }
  );
  assert.deepEqual(
    validateAudioRecordingSubmit({ recording: false, byteLength: 0 }),
    { ok: false, reason: 'empty' }
  );
  assert.deepEqual(
    validateAudioRecordingSubmit({
      recording: false,
      byteLength: MAX_AUDIO_RECORDING_BYTES + 1,
    }),
    { ok: false, reason: 'tooLarge' }
  );
  assert.deepEqual(
    validateAudioRecordingSubmit({
      recording: false,
      byteLength: MAX_AUDIO_RECORDING_BYTES,
    }),
    { ok: true }
  );
});
