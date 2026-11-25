import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  History,
  Link2,
  MessageSquareText,
  Mic,
  Square,
  Upload,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  downloadTextFile,
  formatDueLabel,
  getEffectiveScore,
  getStatusPillClasses,
  getStudentAssignmentStatus,
} from '../utils/formatters';

interface AssignmentDetailViewProps {
  courseId: string;
  assignmentId: string;
  viaToken?: boolean;
}

export const AssignmentDetailView: React.FC<AssignmentDetailViewProps> = ({
  courseId,
  assignmentId,
  viaToken,
}) => {
  const {
    role,
    authUser,
    assignments,
    getCourseById,
    getStudentSubmission,
    submitAssignment,
    markFeedbackRead,
    navigate,
  } = useLMS();

  const course = getCourseById(courseId);
  const assignment = assignments.find((a) => a.id === assignmentId);
  const submission = assignment ? getStudentSubmission(assignment.id) : undefined;

  const [mode, setMode] = useState<'typed' | 'file' | 'audio'>('typed');
  const [textResponse, setTextResponse] = useState(submission?.textResponse ?? '');
  const [attachmentName, setAttachmentName] = useState(submission?.attachmentName ?? '');
  const [recording, setRecording] = useState(false);
  const [audioSec, setAudioSec] = useState(submission?.audioDurationSec ?? 0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  if (!course || !assignment) {
    return (
      <div className="max-w-4xl mx-auto px-6 py-12 text-center">
        <p className="text-sm text-gray-600">Assignment not found.</p>
        <button
          type="button"
          onClick={() => navigate({ view: authUser ? 'home' : 'login' })}
          className="mt-4 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white"
        >
          Go back
        </button>
      </div>
    );
  }

  const status = getStudentAssignmentStatus(assignment, submission);
  const effScore = getEffectiveScore(submission);
  const isReleased = Boolean(submission?.status === 'graded' && submission.released && effScore !== undefined);
  const revisionsUsed = submission?.revisions.length ?? 0;
  const attemptsLeft = Math.max(0, assignment.allowedAttempts - revisionsUsed);

  const toggleRecording = () => {
    if (recording) {
      setRecording(false);
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (audioSec === 0) setAudioSec(12);
    } else {
      setAudioSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setAudioSec((s) => s + 1);
      }, 1000);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'typed' && !textResponse.trim()) return;
    if (mode === 'file' && !attachmentName) return;
    if (mode === 'audio' && audioSec === 0) return;

    submitAssignment(assignment.id, {
      mode,
      textResponse:
        mode === 'typed'
          ? textResponse.trim()
          : mode === 'audio'
          ? `Audio oral response (${audioSec}s recorded)`
          : textResponse.trim() || `Uploaded file: ${attachmentName}`,
      attachmentName: mode === 'file' ? attachmentName : mode === 'audio' ? `oral_recording_${audioSec}s.webm` : undefined,
      audioDurationSec: mode === 'audio' ? audioSec : undefined,
    });
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-6 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() =>
            navigate(
              authUser
                ? { view: 'course', courseId: course.id, tab: 'assignments' }
                : { view: 'login' }
            )
          }
          className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 hover:text-gray-900"
        >
          <ArrowLeft className="w-4 h-4" />
          {authUser ? `Back to ${course.code} Assignments` : 'Sign in to Alder'}
        </button>

        {viaToken && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-indigo-50 text-indigo-800 border border-indigo-200/80">
            <Link2 className="w-3.5 h-3.5" />
            Opened via direct assignment token
          </span>
        )}
      </div>

      {/* Header Card */}
      <header className="bg-white border border-gray-200 rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-gray-500 uppercase">
              {course.code} · {assignment.category}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${getStatusPillClasses(
                status.tone
              )}`}
            >
              {status.label}
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold text-gray-900 tracking-tight">
            {assignment.title}
          </h1>
          <p className="text-xs text-gray-500 tabular-nums flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Due {formatDueLabel(assignment.dueDate, assignment.dueTime)}
            </span>
            <span>{assignment.points} points</span>
            <span>
              Revisions: {revisionsUsed} / {assignment.allowedAttempts}
            </span>
          </p>
        </div>

        {role === 'dosen' && authUser && (
          <button
            type="button"
            onClick={() =>
              navigate({ view: 'grading', courseId: course.id, assignmentId: assignment.id })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 whitespace-nowrap shrink-0"
          >
            <ClipboardCheck className="w-4 h-4" />
            Open Grading Queue
          </button>
        )}
      </header>

      {/* Main Split Grid: Brief & Rubric | Hand-In & Feedback */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Brief, Instructions, Rubric */}
        <div className="lg:col-span-7 space-y-5">
          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-gray-900">Brief & Instructions</h2>
            <p className="text-sm text-gray-700 leading-relaxed">{assignment.brief}</p>
            <ol className="list-decimal list-inside space-y-1.5 text-sm text-gray-700">
              {assignment.instructions.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>

            {assignment.attachments.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Reference Files
                </p>
                {assignment.attachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => downloadTextFile(att.name, att.content)}
                    className="w-full px-3.5 py-2 rounded-lg border border-gray-200 hover:bg-gray-50 flex items-center justify-between text-xs"
                  >
                    <span className="inline-flex items-center gap-2 font-medium text-gray-900">
                      <FileText className="w-4 h-4 text-gray-400" />
                      {att.name}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-indigo-700">
                      {att.size} <Download className="w-3.5 h-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-900">Grading Rubric</h2>
              <span className="text-xs font-mono text-gray-500 tabular-nums">
                {assignment.points} pts total
              </span>
            </div>
            <div className="space-y-3">
              {assignment.rubric.map((crit) => {
                const earned = isReleased ? submission?.rubricScores?.[crit.id] : undefined;
                return (
                  <div key={crit.id} className="p-3.5 rounded-lg bg-gray-50 border border-gray-200/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-gray-900">{crit.title}</p>
                      <span className="text-xs font-mono font-medium text-gray-700 tabular-nums">
                        {earned !== undefined ? `${earned} / ${crit.maxPoints} pts` : `${crit.maxPoints} pts`}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {crit.levels.map((lvl) => (
                        <div key={lvl.label} className="p-2 rounded bg-white border border-gray-200/70 text-[11px]">
                          <p className="font-semibold text-gray-800">
                            {lvl.label} ({lvl.points})
                          </p>
                          <p className="text-gray-500 mt-0.5">{lvl.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: Student Hand-In / Released Grade & Feedback */}
        <div className="lg:col-span-5 space-y-5">
          {/* Released Grade & Feedback Card */}
          {isReleased && submission && effScore !== undefined && (
            <section className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wider text-emerald-700">
                    Released Grade
                  </p>
                  <p className="text-2xl font-mono font-semibold text-gray-900 tabular-nums mt-0.5">
                    {effScore} / {assignment.points}{' '}
                    <span className="text-sm text-emerald-700">
                      ({Math.round((effScore / assignment.points) * 100)}%)
                    </span>
                  </p>
                </div>
                <CheckCircle2 className="w-7 h-7 text-emerald-600" />
              </div>

              {submission.feedback && (
                <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200/70 space-y-1">
                  <p className="text-xs font-semibold text-emerald-900">Lecturer Feedback</p>
                  <p className="text-xs text-gray-800 leading-relaxed">{submission.feedback}</p>
                </div>
              )}

              {/* Inline Text Annotations */}
              {submission.annotations.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-gray-800 flex items-center gap-1.5">
                    <MessageSquareText className="w-3.5 h-3.5 text-indigo-700" />
                    Inline Annotations ({submission.annotations.length})
                  </p>
                  {submission.annotations.map((ann) => (
                    <div key={ann.id} className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-xs space-y-1">
                      <p className="font-mono text-[11px] text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded inline-block">
                        &ldquo;{ann.quote}&rdquo;
                      </p>
                      <p className="text-gray-700">{ann.comment}</p>
                      <p className="text-[11px] text-gray-400">
                        {ann.author} · {ann.createdAt}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Feedback Uptake Tracking */}
              {role === 'mahasiswa' && (
                <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                  <span className="text-xs text-gray-500">
                    {submission.feedbackActedOn
                      ? 'Marked read & acted on'
                      : submission.feedbackReadAt
                      ? `Read (${submission.feedbackReadAt})`
                      : 'Confirm you reviewed this feedback'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!submission.feedbackReadAt && (
                      <button
                        type="button"
                        onClick={() => markFeedbackRead(submission.id, false)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium border border-gray-200 text-gray-700 hover:bg-gray-50"
                      >
                        Mark Read
                      </button>
                    )}
                    {!submission.feedbackActedOn && (
                      <button
                        type="button"
                        onClick={() => markFeedbackRead(submission.id, true)}
                        className="px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800"
                      >
                        Apply & Act On
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Unreleased Grade Notice (Never reveals unpublished score!) */}
          {role === 'mahasiswa' && submission?.status === 'graded' && !submission.released && (
            <div className="p-4 rounded-xl bg-indigo-50/70 border border-indigo-200/80 text-xs text-indigo-900">
              Your work has been received and is currently being reviewed. Your grade and feedback will appear here once released by your lecturer.
            </div>
          )}

          {/* Student Hand-In Box */}
          {!authUser ? (
            <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-3 text-center">
              <p className="text-sm font-medium text-gray-900">Sign in to hand in this assignment</p>
              <button
                type="button"
                onClick={() => navigate({ view: 'login' })}
                className="w-full py-2.5 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800"
              >
                Sign In with Email or NIM
              </button>
            </div>
          ) : role === 'mahasiswa' ? (
            <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-gray-900">
                  {revisionsUsed > 0 ? 'Hand In New Revision' : 'Hand In Your Work'}
                </h2>
                <span className="text-xs font-mono text-gray-500 tabular-nums">
                  {attemptsLeft} left
                </span>
              </div>

              {/* Submission Mode Switcher: Typed | File | Audio */}
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-gray-100">
                {(
                  [
                    { id: 'typed', label: 'Type' },
                    { id: 'file', label: 'Upload File' },
                    { id: 'audio', label: 'Record Audio' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                      mode === m.id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="space-y-3.5">
                {mode === 'typed' && (
                  <textarea
                    rows={6}
                    value={textResponse}
                    onChange={(e) => setTextResponse(e.target.value)}
                    placeholder="Write your response clearly..."
                    className="w-full px-3 py-2.5 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                )}

                {mode === 'file' && (
                  <div className="space-y-2.5">
                    <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100 cursor-pointer text-xs text-gray-600">
                      <Upload className="w-5 h-5 text-indigo-700" />
                      <span>{attachmentName || 'Choose PDF, DOCX, CSV, or ZIP file'}</span>
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) setAttachmentName(f.name);
                        }}
                      />
                    </label>
                    <textarea
                      rows={2}
                      value={textResponse}
                      onChange={(e) => setTextResponse(e.target.value)}
                      placeholder="Optional note for your lecturer..."
                      className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs"
                    />
                  </div>
                )}

                {mode === 'audio' && (
                  <div className="p-5 rounded-xl bg-gray-50 border border-gray-200 text-center space-y-3">
                    <p className="text-2xl font-mono font-semibold text-gray-900 tabular-nums">
                      00:{String(audioSec).padStart(2, '0')}
                    </p>
                    <button
                      type="button"
                      onClick={toggleRecording}
                      className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors ${
                        recording
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-indigo-700 text-white hover:bg-indigo-800'
                      }`}
                    >
                      {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      {recording ? 'Stop Recording' : audioSec > 0 ? 'Re-Record Audio' : 'Start Recording'}
                    </button>
                    <p className="text-[11px] text-gray-500">
                      Record an oral explanation or language speaking submission.
                    </p>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={attemptsLeft === 0}
                  className="w-full py-2.5 rounded-lg text-sm font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-40 transition-colors"
                >
                  {attemptsLeft === 0
                    ? 'Maximum attempts reached'
                    : revisionsUsed > 0
                    ? `Hand In Revision #${revisionsUsed + 1}`
                    : 'Hand In'}
                </button>
              </form>

              {/* Revision History */}
              {submission && submission.revisions.length > 0 && (
                <div className="pt-3 border-t border-gray-100 space-y-2">
                  <p className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-gray-400" />
                    Revision History ({submission.revisions.length})
                  </p>
                  <div className="space-y-1.5">
                    {submission.revisions.map((rev) => (
                      <div
                        key={rev.version}
                        className="p-2.5 rounded-lg bg-gray-50 border border-gray-200/80 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">
                            v{rev.version} · {rev.mode.replace('_', ' ')}
                          </p>
                          {rev.attachmentName && (
                            <p className="text-[11px] text-gray-500 truncate">{rev.attachmentName}</p>
                          )}
                        </div>
                        <span className="text-[11px] text-gray-400 shrink-0">{rev.submittedAt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
};
