import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourseFileContentUrl,
  buildMinimalPdfBytes,
  buildSubmissionAttachmentContentUrl,
  classifyPreviewFile,
  formatFileSizeBytes,
  isInternalPreviewableMediaUrl,
  MAX_PREVIEW_UPLOAD_BYTES,
  parseInternalFileIdFromUrl,
  resolveSafeInlineMimeType,
  validateUploadFileSize,
} from '../filePreview.ts';

test('classifyPreviewFile classifies PDF, raster images, audio, and plain text', () => {
  assert.equal(classifyPreviewFile('Essay.pdf'), 'pdf');
  assert.equal(classifyPreviewFile('scan.PNG'), 'image');
  assert.equal(classifyPreviewFile('photo.jpeg'), 'image');
  assert.equal(classifyPreviewFile('oral_recording.webm', 'audio/webm'), 'audio');
  assert.equal(classifyPreviewFile('notes.md'), 'text');
  assert.equal(classifyPreviewFile('rubric.json'), 'text');
  assert.equal(classifyPreviewFile('grades.csv'), 'text');
});

test('classifyPreviewFile returns unsupported for active web formats and Office/archive files', () => {
  assert.equal(classifyPreviewFile('xss.html', 'text/html'), 'unsupported');
  assert.equal(classifyPreviewFile('vector.svg', 'image/svg+xml'), 'unsupported');
  assert.equal(classifyPreviewFile('script.js', 'application/javascript'), 'unsupported');
  assert.equal(classifyPreviewFile('report.docx'), 'unsupported');
  assert.equal(classifyPreviewFile('slides.pptx'), 'unsupported');
  assert.equal(classifyPreviewFile('archive.zip'), 'unsupported');
});

test('resolveSafeInlineMimeType detects magic bytes for PDF and raster images', () => {
  const pdfHeader = new TextEncoder().encode('%PDF-1.7\n');
  assert.equal(
    resolveSafeInlineMimeType({ fileName: 'upload.bin', headerBytes: pdfHeader }),
    'application/pdf'
  );

  const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  assert.equal(
    resolveSafeInlineMimeType({ fileName: 'scan.png', headerBytes: pngHeader }),
    'image/png'
  );

  const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
  assert.equal(
    resolveSafeInlineMimeType({ fileName: 'photo.jpg', headerBytes: jpegHeader }),
    'image/jpeg'
  );
});

test('resolveSafeInlineMimeType rejects HTML/SVG/XML payloads even when disguised with safe extensions', () => {
  const svgPayload = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
  );
  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'innocent.png',
      declaredMimeType: 'image/png',
      headerBytes: svgPayload,
    }),
    null
  );

  const htmlPayload = new TextEncoder().encode('<!DOCTYPE html><html><body>hi</body></html>');
  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'notes.txt',
      declaredMimeType: 'text/plain',
      headerBytes: htmlPayload,
    }),
    null
  );

  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'vector.svg',
      declaredMimeType: 'image/svg+xml',
    }),
    null
  );
});

test('resolveSafeInlineMimeType rejects ZIP/DOCX containers disguised as safe extensions', () => {
  const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'paper.pdf',
      declaredMimeType: 'application/pdf',
      headerBytes: zipHeader,
    }),
    null
  );
});

test('resolveSafeInlineMimeType allows safe plain text and audio', () => {
  const txtHeader = new TextEncoder().encode('Sehr geehrte Damen und Herren,\n');
  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'brief.txt',
      declaredMimeType: 'text/plain',
      headerBytes: txtHeader,
    }),
    'text/plain'
  );

  const oggHeader = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02]);
  assert.equal(
    resolveSafeInlineMimeType({
      fileName: 'dialog.ogg',
      declaredMimeType: 'audio/ogg',
      headerBytes: oggHeader,
    }),
    'audio/ogg'
  );
});

test('validateUploadFileSize checks against the 10 MiB limit', () => {
  assert.equal(validateUploadFileSize(1024).ok, true);
  assert.equal(validateUploadFileSize(MAX_PREVIEW_UPLOAD_BYTES).ok, true);
  assert.equal(validateUploadFileSize(MAX_PREVIEW_UPLOAD_BYTES + 1).ok, false);
  assert.equal(validateUploadFileSize(-5).ok, false);
  assert.equal(validateUploadFileSize(Number.NaN).ok, false);
});

test('formatFileSizeBytes formats byte sizes cleanly', () => {
  assert.equal(formatFileSizeBytes(0), '0 B');
  assert.equal(formatFileSizeBytes(512), '512 B');
  assert.equal(formatFileSizeBytes(45 * 1024), '45 KB');
  assert.equal(formatFileSizeBytes(2.5 * 1024 * 1024), '2.5 MB');
});

test('builds submission and course file content URLs', () => {
  assert.equal(
    buildSubmissionAttachmentContentUrl('sub-1'),
    '/api/submissions/sub-1/attachment-content'
  );
  assert.equal(
    buildSubmissionAttachmentContentUrl('sub-1', 2),
    '/api/submissions/sub-1/attachment-content?version=2'
  );
  assert.equal(buildCourseFileContentUrl('file-abc'), '/api/files/file-abc/content');
});

test('parses internal course file URLs and ignores external links', () => {
  assert.equal(parseInternalFileIdFromUrl('/api/files/file-123/download'), 'file-123');
  assert.equal(parseInternalFileIdFromUrl('/api/files/file%201/content?foo=1'), 'file 1');
  assert.equal(parseInternalFileIdFromUrl('https://example.com/api/files/123/download'), null);
  assert.equal(parseInternalFileIdFromUrl('/api/other/123/download'), null);
  assert.equal(isInternalPreviewableMediaUrl('/media/lessons/c1/sample.png'), true);
  assert.equal(isInternalPreviewableMediaUrl('/api/files/f1/download'), true);
  assert.equal(isInternalPreviewableMediaUrl('https://example.com/a.pdf'), false);
});

test('buildMinimalPdfBytes generates a minimal valid PDF byte stream', () => {
  const bytes = buildMinimalPdfBytes('Aufsatz B1', ['Line one', 'Line two']);
  const text = new TextDecoder().decode(bytes);
  assert.equal(text.startsWith('%PDF-1.4\n'), true);
  assert.equal(text.includes('Aufsatz B1'), true);
  assert.equal(text.trimEnd().endsWith('%%EOF'), true);
});
