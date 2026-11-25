import React, { useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  ClipboardCheck,
  Copy,
  FileScan,
  Plus,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Assignment, AssignmentCategory, Course } from '../types/lms';
import { apiRequest } from '../utils/apiClient';
import {
  formatDueLabel,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { TODAY_ISO } from '../data/seedData';

export const CourseAssignmentsTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    assignments,
    submissions,
    students,
    getStudentSubmission,
    getNeedsGradingQueue,
    getCourseAIContext,
    addAssignment,
    submitAssignment,
    navigate,
    pushToast,
  } = useLMS();

  const courseAssignments = assignments.filter((a) => a.courseId === course.id);

  // Create Assignment modal + AI draft
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AssignmentCategory>('Assignments');
  const [dueDate, setDueDate] = useState(TODAY_ISO);
  const [dueTime, setDueTime] = useState('11:59 PM');
  const [points, setPoints] = useState(100);
  const [allowedAttempts, setAllowedAttempts] = useState(2);
  const [brief, setBrief] = useState('');
  const [instructionsText, setInstructionsText] = useState('');
  const [criteria, setCriteria] = useState<
    { title: string; maxPoints: number; exemplary?: string; proficient?: string; developing?: string }[]
  >([
    { title: 'Conceptual Rigor', maxPoints: 50 },
    { title: 'Analysis & Clarity', maxPoints: 50 },
  ]);
  const [aiTopicPrompt, setAiTopicPrompt] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);

  // Bulk Paper Submission drawer
  const [paperAsg, setPaperAsg] = useState<Assignment | null>(null);
  const [paperFileName, setPaperFileName] = useState('handwritten_scan_batch1.pdf');
  const [extractedPaperText, setExtractedPaperText] = useState(
    'NIM: 2401001 - Maya Lin\nQ1: Stratified K-Fold preserves class balance across all folds.\nQ2: Median imputation avoids outlier distortion in skewed income variables.'
  );
  const [matchedStudentId, setMatchedStudentId] = useState<string>(students[0]?.id ?? '');

  // Insights drawer
  const [insightsAsg, setInsightsAsg] = useState<Assignment | null>(null);

  const handleAiDraftAssignment = async () => {
    const topic = aiTopicPrompt.trim() || title.trim() || `${course.title} applied assignment`;
    setAiDrafting(true);
    try {
      const data = await apiRequest<{ output: string }>('/api/ai/lecturer-assistant', {
        method: 'POST',
        body: {
          toolAction: 'draft_assignment',
          message: `Draft a university assignment for topic: ${topic}. Total points: ${points}.`,
          courseContext: getCourseAIContext(course.id),
        },
      });
      const parsed = JSON.parse(data.output) as {
        title?: string;
        brief?: string;
        instructions?: string[];
        rubric?: { title: string; maxPoints: number; exemplary: string; proficient: string; developing: string }[];
      };
      if (parsed.title) setTitle(parsed.title);
      if (parsed.brief) setBrief(parsed.brief);
      if (Array.isArray(parsed.instructions)) setInstructionsText(parsed.instructions.join('\n'));
      if (Array.isArray(parsed.rubric) && parsed.rubric.length > 0) {
        setCriteria(parsed.rubric);
        setPoints(parsed.rubric.reduce((acc, r) => acc + (r.maxPoints || 0), 0) || points);
      }
      pushToast('AI draft populated — review and edit before publishing', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'AI assignment drafting failed.', 'error');
    } finally {
      setAiDrafting(false);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    addAssignment(course.id, {
      title,
      category,
      dueDate,
      dueTime,
      points,
      allowedAttempts,
      brief: brief || 'Complete the task according to the rubric below.',
      instructions: instructionsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      criteria,
    });
    setCreateOpen(false);
    setTitle('');
    setBrief('');
    setInstructionsText('');
    setAiTopicPrompt('');
  };

  const handleExtractPaperFile = (file: File | undefined) => {
    if (!file) return;
    setPaperFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const text = raw.trim()
        ? raw.slice(0, 2000)
        : `[OCR Extracted from ${file.name}]\nNIM: ${students[1]?.nim ?? '2401002'} - ${students[1]?.name ?? 'Student'}\nHandwritten solution extracted cleanly for review.`;
      setExtractedPaperText(text);
      // Auto-match by NIM or name
      const match = students.find(
        (s) => text.includes(s.nim) || text.toLowerCase().includes(s.name.toLowerCase())
      );
      if (match) setMatchedStudentId(match.id);
    };
    if (file.type.startsWith('text/')) {
      reader.readAsText(file);
    } else {
      const fallbackText = `[Extracted from scan ${file.name}]\nNIM: ${students[0]?.nim ?? '2401001'} - ${students[0]?.name ?? 'Maya Lin'}\nTranscribed handwritten response ready for rubric grading.`;
      setExtractedPaperText(fallbackText);
      const match = students.find((s) => fallbackText.includes(s.nim));
      if (match) setMatchedStudentId(match.id);
    }
  };

  const handleSubmitPaperOnBehalf = (e: React.FormEvent) => {
    e.preventDefault();
    if (!paperAsg || !matchedStudentId) return;
    submitAssignment(paperAsg.id, {
      mode: 'paper_scan',
      textResponse: extractedPaperText,
      attachmentName: paperFileName,
      onBehalfOfStudentId: matchedStudentId,
    });
    setPaperAsg(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Assignments (Tugas)</h2>
          <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
            {courseAssignments.length} published in {course.code}
          </p>
        </div>
        {role === 'dosen' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Assignment
          </button>
        )}
      </div>

      {courseAssignments.length === 0 ? (
        <div className="bg-white border border-gray-200 rounded-xl p-10 text-center">
          <p className="text-sm text-gray-600">No assignments yet.</p>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
            >
              + New Assignment
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden">
          {courseAssignments.map((asg) => {
            const sub = getStudentSubmission(asg.id);
            const status = getStudentAssignmentStatus(asg, sub);
            const asgSubs = submissions.filter((s) => s.assignmentId === asg.id);
            const submittedCount = asgSubs.filter(
              (s) => s.status === 'submitted' || s.status === 'graded'
            ).length;
            const queueCount = getNeedsGradingQueue(course.id, asg.id).length;

            return (
              <div
                key={asg.id}
                onClick={() =>
                  navigate({ view: 'assignment', courseId: course.id, assignmentId: asg.id })
                }
                className="p-4 sm:px-5 hover:bg-gray-50/80 transition-colors cursor-pointer flex flex-col md:flex-row md:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 text-[11px] font-medium">
                      {asg.category}
                    </span>
                    <h3 className="text-sm font-semibold text-gray-900 truncate">{asg.title}</h3>
                  </div>
                  <p className="text-xs text-gray-500 tabular-nums">
                    Due {formatDueLabel(asg.dueDate, asg.dueTime)} · {asg.points} pts ·{' '}
                    {asg.allowedAttempts} attempt{asg.allowedAttempts > 1 ? 's' : ''} allowed
                  </p>
                </div>

                {role === 'mahasiswa' ? (
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${getStatusPillClasses(
                        status.tone
                      )}`}
                    >
                      {status.label}
                    </span>
                    <span className="text-xs font-medium text-indigo-700 whitespace-nowrap">
                      {sub?.status === 'submitted' || sub?.status === 'graded' ? 'View →' : 'Hand In →'}
                    </span>
                  </div>
                ) : (
                  <div
                    className="flex flex-wrap items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-xs font-mono text-gray-600 tabular-nums mr-1">
                      {submittedCount}/{students.length} handed in
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/?tugas=${asg.publicToken}`;
                        navigator.clipboard?.writeText(url);
                        pushToast(`Copied public token link (?tugas=${asg.publicToken})`, 'success');
                      }}
                      title="Copy tokenized direct link"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Link
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaperAsg(asg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      <FileScan className="w-3.5 h-3.5" />
                      Paper Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsightsAsg(asg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50 whitespace-nowrap"
                    >
                      <BarChart2 className="w-3.5 h-3.5" />
                      Insights
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ view: 'grading', courseId: course.id, assignmentId: asg.id })
                      }
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap ${
                        queueCount > 0
                          ? 'bg-indigo-700 text-white hover:bg-indigo-800'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      {queueCount > 0 ? `Grade (${queueCount})` : 'Review'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create Assignment + AI Draft Modal */}
      {createOpen && role === 'dosen' && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-base font-semibold text-gray-900">New Assignment (Tugas)</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 overflow-y-auto space-y-4">
              {/* AI Draft Assistant Strip */}
              <div className="p-3.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900">
                  <Sparkles className="w-3.5 h-3.5" />
                  Draft with AI & Suggest Rubric (Editable before publishing)
                </div>
                <div className="flex gap-2">
                  <input
                    value={aiTopicPrompt}
                    onChange={(e) => setAiTopicPrompt(e.target.value)}
                    placeholder="e.g., Regression residuals & diagnostic plots case study"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs"
                  />
                  <button
                    type="button"
                    disabled={aiDrafting}
                    onClick={handleAiDraftAssignment}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {aiDrafting ? 'Drafting...' : 'AI Draft & Rubric'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-gray-700 mb-1">Title</label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Lab 3: Regression Residuals"
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AssignmentCategory)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                  >
                    <option value="Assignments">Assignments</option>
                    <option value="Quizzes">Quizzes</option>
                    <option value="Labs">Labs</option>
                    <option value="Essays">Essays</option>
                    <option value="Midterm">Midterm</option>
                    <option value="Final">Final</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Due date</label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-gray-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Due time</label>
                  <input
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-gray-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Points</label>
                  <input
                    type="number"
                    min={1}
                    value={points}
                    onChange={(e) => setPoints(Number(e.target.value) || 100)}
                    className="w-full px-2.5 py-2 rounded-lg border border-gray-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700 mb-1">Attempts</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={allowedAttempts}
                    onChange={(e) => setAllowedAttempts(Number(e.target.value) || 1)}
                    className="w-full px-2.5 py-2 rounded-lg border border-gray-300 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Brief</label>
                <textarea
                  rows={2}
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder="Short overview of what students should submit..."
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Step-by-step instructions (one per line)
                </label>
                <textarea
                  rows={3}
                  value={instructionsText}
                  onChange={(e) => setInstructionsText(e.target.value)}
                  placeholder={'Explain your methodology.\nAttach supporting figures or code.'}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-gray-700">Rubric criteria</label>
                  <button
                    type="button"
                    onClick={() => setCriteria((prev) => [...prev, { title: 'New Criterion', maxPoints: 20 }])}
                    className="text-xs font-medium text-indigo-700 hover:underline"
                  >
                    + Add Criterion
                  </button>
                </div>
                {criteria.map((c, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={c.title}
                      onChange={(e) =>
                        setCriteria((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs"
                    />
                    <input
                      type="number"
                      min={1}
                      value={c.maxPoints}
                      onChange={(e) =>
                        setCriteria((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, maxPoints: Number(e.target.value) || 0 } : item
                          )
                        )
                      }
                      className="w-20 px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setCriteria((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-gray-400 hover:text-rose-600"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                >
                  Publish Assignment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Paper Submission Drawer */}
      {paperAsg && role === 'dosen' && (
        <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Bulk Paper Submission</h3>
                <p className="text-xs text-gray-500 mt-0.5">{paperAsg.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setPaperAsg(null)}
                className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSubmitPaperOnBehalf} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1.5">
                  Upload handwritten scan / PDF / text
                </label>
                <label className="flex items-center justify-center gap-2 px-4 py-4 rounded-xl border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs text-gray-700">
                  <Upload className="w-4 h-4 text-indigo-700" />
                  <span>{paperFileName || 'Choose scan or PDF'}</span>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg,.txt"
                    className="hidden"
                    onChange={(e) => handleExtractPaperFile(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Matched student (auto-detected by NIM — override if needed)
                </label>
                <select
                  value={matchedStudentId}
                  onChange={(e) => setMatchedStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (NIM {s.nim})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  Extracted text (editable before submitting)
                </label>
                <textarea
                  rows={5}
                  value={extractedPaperText}
                  onChange={(e) => setExtractedPaperText(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 font-mono text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaperAsg(null)}
                  className="px-4 py-2 rounded-lg text-xs text-gray-600 hover:bg-gray-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
                >
                  Submit on Student&apos;s Behalf
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assignment Insights Modal */}
      {insightsAsg && role === 'dosen' && (() => {
        const asgSubs = submissions.filter((s) => s.assignmentId === insightsAsg.id);
        const submitted = asgSubs.filter((s) => s.status === 'submitted' || s.status === 'graded');
        const late = asgSubs.filter((s) => s.isLate);
        const missing = students.length - submitted.length;
        const rate = students.length ? Math.round((submitted.length / students.length) * 100) : 0;

        return (
          <div className="fixed inset-0 z-50 bg-gray-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-gray-200 rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-mono text-indigo-700">Assignment Insights</p>
                  <h3 className="text-base font-semibold text-gray-900 mt-0.5">{insightsAsg.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInsightsAsg(null)}
                  className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-lg bg-gray-50 border border-gray-200">
                  <p className="text-lg font-mono font-semibold text-gray-900 tabular-nums">{rate}%</p>
                  <p className="text-[11px] text-gray-500">Submitted</p>
                </div>
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200/80">
                  <p className="text-lg font-mono font-semibold text-amber-800 tabular-nums">{late.length}</p>
                  <p className="text-[11px] text-amber-700">Late</p>
                </div>
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200/80">
                  <p className="text-lg font-mono font-semibold text-rose-800 tabular-nums">{Math.max(0, missing)}</p>
                  <p className="text-[11px] text-rose-700">Missing</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Common errors observed
                </p>
                {insightsAsg.commonErrors.length === 0 ? (
                  <p className="text-xs text-gray-500">No recurring errors flagged yet.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {insightsAsg.commonErrors.map((err, i) => (
                      <li key={i} className="text-xs text-gray-700 p-2.5 rounded-lg bg-gray-50 border border-gray-200/80">
                        {err}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setInsightsAsg(null)}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
