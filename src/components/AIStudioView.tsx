import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Cpu,
  Play,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';

interface AIProviderConfig {
  id: string;
  name: string;
  kind: 'gemini' | 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
  apiKeyMasked?: string | null;
  isDefault?: boolean;
}

interface AIFeatureRouting {
  lecturerAssistant: { providerId: string; model: string };
  gradingDraft: { providerId: string; model: string };
  rpsAndActivity: { providerId: string; model: string };
  studentAssistant: { providerId: string; model: string };
  practiceAndQuiz: { providerId: string; model: string };
}

const routingFeatures: (keyof AIFeatureRouting)[] = ['lecturerAssistant', 'gradingDraft', 'rpsAndActivity', 'studentAssistant', 'practiceAndQuiz'];
const normalizeRouting = (value: Partial<AIFeatureRouting> | null | undefined): AIFeatureRouting => Object.fromEntries(
  routingFeatures.map((key) => {
    const choice = value?.[key];
    return [key, { providerId: typeof choice?.providerId === 'string' ? choice.providerId : '', model: typeof choice?.model === 'string' ? choice.model : '' }];
  }),
) as unknown as AIFeatureRouting;

interface AISourceRef {
  fileId: string;
  fileName: string;
  section?: string;
}

interface ChatTurn {
  id: string;
  role: 'dosen' | 'ai';
  toolAction?: string;
  text: string;
  modelUsed?: string;
  sources?: AISourceRef[];
}

export const AIStudioView: React.FC = () => {
  const {
    courses,
    recommendations,
    agentTasks,
    updateRecommendationStatus,
    launchAgentTask,
    updateAgentTaskStatus,
    pushToast,
  } = useLMS();

  const [activeTab, setActiveTab] = useState<'assistant' | 'agents' | 'settings'>('assistant');
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id ?? 'crs-data');
  const [toolAction, setToolAction] = useState<'chat' | 'draft_rps' | 'draft_assignment' | 'summarize_results'>('chat');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      id: 'init-1',
      role: 'ai',
      text: 'Lecturer Assistant ready. Choose a course and tool action (Draft RPS, Draft Assignment, Summarize Results, or Chat). Every output is created as a draft requiring your approval before students see anything.',
      modelUsed: 'gemini-4-hydrogen',
    },
  ]);

  // Agent task launcher
  const [agentTitle, setAgentTitle] = useState('');

  // AI Settings state (from /api/ai/settings)
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [routing, setRouting] = useState<AIFeatureRouting | null>(null);
  const [defaultProviderId, setDefaultProviderId] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ totalRequests: number; estimatedTokens: number; byFeature: Record<string, number> } | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [modelCatalog, setModelCatalog] = useState<string[]>([]);

  // Add custom provider form (with server-side host validation)
  const [provName, setProvName] = useState('');
  const [provKind, setProvKind] = useState<'openai-compatible'>('openai-compatible');
  const [provUrl, setProvUrl] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provApiKey, setProvApiKey] = useState('');
  const [provError, setProvError] = useState<string | null>(null);

  const loadSettings = async () => {
    try {
      const data = await apiRequest<{
        providers: AIProviderConfig[];
        routing: Partial<AIFeatureRouting> | null;
        usage: { totalRequests: number; estimatedTokens: number; byFeature: Record<string, number> };
        geminiConfigured: boolean;
        defaultProviderId?: string | null;
      }>('/api/ai/settings');
      setProviders(data.providers);
      const safeRouting = normalizeRouting(data.routing);
      setRouting(safeRouting);
      setDefaultProviderId(data.defaultProviderId ?? null);
      setUsage(data.usage);
      setGeminiConfigured(data.geminiConfigured);
      const selected = data.providers.find((provider) => provider.id === safeRouting.lecturerAssistant.providerId);
      if (selected?.kind === 'openai-compatible') {
        const catalog = await apiRequest<{ models: string[] }>(`/api/ai/providers/${encodeURIComponent(selected.id)}/models`);
        setModelCatalog(catalog.models ?? []);
      } else {
        setModelCatalog([]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadSettings();
  }, [activeTab]);

  const handleSendAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || busy) return;
    const msg = prompt.trim();
    setPrompt('');
    setTurns((prev) => [...prev, { id: `u-${Date.now()}`, role: 'dosen', toolAction, text: msg }]);
    setBusy(true);

    try {
      const data = await apiRequest<{
        output: string;
        modelUsed: string;
        toolAction: string;
        sources?: AISourceRef[];
      }>('/api/ai/lecturer-assistant', {
        method: 'POST',
        body: {
          message: msg,
          toolAction,
          courseId: selectedCourseId,
        },
      });
      setTurns((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'ai',
          toolAction: data.toolAction,
          text: data.output,
          modelUsed: data.modelUsed,
          sources: data.sources,
        },
      ]);
      loadSettings();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'AI request failed.';
      setTurns((prev) => [...prev, { id: `e-${Date.now()}`, role: 'ai', text: `Error: ${errMsg}` }]);
      pushToast(errMsg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchAgent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentTitle.trim()) return;
    launchAgentTask(
      selectedCourseId,
      agentTitle.trim(),
      'Draft package prepared from attached course files and recent student submissions. Ready for lecturer inspection.'
    );
    setAgentTitle('');
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvError(null);
    try {
      const data = await apiRequest<{ provider: AIProviderConfig; providers: AIProviderConfig[] }>('/api/ai/providers', {
        method: 'POST',
        body: {
          name: provName,
          kind: provKind,
          baseUrl: provKind === 'openai-compatible' ? provUrl : undefined,
          model: provModel,
          apiKey: provApiKey,
        },
      });
      setProviders(data.providers);
      setProvApiKey('');
      setProvName('');
      setProvUrl('');
      setProvModel('');
      if (data.provider.id && data.provider.kind === 'openai-compatible') {
        try {
          const catalog = await apiRequest<{ models: string[] }>(`/api/ai/providers/${encodeURIComponent(data.provider.id)}/models`);
          setModelCatalog(catalog.models ?? []);
        } catch { setModelCatalog([]); }
      }
      pushToast('Custom AI provider saved', 'success');
    } catch (err) {
      setProvError(err instanceof Error ? err.message : 'Could not add provider.');
    }
  };

  const handleRoutingChange = async (featureKey: keyof AIFeatureRouting, providerId: string) => {
    if (!routing) return;
    const provider = providers.find((p) => p.id === providerId);
    if (provider?.kind === 'openai-compatible') {
      try {
        const catalog = await apiRequest<{ models: string[] }>(`/api/ai/providers/${encodeURIComponent(provider.id)}/models`);
        setModelCatalog(catalog.models ?? []);
      } catch { setModelCatalog([]); }
    } else {
      setModelCatalog([]);
    }
    const updated: AIFeatureRouting = {
      ...routing,
      [featureKey]: { providerId, model: provider?.model ?? (providerId ? routing[featureKey].model : '') },
    };
    setRouting(updated);
    try {
      await apiRequest('/api/ai/routing', { method: 'PATCH', body: { routing: updated } });
      pushToast('Feature model routing updated', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update routing.', 'error');
    }
  };

  const handleFeatureModelChange = (featureKey: keyof AIFeatureRouting, model: string) => {
    if (!routing) return;
    const updated: AIFeatureRouting = { ...routing, [featureKey]: { ...routing[featureKey], model } };
    setRouting(updated);
  };

  const saveFeatureModel = async () => {
    if (!routing) return;
    try {
      await apiRequest('/api/ai/routing', { method: 'PATCH', body: { routing } });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update the model.', 'error');
    }
  };

  const handleDefaultProviderChange = async (providerId: string) => {
    const value = providerId || null;
    setDefaultProviderId(value);
    try {
      await apiRequest('/api/ai/routing', { method: 'PATCH', body: { defaultProviderId: value } });
      pushToast('Default AI provider updated', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not update the default provider.', 'error');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Human-in-the-Loop Teaching Co-Pilot
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">AI Studio</h1>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 text-xs">
          {(
            [
              { id: 'assistant', label: 'Lecturer Assistant', icon: Sparkles },
              { id: 'agents', label: 'Agents & Recommendations', icon: Bot },
              { id: 'settings', label: 'AI Settings', icon: Settings2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                  activeTab === tab.id ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* TAB 1: LECTURER ASSISTANT */}
      {activeTab === 'assistant' && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-surface-2)]/70">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedCourseId}
                onChange={(e) => setSelectedCourseId(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    Context: {c.code} · {c.title}
                  </option>
                ))}
              </select>

              {(
                [
                  { id: 'chat', label: 'General Chat' },
                  { id: 'draft_rps', label: 'Tool: Draft RPS' },
                  { id: 'draft_assignment', label: 'Tool: Draft Tugas' },
                  { id: 'summarize_results', label: 'Tool: Summarize Class' },
                ] as const
              ).map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => setToolAction(tool.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    toolAction === tool.id
                      ? 'bg-[var(--brand-action)] text-white'
                      : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  {tool.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[var(--text-ink-3)]">All tool calls logged in Audit Logs</span>
          </div>

          <div className="p-5 space-y-4 max-h-[55vh] overflow-y-auto">
            {turns.map((t) => (
              <div
                key={t.id}
                className={`p-4 rounded-xl text-sm ${
                  t.role === 'dosen'
                    ? 'bg-[var(--brand-tint-soft)] border border-[var(--brand-action)]/25/80 ml-8'
                    : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] mr-8'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)] mb-1.5">
                  <span className="font-semibold text-[var(--text-ink-2)]">
                    {t.role === 'dosen' ? 'You (Dosen)' : 'LARAS Assistant (Draft)'}
                  </span>
                  <span className="font-mono">
                    {t.toolAction ? `${t.toolAction} · ` : ''}
                    {t.modelUsed ?? ''}
                  </span>
                </div>
                <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed text-xs sm:text-sm">
                  {t.text}
                </p>
                {t.sources && t.sources.length > 0 && (
                  <p className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                    Sources: {t.sources.map((s) => s.fileName).join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSendAssistant} className="p-4 border-t border-[var(--border-subtle)] flex gap-2">
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={`Ask the Lecturer Assistant (${toolAction.replace('_', ' ')})...`}
              className="flex-1 px-3.5 py-2.5 rounded-lg border border-[var(--border-strong)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
            <button
              type="submit"
              disabled={busy || !prompt.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-sm font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              {busy ? 'Drafting...' : 'Send'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 2: LONG-RUNNING AGENT TASKS & RECOMMENDATIONS */}
      {activeTab === 'agents' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">Long-Running Agent Tasks</h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                Start multi-step background drafting tasks; review and approve or discard once complete.
              </p>
            </div>

            <form onSubmit={handleLaunchAgent} className="flex gap-2">
              <input
                value={agentTitle}
                onChange={(e) => setAgentTitle(e.target.value)}
                placeholder="e.g., Draft bilingual practice set from Week 4 slides"
                className="flex-1 px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Start Task
              </button>
            </form>

            <div className="space-y-3">
              {agentTasks.map((task) => (
                <div key={task.id} className="p-4 rounded-xl border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[var(--text-ink)]">{task.title}</p>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                        task.status === 'approved'
                          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                          : task.status === 'discarded'
                          ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]'
                          : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      }`}
                    >
                      {task.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-ink-2)]">{task.summary}</p>
                  {task.status === 'awaiting_approval' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => updateAgentTaskStatus(task.id, 'approved')}
                        className="px-3 py-1 rounded-md text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                      >
                        Approve Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAgentTaskStatus(task.id, 'discarded')}
                        className="px-3 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        Discard
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-ink)]">AI Teaching Recommendations</h2>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                Flagged students who may need support and topics that may need revision.
              </p>
            </div>
            <div className="space-y-3">
              {recommendations.map((rec) => (
                <div key={rec.id} className="p-4 rounded-xl border border-[var(--border-subtle)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[11px] font-medium">
                      {rec.kind.replace('_', ' ')}
                    </span>
                    <span className="text-xs text-[var(--text-ink-3)] capitalize">{rec.status}</span>
                  </div>
                  <p className="text-sm font-medium text-[var(--text-ink)]">{rec.title}</p>
                  <p className="text-xs text-[var(--text-ink-2)]">{rec.detail}</p>
                  {rec.status === 'pending' && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => updateRecommendationStatus(rec.id, 'approved')}
                        className="px-3 py-1 rounded-md text-xs font-medium bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)]"
                      >
                        Approve & Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => updateRecommendationStatus(rec.id, 'dismissed')}
                        className="px-3 py-1 rounded-md text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: AI SETTINGS (Custom Providers, Per-Feature Routing, Usage — NO Gemini key input!) */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          {/* Usage & Server Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
              <p className="text-xs text-[var(--text-ink-3)]">Default Managed Engine</p>
              <p className="text-sm font-semibold text-[var(--text-ink)] mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)]" />
                {geminiConfigured ? 'Server-Managed Gemini Active' : 'Server Environment Key Missing'}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                Credentials are managed strictly on the server via environment secrets.
              </p>
            </div>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
              <p className="text-xs text-[var(--text-ink-3)]">AI Requests (Today)</p>
              <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
                {usage?.totalRequests ?? 0}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Today across all features</p>
            </div>
            <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
              <p className="text-xs text-[var(--text-ink-3)]">Estimated Tokens (Today)</p>
              <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
                {(usage?.estimatedTokens ?? 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Estimated from saved requests</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Per-Feature Model Routing */}
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-[var(--brand-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">Per-Feature Model Routing</h2>
              </div>
              <label className="grid grid-cols-[1fr_auto] items-center gap-3 text-xs">
                <span className="font-medium text-[var(--text-ink-2)]">Lecturer default provider</span>
                <select
                  value={defaultProviderId ?? ''}
                  onChange={(e) => void handleDefaultProviderChange(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                >
                  <option value="">Deployment default</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>{provider.name} ({provider.model})</option>
                  ))}
                </select>
              </label>
              {routing && (
                <div className="space-y-3">
                  {(
                    [
                      ['lecturerAssistant', 'Lecturer Assistant & Tools'],
                      ['gradingDraft', 'Grading Draft Evaluation'],
                      ['rpsAndActivity', 'RPS & File Suggestions'],
                      ['studentAssistant', 'Student Course AI Assistant'],
                      ['practiceAndQuiz', 'Student Practice & Quiz Generator'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key} className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] items-center gap-2 text-xs">
                      <span className="font-medium text-[var(--text-ink-2)]">{label}</span>
                      <select
                        value={routing[key].providerId}
                        onChange={(e) => handleRoutingChange(key, e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                      >
                        <option value="">Follow lecturer default</option>
                {providers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.model})
                          </option>
                        ))}
                      </select>
                      <input
                        role="combobox"
                        aria-label={`${label} model ID`}
                        aria-autocomplete="list"
                        list="ai-model-catalog"
                        value={routing[key].model}
                        onChange={(e) => void handleFeatureModelChange(key, e.target.value)}
                        onBlur={() => void saveFeatureModel()}
                        className="w-full sm:w-36 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                        placeholder="Model ID"
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Register Custom Provider Endpoint (Protected against private/internal hosts) */}
            <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" />
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  Add OpenAI-Compatible Provider
                </h2>
              </div>
              <p className="text-xs text-[var(--text-ink-3)]">
                Custom endpoints must use public HTTPS hosts. Private networks, localhost, and cloud metadata addresses are automatically rejected.
              </p>

              <form onSubmit={handleAddProvider} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Provider name</label>
                    <input
                      required
                      value={provName}
                      onChange={(e) => setProvName(e.target.value)}
                      placeholder="University OpenAI Proxy"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Provider type</label>
                    <select
                      value={provKind}
                      onChange={(e) => setProvKind(e.target.value as 'openai-compatible')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                    >
                      <option value="openai-compatible">OpenAI-Compatible HTTPS</option>
                    </select>
                  </div>
                </div>

                  {provKind === 'openai-compatible' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Base HTTPS URL</label>
                    <input
                      required
                      value={provUrl}
                      onChange={(e) => setProvUrl(e.target.value)}
                      placeholder="https://api.example.edu/v1"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] font-mono text-xs"
                    />
                  </div>
                )}

                {provKind === 'openai-compatible' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">API key</label>
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      value={provApiKey}
                      onChange={(e) => setProvApiKey(e.target.value)}
                      placeholder="Stored encrypted on the server"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-xs"
                    />
                  </div>
                )}

                <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Model</label>
                  <input
                    role="combobox"
                    aria-label="Search or enter a model ID"
                    aria-autocomplete="list"
                    list="ai-model-catalog"
                    required
                    value={provModel}
                    onChange={(e) => setProvModel(e.target.value)}
                    placeholder="Search models or enter an ID"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] font-mono text-xs"
                  />
                  <datalist id="ai-model-catalog">
                    {modelCatalog.map((model) => <option key={model} value={model} />)}
                  </datalist>
                  {providers.find((provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked)?.apiKeyMasked && (
                    <p className="mt-1 text-[11px] text-[var(--text-ink-3)]" aria-label="Saved API key masked hint">
                      Saved key: {providers.find((provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked)?.apiKeyMasked}
                    </p>
                  )}
                </div>

                {provError && (
                  <div className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{provError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  Validate & Add Provider
                </button>
              </form>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
