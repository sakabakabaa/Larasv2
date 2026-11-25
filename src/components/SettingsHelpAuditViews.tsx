import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Download,
  HelpCircle,
  KeyRound,
  MailCheck,
  RefreshCw,
  Send,
  Shield,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { LanguageCode } from '../types/lms';
import { apiRequest } from '../utils/apiClient';
import { downloadTextFile } from '../utils/formatters';

// ==========================================
// 1. USER SETTINGS VIEW
// ==========================================
export const UserSettingsView: React.FC = () => {
  const { authUser, sessionExpiresAt, updateUserSettings, changePassword, pushToast } = useLMS();
  const [name, setName] = useState(authUser?.name ?? '');
  const [language, setLanguage] = useState<LanguageCode>(authUser?.language ?? 'en');
  const [recoveryEmail, setRecoveryEmail] = useState(authUser?.recoveryEmail ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  if (!authUser) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserSettings({ name, language, recoveryEmail });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      pushToast('New password must be at least 8 characters.', 'error');
      return;
    }
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not change password.', 'error');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
          Account & Preferences
        </p>
        <h1 className="text-2xl font-semibold text-gray-900 tracking-tight mt-1">Settings</h1>
      </header>

      {/* Profile & Language */}
      <form onSubmit={handleSaveProfile} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Profile & Instruction Language</h2>
            <p className="text-xs text-gray-500">
              {authUser.email} {authUser.nim ? `· NIM ${authUser.nim}` : ''} · Role:{' '}
              {authUser.role === 'dosen' ? 'Dosen (Lecturer)' : 'Mahasiswa (Student)'}
            </p>
          </div>
          {authUser.emailVerified ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Email Verified
            </span>
          ) : (
            <button
              type="button"
              onClick={() => updateUserSettings({ verifyEmail: true })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
            >
              <MailCheck className="w-3.5 h-3.5" />
              Verify Email Now
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Display name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Preferred instruction language
            </label>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white"
            >
              <option value="id">Bahasa Indonesia (ID)</option>
              <option value="en">English (EN)</option>
              <option value="de">Deutsch (DE)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">
            Recovery email (optional — for 30-minute self-service reset links)
          </label>
          <input
            type="email"
            value={recoveryEmail}
            onChange={(e) => setRecoveryEmail(e.target.value)}
            placeholder="you@personal-email.com"
            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* Change Password */}
      <form onSubmit={handlePasswordSubmit} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-indigo-700" />
          <h2 className="text-sm font-semibold text-gray-900">Change Password</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Current password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              New password (min 8 chars)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-xs font-medium bg-gray-900 text-white hover:bg-gray-800"
          >
            Update Password
          </button>
        </div>
      </form>

      {/* Session Info */}
      <section className="bg-white border border-gray-200 rounded-xl p-5 text-xs text-gray-600 space-y-1">
        <p className="font-semibold text-gray-900">Active Session</p>
        <p>
          Long-lived 1-year session renews silently on activity and syncs sign-in/sign-out across browser tabs.
        </p>
        {sessionExpiresAt && (
          <p className="font-mono text-gray-500">
            Current expiry: {new Date(sessionExpiresAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
          </p>
        )}
      </section>
    </div>
  );
};

// ==========================================
// 2. HELP & PROBLEM REPORT VIEW
// ==========================================
export const HelpReportView: React.FC = () => {
  const { setTourOpen, pushToast } = useLMS();
  const [category, setCategory] = useState('Live Class');
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const handleReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;
    setBusy(true);
    try {
      await apiRequest('/api/support/report', {
        method: 'POST',
        body: { category, summary, details },
      });
      setSummary('');
      setDetails('');
      pushToast('Problem report submitted to course support', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not submit report.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Support & Guidance
          </p>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight mt-1">
            Help & Problem Report
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setTourOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
        >
          <Compass className="w-3.5 h-3.5 text-indigo-700" />
          Replay Welcome Tour
        </button>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-gray-900 flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-indigo-700" />
            Lost connection during a Live Class?
          </p>
          <p className="text-gray-600 leading-relaxed">
            Every answer autosaves locally and recovers automatically when you reopen the tab or reconnect.
          </p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-4 space-y-1.5">
          <p className="font-semibold text-gray-900 flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-indigo-700" />
            Need a password reset?
          </p>
          <p className="text-gray-600 leading-relaxed">
            Use &ldquo;Forgot password&rdquo; on the sign-in screen for a 30-minute link, or ask your lecturer for a one-time NIM reset link.
          </p>
        </div>
      </div>

      <form onSubmit={handleReport} className="bg-white border border-gray-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-gray-900">Report a Problem</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Area</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm bg-white"
            >
              <option value="Live Class">Live Class</option>
              <option value="Assignments (Tugas)">Assignments (Tugas)</option>
              <option value="Grades & Feedback">Grades & Feedback</option>
              <option value="Account & Access">Account & Access</option>
              <option value="AI Assistant">AI Assistant</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-gray-700 mb-1">Short summary</label>
            <input
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Briefly describe what went wrong"
              className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Details</label>
          <textarea
            rows={4}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Include course code, activity name, or steps to reproduce..."
            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-indigo-700 text-white hover:bg-indigo-800 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {busy ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ==========================================
// 3. LECTURER AUDIT LOGS VIEW
// ==========================================
interface AuditEntry {
  id: string;
  timestamp: string;
  category: 'auth' | 'roster' | 'grades' | 'ai' | 'support';
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  details: string;
}

export const AuditLogsView: React.FC = () => {
  const { pushToast } = useLMS();
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [catFilter, setCatFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<{ logs: AuditEntry[] }>('/api/audit');
      setLogs(data.logs);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not load audit logs.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const visibleLogs = logs.filter((l) => catFilter === 'all' || l.category === catFilter);

  const handleExport = () => {
    downloadTextFile('alder_audit_logs.json', JSON.stringify(visibleLogs, null, 2), 'application/json');
    pushToast('Exported audit logs JSON', 'success');
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-gray-500">
            Accountability & Compliance
          </p>
          <h1 className="text-2xl font-semibold text-gray-900 tracking-tight mt-1 flex items-center gap-2">
            <Shield className="w-6 h-6 text-indigo-700" />
            Audit Logs
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-medium text-gray-700"
          >
            <option value="all">All categories</option>
            <option value="auth">Accounts & Auth</option>
            <option value="roster">Roster & Resets</option>
            <option value="grades">Grades & Overrides</option>
            <option value="ai">AI Tools & Settings</option>
            <option value="support">Support & Reports</option>
          </select>
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 bg-white text-xs text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-medium hover:bg-indigo-800"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>
      </header>

      <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
        {loading ? (
          <p className="p-8 text-center text-xs text-gray-500">Loading audit events...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4 font-medium">Time</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium">Actor</th>
                  <th className="py-3 px-4 font-medium">Action & Target</th>
                  <th className="py-3 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {visibleLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50/70">
                    <td className="py-3 px-4 font-mono text-[11px] text-gray-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded bg-gray-100 text-gray-700 font-mono text-[10px] uppercase">
                        {log.category}
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-medium text-gray-900">
                      {log.actorName}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-gray-900">{log.action}</p>
                      <p className="text-gray-500">{log.target}</p>
                    </td>
                    <td className="py-3 px-4 text-gray-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
