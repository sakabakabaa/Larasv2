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
import {
  ApiError,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
  type AIFeatureRouting,
  type AIProviderConfig,
} from '../../data/api';
import { ErrorState, ForbiddenState, LoadingSkeleton } from '../states';

const routingFeatures: (keyof AIFeatureRouting)[] = [
  'lecturerAssistant',
  'gradingDraft',
  'rpsAndActivity',
  'studentAssistant',
  'practiceAndQuiz',
];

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
      pushToast('Penyedia AI kustom disimpan', 'success');
    } catch (err) {
      setProvError(err instanceof Error ? err.message : 'Gagal menambahkan penyedia.');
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
        `${provider.name} ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal memperbarui status penyedia.', 'error');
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
        `${provider.name} terhubung (${data.models?.length ?? 0} model ditemukan)`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Uji koneksi penyedia gagal.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleDeleteProvider = async (provider: AIProviderConfig) => {
    if (provider.id === 'builtin-gemini' || provider.kind === 'gemini-builtin') return;
    try {
      const data = unwrapResult(await api.ai.deleteProvider(provider.id, generateRequestId()));
      setProviders(data.providers);
      pushToast(`Penyedia ${provider.name} dihapus`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal menghapus penyedia.', 'error');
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
      pushToast('Routing model per fitur diperbarui', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal memperbarui routing.', 'error');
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
      pushToast(err instanceof Error ? err.message : 'Gagal menyimpan model.', 'error');
    }
  };

  const handleDefaultProviderChange = async (providerId: string) => {
    const value = providerId || null;
    setDefaultProviderId(value);
    try {
      unwrapResult(await api.ai.updateRouting({ defaultProviderId: value }, generateRequestId()));
      pushToast('Penyedia AI default diperbarui', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Gagal memperbarui penyedia default.', 'error');
    }
  };

  if (loading && providers.length === 0) {
    return <LoadingSkeleton variant="detail" label="Memuat konfigurasi AI..." />;
  }

  if (error && providers.length === 0) {
    return <ErrorState error={error} contextLabel="pengaturan AI" onRetry={loadSettings} />;
  }

  return (
    <div className="space-y-6">
      {/* Usage & Server Status */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">Mesin Terkelola Bawaan</p>
          <p className="text-sm font-semibold text-[var(--text-ink)] mt-1 flex items-center gap-1.5">
            <CheckCircle2
              className={`w-4 h-4 ${
                geminiConfigured ? 'text-[var(--semantic-success)]' : 'text-[var(--semantic-warning)]'
              }`}
            />
            {geminiConfigured ? 'Gemini Server Aktif' : 'Kunci Lingkungan Server Belum Diatur'}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
            Kredensial dikelola ketat di server melalui environment secrets.
          </p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">Permintaan AI (Hari Ini)</p>
          <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {usage?.totalRequests ?? 0}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Hari ini di seluruh fitur</p>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">Estimasi Token (Hari Ini)</p>
          <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
            {(usage?.estimatedTokens ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">Estimasi dari permintaan tersimpan</p>
        </div>
      </div>

      {/* Registered Providers List */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Penyedia AI Terdaftar</h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              Aktifkan, uji koneksi, atau hapus endpoint penyedia kustom global.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSettings()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Muat Ulang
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
                        Default
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        isActive
                          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                          : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)]'
                      }`}
                    >
                      {isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  {(provider.baseUrl || provider.apiKeyMasked) && (
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 font-mono truncate">
                      {provider.baseUrl ?? 'Server managed'}
                      {provider.apiKeyMasked ? ` · Key ${provider.apiKeyMasked}` : ''}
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
                    Uji
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleProviderActive(provider)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                  >
                    <Power className="w-3 h-3" aria-hidden="true" />
                    {isActive ? 'Nonaktifkan' : 'Aktifkan'}
                  </button>
                  {!isBuiltin && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteProvider(provider)}
                      aria-label={`Hapus ${provider.name}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] text-xs font-medium text-[var(--semantic-danger)] hover:opacity-90"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Hapus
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
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">Routing Model per Fitur</h2>
          </div>
          <label className="grid grid-cols-[1fr_auto] items-center gap-3 text-xs">
            <span className="font-medium text-[var(--text-ink-2)]">Penyedia default platform</span>
            <select
              value={defaultProviderId ?? ''}
              onChange={(e) => void handleDefaultProviderChange(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
            >
              <option value="">Default deployment</option>
              {providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.name} ({provider.model})
                </option>
              ))}
            </select>
          </label>
          {routing && (
            <div className="space-y-3">
              {(
                [
                  ['lecturerAssistant', 'Asisten & Alat Dosen'],
                  ['gradingDraft', 'Draf Evaluasi Penilaian'],
                  ['rpsAndActivity', 'Saran RPS & Berkas'],
                  ['studentAssistant', 'Asisten AI Mahasiswa'],
                  ['practiceAndQuiz', 'Generator Latihan & Kuis'],
                ] as const
              ).map(([key, label]) => (
                <div
                  key={key}
                  className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto] items-center gap-2 text-xs"
                >
                  <span className="font-medium text-[var(--text-ink-2)]">{label}</span>
                  <select
                    value={routing[key].providerId}
                    onChange={(e) => void handleRoutingChange(key, e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                  >
                    <option value="">Ikuti default platform</option>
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
                    onChange={(e) => handleFeatureModelChange(key, e.target.value)}
                    onBlur={() => void saveFeatureModel()}
                    className="w-full sm:w-36 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
                    placeholder="Model ID"
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Register Custom Provider Endpoint */}
        <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              Tambah Penyedia OpenAI-Compatible
            </h2>
          </div>
          <p className="text-xs text-[var(--text-ink-3)]">
            Endpoint kustom wajib menggunakan host HTTPS publik. Jaringan privat, localhost, dan alamat metadata cloud ditolak otomatis.
          </p>

          <form onSubmit={handleAddProvider} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  Nama penyedia
                </label>
                <input
                  required
                  value={provName}
                  onChange={(e) => setProvName(e.target.value)}
                  placeholder="University OpenAI Proxy"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  Jenis penyedia
                </label>
                <select
                  value={provKind}
                  onChange={(e) => setProvKind(e.target.value as 'openai-compatible')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                >
                  <option value="openai-compatible">OpenAI-Compatible HTTPS</option>
                </select>
              </div>
            </div>

            {provKind === 'openai-compatible' && (
              <div>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  URL HTTPS Dasar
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
                  Kunci API
                </label>
                <input
                  required
                  type="password"
                  autoComplete="new-password"
                  value={provApiKey}
                  onChange={(e) => setProvApiKey(e.target.value)}
                  placeholder="Disimpan terenkripsi di server"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">Model</label>
              <input
                role="combobox"
                aria-label="Cari atau masukkan ID model"
                aria-autocomplete="list"
                list="ai-model-catalog"
                required
                value={provModel}
                onChange={(e) => setProvModel(e.target.value)}
                placeholder="Cari model atau masukkan ID"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs"
              />
              <datalist id="ai-model-catalog">
                {modelCatalog.map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              {providers.find((provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked)
                ?.apiKeyMasked && (
                <p className="mt-1 text-[11px] text-[var(--text-ink-3)]" aria-label="Saved API key masked hint">
                  Kunci tersimpan:{' '}
                  {
                    providers.find(
                      (provider) => provider.kind === 'openai-compatible' && provider.apiKeyMasked
                    )?.apiKeyMasked
                  }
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
              Validasi & Tambah Penyedia
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
