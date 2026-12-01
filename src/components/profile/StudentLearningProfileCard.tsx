import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, GraduationCap, Save } from 'lucide-react';
import type {
  EntryCefrLevel,
  LearningExplanationLanguage,
  LearningSupportStyle,
  StudentLearningProfile,
} from '../../types/lms';
import { generateRequestId, getApi } from '../../data/api';
import { useI18n, type TKey } from '../../i18n';
import { useLMS } from '../../context/LMSContext';
import { Select } from '../ui/controls';

const SUPPORT_STYLES: LearningSupportStyle[] = [
  'step_by_step',
  'examples_first',
  'practice_heavy',
  'concise_summary',
];

const EXPLANATION_LANGUAGES: LearningExplanationLanguage[] = ['id', 'en', 'bilingual'];
const CEFR_LEVELS: EntryCefrLevel[] = ['none', 'A1', 'A2', 'B1', 'B2'];

const CEFR_LEVEL_KEYS: Record<EntryCefrLevel, TKey> = {
  none: 'learningProfile.cefr.none',
  A1: 'learningProfile.cefr.A1',
  A2: 'learningProfile.cefr.A2',
  B1: 'learningProfile.cefr.B1',
  B2: 'learningProfile.cefr.B2',
};

const CONFIDENCE_LEVEL_KEYS: Record<number, TKey> = {
  1: 'learningProfile.confidenceLevel1',
  2: 'learningProfile.confidenceLevel2',
  3: 'learningProfile.confidenceLevel3',
  4: 'learningProfile.confidenceLevel4',
  5: 'learningProfile.confidenceLevel5',
};

const EXPLANATION_LANG_KEYS: Record<LearningExplanationLanguage, TKey> = {
  id: 'learningProfile.explanationLang.id',
  en: 'learningProfile.explanationLang.en',
  bilingual: 'learningProfile.explanationLang.bilingual',
};

const SUPPORT_STYLE_KEYS: Record<LearningSupportStyle, TKey> = {
  step_by_step: 'learningProfile.supportStyle.step_by_step',
  examples_first: 'learningProfile.supportStyle.examples_first',
  practice_heavy: 'learningProfile.supportStyle.practice_heavy',
  concise_summary: 'learningProfile.supportStyle.concise_summary',
};

const SUPPORT_STYLE_DESC_KEYS: Record<LearningSupportStyle, TKey> = {
  step_by_step: 'learningProfile.supportStyleDesc.step_by_step',
  examples_first: 'learningProfile.supportStyleDesc.examples_first',
  practice_heavy: 'learningProfile.supportStyleDesc.practice_heavy',
  concise_summary: 'learningProfile.supportStyleDesc.concise_summary',
};

export const StudentLearningProfileCard: React.FC = () => {
  const { t } = useI18n();
  const { pushToast } = useLMS();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [goals, setGoals] = useState('');
  const [priorExperience, setPriorExperience] = useState('');
  const [confidence, setConfidence] = useState(3);
  const [preferredExplanationLanguage, setPreferredExplanationLanguage] =
    useState<LearningExplanationLanguage>('id');
  const [supportStyle, setSupportStyle] = useState<LearningSupportStyle>('step_by_step');
  const [entryCefrLevel, setEntryCefrLevel] = useState<EntryCefrLevel>('none');
  const [sharedWithLecturer, setSharedWithLecturer] = useState(false);

  const hydrate = (profile: StudentLearningProfile) => {
    setGoals(profile.goals);
    setPriorExperience(profile.priorExperience);
    setConfidence(profile.confidence);
    setPreferredExplanationLanguage(profile.preferredExplanationLanguage);
    setSupportStyle(profile.supportStyle);
    setEntryCefrLevel(profile.entryCefrLevel ?? 'none');
    setSharedWithLecturer(profile.sharedWithLecturer);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getApi()
      .learningProfiles.getMine()
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          hydrate(res.data.profile);
        } else {
          pushToast(res.error.message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pushToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await getApi().learningProfiles.updateMine(
        {
          goals,
          priorExperience,
          confidence,
          preferredExplanationLanguage,
          supportStyle,
          entryCefrLevel,
          sharedWithLecturer,
        },
        generateRequestId()
      );
      if (!res.ok) {
        pushToast(res.error.message, 'error');
        return;
      }
      hydrate(res.data.profile);
      pushToast(t('learningProfile.savedToast'), 'success');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="bento-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-start gap-2.5">
          <GraduationCap className="w-4 h-4 text-[var(--brand-text)] mt-0.5 shrink-0" />
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('learningProfile.heading')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('learningProfile.description')}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-xs font-medium ${
            sharedWithLecturer
              ? 'text-[var(--semantic-success)]'
              : 'text-[var(--text-ink-3)]'
          }`}
        >
          {sharedWithLecturer ? (
            <>
              <Eye className="w-3.5 h-3.5" />
              {t('learningProfile.statusShared')}
            </>
          ) : (
            <>
              <EyeOff className="w-3.5 h-3.5" />
              {t('learningProfile.statusPrivate')}
            </>
          )}
        </span>
      </div>

      {loading ? (
        <p className="text-xs text-[var(--text-ink-3)] py-4">{t('learningProfile.loading')}</p>
      ) : (
        <>
          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
              {t('learningProfile.goalsLabel')}
            </label>
            <textarea
              rows={2}
              value={goals}
              onChange={(e) => setGoals(e.target.value)}
              placeholder={t('learningProfile.goalsPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
              {t('learningProfile.priorExperienceLabel')}
            </label>
            <textarea
              rows={2}
              value={priorExperience}
              onChange={(e) => setPriorExperience(e.target.value)}
              placeholder={t('learningProfile.priorExperiencePlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('learningProfile.confidenceLabel')}
              </label>
              <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={t('learningProfile.confidenceLabel')}>
                {[1, 2, 3, 4, 5].map((level) => (
                  <button
                    key={level}
                    type="button"
                    role="radio"
                    aria-checked={confidence === level}
                    onClick={() => setConfidence(level)}
                    className={`py-2 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                      confidence === level
                        ? 'bg-[var(--brand-action)] text-white border-[var(--brand-action)]'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:border-[var(--brand-action)]/50'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                {t(CONFIDENCE_LEVEL_KEYS[confidence] ?? 'learningProfile.confidenceLevel3')}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
                {t('learningProfile.explanationLangLabel')}
              </label>
              <Select
                value={preferredExplanationLanguage}
                onChange={(e) =>
                  setPreferredExplanationLanguage(e.target.value as LearningExplanationLanguage)
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] text-sm bg-[var(--bg-surface)] text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
              >
                {EXPLANATION_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {t(EXPLANATION_LANG_KEYS[lang])}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1.5">
              {t('learningProfile.supportStyleLabel')}
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {SUPPORT_STYLES.map((style) => {
                const selected = supportStyle === style;
                return (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setSupportStyle(style)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      {t(SUPPORT_STYLE_KEYS[style])}
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                      {t(SUPPORT_STYLE_DESC_KEYS[style])}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Explicit Lecturer Visibility Toggle */}
          <div className="pt-4 border-t border-[var(--border-subtle)] flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--text-ink)]">
                {t('learningProfile.shareToggleTitle')}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-relaxed">
                {t('learningProfile.shareToggleDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
              <input
                type="checkbox"
                checked={sharedWithLecturer}
                onChange={(e) => setSharedWithLecturer(e.target.checked)}
                aria-label={t('learningProfile.shareToggleTitle')}
                className="sr-only peer"
              />
              <div className="w-10 h-5.5 rounded-full bg-[var(--bg-surface-3)] border border-[var(--border-subtle)] peer-checked:bg-[var(--brand-action)] peer-checked:border-[var(--brand-action)] transition-colors after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-4 after:h-4 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-4.5" />
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-semibold btn-brand transition-colors disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? t('common.saving') : t('learningProfile.saveButton')}
            </button>
          </div>
        </>
      )}
    </form>
  );
};
