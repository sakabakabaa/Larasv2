import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Eye,
  FileUp,
  History,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ActivityElement, ActivityElementType } from '../types/lms';
import { ActivityElementRenderer } from './ActivityElementRenderer';
import { isSafeHttpUrl } from '../utils/formatters';

interface ActivityBuilderViewProps {
  courseId: string;
  sessionId: string;
}

const ELEMENT_LIBRARY: { type: ActivityElementType; label: string }[] = [
  { type: 'text', label: 'Text & Instructions' },
  { type: 'link_file', label: 'Link / File' },
  { type: 'image', label: 'Image' },
  { type: 'audio', label: 'Audio' },
  { type: 'video', label: 'Video' },
  { type: 'mcq', label: 'Multiple Choice' },
  { type: 'short_answer', label: 'Short Answer' },
  { type: 'sort_list', label: 'Sorting List' },
  { type: 'pair_match', label: 'Pairing Match' },
  { type: 'gap_fill', label: 'Gap-Fill Sentence' },
  { type: 'passage', label: 'Reading Passage' },
  { type: 'writing', label: 'Short / Long Writing' },
  { type: 'reflection', label: 'Reflection' },
  { type: 'read_confirm', label: 'Read Confirmation' },
  { type: 'explainer', label: 'Interactive Explainer' },
];

export const ActivityBuilderView: React.FC<ActivityBuilderViewProps> = ({
  courseId,
  sessionId,
}) => {
  const {
    liveSessions,
    getCourseById,
    updateLiveSessionElements,
    restoreLiveSessionVersion,
    publishLiveSession,
    navigate,
    pushToast,
  } = useLMS();

  const course = getCourseById(courseId);
  const session = liveSessions.find((s) => s.id === sessionId);

  const [selectedId, setSelectedId] = useState<string | null>(
    session?.elements[0]?.id ?? null
  );
  const [previewMode, setPreviewMode] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showPrePublish, setShowPrePublish] = useState(false);
  const [importDocText, setImportDocText] = useState('');
  const [previewAnswers, setPreviewAnswers] = useState<Record<string, unknown>>({});
  const mediaInputRef = useRef<HTMLInputElement>(null);

  // Pre-Publish Check (Must-Fix blockers & Suggestions)
  const prePublishReport = useMemo(() => {
    const mustFix: { elementId: string; title: string; issue: string }[] = [];
    const suggestions: { elementId: string; title: string; tip: string }[] = [];
    if (!session) return { mustFix, suggestions };

    for (const el of session.elements) {
      if (el.type === 'image' && (!el.altText || !el.altText.trim())) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: 'Missing alt text on image element (required for accessibility).',
        });
      }
      if ((el.type === 'image' || el.type === 'audio' || el.type === 'video') && !el.mediaUrl && !el.mediaName) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: `Missing ${el.type} media file.`,
        });
      }
      if (el.type === 'link_file' && el.linkUrl && !isSafeHttpUrl(el.linkUrl)) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: 'Link URL must use http:// or https://.',
        });
      }
      if (el.type === 'mcq' && (el.correctOptionIndex === undefined || !el.options?.length)) {
        mustFix.push({
          elementId: el.id,
          title: el.title,
          issue: 'Multiple choice element is missing an answer key.',
        });
      }
      if (!el.plannedMinutes) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: 'Consider adding an optional planned time (informational pacing hint).',
        });
      }
      if (el.points > 0 && !el.explanation) {
        suggestions.push({
          elementId: el.id,
          title: el.title,
          tip: 'Add a short post-class explanation so students learn from the answer key.',
        });
      }
    }
    return { mustFix, suggestions };
  }, [session]);

  if (!course || !session) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-10">
        <button
          onClick={() => navigate({ view: 'home' })}
          className="inline-flex items-center gap-2 text-sm text-gray-600"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      </div>
    );
  }

  const selectedElement = session.elements.find((e) => e.id === selectedId) ?? null;

  const updateElement = (patch: Partial<ActivityElement>) => {
    if (!selectedElement) return;
    const next = session.elements.map((e) =>
      e.id === selectedElement.id ? { ...e, ...patch } : e
    );
    updateLiveSessionElements(session.id, next);
  };

  const addElement = (type: ActivityElementType) => {
    const el: ActivityElement = {
      id: `el-${Date.now().toString(36)}`,
      type,
      title: `New ${ELEMENT_LIBRARY.find((l) => l.type === type)?.label ?? type}`,
      instruction: 'Follow the prompt below.',
      instructionDe: 'Folgen Sie der untenstehenden Anweisung.',
      showGerman: true,
      plannedMinutes: 3,
      points: ['mcq', 'short_answer', 'sort_list', 'pair_match', 'gap_fill', 'writing'].includes(type)
        ? 5
        : 0,
      ...(type === 'text' ? { bodyText: 'Write clear explanatory notes here.' } : {}),
      ...(type === 'mcq'
        ? { options: ['Option A', 'Option B', 'Option C'], correctOptionIndex: 0 }
        : {}),
      ...(type === 'short_answer' ? { answerKeyText: 'Expected answer' } : {}),
      ...(type === 'sort_list' ? { sortItems: ['First step', 'Second step', 'Third step'] } : {}),
      ...(type === 'pair_match'
        ? { pairs: [{ left: 'Term A', right: 'Definition A' }, { left: 'Term B', right: 'Definition B' }] }
        : {}),
      ...(type === 'gap_fill'
        ? { gapTemplate: 'The key variable is ___ in this model.', gapAnswers: ['median'] }
        : {}),
      ...(type === 'passage' ? { passageText: 'Paste an excerpt or case study passage here.' } : {}),
      ...(type === 'explainer'
        ? { explainerSteps: [{ heading: 'Step 1', detail: 'Core concept.' }, { heading: 'Step 2', detail: 'Example.' }] }
        : {}),
    };
    updateLiveSessionElements(session.id, [...session.elements, el]);
    setSelectedId(el.id);
    pushToast(`Added ${el.title}`, 'info');
  };

  const moveElement = (id: string, delta: number) => {
    const idx = session.elements.findIndex((e) => e.id === id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= session.elements.length) return;
    const copy = [...session.elements];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    updateLiveSessionElements(session.id, copy);
  };

  const deleteElement = (id: string) => {
    const next = session.elements.filter((e) => e.id !== id);
    updateLiveSessionElements(session.id, next);
    if (selectedId === id) setSelectedId(next[0]?.id ?? null);
  };

  const handleMediaFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedElement) return;
    const sizeKb = Math.round(file.size / 1024);
    if (sizeKb > 10240) {
      pushToast('File exceeds 10 MB upload limit.', 'error');
      return;
    }
    updateElement({
      mediaName: file.name,
      mediaSizeKb: sizeKb,
      mediaUrl:
        selectedElement.type === 'image'
          ? '/src/assets/images/course_data_science_1795599364191.jpg'
          : undefined,
    });
    pushToast(`Attached ${file.name} (${sizeKb} KB)`, 'success');
  };

  const handleImportDoc = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = importDocText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const imported: ActivityElement[] = lines.slice(0, 6).map((line, i) => ({
      id: `el-imp-${Date.now()}-${i}`,
      type: line.endsWith('?') ? 'short_answer' : 'text',
      title: `Imported Item ${i + 1}`,
      instruction: line,
      instructionDe: `Importierte Aufgabe ${i + 1}`,
      showGerman: true,
      plannedMinutes: 3,
      points: line.endsWith('?') ? 5 : 0,
      bodyText: line.endsWith('?') ? undefined : line,
    }));
    updateLiveSessionElements(
      session.id,
      [...session.elements, ...imported],
      `Imported ${imported.length} items from document`
    );
    setImportDocText('');
    setShowImport(false);
    pushToast(`Imported ${imported.length} elements from document`, 'success');
  };

  const handleRunAsLiveClass = () => {
    if (prePublishReport.mustFix.length > 0) {
      setShowPrePublish(true);
      pushToast('Resolve must-fix pre-publish items first.', 'error');
      return;
    }
    publishLiveSession(session.id, 'live');
    navigate({ view: 'live_class', courseId: course.id, sessionId: session.id });
  };

  return (
    <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6 space-y-5">
      {/* Top Builder Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-gray-200">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate({ view: 'course', courseId: course.id, tab: 'live' })}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <span className="text-gray-300">/</span>
          <div>
            <h1 className="text-base font-bold text-gray-900">{session.title}</h1>
            <p className="text-xs text-gray-500">
              Visual Activity Builder · Autosaved · {session.elements.length} elements
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg"
          >
            <FileUp className="w-3.5 h-3.5" />
            Import Doc
          </button>
          <button
            onClick={() => setShowVersions((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg"
          >
            <History className="w-3.5 h-3.5" />
            History ({session.versions.length})
          </button>
          <button
            onClick={() => {
              updateLiveSessionElements(
                session.id,
                session.elements,
                `Manual draft snapshot (${session.elements.length} items)`
              );
              pushToast('Saved version snapshot', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg"
          >
            <Save className="w-3.5 h-3.5" />
            Save Snapshot
          </button>
          <button
            onClick={() => setPreviewMode((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
              previewMode
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {previewMode ? 'Exit Preview' : 'Preview'}
          </button>
          <button
            onClick={() => setShowPrePublish((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border ${
              prePublishReport.mustFix.length > 0
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Pre-Publish ({prePublishReport.mustFix.length} blockers)
          </button>
          <button
            onClick={handleRunAsLiveClass}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg"
          >
            <Play className="w-3.5 h-3.5" />
            Run as Live Class
          </button>
        </div>
      </header>

      {/* Pre-Publish Check Panel */}
      {showPrePublish && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Pre-Publish Check</h2>
            <button onClick={() => setShowPrePublish(false)} className="text-gray-400 hover:text-gray-700">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-rose-700">
                Must-Fix Problems ({prePublishReport.mustFix.length})
              </p>
              {prePublishReport.mustFix.length === 0 ? (
                <p className="text-xs text-emerald-700 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  All required accessibility & answer-key checks passed!
                </p>
              ) : (
                prePublishReport.mustFix.map((m, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedId(m.elementId)}
                    className="w-full text-left p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-900 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>{m.title}:</strong> {m.issue}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-amber-800">
                Suggestions ({prePublishReport.suggestions.length})
              </p>
              {prePublishReport.suggestions.length === 0 ? (
                <p className="text-xs text-gray-500">No extra suggestions.</p>
              ) : (
                prePublishReport.suggestions.slice(0, 4).map((s, idx) => (
                  <button
                    key={idx}
                    onClick={() => setSelectedId(s.elementId)}
                    className="w-full text-left p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950"
                  >
                    <strong>{s.title}:</strong> {s.tip}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Version History Drawer */}
      {showVersions && (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Version History</h2>
            <button onClick={() => setShowVersions(false)} className="text-gray-400 hover:text-gray-700">
              <X className="w-4 h-4" />
            </button>
          </div>
          {session.versions.length === 0 ? (
            <p className="text-xs text-gray-500">No snapshots saved yet. Click Save Snapshot above.</p>
          ) : (
            <div className="divide-y divide-gray-100">
              {session.versions.map((v) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <p className="font-medium text-gray-900">{v.label}</p>
                    <p className="text-xs text-gray-500 font-mono-tabular">
                      {v.savedAt} · {v.elements.length} elements
                    </p>
                  </div>
                  <button
                    onClick={() => restoreLiveSessionVersion(session.id, v.id)}
                    className="px-3 py-1.5 text-xs font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg"
                  >
                    Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Import Document Drawer */}
      {showImport && (
        <form
          onSubmit={handleImportDoc}
          className="bg-white border border-indigo-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-gray-900">
              Import Elements from Existing Document
            </p>
            <button type="button" onClick={() => setShowImport(false)} className="text-gray-400">
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-gray-500">
            Paste lines from a worksheet or lesson doc. Lines ending in &ldquo;?&rdquo; become graded
            Short Answer prompts; statements become Text blocks.
          </p>
          <textarea
            rows={4}
            value={importDocText}
            onChange={(e) => setImportDocText(e.target.value)}
            placeholder={'Compare median and mean for right-skewed bus delays.\nWhy does adding 1440 fix midnight rollover timestamps?'}
            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3 py-1.5 text-xs text-gray-600"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium bg-indigo-700 text-white rounded-lg"
            >
              Import to Canvas
            </button>
          </div>
        </form>
      )}

      {/* Main Split: Live WYSIWYG Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT/CENTER: Live Canvas (exact student view) */}
        <div className={`${previewMode ? 'lg:col-span-12 max-w-4xl mx-auto w-full' : 'lg:col-span-7'} space-y-4`}>
          {!previewMode && (
            <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-2.5">
              <p className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-indigo-700" />
                Add Element to Canvas
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ELEMENT_LIBRARY.map((item) => (
                  <button
                    key={item.type}
                    onClick={() => addElement(item.type)}
                    className="px-2.5 py-1 text-xs font-medium text-gray-700 bg-[#F8F9FA] hover:bg-indigo-50 hover:text-indigo-800 border border-gray-200 rounded-md transition-colors"
                  >
                    + {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {session.elements.map((el, idx) => (
            <ActivityElementRenderer
              key={el.id}
              element={el}
              index={idx}
              value={previewAnswers[el.id]}
              onChange={previewMode ? (val) => setPreviewAnswers((p) => ({ ...p, [el.id]: val })) : undefined}
              readOnly={!previewMode}
              builderSelected={!previewMode && selectedId === el.id}
              onBuilderSelect={!previewMode ? () => setSelectedId(el.id) : undefined}
            />
          ))}
        </div>

        {/* RIGHT: Element Settings Inspector */}
        {!previewMode && (
          <aside className="lg:col-span-5 bg-white border border-gray-200 rounded-xl p-5 space-y-4 lg:sticky lg:top-6">
            {!selectedElement ? (
              <p className="text-sm text-gray-500 py-8 text-center">
                Click any element on the canvas to edit its settings.
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                  <div>
                    <p className="text-xs text-gray-400 uppercase tracking-wide">
                      {selectedElement.type.replace('_', ' ')}
                    </p>
                    <h2 className="text-sm font-bold text-gray-900">Element Settings</h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => moveElement(selectedElement.id, -1)}
                      aria-label="Move element up"
                      className="p-1.5 text-gray-500 hover:text-gray-900 rounded hover:bg-gray-100"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => moveElement(selectedElement.id, 1)}
                      aria-label="Move element down"
                      className="p-1.5 text-gray-500 hover:text-gray-900 rounded hover:bg-gray-100"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deleteElement(selectedElement.id)}
                      aria-label="Delete element"
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-gray-700">Title</span>
                    <input
                      type="text"
                      value={selectedElement.title}
                      onChange={(e) => updateElement({ title: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-gray-700">
                      Instruction (Student Language)
                    </span>
                    <textarea
                      rows={2}
                      value={selectedElement.instruction}
                      onChange={(e) => updateElement({ instruction: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600 resize-none"
                    />
                  </label>

                  {/* Per-element German translation toggle */}
                  <div className="p-3 bg-[#F8F9FA] border border-gray-200 rounded-lg space-y-2">
                    <label className="flex items-center justify-between text-xs font-medium text-gray-800 cursor-pointer">
                      <span>Show German (Deutsch) translation line</span>
                      <input
                        type="checkbox"
                        checked={selectedElement.showGerman}
                        onChange={(e) => updateElement({ showGerman: e.target.checked })}
                        className="w-4 h-4 rounded text-indigo-700"
                      />
                    </label>
                    {selectedElement.showGerman && (
                      <input
                        type="text"
                        value={selectedElement.instructionDe}
                        onChange={(e) => updateElement({ instructionDe: e.target.value })}
                        placeholder="Deutsche Übersetzung..."
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-md"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-gray-700">Points</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={selectedElement.points}
                        onChange={(e) => updateElement({ points: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 text-sm font-mono-tabular border border-gray-200 rounded-lg"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-gray-700">
                        Planned min (info only)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        value={selectedElement.plannedMinutes ?? 0}
                        onChange={(e) =>
                          updateElement({ plannedMinutes: Number(e.target.value) || undefined })
                        }
                        className="w-full px-3 py-1.5 text-sm font-mono-tabular border border-gray-200 rounded-lg"
                      />
                    </label>
                  </div>

                  {/* Type-specific settings */}
                  {selectedElement.type === 'text' && (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-gray-700">Body Text</span>
                      <textarea
                        rows={3}
                        value={selectedElement.bodyText ?? ''}
                        onChange={(e) => updateElement({ bodyText: e.target.value })}
                        className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg"
                      />
                    </label>
                  )}

                  {selectedElement.type === 'link_file' && (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={selectedElement.linkUrl ?? ''}
                        onChange={(e) => updateElement({ linkUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg"
                      />
                      <input
                        type="text"
                        value={selectedElement.linkLabel ?? ''}
                        onChange={(e) => updateElement({ linkLabel: e.target.value })}
                        placeholder="Link label"
                        className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg"
                      />
                    </div>
                  )}

                  {(selectedElement.type === 'image' ||
                    selectedElement.type === 'audio' ||
                    selectedElement.type === 'video') && (
                    <div className="space-y-2.5 p-3 bg-[#F8F9FA] border border-gray-200 rounded-lg">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-gray-700">
                          Media Upload (max 10 MB)
                        </span>
                        <button
                          type="button"
                          onClick={() => mediaInputRef.current?.click()}
                          className="text-xs font-medium text-indigo-700 hover:underline"
                        >
                          Choose file
                        </button>
                        <input
                          ref={mediaInputRef}
                          type="file"
                          onChange={handleMediaFile}
                          className="hidden"
                        />
                      </div>
                      {selectedElement.type === 'image' && (
                        <label className="block space-y-1">
                          <span className="text-xs font-medium text-gray-700">
                            Alt Text (required for pre-publish)
                          </span>
                          <input
                            type="text"
                            value={selectedElement.altText ?? ''}
                            onChange={(e) => updateElement({ altText: e.target.value })}
                            placeholder="Describe the image for screen readers..."
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-md"
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {selectedElement.type === 'mcq' && (
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-gray-700">
                        Options & Correct Key
                      </span>
                      {(selectedElement.options ?? []).map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name="mcq-key"
                            checked={selectedElement.correctOptionIndex === idx}
                            onChange={() => updateElement({ correctOptionIndex: idx })}
                          />
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                              const next = [...(selectedElement.options ?? [])];
                              next[idx] = e.target.value;
                              updateElement({ options: next });
                            }}
                            className="flex-1 px-2.5 py-1.5 text-xs border border-gray-200 rounded-md"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {(selectedElement.type === 'short_answer' ||
                    selectedElement.type === 'passage') && (
                    <label className="block space-y-1">
                      <span className="text-xs font-medium text-gray-700">Answer Key</span>
                      <input
                        type="text"
                        value={selectedElement.answerKeyText ?? ''}
                        onChange={(e) => updateElement({ answerKeyText: e.target.value })}
                        className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg"
                      />
                    </label>
                  )}

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-gray-700">
                      Post-Class Explanation
                    </span>
                    <textarea
                      rows={2}
                      value={selectedElement.explanation ?? ''}
                      onChange={(e) => updateElement({ explanation: e.target.value })}
                      placeholder="Shown to students after they submit..."
                      className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg resize-none"
                    />
                  </label>
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
};
