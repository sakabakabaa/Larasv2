import React, { useState } from 'react';
import {
  CheckCircle2,
  HelpCircle,
  Languages,
  ListChecks,
  MessageSquare,
  Mic,
  Send,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';

type PracticeMode = 'assistant' | 'practice' | 'conversation' | 'speaking' | 'quiz';

interface GeneratedQuizQuestion {
  prompt: string;
  promptDe: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export const StudentPracticeView: React.FC<{ initialCourseId?: string }> = ({
  initialCourseId,
}) => {
  const {
    authUser,
    courses,
    getCourseAIContext,
    incrementStudentAIUsage,
    pushToast,
  } = useLMS();

  const [courseId, setCourseId] = useState(initialCourseId ?? courses[0]?.id ?? 'crs-data');
  const [mode, setMode] = useState<PracticeMode>('assistant');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<{ id: string; sender: 'student' | 'ai'; text: string }[]>([]);

  // Quiz generator state
  const [quizTitle, setQuizTitle] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<GeneratedQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [quizChecked, setQuizChecked] = useState(false);

  const course = courses.find((c) => c.id === courseId) ?? courses[0];
  const limits = course.studentAILimits;
  const limitReached = limits.usedToday >= limits.dailyMessageLimit;

  const callStudentAI = async (
    apiMode: 'assistant' | 'practice_hint' | 'answer_check' | 'conversation' | 'speaking' | 'generate_quiz',
    promptText: string
  ) => {
    if (!limits.enabled && apiMode === 'assistant') {
      pushToast('Your lecturer has paused the Course AI Assistant for this course.', 'error');
      return;
    }
    if (limitReached && apiMode === 'assistant') {
      pushToast(`Daily message limit (${limits.dailyMessageLimit}) reached for ${course.code}.`, 'error');
      return;
    }
    if (!promptText.trim()) return;

    setBusy(true);
    if (apiMode !== 'generate_quiz') {
      setMessages((prev) => [...prev, { id: `s-${Date.now()}`, sender: 'student', text: promptText }]);
    }

    try {
      const data = await apiRequest<{ output: string }>('/api/ai/student-help', {
        method: 'POST',
        body: {
          mode: apiMode,
          prompt: promptText,
          courseContext: getCourseAIContext(course.id),
          language: authUser?.language ?? 'id',
          hintsOnly: limits.hintsOnly,
        },
      });

      if (apiMode === 'assistant') incrementStudentAIUsage(course.id);

      if (apiMode === 'generate_quiz') {
        const parsed = JSON.parse(data.output) as {
          title: string;
          questions: GeneratedQuizQuestion[];
        };
        setQuizTitle(parsed.title || `${course.code} Practice Quiz`);
        setQuizQuestions(parsed.questions ?? []);
        setQuizAnswers({});
        setQuizChecked(false);
      } else {
        setMessages((prev) => [...prev, { id: `a-${Date.now()}`, sender: 'ai', text: data.output }]);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'AI practice request failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStartSpeechRecognition = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      pushToast('Browser speech recognition unavailable here — type or paste your spoken response below.', 'info');
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      onresult: (ev: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = authUser?.language === 'de' ? 'de-DE' : authUser?.language === 'id' ? 'id-ID' : 'en-US';
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  return (
    <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Guided Study & Self-Practice
          </p>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight mt-1">
            Practice & Course AI
          </h1>
        </div>

        <select
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-800"
        >
          {courses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} · {c.title}
            </option>
          ))}
        </select>
      </header>

      {/* Lecturer Guardrail Status Strip */}
      <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-medium text-gray-900">{course.code} Course AI Rules:</span>
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              limits.enabled ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'
            }`}
          >
            {limits.enabled ? 'Enabled' : 'Paused by lecturer'}
          </span>
          {limits.hintsOnly && (
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 font-medium">
              Hints-Only Study Mode
            </span>
          )}
        </div>
        <span className="font-mono text-gray-600 tabular-nums">
          Daily quota: {limits.usedToday} / {limits.dailyMessageLimit}
        </span>
      </div>

      {/* Mode Selector */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'assistant', label: 'Course AI Assistant', icon: Sparkles },
            { id: 'practice', label: 'Personal Practice (Hints & Check)', icon: HelpCircle },
            { id: 'conversation', label: 'Bilingual Conversation (DE)', icon: Languages },
            { id: 'speaking', label: 'Speaking Practice', icon: Mic },
            { id: 'quiz', label: 'Course Quiz Generator', icon: ListChecks },
          ] as const
        ).map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                mode === m.id
                  ? 'bg-indigo-700 text-white border-indigo-700'
                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {m.label}
            </button>
          );
        })}
      </div>

      {/* QUIZ GENERATOR MODE */}
      {mode === 'quiz' ? (
        <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Topic from ${course.code} (e.g., Missing data imputation & outliers)`}
              className="flex-1 px-3.5 py-2 rounded-lg border border-gray-300 text-sm"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => callStudentAI('generate_quiz', input.trim() || course.title)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {busy ? 'Generating Quiz...' : 'Generate 3-Question Quiz'}
            </button>
          </div>

          {quizQuestions.length > 0 && (
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-gray-900">{quizTitle}</h2>
              {quizQuestions.map((q, qIdx) => (
                <div key={qIdx} className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-2.5">
                  <p className="text-sm font-medium text-gray-900">
                    {qIdx + 1}. {q.prompt}
                  </p>
                  {q.promptDe && (
                    <p className="text-xs italic text-indigo-800 bg-indigo-50/70 px-2.5 py-1 rounded">
                      DE: {q.promptDe}
                    </p>
                  )}
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => {
                      const chosen = quizAnswers[qIdx] === oIdx;
                      const isCorrect = quizChecked && oIdx === q.correctIndex;
                      const isWrong = quizChecked && chosen && oIdx !== q.correctIndex;
                      return (
                        <button
                          key={oIdx}
                          type="button"
                          onClick={() => !quizChecked && setQuizAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                          className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                            isCorrect
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-medium'
                              : isWrong
                              ? 'bg-rose-50 border-rose-400 text-rose-900'
                              : chosen
                              ? 'bg-indigo-50 border-indigo-600 text-indigo-950 font-medium'
                              : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {quizChecked && (
                    <p className="text-xs text-emerald-800 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">
                      {q.explanation}
                    </p>
                  )}
                </div>
              ))}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setQuizChecked(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-700 text-white hover:bg-emerald-800"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Check Quiz Answers
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* INTERACTIVE CHAT / PRACTICE / CONVERSATION / SPEAKING PANEL */
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden flex flex-col">
          <div className="p-5 space-y-3 min-h-[300px] max-h-[50vh] overflow-y-auto">
            {messages.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <MessageSquare className="w-6 h-6 text-gray-400 mx-auto" />
                <p className="text-sm font-medium text-gray-900">
                  {mode === 'assistant'
                    ? `Ask a study question about ${course.code}`
                    : mode === 'practice'
                    ? 'Enter your draft answer to request a Socratic hint or check your reasoning'
                    : mode === 'conversation'
                    ? 'Practice a bilingual conversation in your language + German (Deutsch)'
                    : 'Record or type your spoken academic explanation for fluency & clarity coaching'}
                </p>
              </div>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                    m.sender === 'student'
                      ? 'bg-indigo-50/80 border border-indigo-200/80 ml-10 text-gray-900'
                      : 'bg-gray-50 border border-gray-200 mr-10 text-gray-800'
                  }`}
                >
                  {m.text}
                </div>
              ))
            )}
          </div>

          <div className="p-4 border-t border-gray-100 space-y-2.5">
            {mode === 'speaking' && (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleStartSpeechRecognition}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    listening
                      ? 'bg-rose-600 text-white'
                      : 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  {listening ? 'Listening...' : 'Transcribe Speech (Mic)'}
                </button>
                <span className="text-[11px] text-gray-500">
                  Speech transcript is sent for clarity & phrasing feedback
                </span>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const text = input.trim();
                    if (!text) return;
                    setInput('');
                    callStudentAI(
                      mode === 'practice' ? 'answer_check' : mode,
                      text
                    );
                  }
                }}
                placeholder={
                  mode === 'speaking'
                    ? 'Speak with microphone or type your oral response...'
                    : 'Type your question or practice answer...'
                }
                className="flex-1 min-w-52 px-3.5 py-2.5 rounded-lg border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
              />

              {mode === 'practice' ? (
                <>
                  <button
                    type="button"
                    disabled={busy || !input.trim()}
                    onClick={() => {
                      const t = input.trim();
                      setInput('');
                      callStudentAI('practice_hint', t);
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium border border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap"
                  >
                    Get Hint
                  </button>
                  <button
                    type="button"
                    disabled={busy || !input.trim()}
                    onClick={() => {
                      const t = input.trim();
                      setInput('');
                      callStudentAI('answer_check', t);
                    }}
                    className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    Check Answer
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy || !input.trim()}
                  onClick={() => {
                    const t = input.trim();
                    setInput('');
                    callStudentAI(mode, t);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {busy ? 'Sending...' : 'Send'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
