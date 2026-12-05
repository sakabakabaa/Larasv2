import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Cpu,
  Layers,
  Pencil,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import {
  ApiError,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
  type AIFeatureRouting,
  type AIProviderConfig,
} from '../../data/api';
import { ErrorState, ForbiddenState, LogoLoader } from '../states';
import { AdminAiUsageSection } from './AdminAiUsageSection';
import { AdminBatchPreGradeSection } from './AdminBatchPreGradeSection';
import { AdminAgreementReportSection } from './AdminAgreementReportSection';
import { Select } from '../ui/controls';

type AiAdminTab = 'usage' | 'providers' | 'grading';

const BUILTIN_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
];

const CUSTOM_MODEL_SENTINEL = '__custom_model__';

const routingFeatures: (keyof AIFeatureRouting)[] = [
  'lecturerAssistant',
  'gradingDraft',
  'rpsAndActivity',
  'studentAssistant',
  'practiceAndQuiz',
];

const ROUTING_FEATURE_LABEL_KEYS: Readonly<Record<keyof AIFeatureRouting, TranslationKey>> = {
  lecturerAssistant: 'aiSettings.routing.feature.lecturerAssistant',
  gradingDraft: 'aiSettings.routing.feature.gradingDraft',
  rpsAndActivity: 'aiSettings.routing.feature.rpsAndActivity',
  studentAssistant: 'aiSettings.routing.feature.studentAssistant',
  practiceAndQuiz: 'aiSettings.routing.feature.practiceAndQuiz',
};

const normalizeRouting = (
  value: Partial<AIFeatureRouting> | null | undefined
): AIFeatureRouting =>
  Object.fromEntries(
    routingFeatures.map((key) => {
      const choice = value?.[key];
      return [
        key,
        {
          providerId: typeof choice?.providerId === 'string' ? choice.providerId : '',
          model: typeof choice?.model === 'string' ? choice.model : '',
        },
      ];
    })
  ) as unknown as AIFeatureRouting;

function uniqueModels(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export const AISettingsPanel: React.FC = () => {
  const { role, navigate, pushToast } = useLMS();
  const { t, locale } = useI18n();
  const isId = locale === 'id';

  const [activeTab, setActiveTab] = useState<AiAdminTab>('usage');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [routing, setRouting] = useState<AIFeatureRouting | null>(null);
  const [defaultProviderId, setDefaultProviderId] = useState<string | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [modelCatalogByProvider, setModelCatalogByProvider] = useState<Record<string, string[]>>({
    'builtin-gemini': BUILTIN_GEMINI_MODELS,
  });
  const [loadingModelsForId, setLoadingModelsForId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Inline provider editing state
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editBaseUrl, setEditBaseUrl] = useState('');
  const [editModel, setEditModel] = useState('');
  const [editApiKey, setEditApiKey] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Per-feature custom model text input toggles
  const [customModelMode, setCustomModelMode] = useState<
    Partial<Record<keyof AIFeatureRouting, boolean>>
  >({});

  // Quick "Apply to all features" controls
  const [bulkProviderId, setBulkProviderId] = useState<string>('');
  const [bulkModel, setBulkModel] = useState<string>('');
  const [applyingBulk, setApplyingBulk] = useState(false);

  // Add new custom provider form state
  const [provName, setProvName] = useState('');
  const [provKind, setProvKind] = useState<'openai-compatible'>('openai-compatible');
  const [provUrl, setProvUrl] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provApiKey, setProvApiKey] = useState('');
  const [provError, setProvError] = useState<string | null>(null);

  const fetchProviderCatalog = useCallback(async (provider: AIProviderConfig) => {
    if (provider.id === 'builtin-gemini' || provider.kind === 'gemini-builtin') {
      const models = uniqueModels([provider.model, ...BUILTIN_GEMINI_MODELS]);
      setModelCatalogByProvider((prev) => ({ ...prev, [provider.id]: models }));
      return models;
    }
    if (provider.kind !== 'openai-compatible') return [];
    setLoadingModelsForId(provider.id);
    try {
      const catalog = unwrapResult(await api.ai.listProviderModels(provider.id));
      const models = uniqueModels([provider.model, ...(catalog.models ?? [])]);
      setModelCatalogByProvider((prev) => ({ ...prev, [provider.id]: models }));
      return models;
    } catch {
      const fallback = uniqueModels([provider.model]);
      setModelCatalogByProvider((prev) => ({ ...prev, [provider.id]: fallback }));
      return fallback;
    } finally {
      setLoadingModelsForId((curr) => (curr === provider.id ? null : curr));
    }
  }, []);

  const loadSettings = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const data = unwrapResult(await api.ai.getSettings());
      setProviders(data.providers);
      const safeRouting = normalizeRouting(data.routing);
      setRouting(safeRouting);
      setDefaultProviderId(data.defaultProviderId ?? null);
      setGeminiConfigured(data.geminiConfigured);

      // Seed baseline catalog immediately, then fetch OpenAI-compatible catalogs in parallel
      const initialMap: Record<string, string[]> = {
        'builtin-gemini': BUILTIN_GEMINI_MODELS,
      };
      for (const p of data.providers) {
        if (p.id === 'builtin-gemini' || p.kind === 'gemini-builtin') {
          initialMap[p.id] = uniqueModels([p.model, ...BUILTIN_GEMINI_MODELS]);
        } else {
          initialMap[p.id] = uniqueModels([p.model]);
        }
      }
      setModelCatalogByProvider((prev) => ({ ...initialMap, ...prev }));

      const activeCustom = data.providers.filter(
        (p) => p.kind === 'openai-compatible' && p.active !== false
      );
      if (activeCustom.length > 0) {
        await Promise.allSettled(
          activeCustom.map(async (provider) => {
            try {
              const catalog = unwrapResult(await api.ai.listProviderModels(provider.id));
              if (catalog.models && catalog.models.length > 0) {
                setModelCatalogByProvider((prev) => ({
                  ...prev,
                  [provider.id]: uniqueModels([provider.model, ...catalog.models]),
                }));
              }
            } catch {
              // Keep baseline model list
            }
          })
        );
      }
    } catch (err) {
      const apiErr = toApiError(err);
      setError(apiErr);
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const effectiveDefaultProvider = useMemo(() => {
    return (
      providers.find((p) => p.id === defaultProviderId && p.active !== false) ??
      providers.find((p) => p.id === 'builtin-gemini') ??
      providers[0] ??
      null
    );
  }, [providers, defaultProviderId]);

  const allKnownModels = useMemo(() => {
    const merged: string[] = [];
    for (const list of Object.values(modelCatalogByProvider)) {
      merged.push(...list);
    }
    return uniqueModels(merged);
  }, [modelCatalogByProvider]);

  if (role !== 'admin') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

  const getModelsForProviderId = (providerId: string): string[] => {
    const resolvedId = providerId || effectiveDefaultProvider?.id || 'builtin-gemini';
    const provider = providers.find((p) => p.id === resolvedId);
    const catalog = modelCatalogByProvider[resolvedId] ?? [];
    return uniqueModels([
      ...(provider?.model ? [provider.model] : []),
      ...catalog,
      ...(resolvedId === 'builtin-gemini' ? BUILTIN_GEMINI_MODELS : []),
    ]);
  };

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setProvError(null);
    try {
      const data = unwrapResult(
        await api.ai.saveProvider(
          {
            name: provName,
            kind: provKind,
            baseUrl: provKind === 'openai-compatible' ? provUrl : undefined,
            model: provModel,
            apiKey: provApiKey,
          },
          generateRequestId()
        )
      );
      setProviders(data.providers);
      setProvApiKey('');
      setProvName('');
      setProvUrl('');
      setProvModel('');
      if (data.provider.id && data.provider.kind === 'openai-compatible') {
        void fetchProviderCatalog(data.provider);
      }
      pushToast(t('aiSettings.toast.providerSaved'), 'success');
    } catch (err) {
      setProvError(err instanceof Error ? err.message : t('aiSettings.error.addProviderFailed'));
    }
  };

  const openEditProvider = (provider: AIProviderConfig) => {
    setEditingProviderId(provider.id);
    setEditName(provider.name);
    setEditBaseUrl(provider.baseUrl ?? '');
    setEditModel(provider.model);
    setEditApiKey('');
    if (provider.kind === 'openai-compatible') {
      void fetchProviderCatalog(provider);
    }
  };

  const handleSaveEditProvider = async (e: React.FormEvent, provider: AIProviderConfig) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      const patch: {
        name?: string;
        baseUrl?: string;
        model?: string;
        apiKey?: string;
      } = {};
      if (editName.trim() && editName.trim() !== provider.name) patch.name = editName.trim();
      if (editBaseUrl.trim() !== (provider.baseUrl ?? '')) patch.baseUrl = editBaseUrl.trim();
      if (editModel.trim() && editModel.trim() !== provider.model) patch.model = editModel.trim();
      if (editApiKey.trim()) patch.apiKey = editApiKey.trim();

      const data = unwrapResult(
        await api.ai.updateProvider(provider.id, patch, generateRequestId())
      );
      setProviders(data.providers);
      setEditingProviderId(null);
      setEditApiKey('');
      pushToast(
        isId
          ? `Provider "${data.provider.name}" diperbarui.`
          : `Provider "${data.provider.name}" updated.`,
        'success'
      );
      if (data.provider.kind === 'openai-compatible') {
        void fetchProviderCatalog(data.provider);
      }
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isId
            ? 'Gagal memperbarui provider.'
            : 'Failed to update provider.',
        'error'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleProviderActive = async (provider: AIProviderConfig) => {
    const nextActive = provider.active === false;
    try {
      const data = unwrapResult(
        await api.ai.updateProvider(provider.id, { active: nextActive }, generateRequestId())
      );
      setProviders(data.providers);
      pushToast(
        nextActive
          ? t('aiSettings.toast.providerActivated', { name: provider.name })
          : t('aiSettings.toast.providerDeactivated', { name: provider.name }),
        'success'
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('aiSettings.error.updateStatusFailed'),
        'error'
      );
    }
  };

  const handleTestProvider = async (provider: AIProviderConfig) => {
    setTestingId(provider.id);
    try {
      const data = unwrapResult(await api.ai.testProvider(provider.id, generateRequestId()));
      if (data.models && data.models.length > 0) {
        setModelCatalogByProvider((prev) => ({
          ...prev,
          [provider.id]: uniqueModels([provider.model, ...data.models!]),
        }));
      }
      pushToast(
        t('aiSettings.toast.providerConnected', {
          name: provider.name,
          count: data.models?.length ?? 0,
        }),
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.testFailed'), 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteProvider = async (provider: AIProviderConfig) => {
    if (provider.id === 'builtin-gemini' || provider.kind === 'gemini-builtin') return;
    try {
      const data = unwrapResult(await api.ai.deleteProvider(provider.id, generateRequestId()));
      setProviders(data.providers);
      if (editingProviderId === provider.id) setEditingProviderId(null);
      pushToast(t('aiSettings.toast.providerDeleted', { name: provider.name }), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.deleteFailed'), 'error');
    }
  };

  const persistRouting = async (nextRouting: AIFeatureRouting, toastMessage?: string) => {
    setRouting(nextRouting);
    try {
      unwrapResult(await api.ai.updateRouting({ routing: nextRouting }, generateRequestId()));
      pushToast(toastMessage ?? t('aiSettings.toast.routingUpdated'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.routingFailed'), 'error');
    }
  };

  const handleRoutingProviderChange = async (
    featureKey: keyof AIFeatureRouting,
    providerId: string
  ) => {
    if (!routing) return;
    const provider = providers.find((p) => p.id === providerId);
    if (provider && provider.kind === 'openai-compatible' && !(modelCatalogByProvider[provider.id]?.length > 1)) {
      void fetchProviderCatalog(provider);
    }
    setCustomModelMode((prev) => ({ ...prev, [featureKey]: false }));
    const updated: AIFeatureRouting = {
      ...routing,
      [featureKey]: {
        providerId,
        model: provider?.model ?? (providerId ? routing[featureKey].model : ''),
      },
    };
    await persistRouting(updated);
  };

  const handleFeatureModelSelect = async (
    featureKey: keyof AIFeatureRouting,
    selectedValue: string
  ) => {
    if (!routing) return;
    if (selectedValue === CUSTOM_MODEL_SENTINEL) {
      setCustomModelMode((prev) => ({ ...prev, [featureKey]: true }));
      return;
    }
    setCustomModelMode((prev) => ({ ...prev, [featureKey]: false }));
    const updated: AIFeatureRouting = {
      ...routing,
      [featureKey]: { ...routing[featureKey], model: selectedValue },
    };
    await persistRouting(updated);
  };

  const handleFeatureModelChange = (featureKey: keyof AIFeatureRouting, model: string) => {
    if (!routing) return;
    const updated: AIFeatureRouting = {
      ...routing,
      [featureKey]: { ...routing[featureKey], model },
    };
    setRouting(updated);
  };

  const saveFeatureModel = async (featureKey?: keyof AIFeatureRouting) => {
    if (!routing) return;
    try {
      unwrapResult(await api.ai.updateRouting({ routing }, generateRequestId()));
      if (featureKey) {
        pushToast(t('aiSettings.toast.routingUpdated'), 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.saveModelFailed'), 'error');
    }
  };

  const handleApplyToAllFeatures = async () => {
    if (!routing) return;
    setApplyingBulk(true);
    try {
      const targetProvider = providers.find((p) => p.id === bulkProviderId);
      const targetModel = bulkModel.trim() || targetProvider?.model || '';
      const nextRouting = Object.fromEntries(
        routingFeatures.map((key) => [
          key,
          { providerId: bulkProviderId, model: targetModel },
        ])
      ) as unknown as AIFeatureRouting;
      setCustomModelMode({});
      await persistRouting(
        nextRouting,
        isId
          ? 'Model diterapkan ke semua fitur AI.'
          : 'Applied provider & model to all AI features.'
      );
    } finally {
      setApplyingBulk(false);
    }
  };

  const handleDefaultProviderChange = async (providerId: string) => {
    const value = providerId || null;
    setDefaultProviderId(value);
    try {
      unwrapResult(await api.ai.updateRouting({ defaultProviderId: value }, generateRequestId()));
      pushToast(t('aiSettings.toast.defaultProviderUpdated'), 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('aiSettings.error.defaultProviderFailed'),
        'error'
      );
    }
  };

  if (loading && providers.length === 0) {
    return <LogoLoader embedded label={t('aiSettings.loading')} />;
  }

  if (error && providers.length === 0) {
    return (
      <ErrorState
        error={error}
        contextLabel={t('aiSettings.contextLabel')}
        onRetry={loadSettings}
      />
    );
  }

  const savedOpenAiMaskedKey = providers.find(
    (provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked
  )?.apiKeyMasked;

  const activeProviderCount = providers.filter((p) => p.active !== false).length;
  const bulkModelChoices = getModelsForProviderId(bulkProviderId);

  const tabs: Array<{ id: AiAdminTab; label: string; icon: React.ReactNode; badge?: string }> = [
    {
      id: 'usage',
      label: isId ? 'Penggunaan & Pelacakan' : 'Usage & Tracing',
      icon: <Activity className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'providers',
      label: isId ? 'Provider & Model' : 'Providers & Routing',
      icon: <Cpu className="w-3.5 h-3.5" aria-hidden="true" />,
      badge: String(activeProviderCount),
    },
    {
      id: 'grading',
      label: isId ? 'Batch Penilaian & Kualitas' : 'Batch Grading & Quality',
      icon: <Layers className="w-3.5 h-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Clean 3-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div
          className="inline-flex items-center p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] gap-1 overflow-x-auto max-w-full"
          role="tablist"
          aria-label={isId ? 'Bagian Pengaturan AI Admin' : 'Admin AI Settings sections'}
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs border border-[var(--border-subtle)]/80'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] border border-transparent'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-surface-2)] text-[10px] font-mono tabular-nums text-[var(--text-ink-3)]">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void loadSettings()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('common.reload')}
        </button>
      </div>

      {/* TAB 1: USAGE & TRACING */}
      {activeTab === 'usage' && (
        <AdminAiUsageSection geminiConfiguredFallback={geminiConfigured} />
      )}

      {/* TAB 2: PROVIDERS & MODEL ROUTING */}
      {activeTab === 'providers' && (
        <div className="space-y-6">
          {/* Registered Providers List */}
          <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('aiSettings.providers.heading')}
                </h2>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('aiSettings.providers.subtitle')}
                </p>
              </div>
            </div>

            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
              {providers.map((provider) => {
                const isBuiltin =
                  provider.id === 'builtin-gemini' || provider.kind === 'gemini-builtin';
                const isActive = provider.active !== false;
                const isDefault =
                  defaultProviderId === provider.id ||
                  (!defaultProviderId && isBuiltin);
                const isEditing = editingProviderId === provider.id;
                const providerModels = getModelsForProviderId(provider.id);

                return (
                  <div key={provider.id} className="bg-[var(--bg-surface)]">
                    <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[var(--text-ink)]">
                            {provider.name}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-ink-2)]">
                            {provider.model}
                          </span>
                          {isDefault && (
                            <span className="px-2 py-0.5 rounded bg-[var(--brand-tint)] text-[var(--brand-text)] text-[10px] font-semibold">
                              {t('aiSettings.providers.badgeDefault')}
                            </span>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              isActive
                                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)]'
                            }`}
                          >
                            {isActive
                              ? t('aiSettings.providers.statusActive')
                              : t('aiSettings.providers.statusInactive')}
                          </span>
                        </div>
                        {(provider.baseUrl || provider.apiKeyMasked) && (
                          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 font-mono truncate">
                            {provider.baseUrl ?? t('aiSettings.providers.serverManaged')}
                            {provider.apiKeyMasked
                              ? t('aiSettings.providers.keySuffix', {
                                  masked: provider.apiKeyMasked,
                                })
                              : ''}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        {isActive && !isDefault && (
                          <button
                            type="button"
                            onClick={() => void handleDefaultProviderChange(provider.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--brand-action)]/30 bg-[var(--brand-tint-soft)] text-xs font-medium text-[var(--brand-text)] hover:bg-[var(--brand-tint)]"
                          >
                            <Star className="w-3 h-3" aria-hidden="true" />
                            {isId ? 'Jadikan Default' : 'Set Default'}
                          </button>
                        )}
                        {!isBuiltin && (
                          <button
                            type="button"
                            onClick={() =>
                              isEditing
                                ? setEditingProviderId(null)
                                : openEditProvider(provider)
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                              isEditing
                                ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                            }`}
                          >
                            <Pencil className="w-3 h-3" aria-hidden="true" />
                            {isEditing
                              ? isId
                                ? 'Tutup'
                                : 'Close'
                              : isId
                                ? 'Ubah'
                                : 'Edit'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={testingId === provider.id}
                          onClick={() => void handleTestProvider(provider)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${testingId === provider.id ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          {t('aiSettings.providers.testBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleProviderActive(provider)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                        >
                          <Power className="w-3 h-3" aria-hidden="true" />
                          {isActive
                            ? t('aiSettings.providers.disableBtn')
                            : t('aiSettings.providers.enableBtn')}
                        </button>
                        {!isBuiltin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteProvider(provider)}
                            aria-label={t('aiSettings.providers.deleteAria', {
                              name: provider.name,
                            })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-xs font-medium text-[var(--semantic-danger)] hover:opacity-90"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            {t('aiSettings.providers.deleteBtn')}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Edit Drawer for Custom Providers */}
                    {isEditing && !isBuiltin && (
                      <form
                        onSubmit={(e) => void handleSaveEditProvider(e, provider)}
                        className="px-4 pb-4 pt-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {t('aiSettings.form.nameLabel')}
                            </label>
                            <input
                              required
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {t('aiSettings.form.baseUrlLabel')}
                            </label>
                            <input
                              required
                              value={editBaseUrl}
                              onChange={(e) => setEditBaseUrl(e.target.value)}
                              className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-[11px] font-medium text-[var(--text-ink-2)]">
                                {isId ? 'Model Default Provider' : 'Default Model'}
                              </label>
                              <button
                                type="button"
                                disabled={loadingModelsForId === provider.id}
                                onClick={() => void fetchProviderCatalog(provider)}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-[var(--brand-text)] hover:underline disabled:opacity-50"
                              >
                                <RefreshCw
                                  className={`w-2.5 h-2.5 ${
                                    loadingModelsForId === provider.id ? 'animate-spin' : ''
                                  }`}
                                />
                                {isId ? 'Muat daftar model' : 'Fetch models'}
                              </button>
                            </div>
                            <div className="flex gap-1.5">
                              {providerModels.length > 1 && (
                                <Select
                                  value={providerModels.includes(editModel) ? editModel : ''}
                                  onChange={(e) => {
                                    if (e.target.value) setEditModel(e.target.value);
                                  }}
                                  className="w-1/2 px-2 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                                >
                                  <option value="">
                                    {isId ? 'Pilih cepat...' : 'Quick pick...'}
                                  </option>
                                  {providerModels.map((m) => (
                                    <option key={m} value={m}>
                                      {m}
                                    </option>
                                  ))}
                                </Select>
                              )}
                              <input
                                required
                                value={editModel}
                                onChange={(e) => setEditModel(e.target.value)}
                                placeholder={t('aiSettings.form.modelPlaceholder')}
                                className={`${
                                  providerModels.length > 1 ? 'w-1/2' : 'w-full'
                                } px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs`}
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {isId
                                ? 'API Key Baru (opsional — kosongkan untuk mempertahankan)'
                                : 'Rotate API Key (optional — leave blank to keep)'}
                            </label>
                            <input
                              type="password"
                              autoComplete="new-password"
                              value={editApiKey}
                              onChange={(e) => setEditApiKey(e.target.value)}
                              placeholder={provider.apiKeyMasked ?? 'sk-...'}
                              className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingProviderId(null)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                          >
                            <X className="w-3 h-3" />
                            {t('common.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                          >
                            <Check className="w-3 h-3" />
                            {savingEdit
                              ? isId
                                ? 'Menyimpan...'
                                : 'Saving...'
                              : isId
                                ? 'Simpan Perubahan'
                                : 'Save Changes'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Per-Feature Model Routing (7 cols) */}
            <section className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('aiSettings.routing.heading')}
                  </h2>
                </div>
              </div>

              <label className="grid grid-cols-1 sm:grid-cols-[1fr_auto] items-center gap-3 text-xs pb-3 border-b border-[var(--border-subtle)]">
                <span className="font-medium text-[var(--text-ink-2)]">
                  {t('aiSettings.routing.platformDefaultLabel')}
                </span>
                <Select
                  value={defaultProviderId ?? ''}
                  onChange={(e) => void handleDefaultProviderChange(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                >
                  <option value="">{t('aiSettings.routing.deploymentDefault')}</option>
                  {providers
                    .filter((p) => p.active !== false)
                    .map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name} ({provider.model})
                      </option>
                    ))}
                </Select>
              </label>

              {/* Quick "Apply to all features" shortcut */}
              <div className="p-3 rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-2)]">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                  <span>
                    {isId
                      ? 'Terapkan cepat ke semua 5 fitur'
                      : 'Quick apply to all 5 features'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    value={bulkProviderId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBulkProviderId(nextId);
                      const prov = providers.find((p) => p.id === nextId);
                      setBulkModel(prov?.model ?? '');
                    }}
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                  >
                    <option value="">{t('aiSettings.routing.followDefault')}</option>
                    {providers
                      .filter((p) => p.active !== false)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </Select>
                  <Select
                    value={bulkModel}
                    onChange={(e) => setBulkModel(e.target.value)}
                    className="flex-1 min-w-[150px] px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                  >
                    <option value="">
                      {isId ? 'Ikuti model default provider' : 'Use provider default model'}
                    </option>
                    {bulkModelChoices.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </Select>
                  <button
                    type="button"
                    disabled={applyingBulk}
                    onClick={() => void handleApplyToAllFeatures()}
                    className="px-3 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    {isId ? 'Terapkan ke Semua' : 'Apply to All'}
                  </button>
                </div>
              </div>

              {/* Per-Feature Routing Rows */}
              {routing && (
                <div className="space-y-3">
                  {routingFeatures.map((key) => {
                    const featureLabel = t(ROUTING_FEATURE_LABEL_KEYS[key]);
                    const currentChoice = routing[key];
                    const resolvedProviderId =
                      currentChoice.providerId || effectiveDefaultProvider?.id || 'builtin-gemini';
                    const modelOptions = getModelsForProviderId(resolvedProviderId);
                    const isCustomInput =
                      Boolean(customModelMode[key]) ||
                      (Boolean(currentChoice.model) && !modelOptions.includes(currentChoice.model));

                    return (
                      <div
                        key={key}
                        className="grid grid-cols-1 sm:grid-cols-[minmax(130px,1fr)_minmax(145px,auto)_minmax(175px,auto)] items-center gap-2 text-xs"
                      >
                        <span className="font-medium text-[var(--text-ink-2)]">
                          {featureLabel}
                        </span>
                        <Select
                          value={currentChoice.providerId}
                          onChange={(e) => void handleRoutingProviderChange(key, e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                        >
                          <option value="">{t('aiSettings.routing.followDefault')}</option>
                          {providers
                            .filter((p) => p.active !== false)
                            .map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                        </Select>

                        {isCustomInput ? (
                          <div className="flex items-center gap-1">
                            <input
                              aria-label={t('aiSettings.routing.modelIdAria', {
                                feature: featureLabel,
                              })}
                              value={currentChoice.model}
                              onChange={(e) => handleFeatureModelChange(key, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void saveFeatureModel(key);
                                }
                              }}
                              onBlur={() => void saveFeatureModel(key)}
                              className="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                              placeholder={t('aiSettings.routing.modelIdPlaceholder')}
                            />
                            <button
                              type="button"
                              title={isId ? 'Kembali ke daftar model' : 'Back to model dropdown'}
                              onClick={() =>
                                setCustomModelMode((prev) => ({ ...prev, [key]: false }))
                              }
                              className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)] shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <Select
                            aria-label={t('aiSettings.routing.modelIdAria', {
                              feature: featureLabel,
                            })}
                            value={currentChoice.model}
                            onChange={(e) => void handleFeatureModelSelect(key, e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                          >
                            <option value="">
                              {isId ? 'Default provider' : 'Provider default'}
                            </option>
                            {modelOptions.map((model) => (
                              <option key={model} value={model}>
                                {model}
                              </option>
                            ))}
                            <option value={CUSTOM_MODEL_SENTINEL}>
                              {isId ? '+ ID model kustom...' : '+ Custom model ID...'}
                            </option>
                          </Select>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Register Custom Provider Endpoint (5 cols) */}
            <section className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('aiSettings.form.heading')}
                </h2>
              </div>
              <p className="text-xs text-[var(--text-ink-3)]">
                {t('aiSettings.form.ssrfHint')}
              </p>

              <form onSubmit={handleAddProvider} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                      {t('aiSettings.form.nameLabel')}
                    </label>
                    <input
                      required
                      value={provName}
                      onChange={(e) => setProvName(e.target.value)}
                      placeholder={t('aiSettings.form.namePlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                      {t('aiSettings.form.kindLabel')}
                    </label>
                    <Select
                      value={provKind}
                      onChange={(e) => setProvKind(e.target.value as 'openai-compatible')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                    >
                      <option value="openai-compatible">{t('aiSettings.form.kindOpenAi')}</option>
                    </Select>
                  </div>
                </div>

                {provKind === 'openai-compatible' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                      {t('aiSettings.form.baseUrlLabel')}
                    </label>
                    <input
                      required
                      value={provUrl}
                      onChange={(e) => setProvUrl(e.target.value)}
                      placeholder="https://api.example.edu/v1"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                    />
                  </div>
                )}

                {provKind === 'openai-compatible' && (
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                      {t('aiSettings.form.apiKeyLabel')}
                    </label>
                    <input
                      required
                      type="password"
                      autoComplete="new-password"
                      value={provApiKey}
                      onChange={(e) => setProvApiKey(e.target.value)}
                      placeholder={t('aiSettings.form.apiKeyPlaceholder')}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('aiSettings.form.modelLabel')}
                  </label>
                  <input
                    role="combobox"
                    aria-label={t('aiSettings.form.modelAria')}
                    aria-autocomplete="list"
                    list="ai-model-catalog"
                    required
                    value={provModel}
                    onChange={(e) => setProvModel(e.target.value)}
                    placeholder={t('aiSettings.form.modelPlaceholder')}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                  />
                  <datalist id="ai-model-catalog">
                    {allKnownModels.map((model) => (
                      <option key={model} value={model} />
                    ))}
                  </datalist>
                  {savedOpenAiMaskedKey && (
                    <p
                      className="mt-1 text-[11px] text-[var(--text-ink-3)]"
                      aria-label={t('aiSettings.form.savedKeyAria')}
                    >
                      {t('aiSettings.form.savedKeyHint', { masked: savedOpenAiMaskedKey })}
                    </p>
                  )}
                </div>

                {provError && (
                  <div className="p-3 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{provError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
                >
                  {t('aiSettings.form.submitBtn')}
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* TAB 3: BATCH GRADING & QUALITY */}
      {activeTab === 'grading' && (
        <div className="space-y-6">
          <AdminBatchPreGradeSection />
          <AdminAgreementReportSection />
        </div>
      )}
    </div>
  );
};
