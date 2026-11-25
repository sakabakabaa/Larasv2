import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, KeyRound, Mail, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';

export const AccountGuards: React.FC = () => {
  const { authUser, changePassword, updateUserSettings, tourOpen, setTourOpen } = useLMS();

  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [recoveryInput, setRecoveryInput] = useState('');
  const [tourStep, setTourStep] = useState(0);

  if (!authUser) return null;

  // 1. FORCED PASSWORD CHANGE ON FIRST LOGIN
  if (authUser.mustChangePassword) {
    const handleForcedChange = async (e: React.FormEvent) => {
      e.preventDefault();
      setPwError('');
      if (newPw.length < 8) {
        setPwError('Choose at least 8 characters.');
        return;
      }
      if (newPw !== confirmPw) {
        setPwError('Passwords do not match.');
        return;
      }
      setSavingPw(true);
      try {
        await changePassword('', newPw);
        setNewPw('');
        setConfirmPw('');
      } catch (err) {
        setPwError(err instanceof Error ? err.message : 'Unable to update password.');
      } finally {
        setSavingPw(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/45 backdrop-blur-[2px]"
        role="dialog"
        aria-modal="true"
        aria-label="Required password change"
      >
        <form
          onSubmit={handleForcedChange}
          className="w-full max-w-md bg-white border border-gray-200 rounded-xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center gap-2.5 text-indigo-700">
            <KeyRound className="w-5 h-5" />
            <h2 className="text-base font-bold text-gray-900">Set Your Personal Password</h2>
          </div>
          <p className="text-sm text-gray-600">
            Because your account was activated from the course roster (or reset by your lecturer),
            please choose a new password before continuing.
          </p>
          {pwError && <p className="text-xs text-rose-700 font-medium">{pwError}</p>}
          <div className="space-y-3">
            <input
              type="password"
              required
              minLength={8}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
            <input
              type="password"
              required
              minLength={8}
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
              placeholder="Confirm new password"
              className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="w-full py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-medium rounded-lg"
          >
            {savingPw ? 'Saving…' : 'Save New Password'}
          </button>
        </form>
      </div>
    );
  }

  // 2. SKIPPABLE RECOVERY EMAIL PROMPT (Students)
  if (
    authUser.role === 'mahasiswa' &&
    !authUser.recoveryEmail &&
    !authUser.recoveryPromptDismissed
  ) {
    const handleSaveRecovery = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!recoveryInput.trim()) return;
      await updateUserSettings({ recoveryEmail: recoveryInput.trim() });
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/35 backdrop-blur-[1px]"
        role="dialog"
        aria-modal="true"
        aria-label="Add recovery email"
      >
        <form
          onSubmit={handleSaveRecovery}
          className="w-full max-w-md bg-white border border-gray-200 rounded-xl p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-indigo-700">
              <Mail className="w-5 h-5" />
              <h2 className="text-base font-bold text-gray-900">Add a Recovery Email?</h2>
            </div>
            <button
              type="button"
              onClick={() => updateUserSettings({ recoveryPromptDismissed: true })}
              aria-label="Skip for now"
              className="text-gray-400 hover:text-gray-700 p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm text-gray-600">
            Adding a personal email lets you reset your password in 30 seconds without waiting for
            a lecturer reset link. You can skip this and add it later in Settings.
          </p>
          <input
            type="email"
            value={recoveryInput}
            onChange={(e) => setRecoveryInput(e.target.value)}
            placeholder="name@example.com"
            className="w-full px-3.5 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-600"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => updateUserSettings({ recoveryPromptDismissed: true })}
              className="px-4 py-2 text-xs font-medium text-gray-600 hover:text-gray-900"
            >
              Skip for now
            </button>
            <button
              type="submit"
              disabled={!recoveryInput.trim()}
              className="px-4 py-2 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 disabled:bg-gray-300 rounded-lg"
            >
              Save Recovery Email
            </button>
          </div>
        </form>
      </div>
    );
  }

  // 3. FIRST-VISIT WELCOME TOUR
  if (!tourOpen) return null;

  const steps =
    authUser.role === 'dosen'
      ? [
          {
            title: 'Your Lecturer Home',
            body: 'See today’s live classes with the next session highlighted, work waiting to be graded, AI drafts waiting for your approval, and course health at a glance.',
          },
          {
            title: 'Visual Activity Builder & Live Class',
            body: 'Build 15-element interactive sessions directly on the student canvas, toggle German instruction lines per element, and run pre-publish checks before opening the join window.',
          },
          {
            title: 'Human-Approved AI & Audit Trail',
            body: 'Draft RPS outlines, assignments, and grading evaluations with AI—every output stays a draft until you review, edit, and approve it. Roster, grade, and AI actions are logged automatically.',
          },
        ]
      : [
          {
            title: 'Welcome to Your Study Home',
            body: 'Check in to live classes during the join window, track upcoming Tugas deadlines, and read newly released feedback right from your dashboard.',
          },
          {
            title: 'Bilingual Live Classes with Autosave',
            body: 'Work through live activities in any order. Instructions appear in your preferred language alongside German, and answers autosave continuously even if campus Wi-Fi drops.',
          },
          {
            title: 'Personal Practice & Speaking Drills',
            body: 'Open Practice & AI to chat with your course study helper, try bilingual conversation and speaking transcription drills, and generate practice quizzes from course materials.',
          },
        ];

  const finishTour = async () => {
    setTourOpen(false);
    setTourStep(0);
    await updateUserSettings({ welcomeTourSeen: true });
  };

  const current = steps[tourStep] ?? steps[0];

  return (
    <div
      className="fixed bottom-5 right-5 z-40 w-[380px] max-w-[calc(100vw-2rem)] bg-white border border-gray-200 rounded-xl shadow-xl p-5 space-y-4"
      role="dialog"
      aria-label="Welcome tour"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-mono-tabular font-medium text-indigo-700">
            Welcome Tour · {tourStep + 1} / {steps.length}
          </p>
          <h3 className="text-base font-bold text-gray-900 mt-0.5">{current.title}</h3>
        </div>
        <button
          onClick={finishTour}
          aria-label="Skip welcome tour"
          className="text-gray-400 hover:text-gray-700 p-1 rounded"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p className="text-sm text-gray-600 leading-relaxed">{current.body}</p>

      <div className="flex items-center justify-between pt-2 border-t border-gray-100">
        <button
          onClick={finishTour}
          className="text-xs font-medium text-gray-500 hover:text-gray-800"
        >
          Skip tour
        </button>
        {tourStep < steps.length - 1 ? (
          <button
            onClick={() => setTourStep((s) => s + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-indigo-700 hover:bg-indigo-800 rounded-lg"
          >
            <span>Next</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            onClick={finishTour}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Get Started</span>
          </button>
        )}
      </div>
    </div>
  );
};
