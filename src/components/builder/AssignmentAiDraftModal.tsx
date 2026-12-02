import React, { useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { api, generateRequestId, unwrapResult } from '../../data/api';
import { createDefaultElement } from '../../data/builderCatalog';
import { buildRubricCriterion } from '../../shared/assignmentBuilder';
import { buildDocFromGroups, type BuilderDoc } from '../../shared/activityBuilder';
import type { ActivityElement, RubricCriterion } from '../../types/lms';
import { AnimatedModal } from '../motion';
import { useT } from '../../i18n';

export interface GeneratedAssignmentDraft {
  title?: string;
  brief?: string;
  instructions?: string[];
  rubric?: RubricCriterion[];
  points?: number;
  doc: BuilderDoc;
}

interface AssignmentAiDraftModalProps {
  open: boolean;
  courseId: string;
  courseTitle: string;
  currentTitle: string;
  currentPoints: number;
  onClose: () => void;
  onApplyDraft: (draft: GeneratedAssignmentDraft) => void;
  onError: (message: string) => void;
}

export const AssignmentAiDraftModal: React.FC<AssignmentAiDraftModalProps> = ({
  open,
  courseId,
  courseTitle,
  currentTitle,
  currentPoints,
  onClose,
  onApplyDraft,
  onError,
}) => {
  const t = useT();
  const [topicPrompt, setTopicPrompt] = useState('');
  const [targetPoints, setTargetPoints] = useState<number>(currentPoints > 0 ? currentPoints : 100);
  const [drafting, setDrafting] = useState(false);
  const [sources, setSources] = useState<{ fileId: string; fileName: string }[]>([]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const topic = topicPrompt.trim() || currentTitle.trim() || `${courseTitle} applied assignment`;
    const pts = Math.max(10, Math.min(1000, Math.round(targetPoints || 100)));
    setDrafting(true);
    setSources([]);
    try {
      const data = unwrapResult(
        await api.ai.lecturerAssistant(
          {
            toolAction: 'draft_assignment',
            message: `Draft a university assignment for topic: ${topic}. Total points: ${pts}.`,
            courseId,
          },
          generateRequestId()
        )
      );
      const parsed = JSON.parse(data.output) as {
        title?: string;
        brief?: string;
        instructions?: string[];
        rubric?: {
          title: string;
          maxPoints: number;
          exemplary?: string;
          proficient?: string;
          developing?: string;
        }[];
      };

      const rubric: RubricCriterion[] | undefined =
        Array.isArray(parsed.rubric) && parsed.rubric.length > 0
          ? parsed.rubric.map((r) =>
              buildRubricCriterion({
                title: r.title || 'Criterion',
                maxPoints: Math.max(1, Math.round(Number(r.maxPoints) || 10)),
                exemplary: r.exemplary,
                proficient: r.proficient,
                developing: r.developing,
              })
            )
          : undefined;

      const resolvedPoints =
        rubric && rubric.length > 0
          ? rubric.reduce((sum, r) => sum + r.maxPoints, 0)
          : pts;

      const instructions = Array.isArray(parsed.instructions)
        ? parsed.instructions.map((s) => String(s).trim()).filter(Boolean)
        : [];

      const elements: ActivityElement[] = [
        {
          ...createDefaultElement('text', 'full'),
          title: parsed.title?.trim() || topic,
          instruction: instructions[0] || t('builder.aiDraft.defaultOverviewInstruction'),
          bodyText: [
            parsed.brief?.trim() || '',
            instructions.length > 0
              ? instructions.map((step, i) => `${i + 1}. ${step}`).join('\n')
              : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          points: 0,
        },
        {
          ...createDefaultElement('writing', 'full'),
          title: t('builder.aiDraft.responseBlockTitle'),
          instruction:
            instructions[instructions.length - 1] ||
            t('builder.aiDraft.defaultResponseInstruction'),
          minWords: 100,
          points: resolvedPoints,
        },
      ];

      const doc = buildDocFromGroups(elements, [
        { title: t('builder.aiDraft.partBriefTitle'), count: 1 },
        { title: t('builder.aiDraft.partResponseTitle'), count: 1 },
      ]);

      setSources(data.sources ?? []);
      onApplyDraft({
        title: parsed.title?.trim() || undefined,
        brief: parsed.brief?.trim() || undefined,
        instructions,
        rubric,
        points: resolvedPoints,
        doc,
      });
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : t('courseAsg.toastAiFailed'));
    } finally {
      setDrafting(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={drafting ? undefined : onClose}
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] shadow-2xl max-w-lg w-full overflow-hidden border border-[var(--border-subtle)]"
      ariaLabel={t('builder.aiDraft.title')}
    >
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          </span>
          <h3 className="text-sm font-bold text-[var(--text-ink)] truncate">
            {t('builder.aiDraft.title')}
          </h3>
        </div>
        <button
          type="button"
          disabled={drafting}
          onClick={onClose}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--border-strong)]/70 flex items-center justify-center text-[var(--text-ink-3)] disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleGenerate} className="p-5 space-y-4 text-xs">
        <div>
          <label className="block font-semibold text-[var(--text-ink-2)] mb-1">
            {t('builder.aiDraft.topicLabel')}
          </label>
          <textarea
            rows={3}
            value={topicPrompt}
            onChange={(e) => setTopicPrompt(e.target.value)}
            placeholder={t('courseAsg.aiTopicPlaceholder')}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)]"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <label className="font-semibold text-[var(--text-ink-2)]">
            {t('builder.pageSettings.totalPoints')}
          </label>
          <input
            type="number"
            min={10}
            max={1000}
            value={targetPoints}
            onChange={(e) => setTargetPoints(Number(e.target.value) || 100)}
            className="w-28 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-right"
          />
        </div>

        {sources.length > 0 && (
          <p className="text-[11px] text-[var(--text-ink-3)]">
            {t('courseAsg.sources', { files: sources.map((s) => s.fileName).join(', ') })}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={drafting}
            onClick={onClose}
            className="px-4 py-2 rounded-full border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={drafting}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white text-xs font-semibold disabled:opacity-50"
          >
            {drafting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {drafting ? t('courseAsg.drafting') : t('builder.aiDraft.generateBtn')}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};
