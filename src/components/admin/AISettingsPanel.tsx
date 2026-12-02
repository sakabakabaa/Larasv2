import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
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
import { AdminAiProvidersSkeleton, ErrorState, ForbiddenState } from '../states';
import { AdminBatchPreGradeSection } from './AdminBatchPreGradeSection';
import { AdminAgreementReportSection } from './AdminAgreementReportSection';
import { Select } from '../ui/controls';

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

export const AISettingsPanel: React.FC = () => {
  const { role, navigate, pushToast } = useLMS();
  const { t, formatNumber } = useI18n();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [providers, setProviders] = useState<AIProviderConfig[]>([]);
  const [routing, setRouting] = useState<AIFeatureRouting | null>(null);
  const [defaultProviderId, setDefaultProviderId] = useState<string | null>(null);
  const [usage, setUsage] = useState<{
    totalRequests: number;
    estimatedTokens: number;
    byFeature: Record<string, number>;
  } | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [modelCatalog, setModelCatalog] = useState<string[]>([]);
  const [testingId, setTestingId] = useState<string | null>(null);

  const [provName, setProvName] = useState('');
  const [provKind, setProvKind] = useState<'openai-compatible'>('openai-compatible');
  const [provUrl, setProvUrl] = useState('');
  const [provModel, setProvModel] = useState('');
  const [provApiKey, setProvApiKey] = useState('');
  const [provError, setProvError] = useState<string | null>(null);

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
      setUsage(data.usage);
      setGeminiConfigured(data.geminiConfigured);
      const selected = data.providers.find(
        (provider) => provider.id === safeRouting.lecturerAssistant.providerId
      );
      if (selected?.kind === 'openai-compatible') {
        try {
          const catalog = unwrapResult(await api.ai.listProviderModels(selected.id));
          setModelCatalog(catalog.models ?? []);
        } catch {
          setModelCatalog([]);
        }
      } else {
        setModelCatalog([]);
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

  if (role !== 'admin') {
    return <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />;
  }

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
        try {
          const catalog = unwrapResult(await api.ai.listProviderModels(data.provider.id));
          setModelCatalog(catalog.models ?? []);
        } catch {
          setModelCatalog([]);
        }
      }
      pushToast(t('aiSettings.toast.providerSaved'), 'success');
    } catch (err) {
      setProvError(err instanceof Error ? err.message : t('aiSettings.error.addProviderFailed'));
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
        setModelCatalog(data.models);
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
      pushToast(t('aiSettings.toast.providerDeleted', { name: provider.name }), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.deleteFailed'), 'error');
    }
  };

  const handleRoutingChange = async (featureKey: keyof AIFeatureRouting, providerId: string) => {
    if (!routing) return;
    const provider = providers.find((p) => p.id === providerId);
    if (provider?.kind === 'openai-compatible') {
      try {
        const catalog = unwrapResult(await api.ai.listProviderModels(provider.id));
        setModelCatalog(catalog.models ?? []);
      } catch {
        setModelCatalog([]);
      }
    } else {
      setModelCatalog([]);
    }
    const updated: AIFeatureRouting = {
      ...routing,
      [featureKey]: {
        providerId,
        model: provider?.model ?? (providerId ? routing[featureKey].model : ''),
      },
    };
    setRouting(updated);
    try {
      unwrapResult(await api.ai.updateRouting({ routing: updated }, generateRequestId()));
      pushToast(t('aiSettings.toast.routingUpdated'), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.routingFailed'), 'error');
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
      unwrapResult(await api.ai.updateRouting({ routing }, generateRequestId()));
    } catch (err) {
      pushToast(err instanceof Error ? err.message : t('aiSettings.error.saveModelFailed'), 'error');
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
    return <AdminAiProvidersSkeleton embedded label={t('aiSettings.loading')} />;
  }

  if (error && providers.length === 0) {
    return <ErrorState error={error} contextLabel={t('aiSettings.contextLabel')} onRetry={loadSettings} />;
  }

  const savedOpenAiMaskedKey = providers.find(
    (provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked
  )?.apiKeyMasked;

  return (
    <div className="space-y-6">
      {/* Usage & Server Status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('aiSettings.builtin.label')}</p>
          <p className="text-sm font-semibold text-[var(--text-ink)] mt-1 flex items-center gap-1.5">
            <CheckCircle2
              className={`w-4 h-4 ${
                geminiConfigured ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'
              }`}
            />
            {geminiConfigured ? t('aiSettings.builtin.active') : t('aiSettings.builtin.notConfigured')}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
            {t('aiSettings.builtin.hint')}
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('aiSettings.usage.requestsLabel')}</p>
          <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {formatNumber(usage?.totalRequests ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
            {t('aiSettings.usage.requestsHint')}
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('aiSettings.usage.tokensLabel')}</p>
          <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {formatNumber(usage?.estimatedTokens ?? 0)}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
            {t('aiSettings.usage.tokensHint')}
          </p>
        </div>
      </div>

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
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('common.reload')}
          </button>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          {providers.map((provider) => {
            const isBuiltin =
              provider.id === 'builtin-gemini' || provider.kind === 'gemini-builtin';
            const isActive = provider.active !== false;
            return (
              <div
                key={provider.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-surface)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[var(--text-ink)]">
                      {provider.name}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-mono text-[10px] text-[var(--text-ink-2)]">
                      {provider.model}
                    </span>
                    {defaultProviderId === provider.id && (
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
                        ? t('aiSettings.providers.keySuffix', { masked: provider.apiKeyMasked })
                        : ''}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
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
                      aria-label={t('aiSettings.providers.deleteAria', { name: provider.name })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-xs font-medium text-[var(--semantic-danger)] hover:opacity-90"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      {t('aiSettings.providers.deleteBtn')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Per-Feature Model Routing */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('aiSettings.routing.heading')}
            </h2>
          </div>
          <label className="grid grid-cols-[1fr_auto] items-center gap-3 text-xs">
            <span className="font-medium text-[var(--text-ink-2)]">
              {t('aiSettings.routing.platformDefaultLabel')}
            </span>
            <Select
              value={defaultProviderId ?? ''}
              onChange={(e) => void handleDefaultProviderChange(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
            >
              <option value="">{t('aiSettings.routing.deploymentDefault')}</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name} ({provider.model})
                </option>
              ))}
            </Select>
          </label>
          {routing && (
            <div className="space-y-3">
              {routingFeatures.map((key) => {
                const featureLabel = t(ROUTING_FEATURE_LABEL_KEYS[key]);
                return (
                  <div
                    key={key}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] items-center gap-2 text-xs"
                  >
                    <span className="font-medium text-[var(--text-ink-2)]">{featureLabel}</span>
                    <Select
                      value={routing[key].providerId}
                      onChange={(e) => void handleRoutingChange(key, e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                    >
                      <option value="">{t('aiSettings.routing.followDefault')}</option>
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.model})
                        </option>
                      ))}
                    </Select>
                    <input
                      role="combobox"
                      aria-label={t('aiSettings.routing.modelIdAria', { feature: featureLabel })}
                      aria-autocomplete="list"
                      list="ai-model-catalog"
                      value={routing[key].model}
                      onChange={(e) => handleFeatureModelChange(key, e.target.value)}
                      onBlur={() => void saveFeatureModel()}
                      className="w-full sm:w-36 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                      placeholder={t('aiSettings.routing.modelIdPlaceholder')}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Register Custom Provider Endpoint */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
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
                {modelCatalog.map((model) => (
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

      {/* Batch AI Pre-Grading Quotas & Cost Monitor */}
      <AdminBatchPreGradeSection />

      {/* AI-Lecturer Grading Agreement & Per-Course Confidence Thresholds */}
      <AdminAgreementReportSection />
    </div>
  );
};
