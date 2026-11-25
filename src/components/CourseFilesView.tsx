import React, { useState } from 'react';
import {
  CheckCircle2,
  FileText,
  History,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CourseFile } from '../types/lms';
import { apiRequest } from '../utils/apiClient';

interface CourseFilesViewProps {
  filterCourseId?: string;
  embedded?: boolean;
}

export const CourseFilesView: React.FC<CourseFilesViewProps> = ({
  filterCourseId,
  embedded = false,
}) => {
  const {
    role,
    courses,
    files,
    uploadCourseFile,
    snapshotFileVersion,
    restoreFileVersion,
    toggleFileAIContext,
    setFileAISuggestions,
    pushToast,
  } = useLMS();

  const [courseFilter, setCourseFilter] = useState<string>(filterCourseId ?? 'all');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadCourseId, setUploadCourseId] = useState(filterCourseId ?? courses[0]?.id ?? 'crs-data');
  const [fileName, setFileName] = useState('');
  const [fileKind, setFileKind] = useState<'pdf' | 'doc' | 'slides'>('pdf');
  const [fileSize, setFileSize] = useState('420 KB');
  const [extractedText, setExtractedText] = useState('');

  const [selectedFile, setSelectedFile] = useState<CourseFile | null>(null);
  const [newVerLabel, setNewVerLabel] = useState('');
  const [editedText, setEditedText] = useState('');
  const [aiBusyId, setAiBusyId] = useState<string | null>(null);

  const visibleFiles = files.filter((f) => {
    const target = filterCourseId ?? (courseFilter === 'all' ? undefined : courseFilter);
    return !target || f.courseId === target;
  });

  const handleFileInput = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const kb = Math.max(1, Math.round(file.size / 1024));
    setFileSize(kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);
    if (file.name.endsWith('.ppt') || file.name.endsWith('.pptx')) setFileKind('slides');
    else if (file.name.endsWith('.doc') || file.name.endsWith('.docx') || file.name.endsWith('.txt')) setFileKind('doc');
    else setFileKind('pdf');

    if (file.type.startsWith('text/')) {
      const reader = new FileReader();
      reader.onload = () => setExtractedText(String(reader.result ?? '').slice(0, 4000));
      reader.readAsText(file);
    } else {
      setExtractedText(
        `Extracted text from ${file.name}:\nKey concepts, formulas, and structured reading notes ready for course search and AI grounding.`
      );
    }
  };

  const handleUploadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileName.trim()) return;
    uploadCourseFile(
      uploadCourseId,
      fileName.trim(),
      fileKind,
      fileSize,
      extractedText.trim() || `Extracted course material from ${fileName.trim()}.`
    );
    setUploadOpen(false);
    setFileName('');
    setExtractedText('');
  };

  const handleGetAiSuggestions = async (file: CourseFile) => {
    setAiBusyId(file.id);
    try {
      const data = await apiRequest<{ output: string }>('/api/ai/file-suggestions', {
        method: 'POST',
        body: {
          fileName: file.name,
          extractedText: file.extractedText,
          mode: 'file',
        },
      });
      setFileAISuggestions(file.id, data.output);
      if (selectedFile?.id === file.id) {
        setSelectedFile({ ...file, aiSuggestions: data.output });
      }
      pushToast('AI activity suggestions ready', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not fetch AI suggestions.', 'error');
    } finally {
      setAiBusyId(null);
    }
  };

  const containerClass = embedded ? 'space-y-5' : 'max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6';

  return (
    <div className={containerClass}>
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          {!embedded && (
            <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
              Course Materials Library
            </p>
          )}
          <h1 className={embedded ? 'text-base font-semibold text-gray-900' : 'text-2xl font-semibold text-gray-900 mt-1'}>
            Files (Berkas)
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Upload PDFs, docs, and slides with text extraction, version history, and AI course-context grounding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!filterCourseId && (
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700"
            >
              <option value="all">All courses</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>
          )}

          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setUploadOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload File
            </button>
          )}
        </div>
      </header>

      {/* Upload Drawer */}
      {uploadOpen && role === 'dosen' && (
        <form
          onSubmit={handleUploadSubmit}
          className="bg-white border border-gray-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Upload & Extract Course Material</h2>
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="p-1 rounded text-gray-500 hover:bg-gray-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {!filterCourseId && (
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Course</label>
                <select
                  value={uploadCourseId}
                  onChange={(e) => setUploadCourseId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={filterCourseId ? 'sm:col-span-2' : ''}>
              <label className="block text-xs font-medium text-gray-700 mb-1">File name</label>
              <input
                required
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                placeholder="Week5_Regression_Slides.pdf"
                className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Choose file</label>
              <label className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs text-gray-700">
                <Upload className="w-3.5 h-3.5 text-indigo-700" />
                Browse...
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,.md"
                  className="hidden"
                  onChange={(e) => handleFileInput(e.target.files?.[0])}
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Extracted text preview (indexed for search & AI context)
            </label>
            <textarea
              rows={3}
              value={extractedText}
              onChange={(e) => setExtractedText(e.target.value)}
              placeholder="Extracted text appears here automatically or paste key notes..."
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs font-mono"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setUploadOpen(false)}
              className="px-3.5 py-1.5 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
            >
              Save to Berkas
            </button>
          </div>
        </form>
      )}

      {/* File Cards */}
      <div className="grid grid-cols-1 gap-3">
        {visibleFiles.map((file) => {
          const course = courses.find((c) => c.id === file.courseId);
          return (
            <div
              key={file.id}
              className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-gray-100 border border-gray-200 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4 text-indigo-700" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-gray-900 truncate">{file.name}</h3>
                      <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-600 text-[10px] font-mono uppercase">
                        {file.kind} · {file.size}
                      </span>
                      {file.attachedToAI && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                          <CheckCircle2 className="w-3 h-3" />
                          AI Context Active
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {course?.code} · Uploaded {file.uploadedAt} · {file.versions.length} version(s)
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {role === 'dosen' && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleFileAIContext(file.id)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap ${
                          file.attachedToAI
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                            : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                        }`}
                      >
                        {file.attachedToAI ? 'Detach AI Context' : 'Attach as AI Context'}
                      </button>
                      <button
                        type="button"
                        disabled={aiBusyId === file.id}
                        onClick={() => handleGetAiSuggestions(file)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80 hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {aiBusyId === file.id ? 'Thinking...' : 'AI Suggestions'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(file);
                      setEditedText(file.extractedText);
                      setNewVerLabel('');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                  >
                    <History className="w-3.5 h-3.5" />
                    Text & Versions
                  </button>
                </div>
              </div>

              <p className="text-xs text-gray-600 line-clamp-2 bg-gray-50 rounded-lg p-3 border border-gray-100">
                {file.extractedText}
              </p>

              {file.aiSuggestions && (
                <div className="p-3.5 rounded-lg bg-indigo-50/60 border border-indigo-200/80 space-y-1">
                  <p className="text-xs font-semibold text-indigo-900">AI Teaching Suggestions</p>
                  <p className="text-xs text-gray-800 whitespace-pre-wrap leading-relaxed">
                    {file.aiSuggestions}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* File Text & Version History Modal */}
      {selectedFile && (() => {
        const liveFile = files.find((f) => f.id === selectedFile.id) ?? selectedFile;
        return (
          <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-gray-900 truncate">{liveFile.name}</h3>
                  <p className="text-xs text-gray-500">Extracted text & version restore</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFile(null)}
                  className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">
                    Extracted Text
                  </label>
                  <textarea
                    rows={6}
                    readOnly={role !== 'dosen'}
                    value={editedText}
                    onChange={(e) => setEditedText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs font-mono bg-gray-50"
                  />
                </div>

                {role === 'dosen' && (
                  <div className="flex gap-2">
                    <input
                      value={newVerLabel}
                      onChange={(e) => setNewVerLabel(e.target.value)}
                      placeholder="Version label (e.g. v2.1 - Updated examples)"
                      className="flex-1 px-3 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        snapshotFileVersion(liveFile.id, newVerLabel || 'Updated snapshot', editedText);
                        setNewVerLabel('');
                      }}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
                    >
                      Save New Version
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-gray-800">
                    Version History ({liveFile.versions.length})
                  </p>
                  {liveFile.versions.map((ver) => (
                    <div
                      key={ver.id}
                      className="p-3 rounded-lg bg-gray-50 border border-gray-200 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900">{ver.label}</p>
                        <p className="text-gray-500">{ver.savedAt} · {ver.size}</p>
                      </div>
                      {role === 'dosen' && (
                        <button
                          type="button"
                          onClick={() => {
                            restoreFileVersion(liveFile.id, ver.id);
                            setEditedText(ver.extractedText);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
