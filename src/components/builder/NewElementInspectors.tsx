import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import {
  AlertTriangle,
  Crosshair,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ActivityElement,
  ElementMediaKind,
  ImageHotspotZone,
} from '../../types/lms';
import { makeElementId } from '../../data/builderCatalog';
import { useI18n } from '../../i18n';
import { Select } from '../ui/controls';

interface NewElementInspectorsProps {
  element: ActivityElement;
  onUpdate: (patch: Partial<ActivityElement>, pushUndo?: boolean) => void;
  onUploadImage?: (file: File | undefined) => void;
  uploadProgress?: number | null;
  uploadFileName?: string | null;
  uploadError?: string | null;
}

const CODE_LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'sql',
  'java',
  'cpp',
  'r',
  'html',
  'css',
  'bash',
];

const MEDIA_KINDS: ElementMediaKind[] = ['document', 'image', 'audio'];

const MathPreviewBox: React.FC<{ latex: string }> = ({ latex }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!latex.trim()) {
      el.textContent = '';
      return;
    }
    try {
      katex.render(latex, el, {
        displayMode: true,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
      });
    } catch {
      el.textContent = latex;
    }
  }, [latex]);

  return (
    <div
      ref={ref}
      className="px-3 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] overflow-x-auto text-center text-[var(--text-ink)] min-h-[44px]"
    />
  );
};

export const NewElementInspectors: React.FC<NewElementInspectorsProps> = ({
  element,
  onUpdate,
  onUploadImage,
  uploadProgress,
  uploadFileName,
  uploadError,
}) => {
  const { t } = useI18n();
  const hotspotFileRef = useRef<HTMLInputElement | null>(null);

  if (element.type === 'flashcards') {
    const cards = element.flashcards ?? [];
    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.inspector.flashcards.heading')}
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdate(
                {
                  flashcards: [
                    ...cards,
                    {
                      id: makeElementId('fc'),
                      front: `Term ${cards.length + 1}`,
                      back: 'Concise definition or explanation.',
                    },
                  ],
                },
                true
              )
            }
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3 h-3" />
            {t('builder.inspector.flashcards.addCard')}
          </button>
        </div>

        <div className="space-y-2">
          {cards.map((card, idx) => (
            <div
              key={card.id}
              className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono-tabular font-semibold text-[var(--text-ink-3)]">
                  #{idx + 1}
                </span>
                <button
                  type="button"
                  disabled={cards.length <= 1}
                  onClick={() =>
                    onUpdate(
                      { flashcards: cards.filter((c) => c.id !== card.id) },
                      true
                    )
                  }
                  className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] disabled:opacity-30"
                  aria-label={t('builder.inspector.removeItem')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                value={card.front}
                onChange={(e) => {
                  const next = cards.map((c) =>
                    c.id === card.id ? { ...c, front: e.target.value } : c
                  );
                  onUpdate({ flashcards: next });
                }}
                placeholder={t('builder.inspector.flashcards.frontPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold"
              />
              <textarea
                rows={2}
                value={card.back}
                onChange={(e) => {
                  const next = cards.map((c) =>
                    c.id === card.id ? { ...c, back: e.target.value } : c
                  );
                  onUpdate({ flashcards: next });
                }}
                placeholder={t('builder.inspector.flashcards.backPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              <input
                value={card.hint ?? ''}
                onChange={(e) => {
                  const next = cards.map((c) =>
                    c.id === card.id ? { ...c, hint: e.target.value || undefined } : c
                  );
                  onUpdate({ flashcards: next });
                }}
                placeholder={t('builder.inspector.flashcards.hintPlaceholder')}
                className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-2)]"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (element.type === 'accordion') {
    const items = element.accordionItems ?? [];
    return (
      <div className="space-y-2.5">
        <label className="flex items-center gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(element.accordionAllowMultiple)}
            onChange={(e) =>
              onUpdate({ accordionAllowMultiple: e.target.checked }, true)
            }
            className="w-3.5 h-3.5 accent-[var(--brand-action)] rounded"
          />
          <span>{t('builder.inspector.accordion.allowMultiple')}</span>
        </label>

        <div className="flex items-center justify-between pt-1">
          <span className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.inspector.accordion.heading')}
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdate(
                {
                  accordionItems: [
                    ...items,
                    {
                      id: makeElementId('acc'),
                      heading: `Section ${items.length + 1}`,
                      body: 'Add supporting details or worked examples here.',
                    },
                  ],
                },
                true
              )
            }
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3 h-3" />
            {t('builder.inspector.accordion.addSection')}
          </button>
        </div>

        <div className="space-y-2">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono-tabular font-semibold text-[var(--text-ink-3)]">
                  #{idx + 1}
                </span>
                <button
                  type="button"
                  disabled={items.length <= 1}
                  onClick={() =>
                    onUpdate(
                      { accordionItems: items.filter((it) => it.id !== item.id) },
                      true
                    )
                  }
                  className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] disabled:opacity-30"
                  aria-label={t('builder.inspector.removeItem')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                value={item.heading}
                onChange={(e) => {
                  const next = items.map((it) =>
                    it.id === item.id ? { ...it, heading: e.target.value } : it
                  );
                  onUpdate({ accordionItems: next });
                }}
                placeholder={t('builder.inspector.accordion.titlePlaceholder')}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold"
              />
              <textarea
                rows={3}
                value={item.body}
                onChange={(e) => {
                  const next = items.map((it) =>
                    it.id === item.id ? { ...it, body: e.target.value } : it
                  );
                  onUpdate({ accordionItems: next });
                }}
                placeholder={t('builder.inspector.accordion.bodyPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (element.type === 'multi_select') {
    const options = element.options ?? [];
    const correctSet = new Set(element.correctOptionIndices ?? []);

    const toggleCorrect = (idx: number) => {
      const next = new Set(correctSet);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      onUpdate(
        { correctOptionIndices: Array.from(next).sort((a, b) => a - b) },
        true
      );
    };

    const removeOption = (idx: number) => {
      if (options.length <= 2) return;
      const nextOpts = options.filter((_, i) => i !== idx);
      const nextCorrect = (element.correctOptionIndices ?? [])
        .filter((i) => i !== idx)
        .map((i) => (i > idx ? i - 1 : i));
      onUpdate(
        { options: nextOpts, correctOptionIndices: nextCorrect },
        true
      );
    };

    return (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.inspector.multiSelect.optionsHeading')}
          </span>
          <button
            type="button"
            onClick={() =>
              onUpdate(
                { options: [...options, `Option ${options.length + 1}`] },
                true
              )
            }
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3 h-3" />
            {t('builder.mcq.addOption')}
          </button>
        </div>

        <p className="text-[11px] text-[var(--text-ink-3)]">
          {t('builder.inspector.multiSelect.hint')}
        </p>

        <div className="space-y-1.5">
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={correctSet.has(idx)}
                onChange={() => toggleCorrect(idx)}
                className="w-3.5 h-3.5 accent-[var(--brand-action)] rounded shrink-0"
                title={t('builder.inspector.multiSelect.markCorrect')}
              />
              <input
                value={opt}
                onChange={(e) => {
                  const copy = [...options];
                  copy[idx] = e.target.value;
                  onUpdate({ options: copy });
                }}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              <button
                type="button"
                disabled={options.length <= 2}
                onClick={() => removeOption(idx)}
                className="p-1 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] disabled:opacity-30"
                aria-label={t('builder.inspector.removeItem')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <label className="flex items-center gap-2 text-xs text-[var(--text-ink-2)] pt-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={element.partialCredit !== false}
            onChange={(e) => onUpdate({ partialCredit: e.target.checked }, true)}
            className="w-3.5 h-3.5 accent-[var(--brand-action)] rounded"
          />
          <span>{t('builder.inspector.multiSelect.partialCredit')}</span>
        </label>

        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.inspector.explanation')}
          </label>
          <textarea
            rows={2}
            value={element.explanation ?? ''}
            onChange={(e) => onUpdate({ explanation: e.target.value })}
            className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
          />
        </div>
      </div>
    );
  }

  if (element.type === 'categorize') {
    const categories = element.categories ?? [];
    const items = element.categorizeItems ?? [];

    const applyTrueFalsePreset = () => {
      const trueId = makeElementId('cat');
      const falseId = makeElementId('cat');
      onUpdate(
        {
          categories: [
            { id: trueId, label: t('builder.inspector.categorize.trueLabel') },
            { id: falseId, label: t('builder.inspector.categorize.falseLabel') },
          ],
          categorizeItems: items.map((it, idx) => ({
            ...it,
            categoryId: idx % 2 === 0 ? trueId : falseId,
          })),
        },
        true
      );
    };

    const removeCategory = (catId: string) => {
      if (categories.length <= 2) return;
      const remaining = categories.filter((c) => c.id !== catId);
      const fallbackId = remaining[0]?.id ?? '';
      onUpdate(
        {
          categories: remaining,
          categorizeItems: items.map((it) =>
            it.categoryId === catId ? { ...it, categoryId: fallbackId } : it
          ),
        },
        true
      );
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.inspector.categorize.bucketsHeading')}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyTrueFalsePreset}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[10.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)]"
            >
              <Sparkles className="w-3 h-3" />
              {t('builder.inspector.categorize.trueFalsePreset')}
            </button>
            {categories.length < 5 && (
              <button
                type="button"
                onClick={() =>
                  onUpdate(
                    {
                      categories: [
                        ...categories,
                        {
                          id: makeElementId('cat'),
                          label: `Bucket ${categories.length + 1}`,
                        },
                      ],
                    },
                    true
                  )
                }
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
              >
                <Plus className="w-3 h-3" />
                {t('builder.inspector.categorize.addBucket')}
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          {categories.map((cat) => (
            <div key={cat.id} className="flex items-center gap-1.5">
              <input
                value={cat.label}
                onChange={(e) =>
                  onUpdate({
                    categories: categories.map((c) =>
                      c.id === cat.id ? { ...c, label: e.target.value } : c
                    ),
                  })
                }
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium"
              />
              <button
                type="button"
                disabled={categories.length <= 2}
                onClick={() => removeCategory(cat.id)}
                className="p-1 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] disabled:opacity-30"
                aria-label={t('builder.inspector.removeItem')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-ink-2)]">
              {t('builder.inspector.categorize.cardsHeading')}
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdate(
                  {
                    categorizeItems: [
                      ...items,
                      {
                        id: makeElementId('ci'),
                        text: `Statement ${items.length + 1}`,
                        categoryId: categories[0]?.id ?? '',
                      },
                    ],
                  },
                  true
                )
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
            >
              <Plus className="w-3 h-3" />
              {t('builder.inspector.categorize.addCard')}
            </button>
          </div>

          {items.map((item) => (
            <div
              key={item.id}
              className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
            >
              <div className="flex items-center gap-1.5">
                <input
                  value={item.text}
                  onChange={(e) =>
                    onUpdate({
                      categorizeItems: items.map((it) =>
                        it.id === item.id ? { ...it, text: e.target.value } : it
                      ),
                    })
                  }
                  placeholder={t('builder.inspector.categorize.cardPlaceholder')}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                />
                <button
                  type="button"
                  disabled={items.length <= 1}
                  onClick={() =>
                    onUpdate(
                      { categorizeItems: items.filter((it) => it.id !== item.id) },
                      true
                    )
                  }
                  className="p-1 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] disabled:opacity-30"
                  aria-label={t('builder.inspector.removeItem')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-semibold text-[var(--text-ink-3)] shrink-0">
                  {t('builder.inspector.categorize.correctBucket')}
                </span>
                <Select
                  value={item.categoryId ?? ''}
                  onChange={(e) =>
                    onUpdate(
                      {
                        categorizeItems: items.map((it) =>
                          it.id === item.id ? { ...it, categoryId: e.target.value } : it
                        ),
                      },
                      true
                    )
                  }
                  className="flex-1 px-2 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (element.type === 'hotspot') {
    const mode = element.hotspotMode ?? 'explore';
    const zones = element.hotspots ?? [];

    const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 100);
      const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 100);
      const newZone: ImageHotspotZone = {
        id: makeElementId('hs'),
        label: `Pin ${zones.length + 1}`,
        detail: 'Describe what this area highlights.',
        xPct: Math.max(2, Math.min(98, xPct)),
        yPct: Math.max(2, Math.min(98, yPct)),
        radiusPct: 9,
        isTarget: mode === 'quiz' ? zones.length === 0 : false,
      };
      onUpdate({ hotspots: [...zones, newZone] }, true);
    };

    return (
      <div className="space-y-3">
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.inspector.hotspot.modeLabel')}
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(['explore', 'quiz'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() =>
                  onUpdate(
                    {
                      hotspotMode: m,
                      points: m === 'quiz' && element.points === 0 ? 10 : element.points,
                    },
                    true
                  )
                }
                className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  mode === m
                    ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
                }`}
              >
                {m === 'explore'
                  ? t('builder.inspector.hotspot.modeExplore')
                  : t('builder.inspector.hotspot.modeQuiz')}
              </button>
            ))}
          </div>
        </div>

        <div className="p-2.5 rounded-2xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-ink-2)]">
              {t('builder.inspector.hotspot.imageLabel')}
            </span>
            {onUploadImage && (
              <>
                <button
                  type="button"
                  onClick={() => hotspotFileRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)]"
                >
                  <Upload className="w-3 h-3" />
                  {t('builder.media.uploadBtn')}
                </button>
                <input
                  ref={hotspotFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => onUploadImage(e.target.files?.[0])}
                />
              </>
            )}
          </div>
          <input
            value={element.mediaUrl ?? ''}
            onChange={(e) => onUpdate({ mediaUrl: e.target.value })}
            placeholder="https://example.edu/diagram.png"
            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
          />
          {uploadProgress != null && (
            <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
              {uploadFileName ?? t('builder.media.uploading')} ({uploadProgress}%)
            </p>
          )}
          {uploadError && (
            <p className="text-[11px] text-[var(--semantic-danger)] flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {uploadError}
            </p>
          )}
          <input
            value={element.altText ?? ''}
            onChange={(e) => onUpdate({ altText: e.target.value })}
            placeholder={t('builder.media.altTextPlaceholder')}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
          />
        </div>

        {/* Click-to-place pin preview */}
        {element.mediaUrl && (
          <div className="space-y-1">
            <p className="text-[11px] text-[var(--text-ink-3)] flex items-center gap-1">
              <Crosshair className="w-3.5 h-3.5 text-[var(--brand-text)]" />
              {t('builder.inspector.hotspot.clickToPlace')}
            </p>
            <div
              onClick={handleCanvasClick}
              className="relative w-full rounded-xl overflow-hidden border border-[var(--border-subtle)] cursor-crosshair bg-[var(--bg-canvas)] select-none"
            >
              <img
                src={element.mediaUrl}
                alt={element.altText || element.title}
                className="w-full h-auto max-h-48 object-contain block pointer-events-none"
              />
              {zones.map((z, idx) => (
                <span
                  key={z.id}
                  style={{ left: `${z.xPct}%`, top: `${z.yPct}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center border border-white shadow-sm pointer-events-none ${
                    mode === 'quiz' && z.isTarget
                      ? 'bg-[var(--semantic-success)] text-white'
                      : 'bg-[var(--brand-action)] text-white'
                  }`}
                >
                  {idx + 1}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-ink-2)]">
              {t('builder.inspector.hotspot.zonesHeading')} ({zones.length})
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdate(
                  {
                    hotspots: [
                      ...zones,
                      {
                        id: makeElementId('hs'),
                        label: `Pin ${zones.length + 1}`,
                        detail: 'Key detail for this region.',
                        xPct: 50,
                        yPct: 50,
                        radiusPct: 9,
                        isTarget: mode === 'quiz' ? zones.length === 0 : false,
                      },
                    ],
                  },
                  true
                )
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
            >
              <Plus className="w-3 h-3" />
              {t('builder.inspector.hotspot.addZone')}
            </button>
          </div>

          {zones.map((z, idx) => (
            <div
              key={z.id}
              className="p-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)]">
                  #{idx + 1} ({z.xPct}%, {z.yPct}%)
                </span>
                <div className="flex items-center gap-2">
                  {mode === 'quiz' && (
                    <label className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--semantic-success)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(z.isTarget)}
                        onChange={(e) =>
                          onUpdate(
                            {
                              hotspots: zones.map((zone) =>
                                zone.id === z.id
                                  ? { ...zone, isTarget: e.target.checked }
                                  : zone
                              ),
                            },
                            true
                          )
                        }
                        className="w-3 h-3 accent-[var(--semantic-success)]"
                      />
                      {t('builder.inspector.hotspot.targetToggle')}
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate(
                        { hotspots: zones.filter((zone) => zone.id !== z.id) },
                        true
                      )
                    }
                    className="text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                    aria-label={t('builder.inspector.removeItem')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <input
                value={z.label}
                onChange={(e) =>
                  onUpdate({
                    hotspots: zones.map((zone) =>
                      zone.id === z.id ? { ...zone, label: e.target.value } : zone
                    ),
                  })
                }
                placeholder={t('builder.inspector.hotspot.labelPlaceholder')}
                className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold"
              />
              <textarea
                rows={2}
                value={z.detail}
                onChange={(e) =>
                  onUpdate({
                    hotspots: zones.map((zone) =>
                      zone.id === z.id ? { ...zone, detail: e.target.value } : zone
                    ),
                  })
                }
                placeholder={t('builder.inspector.hotspot.detailPlaceholder')}
                className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              {mode === 'quiz' && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-ink-3)]">
                  <span>{t('builder.inspector.hotspot.radiusLabel')}</span>
                  <input
                    type="number"
                    min={4}
                    max={30}
                    value={z.radiusPct ?? 9}
                    onChange={(e) =>
                      onUpdate({
                        hotspots: zones.map((zone) =>
                          zone.id === z.id
                            ? {
                                ...zone,
                                radiusPct: Math.max(
                                  4,
                                  Math.min(30, Number(e.target.value) || 9)
                                ),
                              }
                            : zone
                        ),
                      })
                    }
                    className="w-16 px-2 py-0.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] font-mono-tabular text-xs"
                  />
                  <span>%</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (element.type === 'likert_poll') {
    const statements = element.scaleStatements ?? [];
    const scaleMin = element.scaleMin ?? 1;
    const scaleMax = element.scaleMax ?? 5;

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
              {t('builder.inspector.likert.minLabel')}
            </label>
            <Select
              value={String(scaleMin)}
              onChange={(e) => onUpdate({ scaleMin: Number(e.target.value) }, true)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            >
              <option value="0">0</option>
              <option value="1">1</option>
            </Select>
          </div>
          <div>
            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
              {t('builder.inspector.likert.maxLabel')}
            </label>
            <Select
              value={String(scaleMax)}
              onChange={(e) => onUpdate({ scaleMax: Number(e.target.value) }, true)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            >
              <option value="3">3</option>
              <option value="4">4</option>
              <option value="5">5</option>
              <option value="7">7</option>
              <option value="10">10</option>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
              {t('builder.inspector.likert.lowLabel')}
            </label>
            <input
              value={element.scaleMinLabel ?? ''}
              onChange={(e) => onUpdate({ scaleMinLabel: e.target.value })}
              placeholder="Strongly disagree"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
              {t('builder.inspector.likert.highLabel')}
            </label>
            <input
              value={element.scaleMaxLabel ?? ''}
              onChange={(e) => onUpdate({ scaleMaxLabel: e.target.value })}
              placeholder="Strongly agree"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
            />
          </div>
        </div>

        <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--text-ink-2)]">
              {t('builder.inspector.likert.statementsHeading')}
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdate(
                  {
                    scaleStatements: [
                      ...statements,
                      `Statement ${statements.length + 1}`,
                    ],
                  },
                  true
                )
              }
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
            >
              <Plus className="w-3 h-3" />
              {t('builder.inspector.likert.addStatement')}
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-ink-3)]">
            {t('builder.inspector.likert.statementsHint')}
          </p>
          {statements.map((st, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                value={st}
                onChange={(e) => {
                  const next = [...statements];
                  next[idx] = e.target.value;
                  onUpdate({ scaleStatements: next });
                }}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  onUpdate(
                    { scaleStatements: statements.filter((_, i) => i !== idx) },
                    true
                  )
                }
                className="p-1 text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                aria-label={t('builder.inspector.removeItem')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (element.type === 'code_math') {
    const mode = element.stemMode ?? 'code';
    return (
      <div className="space-y-3">
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.inspector.codeMath.modeLabel')}
          </label>
          <div className="grid grid-cols-2 gap-1.5">
            {(['code', 'math'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onUpdate({ stemMode: m }, true)}
                className={`px-2.5 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  mode === m
                    ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
                }`}
              >
                {m === 'code'
                  ? t('builder.inspector.codeMath.modeCode')
                  : t('builder.inspector.codeMath.modeMath')}
              </button>
            ))}
          </div>
        </div>

        {mode === 'code' ? (
          <>
            <div>
              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                {t('builder.inspector.codeMath.languageLabel')}
              </label>
              <Select
                value={element.codeLanguage ?? 'python'}
                onChange={(e) => onUpdate({ codeLanguage: e.target.value }, true)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
              >
                {CODE_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang.toUpperCase()}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                {t('builder.inspector.codeMath.codeLabel')}
              </label>
              <textarea
                rows={6}
                value={element.codeSnippet ?? ''}
                onChange={(e) => onUpdate({ codeSnippet: e.target.value })}
                spellCheck={false}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono leading-relaxed"
              />
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
                {t('builder.inspector.codeMath.latexLabel')}
              </label>
              <textarea
                rows={3}
                value={element.formulaLatex ?? ''}
                onChange={(e) => onUpdate({ formulaLatex: e.target.value })}
                spellCheck={false}
                placeholder="\\int_{0}^{1} x^2 \\, dx = \\frac{1}{3}"
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-mono"
              />
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-[var(--text-ink-3)]">
                {t('builder.inspector.codeMath.previewLabel')}
              </span>
              <MathPreviewBox latex={element.formulaLatex ?? ''} />
            </div>
          </>
        )}

        <label className="flex items-center gap-2 text-xs text-[var(--text-ink-2)] pt-1 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={Boolean(element.allowStudentResponse)}
            onChange={(e) =>
              onUpdate(
                {
                  allowStudentResponse: e.target.checked,
                  points: e.target.checked && element.points === 0 ? 10 : element.points,
                },
                true
              )
            }
            className="w-3.5 h-3.5 accent-[var(--brand-action)] rounded"
          />
          <span>{t('builder.inspector.codeMath.allowStudentResponse')}</span>
        </label>
      </div>
    );
  }

  if (element.type === 'file_upload') {
    const selectedKinds: ElementMediaKind[] =
      element.acceptedMediaKinds && element.acceptedMediaKinds.length > 0
        ? element.acceptedMediaKinds
        : ['document', 'image', 'audio'];

    const toggleKind = (kind: ElementMediaKind) => {
      const has = selectedKinds.includes(kind);
      if (has && selectedKinds.length <= 1) return; // keep at least one allowed type
      const next = has
        ? selectedKinds.filter((k) => k !== kind)
        : [...selectedKinds, kind];
      onUpdate({ acceptedMediaKinds: next }, true);
    };

    const kindLabels: Record<ElementMediaKind, string> = {
      document: t('activity.fileUpload.kindDocument'),
      image: t('activity.fileUpload.kindImage'),
      audio: t('activity.fileUpload.kindAudio'),
    };

    return (
      <div className="space-y-3">
        <div className="space-y-1.5">
          <span className="block font-semibold text-[var(--text-ink-2)]">
            {t('builder.inspector.fileUpload.acceptedLabel')}
          </span>
          <div className="space-y-1.5">
            {MEDIA_KINDS.map((kind) => (
              <label
                key={kind}
                className="flex items-center gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={selectedKinds.includes(kind)}
                  onChange={() => toggleKind(kind)}
                  className="w-3.5 h-3.5 accent-[var(--brand-action)] rounded"
                />
                <span>{kindLabels[kind]}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.inspector.fileUpload.maxMbLabel')}
          </label>
          <Select
            value={String(element.maxUploadMb ?? 10)}
            onChange={(e) => onUpdate({ maxUploadMb: Number(e.target.value) }, true)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
          >
            <option value="2">2 MB</option>
            <option value="5">5 MB</option>
            <option value="10">10 MB</option>
            <option value="15">15 MB</option>
          </Select>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
            {t('builder.inspector.fileUpload.maxMbHint')}
          </p>
        </div>
      </div>
    );
  }

  return null;
};
